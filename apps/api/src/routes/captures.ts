import { Router } from "express";
import type { Kysely } from "kysely";
import { z } from "zod";
import { createCaptureSchema } from "@pie/contracts/capture";
import type { DatabaseSchema } from "../db/types.js";
import { createCapture, IdempotencyConflictError } from "../services/capture-service.js";

const idempotencyKeySchema = z.string().trim().min(1).max(256);

export function createCapturesRouter(db: Kysely<DatabaseSchema>): Router {
  const router = Router();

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
