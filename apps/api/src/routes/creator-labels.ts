import { Router } from "express";
import { z } from "zod";
import type { Kysely } from "kysely";
import type { DatabaseSchema } from "../db/types.js";
import {
  CreatorLabelConflictError,
  CreatorLabelNotFoundError,
  createCreatorLabel,
  deleteCreatorLabel,
  listCreatorLabels,
  updateCreatorLabel,
} from "../services/creator-label-service.js";
import {
  creatorLabelInputSchema,
  creatorLabelUpdateSchema,
} from "@pie/contracts/creator";

const idSchema = z.uuid();

export function createCreatorLabelsRouter(db: Kysely<DatabaseSchema>): Router {
  const router = Router();

  router.get("/", async (_request, response) => {
    const labels = await listCreatorLabels(db);
    response.status(200).json({ labels });
  });

  router.post("/", async (request, response) => {
    const parsed = creatorLabelInputSchema.safeParse(request.body);
    if (!parsed.success) {
      response.status(400).json({
        error: { code: "VALIDATION_ERROR", message: "Creator label input is invalid." },
      });
      return;
    }

    try {
      const label = await createCreatorLabel(db, parsed.data);
      response.status(201).json({ label });
    } catch (error) {
      if (error instanceof CreatorLabelConflictError) {
        response.status(409).json({
          error: { code: "CREATOR_LABEL_CONFLICT", message: error.message },
        });
        return;
      }
      throw error;
    }
  });

  router.patch("/:id", async (request, response) => {
    const parsedId = idSchema.safeParse(request.params.id);
    const parsedBody = creatorLabelUpdateSchema.safeParse(request.body);
    if (!parsedId.success || !parsedBody.success) {
      response.status(400).json({
        error: { code: "VALIDATION_ERROR", message: "Creator label update is invalid." },
      });
      return;
    }

    try {
      const label = await updateCreatorLabel(db, parsedId.data, parsedBody.data);
      response.status(200).json({ label });
    } catch (error) {
      if (error instanceof CreatorLabelNotFoundError) {
        response.status(404).json({
          error: { code: "CREATOR_LABEL_NOT_FOUND", message: error.message },
        });
        return;
      }
      if (error instanceof CreatorLabelConflictError) {
        response.status(409).json({ error: { code: "CREATOR_LABEL_CONFLICT", message: error.message } });
        return;
      }
      throw error;
    }
  });

  router.delete("/:id", async (request, response) => {
    const parsedId = idSchema.safeParse(request.params.id);
    if (!parsedId.success) {
      response.status(400).json({
        error: { code: "INVALID_CREATOR_LABEL_ID", message: "Creator label ID must be a UUID." },
      });
      return;
    }

    try {
      await deleteCreatorLabel(db, parsedId.data);
      response.status(200).json({ success: true });
    } catch (error) {
      if (error instanceof CreatorLabelNotFoundError) {
        response.status(404).json({ error: { code: "CREATOR_LABEL_NOT_FOUND", message: error.message } });
        return;
      }
      throw error;
    }
  });

  return router;
}
