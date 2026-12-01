import { Router } from "express";
import type { Kysely } from "kysely";
import { z } from "zod";
import {
  creatorCollectionInputSchema,
  creatorCollectionOrderInputSchema,
  creatorCollectionUpdateSchema,
} from "@pie/contracts/creator";
import type { DatabaseSchema } from "../db/types.js";
import { CreatorAccountNotFoundError } from "../services/creator-service.js";
import {
  CreatorCollectionConflictError,
  CreatorCollectionMemberLimitError,
  CreatorCollectionNotFoundError,
  CreatorCollectionOrderConflictError,
  addCreatorToCollection,
  createCreatorCollection,
  deleteCreatorCollection,
  listCreatorCollections,
  removeCreatorFromCollection,
  reorderCreatorCollection,
  updateCreatorCollection,
} from "../services/creator-collection-service.js";

const idSchema = z.uuid();

export function createCreatorCollectionsRouter(db: Kysely<DatabaseSchema>): Router {
  const router = Router();

  router.get("/", async (_request, response) => {
    const collections = await listCreatorCollections(db);
    response.status(200).json({ collections });
  });

  router.post("/", async (request, response) => {
    const parsed = creatorCollectionInputSchema.safeParse(request.body);
    if (!parsed.success) {
      response.status(400).json({
        error: { code: "VALIDATION_ERROR", message: "Creator collection input is invalid." },
      });
      return;
    }

    try {
      const collection = await createCreatorCollection(db, parsed.data);
      response.status(201).json({ collection });
    } catch (error) {
      if (error instanceof CreatorCollectionConflictError) {
        response.status(409).json({
          error: { code: "CREATOR_COLLECTION_CONFLICT", message: error.message },
        });
        return;
      }
      throw error;
    }
  });

  router.patch("/:id", async (request, response) => {
    const parsedId = idSchema.safeParse(request.params.id);
    const parsedBody = creatorCollectionUpdateSchema.safeParse(request.body);
    if (!parsedId.success || !parsedBody.success) {
      response.status(400).json({
        error: { code: "VALIDATION_ERROR", message: "Creator collection update is invalid." },
      });
      return;
    }

    try {
      const collection = await updateCreatorCollection(db, parsedId.data, parsedBody.data);
      response.status(200).json({ collection });
    } catch (error) {
      if (error instanceof CreatorCollectionNotFoundError) {
        response.status(404).json({
          error: { code: "CREATOR_COLLECTION_NOT_FOUND", message: error.message },
        });
        return;
      }
      if (error instanceof CreatorCollectionConflictError) {
        response.status(409).json({
          error: { code: "CREATOR_COLLECTION_CONFLICT", message: error.message },
        });
        return;
      }
      throw error;
    }
  });

  router.delete("/:id", async (request, response) => {
    const parsedId = idSchema.safeParse(request.params.id);
    if (!parsedId.success) {
      response.status(400).json({
        error: { code: "INVALID_CREATOR_COLLECTION_ID", message: "Collection ID must be a UUID." },
      });
      return;
    }

    try {
      await deleteCreatorCollection(db, parsedId.data);
      response.status(200).json({ success: true });
    } catch (error) {
      if (error instanceof CreatorCollectionNotFoundError) {
        response.status(404).json({
          error: { code: "CREATOR_COLLECTION_NOT_FOUND", message: error.message },
        });
        return;
      }
      throw error;
    }
  });

  router.put("/:id/creators/:creatorId", async (request, response) => {
    const parsedCollectionId = idSchema.safeParse(request.params.id);
    const parsedCreatorId = idSchema.safeParse(request.params.creatorId);
    if (!parsedCollectionId.success || !parsedCreatorId.success) {
      response.status(400).json({
        error: {
          code: "INVALID_CREATOR_COLLECTION_MEMBER_ID",
          message: "Collection and creator IDs must be UUIDs.",
        },
      });
      return;
    }

    try {
      await addCreatorToCollection(db, parsedCollectionId.data, parsedCreatorId.data);
      response.status(200).json({ success: true });
    } catch (error) {
      if (error instanceof CreatorCollectionNotFoundError) {
        response.status(404).json({
          error: { code: "CREATOR_COLLECTION_NOT_FOUND", message: error.message },
        });
        return;
      }
      if (error instanceof CreatorAccountNotFoundError) {
        response.status(404).json({
          error: { code: "CREATOR_NOT_FOUND", message: error.message },
        });
        return;
      }
      if (error instanceof CreatorCollectionMemberLimitError) {
        response.status(409).json({
          error: { code: "CREATOR_COLLECTION_LIMIT_REACHED", message: error.message },
        });
        return;
      }
      throw error;
    }
  });

  router.delete("/:id/creators/:creatorId", async (request, response) => {
    const parsedCollectionId = idSchema.safeParse(request.params.id);
    const parsedCreatorId = idSchema.safeParse(request.params.creatorId);
    if (!parsedCollectionId.success || !parsedCreatorId.success) {
      response.status(400).json({
        error: {
          code: "INVALID_CREATOR_COLLECTION_MEMBER_ID",
          message: "Collection and creator IDs must be UUIDs.",
        },
      });
      return;
    }

    try {
      await removeCreatorFromCollection(db, parsedCollectionId.data, parsedCreatorId.data);
      response.status(200).json({ success: true });
    } catch (error) {
      if (error instanceof CreatorCollectionNotFoundError) {
        response.status(404).json({
          error: { code: "CREATOR_COLLECTION_NOT_FOUND", message: error.message },
        });
        return;
      }
      if (error instanceof CreatorAccountNotFoundError) {
        response.status(404).json({
          error: { code: "CREATOR_NOT_FOUND", message: error.message },
        });
        return;
      }
      throw error;
    }
  });

  router.patch("/:id/order", async (request, response) => {
    const parsedId = idSchema.safeParse(request.params.id);
    const parsedBody = creatorCollectionOrderInputSchema.safeParse(request.body);
    if (!parsedId.success || !parsedBody.success) {
      response.status(400).json({
        error: { code: "VALIDATION_ERROR", message: "Creator collection order is invalid." },
      });
      return;
    }

    try {
      await reorderCreatorCollection(db, parsedId.data, parsedBody.data.creatorIds);
      response.status(200).json({ success: true });
    } catch (error) {
      if (error instanceof CreatorCollectionNotFoundError) {
        response.status(404).json({
          error: { code: "CREATOR_COLLECTION_NOT_FOUND", message: error.message },
        });
        return;
      }
      if (error instanceof CreatorCollectionOrderConflictError) {
        response.status(409).json({
          error: { code: "CREATOR_COLLECTION_MEMBERSHIP_CHANGED", message: error.message },
        });
        return;
      }
      throw error;
    }
  });

  return router;
}
