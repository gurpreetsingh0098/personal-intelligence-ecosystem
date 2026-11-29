import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { appConfig } from "../src/config.js";
import { createApp } from "../src/app.js";
import { createDatabase } from "../src/db/database.js";
import { migrateDatabase } from "../src/db/migrate.js";

const db = createDatabase(appConfig);
const app = createApp({ db, webOrigin: appConfig.WEB_ORIGIN });

beforeAll(async () => {
  await migrateDatabase(db);
});

beforeEach(async () => {
  await db.deleteFrom("source_records").execute();
  await db.deleteFrom("content_items").execute();
});

afterAll(async () => {
  await db.destroy();
});

describe("API health", () => {
  it("reports liveness independently of database readiness", async () => {
    const response = await request(app).get("/health/live");

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: "ok", service: "api" });
  });

  it("reports database readiness", async () => {
    const response = await request(app).get("/health/ready");

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: "ready", checks: { database: "ok" } });
  });
});

describe("POST /api/captures", () => {
  it("creates a URL capture and keeps the original source URL", async () => {
    const originalUrl = "https://example.com/article?utm_source=newsletter#section";
    const response = await request(app).post("/api/captures").send({ url: originalUrl });

    expect(response.status).toBe(201);
    expect(response.body.duplicate).toBe(false);
    expect(response.body.item).toMatchObject({
      kind: "link",
      status: "received",
      title: "example.com",
      canonicalUrl: "https://example.com/article"
    });

    const source = await db.selectFrom("source_records")
      .select(["original_url", "platform"])
      .executeTakeFirstOrThrow();

    expect(source).toEqual({ original_url: originalUrl, platform: "web" });
  });

  it("deduplicates tracking variants while retaining each source capture", async () => {
    const first = await request(app)
      .post("/api/captures")
      .send({ url: "https://example.com/article?utm_source=one" });
    const second = await request(app)
      .post("/api/captures")
      .send({ url: "https://example.com/article?utm_campaign=two" });

    expect(first.status).toBe(201);
    expect(second.status).toBe(200);
    expect(second.body.duplicate).toBe(true);
    expect(second.body.item.id).toBe(first.body.item.id);

    const sources = await db.selectFrom("source_records").select("id").execute();
    expect(sources).toHaveLength(2);
  });

  it("treats the same idempotency key as a retry, but rejects a changed payload", async () => {
    const first = await request(app)
      .post("/api/captures")
      .set("Idempotency-Key", "telegram-message-123")
      .send({ text: "A useful note from a saved message." });
    const retry = await request(app)
      .post("/api/captures")
      .set("Idempotency-Key", "telegram-message-123")
      .send({ text: "A useful note from a saved message." });
    const conflict = await request(app)
      .post("/api/captures")
      .set("Idempotency-Key", "telegram-message-123")
      .send({ text: "A different payload." });

    expect(first.status).toBe(201);
    expect(retry.status).toBe(200);
    expect(retry.body.item.id).toBe(first.body.item.id);
    expect(conflict.status).toBe(409);

    const sources = await db.selectFrom("source_records").select("id").execute();
    expect(sources).toHaveLength(1);
  });

  it("rejects non-HTTP URL schemes and empty capture payloads", async () => {
    const invalidUrl = await request(app)
      .post("/api/captures")
      .send({ url: "file:///etc/passwd" });
    const empty = await request(app).post("/api/captures").send({});

    expect(invalidUrl.status).toBe(400);
    expect(empty.status).toBe(400);
  });
});

describe("GET /api/inbox", () => {
  it("lists captured items and returns their source provenance", async () => {
    const first = await request(app)
      .post("/api/captures")
      .send({ text: "First note." });
    const second = await request(app)
      .post("/api/captures")
      .send({
        url: "https://example.org/reference",
        platformHint: "telegram",
        sourceContext: {
          integration: "telegram-bot",
          senderLabel: "Saved Messages"
        }
      });

    expect(first.status).toBe(201);
    expect(second.status).toBe(201);

    const inbox = await request(app).get("/api/inbox?limit=20");
    expect(inbox.status).toBe(200);
    expect(inbox.body.items).toHaveLength(2);
    expect(inbox.body.items.map((item: { id: string }) => item.id)).toContain(second.body.item.id);

    const detail = await request(app).get(`/api/inbox/${second.body.item.id}`);
    expect(detail.status).toBe(200);
    expect(detail.body.sources[0]).toMatchObject({
      platform: "telegram",
      integration: "telegram-bot",
      senderLabel: "Saved Messages"
    });
  });
});
