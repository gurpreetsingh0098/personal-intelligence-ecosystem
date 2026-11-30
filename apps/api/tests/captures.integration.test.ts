import { createHash, randomUUID } from "node:crypto";
import { rm } from "node:fs/promises";
import { Readable } from "node:stream";
import { tmpdir } from "node:os";
import { join } from "node:path";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { appConfig } from "../src/config.js";
import { createApp } from "../src/app.js";
import { reconcileAssetStore } from "../src/services/asset-reconciliation.js";
import { observeAssetGcCandidates, previewAssetGcCandidates } from "../src/services/asset-gc.js";
import { AssetObjectLockTimeoutError, withAssetObjectLock } from "../src/services/asset-lifecycle-lock.js";
import { LocalAssetStore } from "../src/services/asset-store.js";
import { createDatabase } from "../src/db/database.js";
import { migrateDatabase } from "../src/db/migrate.js";

const db = createDatabase(appConfig);
const lockDb = createDatabase(appConfig);
const assetRoot = join(tmpdir(), `pie-api-assets-${randomUUID()}`);
const assetStorage = new LocalAssetStore(assetRoot);
const articleText =
  "A saved article should preserve its original source and keep extracted interpretation separate. " +
  "The extraction record stores provenance and a content checksum for later verification.";
const webExtractor = {
  async extract(url: string) {
    return {
      sourceUrl: url,
      finalUrl: url,
      extractor: "trafilatura" as const,
      extractorVersion: "2.4.0",
      title: "Example article",
      author: "Ada Lovelace",
      publishedDate: "2026-11-30",
      language: "en",
      text: articleText,
      wordCount: articleText.trim().split(/\s+/).length,
      contentSha256: createHash("sha256").update(articleText, "utf8").digest("hex"),
    };
  },
};
const app = createApp({
  db,
  webOrigin: appConfig.WEB_ORIGIN,
  assetStorage,
  assetMaxBytes: 64,
  webExtractor,
});

async function putAssetObject(storage: LocalAssetStore, bytes: Buffer) {
  const staged = await storage.stage(Readable.from([bytes]), 1024);
  try {
    return await storage.publish(staged);
  } finally {
    await storage.discard(staged);
  }
}

beforeAll(async () => {
  await migrateDatabase(db);
});

beforeEach(async () => {
  await db.deleteFrom("web_extractions").execute();
  await db.deleteFrom("asset_gc_candidates").execute();
  await db.deleteFrom("source_records").execute();
  await db.deleteFrom("content_items").execute();
});

afterAll(async () => {
  try {
    await Promise.all([db.destroy(), lockDb.destroy()]);
  } finally {
    await rm(assetRoot, { recursive: true, force: true });
  }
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
      canonicalUrl: "https://example.com/article",
    });

    const source = await db
      .selectFrom("source_records")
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
    const invalidUrl = await request(app).post("/api/captures").send({ url: "file:///etc/passwd" });
    const empty = await request(app).post("/api/captures").send({});

    expect(invalidUrl.status).toBe(400);
    expect(empty.status).toBe(400);
  });
});

describe("POST /api/inbox/:id/extract", () => {
  it("extracts a saved webpage and preserves extraction provenance", async () => {
    const capture = await request(app).post("/api/captures").send({ url: "https://example.com/article" });
    expect(capture.status).toBe(201);

    const response = await request(app).post(`/api/inbox/${capture.body.item.id}/extract`);

    expect(response.status).toBe(201);
    expect(response.body.extraction).toMatchObject({
      sourceUrl: "https://example.com/article",
      finalUrl: "https://example.com/article",
      extractor: "trafilatura",
      extractorVersion: "2.4.0",
      title: "Example article",
      author: "Ada Lovelace",
      wordCount: articleText.trim().split(/\s+/).length,
    });

    const detail = await request(app).get(`/api/inbox/${capture.body.item.id}`);
    expect(detail.status).toBe(200);
    expect(detail.body.extractions).toHaveLength(1);
    expect(detail.body.extractions[0].contentSha256).toBe(
      createHash("sha256").update(articleText, "utf8").digest("hex"),
    );
  });


  it("rejects a processor payload whose UTF-8 text exceeds the byte limit", async () => {
    const capture = await request(app)
      .post("/api/captures")
      .send({ url: "https://example.com/oversized" });
    expect(capture.status).toBe(201);

    const oversizedText = "é".repeat(524_289);
    const invalidExtractor = {
      async extract(url: string) {
        return {
          sourceUrl: url,
          finalUrl: url,
          extractor: "trafilatura" as const,
          extractorVersion: "2.4.0",
          title: "Oversized article",
          author: null,
          publishedDate: null,
          language: "en",
          text: oversizedText,
          wordCount: 1,
          contentSha256: createHash("sha256").update(oversizedText, "utf8").digest("hex"),
        };
      },
    };
    const isolatedApp = createApp({
      db,
      webOrigin: appConfig.WEB_ORIGIN,
      assetStorage,
      assetMaxBytes: 64,
      webExtractor: invalidExtractor,
    });

    const response = await request(isolatedApp).post(
      `/api/inbox/${capture.body.item.id}/extract`,
    );
    expect(response.status).toBe(502);
    expect(response.body.error.code).toBe("INVALID_PROCESSOR_RESPONSE");
    expect(
      await db
        .selectFrom("web_extractions")
        .select("id")
        .where("content_id", "=", capture.body.item.id)
        .execute(),
    ).toHaveLength(0);
  });

  it("rejects inconsistent derived fields from the processor", async () => {
    const capture = await request(app)
      .post("/api/captures")
      .send({ url: "https://example.com/inconsistent" });
    expect(capture.status).toBe(201);

    const invalidExtractor = {
      async extract(url: string) {
        return {
          sourceUrl: url,
          finalUrl: url,
          extractor: "trafilatura" as const,
          extractorVersion: "2.4.0",
          title: "Inconsistent article",
          author: null,
          publishedDate: null,
          language: "en",
          text: articleText,
          wordCount: 999,
          contentSha256: createHash("sha256").update(articleText, "utf8").digest("hex"),
        };
      },
    };
    const isolatedApp = createApp({
      db,
      webOrigin: appConfig.WEB_ORIGIN,
      assetStorage,
      assetMaxBytes: 64,
      webExtractor: invalidExtractor,
    });

    const response = await request(isolatedApp).post(
      `/api/inbox/${capture.body.item.id}/extract`,
    );
    expect(response.status).toBe(502);
    expect(response.body.error.code).toBe("INVALID_PROCESSOR_RESPONSE");
    expect(
      await db
        .selectFrom("web_extractions")
        .select("id")
        .where("content_id", "=", capture.body.item.id)
        .execute(),
    ).toHaveLength(0);
  });

  it("does not try to extract a note without a source URL", async () => {
    const capture = await request(app).post("/api/captures").send({ text: "A local note." });
    const response = await request(app).post(`/api/inbox/${capture.body.item.id}/extract`);

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe("WEB_EXTRACTION_NOT_AVAILABLE");
  });

  it("returns not found for an unknown content item", async () => {
    const response = await request(app).post(`/api/inbox/${randomUUID()}/extract`);

    expect(response.status).toBe(404);
  });
});

describe("GET /api/inbox", () => {
  it("lists captured items and returns their source provenance", async () => {
    const first = await request(app).post("/api/captures").send({ text: "First note." });
    const second = await request(app)
      .post("/api/captures")
      .send({
        url: "https://example.org/reference",
        platformHint: "telegram",
        sourceContext: {
          integration: "telegram-bot",
          senderLabel: "Saved Messages",
        },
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
      senderLabel: "Saved Messages",
    });
  });
});

describe("local asset storage API", () => {
  it("stores, deduplicates, verifies and downloads an attached file", async () => {
    const capture = await request(app).post("/api/captures").send({ text: "Asset test parent item." });
    expect(capture.status).toBe(201);

    const bytes = Buffer.from("the original bytes are preserved");
    const upload = await request(app)
      .post(`/api/inbox/${capture.body.item.id}/assets`)
      .set("Content-Type", "text/plain")
      .set("X-File-Name", encodeURIComponent("original note.txt"))
      .send(bytes);

    expect(upload.status).toBe(201);
    expect(upload.body.duplicate).toBe(false);
    expect(upload.body.asset).toMatchObject({
      role: "original",
      filename: "original note.txt",
      mediaType: "text/plain",
      byteSize: bytes.byteLength,
    });
    expect(upload.body.asset.sha256).toMatch(/^[a-f0-9]{64}$/);

    const duplicate = await request(app)
      .post(`/api/inbox/${capture.body.item.id}/assets`)
      .set("Content-Type", "text/plain")
      .set("X-File-Name", encodeURIComponent("second copy.txt"))
      .send(bytes);
    expect(duplicate.status).toBe(200);
    expect(duplicate.body.duplicate).toBe(true);
    expect(duplicate.body.asset.id).toBe(upload.body.asset.id);

    const detail = await request(app).get(`/api/inbox/${capture.body.item.id}`);
    expect(detail.status).toBe(200);
    expect(detail.body.assets).toHaveLength(1);
    expect(detail.body.assets[0].sha256).toBe(upload.body.asset.sha256);

    const verification = await request(app).post(`/api/assets/${upload.body.asset.id}/verify`);
    expect(verification.status).toBe(200);
    expect(verification.body.valid).toBe(true);
    expect(verification.body.actualSha256).toBe(upload.body.asset.sha256);
    expect(verification.body.actualByteSize).toBe(bytes.byteLength);

    const download = await request(app).get(`/api/assets/${upload.body.asset.id}/download`);
    expect(download.status).toBe(200);
    expect(download.headers["content-disposition"]).toContain("attachment");
    expect(download.headers["x-content-type-options"]).toBe("nosniff");
    expect(download.headers["cache-control"]).toBe("private, no-store");
    expect(download.body).toEqual(bytes);
  });

  it("serializes concurrent uploads of identical bytes into one live metadata row", async () => {
    const capture = await request(app)
      .post("/api/captures")
      .send({ text: "Concurrent asset upload parent." });
    expect(capture.status).toBe(201);

    const bytes = Buffer.from("same bytes arrive at the same time");
    const upload = () =>
      request(app)
        .post(`/api/inbox/${capture.body.item.id}/assets`)
        .set("Content-Type", "application/octet-stream")
        .set("X-File-Name", "concurrent.bin")
        .send(bytes);

    const responses = await Promise.all([upload(), upload()]);
    expect(responses.map((response) => response.status).sort()).toEqual([200, 201]);
    expect(responses.map((response) => response.body.duplicate).sort()).toEqual([false, true]);
    expect(responses[0].body.asset.id).toBe(responses[1].body.asset.id);

    const digest = responses[0].body.asset.sha256 as string;
    const rows = await db.selectFrom("assets").select("id").where("sha256", "=", digest).execute();
    expect(rows).toHaveLength(1);
    await expect(assetStorage.getObjectInfo(`sha256/${digest.slice(0, 2)}/${digest}`)).resolves.toEqual({
      byteSize: bytes.byteLength,
    });
  });

  it("rejects an upload above the configured size limit", async () => {
    const capture = await request(app).post("/api/captures").send({ text: "Size limit test parent." });
    expect(capture.status).toBe(201);

    const response = await request(app)
      .post(`/api/inbox/${capture.body.item.id}/assets`)
      .set("Content-Type", "application/octet-stream")
      .set("X-File-Name", "too-large.bin")
      .send(Buffer.alloc(65, 1));

    expect(response.status).toBe(413);
    expect(response.body.error.code).toBe("ASSET_TOO_LARGE");
    expect(await db.selectFrom("assets").select("id").execute()).toHaveLength(0);
  });

  it("reports unreferenced and missing objects without modifying the store", async () => {
    const root = join(tmpdir(), `pie-reconcile-assets-${randomUUID()}`);
    const storage = new LocalAssetStore(root);

    try {
      const capture = await request(app).post("/api/captures").send({ text: "Asset reconciliation parent." });
      expect(capture.status).toBe(201);

      const liveBytes = Buffer.from("live referenced object");
      const orphanBytes = Buffer.from("unreferenced object candidate");
      const live = await putAssetObject(storage, liveBytes);
      const orphan = await putAssetObject(storage, orphanBytes);
      const missingDigest = "b".repeat(64);
      const invalidStorageKey = "invalid/storage-key";
      const createdAt = new Date();

      await db
        .insertInto("assets")
        .values([
          {
            id: randomUUID(),
            content_id: capture.body.item.id,
            role: "original",
            storage_key: live.storageKey,
            original_filename: "live.bin",
            media_type: "application/octet-stream",
            byte_size: live.byteSize,
            sha256: live.sha256,
            created_at: createdAt,
          },
          {
            id: randomUUID(),
            content_id: capture.body.item.id,
            role: "preview",
            storage_key: `sha256/bb/${missingDigest}`,
            original_filename: "missing.bin",
            media_type: "application/octet-stream",
            byte_size: 12,
            sha256: missingDigest,
            created_at: createdAt,
          },
          {
            id: randomUUID(),
            content_id: capture.body.item.id,
            role: "thumbnail",
            storage_key: invalidStorageKey,
            original_filename: "invalid.bin",
            media_type: "application/octet-stream",
            byte_size: 8,
            sha256: "c".repeat(64),
            created_at: createdAt,
          },
        ])
        .execute();

      const report = await reconcileAssetStore(db, storage, { maxObjects: 100 });

      expect(report.complete).toBe(true);
      expect(report.mode).toBe("read-only");
      expect(report.destructiveActionsPerformed).toBe(false);
      expect(report.unreferencedObjects.map((object) => object.storageKey)).toContain(orphan.storageKey);
      expect(report.unreferencedObjects.map((object) => object.storageKey)).not.toContain(live.storageKey);
      expect(report.missingReferencedObjects).toContain(`sha256/bb/${missingDigest}`);
      expect(report.invalidReferencedStorageKeys).toContain(invalidStorageKey);
      await expect(storage.getObjectInfo(orphan.storageKey)).resolves.toEqual({
        byteSize: orphanBytes.byteLength,
      });

      const bounded = await reconcileAssetStore(db, storage, { maxObjects: 1 });
      expect(bounded.complete).toBe(false);
      expect(bounded.scanCoverage.referencesComplete).toBe(false);
      expect(bounded.unreferencedObjects).toEqual([]);
      expect(bounded.scanned.uniqueReferences).toBeLessThanOrEqual(1);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});

describe("asset GC candidate journal", () => {
  it("records first-seen and last-seen observations without changing asset objects", async () => {
    const root = join(tmpdir(), `pie-gc-observe-${randomUUID()}`);
    const storage = new LocalAssetStore(root);
    const bytes = Buffer.from("an unreferenced object for the GC journal");

    try {
      const stored = await putAssetObject(storage, bytes);
      const first = await observeAssetGcCandidates(db, storage, {
        maxObjects: 100,
        maxDurationMs: 10_000,
      });

      expect(first.complete).toBe(true);
      expect(first.newCandidates).toBe(1);
      expect(first.trackedCandidates).toBe(1);
      expect(first.destructiveActionsPerformed).toBe(false);

      const initial = await db
        .selectFrom("asset_gc_candidates")
        .selectAll()
        .where("storage_key", "=", stored.storageKey)
        .executeTakeFirstOrThrow();
      expect(initial.byte_size).toBe(bytes.byteLength);
      expect(initial.first_seen_at).toBeInstanceOf(Date);

      const second = await observeAssetGcCandidates(db, storage, {
        maxObjects: 100,
        maxDurationMs: 10_000,
      });
      expect(second.complete).toBe(true);
      expect(second.refreshedCandidates).toBe(1);

      const refreshed = await db
        .selectFrom("asset_gc_candidates")
        .selectAll()
        .where("storage_key", "=", stored.storageKey)
        .executeTakeFirstOrThrow();
      expect(refreshed.first_seen_at.getTime()).toBe(initial.first_seen_at.getTime());
      expect(refreshed.last_seen_at.getTime()).toBeGreaterThanOrEqual(initial.last_seen_at.getTime());
      await expect(storage.getObjectInfo(stored.storageKey)).resolves.toEqual({
        byteSize: bytes.byteLength,
      });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("reports grace-period eligible objects in read-only dry-run mode", async () => {
    const root = join(tmpdir(), `pie-gc-preview-${randomUUID()}`);
    const storage = new LocalAssetStore(root);
    const bytes = Buffer.from("eligible orphan for a dry run");

    try {
      const stored = await putAssetObject(storage, bytes);
      await observeAssetGcCandidates(db, storage, { maxObjects: 100, maxDurationMs: 10_000 });

      const initial = await db
        .selectFrom("asset_gc_candidates")
        .selectAll()
        .where("storage_key", "=", stored.storageKey)
        .executeTakeFirstOrThrow();
      const before = {
        firstSeenAt: initial.first_seen_at.getTime(),
        lastSeenAt: initial.last_seen_at.getTime(),
      };

      const waiting = await previewAssetGcCandidates(db, storage, {
        maxCandidates: 100,
        gracePeriodMs: 7 * 24 * 60 * 60 * 1000,
        maxDurationMs: 10_000,
      });
      expect(waiting.waitingCandidates).toHaveLength(1);
      expect(waiting.eligibleCandidates).toEqual([]);
      expect(waiting.destructiveActionsPerformed).toBe(false);

      await db
        .updateTable("asset_gc_candidates")
        .set({ first_seen_at: new Date(Date.now() - 8 * 24 * 60 * 60 * 1000) })
        .where("storage_key", "=", stored.storageKey)
        .execute();

      const eligible = await previewAssetGcCandidates(db, storage, {
        maxCandidates: 100,
        gracePeriodMs: 7 * 24 * 60 * 60 * 1000,
        maxDurationMs: 10_000,
      });
      expect(eligible.eligibleCandidates).toHaveLength(1);
      expect(eligible.eligibleCandidates[0]?.storageKey).toBe(stored.storageKey);
      expect(eligible.eligibleCandidates[0]?.byteSize).toBe(bytes.byteLength);
      expect(eligible.plannedRemovals).toEqual({ count: 1, byteSize: bytes.byteLength });
      expect(eligible.destructiveActionsPerformed).toBe(false);

      const after = await db
        .selectFrom("asset_gc_candidates")
        .selectAll()
        .where("storage_key", "=", stored.storageKey)
        .executeTakeFirstOrThrow();
      expect(after.first_seen_at.getTime()).toBeLessThanOrEqual(before.firstSeenAt);
      expect(after.last_seen_at.getTime()).toBe(before.lastSeenAt);
      await expect(storage.getObjectInfo(stored.storageKey)).resolves.toEqual({
        byteSize: bytes.byteLength,
      });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("clears a journal entry when a live reference is found during observation", async () => {
    const root = join(tmpdir(), `pie-gc-referenced-${randomUUID()}`);
    const storage = new LocalAssetStore(root);
    const bytes = Buffer.from("object that already has a live reference");

    try {
      const stored = await putAssetObject(storage, bytes);
      const first = await observeAssetGcCandidates(db, storage, {
        maxObjects: 100,
        maxDurationMs: 10_000,
      });
      expect(first.newCandidates).toBe(1);

      const capture = await request(app).post("/api/captures").send({ text: "Existing asset reference." });
      expect(capture.status).toBe(201);

      await db
        .insertInto("assets")
        .values({
          id: randomUUID(),
          content_id: capture.body.item.id,
          role: "original",
          storage_key: stored.storageKey,
          original_filename: "already-live.bin",
          media_type: "application/octet-stream",
          byte_size: stored.byteSize,
          sha256: stored.sha256,
          created_at: new Date(),
        })
        .execute();

      const second = await observeAssetGcCandidates(db, storage, {
        maxObjects: 100,
        maxDurationMs: 10_000,
      });
      expect(second.referencedObjects).toBe(1);
      expect(second.clearedReferencedCandidates).toBe(1);
      await expect(
        db
          .selectFrom("asset_gc_candidates")
          .select("storage_key")
          .where("storage_key", "=", stored.storageKey)
          .executeTakeFirst(),
      ).resolves.toBeUndefined();
      await expect(storage.getObjectInfo(stored.storageKey)).resolves.toEqual({
        byteSize: bytes.byteLength,
      });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("clears a candidate when an upload creates a live reference under the same lock", async () => {
    const bytes = Buffer.from("candidate object that becomes referenced");
    const stored = await putAssetObject(assetStorage, bytes);
    await observeAssetGcCandidates(db, assetStorage, { maxObjects: 100, maxDurationMs: 10_000 });

    const candidate = await db
      .selectFrom("asset_gc_candidates")
      .select("storage_key")
      .where("storage_key", "=", stored.storageKey)
      .executeTakeFirst();
    expect(candidate).toBeDefined();

    const capture = await request(app).post("/api/captures").send({ text: "Reference an existing orphan." });
    expect(capture.status).toBe(201);

    const upload = await request(app)
      .post(`/api/inbox/${capture.body.item.id}/assets`)
      .set("Content-Type", "application/octet-stream")
      .set("X-File-Name", "promoted.bin")
      .send(bytes);
    expect(upload.status).toBe(201);

    await expect(
      db
        .selectFrom("asset_gc_candidates")
        .select("storage_key")
        .where("storage_key", "=", stored.storageKey)
        .executeTakeFirst(),
    ).resolves.toBeUndefined();

    const reference = await db
      .selectFrom("assets")
      .select("id")
      .where("storage_key", "=", stored.storageKey)
      .executeTakeFirst();
    expect(reference).toBeDefined();
  });

  it("marks an object scan incomplete when the filesystem inventory is bounded", async () => {
    const root = join(tmpdir(), `pie-gc-bounded-${randomUUID()}`);
    const storage = new LocalAssetStore(root);

    try {
      await putAssetObject(storage, Buffer.from("first bounded candidate"));
      await putAssetObject(storage, Buffer.from("second bounded candidate"));

      const report = await observeAssetGcCandidates(db, storage, {
        maxObjects: 1,
        maxDurationMs: 10_000,
      });
      expect(report.complete).toBe(false);
      expect(report.scanCoverage.filesystemComplete).toBe(false);
      expect(report.destructiveActionsPerformed).toBe(false);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});

describe("asset lifecycle locks", () => {
  it("serializes the same object key across independent database pools", async () => {
    const storageKey = `sha256/aa/${"a".repeat(64)}`;
    let markFirstEntered!: () => void;
    let releaseFirst!: () => void;
    const firstEntered = new Promise<void>((resolve) => {
      markFirstEntered = resolve;
    });
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });

    const first = withAssetObjectLock(
      db,
      storageKey,
      async (lockedDb) => {
        await lockedDb.selectFrom("content_items").select("id").limit(1).execute();
        markFirstEntered();
        await firstGate;
        return "first";
      },
      1,
    );

    await firstEntered;
    let secondCallbackEntered = false;

    try {
      await expect(
        withAssetObjectLock(
          lockDb,
          storageKey,
          async () => {
            secondCallbackEntered = true;
            return "second";
          },
          0.1,
        ),
      ).rejects.toBeInstanceOf(AssetObjectLockTimeoutError);
      expect(secondCallbackEntered).toBe(false);
    } finally {
      releaseFirst();
    }

    await expect(first).resolves.toBe("first");
    await expect(withAssetObjectLock(lockDb, storageKey, async () => "second", 1)).resolves.toBe("second");
  });

  it("allows different object keys to hold independent locks", async () => {
    const firstKey = `sha256/aa/${"a".repeat(64)}`;
    const secondKey = `sha256/cc/${"c".repeat(64)}`;
    let markFirstEntered!: () => void;
    let releaseFirst!: () => void;
    const firstEntered = new Promise<void>((resolve) => {
      markFirstEntered = resolve;
    });
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });

    const first = withAssetObjectLock(
      db,
      firstKey,
      async () => {
        markFirstEntered();
        await firstGate;
        return "first";
      },
      1,
    );
    await firstEntered;

    try {
      await expect(withAssetObjectLock(lockDb, secondKey, async () => "second", 0.1)).resolves.toBe("second");
    } finally {
      releaseFirst();
    }

    await expect(first).resolves.toBe("first");
  });

  it("releases the object lock when protected work throws", async () => {
    const storageKey = `sha256/bb/${"b".repeat(64)}`;

    await expect(
      withAssetObjectLock(
        db,
        storageKey,
        async () => {
          throw new Error("asset metadata persistence failed");
        },
        1,
      ),
    ).rejects.toThrow("asset metadata persistence failed");

    await expect(withAssetObjectLock(lockDb, storageKey, async () => "recovered", 1)).resolves.toBe(
      "recovered",
    );
  });
});
