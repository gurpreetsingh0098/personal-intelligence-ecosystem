import { Router } from "express";
import { z } from "zod";
import type { Kysely } from "kysely";
import type { DatabaseSchema } from "../db/types.js";
import { getProcessingJobDetail, listProcessingJobs } from "../services/processing-job-service.js";
import { ProcessingJobNotFoundError } from "../services/processing-job-service.js";

const listQuerySchema = z.object({
  status: z.enum(["queued", "running", "succeeded", "failed", "cancelled"]).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  offset: z.coerce.number().int().min(0).max(100_000).default(0),
});
const idSchema = z.uuid();

export function createJobsRouter(db: Kysely<DatabaseSchema>): Router {
  const router = Router();

  router.get("/", async (request, response) => {
    const parsed = listQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      response.status(400).json({
        error: { code: "VALIDATION_ERROR", message: "Processing job filters are invalid." },
      });
      return;
    }

    const result = await listProcessingJobs(db, parsed.data);
    response.status(200).json(result);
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

  return router;
}
