import type { Server } from "node:http";
import { appConfig } from "./config.js";
import { createDatabase, pingDatabase } from "./db/database.js";
import { createApp } from "./app.js";
import { LocalAssetStore } from "./services/asset-store.js";
import { ProcessorWebPageExtractor } from "./services/processor-client.js";
import { ProcessorMediaAssetProcessor } from "./services/media-processor-client.js";

async function startServer(): Promise<{ server: Server; close: () => Promise<void> }> {
  const db = createDatabase(appConfig);

  try {
    await pingDatabase(db);
    const app = createApp({
      db,
      webOrigin: appConfig.WEB_ORIGIN,
      assetStorage: new LocalAssetStore(appConfig.ASSET_STORAGE_ROOT),
      assetMaxBytes: appConfig.ASSET_MAX_BYTES,
      webExtractor: new ProcessorWebPageExtractor(appConfig.PROCESSOR_URL),
      mediaProcessor: new ProcessorMediaAssetProcessor(appConfig.MEDIA_PROCESSOR_URL),
    });

    const server = await new Promise<Server>((resolve, reject) => {
      const listener = app.listen(appConfig.PORT, appConfig.HOST, () => resolve(listener));
      listener.once("error", reject);
    });

    process.stdout.write(`API listening on http://${appConfig.HOST}:${appConfig.PORT}\n`);

    return {
      server,
      close: async () => {
        await new Promise<void>((resolve, reject) => {
          server.close((error) => (error ? reject(error) : resolve()));
        });
        await db.destroy();
      },
    };
  } catch (error) {
    await db.destroy();
    throw error;
  }
}

const runtime = await startServer();
let closing = false;

async function shutdown(signal: string): Promise<void> {
  if (closing) return;
  closing = true;
  process.stdout.write(`Received ${signal}; shutting down API.\n`);
  try {
    await runtime.close();
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown shutdown error";
    process.stderr.write(`API shutdown failed: ${message}\n`);
    process.exitCode = 1;
  }
}

process.once("SIGINT", () => void shutdown("SIGINT"));
process.once("SIGTERM", () => void shutdown("SIGTERM"));
