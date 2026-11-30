import { appConfig } from "../config.js";
import { createDatabase, pingDatabase } from "../db/database.js";
import { observeAssetGcCandidates, previewAssetGcCandidates } from "../services/asset-gc.js";
import { LocalAssetStore } from "../services/asset-store.js";
import { parseAssetGcCliOptions } from "./asset-gc-options.js";

async function main(): Promise<void> {
  let exitCode = 0;
  const db = createDatabase(appConfig);

  try {
    const options = parseAssetGcCliOptions(process.argv.slice(2));
    await pingDatabase(db);

    const storage = new LocalAssetStore(appConfig.ASSET_STORAGE_ROOT);
    const report =
      options.mode === "observe"
        ? await observeAssetGcCandidates(db, storage, {
            maxObjects: options.limit,
            maxDurationMs: options.maxDurationMs,
            lockTimeoutSeconds: options.lockTimeoutSeconds,
          })
        : await previewAssetGcCandidates(db, storage, {
            maxCandidates: options.limit,
            gracePeriodMs: options.gracePeriodMs,
            maxDurationMs: options.maxDurationMs,
            lockTimeoutSeconds: options.lockTimeoutSeconds,
          });

    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    if (!report.complete) {
      process.stderr.write(
        "Asset GC scan was incomplete. Resolve lock timeouts or increase the bounds and rerun before interpreting the report.\n",
      );
      exitCode = 2;
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown asset GC preview failure.";
    process.stderr.write(`Asset GC operation failed: ${message}\n`);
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
