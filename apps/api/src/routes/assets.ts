import { Readable } from "node:stream";
import { Router } from "express";
import type { Response } from "express";
import type { Kysely } from "kysely";
import { z } from "zod";
import type { MediaAssetProcessor } from "../services/media-processor-client.js";
import {
  createAssetMediaRecord,
  getAssetMediaForOriginal,
  getInlinePreviewRecord,
  getPlayableVideoRecord,
} from "../services/asset-media-service.js";
import type { DatabaseSchema } from "../db/types.js";
import {
  AssetNotFoundError,
  ContentNotFoundError,
  getAssetRecord,
  uploadContentAsset,
  verifyAssetRecord,
} from "../services/asset-service.js";
import {
  AssetIntegrityError,
  AssetObjectNotFoundError,
  AssetTooLargeError,
  type AssetStorage,
} from "../services/asset-store.js";

const idSchema = z.uuid();
const roleSchema = z.enum(["original", "thumbnail", "preview", "transcript"]);

function parseFilename(value: string | undefined): string | undefined {
  if (!value) return undefined;
  let decoded: string;
  try {
    decoded = decodeURIComponent(value);
  } catch {
    return undefined;
  }

  const finalPathComponent = decoded.normalize("NFC").split(/[\\/]/).pop() ?? "";
  const name = Array.from(finalPathComponent)
    .filter((character) => {
      const codePoint = character.codePointAt(0) ?? 0;
      return codePoint >= 0x20 && codePoint !== 0x7f;
    })
    .join("")
    .trim();
  if (!name || name === "." || name === "..") return undefined;
  return Array.from(name).slice(0, 255).join("");
}

function encodeRfc5987(value: string): string {
  return encodeURIComponent(value).replace(/[!'()*]/g, (character) => {
    return `%${character.charCodeAt(0).toString(16).toUpperCase()}`;
  });
}

function safeDownloadFilename(value: string): { ascii: string; encoded: string } {
  const ascii = value.replace(/[^A-Za-z0-9._-]/g, "_").replace(/^\.+$/, "download") || "download";
  return { ascii, encoded: encodeRfc5987(value) };
}

function mediaTypeFromHeader(value: string | undefined): string {
  const candidate = value?.split(";", 1)[0]?.trim().toLowerCase();
  if (
    candidate &&
    candidate.length <= 255 &&
    /^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/.test(candidate)
  )
    return candidate;
  return "application/octet-stream";
}

function sendError(response: Response, status: number, code: string, message: string): void {
  response.status(status).json({ error: { code, message } });
}

export function createAssetsRouter(
  db: Kysely<DatabaseSchema>,
  storage: AssetStorage,
  maxBytes: number,
  mediaProcessor?: MediaAssetProcessor,
): Router {
  const router = Router();

  router.post("/inbox/:contentId/assets", async (request, response) => {
    const contentId = idSchema.safeParse(request.params.contentId);
    if (!contentId.success) {
      request.resume();
      sendError(response, 400, "INVALID_CONTENT_ID", "Content ID must be a UUID.");
      return;
    }

    const filename = parseFilename(request.header("X-File-Name"));
    if (!filename) {
      request.resume();
      sendError(response, 400, "INVALID_FILE_NAME", "X-File-Name must contain a valid encoded file name.");
      return;
    }

    const role = roleSchema.safeParse(request.header("X-Asset-Role") ?? "original");
    if (!role.success) {
      request.resume();
      sendError(response, 400, "INVALID_ASSET_ROLE", "The requested asset role is not supported.");
      return;
    }

    const lengthHeader = request.header("Content-Length");
    if (lengthHeader !== undefined) {
      const normalizedLength = lengthHeader.trim();
      if (!/^\d+$/.test(normalizedLength)) {
        request.resume();
        sendError(response, 400, "INVALID_CONTENT_LENGTH", "Content-Length must be a non-negative integer.");
        return;
      }
      const declaredLength = Number(normalizedLength);
      if (!Number.isSafeInteger(declaredLength)) {
        request.resume();
        sendError(response, 400, "INVALID_CONTENT_LENGTH", "Content-Length exceeds the supported range.");
        return;
      }
      if (declaredLength > maxBytes) {
        request.resume();
        sendError(response, 413, "ASSET_TOO_LARGE", "The file exceeds the configured upload size limit.");
        return;
      }
    }

    try {
      const result = await uploadContentAsset(db, storage, {
        contentId: contentId.data,
        filename,
        mediaType: mediaTypeFromHeader(request.header("Content-Type")),
        role: role.data,
        stream: request,
        maxBytes,
      });
      if (role.data === "original" && mediaProcessor) {
        const existingMedia = await getAssetMediaForOriginal(db, result.asset.id);
        if (!existingMedia || existingMedia.processingStatus === "failed") {
          let record = {
            contentId: contentId.data,
            originalAssetId: result.asset.id,
            previewAssetId: null as string | null,
            mediaKind: "unsupported" as "image" | "video" | "unsupported",
            processingStatus: "failed" as "ready" | "unsupported" | "failed",
            detectedMediaType: null as string | null,
            width: null as number | null,
            height: null as number | null,
            durationMs: null as number | null,
            codec: null as string | null,
          };

          try {
            const originalRecord = await getAssetRecord(db, result.asset.id);
            const processed = await mediaProcessor.process(
              originalRecord.storage_key,
              originalRecord.byte_size,
            );
            if (processed) {
              const derivative = await uploadContentAsset(db, storage, {
                contentId: contentId.data,
                filename: `${result.asset.filename.slice(0, 240)}.preview.jpg`,
                mediaType: processed.derivativeMediaType,
                role: processed.derivativeRole,
                stream: Readable.from(processed.derivativeBytes),
                maxBytes: 768 * 1024,
              });
              record = {
                ...record,
                previewAssetId: derivative.asset.id,
                mediaKind: processed.mediaKind,
                processingStatus: "ready",
                detectedMediaType: processed.detectedMediaType,
                width: processed.width,
                height: processed.height,
                durationMs: processed.durationMs,
                codec: processed.codec,
              };
            } else {
              record = { ...record, processingStatus: "unsupported" };
            }
          } catch {
            // The original asset has already been stored successfully. Preview
            // failure must not roll back or make the original unavailable.
          }

          await createAssetMediaRecord(db, record);
        }
      }
      response.status(result.duplicate ? 200 : 201).json(result);
    } catch (error) {
      if (error instanceof ContentNotFoundError) {
        request.resume();
        sendError(response, 404, "CONTENT_NOT_FOUND", error.message);
        return;
      }
      if (error instanceof AssetTooLargeError) {
        sendError(response, 413, "ASSET_TOO_LARGE", "The file exceeds the configured upload size limit.");
        return;
      }
      throw error;
    }
  });

  router.get("/assets/:assetId/inline", async (request, response, next) => {
    const assetId = idSchema.safeParse(request.params.assetId);
    if (!assetId.success) {
      sendError(response, 400, "INVALID_ASSET_ID", "Asset ID must be a UUID.");
      return;
    }

    try {
      const access = await getInlinePreviewRecord(db, assetId.data);
      if (!access) {
        sendError(response, 404, "PREVIEW_NOT_FOUND", "A validated local preview was not found.");
        return;
      }
      const asset = await getAssetRecord(db, assetId.data);
      if (
        asset.content_id !== access.contentId ||
        asset.role !== access.role ||
        asset.media_type !== "image/jpeg" ||
        asset.byte_size > 768 * 1024
      ) {
        sendError(response, 404, "PREVIEW_NOT_FOUND", "A validated local preview was not found.");
        return;
      }

      const stream = await storage.openReadStream(asset.storage_key);
      response.status(200);
      response.setHeader("Content-Type", "image/jpeg");
      response.setHeader("Content-Length", String(asset.byte_size));
      response.setHeader("Content-Disposition", "inline");
      response.setHeader("X-Content-Type-Options", "nosniff");
      response.setHeader("Cache-Control", "private, no-store");
      stream.once("error", (error) => {
        if (response.headersSent) response.destroy(error);
        else next(error);
      });
      stream.pipe(response);
    } catch (error) {
      if (error instanceof AssetNotFoundError || error instanceof AssetObjectNotFoundError) {
        sendError(response, 404, "PREVIEW_NOT_FOUND", "A validated local preview was not found.");
        return;
      }
      next(error);
    }
  });

  router.get("/assets/:assetId/stream", async (request, response, next) => {
    const assetId = idSchema.safeParse(request.params.assetId);
    if (!assetId.success) {
      sendError(response, 400, "INVALID_ASSET_ID", "Asset ID must be a UUID.");
      return;
    }

    try {
      const playable = await getPlayableVideoRecord(db, assetId.data);
      if (!playable) {
        sendError(response, 404, "VIDEO_NOT_FOUND", "A validated local video was not found.");
        return;
      }
      const asset = await getAssetRecord(db, assetId.data);
      if (asset.media_type !== "video/mp4" && asset.media_type !== "video/webm") {
        sendError(response, 404, "VIDEO_NOT_FOUND", "A validated local video was not found.");
        return;
      }
      const range = request.header("Range");
      if (range === undefined) {
        const stream = await storage.openReadStream(asset.storage_key);
        response.status(200);
        response.setHeader("Content-Type", asset.media_type);
        response.setHeader("Content-Length", String(asset.byte_size));
        response.setHeader("Accept-Ranges", "bytes");
        response.setHeader("X-Content-Type-Options", "nosniff");
        response.setHeader("Cache-Control", "private, no-store");
        stream.once("error", (error) => {
          if (response.headersSent) response.destroy(error);
          else next(error);
        });
        stream.pipe(response);
        return;
      }
      const rangeMatch = range.match(/^bytes=(\d*)-(\d*)$/);
      const unsatisfied = () => {
        response.setHeader("Content-Range", `bytes */${asset.byte_size}`);
        response.setHeader("Accept-Ranges", "bytes");
        sendError(response, 416, "RANGE_NOT_SATISFIABLE", "Request one valid video byte range.");
      };
      if (
        !rangeMatch ||
        asset.byte_size < 1 ||
        ((rangeMatch[1] ?? "") === "" && (rangeMatch[2] ?? "") === "")
      ) {
        unsatisfied();
        return;
      }

      const startText = rangeMatch[1] ?? "";
      const endText = rangeMatch[2] ?? "";
      let start: number;
      let end: number;
      if (startText === "" && endText !== "") {
        const suffix = Number(endText);
        if (!Number.isSafeInteger(suffix) || suffix < 1) {
          unsatisfied();
          return;
        }
        start = Math.max(0, asset.byte_size - suffix);
        end = asset.byte_size - 1;
      } else {
        start = Number(startText);
        end = endText === "" ? asset.byte_size - 1 : Number(endText);
      }
      if (
        !Number.isSafeInteger(start) ||
        !Number.isSafeInteger(end) ||
        start < 0 ||
        end < start ||
        start >= asset.byte_size
      ) {
        unsatisfied();
        return;
      }
      const boundedEnd = Math.min(end, asset.byte_size - 1, start + 8 * 1024 * 1024 - 1);
      const length = boundedEnd - start + 1;
      const stream = await storage.openReadStream(asset.storage_key, { start, end: boundedEnd });
      response.status(206);
      response.setHeader("Content-Type", asset.media_type);
      response.setHeader("Content-Length", String(length));
      response.setHeader("Content-Range", `bytes ${start}-${boundedEnd}/${asset.byte_size}`);
      response.setHeader("Accept-Ranges", "bytes");
      response.setHeader("X-Content-Type-Options", "nosniff");
      response.setHeader("Cache-Control", "private, no-store");
      stream.once("error", (error) => {
        if (response.headersSent) response.destroy(error);
        else next(error);
      });
      stream.pipe(response);
    } catch (error) {
      if (error instanceof AssetNotFoundError || error instanceof AssetObjectNotFoundError) {
        sendError(response, 404, "VIDEO_NOT_FOUND", "A validated local video was not found.");
        return;
      }
      if (error instanceof AssetIntegrityError) {
        sendError(response, 409, "ASSET_INTEGRITY_ERROR", "The stored video could not be safely opened.");
        return;
      }
      next(error);
    }
  });

  router.post("/assets/:assetId/verify", async (request, response) => {
    const assetId = idSchema.safeParse(request.params.assetId);
    if (!assetId.success) {
      sendError(response, 400, "INVALID_ASSET_ID", "Asset ID must be a UUID.");
      return;
    }

    try {
      const result = await verifyAssetRecord(db, storage, assetId.data, maxBytes);
      response.status(200).json(result);
    } catch (error) {
      if (error instanceof AssetNotFoundError || error instanceof AssetObjectNotFoundError) {
        sendError(response, 404, "ASSET_NOT_FOUND", "The asset or its stored file could not be found.");
        return;
      }
      if (error instanceof AssetIntegrityError) {
        sendError(response, 409, "ASSET_INTEGRITY_ERROR", "The stored file could not be safely verified.");
        return;
      }
      throw error;
    }
  });

  router.get("/assets/:assetId/download", async (request, response, next) => {
    const assetId = idSchema.safeParse(request.params.assetId);
    if (!assetId.success) {
      sendError(response, 400, "INVALID_ASSET_ID", "Asset ID must be a UUID.");
      return;
    }

    try {
      const asset = await getAssetRecord(db, assetId.data);
      const stream = await storage.openReadStream(asset.storage_key);
      const filename = safeDownloadFilename(asset.original_filename);
      response.status(200);
      response.setHeader("Content-Type", "application/octet-stream");
      response.setHeader("Content-Length", String(asset.byte_size));
      response.setHeader(
        "Content-Disposition",
        `attachment; filename="${filename.ascii}"; filename*=UTF-8''${filename.encoded}`,
      );
      response.setHeader("X-Content-Type-Options", "nosniff");
      response.setHeader("Cache-Control", "private, no-store");
      stream.once("error", (error) => {
        if (response.headersSent) response.destroy(error);
        else next(error);
      });
      stream.pipe(response);
    } catch (error) {
      if (error instanceof AssetNotFoundError || error instanceof AssetObjectNotFoundError) {
        sendError(response, 404, "ASSET_NOT_FOUND", "The asset or its stored file could not be found.");
        return;
      }
      if (error instanceof AssetIntegrityError) {
        sendError(response, 409, "ASSET_INTEGRITY_ERROR", "The stored file could not be safely opened.");
        return;
      }
      next(error);
    }
  });

  return router;
}
