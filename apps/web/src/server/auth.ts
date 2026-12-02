import { createHmac, timingSafeEqual } from "node:crypto";

/** OptionClarity SSO sessions are signed and identify one user's journal. */
export const AUTH_COOKIE = "journal_session";

const sessionSecret = (): string =>
  String(process.env.TRADE_JOURNAL_SSO_SECRET || process.env.JOURNAL_PASSWORD || "");

export const passwordConfigured = (): boolean => Boolean(process.env.JOURNAL_PASSWORD);
export const ssoConfigured = (): boolean =>
  String(process.env.TRADE_JOURNAL_SSO_SECRET || "").length >= 32;

export const sessionToken = (userId = "local"): string => {
  const secret = sessionSecret();
  if (!secret) throw new Error("Journal session signing is not configured");
  const encodedUserId = Buffer.from(userId, "utf8").toString("base64url");
  const signed = `v2.${encodedUserId}`;
  const signature = createHmac("sha256", secret).update(signed).digest("base64url");
  return `${signed}.${signature}`;
};

export const verifyPassword = (candidate: string): boolean => {
  const expected = Buffer.from(process.env.JOURNAL_PASSWORD ?? "", "utf8");
  const given = Buffer.from(candidate, "utf8");
  return expected.length > 0 && expected.length === given.length && timingSafeEqual(expected, given);
};

export const sessionUserId = (token: string | undefined): string | null => {
  if (!token) return null;
  const [version, encodedUserId, signature, extra] = token.split(".");
  if (version !== "v2" || !encodedUserId || !signature || extra) return null;

  const secret = sessionSecret();
  if (!secret) return null;
  const signed = `${version}.${encodedUserId}`;
  const expected = createHmac("sha256", secret).update(signed).digest();
  const received = Buffer.from(signature, "base64url");
  if (received.length !== expected.length || !timingSafeEqual(received, expected)) return null;

  try {
    const userId = Buffer.from(encodedUserId, "base64url").toString("utf8");
    return userId.length > 0 && userId.length <= 256 ? userId : null;
  } catch {
    return null;
  }
};
