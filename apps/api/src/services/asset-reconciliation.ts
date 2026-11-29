import type { Kysely } from "kysely";
import type { DatabaseSchema } from "../db/types.js";
import { AssetIntegrityError, type AssetStorage, type StoredAssetObject } from "./asset-store.js";

export interface ReconcileAssetStoreOptions {
  maxObjects: number;
}

export interface AssetReconciliationReport {
  checkedAt: string;
  mode: "read-only";
  destructiveActionsPerformed: false;
  complete: boolean;
  limits: {
    maxObjects: number;
    maxFilesystemEntries: number;
  };
  scanned: {
    filesystemEntries: number;
    storedObjects: number;
    uniqueReferences: number;
  };
  scanCoverage: {
    filesystemComplete: boolean;
    referencesComplete: boolean;
  };
  ignoredFilesystemEntries: number;
  unreferencedObjects: StoredAssetObject[];
  missingReferencedObjects: string[];
  invalidReferencedStorageKeys: string[];
}

const MAX_RECONCILIATION_OBJECTS = 10_000;

export async function reconcileAssetStore(
  db: Kysely<DatabaseSchema>,
  storage: Pick<AssetStorage, "listObjects" | "getObjectInfo">,
  options: ReconcileAssetStoreOptions,
): Promise<AssetReconciliationReport> {
  const { maxObjects } = options;
  if (!Number.isSafeInteger(maxObjects) || maxObjects < 1 || maxObjects > MAX_RECONCILIATION_OBJECTS) {
    throw new RangeError(`maxObjects must be an integer between 1 and ${MAX_RECONCILIATION_OBJECTS}.`);
  }

  // Count directory entries as well as valid objects so a damaged store cannot
  // force an unbounded scan through malformed names.
  const maxFilesystemEntries = maxObjects * 20;
  const [listing, referenceRows] = await Promise.all([
    storage.listObjects(maxObjects, maxFilesystemEntries),
    db
      .selectFrom("assets")
      .select("storage_key")
      .distinct()
      .orderBy("storage_key", "asc")
      .limit(maxObjects + 1)
      .execute(),
  ]);

  const referencesTruncated = referenceRows.length > maxObjects;
  const storageKeys = referenceRows.slice(0, maxObjects).map((row) => row.storage_key);
  const referencedKeys = new Set(storageKeys);
  // An incomplete reference scan cannot establish that any object is orphaned.
  const unreferencedObjects = referencesTruncated
    ? []
    : listing.objects.filter((object) => !referencedKeys.has(object.storageKey));
  const missingReferencedObjects: string[] = [];
  const invalidReferencedStorageKeys: string[] = [];

  // Keep filesystem metadata checks sequential and bounded. This is an
  // operator-initiated diagnostic, not an upload or request-path operation.
  for (const storageKey of storageKeys) {
    try {
      const object = await storage.getObjectInfo(storageKey);
      if (object === null) missingReferencedObjects.push(storageKey);
    } catch (error) {
      if (error instanceof AssetIntegrityError) {
        invalidReferencedStorageKeys.push(storageKey);
        continue;
      }
      throw error;
    }
  }

  return {
    checkedAt: new Date().toISOString(),
    mode: "read-only",
    destructiveActionsPerformed: false,
    complete: !listing.hasMore && !referencesTruncated,
    scanCoverage: {
      filesystemComplete: !listing.hasMore,
      referencesComplete: !referencesTruncated,
    },
    limits: {
      maxObjects,
      maxFilesystemEntries,
    },
    scanned: {
      filesystemEntries: listing.scannedEntries,
      storedObjects: listing.objects.length,
      uniqueReferences: storageKeys.length,
    },
    ignoredFilesystemEntries: listing.ignoredEntries,
    unreferencedObjects,
    missingReferencedObjects,
    invalidReferencedStorageKeys,
  };
}
