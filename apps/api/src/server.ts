import { app } from "./app.js";
import { config } from "./config.js";

const server = app.listen(config.PORT, config.HOST, () => {
  console.info(`API listening on http://${config.HOST}:${config.PORT}`);
});

function shutdown(signal: string): void {
  console.info(`${signal} received; shutting down API`);
  server.close((error) => {
    if (error) {
      console.error("API shutdown failed", error);
      process.exit(1);
    }
    process.exit(0);
  });
}

process.once("SIGINT", () => shutdown("SIGINT"));
process.once("SIGTERM", () => shutdown("SIGTERM"));
