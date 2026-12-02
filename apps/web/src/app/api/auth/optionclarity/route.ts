import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { AUTH_COOKIE, sessionToken } from "@/server/auth";
import { bad, handler, ok } from "@/server/api";

const usedTicketIds = new Map<string, number>();

type VerifiedTicket = { userId: string; ticketId: string; expiresAt: number };

function verifyTicket(ticket: string, secret: string): VerifiedTicket | null {
  const [headerPart, payloadPart, signaturePart, extra] = ticket.split(".");
  if (!headerPart || !payloadPart || !signaturePart || extra) return null;

  try {
    const header = JSON.parse(Buffer.from(headerPart, "base64url").toString("utf8")) as {
      alg?: string;
      typ?: string;
    };
    const claims = JSON.parse(Buffer.from(payloadPart, "base64url").toString("utf8")) as {
      aud?: string | string[];
      exp?: number;
      iat?: number;
      iss?: string;
      jti?: string;
      purpose?: string;
      sub?: string;
    };

    const expected = createHmac("sha256", secret)
      .update(`${headerPart}.${payloadPart}`)
      .digest();
    const received = Buffer.from(signaturePart, "base64url");
    const signatureMatches =
      received.length === expected.length && timingSafeEqual(received, expected);
    const audienceMatches = Array.isArray(claims.aud)
      ? claims.aud.includes("luxalgo-trade-journal")
      : claims.aud === "luxalgo-trade-journal";
    const now = Math.floor(Date.now() / 1000);

    const valid =
      header.alg === "HS256" &&
      signatureMatches &&
      claims.iss === "optionclarity" &&
      audienceMatches &&
      claims.purpose === "trade-journal" &&
      typeof claims.sub === "string" &&
      claims.sub.length > 0 &&
      typeof claims.jti === "string" &&
      typeof claims.iat === "number" &&
      claims.iat <= now + 5 &&
      typeof claims.exp === "number" &&
      claims.exp > now &&
      claims.exp - claims.iat <= 45;
    if (!valid || typeof claims.jti !== "string" || typeof claims.exp !== "number" || typeof claims.sub !== "string") {
      return null;
    }

    for (const [usedId, expiry] of usedTicketIds) {
      if (expiry <= now) usedTicketIds.delete(usedId);
    }
    if (usedTicketIds.has(claims.jti)) return null;
    usedTicketIds.set(claims.jti, claims.exp);
    return { userId: claims.sub, ticketId: claims.jti, expiresAt: claims.exp };
  } catch {
    return null;
  }
}

export const POST = handler(
  async (request: Request) => {
    const { ticket } = (await request.json()) as { ticket?: string };
    const secret = String(process.env.TRADE_JOURNAL_SSO_SECRET ?? "");
    if (secret.length < 32 || typeof ticket !== "string" || ticket.length > 4096) {
      return bad("A valid OptionClarity sign-in ticket is required", 401);
    }
    const verified = verifyTicket(ticket, secret);
    if (!verified) return bad("The OptionClarity sign-in ticket is invalid or expired", 401);

    const jar = await cookies();
    jar.set(AUTH_COOKIE, sessionToken(verified.userId), {
      httpOnly: true,
      sameSite: "none",
      secure: true,
      partitioned: true,
      path: "/",
      maxAge: 60 * 60 * 8,
    });
    return ok({ authenticated: true });
  },
  { public: true },
);
