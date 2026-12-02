import { createHmac, randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import { AUTH_COOKIE, sessionUserId } from "@/server/auth";
import { result } from "./http";
import { MarketDataError, type MarketDataProvider } from "./provider";

function ticket(userId: string): string {
  const secret = String(process.env.TRADE_JOURNAL_SSO_SECRET || "");
  if (secret.length < 32) throw new MarketDataError("OptionClarity market-data linking is not configured.");
  const now = Math.floor(Date.now() / 1000);
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const header = encode({ alg: "HS256", typ: "JWT" });
  const payload = encode({
    iss: "luxalgo-trade-journal",
    aud: "optionclarity-schwab-market-data",
    sub: userId,
    purpose: "schwab-market-data",
    iat: now,
    exp: now + 30,
    jti: randomUUID(),
  });
  const unsigned = header + "." + payload;
  const signature = createHmac("sha256", secret).update(unsigned).digest("base64url");
  return unsigned + "." + signature;
}

export const schwab: MarketDataProvider = {
  id: "schwab",
  name: "Schwab via OptionClarity",
  environmentKey: "TRADE_JOURNAL_SSO_SECRET",

  async history(request) {
    const cookieStore = await cookies();
    const userId = sessionUserId(cookieStore.get(AUTH_COOKIE)?.value);
    if (!userId) throw new MarketDataError("Sign in through OptionClarity to use Schwab market history.");

    const baseUrl = String(
      process.env.OPTIONCLARITY_API_BASE_URL || "https://0dte-production.up.railway.app",
    ).trim().replace(/\/+$/, "");
    let response: Response;
    try {
      response = await fetch(baseUrl + "/api/trade-journal/sso-verify/market-data", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + ticket(userId),
        },
        body: JSON.stringify({
          symbol: request.symbol,
          from: request.from,
          to: request.to,
          resolution: request.resolution,
        }),
        cache: "no-store",
        signal: request.signal,
      });
    } catch {
      throw new MarketDataError("Could not reach OptionClarity for Schwab market history.");
    }
    let body: unknown;
    try {
      body = await response.json();
    } catch {
      throw new MarketDataError("OptionClarity returned an unreadable market history response.");
    }
    if (!response.ok) {
      const message =
        body && typeof body === "object" && "error" in body && typeof body.error === "string"
          ? body.error
          : "Schwab market history request failed.";
      throw new MarketDataError(message);
    }
    if (!body || typeof body !== "object" || !Array.isArray((body as { bars?: unknown }).bars))
      throw new MarketDataError("OptionClarity returned an invalid candle list.");
    const bars = (body as { bars: unknown[] }).bars.map((entry) => {
      if (!entry || typeof entry !== "object") throw new MarketDataError("Invalid Schwab candle.");
      const bar = entry as Record<string, unknown>;
      return {
        time: Number(bar.time),
        open: Number(bar.open),
        high: Number(bar.high),
        low: Number(bar.low),
        close: Number(bar.close),
        volume: Number(bar.volume),
      };
    });
    return result(
      "Schwab via OptionClarity",
      request,
      bars,
      false,
      ["Schwab historical candles are unadjusted; corporate actions can affect older price levels."],
      "USD",
    );
  },

  async test() {
    throw new MarketDataError("Schwab is linked through OptionClarity. Load a trade's candles to confirm access.");
  },
};
