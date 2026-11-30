import { randomUUID } from "node:crypto";
import { rm } from "node:fs/promises";
import { Readable } from "node:stream";
import { tmpdir } from "node:os";
import { join } from "node:path";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { appConfig } from "../src/config.js";
import { createApp } from "../src/app.js";
import { reconcileAssetStore } from "../src/services/asset-reconciliation.js";
import { AssetObjectLockTimeoutError, withAssetObjectLock } from "../src/services/asset-lifecycle-lock.js";
import { LocalAssetStore } from "../src/services/asset-store.js";
import { createDatabase } from "../src/db/database.js";
import { migrateDatabase } from "../src/db/migrate.js";

const db = createDatabase(appConfig);
const lockDb = createDatabase(appConfig);
const assetRoot = join(tmpdir(), `pie-api-assets-${randomUUID()}`);
const assetStorage = new LocalAssetStore(assetRoot);
const app = createApp({
  db,
  webOrigin: appConfig.WEB_ORIGIN,
  assetStorage,
  assetMaxBytes: 64,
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
