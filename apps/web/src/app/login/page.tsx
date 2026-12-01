"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Card, CardContent } from "@/components/ui/card";
import { LuxAlgoMark } from "@/components/luxalgo-mark";
import { postJson } from "@/lib/use-api";

const OPTIONCLARITY_ORIGINS = [
  "https://optionclarity.app",
  "https://www.optionclarity.app",
  "http://localhost:5173",
  "http://127.0.0.1:5173",
];

export default function LoginPage() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const exchanging = useRef(false);

  useEffect(() => {
    if (window.parent === window) return;

    const sendReady = () => {
      for (const origin of OPTIONCLARITY_ORIGINS) {
        window.parent.postMessage({ type: "TRADE_JOURNAL_SSO_READY" }, origin);
      }
    };

    const onMessage = async (event: MessageEvent) => {
      if (
        event.source !== window.parent ||
        !OPTIONCLARITY_ORIGINS.includes(event.origin) ||
        event.data?.type !== "OPTIONCLARITY_AUTH" ||
        typeof event.data.ticket !== "string" ||
        exchanging.current
      ) {
        return;
      }

      exchanging.current = true;
      try {
        await postJson("/api/auth/optionclarity", { ticket: event.data.ticket });
        window.parent.postMessage(
          { type: "TRADE_JOURNAL_SSO_DONE" },
          event.origin,
        );
        router.replace("/");
        router.refresh();
      } catch (cause) {
        exchanging.current = false;
        window.parent.postMessage(
          { type: "TRADE_JOURNAL_SSO_RETRY" },
          event.origin,
        );
        setError(
          cause instanceof Error
            ? cause.message
            : "Could not sign in with OptionClarity",
        );
      }
    };

    window.addEventListener("message", onMessage);
    sendReady();
    const retry = window.setInterval(sendReady, 800);
    const stopRetry = window.setTimeout(() => window.clearInterval(retry), 30000);

    return () => {
      window.removeEventListener("message", onMessage);
      window.clearInterval(retry);
      window.clearTimeout(stopRetry);
    };
  }, [router]);

  const embedded = typeof window !== "undefined" && window.parent !== window;

  return (
    <div className="flex min-h-screen items-center justify-center">
      <Card className="w-80">
        <CardContent className="space-y-3 pt-6 text-center">
          <LuxAlgoMark className="mx-auto h-6 w-7" />
          <h1 className="text-sm font-semibold">Trade Journal</h1>
          {error ? (
            <p className="text-xs text-loss">{error}</p>
          ) : embedded ? (
            <p className="text-xs text-muted-foreground">
              Connecting securely with OptionClarity…
            </p>
          ) : (
            <p className="text-xs text-muted-foreground">
              Sign in to OptionClarity and open the Trade Log tab to access your journal.
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
