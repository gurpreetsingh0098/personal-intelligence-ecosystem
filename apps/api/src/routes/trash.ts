import { Router } from "express";
import type { Kysely } from "kysely";
import { z } from "zod";
import type { DatabaseSchema } from "../db/types.js";
import { getTrash, restoreContent } from "../services/capture-service.js";

const querySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).max(10_000).default(0),
});
const idSchema = z.uuid();

export function createTrashRouter(db: Kysely<DatabaseSchema>): Router {
  const router = Router();

  router.get("/", async (request, response) => {
    const parsed = querySchema.safeParse(request.query);
    if (!parsed.success) {
      response.status(400).json({
        error: { code: "VALIDATION_ERROR", message: "Trash query is invalid." },
      });
      return;
    }

    const result = await getTrash(db, parsed.data);
    response.status(200).json(result);
  });

  router.post("/:id/restore", async (request, response) => {
    const parsedId = idSchema.safeParse(request.params.id);
    if (!parsedId.success) {
      response.status(400).json({
        error: { code: "INVALID_CONTENT_ID", message: "Content ID must be a UUID." },
      });
      return;
    }

    const restored = await restoreContent(db, parsedId.data);
    if (!restored) {
      response.status(404).json({
        error: { code: "CONTENT_NOT_FOUND", message: "The requested content item does not exist." },
      });
      return;
    }

    response.status(200).json({ success: true });
  });

  return router;
}
