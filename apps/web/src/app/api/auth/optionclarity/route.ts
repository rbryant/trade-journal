import { cookies } from "next/headers";
import { AUTH_COOKIE, sessionToken } from "@/server/auth";
import { bad, handler, ok } from "@/server/api";

export const POST = handler(
  async (request: Request) => {
    const { token } = (await request.json()) as { token?: string };
    if (typeof token !== "string" || token.length < 20 || token.length > 8192) {
      return bad("A valid OptionClarity session is required", 401);
    }

    const apiBase = String(process.env.OPTIONCLARITY_API_URL ?? "").replace(/\\/+$/, "");
    if (!apiBase) return bad("OptionClarity SSO is not configured", 503);

    let verification: Response;
    try {
      verification = await fetch(`${apiBase}/api/trade-journal/sso-verify/verify`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        cache: "no-store",
        signal: AbortSignal.timeout(8000),
      });
    } catch {
      return bad("Could not verify the OptionClarity session", 503);
    }

    if (!verification.ok) {
      return bad(
        verification.status === 403
          ? "This account does not have Trade Log access"
          : "The OptionClarity session is invalid or expired",
        verification.status === 403 ? 403 : 401,
      );
    }

    const result = (await verification.json().catch(() => null)) as
      | { valid?: boolean }
      | null;
    if (result?.valid !== true) return bad("OptionClarity session was not verified", 401);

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
