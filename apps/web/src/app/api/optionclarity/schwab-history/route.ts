import { db, accounts } from "@/db";
import { bad, handler, ok } from "@/server/api";
import { insertExecutions } from "@/server/executions";
import { nowIso } from "@/server/ids";

type IncomingExecution = {
  symbol?: unknown; side?: unknown; quantity?: unknown; price?: unknown;
  fee?: unknown; executedAt?: unknown; assetClass?: unknown; importMetadata?: unknown;
};
type IncomingAccount = { accountKey?: unknown; name?: unknown; executions?: unknown };

export const POST = handler(async (request: Request) => {
  const payload = (await request.json().catch(() => null)) as { accounts?: unknown } | null;
  if (!payload || !Array.isArray(payload.accounts) || payload.accounts.length > 25) return bad("Invalid Schwab history payload.");

  let totalRows = 0;
  let inserted = 0;
  let duplicates = 0;
  let skipped = 0;
  const skippedReasons: string[] = [];

  for (const value of payload.accounts as IncomingAccount[]) {
    if (typeof value?.accountKey !== "string" || !/^[a-f0-9]{64}$/i.test(value.accountKey) || !Array.isArray(value.executions)) return bad("Invalid Schwab account history.");
    const rows = value.executions as IncomingExecution[];
    totalRows += rows.length;
    if (totalRows > 50000) return bad("Schwab history batch is too large.");

    const accountId = `optionclarity-schwab-${value.accountKey.toLowerCase()}`;
    const createdAt = nowIso();
    const accountName = typeof value.name === "string" ? value.name.replace(/[<>\r\n]/g, "").slice(0, 80) : "Schwab account";
    db.insert(accounts).values({
      id: accountId, name: accountName || "Schwab account",
      broker: "Schwab via OptionClarity", kind: "import", currency: "USD",
      initialBalance: 0, profitCalcMethod: "fifo", credentialsEnc: null,
      autoSync: false, createdAt,
    }).onConflictDoNothing().run();

    const result = insertExecutions(accountId, rows as never[], "sync", undefined, { preserveFees: true });
    inserted += result.inserted;
    duplicates += result.duplicates;
    skipped += result.skipped;
    for (const reason of result.skippedReasons) if (skippedReasons.length < 5 && !skippedReasons.includes(reason)) skippedReasons.push(reason);
  }

  return ok({ inserted, duplicates, skipped, skippedReasons });
});
