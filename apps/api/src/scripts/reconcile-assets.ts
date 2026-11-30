import { appConfig } from "../config.js";
import { createDatabase, pingDatabase } from "../db/database.js";
import { reconcileAssetStore } from "../services/asset-reconciliation.js";
import { LocalAssetStore } from "../services/asset-store.js";

function parseMaxObjects(args: readonly string[]): number {
  if (args.length === 0) return 1_000;

  const value =
    args.length === 1 && args[0]?.startsWith("--limit=")
      ? args[0].slice("--limit=".length)
      : args.length === 2 && args[0] === "--limit"
        ? args[1]
        : undefined;

  if (!value || !/^\d+$/.test(value)) {
    throw new Error("Usage: npm run assets:reconcile --workspace @pie/api -- [--limit <1-10000>]");
  }

  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > 10_000) {
    throw new Error("--limit must be an integer between 1 and 10000.");
  }
  return parsed;
}

async function main(): Promise<void> {
  let exitCode = 0;
  const db = createDatabase(appConfig);

  try {
    const maxObjects = parseMaxObjects(process.argv.slice(2));
    await pingDatabase(db);

    const report = await reconcileAssetStore(db, new LocalAssetStore(appConfig.ASSET_STORAGE_ROOT), {
      maxObjects,
    });
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);

    if (!report.complete) {
      process.stderr.write(
        "Reconciliation was bounded before every object/reference could be checked. Increase --limit and run again.\n",
      );
      exitCode = 2;
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown reconciliation failure.";
    process.stderr.write(`Asset reconciliation failed: ${message}\n`);
    exitCode = 1;
  } finally {
    try {
      await db.destroy();
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown database shutdown failure.";
      process.stderr.write(`Database shutdown failed: ${message}\n`);
      exitCode = 1;
    }
  }

  process.exitCode = exitCode;
}

void main();
