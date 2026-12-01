import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { AUTH_COOKIE, sessionToken } from "@/server/auth";
import { bad, handler, ok } from "@/server/api";

function verifyTicket(ticket: string, secret: string): boolean {
  const [headerPart, payloadPart, signaturePart, extra] = ticket.split(".");
  if (!headerPart || !payloadPart || !signaturePart || extra) return false;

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

    return (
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
      claims.exp - claims.iat <= 45
    );
  } catch {
    return false;
  }
}

export const POST = handler(
  async (request: Request) => {
    const { ticket } = (await request.json()) as { ticket?: string };
    const secret = String(process.env.TRADE_JOURNAL_SSO_SECRET ?? "");
    if (secret.length < 32 || typeof ticket !== "string" || ticket.length > 4096) {
      return bad("A valid OptionClarity sign-in ticket is required", 401);
    }
    if (!verifyTicket(ticket, secret)) {
      return bad("The OptionClarity sign-in ticket is invalid or expired", 401);
    }

    const jar = await cookies();
    jar.set(AUTH_COOKIE, sessionToken(), {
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
