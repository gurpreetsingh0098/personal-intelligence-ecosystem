import { createHash, randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import type { Kysely, Selectable } from "kysely";
import { normalizeCaptureUrl } from "./capture-service.js";
import { uploadContentAsset } from "./asset-service.js";
import type { AssetStorage } from "./asset-store.js";
import type {
  WhatsAppImportBatchesTable,
  WhatsAppImportRequestsTable,
  WhatsAppSourceMessagesTable,
  DatabaseSchema,
} from "../db/types.js";
import { WHATSAPP_IMPORT_LIMITS, type ParsedWhatsAppExport } from "./whatsapp-export-parser.js";

type ImportBatchRow = Selectable<WhatsAppImportBatchesTable>;
type ImportRequestRow = Selectable<WhatsAppImportRequestsTable>;
type SourceMessageRow = Selectable<WhatsAppSourceMessagesTable>;

export class WhatsAppImportIdempotencyConflictError extends Error {
  constructor() {
    super("The Idempotency-Key has already been used for a different WhatsApp export.");
    this.name = "WhatsAppImportIdempotencyConflictError";
  }
}

export interface WhatsAppImportCommitResult {
  batchId: string;
  containerContentId: string;
  duplicate: boolean;
  status: "complete";
  conversationLabel: string | null;
  messageCount: number;
  urlCount: number;
  attachmentCount: number;
  duplicateMessageCount: number;
  createdAt: string;
}

function sha256(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function isDuplicateKeyError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const candidate = error as { code?: unknown; errno?: unknown };
  return candidate.code === "ER_DUP_ENTRY" || candidate.errno === 1062;
}

function sourceMessageAtValue(value: string | null): string | null {
  // Store the source's local wall-clock value without inventing a timezone.
  return value ? `${value.replace("T", " ")}.000` : null;
}

function requestKeyHash(key: string): string {
  return sha256(key.trim());
}

function sourceKeyHash(sourceIdentitySha256: string, scope: string): string {
  return sha256(`whatsapp-export:${sourceIdentitySha256}:${scope}`);
}

function whatsappImportIdentityHash(sourceSha256: string, conversationLabel: string | null): string {
  return sha256(`${sourceSha256}:${conversationLabel ?? ""}`);
}

async function findBatchByIdentityHash(
  db: Kysely<DatabaseSchema>,
  sourceIdentitySha256: string,
): Promise<ImportBatchRow | undefined> {
  return db
    .selectFrom("whatsapp_import_batches")
    .selectAll()
    .where("source_identity_sha256", "=", sourceIdentitySha256)
    .executeTakeFirst();
}

async function findRequest(db: Kysely<DatabaseSchema>, hash: string): Promise<ImportRequestRow | undefined> {
  return db
    .selectFrom("whatsapp_import_requests")
    .selectAll()
    .where("idempotency_hash", "=", hash)
    .executeTakeFirst();
}

async function ensureRequestMapping(
  db: Kysely<DatabaseSchema>,
  batchId: string,
  requestHash: string,
  keyHash: string,
): Promise<void> {
  const existing = await findRequest(db, keyHash);
  if (existing) {
    if (existing.request_hash !== requestHash || existing.batch_id !== batchId) {
      throw new WhatsAppImportIdempotencyConflictError();
    }
    return;
  }
  try {
    await db
      .insertInto("whatsapp_import_requests")
      .values({
        idempotency_hash: keyHash,
        batch_id: batchId,
        request_hash: requestHash,
      })
      .execute();
  } catch (error) {
    if (!isDuplicateKeyError(error)) throw error;
    const raced = await findRequest(db, keyHash);
    if (!raced || raced.request_hash !== requestHash || raced.batch_id !== batchId) {
      throw new WhatsAppImportIdempotencyConflictError();
    }
  }
}

async function findOrCreateLinkContent(
  trx: Kysely<DatabaseSchema>,
  submittedUrl: string,
  now: Date,
): Promise<string> {
  const canonicalUrl = normalizeCaptureUrl(submittedUrl);
  const canonicalUrlHash = sha256(canonicalUrl);
  const existing = await trx
    .selectFrom("content_items")
    .select(["id", "canonical_url"])
    .where("canonical_url_hash", "=", canonicalUrlHash)
    .executeTakeFirst();
  if (existing) {
    if (existing.canonical_url !== canonicalUrl) {
      throw new Error("Canonical URL hash collision detected.");
    }
    return existing.id;
  }
  const contentId = randomUUID();
  await trx
    .insertInto("content_items")
    .values({
      id: contentId,
      kind: "link",
      status: "received",
      title: new URL(canonicalUrl).hostname.slice(0, 512),
      summary: null,
      raw_text: null,
      canonical_url: canonicalUrl,
      canonical_url_hash: canonicalUrlHash,
      created_at: now,
      updated_at: now,
    })
    .execute();
  return contentId;
}

async function createBaseImport(
  db: Kysely<DatabaseSchema>,
  parsed: ParsedWhatsAppExport,
  filename: string | undefined,
  requestHash: string,
  keyHash: string,
): Promise<{ batchId: string; duplicate: boolean }> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const batchId = randomUUID();
    const containerContentId = randomUUID();
    const now = new Date();
    try {
      await db.transaction().execute(async (trx) => {
        await trx
          .insertInto("content_items")
          .values({
            id: containerContentId,
            kind: "text",
            status: "received",
            title: `WhatsApp export — ${parsed.conversationLabel ?? "Untitled conversation"}`.slice(0, 512),
            summary: `Imported ${parsed.messages.length} messages, ${parsed.urlCount} links and ${parsed.attachments.length} attachments.`,
            raw_text: null,
            canonical_url: null,
            canonical_url_hash: null,
            created_at: now,
            updated_at: now,
          })
          .execute();

        await trx
          .insertInto("whatsapp_import_batches")
          .values({
            id: batchId,
            container_content_id: containerContentId,
            source_sha256: parsed.sourceSha256,
            source_identity_sha256: requestHash,
            source_format: parsed.format,
            source_filename: filename ?? null,
            conversation_label: parsed.conversationLabel,
            source_byte_size: parsed.sourceByteSize,
            raw_export_text: parsed.rawExportText,
            message_count: parsed.messages.length,
            url_count: parsed.urlCount,
            attachment_count: parsed.attachments.length,
            duplicate_message_count: parsed.duplicateMessageCount,
            status: "processing",
            created_at: now,
            completed_at: null,
          })
          .execute();

        await trx
          .insertInto("whatsapp_import_requests")
          .values({
            idempotency_hash: keyHash,
            batch_id: batchId,
            request_hash: requestHash,
          })
          .execute();

        await trx
          .insertInto("source_records")
          .values({
            id: randomUUID(),
            content_id: containerContentId,
            platform: "whatsapp",
            original_url: null,
            integration: "whatsapp_export",
            external_message_id: `batch:${requestHash}`,
            sender_label: parsed.conversationLabel,
            captured_at: now,
            idempotency_key: sourceKeyHash(requestHash, "container"),
            request_hash: requestHash,
            created_at: now,
          })
          .execute();

        for (const message of parsed.messages) {
          const messageContentId = randomUUID();
          const sourceMessageId = randomUUID();
          const messageTitle =
            message.messageType === "system"
              ? "WhatsApp system message"
              : `WhatsApp message — ${message.senderLabel ?? "Unknown sender"}`;

          await trx
            .insertInto("content_items")
            .values({
              id: messageContentId,
              kind: "text",
              status: "received",
              title: messageTitle.slice(0, 512),
              summary: null,
              raw_text: message.rawText,
              canonical_url: null,
              canonical_url_hash: null,
              created_at: now,
              updated_at: now,
            })
            .execute();

          await trx
            .insertInto("whatsapp_source_messages")
            .values({
              id: sourceMessageId,
              batch_id: batchId,
              content_id: messageContentId,
              sequence_no: message.sequence,
              raw_timestamp: message.rawTimestamp,
              source_message_at: sourceMessageAtValue(message.sourceMessageAt),
              timestamp_confidence: message.timestampConfidence,
              sender_label: message.senderLabel,
              message_type: message.messageType,
              fingerprint: message.fingerprint,
              ingested_at: now,
            })
            .execute();

          await trx
            .insertInto("source_records")
            .values({
              id: randomUUID(),
              content_id: messageContentId,
              platform: "whatsapp",
              original_url: null,
              integration: "whatsapp_export",
              external_message_id: `${requestHash}:message:${message.sequence}`,
              sender_label: message.senderLabel,
              captured_at: now,
              idempotency_key: sourceKeyHash(requestHash, `message:${message.sequence}`),
              request_hash: message.fingerprint,
              created_at: now,
            })
            .execute();

          for (const link of message.links) {
            const linkedContentId = await findOrCreateLinkContent(trx, link.url, now);
            await trx
              .insertInto("source_records")
              .values({
                id: randomUUID(),
                content_id: linkedContentId,
                platform: "whatsapp",
                original_url: link.url,
                integration: "whatsapp_export",
                external_message_id: `${requestHash}:message:${message.sequence}:link:${link.position}`,
                sender_label: message.senderLabel,
                captured_at: now,
                idempotency_key: sourceKeyHash(
                  requestHash,
                  `message:${message.sequence}:link:${link.position}`,
                ),
                request_hash: sha256(link.url),
                created_at: now,
              })
              .execute();
            await trx
              .insertInto("whatsapp_source_message_links")
              .values({
                id: randomUUID(),
                source_message_id: sourceMessageId,
                content_id: linkedContentId,
                position: link.position,
                submitted_url: link.url,
                text_offset: link.textOffset,
                created_at: now,
              })
              .execute();
          }
        }
      });
      return { batchId, duplicate: false };
    } catch (error) {
      if (!isDuplicateKeyError(error)) throw error;
      const existingRequest = await findRequest(db, keyHash);
      if (existingRequest) {
        if (existingRequest.request_hash !== requestHash) throw new WhatsAppImportIdempotencyConflictError();
        return { batchId: existingRequest.batch_id, duplicate: true };
      }
      const existingBatch = await findBatchByIdentityHash(db, requestHash);
      if (existingBatch) {
        await ensureRequestMapping(db, existingBatch.id, requestHash, keyHash);
        return { batchId: existingBatch.id, duplicate: true };
      }
      if (attempt === 1) throw error;
    }
  }
  throw new Error("The WhatsApp import could not be committed.");
}

async function finishAttachments(
  db: Kysely<DatabaseSchema>,
  storage: AssetStorage,
  assetMaxBytes: number,
  batch: ImportBatchRow,
  parsed: ParsedWhatsAppExport,
): Promise<void> {
  const messageRows = await db
    .selectFrom("whatsapp_source_messages")
    .select(["id", "sequence_no", "content_id"])
    .where("batch_id", "=", batch.id)
    .execute();
  const messageBySequence = new Map<number, SourceMessageRow>(
    messageRows.map((row) => [row.sequence_no, row as SourceMessageRow]),
  );

  for (let index = 0; index < parsed.attachments.length; index += 1) {
    const attachment = parsed.attachments[index];
    if (!attachment) continue;
    const existing = await db
      .selectFrom("whatsapp_import_attachments")
      .select(["id", "sha256"])
      .where("batch_id", "=", batch.id)
      .where("attachment_index", "=", index)
      .executeTakeFirst();
    if (existing) {
      if (existing.sha256 !== attachment.sha256) {
        throw new Error("An imported attachment index no longer matches the source archive.");
      }
      continue;
    }

    let sourceMessage: SourceMessageRow | undefined;
    if (attachment.association === "matched") {
      if (attachment.matchedMessageSequence === null) {
        throw new Error("A matched WhatsApp attachment has no message sequence.");
      }
      sourceMessage = messageBySequence.get(attachment.matchedMessageSequence);
      if (!sourceMessage) {
        throw new Error("A matched WhatsApp attachment references an unknown message.");
      }
    }

    const contentId = sourceMessage?.content_id ?? batch.container_content_id;
    const upload = await uploadContentAsset(db, storage, {
      contentId,
      filename: attachment.filename.slice(0, 512),
      mediaType: "application/octet-stream",
      role: "original",
      stream: Readable.from([attachment.bytes]),
      maxBytes: Math.min(assetMaxBytes, WHATSAPP_IMPORT_LIMITS.entryBytes),
    });
    if (upload.asset.sha256 !== attachment.sha256 || upload.asset.byteSize !== attachment.byteSize) {
      throw new Error("The stored WhatsApp attachment does not match its archive checksum and size.");
    }

    try {
      await db
        .insertInto("whatsapp_import_attachments")
        .values({
          id: randomUUID(),
          batch_id: batch.id,
          attachment_index: index,
          asset_id: upload.asset.id,
          source_message_id: sourceMessage?.id ?? null,
          filename: attachment.filename,
          sha256: attachment.sha256,
          byte_size: attachment.byteSize,
          association: attachment.association,
          candidate_message_sequences_json: JSON.stringify(attachment.candidateMessageSequences),
          created_at: new Date(),
        })
        .execute();
    } catch (error) {
      if (!isDuplicateKeyError(error)) throw error;
      const raced = await db
        .selectFrom("whatsapp_import_attachments")
        .select(["asset_id", "sha256"])
        .where("batch_id", "=", batch.id)
        .where("attachment_index", "=", index)
        .executeTakeFirst();
      if (!raced || raced.sha256 !== attachment.sha256 || raced.asset_id !== upload.asset.id) {
        throw error;
      }
    }
  }
}

async function completeBatch(
  db: Kysely<DatabaseSchema>,
  storage: AssetStorage,
  assetMaxBytes: number,
  batchId: string,
  parsed: ParsedWhatsAppExport,
  duplicate: boolean,
): Promise<WhatsAppImportCommitResult> {
  const batch = await db
    .selectFrom("whatsapp_import_batches")
    .selectAll()
    .where("id", "=", batchId)
    .executeTakeFirst();
  if (!batch) throw new Error("The WhatsApp import batch no longer exists.");

  try {
    await finishAttachments(db, storage, assetMaxBytes, batch, parsed);
    await db
      .updateTable("whatsapp_import_batches")
      .set({ status: "complete", completed_at: new Date() })
      .where("id", "=", batchId)
      .execute();
  } catch (error) {
    try {
      await db
        .updateTable("whatsapp_import_batches")
        .set({ status: "retryable" })
        .where("id", "=", batchId)
        .execute();
    } catch (statusError) {
      throw new AggregateError(
        [error, statusError],
        "The import failed and its retryable status could not be recorded.",
      );
    }
    throw error;
  }

  return {
    batchId: batch.id,
    containerContentId: batch.container_content_id,
    duplicate,
    status: "complete",
    conversationLabel: batch.conversation_label,
    messageCount: batch.message_count,
    urlCount: batch.url_count,
    attachmentCount: batch.attachment_count,
    duplicateMessageCount: batch.duplicate_message_count,
    createdAt: batch.created_at.toISOString(),
  };
}

export async function commitWhatsAppImport(
  db: Kysely<DatabaseSchema>,
  storage: AssetStorage,
  assetMaxBytes: number,
  parsed: ParsedWhatsAppExport,
  idempotencyKey?: string,
  filename?: string,
): Promise<WhatsAppImportCommitResult> {
  const requestHash = whatsappImportIdentityHash(parsed.sourceSha256, parsed.conversationLabel);
  const key = idempotencyKey?.trim() || `whatsapp-export:${requestHash}`;
  const keyHash = requestKeyHash(key);

  const existingRequest = await findRequest(db, keyHash);
  if (existingRequest) {
    if (existingRequest.request_hash !== requestHash) throw new WhatsAppImportIdempotencyConflictError();
    return completeBatch(db, storage, assetMaxBytes, existingRequest.batch_id, parsed, true);
  }
  const existingBatch = await findBatchByIdentityHash(db, requestHash);
  if (existingBatch) {
    await ensureRequestMapping(db, existingBatch.id, requestHash, keyHash);
    return completeBatch(db, storage, assetMaxBytes, existingBatch.id, parsed, true);
  }
  const created = await createBaseImport(db, parsed, filename, requestHash, keyHash);
  return completeBatch(db, storage, assetMaxBytes, created.batchId, parsed, created.duplicate);
}
