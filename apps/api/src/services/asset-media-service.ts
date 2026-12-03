import { randomUUID } from "node:crypto";
import type { Kysely, Selectable } from "kysely";
import type { ContentMediaAssetDto } from "@pie/contracts/content";
import type { AssetMediaTable, DatabaseSchema } from "../db/types.js";

type AssetMediaRow = Selectable<AssetMediaTable>;

export interface CreateAssetMediaInput {
  contentId: string;
  originalAssetId: string;
  previewAssetId: string | null;
  mediaKind: "image" | "video" | "unsupported";
  processingStatus: "ready" | "unsupported" | "failed";
  detectedMediaType: string | null;
  width: number | null;
  height: number | null;
  durationMs: number | null;
  codec: string | null;
}

function toDto(row: AssetMediaRow): ContentMediaAssetDto {
  return {
    id: row.id,
    originalAssetId: row.original_asset_id,
    previewAssetId: row.preview_asset_id,
    mediaKind: row.media_kind,
    processingStatus: row.processing_status,
    detectedMediaType: row.detected_media_type,
    width: row.width,
    height: row.height,
    durationMs: row.duration_ms,
    codec: row.codec,
    sortOrder: row.sort_order,
    createdAt: row.created_at.toISOString(),
  };
}

export async function getAssetMediaForOriginal(
  db: Kysely<DatabaseSchema>,
  originalAssetId: string,
): Promise<ContentMediaAssetDto | undefined> {
  const row = await db
    .selectFrom("asset_media")
    .selectAll()
    .where("original_asset_id", "=", originalAssetId)
    .executeTakeFirst();
  return row ? toDto(row) : undefined;
}

export async function createAssetMediaRecord(
  db: Kysely<DatabaseSchema>,
  input: CreateAssetMediaInput,
): Promise<ContentMediaAssetDto> {
  return db.transaction().execute(async (transaction) => {
    const content = await transaction
      .selectFrom("content_items")
      .select("id")
      .where("id", "=", input.contentId)
      .where("deleted_at", "is", null)
      .forUpdate()
      .executeTakeFirst();
    if (!content) throw new Error("The active capture no longer exists.");

    const original = await transaction
      .selectFrom("assets")
      .select(["id", "role", "content_id"])
      .where("id", "=", input.originalAssetId)
      .forUpdate()
      .executeTakeFirst();
    if (!original || original.content_id !== input.contentId || original.role !== "original") {
      throw new Error("The original asset does not belong to this capture.");
    }

    const existing = await transaction
      .selectFrom("asset_media")
      .selectAll()
      .where("original_asset_id", "=", input.originalAssetId)
      .executeTakeFirst();
    if (existing && existing.processing_status !== "failed") return toDto(existing);

    if (input.processingStatus === "ready" && input.detectedMediaType) {
      await transaction
        .updateTable("assets")
        .set({ media_type: input.detectedMediaType })
        .where("id", "=", input.originalAssetId)
        .execute();
    }

    if (input.previewAssetId) {
      const preview = await transaction
        .selectFrom("assets")
        .select(["id", "role", "content_id"])
        .where("id", "=", input.previewAssetId)
        .executeTakeFirst();
      const expectedRole = input.mediaKind === "image" ? "thumbnail" : "preview";
      if (!preview || preview.content_id !== input.contentId || preview.role !== expectedRole) {
        throw new Error("The preview asset does not match the media record.");
      }
    }

    if (existing) {
      const updatedAt = new Date();
      await transaction
        .updateTable("asset_media")
        .set({
          preview_asset_id: input.previewAssetId,
          media_kind: input.mediaKind,
          processing_status: input.processingStatus,
          detected_media_type: input.detectedMediaType,
          width: input.width,
          height: input.height,
          duration_ms: input.durationMs,
          codec: input.codec,
          updated_at: updatedAt,
        })
        .where("id", "=", existing.id)
        .execute();
      const updated = await transaction
        .selectFrom("asset_media")
        .selectAll()
        .where("id", "=", existing.id)
        .executeTakeFirstOrThrow();
      return toDto(updated);
    }

    const maxOrder = await transaction
      .selectFrom("asset_media")
      .select(({ fn }) => fn.max<number>("sort_order").as("max_order"))
      .where("content_id", "=", input.contentId)
      .executeTakeFirstOrThrow();
    const createdAt = new Date();
    const row = {
      id: randomUUID(),
      content_id: input.contentId,
      original_asset_id: input.originalAssetId,
      preview_asset_id: input.previewAssetId,
      media_kind: input.mediaKind,
      processing_status: input.processingStatus,
      detected_media_type: input.detectedMediaType,
      width: input.width,
      height: input.height,
      duration_ms: input.durationMs,
      codec: input.codec,
      sort_order: Number(maxOrder.max_order ?? -1) + 1,
      created_at: createdAt,
      updated_at: createdAt,
    };
    await transaction.insertInto("asset_media").values(row).execute();
    return {
      id: row.id,
      originalAssetId: row.original_asset_id,
      previewAssetId: row.preview_asset_id,
      mediaKind: row.media_kind,
      processingStatus: row.processing_status,
      detectedMediaType: row.detected_media_type,
      width: row.width,
      height: row.height,
      durationMs: row.duration_ms,
      codec: row.codec,
      sortOrder: row.sort_order,
      createdAt: createdAt.toISOString(),
    };
  });
}

export async function getInlinePreviewRecord(
  db: Kysely<DatabaseSchema>,
  previewAssetId: string,
): Promise<{ contentId: string; role: "thumbnail" | "preview" } | undefined> {
  const row = await db
    .selectFrom("asset_media")
    .innerJoin("content_items", "content_items.id", "asset_media.content_id")
    .select(["asset_media.content_id", "asset_media.media_kind"])
    .where("asset_media.preview_asset_id", "=", previewAssetId)
    .where("asset_media.processing_status", "=", "ready")
    .where("content_items.deleted_at", "is", null)
    .executeTakeFirst();
  if (!row) return undefined;
  return { contentId: row.content_id, role: row.media_kind === "image" ? "thumbnail" : "preview" };
}

export async function getPlayableVideoRecord(
  db: Kysely<DatabaseSchema>,
  originalAssetId: string,
): Promise<boolean> {
  const row = await db
    .selectFrom("asset_media")
    .innerJoin("content_items", "content_items.id", "asset_media.content_id")
    .select("asset_media.original_asset_id")
    .where("asset_media.original_asset_id", "=", originalAssetId)
    .where("asset_media.media_kind", "=", "video")
    .where("asset_media.processing_status", "=", "ready")
    .where("content_items.deleted_at", "is", null)
    .executeTakeFirst();
  return Boolean(row);
}
