import { Router } from "express";
import type { Response } from "express";
import type { Kysely } from "kysely";
import { z } from "zod";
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
