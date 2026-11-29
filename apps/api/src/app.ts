import cors from "cors";
import express from "express";
import { config } from "./config.js";

export const app = express();

app.disable("x-powered-by");
app.use(cors({ origin: config.WEB_ORIGIN }));
app.use(express.json({ limit: "256kb" }));

app.get("/health/live", (_request, response) => {
  response.status(200).json({ status: "ok", service: "api" });
});

app.get("/health/ready", (_request, response) => {
  // Dependency connectivity checks will be added alongside database/queue adapters.
  response.status(200).json({ status: "ready", checks: { configuration: "ok" } });
});

app.use((_request, response) => {
  response.status(404).json({ error: { code: "NOT_FOUND", message: "Route not found" } });
});

app.use(
  (
    error: unknown,
    _request: express.Request,
    response: express.Response,
    _next: express.NextFunction,
  ) => {
    console.error("Unhandled request error", error);
    response.status(500).json({
      error: { code: "INTERNAL_ERROR", message: "An unexpected error occurred" },
    });
  },
);
