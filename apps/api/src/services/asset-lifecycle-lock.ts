import { createHash } from "node:crypto";
import { sql, type Kysely } from "kysely";
import type { DatabaseSchema } from "../db/types.js";

const LOCK_NAME_PREFIX = "pie:asset:";
const LOCK_NAME_DIGEST_LENGTH = 64 - LOCK_NAME_PREFIX.length;
const DEFAULT_LOCK_TIMEOUT_SECONDS = 10;

export class AssetObjectLockTimeoutError extends Error {
  constructor(readonly storageKey: string) {
    super("Timed out while waiting for the asset lifecycle lock.");
    this.name = "AssetObjectLockTimeoutError";
  }
}

export class AssetObjectLockReleaseError extends Error {
  constructor(readonly storageKey: string) {
    super("The asset lifecycle lock could not be confirmed as released.");
    this.name = "AssetObjectLockReleaseError";
  }
}

function lockNameForStorageKey(storageKey: string): string {
  const match = /^sha256\/([a-f0-9]{2})\/([a-f0-9]{64})$/.exec(storageKey);
  const prefix = match?.[1];
  const digest = match?.[2];
  if (!match || !prefix || !digest || prefix !== digest.slice(0, 2)) {
    throw new TypeError("storageKey must be a canonical SHA-256 asset key.");
  }

  // MariaDB lock identifiers are limited to 64 characters and compared
  // case-insensitively. A 216-bit digest prefix keeps names short and unique.
  const keyDigest = createHash("sha256").update(storageKey).digest("hex");
  return `${LOCK_NAME_PREFIX}${keyDigest.slice(0, LOCK_NAME_DIGEST_LENGTH)}`;
}

export async function withAssetObjectLock<T>(
  db: Kysely<DatabaseSchema>,
  storageKey: string,
  operation: (lockedDb: Kysely<DatabaseSchema>) => Promise<T>,
  timeoutSeconds = DEFAULT_LOCK_TIMEOUT_SECONDS,
): Promise<T> {
  if (!Number.isFinite(timeoutSeconds) || timeoutSeconds <= 0 || timeoutSeconds > 60) {
    throw new RangeError("timeoutSeconds must be greater than 0 and no more than 60.");
  }

  const lockName = lockNameForStorageKey(storageKey);

  return db.connection().execute(async (lockedDb) => {
    const acquired = await sql<{
      acquired: number | null;
    }>`select get_lock(${lockName}, ${timeoutSeconds}) as acquired`.execute(lockedDb);
    const acquisitionResult = acquired.rows[0]?.acquired;
    if (acquisitionResult === 0) throw new AssetObjectLockTimeoutError(storageKey);
    if (acquisitionResult !== 1) {
      throw new Error("MariaDB did not confirm acquisition of the asset lifecycle lock.");
    }

    let result: T | undefined;
    let operationError: unknown;
    let operationFailed = false;

    try {
      result = await operation(lockedDb);
    } catch (error) {
      operationFailed = true;
      operationError = error;
    }

    let releaseError: unknown;
    let releaseFailed = false;
    try {
      const released = await sql<{
        released: number | null;
      }>`select release_lock(${lockName}) as released`.execute(lockedDb);
      if (Number(released.rows[0]?.released) !== 1) {
        throw new AssetObjectLockReleaseError(storageKey);
      }
    } catch (error) {
      releaseFailed = true;
      releaseError = error;
    }

    if (operationFailed && releaseFailed) {
      throw new AggregateError(
        [operationError, releaseError],
        "Asset lifecycle work failed and its advisory lock release could not be confirmed.",
        { cause: operationError },
      );
    }
    if (operationFailed) throw operationError;
    if (releaseFailed) throw releaseError;

    return result as T;
  });
}
