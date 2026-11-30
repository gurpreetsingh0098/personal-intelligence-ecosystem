import { Router } from "express";
import type { Kysely } from "kysely";
import { z } from "zod";
import type { DatabaseSchema } from "../db/types.js";
import { getContent, getInbox } from "../services/capture-service.js";
import {
  ContentNotFoundError,
  extractWebPageForContent,
  type WebPageExtractor,
  WebExtractionNotAvailableError,
  WebExtractionIntegrityError,
} from "../services/web-extraction-service.js";
import {
  ProcessorExtractionError,
  ProcessorUnavailableError,
} from "../services/processor-client.js";

const inboxQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
const idSchema = z.uuid();

export function createInboxRouter(
  db: Kysely<DatabaseSchema>,
  webExtractor?: WebPageExtractor,
): Router {
  const router = Router();

  router.get("/", async (request, response) => {
    const parsed = inboxQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      response.status(400).json({
        error: { code: "VALIDATION_ERROR", message: "Inbox query is invalid." },
      });
      return;
    }

    const items = await getInbox(db, parsed.data.limit);
    response.status(200).json({ items });
  });

  router.post("/:id/extract", async (request, response) => {
    const parsedId = idSchema.safeParse(request.params.id);
    if (!parsedId.success) {
      response.status(400).json({
        error: { code: "INVALID_CONTENT_ID", message: "Content ID must be a UUID." },
      });
      return;
    }
    if (!webExtractor) {
      response.status(503).json({
        error: { code: "PROCESSOR_UNAVAILABLE", message: "Webpage extraction is not configured." },
      });
      return;
    }

    try {
      const extraction = await extractWebPageForContent(db, webExtractor, parsedId.data);
      response.status(201).json({ extraction });
    } catch (error) {
      if (error instanceof ContentNotFoundError) {
        response.status(404).json({
          error: { code: "CONTENT_NOT_FOUND", message: error.message },
        });
        return;
      }
      if (error instanceof WebExtractionNotAvailableError) {
        response.status(409).json({
          error: { code: "WEB_EXTRACTION_NOT_AVAILABLE", message: error.message },
        });
        return;
      }
      if (error instanceof ProcessorExtractionError) {
        response.status(422).json({
          error: { code: "WEB_EXTRACTION_FAILED", message: error.message },
        });
        return;
      }
      if (error instanceof ProcessorUnavailableError) {
        response.status(503).json({
          error: { code: "PROCESSOR_UNAVAILABLE", message: error.message },
        });
        return;
      }
      if (error instanceof WebExtractionIntegrityError) {
        response.status(502).json({
          error: { code: "INVALID_PROCESSOR_RESPONSE", message: error.message },
        });
        return;
      }
      throw error;
    }
  });

  router.get("/:id", async (request, response) => {
    const parsedId = idSchema.safeParse(request.params.id);
    if (!parsedId.success) {
      response.status(400).json({
        error: { code: "INVALID_CONTENT_ID", message: "Content ID must be a UUID." },
      });
      return;
    }

    const result = await getContent(db, parsedId.data);
    if (!result) {
      response.status(404).json({
        error: { code: "CONTENT_NOT_FOUND", message: "The requested content item does not exist." },
      });
      return;
    }

    response.status(200).json(result);
  });

  return router;
}
