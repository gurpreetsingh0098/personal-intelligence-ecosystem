import type { Kysely } from "kysely";
import type { DatabaseSchema } from "../db/types.js";
import { AssetObjectLockTimeoutError, withAssetObjectLock } from "./asset-lifecycle-lock.js";
import { AssetIntegrityError, type AssetStorage } from "./asset-store.js";

const MAX_ASSET_GC_OBJECTS = 10_000;
const DEFAULT_MAX_DURATION_MS = 60_000;
const DEFAULT_LOCK_TIMEOUT_SECONDS = 2;
const MAX_DURATION_MS = 10 * 60_000;

export interface AssetGcOperationOptions {
  maxDurationMs?: number;
  lockTimeoutSeconds?: number;
}

export interface ObserveAssetGcCandidatesOptions extends AssetGcOperationOptions {
  maxObjects: number;
}

export interface PreviewAssetGcCandidatesOptions extends AssetGcOperationOptions {
  maxCandidates: number;
  gracePeriodMs: number;
}

export interface AssetGcObservationReport {
  checkedAt: string;
  mode: "observe";
  destructiveActionsPerformed: false;
  complete: boolean;
  limits: {
    maxObjects: number;
    maxFilesystemEntries: number;
    maxDurationMs: number;
    lockTimeoutSeconds: number;
  };
  scanCoverage: {
    filesystemComplete: boolean;
    timeBudgetComplete: boolean;
    lockCoverageComplete: boolean;
  };
  scannedObjects: number;
  ignoredFilesystemEntries: number;
  trackedCandidates: number;
  newCandidates: number;
  refreshedCandidates: number;
  referencedObjects: number;
  clearedReferencedCandidates: number;
  missingObjects: number;
  clearedMissingCandidates: number;
  invalidStorageKeys: string[];
  lockTimeouts: number;
}

export interface AssetGcCandidatePreview {
  storageKey: string;
  byteSize: number;
  firstSeenAt: string;
  lastSeenAt: string;
  eligibleAt: string;
}

export interface AssetGcPreviewReport {
  checkedAt: string;
  mode: "dry-run";
  destructiveActionsPerformed: false;
  complete: boolean;
  limits: {
    maxCandidates: number;
    gracePeriodMs: number;
    maxDurationMs: number;
    lockTimeoutSeconds: number;
  };
  scannedCandidates: number;
  eligibleCandidates: AssetGcCandidatePreview[];
  waitingCandidates: AssetGcCandidatePreview[];
  referencedCandidates: string[];
  missingCandidates: string[];
  invalidCandidates: string[];
  lockTimeouts: number;
  plannedRemovals: {
    count: number;
    byteSize: number;
  };
}

interface NormalizedOptions {
  maxDurationMs: number;
  lockTimeoutSeconds: number;
}

function normalizeOptions(options: AssetGcOperationOptions): NormalizedOptions {
  const maxDurationMs = options.maxDurationMs ?? DEFAULT_MAX_DURATION_MS;
  const lockTimeoutSeconds = options.lockTimeoutSeconds ?? DEFAULT_LOCK_TIMEOUT_SECONDS;

  if (!Number.isSafeInteger(maxDurationMs) || maxDurationMs < 1_000 || maxDurationMs > MAX_DURATION_MS) {
    throw new RangeError(`maxDurationMs must be between 1000 and ${MAX_DURATION_MS}.`);
  }
  if (!Number.isFinite(lockTimeoutSeconds) || lockTimeoutSeconds <= 0 || lockTimeoutSeconds > 10) {
    throw new RangeError("lockTimeoutSeconds must be greater than 0 and no more than 10.");
  }

  return { maxDurationMs, lockTimeoutSeconds };
}

function validateObjectLimit(value: number, name: string): void {
  if (!Number.isSafeInteger(value) || value < 1 || value > MAX_ASSET_GC_OBJECTS) {
    throw new RangeError(`${name} must be an integer between 1 and ${MAX_ASSET_GC_OBJECTS}.`);
  }
}

async function clearCandidate(lockedDb: Kysely<DatabaseSchema>, storageKey: string): Promise<boolean> {
  const result = await lockedDb
    .deleteFrom("asset_gc_candidates")
    .where("storage_key", "=", storageKey)
    .executeTakeFirst();
  return result.numDeletedRows > 0n;
}

async function hasLiveReference(lockedDb: Kysely<DatabaseSchema>, storageKey: string): Promise<boolean> {
  const reference = await lockedDb
    .selectFrom("assets")
    .select("id")
    .where("storage_key", "=", storageKey)
    .limit(1)
    .executeTakeFirst();
  return reference !== undefined;
}

/**
 * Records a durable first-seen timestamp for each currently unreferenced object.
 * Every per-object filesystem check, reference query and journal update runs
 * while holding the same MariaDB lock used by upload publishers.
 *
 * This mode mutates only the candidate journal. It never modifies asset rows
 * or filesystem objects.
 */
export async function observeAssetGcCandidates(
  db: Kysely<DatabaseSchema>,
  storage: Pick<AssetStorage, "listObjects" | "getObjectInfo">,
  options: ObserveAssetGcCandidatesOptions,
): Promise<AssetGcObservationReport> {
  validateObjectLimit(options.maxObjects, "maxObjects");
  const normalized = normalizeOptions(options);
  const startedAt = Date.now();
  const maxFilesystemEntries = options.maxObjects * 20;
  const listing = await storage.listObjects(options.maxObjects, maxFilesystemEntries);

  let scannedObjects = 0;
  let trackedCandidates = 0;
  let newCandidates = 0;
  let refreshedCandidates = 0;
  let referencedObjects = 0;
  let clearedReferencedCandidates = 0;
  let missingObjects = 0;
  let clearedMissingCandidates = 0;
  let lockTimeouts = 0;
  let timeBudgetComplete = Date.now() - startedAt < normalized.maxDurationMs;
  const invalidStorageKeys: string[] = [];

  for (const object of listing.objects) {
    if (Date.now() - startedAt >= normalized.maxDurationMs) {
      timeBudgetComplete = false;
      break;
    }

    try {
      const outcome = await withAssetObjectLock(
        db,
        object.storageKey,
        async (lockedDb) => {
          const currentObject = await storage.getObjectInfo(object.storageKey);
          if (currentObject === null) {
            const cleared = await clearCandidate(lockedDb, object.storageKey);
            return { kind: "missing" as const, cleared };
          }

          if (await hasLiveReference(lockedDb, object.storageKey)) {
            const cleared = await clearCandidate(lockedDb, object.storageKey);
            return { kind: "referenced" as const, cleared };
          }

          const existing = await lockedDb
            .selectFrom("asset_gc_candidates")
            .select("storage_key")
            .where("storage_key", "=", object.storageKey)
            .executeTakeFirst();
          const now = new Date();

          if (existing) {
            await lockedDb
              .updateTable("asset_gc_candidates")
              .set({ last_seen_at: now, byte_size: currentObject.byteSize })
              .where("storage_key", "=", object.storageKey)
              .execute();
            return { kind: "refreshed" as const };
          }

          await lockedDb
            .insertInto("asset_gc_candidates")
            .values({
              storage_key: object.storageKey,
              first_seen_at: now,
              last_seen_at: now,
              byte_size: currentObject.byteSize,
            })
            .execute();
          return { kind: "new" as const };
        },
        normalized.lockTimeoutSeconds,
      );

      scannedObjects += 1;
      switch (outcome.kind) {
        case "new":
          trackedCandidates += 1;
          newCandidates += 1;
          break;
        case "refreshed":
          trackedCandidates += 1;
          refreshedCandidates += 1;
          break;
        case "referenced":
          referencedObjects += 1;
          if (outcome.cleared) clearedReferencedCandidates += 1;
          break;
        case "missing":
          missingObjects += 1;
          if (outcome.cleared) clearedMissingCandidates += 1;
          break;
      }
    } catch (error) {
      if (error instanceof AssetObjectLockTimeoutError) {
        lockTimeouts += 1;
        continue;
      }
      if (error instanceof AssetIntegrityError) {
        invalidStorageKeys.push(object.storageKey);
        continue;
      }
      throw error;
    }
  }

  const filesystemComplete = !listing.hasMore;
  const lockCoverageComplete = lockTimeouts === 0 && invalidStorageKeys.length === 0;
  const complete = filesystemComplete && timeBudgetComplete && lockCoverageComplete;

  return {
    checkedAt: new Date().toISOString(),
    mode: "observe",
    destructiveActionsPerformed: false,
    complete,
    limits: {
      maxObjects: options.maxObjects,
      maxFilesystemEntries,
      maxDurationMs: normalized.maxDurationMs,
      lockTimeoutSeconds: normalized.lockTimeoutSeconds,
    },
    scanCoverage: {
      filesystemComplete,
      timeBudgetComplete,
      lockCoverageComplete,
    },
    scannedObjects,
    ignoredFilesystemEntries: listing.ignoredEntries,
    trackedCandidates,
    newCandidates,
    refreshedCandidates,
    referencedObjects,
    clearedReferencedCandidates,
    missingObjects,
    clearedMissingCandidates,
    invalidStorageKeys,
    lockTimeouts,
  };
}

/**
 * Produces a read-only preview from the durable candidate journal.
 * It rechecks file existence and MariaDB references under the per-object lock,
 * but never updates the journal or deletes an object.
 */
export async function previewAssetGcCandidates(
  db: Kysely<DatabaseSchema>,
  storage: Pick<AssetStorage, "getObjectInfo">,
  options: PreviewAssetGcCandidatesOptions,
): Promise<AssetGcPreviewReport> {
  validateObjectLimit(options.maxCandidates, "maxCandidates");
  const normalized = normalizeOptions(options);
  if (
    !Number.isSafeInteger(options.gracePeriodMs) ||
    options.gracePeriodMs < 60_000 ||
    options.gracePeriodMs > 365 * 24 * 60 * 60 * 1000
  ) {
    throw new RangeError("gracePeriodMs must be between one minute and 365 days.");
  }

  const startedAt = Date.now();
  const now = new Date();
  const rows = await db
    .selectFrom("asset_gc_candidates")
    .selectAll()
    .orderBy("first_seen_at", "asc")
    .orderBy("storage_key", "asc")
    .limit(options.maxCandidates + 1)
    .execute();
  const journalComplete = rows.length <= options.maxCandidates;
  const candidates = rows.slice(0, options.maxCandidates);

  const eligibleCandidates: AssetGcCandidatePreview[] = [];
  const waitingCandidates: AssetGcCandidatePreview[] = [];
  const referencedCandidates: string[] = [];
  const missingCandidates: string[] = [];
  const invalidCandidates: string[] = [];
  let lockTimeouts = 0;
  let timeBudgetComplete = true;
  let scannedCandidates = 0;

  for (const candidate of candidates) {
    if (Date.now() - startedAt >= normalized.maxDurationMs) {
      timeBudgetComplete = false;
      break;
    }

    try {
      const result = await withAssetObjectLock(
        db,
        candidate.storage_key,
        async (lockedDb) => {
          // Reload the journal row after acquiring the lock. An uploader may
          // have cleared or reset it while this preview was waiting.
          const currentCandidate = await lockedDb
            .selectFrom("asset_gc_candidates")
            .selectAll()
            .where("storage_key", "=", candidate.storage_key)
            .executeTakeFirst();
          if (!currentCandidate) return { kind: "cleared" as const };

          const currentObject = await storage.getObjectInfo(candidate.storage_key);
          if (currentObject === null) return { kind: "missing" as const };
          if (await hasLiveReference(lockedDb, candidate.storage_key)) {
            return { kind: "referenced" as const };
          }

          const firstSeenAt = currentCandidate.first_seen_at;
          const lastSeenAt = currentCandidate.last_seen_at;
          const eligibleAt = new Date(firstSeenAt.getTime() + options.gracePeriodMs);
          const preview: AssetGcCandidatePreview = {
            storageKey: candidate.storage_key,
            byteSize: currentObject.byteSize,
            firstSeenAt: firstSeenAt.toISOString(),
            lastSeenAt: lastSeenAt.toISOString(),
            eligibleAt: eligibleAt.toISOString(),
          };
          return {
            kind: eligibleAt.getTime() <= now.getTime() ? ("eligible" as const) : ("waiting" as const),
            preview,
          };
        },
        normalized.lockTimeoutSeconds,
      );

      scannedCandidates += 1;
      switch (result.kind) {
        case "eligible":
          eligibleCandidates.push(result.preview);
          break;
        case "waiting":
          waitingCandidates.push(result.preview);
          break;
        case "referenced":
          referencedCandidates.push(candidate.storage_key);
          break;
        case "missing":
          missingCandidates.push(candidate.storage_key);
          break;
        case "cleared":
          break;
      }
    } catch (error) {
      if (error instanceof AssetObjectLockTimeoutError) {
        lockTimeouts += 1;
        continue;
      }
      if (error instanceof AssetIntegrityError) {
        invalidCandidates.push(candidate.storage_key);
        continue;
      }
      throw error;
    }
  }

  const complete =
    journalComplete && timeBudgetComplete && lockTimeouts === 0 && invalidCandidates.length === 0;
  const plannedByteSize = eligibleCandidates.reduce((total, candidate) => total + candidate.byteSize, 0);

  return {
    checkedAt: now.toISOString(),
    mode: "dry-run",
    destructiveActionsPerformed: false,
    complete,
    limits: {
      maxCandidates: options.maxCandidates,
      gracePeriodMs: options.gracePeriodMs,
      maxDurationMs: normalized.maxDurationMs,
      lockTimeoutSeconds: normalized.lockTimeoutSeconds,
    },
    scannedCandidates,
    eligibleCandidates,
    waitingCandidates,
    referencedCandidates,
    missingCandidates,
    invalidCandidates,
    lockTimeouts,
    plannedRemovals: {
      count: eligibleCandidates.length,
      byteSize: plannedByteSize,
    },
  };
}
