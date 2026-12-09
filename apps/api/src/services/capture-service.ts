import { createHash, randomUUID } from "node:crypto";
import { sql, type Kysely, type Selectable } from "kysely";
import type { CreateCaptureInput } from "@pie/contracts/capture";
import type { ContentDetailDto, ContentItemDto } from "@pie/contracts/content";
import type { ContentItemsTable, DatabaseSchema } from "../db/types.js";
import { listContentCreatorAttributions } from "./creator-service.js";

type ContentRow = Selectable<ContentItemsTable>;

export interface CaptureResult {
  item: ContentItemDto;
  duplicate: boolean;
}

export class IdempotencyConflictError extends Error {
  constructor() {
    super("The Idempotency-Key has already been used with a different request.");
    this.name = "IdempotencyConflictError";
  }
}

function sha256(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function hideIncompleteWhatsAppContent() {
  return sql<boolean>`NOT EXISTS (
    SELECT 1
    FROM whatsapp_import_batches AS pending_batch
    WHERE pending_batch.status <> 'complete'
      AND (
        pending_batch.container_content_id = content_items.id
        OR EXISTS (
          SELECT 1
          FROM whatsapp_source_messages AS pending_message
          WHERE pending_message.batch_id = pending_batch.id
            AND pending_message.content_id = content_items.id
        )
        OR EXISTS (
          SELECT 1
          FROM whatsapp_source_message_links AS pending_link
          INNER JOIN whatsapp_source_messages AS pending_message
            ON pending_message.id = pending_link.source_message_id
          WHERE pending_message.batch_id = pending_batch.id
            AND pending_link.content_id = content_items.id
        )
      )
      AND NOT EXISTS (
        SELECT 1
        FROM source_records AS independent_source
        WHERE independent_source.content_id = content_items.id
          AND (
            independent_source.integration IS NULL
            OR independent_source.integration <> 'whatsapp_export'
          )
      )
      AND NOT EXISTS (
        SELECT 1
        FROM whatsapp_source_message_links AS completed_link
        INNER JOIN whatsapp_source_messages AS completed_message
          ON completed_message.id = completed_link.source_message_id
        INNER JOIN whatsapp_import_batches AS completed_batch
          ON completed_batch.id = completed_message.batch_id
        WHERE completed_link.content_id = content_items.id
          AND completed_batch.status = 'complete'
      )
  )`;
}

export function normalizeCaptureUrl(value: string): string {
  const url = new URL(value.trim());
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("Only HTTP(S) URLs can be captured.");
  }
  if (url.username || url.password) {
    throw new Error("URLs containing embedded credentials cannot be captured.");
  }

  url.hash = "";
  for (const key of [...url.searchParams.keys()]) {
    if (/^utm_/i.test(key) || ["fbclid", "gclid", "igshid"].includes(key.toLowerCase())) {
      url.searchParams.delete(key);
    }
  }
  url.searchParams.sort();
  return url.toString();
}

function toDto(row: ContentRow): ContentItemDto {
  return {
    id: row.id,
    kind: row.kind,
    status: row.status,
    title: row.title,
    summary: row.summary,
    rawText: row.raw_text,
    canonicalUrl: row.canonical_url,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

function defaultTitle(input: CreateCaptureInput, canonicalUrl: string | null): string {
  if (canonicalUrl) return new URL(canonicalUrl).hostname;
  const firstLine = input.text?.split(/\r?\n/, 1)[0]?.trim();
  return (firstLine || "Saved note").slice(0, 512);
}

function sourceValues(
  input: CreateCaptureInput,
  sourceId: string,
  contentId: string,
  idempotencyHash: string | null,
  requestHash: string | null,
) {
  return {
    id: sourceId,
    content_id: contentId,
    platform: input.platformHint ?? (input.url ? "web" : "manual"),
    original_url: input.url ?? null,
    integration: input.sourceContext?.integration ?? null,
    external_message_id: input.sourceContext?.externalMessageId ?? null,
    sender_label: input.sourceContext?.senderLabel ?? null,
    captured_at: input.sourceContext?.capturedAt ? new Date(input.sourceContext.capturedAt) : new Date(),
    idempotency_key: idempotencyHash,
    request_hash: requestHash,
  };
}

async function findByIdempotency(
  db: Kysely<DatabaseSchema>,
  idempotencyHash: string,
): Promise<{ item: ContentRow; requestHash: string | null } | undefined> {
  const row = await db
    .selectFrom("source_records")
    .innerJoin("content_items", "content_items.id", "source_records.content_id")
    .select([
      "content_items.id",
      "content_items.kind",
      "content_items.status",
      "content_items.title",
      "content_items.summary",
      "content_items.raw_text",
      "content_items.canonical_url",
      "content_items.canonical_url_hash",
      "content_items.created_at",
      "content_items.updated_at",
      "content_items.deleted_at",
      "source_records.request_hash",
    ])
    .where("source_records.idempotency_key", "=", idempotencyHash)
    .executeTakeFirst();

  if (!row) return undefined;

  return {
    item: {
      id: row.id,
      kind: row.kind,
      status: row.status,
      title: row.title,
      summary: row.summary,
      raw_text: row.raw_text,
      canonical_url: row.canonical_url,
      canonical_url_hash: row.canonical_url_hash,
      created_at: row.created_at,
      updated_at: row.updated_at,
      deleted_at: row.deleted_at,
    },
    requestHash: row.request_hash,
  };
}

async function findByUrlHash(db: Kysely<DatabaseSchema>, urlHash: string): Promise<ContentRow | undefined> {
  return db
    .selectFrom("content_items")
    .selectAll()
    .where("canonical_url_hash", "=", urlHash)
    .where("deleted_at", "is", null)
    .executeTakeFirst();
}

function isDuplicateKeyError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const candidate = error as { code?: unknown; errno?: unknown };
  return candidate.code === "ER_DUP_ENTRY" || candidate.errno === 1062;
}

async function recordDuplicateSource(
  db: Kysely<DatabaseSchema>,
  input: CreateCaptureInput,
  existing: ContentRow,
  idempotencyHash: string | null,
  requestHash: string | null,
): Promise<CaptureResult> {
  try {
    await db
      .insertInto("source_records")
      .values(sourceValues(input, randomUUID(), existing.id, idempotencyHash, requestHash))
      .execute();
  } catch (error) {
    if (isDuplicateKeyError(error) && idempotencyHash) {
      const prior = await findByIdempotency(db, idempotencyHash);
      if (prior) {
        if (prior.requestHash !== requestHash) throw new IdempotencyConflictError();
        return { item: toDto(prior.item), duplicate: true };
      }
    }
    throw error;
  }

  return { item: toDto(existing), duplicate: true };
}

export async function createCapture(
  db: Kysely<DatabaseSchema>,
  input: CreateCaptureInput,
  idempotencyKey?: string,
): Promise<CaptureResult> {
  const canonicalUrl = input.url ? normalizeCaptureUrl(input.url) : null;
  const urlHash = canonicalUrl ? sha256(canonicalUrl) : null;
  const idempotencyHash = idempotencyKey ? sha256(idempotencyKey.trim()) : null;
  const requestFingerprint = idempotencyHash ? sha256(JSON.stringify({ ...input, url: canonicalUrl })) : null;

  if (idempotencyHash) {
    const existing = await findByIdempotency(db, idempotencyHash);
    if (existing) {
      if (existing.requestHash !== requestFingerprint) throw new IdempotencyConflictError();
      return { item: toDto(existing.item), duplicate: true };
    }
  }

  if (urlHash) {
    const existing = await findByUrlHash(db, urlHash);
    if (existing) {
      if (existing.canonical_url !== canonicalUrl) {
        throw new Error("Canonical URL hash collision detected.");
      }
      return recordDuplicateSource(db, input, existing, idempotencyHash, requestFingerprint);
    }
  }

  const contentId = randomUUID();
  const now = new Date();
  try {
    await db.transaction().execute(async (trx) => {
      await trx
        .insertInto("content_items")
        .values({
          id: contentId,
          kind: input.url ? "link" : "text",
          status: "received",
          title: defaultTitle(input, canonicalUrl),
          summary: null,
          raw_text: input.text ?? null,
          canonical_url: canonicalUrl,
          canonical_url_hash: urlHash,
          created_at: now,
          updated_at: now,
        })
        .execute();

      await trx
        .insertInto("source_records")
        .values(sourceValues(input, randomUUID(), contentId, idempotencyHash, requestFingerprint))
        .execute();
    });
  } catch (error) {
    if (!isDuplicateKeyError(error)) throw error;

    if (idempotencyHash) {
      const existing = await findByIdempotency(db, idempotencyHash);
      if (existing) {
        if (existing.requestHash !== requestFingerprint) throw new IdempotencyConflictError();
        return { item: toDto(existing.item), duplicate: true };
      }
    }

    if (urlHash) {
      const existing = await findByUrlHash(db, urlHash);
      if (existing && existing.canonical_url === canonicalUrl) {
        return recordDuplicateSource(db, input, existing, idempotencyHash, requestFingerprint);
      }
    }

    throw error;
  }

  const created = await db
    .selectFrom("content_items")
    .selectAll()
    .where("id", "=", contentId)
    .executeTakeFirstOrThrow();

  return { item: toDto(created), duplicate: false };
}

export interface InboxQueryOptions {
  limit?: number;
  offset?: number;
  query?: string;
  kind?: "link" | "text";
}

export interface InboxResult {
  items: ContentItemDto[];
  total: number;
}

export async function softDeleteContent(db: Kysely<DatabaseSchema>, id: string): Promise<boolean> {
  const existing = await db
    .selectFrom("content_items")
    .select(["id", "deleted_at"])
    .where("id", "=", id)
    .executeTakeFirst();

  if (!existing) return false;
  if (existing.deleted_at) return true;

  const now = new Date();
  await db
    .updateTable("content_items")
    .set({ deleted_at: now, updated_at: now })
    .where("id", "=", id)
    .where("deleted_at", "is", null)
    .execute();

  return true;
}

export async function restoreContent(db: Kysely<DatabaseSchema>, id: string): Promise<boolean> {
  const existing = await db.selectFrom("content_items").select("id").where("id", "=", id).executeTakeFirst();

  if (!existing) return false;

  await db
    .updateTable("content_items")
    .set({ deleted_at: null, updated_at: new Date() })
    .where("id", "=", id)
    .where("deleted_at", "is not", null)
    .execute();

  return true;
}

export async function getTrash(
  db: Kysely<DatabaseSchema>,
  options: { limit?: number; offset?: number } = {},
): Promise<InboxResult> {
  const limit = options.limit ?? 50;
  const offset = options.offset ?? 0;
  const count = await db
    .selectFrom("content_items")
    .select(({ fn }) => fn.countAll<number>().as("total"))
    .where("deleted_at", "is not", null)
    .executeTakeFirstOrThrow();
  const rows = await db
    .selectFrom("content_items")
    .selectAll()
    .where("deleted_at", "is not", null)
    .orderBy("deleted_at", "desc")
    .orderBy("id", "desc")
    .limit(limit)
    .offset(offset)
    .execute();

  return { items: rows.map(toDto), total: Number(count.total) };
}

function buildFullTextExpression(query: string): string {
  const tokens =
    query
      .normalize("NFKC")
      .toLowerCase()
      .match(/[\p{L}\p{N}]{3,}/gu) ?? [];
  return [...new Set(tokens)].map((token) => `+${token}*`).join(" ");
}

async function searchInbox(
  db: Kysely<DatabaseSchema>,
  query: string,
  options: InboxQueryOptions,
): Promise<InboxResult> {
  const expression = buildFullTextExpression(query);
  if (!expression) return { items: [], total: 0 };

  const contentMatch = sql<number>`MATCH(content_items.title, content_items.summary, content_items.raw_text, content_items.canonical_url) AGAINST (${expression} IN BOOLEAN MODE)`;
  const extractionMatch = sql<number>`MATCH(web_extractions.title, web_extractions.extracted_text) AGAINST (${expression} IN BOOLEAN MODE)`;
  const searchHits = sql<{ id: string; relevance: number }>`
    SELECT content_matches.id, MAX(content_matches.relevance) AS relevance
    FROM (
      SELECT content_items.id AS id, ${contentMatch} AS relevance
      FROM content_items
      WHERE content_items.deleted_at IS NULL
        AND ${contentMatch} > 0
      UNION ALL
      SELECT content_items.id AS id, ${extractionMatch} AS relevance
      FROM web_extractions
      INNER JOIN content_items ON content_items.id = web_extractions.content_id
      WHERE content_items.deleted_at IS NULL
        AND ${extractionMatch} > 0
    ) AS content_matches
    GROUP BY content_matches.id
  `;
  const kindFilter = options.kind ? sql`AND content_items.kind = ${options.kind}` : sql``;

  const countResult = await sql<{ total: number | string }>`
    SELECT COUNT(*) AS total
    FROM (${searchHits}) AS search_hits
    INNER JOIN content_items ON content_items.id = search_hits.id
    WHERE content_items.deleted_at IS NULL
      AND ${hideIncompleteWhatsAppContent()}
      ${kindFilter}
  `.execute(db);

  const rows = await sql<ContentRow>`
    SELECT content_items.*
    FROM (${searchHits}) AS search_hits
    INNER JOIN content_items ON content_items.id = search_hits.id
    WHERE content_items.deleted_at IS NULL
      AND ${hideIncompleteWhatsAppContent()}
      ${kindFilter}
    ORDER BY search_hits.relevance DESC, content_items.created_at DESC, content_items.id DESC
    LIMIT ${options.limit ?? 50}
    OFFSET ${options.offset ?? 0}
  `.execute(db);

  return {
    items: rows.rows.map(toDto),
    total: Number(countResult.rows[0]?.total ?? 0),
  };
}

export async function getInbox(
  db: Kysely<DatabaseSchema>,
  options: InboxQueryOptions = {},
): Promise<InboxResult> {
  const limit = options.limit ?? 50;
  const offset = options.offset ?? 0;
  const query = options.query?.trim();

  if (query) {
    return searchInbox(db, query, { ...options, limit, offset });
  }

  const countQuery = db
    .selectFrom("content_items")
    .select(({ fn }) => fn.countAll<number>().as("total"))
    .where("deleted_at", "is", null)
    .where(hideIncompleteWhatsAppContent());
  const itemQuery = db
    .selectFrom("content_items")
    .selectAll()
    .where("deleted_at", "is", null)
    .where(hideIncompleteWhatsAppContent());
  const countResult = options.kind
    ? await countQuery.where("kind", "=", options.kind).executeTakeFirstOrThrow()
    : await countQuery.executeTakeFirstOrThrow();
  const rows = await (options.kind ? itemQuery.where("kind", "=", options.kind) : itemQuery)
    .orderBy("created_at", "desc")
    .orderBy("id", "desc")
    .limit(limit)
    .offset(offset)
    .execute();

  return { items: rows.map(toDto), total: Number(countResult.total) };
}

export async function getContent(
  db: Kysely<DatabaseSchema>,
  id: string,
): Promise<ContentDetailDto | undefined> {
  const item = await db
    .selectFrom("content_items")
    .selectAll()
    .where("id", "=", id)
    .where("deleted_at", "is", null)
    .where(hideIncompleteWhatsAppContent())
    .executeTakeFirst();
  if (!item) return undefined;

  const sources = await db
    .selectFrom("source_records")
    .select(["id", "platform", "original_url", "integration", "sender_label", "captured_at"])
    .where("content_id", "=", id)
    .orderBy("captured_at", "desc")
    .orderBy("id", "desc")
    .execute();

  const assets = await db
    .selectFrom("assets")
    .select(["id", "role", "original_filename", "media_type", "byte_size", "sha256", "created_at"])
    .where("content_id", "=", id)
    .orderBy("created_at", "asc")
    .orderBy("id", "asc")
    .execute();

  const mediaAssets = await db
    .selectFrom("asset_media")
    .selectAll()
    .where("content_id", "=", id)
    .orderBy("sort_order", "asc")
    .orderBy("id", "asc")
    .execute();

  const extractions = await db
    .selectFrom("web_extractions")
    .selectAll()
    .where("content_id", "=", id)
    .orderBy("extracted_at", "desc")
    .orderBy("id", "desc")
    .limit(10)
    .execute();
  const creatorAttributions = await listContentCreatorAttributions(db, id);

  return {
    item: toDto(item),
    creatorAttributions,
    sources: sources.map((source) => ({
      id: source.id,
      platform: source.platform,
      originalUrl: source.original_url,
      integration: source.integration,
      senderLabel: source.sender_label,
      capturedAt: source.captured_at.toISOString(),
    })),
    assets: assets
      .filter((asset) => asset.role === "original" || asset.role === "transcript")
      .map((asset) => ({
        id: asset.id,
        role: asset.role,
        filename: asset.original_filename,
        mediaType: asset.media_type,
        byteSize: asset.byte_size,
        sha256: asset.sha256,
        createdAt: asset.created_at.toISOString(),
      })),
    mediaAssets: mediaAssets.map((asset) => ({
      id: asset.id,
      originalAssetId: asset.original_asset_id,
      previewAssetId: asset.preview_asset_id,
      mediaKind: asset.media_kind,
      processingStatus: asset.processing_status,
      detectedMediaType: asset.detected_media_type,
      width: asset.width,
      height: asset.height,
      durationMs: asset.duration_ms,
      codec: asset.codec,
      sortOrder: asset.sort_order,
      createdAt: asset.created_at.toISOString(),
    })),
    extractions: extractions.map((extraction) => ({
      id: extraction.id,
      sourceUrl: extraction.source_url,
      finalUrl: extraction.final_url,
      extractor: extraction.extractor as "trafilatura",
      extractorVersion: extraction.extractor_version,
      title: extraction.title,
      author: extraction.author,
      publishedDate: extraction.published_date,
      language: extraction.language,
      text: extraction.extracted_text,
      wordCount: extraction.word_count,
      contentSha256: extraction.content_sha256,
      extractedAt: extraction.extracted_at.toISOString(),
    })),
  };
}
