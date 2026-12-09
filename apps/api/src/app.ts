import cors from "cors";
import express from "express";
import type { Kysely } from "kysely";
import { pingDatabase } from "./db/database.js";
import type { DatabaseSchema } from "./db/types.js";
import { createCapturesRouter } from "./routes/captures.js";
import { createInboxRouter } from "./routes/inbox.js";
import { createTimelineRouter } from "./routes/timeline.js";
import { createTrashRouter } from "./routes/trash.js";
import { createWhatsAppImportsRouter } from "./routes/whatsapp-imports.js";
import { createAssetsRouter } from "./routes/assets.js";
import { createCreatorsRouter } from "./routes/creators.js";
import { createCreatorLabelsRouter } from "./routes/creator-labels.js";
import { createCreatorCollectionsRouter } from "./routes/creator-collections.js";
import { LocalAssetStore, type AssetStorage } from "./services/asset-store.js";
import type { WebPageExtractor } from "./services/web-extraction-service.js";
import type { MediaAssetProcessor } from "./services/media-processor-client.js";

export interface AppDependencies {
  db: Kysely<DatabaseSchema>;
  webOrigin: string;
  assetStorage?: AssetStorage;
  assetMaxBytes?: number;
  webExtractor?: WebPageExtractor;
  mediaProcessor?: MediaAssetProcessor;
}

export function createApp(dependencies: AppDependencies) {
  const app = express();
  const assetStorage = dependencies.assetStorage ?? new LocalAssetStore("../../.data/assets");
  const assetMaxBytes = dependencies.assetMaxBytes ?? 512 * 1024 * 1024;

  app.disable("x-powered-by");
  app.use(cors({ origin: dependencies.webOrigin }));
  app.use(
    "/api",
    createAssetsRouter(dependencies.db, assetStorage, assetMaxBytes, dependencies.mediaProcessor),
  );
  app.use(express.json({ limit: "256kb" }));

  app.get("/health/live", (_request, response) => {
    response.status(200).json({ status: "ok", service: "api" });
  });

  app.get("/health/ready", async (_request, response) => {
    try {
      await pingDatabase(dependencies.db);
      response.status(200).json({ status: "ready", checks: { database: "ok" } });
    } catch {
      response.status(503).json({ status: "not_ready", checks: { database: "unavailable" } });
    }
  });

  app.use("/api/creators", createCreatorsRouter(dependencies.db));
  app.use("/api/creator-labels", createCreatorLabelsRouter(dependencies.db));
  app.use("/api/creator-collections", createCreatorCollectionsRouter(dependencies.db));
  app.use("/api/captures", createCapturesRouter(dependencies.db));
  app.use("/api/inbox", createInboxRouter(dependencies.db, dependencies.webExtractor));
  app.use("/api/timeline", createTimelineRouter(dependencies.db));
  app.use("/api/trash", createTrashRouter(dependencies.db));
  app.use("/api/imports/whatsapp", createWhatsAppImportsRouter(dependencies.db, assetStorage, assetMaxBytes));

  app.use((_request, response) => {
    response.status(404).json({
      error: { code: "NOT_FOUND", message: "Route not found" },
    });
  });

  app.use(
    (error: unknown, _request: express.Request, response: express.Response, next: express.NextFunction) => {
      if (response.headersSent) {
        next(error);
        return;
      }

      if (error && typeof error === "object" && "status" in error && error.status === 413) {
        response.status(413).json({
          error: { code: "PAYLOAD_TOO_LARGE", message: "Request body exceeds the configured size limit." },
        });
        return;
      }

      if (
        error &&
        typeof error === "object" &&
        "status" in error &&
        error.status === 400 &&
        error instanceof SyntaxError
      ) {
        response.status(400).json({
          error: { code: "INVALID_JSON", message: "Request body must contain valid JSON." },
        });
        return;
      }

      const message = error instanceof Error ? error.message : "Unknown error";
      console.error("Unhandled API request failure:", message);
      response.status(500).json({
        error: { code: "INTERNAL_ERROR", message: "An unexpected error occurred." },
      });
    },
  );

  return app;
}
