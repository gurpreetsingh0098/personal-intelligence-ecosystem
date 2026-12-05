import { Router } from "express";
import { z } from "zod";
import type { Kysely } from "kysely";
import type { DatabaseSchema } from "../db/types.js";
import {
  cancelProcessingJob,
  completeProcessingJob,
  failProcessingJob,
  getProcessingJobDetail,
  getProcessingJobSummary,
  listProcessingJobs,
  ProcessingJobNotFoundError,
  ProcessingJobStateError,
  retryProcessingJob,
  startProcessingJob,
} from "../services/processing-job-service.js";
import {
  ContentNotFoundError,
  extractWebPageForContent,
  type WebPageExtractor,
  WebExtractionNotAvailableError,
  WebExtractionIntegrityError,
} from "../services/web-extraction-service.js";
import { ProcessorExtractionError, ProcessorUnavailableError } from "../services/processor-client.js";

const listQuerySchema = z.object({
  status: z.enum(["queued", "running", "succeeded", "failed", "cancelled"]).optional(),
  q: z.string().trim().max(120).optional(),
  from: z.iso.datetime().optional(),
  to: z.iso.datetime().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  offset: z.coerce.number().int().min(0).max(100_000).default(0),
});
const idSchema = z.uuid();

function mapProcessingError(error: unknown): { status: number; code: string; message: string } {
  if (error instanceof ContentNotFoundError) {
    return { status: 404, code: "CONTENT_NOT_FOUND", message: error.message };
  }
  if (error instanceof WebExtractionNotAvailableError) {
    return { status: 409, code: "WEB_EXTRACTION_NOT_AVAILABLE", message: error.message };
  }
  if (error instanceof ProcessorExtractionError) {
    return { status: 422, code: "WEB_EXTRACTION_FAILED", message: error.message };
  }
  if (error instanceof ProcessorUnavailableError) {
    return { status: 503, code: "PROCESSOR_UNAVAILABLE", message: error.message };
  }
  if (error instanceof WebExtractionIntegrityError) {
    return { status: 502, code: "INVALID_PROCESSOR_RESPONSE", message: error.message };
  }
  return { status: 500, code: "PROCESSING_FAILED", message: "The processing job failed unexpectedly." };
}

export function createJobsRouter(db: Kysely<DatabaseSchema>, webExtractor?: WebPageExtractor): Router {
  const router = Router();

  router.get("/", async (request, response) => {
    const parsed = listQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      response.status(400).json({
        error: { code: "VALIDATION_ERROR", message: "Processing job filters are invalid." },
      });
      return;
    }

    const from = parsed.data.from ? new Date(parsed.data.from) : undefined;
    const to = parsed.data.to ? new Date(parsed.data.to) : undefined;
    if (from && to && from.getTime() > to.getTime()) {
      response.status(400).json({
        error: { code: "INVALID_DATE_RANGE", message: "The start date must be before the end date." },
      });
      return;
    }
    const result = await listProcessingJobs(db, {
      limit: parsed.data.limit,
      offset: parsed.data.offset,
      ...(parsed.data.status ? { status: parsed.data.status } : {}),
      ...(parsed.data.q ? { query: parsed.data.q } : {}),
      ...(from ? { from } : {}),
      ...(to ? { to } : {}),
    });
    response.status(200).json(result);
  });

  router.get("/summary", async (request, response) => {
    const parsed = z
      .object({
        from: z.iso.datetime().optional(),
        to: z.iso.datetime().optional(),
      })
      .safeParse(request.query);
    if (!parsed.success) {
      response.status(400).json({
        error: { code: "VALIDATION_ERROR", message: "Processing job summary dates are invalid." },
      });
      return;
    }

    const to = parsed.data.to ? new Date(parsed.data.to) : new Date();
    const from = parsed.data.from
      ? new Date(parsed.data.from)
      : new Date(to.getTime() - 7 * 24 * 60 * 60 * 1000);
    if (from.getTime() > to.getTime()) {
      response.status(400).json({
        error: { code: "INVALID_DATE_RANGE", message: "The start date must be before the end date." },
      });
      return;
    }
    const summary = await getProcessingJobSummary(db, from, to);
    response.status(200).json(summary);
  });

  router.get("/:id", async (request, response) => {
    const parsedId = idSchema.safeParse(request.params.id);
    if (!parsedId.success) {
      response.status(400).json({
        error: { code: "INVALID_JOB_ID", message: "Processing job ID must be a UUID." },
      });
      return;
    }

    try {
      const result = await getProcessingJobDetail(db, parsedId.data);
      response.status(200).json(result);
    } catch (error) {
      if (error instanceof ProcessingJobNotFoundError) {
        response.status(404).json({
          error: { code: "JOB_NOT_FOUND", message: error.message },
        });
        return;
      }
      throw error;
    }
  });

  router.post("/:id/retry", async (request, response) => {
    const parsedId = idSchema.safeParse(request.params.id);
    if (!parsedId.success) {
      response.status(400).json({
        error: { code: "INVALID_JOB_ID", message: "Processing job ID must be a UUID." },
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
      const queued = await retryProcessingJob(db, parsedId.data);
      const running = await startProcessingJob(db, queued.id);
      try {
        const extraction = await extractWebPageForContent(db, webExtractor, running.contentId);
        const job = await completeProcessingJob(db, running.id, extraction.id);
        response.status(200).json({ extraction, job });
      } catch (error) {
        const mapped = mapProcessingError(error);
        const job = await failProcessingJob(db, running.id, mapped.code, mapped.message);
        response.status(mapped.status).json({ error: { code: mapped.code, message: mapped.message }, job });
      }
    } catch (error) {
      if (error instanceof ProcessingJobNotFoundError) {
        response.status(404).json({ error: { code: "JOB_NOT_FOUND", message: error.message } });
        return;
      }
      if (error instanceof ProcessingJobStateError) {
        response.status(409).json({ error: { code: "JOB_STATE_CONFLICT", message: error.message } });
        return;
      }
      throw error;
    }
  });

  router.post("/:id/cancel", async (request, response) => {
    const parsedId = idSchema.safeParse(request.params.id);
    if (!parsedId.success) {
      response.status(400).json({
        error: { code: "INVALID_JOB_ID", message: "Processing job ID must be a UUID." },
      });
      return;
    }

    try {
      const job = await cancelProcessingJob(db, parsedId.data);
      response.status(200).json({ job });
    } catch (error) {
      if (error instanceof ProcessingJobNotFoundError) {
        response.status(404).json({ error: { code: "JOB_NOT_FOUND", message: error.message } });
        return;
      }
      if (error instanceof ProcessingJobStateError) {
        response.status(409).json({ error: { code: "JOB_STATE_CONFLICT", message: error.message } });
        return;
      }
      throw error;
    }
  });

  return router;
}
