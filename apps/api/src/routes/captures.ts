import { Router } from "express";
import type { Kysely } from "kysely";
import { z } from "zod";
import { createCaptureSchema, shareCaptureSchema } from "@pie/contracts/capture";
import type { DatabaseSchema } from "../db/types.js";
import {
  createCapture,
  createSharedCapture,
  IdempotencyConflictError,
  TooManySharedUrlsError,
} from "../services/capture-service.js";

const idempotencyKeySchema = z.string().trim().min(1).max(256);

export function createCapturesRouter(db: Kysely<DatabaseSchema>): Router {
  const router = Router();

  router.post("/share", async (request, response, next) => {
    const parsed = shareCaptureSchema.safeParse(request.body);
    if (!parsed.success) {
      response.status(400).json({
        error: {
          code: "VALIDATION_ERROR",
          message: "Shared content is invalid.",
          details: parsed.error.flatten(),
        },
      });
      return;
    }

    try {
      const result = await createSharedCapture(db, parsed.data);
      response.status(result.duplicate ? 200 : 201).json(result);
    } catch (error) {
      if (error instanceof TooManySharedUrlsError) {
        response.status(413).json({
          error: {
            code: "TOO_MANY_SHARED_URLS",
            message: "A single share can contain at most 20 unique links.",
          },
        });
        return;
      }
      next(error);
    }
  });

  router.post("/", async (request, response, next) => {
    const parsed = createCaptureSchema.safeParse(request.body);
    if (!parsed.success) {
      response.status(400).json({
        error: {
          code: "VALIDATION_ERROR",
          message: "Capture input is invalid.",
          details: parsed.error.flatten(),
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
      const result = await createCapture(db, parsed.data, idempotencyKey);
      response.status(result.duplicate ? 200 : 201).json(result);
    } catch (error) {
      if (error instanceof IdempotencyConflictError) {
        response.status(409).json({
          error: { code: "IDEMPOTENCY_CONFLICT", message: error.message },
        });
        return;
      }
      next(error);
    }
  });

  return router;
}
