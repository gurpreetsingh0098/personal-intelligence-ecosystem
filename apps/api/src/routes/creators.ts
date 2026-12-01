import { Router } from "express";
import type { Kysely } from "kysely";
import { z } from "zod";
import type { DatabaseSchema } from "../db/types.js";
import { CreatorAccountNotFoundError } from "../services/creator-service.js";
import { listCreatorCollectionCreatorIds } from "../services/creator-collection-service.js";
import {
  CreatorLabelNotFoundError,
  assignCreatorLabel,
  listCreatorLabels,
  removeCreatorLabelAssignment,
} from "../services/creator-label-service.js";
import {
  CreatorSubscriptionNotFoundError,
  followCreator,
  getCreatorDetail,
  listCreatorWorkspace,
  setCreatorFollowStatus,
  unfollowCreator,
} from "../services/creator-subscription-service.js";

const idSchema = z.uuid();
const listQuerySchema = z.object({
  q: z.string().trim().max(100).default(""),
  status: z.enum(["all", "active", "paused", "unfollowed", "not_followed"]).default("all"),
  labelId: z.uuid().optional(),
  collectionId: z.uuid().optional(),
});
const followStatusSchema = z.object({ status: z.enum(["active", "paused"]) });

export function createCreatorsRouter(db: Kysely<DatabaseSchema>): Router {
  const router = Router();

  router.get("/", async (request, response) => {
    const parsed = listQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      response.status(400).json({
        error: { code: "VALIDATION_ERROR", message: "Creator query is invalid." },
      });
      return;
    }
    const { q, status, labelId, collectionId } = parsed.data;
    const collectionCreatorIds = collectionId
      ? await listCreatorCollectionCreatorIds(db, collectionId)
      : undefined;
    if (collectionId && collectionCreatorIds === null) {
      response.status(404).json({
        error: { code: "CREATOR_COLLECTION_NOT_FOUND", message: "The creator collection does not exist." },
      });
      return;
    }
    const [creators, labels] = await Promise.all([
      listCreatorWorkspace(db, {
        status,
        query: q,
        ...(labelId ? { labelId } : {}),
        ...(collectionCreatorIds !== undefined && collectionCreatorIds !== null
          ? { creatorAccountIds: collectionCreatorIds }
          : {}),
      }),
      listCreatorLabels(db),
    ]);
    response.status(200).json({ creators, labels });
  });

  router.get("/:id", async (request, response) => {
    const parsedId = idSchema.safeParse(request.params.id);
    if (!parsedId.success) {
      response.status(400).json({
        error: { code: "INVALID_CREATOR_ID", message: "Creator ID must be a UUID." },
      });
      return;
    }
    const detail = await getCreatorDetail(db, parsedId.data);
    if (!detail) {
      response.status(404).json({
        error: { code: "CREATOR_NOT_FOUND", message: "The creator account does not exist." },
      });
      return;
    }
    response.status(200).json(detail);
  });

  router.put("/:id/follow", async (request, response) => {
    const parsedId = idSchema.safeParse(request.params.id);
    if (!parsedId.success) {
      response.status(400).json({
        error: { code: "INVALID_CREATOR_ID", message: "Creator ID must be a UUID." },
      });
      return;
    }
    try {
      const subscription = await followCreator(db, parsedId.data);
      response.status(200).json({ subscription });
    } catch (error) {
      if (error instanceof CreatorAccountNotFoundError) {
        response.status(404).json({ error: { code: "CREATOR_NOT_FOUND", message: error.message } });
        return;
      }
      throw error;
    }
  });

  router.patch("/:id/follow", async (request, response) => {
    const parsedId = idSchema.safeParse(request.params.id);
    const parsedBody = followStatusSchema.safeParse(request.body);
    if (!parsedId.success || !parsedBody.success) {
      response.status(400).json({
        error: { code: "VALIDATION_ERROR", message: "Follow status update is invalid." },
      });
      return;
    }
    try {
      const subscription = await setCreatorFollowStatus(db, parsedId.data, parsedBody.data.status);
      response.status(200).json({ subscription });
    } catch (error) {
      if (error instanceof CreatorSubscriptionNotFoundError) {
        response.status(404).json({ error: { code: "CREATOR_NOT_FOLLOWED", message: error.message } });
        return;
      }
      throw error;
    }
  });

  router.delete("/:id/follow", async (request, response) => {
    const parsedId = idSchema.safeParse(request.params.id);
    if (!parsedId.success) {
      response.status(400).json({
        error: { code: "INVALID_CREATOR_ID", message: "Creator ID must be a UUID." },
      });
      return;
    }
    const subscription = await unfollowCreator(db, parsedId.data);
    response.status(200).json({ subscription });
  });

  router.put("/:id/labels/:labelId", async (request, response) => {
    const parsedCreatorId = idSchema.safeParse(request.params.id);
    const parsedLabelId = idSchema.safeParse(request.params.labelId);
    if (!parsedCreatorId.success || !parsedLabelId.success) {
      response.status(400).json({
        error: { code: "INVALID_CREATOR_OR_LABEL_ID", message: "Creator and label IDs must be UUIDs." },
      });
      return;
    }
    try {
      await assignCreatorLabel(db, parsedCreatorId.data, parsedLabelId.data);
      response.status(200).json({ success: true });
    } catch (error) {
      if (error instanceof CreatorAccountNotFoundError) {
        response.status(404).json({ error: { code: "CREATOR_NOT_FOUND", message: error.message } });
        return;
      }
      if (error instanceof CreatorLabelNotFoundError) {
        response.status(404).json({ error: { code: "CREATOR_LABEL_NOT_FOUND", message: error.message } });
        return;
      }
      throw error;
    }
  });

  router.delete("/:id/labels/:labelId", async (request, response) => {
    const parsedCreatorId = idSchema.safeParse(request.params.id);
    const parsedLabelId = idSchema.safeParse(request.params.labelId);
    if (!parsedCreatorId.success || !parsedLabelId.success) {
      response.status(400).json({
        error: { code: "INVALID_CREATOR_OR_LABEL_ID", message: "Creator and label IDs must be UUIDs." },
      });
      return;
    }
    try {
      await removeCreatorLabelAssignment(db, parsedCreatorId.data, parsedLabelId.data);
      response.status(200).json({ success: true });
    } catch (error) {
      if (error instanceof CreatorAccountNotFoundError) {
        response.status(404).json({ error: { code: "CREATOR_NOT_FOUND", message: error.message } });
        return;
      }
      if (error instanceof CreatorLabelNotFoundError) {
        response.status(404).json({ error: { code: "CREATOR_LABEL_NOT_FOUND", message: error.message } });
        return;
      }
      throw error;
    }
  });

  return router;
}
