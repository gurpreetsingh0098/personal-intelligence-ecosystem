import { randomUUID } from "node:crypto";
import type { Readable } from "node:stream";
import type { Kysely, Selectable } from "kysely";
import type { AssetRole, ContentAssetDto } from "@pie/contracts/content";
import type { AssetsTable, DatabaseSchema } from "../db/types.js";
import { withAssetObjectLock } from "./asset-lifecycle-lock.js";
import type { AssetIntegrityResult, AssetStorage } from "./asset-store.js";

type AssetRow = Selectable<AssetsTable>;

export class ContentNotFoundError extends Error {
  constructor() {
    super("The content item does not exist.");
    this.name = "ContentNotFoundError";
  }
}

export class AssetNotFoundError extends Error {
  constructor() {
    super("The requested asset does not exist.");
    this.name = "AssetNotFoundError";
  }
}

export interface UploadAssetInput {
  contentId: string;
  filename: string;
  mediaType: string;
  role: AssetRole;
  stream: Readable;
  maxBytes: number;
}

export interface UploadAssetResult {
  asset: ContentAssetDto;
  duplicate: boolean;
}

function toDto(row: AssetRow): ContentAssetDto {
  return {
    id: row.id,
    role: row.role as AssetRole,
    filename: row.original_filename,
    mediaType: row.media_type,
    byteSize: row.byte_size,
    sha256: row.sha256,
    createdAt: row.created_at.toISOString(),
  };
}

function isDuplicateKeyError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const candidate = error as { code?: unknown; errno?: unknown };
  return candidate.code === "ER_DUP_ENTRY" || candidate.errno === 1062;
}

async function findDuplicate(
  db: Kysely<DatabaseSchema>,
  contentId: string,
  sha256: string,
  role: AssetRole,
): Promise<AssetRow | undefined> {
  return db
    .selectFrom("assets")
    .selectAll()
    .where("content_id", "=", contentId)
    .where("sha256", "=", sha256)
    .where("role", "=", role)
    .executeTakeFirst();
}

export async function uploadContentAsset(
  db: Kysely<DatabaseSchema>,
  storage: AssetStorage,
  input: UploadAssetInput,
): Promise<UploadAssetResult> {
  const content = await db
    .selectFrom("content_items")
    .select("id")
    .where("id", "=", input.contentId)
    .where("deleted_at", "is", null)
    .executeTakeFirst();
  if (!content) throw new ContentNotFoundError();

  const staged = await storage.stage(input.stream, input.maxBytes);
  try {
    return await withAssetObjectLock(db, staged.storageKey, async (lockedDb) => {
      const stored = await storage.publish(staged);
      const createdAt = new Date();

      // If an orphan candidate was already journaled, publishing the same
      // digest resets its grace clock. A successful reference insert clears it.
      await lockedDb
        .updateTable("asset_gc_candidates")
        .set({
          first_seen_at: createdAt,
          last_seen_at: createdAt,
          byte_size: stored.byteSize,
        })
        .where("storage_key", "=", stored.storageKey)
        .execute();

      const row = {
        id: randomUUID(),
        content_id: input.contentId,
        role: input.role,
        storage_key: stored.storageKey,
        original_filename: input.filename,
        media_type: input.mediaType,
        byte_size: stored.byteSize,
        sha256: stored.sha256,
        created_at: createdAt,
      };

      try {
        await lockedDb.insertInto("assets").values(row).execute();
        await lockedDb
          .deleteFrom("asset_gc_candidates")
          .where("storage_key", "=", stored.storageKey)
          .execute();
        return {
          asset: {
            id: row.id,
            role: row.role,
            filename: row.original_filename,
            mediaType: row.media_type,
            byteSize: row.byte_size,
            sha256: row.sha256,
            createdAt: createdAt.toISOString(),
          },
          duplicate: false,
        };
      } catch (error) {
        if (!isDuplicateKeyError(error)) throw error;
        const existing = await findDuplicate(lockedDb, input.contentId, stored.sha256, input.role);
        if (!existing) throw error;
        await lockedDb
          .deleteFrom("asset_gc_candidates")
          .where("storage_key", "=", stored.storageKey)
          .execute();
        return { asset: toDto(existing), duplicate: true };
      }
    });
  } finally {
    await storage.discard(staged);
  }
}

export async function getAssetRecord(db: Kysely<DatabaseSchema>, assetId: string): Promise<AssetRow> {
  const asset = await db.selectFrom("assets").selectAll().where("id", "=", assetId).executeTakeFirst();
  if (!asset) throw new AssetNotFoundError();
  return asset;
}

export async function verifyAssetRecord(
  db: Kysely<DatabaseSchema>,
  storage: AssetStorage,
  assetId: string,
  maxBytes: number,
): Promise<AssetIntegrityResult & { asset: ContentAssetDto }> {
  const asset = await getAssetRecord(db, assetId);
  const integrity = await storage.verify(asset.storage_key, asset.sha256, asset.byte_size, maxBytes);
  return { asset: toDto(asset), ...integrity };
}
