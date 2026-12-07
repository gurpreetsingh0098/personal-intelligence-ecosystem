import express, { Router } from "express";
import type { Request, Response } from "express";
import { z } from "zod";
import {
  whatsappImportCommitResponseSchema,
  whatsappImportPreviewResponseSchema,
} from "@pie/contracts/whatsapp-import";
import type { Kysely } from "kysely";
import type { DatabaseSchema } from "../db/types.js";
import {
  commitWhatsAppImport,
  WhatsAppImportIdempotencyConflictError,
} from "../services/whatsapp-import-service.js";
import type { AssetStorage } from "../services/asset-store.js";
import {
  parseWhatsAppExportBuffer,
  WHATSAPP_IMPORT_LIMITS,
  WhatsAppExportParseError,
} from "../services/whatsapp-export-parser.js";

function parseImportFilename(value: string | undefined): string | undefined | null {
  if (value === undefined) return undefined;
  let decoded: string;
  try {
    decoded = decodeURIComponent(value);
  } catch {
    return null;
  }

  const filename = decoded.normalize("NFC").trim();
  const hasUnsafeCharacter = Array.from(filename).some((character) => {
    const codePoint = character.codePointAt(0) ?? 0;
    return character === "/" || character === "\\" || codePoint < 0x20 || codePoint === 0x7f;
  });
  if (
    !filename ||
    filename.length > 255 ||
    hasUnsafeCharacter ||
    filename === "." ||
    filename === ".." ||
    !/\.(?:txt|zip)$/i.test(filename)
  ) {
    return null;
  }
  return filename;
}

function parseErrorStatus(code: string): number {
  if (code === "ZIP_TIMEOUT") return 408;
  if (
    code === "EXPORT_TOO_LARGE" ||
    code === "TEXT_TOO_LARGE" ||
    code === "ZIP_ENTRY_LIMIT" ||
    code === "ZIP_ENTRY_TOO_LARGE" ||
    code === "ZIP_EXPANDED_LIMIT"
  ) {
    return 413;
  }
  return 400;
}

function sendParseError(response: Response, error: WhatsAppExportParseError): void {
  response.status(parseErrorStatus(error.code)).json({
    error: { code: error.code, message: error.message },
  });
}

const idempotencyKeySchema = z.string().trim().min(1).max(256);

export function createWhatsAppImportsRouter(
  db: Kysely<DatabaseSchema>,
  storage: AssetStorage,
  assetMaxBytes: number,
): Router {
  const router = Router();

  router.post(
    "/preview",
    express.raw({
      type: "application/octet-stream",
      limit: WHATSAPP_IMPORT_LIMITS.archiveBytes,
    }),
    async (request: Request, response: Response) => {
      const filename = parseImportFilename(request.header("X-File-Name"));
      if (filename === null) {
        response.status(400).json({
          error: { code: "INVALID_FILE_NAME", message: "X-File-Name must be a .txt or .zip filename." },
        });
        return;
      }

      if (!Buffer.isBuffer(request.body)) {
        response.status(415).json({
          error: {
            code: "UNSUPPORTED_MEDIA_TYPE",
            message: "Upload the export as application/octet-stream.",
          },
        });
        return;
      }

      try {
        const parsed = await parseWhatsAppExportBuffer(request.body, filename);
        const preview = whatsappImportPreviewResponseSchema.parse({
          preview: {
            format: parsed.format,
            sourceSha256: parsed.sourceSha256,
            sourceByteSize: parsed.sourceByteSize,
            conversationLabel: parsed.conversationLabel,
            messageCount: parsed.messages.length,
            urlCount: parsed.urlCount,
            duplicateMessageCount: parsed.duplicateMessageCount,
            messages: parsed.messages.map((message) => ({
              sequence: message.sequence,
              rawTimestamp: message.rawTimestamp,
              sourceMessageAt: message.sourceMessageAt,
              timestampConfidence: message.timestampConfidence,
              senderLabel: message.senderLabel,
              messageType: message.messageType,
              rawText: message.rawText,
              links: message.links,
              attachmentReferences: message.attachmentReferences,
            })),
            attachments: parsed.attachments.map((attachment) => ({
              filename: attachment.filename,
              byteSize: attachment.byteSize,
              sha256: attachment.sha256,
              association: attachment.association,
              matchedMessageSequence: attachment.matchedMessageSequence,
              candidateMessageSequences: attachment.candidateMessageSequences,
            })),
            warnings: parsed.warnings,
          },
        });
        response.status(200).json(preview);
      } catch (error) {
        if (error instanceof WhatsAppExportParseError) {
          sendParseError(response, error);
          return;
        }
        throw error;
      }
    },
  );

  router.post(
    "/commit",
    express.raw({
      type: "application/octet-stream",
      limit: WHATSAPP_IMPORT_LIMITS.archiveBytes,
    }),
    async (request: Request, response: Response) => {
      const filename = parseImportFilename(request.header("X-File-Name"));
      if (filename === null) {
        response.status(400).json({
          error: { code: "INVALID_FILE_NAME", message: "X-File-Name must be a .txt or .zip filename." },
        });
        return;
      }

      if (!Buffer.isBuffer(request.body)) {
        response.status(415).json({
          error: {
            code: "UNSUPPORTED_MEDIA_TYPE",
            message: "Upload the export as application/octet-stream.",
          },
        });
        return;
      }

      const rawIdempotencyKey = request.header("Idempotency-Key");
      let idempotencyKey: string | undefined;
      if (rawIdempotencyKey !== undefined) {
        const parsedKey = idempotencyKeySchema.safeParse(rawIdempotencyKey);
        if (!parsedKey.success) {
          response.status(400).json({
            error: {
              code: "INVALID_IDEMPOTENCY_KEY",
              message: "Idempotency-Key must contain 1–256 characters.",
            },
          });
          return;
        }
        idempotencyKey = parsedKey.data;
      }

      try {
        const parsed = await parseWhatsAppExportBuffer(request.body, filename);
        const result = await commitWhatsAppImport(
          db,
          storage,
          assetMaxBytes,
          parsed,
          idempotencyKey,
          filename,
        );
        const validated = whatsappImportCommitResponseSchema.parse(result);
        response.status(result.duplicate ? 200 : 201).json(validated);
      } catch (error) {
        if (error instanceof WhatsAppExportParseError) {
          sendParseError(response, error);
          return;
        }
        if (error instanceof WhatsAppImportIdempotencyConflictError) {
          response.status(409).json({
            error: { code: "IDEMPOTENCY_CONFLICT", message: error.message },
          });
          return;
        }
        throw error;
      }
    },
  );

  return router;
}
