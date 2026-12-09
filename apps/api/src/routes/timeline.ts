import { Router } from "express";
import type { Request, Response } from "express";
import { timelineQuerySchema, timelineResponseSchema } from "@pie/contracts/timeline";
import type { Kysely } from "kysely";
import type { DatabaseSchema } from "../db/types.js";
import { getTimeline } from "../services/timeline-service.js";

export function createTimelineRouter(db: Kysely<DatabaseSchema>): Router {
  const router = Router();
  router.get("/", async (request: Request, response: Response) => {
    const parsed = timelineQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      response
        .status(400)
        .json({ error: { code: "VALIDATION_ERROR", message: "Timeline query is invalid." } });
      return;
    }
    response.status(200).json(timelineResponseSchema.parse(await getTimeline(db, parsed.data)));
  });
  return router;
}
