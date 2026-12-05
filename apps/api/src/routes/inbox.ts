import { randomUUID } from "node:crypto";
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
import { ProcessorExtractionError, ProcessorUnavailableError } from "../services/processor-client.js";
import {
  completeProcessingJob,
  createProcessingJob,
  failProcessingJob,
  ProcessingJobIdempotencyConflictError,
  ProcessingJobNotFoundError,
  type CreateProcessingJobResult,
  startProcessingJob,
} from "../services/processing-job-service.js";

const inboxQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).max(10_000).default(0),
  q: z.string().trim().max(120).optional(),
  kind: z.enum(["link", "text"]).optional(),
});
const idSchema = z.uuid();

export function createInboxRouter(db: Kysely<DatabaseSchema>, webExtractor?: WebPageExtractor): Router {
  const router = Router();

  router.get("/", async (request, response) => {
    const parsed = inboxQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      response.status(400).json({
        error: { code: "VALIDATION_ERROR", message: "Inbox query is invalid." },
      });
      return;
    }

    const result = await getInbox(db, {
      limit: parsed.data.limit,
      offset: parsed.data.offset,
      ...(parsed.data.q ? { query: parsed.data.q } : {}),
      ...(parsed.data.kind ? { kind: parsed.data.kind } : {}),
    });
    response.status(200).json(result);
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

    const rawIdempotencyKey = request.header("Idempotency-Key");
    if (rawIdempotencyKey !== undefined) {
      const key = z.string().trim().min(1).max(256).safeParse(rawIdempotencyKey);
      if (!key.success) {
        response.status(400).json({
          error: {
            code: "INVALID_IDEMPOTENCY_KEY",
            message: "Idempotency-Key must contain 1–256 characters.",
          },
        });
        return;
      }
    }

    let created: CreateProcessingJobResult;
    try {
      created = await createProcessingJob(db, {
        contentId: parsedId.data,
        jobType: "web_extraction",
        idempotencyKey: rawIdempotencyKey ?? randomUUID(),
      });
    } catch (error) {
      if (error instanceof ProcessingJobNotFoundError) {
        response.status(404).json({
          error: { code: "CONTENT_NOT_FOUND", message: "The requested content item does not exist." },
        });
        return;
      }
      if (error instanceof ProcessingJobIdempotencyConflictError) {
        response.status(409).json({
          error: { code: "IDEMPOTENCY_CONFLICT", message: error.message },
        });
        return;
      }
      throw error;
    }

    if (created.duplicate) {
      const job = created.job;
      if (job.status === "succeeded" && job.resultRef) {
        const detail = await getContent(db, parsedId.data);
        const extraction = detail?.extractions.find((item) => item.id === job.resultRef);
        if (extraction) {
          response.status(200).json({ extraction, job, duplicate: true });
          return;
        }
      }
      if (job.status === "failed") {
        response.status(409).json({
          error: {
            code: "PROCESSING_JOB_ALREADY_FAILED",
            message: "This extraction already failed. Use a new Idempotency-Key to start another attempt.",
          },
          job,
        });
        return;
      }
      response.status(202).json({ job, duplicate: true });
      return;
    }

    let job = await startProcessingJob(db, created.job.id);
    try {
      const extraction = await extractWebPageForContent(db, webExtractor, parsedId.data);
      job = await completeProcessingJob(db, job.id, extraction.id);
      response.status(201).json({ extraction, job, duplicate: false });
    } catch (error) {
      let status = 500;
      let code = "PROCESSING_FAILED";
      let message = "The extraction job failed unexpectedly.";

      if (error instanceof ContentNotFoundError) {
        status = 404;
        code = "CONTENT_NOT_FOUND";
        message = error.message;
      } else if (error instanceof WebExtractionNotAvailableError) {
        status = 409;
        code = "WEB_EXTRACTION_NOT_AVAILABLE";
        message = error.message;
      } else if (error instanceof ProcessorExtractionError) {
        status = 422;
        code = "WEB_EXTRACTION_FAILED";
        message = error.message;
      } else if (error instanceof ProcessorUnavailableError) {
        status = 503;
        code = "PROCESSOR_UNAVAILABLE";
        message = error.message;
      } else if (error instanceof WebExtractionIntegrityError) {
        status = 502;
        code = "INVALID_PROCESSOR_RESPONSE";
        message = error.message;
      }

      job = await failProcessingJob(db, job.id, code, message);
      if (status === 500) throw error;
      response.status(status).json({ error: { code, message }, job });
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
