import { createHash, randomUUID } from "node:crypto";
import { readFile, rm } from "node:fs/promises";
import { Readable } from "node:stream";
import { tmpdir } from "node:os";
import { join } from "node:path";
import request from "supertest";
import { creatorAccountInputSchema, creatorAttributionInputSchema } from "@pie/contracts/creator";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { appConfig } from "../src/config.js";
import { createApp } from "../src/app.js";
import { reconcileAssetStore } from "../src/services/asset-reconciliation.js";
import { observeAssetGcCandidates, previewAssetGcCandidates } from "../src/services/asset-gc.js";
import { AssetObjectLockTimeoutError, withAssetObjectLock } from "../src/services/asset-lifecycle-lock.js";
import { LocalAssetStore } from "../src/services/asset-store.js";
import {
  createContentCreatorAttribution,
  CreatorAttributionSourceMismatchError,
  CreatorIdentityConflictError,
  CreatorProfileSnapshotMismatchError,
  recordCreatorProfileSnapshot,
  resolveOrCreateCreatorAccount,
} from "../src/services/creator-service.js";
import {
  down as rollbackWhatsAppIdentityMigration,
  up as applyWhatsAppIdentityMigration,
} from "../src/db/migrations/012_whatsapp_conversation_identity.js";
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
      authorProfiles: [
        {
          name: "Ada Lovelace",
          profileUrl: "https://example.com/authors/ada-lovelace",
          accountType: "person",
          description: "Mathematician and writer.",
        },
      ],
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

async function createCreatorContentFixture() {
  const contentId = randomUUID();
  const sourceRecordId = randomUUID();
  const now = new Date();

  await db
    .insertInto("content_items")
    .values({
      id: contentId,
      kind: "link",
      status: "received",
      title: "Creator attribution fixture",
      summary: null,
      raw_text: null,
      canonical_url: null,
      canonical_url_hash: null,
    })
    .execute();

  await db
    .insertInto("source_records")
    .values({
      id: sourceRecordId,
      content_id: contentId,
      platform: "web",
      original_url: "https://example.com/creator-fixture",
      integration: null,
      external_message_id: null,
      sender_label: "Forwarded by user",
      captured_at: now,
      idempotency_key: null,
      request_hash: null,
    })
    .execute();

  return { contentId, sourceRecordId };
}

async function createCreatorAccountFixture() {
  const id = randomUUID();
  const now = new Date();
  await db
    .insertInto("creator_accounts")
    .values({
      id,
      platform: "test",
      platform_instance: "",
      external_account_id: randomUUID(),
      canonical_identity_url: null,
      canonical_identity_url_hash: null,
      first_observed_at: now,
      last_observed_at: now,
    })
    .execute();
  return id;
}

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
  await db.deleteFrom("whatsapp_import_attachments").execute();
  await db.deleteFrom("whatsapp_source_message_links").execute();
  await db.deleteFrom("whatsapp_source_messages").execute();
  await db.deleteFrom("whatsapp_import_requests").execute();
  await db.deleteFrom("whatsapp_import_batches").execute();
  await db.deleteFrom("creator_collection_members").execute();
  await db.deleteFrom("creator_collections").execute();
  await db.deleteFrom("content_creator_attributions").execute();
  await db.deleteFrom("creator_profile_snapshots").execute();
  await db.deleteFrom("creator_subscriptions").execute();
  await db.deleteFrom("creator_label_assignments").execute();
  await db.deleteFrom("creator_labels").execute();
  await db.deleteFrom("creator_accounts").execute();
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

describe("POST /api/imports/whatsapp/preview", () => {
  async function libraryCounts() {
    const [content, sources, assets] = await Promise.all([
      db
        .selectFrom("content_items")
        .select(({ fn }) => fn.countAll<number>().as("total"))
        .executeTakeFirstOrThrow(),
      db
        .selectFrom("source_records")
        .select(({ fn }) => fn.countAll<number>().as("total"))
        .executeTakeFirstOrThrow(),
      db
        .selectFrom("assets")
        .select(({ fn }) => fn.countAll<number>().as("total"))
        .executeTakeFirstOrThrow(),
    ]);
    return { content: Number(content.total), sources: Number(sources.total), assets: Number(assets.total) };
  }

  async function storedObjectKeys() {
    return (await assetStorage.listObjects(1_000, 2_000)).objects.map((object) => object.storageKey).sort();
  }

  it("returns a metadata-only archive preview without mutating MariaDB or the asset store", async () => {
    const archive = await readFile(new URL("./fixtures/whatsapp-export/valid-export.zip", import.meta.url));
    const beforeCounts = await libraryCounts();
    const beforeObjects = await storedObjectKeys();

    const response = await request(app)
      .post("/api/imports/whatsapp/preview")
      .set("Content-Type", "application/octet-stream")
      .set("X-File-Name", "export.zip")
      .send(archive)
      .expect(200);

    expect(response.body.preview).toMatchObject({
      format: "zip",
      sourceSha256: createHash("sha256").update(archive).digest("hex"),
      sourceByteSize: archive.byteLength,
      conversationLabel: "Product Team",
      messageCount: 3,
      urlCount: 2,
    });
    expect(response.body.preview.messages[0]).toMatchObject({
      sequence: 0,
      senderLabel: "Alex",
      messageType: "user",
      rawText: expect.any(String),
      links: expect.any(Array),
    });
    expect(response.body.preview.attachments).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ filename: "IMG-20261207-WA0001.jpg", association: "matched" }),
        expect.objectContaining({ filename: "voice-note.unknown", association: "unmatched" }),
      ]),
    );
    for (const attachment of response.body.preview.attachments) {
      expect(attachment).not.toHaveProperty("bytes");
      expect(attachment).not.toHaveProperty("archivePath");
    }

    expect(await libraryCounts()).toEqual(beforeCounts);
    expect(await storedObjectKeys()).toEqual(beforeObjects);
  });

  it("returns a stable unsafe-path error for a hostile archive without writing files or records", async () => {
    const archive = await readFile(new URL("./fixtures/whatsapp-export/path-traversal.zip", import.meta.url));
    const beforeCounts = await libraryCounts();
    const beforeObjects = await storedObjectKeys();

    const response = await request(app)
      .post("/api/imports/whatsapp/preview")
      .set("Content-Type", "application/octet-stream")
      .set("X-File-Name", "hostile.zip")
      .send(archive)
      .expect(400);

    expect(response.body.error.code).toBe("ZIP_UNSAFE_PATH");
    expect(await libraryCounts()).toEqual(beforeCounts);
    expect(await storedObjectKeys()).toEqual(beforeObjects);
  });

  it("rejects unsupported content types and filenames", async () => {
    await request(app)
      .post("/api/imports/whatsapp/preview")
      .send({ file: "not a binary export" })
      .expect(415);

    await request(app)
      .post("/api/imports/whatsapp/preview")
      .set("Content-Type", "application/octet-stream")
      .set("X-File-Name", "export.exe")
      .send(Buffer.from("content"))
      .expect(400);
  });

  it("rejects malformed ZIP data and preserves the parser error code", async () => {
    const response = await request(app)
      .post("/api/imports/whatsapp/preview")
      .set("Content-Type", "application/octet-stream")
      .set("X-File-Name", "export.zip")
      .send(Buffer.from("not a ZIP archive"))
      .expect(400);

    expect(response.body.error.code).toBe("ZIP_INVALID");
  });
});

describe("POST /api/imports/whatsapp/commit", () => {
  async function persistedCounts() {
    const [content, sources, assets, batches, messages, links, attachments, requests] = await Promise.all([
      db
        .selectFrom("content_items")
        .select(({ fn }) => fn.countAll<number>().as("total"))
        .executeTakeFirstOrThrow(),
      db
        .selectFrom("source_records")
        .select(({ fn }) => fn.countAll<number>().as("total"))
        .executeTakeFirstOrThrow(),
      db
        .selectFrom("assets")
        .select(({ fn }) => fn.countAll<number>().as("total"))
        .executeTakeFirstOrThrow(),
      db
        .selectFrom("whatsapp_import_batches")
        .select(({ fn }) => fn.countAll<number>().as("total"))
        .executeTakeFirstOrThrow(),
      db
        .selectFrom("whatsapp_source_messages")
        .select(({ fn }) => fn.countAll<number>().as("total"))
        .executeTakeFirstOrThrow(),
      db
        .selectFrom("whatsapp_source_message_links")
        .select(({ fn }) => fn.countAll<number>().as("total"))
        .executeTakeFirstOrThrow(),
      db
        .selectFrom("whatsapp_import_attachments")
        .select(({ fn }) => fn.countAll<number>().as("total"))
        .executeTakeFirstOrThrow(),
      db
        .selectFrom("whatsapp_import_requests")
        .select(({ fn }) => fn.countAll<number>().as("total"))
        .executeTakeFirstOrThrow(),
    ]);
    return {
      content: Number(content.total),
      sources: Number(sources.total),
      assets: Number(assets.total),
      batches: Number(batches.total),
      messages: Number(messages.total),
      links: Number(links.total),
      attachments: Number(attachments.total),
      requests: Number(requests.total),
    };
  }

  it("round-trips the conversation identity migration without changing a unique imported archive", async () => {
    const exportBytes = Buffer.from(
      "31/12/2025, 10:00 - Alex: Migration identity round trip https://example.com/migration\n",
      "utf8",
    );
    const idempotencyKey = "whatsapp-identity-migration-round-trip";
    const imported = await request(app)
      .post("/api/imports/whatsapp/commit")
      .set("Content-Type", "application/octet-stream")
      .set("X-File-Name", "WhatsApp Chat with Migration Team.txt")
      .set("Idempotency-Key", idempotencyKey)
      .send(exportBytes)
      .expect(201);

    const rawHash = createHash("sha256").update(exportBytes).digest("hex");
    const identityHash = createHash("sha256").update(`${rawHash}:Migration Team`).digest("hex");
    const keyHash = createHash("sha256").update(idempotencyKey).digest("hex");
    const batchBefore = await db
      .selectFrom("whatsapp_import_batches")
      .select(["id", "source_sha256", "source_identity_sha256"])
      .where("id", "=", imported.body.batchId)
      .executeTakeFirstOrThrow();
    expect(batchBefore).toEqual({
      id: imported.body.batchId,
      source_sha256: rawHash,
      source_identity_sha256: identityHash,
    });

    await rollbackWhatsAppIdentityMigration(db);

    const legacyRequest = await db
      .selectFrom("whatsapp_import_requests")
      .select("request_hash")
      .where("idempotency_hash", "=", keyHash)
      .executeTakeFirstOrThrow();
    expect(legacyRequest.request_hash).toBe(rawHash);
    const legacySources = await db
      .selectFrom("source_records")
      .select(["external_message_id", "idempotency_key", "request_hash"])
      .where("platform", "=", "whatsapp")
      .where("integration", "=", "whatsapp_export")
      .orderBy("external_message_id")
      .execute();
    expect(legacySources).toHaveLength(3);
    expect(legacySources.map((source) => source.external_message_id)).toEqual(
      expect.arrayContaining([`batch:${rawHash}`, `${rawHash}:message:0`, `${rawHash}:message:0:link:0`]),
    );
    expect(legacySources.map((source) => source.idempotency_key)).toEqual(
      expect.arrayContaining([
        createHash("sha256").update(`whatsapp-export:${rawHash}:container`).digest("hex"),
        createHash("sha256").update(`whatsapp-export:${rawHash}:message:0`).digest("hex"),
        createHash("sha256").update(`whatsapp-export:${rawHash}:message:0:link:0`).digest("hex"),
      ]),
    );
    expect(
      legacySources.find((source) => source.external_message_id === `batch:${rawHash}`)?.request_hash,
    ).toBe(rawHash);

    await applyWhatsAppIdentityMigration(db);

    const batchAfter = await db
      .selectFrom("whatsapp_import_batches")
      .select(["id", "source_sha256", "source_identity_sha256"])
      .where("id", "=", imported.body.batchId)
      .executeTakeFirstOrThrow();
    expect(batchAfter).toEqual(batchBefore);
    const migratedRequest = await db
      .selectFrom("whatsapp_import_requests")
      .select("request_hash")
      .where("idempotency_hash", "=", keyHash)
      .executeTakeFirstOrThrow();
    expect(migratedRequest.request_hash).toBe(identityHash);
    const migratedSources = await db
      .selectFrom("source_records")
      .select(["external_message_id", "idempotency_key"])
      .where("platform", "=", "whatsapp")
      .where("integration", "=", "whatsapp_export")
      .orderBy("external_message_id")
      .execute();
    expect(migratedSources).toHaveLength(3);
    expect(migratedSources.map((source) => source.external_message_id)).toEqual(
      expect.arrayContaining([
        `batch:${identityHash}`,
        `${identityHash}:message:0`,
        `${identityHash}:message:0:link:0`,
      ]),
    );
    expect(migratedSources.map((source) => source.idempotency_key)).toEqual(
      expect.arrayContaining([
        createHash("sha256").update(`whatsapp-export:${identityHash}:container`).digest("hex"),
        createHash("sha256").update(`whatsapp-export:${identityHash}:message:0`).digest("hex"),
        createHash("sha256").update(`whatsapp-export:${identityHash}:message:0:link:0`).digest("hex"),
      ]),
    );

    const retry = await request(app)
      .post("/api/imports/whatsapp/commit")
      .set("Content-Type", "application/octet-stream")
      .set("X-File-Name", "WhatsApp Chat with Migration Team.txt")
      .set("Idempotency-Key", "whatsapp-identity-migration-alternate-key")
      .send(exportBytes)
      .expect(200);
    expect(retry.body).toMatchObject({ batchId: imported.body.batchId, duplicate: true, status: "complete" });
  });

  it("keeps identical raw export bytes separate across conversation labels and blocks a lossy downgrade", async () => {
    const exportBytes = Buffer.from(
      "31/12/2025, 10:00 - Alex: Identical bytes, distinct conversations.\n",
      "utf8",
    );
    const product = await request(app)
      .post("/api/imports/whatsapp/commit")
      .set("Content-Type", "application/octet-stream")
      .set("X-File-Name", "WhatsApp Chat with Product Team.txt")
      .send(exportBytes)
      .expect(201);
    const design = await request(app)
      .post("/api/imports/whatsapp/commit")
      .set("Content-Type", "application/octet-stream")
      .set("X-File-Name", "WhatsApp Chat with Design Team.txt")
      .send(exportBytes)
      .expect(201);

    expect(product.body).toMatchObject({ duplicate: false, conversationLabel: "Product Team" });
    expect(design.body).toMatchObject({ duplicate: false, conversationLabel: "Design Team" });
    expect(design.body.batchId).not.toBe(product.body.batchId);

    const rawHash = createHash("sha256").update(exportBytes).digest("hex");
    const productIdentity = createHash("sha256").update(`${rawHash}:Product Team`).digest("hex");
    const designIdentity = createHash("sha256").update(`${rawHash}:Design Team`).digest("hex");
    const batches = await db
      .selectFrom("whatsapp_import_batches")
      .select(["id", "conversation_label", "source_sha256", "source_identity_sha256"])
      .where("id", "in", [product.body.batchId, design.body.batchId])
      .execute();
    expect(batches).toHaveLength(2);
    expect(batches.every((batch) => batch.source_sha256 === rawHash)).toBe(true);
    expect(batches.map((batch) => batch.conversation_label).sort()).toEqual(["Design Team", "Product Team"]);
    expect(new Set(batches.map((batch) => batch.source_identity_sha256))).toEqual(
      new Set([productIdentity, designIdentity]),
    );

    const sourceRows = await db
      .selectFrom("source_records")
      .select(["external_message_id", "idempotency_key"])
      .where("platform", "=", "whatsapp")
      .where("integration", "=", "whatsapp_export")
      .execute();
    expect(sourceRows).toHaveLength(4);
    expect(new Set(sourceRows.map((source) => source.idempotency_key)).size).toBe(4);
    expect(sourceRows.map((source) => source.external_message_id)).toEqual(
      expect.arrayContaining([
        `batch:${designIdentity}`,
        `batch:${productIdentity}`,
        `${designIdentity}:message:0`,
        `${productIdentity}:message:0`,
      ]),
    );

    await expect(rollbackWhatsAppIdentityMigration(db)).rejects.toThrow(
      "Cannot safely downgrade WhatsApp conversation identity while identical raw archive bytes exist under different conversation labels.",
    );
    const preservedBatches = await db
      .selectFrom("whatsapp_import_batches")
      .select(["id", "conversation_label", "source_sha256", "source_identity_sha256"])
      .where("id", "in", [product.body.batchId, design.body.batchId])
      .execute();
    expect(preservedBatches).toHaveLength(2);
    expect(preservedBatches.every((batch) => batch.source_sha256 === rawHash)).toBe(true);
  });

  it("commits message bundles, ordered links and inert attachments, then retries idempotently", async () => {
    const archive = await readFile(new URL("./fixtures/whatsapp-export/valid-export.zip", import.meta.url));
    const response = await request(app)
      .post("/api/imports/whatsapp/commit")
      .set("Content-Type", "application/octet-stream")
      .set("X-File-Name", "export.zip")
      .set("Idempotency-Key", "whatsapp-export-fixture-001")
      .send(archive)
      .expect(201);

    expect(response.body).toMatchObject({
      duplicate: false,
      status: "complete",
      conversationLabel: "Product Team",
      messageCount: 3,
      urlCount: 2,
      attachmentCount: 2,
    });
    const batchId = response.body.batchId as string;
    const containerContentId = response.body.containerContentId as string;
    const batch = await db
      .selectFrom("whatsapp_import_batches")
      .selectAll()
      .where("id", "=", batchId)
      .executeTakeFirstOrThrow();
    expect(batch.status).toBe("complete");
    expect(batch.raw_export_text).toContain("Alex");
    const rawSourceHash = createHash("sha256").update(archive).digest("hex");
    expect(batch.source_sha256).toBe(rawSourceHash);
    expect(batch.source_identity_sha256).toBe(
      createHash("sha256").update(`${rawSourceHash}:Product Team`).digest("hex"),
    );

    const messages = await db
      .selectFrom("whatsapp_source_messages")
      .selectAll()
      .where("batch_id", "=", batchId)
      .orderBy("sequence_no")
      .execute();
    expect(messages).toHaveLength(3);
    expect(messages.map((message) => message.sequence_no)).toEqual([0, 1, 2]);
    expect(messages[0]?.sender_label).toBe("Alex");
    expect(messages[0]?.source_message_at).not.toBeNull();
    expect(messages[0]?.raw_timestamp).toBeTruthy();
    expect(messages[0]?.ingested_at).toBeTruthy();
    expect(Date.parse(String(messages[0]?.source_message_at))).not.toBe(
      Date.parse(String(messages[0]?.ingested_at)),
    );

    const links = await db
      .selectFrom("whatsapp_source_message_links")
      .innerJoin(
        "whatsapp_source_messages",
        "whatsapp_source_messages.id",
        "whatsapp_source_message_links.source_message_id",
      )
      .select([
        "whatsapp_source_messages.sequence_no",
        "whatsapp_source_message_links.position",
        "whatsapp_source_message_links.submitted_url",
        "whatsapp_source_message_links.text_offset",
      ])
      .where("whatsapp_source_messages.batch_id", "=", batchId)
      .orderBy("whatsapp_source_messages.sequence_no")
      .orderBy("whatsapp_source_message_links.position")
      .execute();
    expect(links).toHaveLength(2);
    expect(links.map((link) => link.position)).toEqual([0, 1]);
    expect(new Set(links.map((link) => link.sequence_no)).size).toBe(1);
    expect(links.every((link) => link.submitted_url.startsWith("https://"))).toBe(true);

    const attachments = await db
      .selectFrom("whatsapp_import_attachments")
      .innerJoin("assets", "assets.id", "whatsapp_import_attachments.asset_id")
      .select([
        "whatsapp_import_attachments.attachment_index",
        "whatsapp_import_attachments.filename",
        "whatsapp_import_attachments.association",
        "whatsapp_import_attachments.source_message_id",
        "assets.content_id",
        "assets.media_type",
        "assets.role",
      ])
      .where("whatsapp_import_attachments.batch_id", "=", batchId)
      .orderBy("whatsapp_import_attachments.attachment_index")
      .execute();
    expect(attachments).toHaveLength(2);
    const matched = attachments.find((attachment) => attachment.association === "matched");
    const unmatched = attachments.find((attachment) => attachment.association === "unmatched");
    expect(matched?.source_message_id).not.toBeNull();
    const matchedMessage = messages.find((message) => message.id === matched?.source_message_id);
    expect(matched?.content_id).toBe(matchedMessage?.content_id);
    expect(unmatched?.source_message_id).toBeNull();
    expect(unmatched?.content_id).toBe(containerContentId);
    expect(attachments.every((attachment) => attachment.media_type === "application/octet-stream")).toBe(
      true,
    );
    expect(attachments.every((attachment) => attachment.role === "original")).toBe(true);

    const beforeRetry = await persistedCounts();
    const retry = await request(app)
      .post("/api/imports/whatsapp/commit")
      .set("Content-Type", "application/octet-stream")
      .set("X-File-Name", "export.zip")
      .set("Idempotency-Key", "whatsapp-export-fixture-001")
      .send(archive)
      .expect(200);
    expect(retry.body).toMatchObject({ batchId, containerContentId, duplicate: true, status: "complete" });
    expect(await persistedCounts()).toEqual(beforeRetry);

    const differentRequestKey = await request(app)
      .post("/api/imports/whatsapp/commit")
      .set("Content-Type", "application/octet-stream")
      .set("X-File-Name", "renamed-export.zip")
      .set("Idempotency-Key", "whatsapp-export-fixture-alternate-key")
      .send(archive)
      .expect(200);
    expect(differentRequestKey.body).toMatchObject({
      batchId,
      containerContentId,
      duplicate: true,
      status: "complete",
    });
    const afterAlternateRequest = await persistedCounts();
    expect({ ...afterAlternateRequest, requests: beforeRetry.requests }).toEqual(beforeRetry);
    expect(afterAlternateRequest.requests).toBe(beforeRetry.requests + 1);
  });

  it("hides a partially uploaded import until an idempotent retry completes the batch", async () => {
    const archive = await readFile(new URL("./fixtures/whatsapp-export/valid-export.zip", import.meta.url));
    const originalStage = assetStorage.stage.bind(assetStorage);
    const stageSpy = vi.spyOn(assetStorage, "stage");
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => undefined);
    stageSpy
      .mockImplementationOnce((source, maxBytes) => originalStage(source, maxBytes))
      .mockRejectedValueOnce(new Error("Simulated attachment storage failure."));

    try {
      await request(app)
        .post("/api/imports/whatsapp/commit")
        .set("Content-Type", "application/octet-stream")
        .set("X-File-Name", "export.zip")
        .set("Idempotency-Key", "whatsapp-export-retryable-visibility")
        .send(archive)
        .expect(500);

      const batch = await db.selectFrom("whatsapp_import_batches").selectAll().executeTakeFirstOrThrow();
      expect(batch.status).toBe("retryable");

      const messages = await db
        .selectFrom("whatsapp_source_messages")
        .select("content_id")
        .where("batch_id", "=", batch.id)
        .execute();
      const links = await db
        .selectFrom("whatsapp_source_message_links")
        .innerJoin(
          "whatsapp_source_messages",
          "whatsapp_source_messages.id",
          "whatsapp_source_message_links.source_message_id",
        )
        .select("whatsapp_source_message_links.content_id")
        .where("whatsapp_source_messages.batch_id", "=", batch.id)
        .execute();
      const importContentIds = [
        ...new Set([
          batch.container_content_id,
          ...messages.map((message) => message.content_id),
          ...links.map((link) => link.content_id),
        ]),
      ];
      const savedAttachments = await db
        .selectFrom("whatsapp_import_attachments")
        .select("id")
        .where("batch_id", "=", batch.id)
        .execute();
      expect(savedAttachments).toHaveLength(1);

      const inboxBeforeRetry = await request(app).get("/api/inbox?limit=100").expect(200);
      const inboxIdsBeforeRetry = inboxBeforeRetry.body.items.map((item: { id: string }) => item.id);
      for (const contentId of importContentIds) {
        expect(inboxIdsBeforeRetry).not.toContain(contentId);
        await request(app).get(`/api/inbox/${contentId}`).expect(404);
      }

      const searchBeforeRetry = await request(app).get("/api/inbox?q=whatsapp").expect(200);
      const searchIdsBeforeRetry = searchBeforeRetry.body.items.map((item: { id: string }) => item.id);
      for (const contentId of importContentIds) {
        expect(searchIdsBeforeRetry).not.toContain(contentId);
      }

      const retry = await request(app)
        .post("/api/imports/whatsapp/commit")
        .set("Content-Type", "application/octet-stream")
        .set("X-File-Name", "export.zip")
        .set("Idempotency-Key", "whatsapp-export-retryable-visibility")
        .send(archive)
        .expect(200);
      expect(retry.body).toMatchObject({
        batchId: batch.id,
        duplicate: true,
        status: "complete",
      });

      const inboxAfterRetry = await request(app).get("/api/inbox?limit=100").expect(200);
      const inboxIdsAfterRetry = inboxAfterRetry.body.items.map((item: { id: string }) => item.id);
      expect(inboxIdsAfterRetry).toEqual(expect.arrayContaining(importContentIds));
      for (const contentId of importContentIds) {
        await request(app).get(`/api/inbox/${contentId}`).expect(200);
      }

      const searchAfterRetry = await request(app).get("/api/inbox?q=whatsapp").expect(200);
      const searchIdsAfterRetry = searchAfterRetry.body.items.map((item: { id: string }) => item.id);
      expect(searchIdsAfterRetry).toContain(batch.container_content_id);
    } finally {
      stageSpy.mockRestore();
      errorLog.mockRestore();
    }
  });

  it("rejects reuse of an idempotency key with different export bytes without mutating the library", async () => {
    const archive = await readFile(new URL("./fixtures/whatsapp-export/valid-export.zip", import.meta.url));
    await request(app)
      .post("/api/imports/whatsapp/commit")
      .set("Content-Type", "application/octet-stream")
      .set("X-File-Name", "export.zip")
      .set("Idempotency-Key", "whatsapp-export-conflict")
      .send(archive)
      .expect(201);
    const before = await persistedCounts();
    const otherExport = Buffer.from("31/12/2025, 10:00 - Alice: This is a different export.\n", "utf8");
    const conflict = await request(app)
      .post("/api/imports/whatsapp/commit")
      .set("Content-Type", "application/octet-stream")
      .set("X-File-Name", "different.txt")
      .set("Idempotency-Key", "whatsapp-export-conflict")
      .send(otherExport)
      .expect(409);
    expect(conflict.body.error.code).toBe("IDEMPOTENCY_CONFLICT");
    expect(await persistedCounts()).toEqual(before);
  });

  it("preserves imported message, source and asset provenance through per-item Trash and restore", async () => {
    const archive = await readFile(new URL("./fixtures/whatsapp-export/valid-export.zip", import.meta.url));
    const imported = await request(app)
      .post("/api/imports/whatsapp/commit")
      .set("Content-Type", "application/octet-stream")
      .set("X-File-Name", "export.zip")
      .set("Idempotency-Key", "whatsapp-trash-restore-provenance")
      .send(archive)
      .expect(201);
    const batchId = imported.body.batchId as string;
    const containerContentId = imported.body.containerContentId as string;

    const messageRows = await db
      .selectFrom("whatsapp_source_messages")
      .select(["id", "content_id"])
      .where("batch_id", "=", batchId)
      .orderBy("sequence_no")
      .execute();
    const messageIds = messageRows.map((message) => message.id);
    const linkedRows = await db
      .selectFrom("whatsapp_source_message_links")
      .select("content_id")
      .where("source_message_id", "in", messageIds)
      .execute();
    const contentIds = [
      ...new Set([
        containerContentId,
        ...messageRows.map((message) => message.content_id),
        ...linkedRows.map((link) => link.content_id),
      ]),
    ];
    expect(contentIds.length).toBeGreaterThan(3);

    const batchBefore = await db
      .selectFrom("whatsapp_import_batches")
      .selectAll()
      .where("id", "=", batchId)
      .executeTakeFirstOrThrow();
    const messagesBefore = await db
      .selectFrom("whatsapp_source_messages")
      .selectAll()
      .where("batch_id", "=", batchId)
      .orderBy("sequence_no")
      .execute();
    const linksBefore = await db
      .selectFrom("whatsapp_source_message_links")
      .selectAll()
      .where("source_message_id", "in", messageIds)
      .orderBy("source_message_id")
      .orderBy("position")
      .execute();
    const sourcesBefore = await db
      .selectFrom("source_records")
      .selectAll()
      .where("content_id", "in", contentIds)
      .orderBy("id")
      .execute();
    const attachmentsBefore = await db
      .selectFrom("whatsapp_import_attachments")
      .selectAll()
      .where("batch_id", "=", batchId)
      .orderBy("attachment_index")
      .execute();
    const assetsBefore = await db
      .selectFrom("assets")
      .selectAll()
      .where("content_id", "in", contentIds)
      .orderBy("id")
      .execute();
    expect(attachmentsBefore).toHaveLength(2);
    expect(assetsBefore).toHaveLength(2);

    const assetBytesBefore = new Map<string, Buffer>();
    for (const asset of assetsBefore) {
      const downloaded = await request(app).get(`/api/assets/${asset.id}/download`).expect(200);
      assetBytesBefore.set(asset.id, Buffer.from(downloaded.body));
    }

    // Trash/restore is per content item; sibling message and link records do not cascade.
    for (const contentId of contentIds) {
      await request(app).delete(`/api/inbox/${contentId}`).expect(200, { success: true });
      await request(app).delete(`/api/inbox/${contentId}`).expect(200, { success: true });
      await request(app).get(`/api/inbox/${contentId}`).expect(404);
    }

    const trash = await request(app).get("/api/trash?limit=100").expect(200);
    expect(trash.body.total).toBe(contentIds.length);
    expect(trash.body.items.map((item: { id: string }) => item.id).sort()).toEqual([...contentIds].sort());

    expect(
      await db
        .selectFrom("whatsapp_import_batches")
        .selectAll()
        .where("id", "=", batchId)
        .executeTakeFirstOrThrow(),
    ).toEqual(batchBefore);
    expect(
      await db
        .selectFrom("whatsapp_source_messages")
        .selectAll()
        .where("batch_id", "=", batchId)
        .orderBy("sequence_no")
        .execute(),
    ).toEqual(messagesBefore);
    expect(
      await db
        .selectFrom("whatsapp_source_message_links")
        .selectAll()
        .where("source_message_id", "in", messageIds)
        .orderBy("source_message_id")
        .orderBy("position")
        .execute(),
    ).toEqual(linksBefore);
    expect(
      await db
        .selectFrom("source_records")
        .selectAll()
        .where("content_id", "in", contentIds)
        .orderBy("id")
        .execute(),
    ).toEqual(sourcesBefore);
    expect(
      await db
        .selectFrom("whatsapp_import_attachments")
        .selectAll()
        .where("batch_id", "=", batchId)
        .orderBy("attachment_index")
        .execute(),
    ).toEqual(attachmentsBefore);
    expect(
      await db.selectFrom("assets").selectAll().where("content_id", "in", contentIds).orderBy("id").execute(),
    ).toEqual(assetsBefore);

    for (const asset of assetsBefore) {
      const downloaded = await request(app).get(`/api/assets/${asset.id}/download`).expect(200);
      expect(Buffer.from(downloaded.body)).toEqual(assetBytesBefore.get(asset.id));
    }

    for (const contentId of contentIds) {
      await request(app).post(`/api/trash/${contentId}/restore`).expect(200, { success: true });
      await request(app).get(`/api/inbox/${contentId}`).expect(200);
    }

    for (const asset of assetsBefore) {
      const downloaded = await request(app).get(`/api/assets/${asset.id}/download`).expect(200);
      expect(Buffer.from(downloaded.body)).toEqual(assetBytesBefore.get(asset.id));
    }
    expect(
      await db
        .selectFrom("whatsapp_import_batches")
        .selectAll()
        .where("id", "=", batchId)
        .executeTakeFirstOrThrow(),
    ).toEqual(batchBefore);
    expect(
      await db
        .selectFrom("whatsapp_source_messages")
        .selectAll()
        .where("batch_id", "=", batchId)
        .orderBy("sequence_no")
        .execute(),
    ).toEqual(messagesBefore);
    expect(
      await db
        .selectFrom("whatsapp_source_message_links")
        .selectAll()
        .where("source_message_id", "in", messageIds)
        .orderBy("source_message_id")
        .orderBy("position")
        .execute(),
    ).toEqual(linksBefore);
    expect(
      await db
        .selectFrom("source_records")
        .selectAll()
        .where("content_id", "in", contentIds)
        .orderBy("id")
        .execute(),
    ).toEqual(sourcesBefore);
    expect(
      await db
        .selectFrom("whatsapp_import_attachments")
        .selectAll()
        .where("batch_id", "=", batchId)
        .orderBy("attachment_index")
        .execute(),
    ).toEqual(attachmentsBefore);
    expect(
      await db.selectFrom("assets").selectAll().where("content_id", "in", contentIds).orderBy("id").execute(),
    ).toEqual(assetsBefore);

    const emptyTrash = await request(app).get("/api/trash?limit=100").expect(200);
    expect(emptyTrash.body.total).toBe(0);
  });

  it("keeps overlapping exports and repeated same-author messages in separate ordered provenance envelopes", async () => {
    const repeatedMessage = "31/12/2025, 10:00 - Alex: Check this link https://example.com/shared";
    const productExport = Buffer.from(`${repeatedMessage}\n${repeatedMessage}\n`, "utf8");
    const designExport = Buffer.from(`${repeatedMessage}\n`, "utf8");

    const product = await request(app)
      .post("/api/imports/whatsapp/commit")
      .set("Content-Type", "application/octet-stream")
      .set("X-File-Name", "WhatsApp Chat with Product Team.txt")
      .set("Idempotency-Key", "whatsapp-overlap-product-team")
      .send(productExport)
      .expect(201);
    const design = await request(app)
      .post("/api/imports/whatsapp/commit")
      .set("Content-Type", "application/octet-stream")
      .set("X-File-Name", "WhatsApp Chat with Design Team.txt")
      .set("Idempotency-Key", "whatsapp-overlap-design-team")
      .send(designExport)
      .expect(201);

    expect(product.body).toMatchObject({
      duplicate: false,
      conversationLabel: "Product Team",
      messageCount: 2,
      duplicateMessageCount: 1,
    });
    expect(design.body).toMatchObject({
      duplicate: false,
      conversationLabel: "Design Team",
      messageCount: 1,
      duplicateMessageCount: 0,
    });
    expect(design.body.batchId).not.toBe(product.body.batchId);

    const messages = await db
      .selectFrom("whatsapp_source_messages")
      .select(["id", "batch_id", "sequence_no", "sender_label", "content_id"])
      .where("batch_id", "in", [product.body.batchId, design.body.batchId])
      .orderBy("batch_id")
      .orderBy("sequence_no")
      .execute();
    expect(messages).toHaveLength(3);
    expect(new Set(messages.map((message) => message.id)).size).toBe(3);
    expect(
      messages
        .filter((message) => message.batch_id === product.body.batchId)
        .map((message) => message.sequence_no),
    ).toEqual([0, 1]);
    expect(
      messages
        .filter((message) => message.batch_id === design.body.batchId)
        .map((message) => message.sequence_no),
    ).toEqual([0]);
    expect(messages.every((message) => message.sender_label === "Alex")).toBe(true);

    const linked = await db
      .selectFrom("whatsapp_source_message_links")
      .innerJoin(
        "whatsapp_source_messages",
        "whatsapp_source_messages.id",
        "whatsapp_source_message_links.source_message_id",
      )
      .select([
        "whatsapp_source_messages.batch_id",
        "whatsapp_source_messages.sequence_no",
        "whatsapp_source_message_links.content_id",
        "whatsapp_source_message_links.submitted_url",
      ])
      .where("whatsapp_source_messages.batch_id", "in", [product.body.batchId, design.body.batchId])
      .orderBy("whatsapp_source_messages.batch_id")
      .orderBy("whatsapp_source_messages.sequence_no")
      .execute();
    expect(linked).toHaveLength(3);
    expect(new Set(linked.map((link) => link.content_id)).size).toBe(1);
    expect(linked.every((link) => link.submitted_url === "https://example.com/shared")).toBe(true);

    const batches = await db
      .selectFrom("whatsapp_import_batches")
      .select(["id", "conversation_label", "source_sha256"])
      .where("id", "in", [product.body.batchId, design.body.batchId])
      .execute();
    expect(batches).toHaveLength(2);
    expect(new Set(batches.map((batch) => batch.source_sha256)).size).toBe(2);
    expect(batches.map((batch) => batch.conversation_label).sort()).toEqual(["Design Team", "Product Team"]);
  });

  it("rejects exports without timestamped messages before creating an import batch", async () => {
    const before = await persistedCounts();
    const response = await request(app)
      .post("/api/imports/whatsapp/commit")
      .set("Content-Type", "application/octet-stream")
      .set("X-File-Name", "empty-export.txt")
      .set("Idempotency-Key", "whatsapp-empty-export")
      .send(Buffer.from("WhatsApp export with no timestamped messages.\n", "utf8"))
      .expect(400);

    expect(response.body.error.code).toBe("EXPORT_EMPTY");
    expect(await persistedCounts()).toEqual(before);
  });

  it("rejects malformed archive data before creating an import batch", async () => {
    const before = await persistedCounts();
    const malformed = await request(app)
      .post("/api/imports/whatsapp/commit")
      .set("Content-Type", "application/octet-stream")
      .set("X-File-Name", "broken.zip")
      .send(Buffer.from("not a ZIP archive"))
      .expect(400);
    expect(malformed.body.error.code).toBe("ZIP_INVALID");
    expect(await persistedCounts()).toEqual(before);
  });
});

describe("POST /api/inbox/:id/extract", () => {
  it("extracts a saved webpage and preserves extraction provenance", async () => {
    const capture = await request(app)
      .post("/api/captures")
      .send({
        url: "https://example.com/article",
        platformHint: "telegram",
        sourceContext: {
          integration: "telegram-bot",
          senderLabel: "Forwarded by user",
        },
      });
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
    expect(detail.body.creatorAttributions).toHaveLength(1);
    expect(detail.body.creatorAttributions[0]).toMatchObject({
      contentId: capture.body.item.id,
      creatorAccountId: expect.any(String),
      profileSnapshotId: expect.any(String),
      sourceRecordId: null,
      role: "author",
      observedCreatorName: "Ada Lovelace",
      observedProfileUrl: "https://example.com/authors/ada-lovelace",
      extractionMethod: "structured_metadata",
      confidence: "source_declared",
      evidenceLocator: `web_extractions/${response.body.extraction.id}#author[0]`,
    });
    const creatorAccount = await db
      .selectFrom("creator_accounts")
      .selectAll()
      .where("id", "=", detail.body.creatorAttributions[0].creatorAccountId)
      .executeTakeFirstOrThrow();
    expect(creatorAccount).toMatchObject({
      platform: "web",
      canonical_identity_url: "https://example.com/authors/ada-lovelace",
    });
    const profileSnapshot = await db
      .selectFrom("creator_profile_snapshots")
      .selectAll()
      .where("id", "=", detail.body.creatorAttributions[0].profileSnapshotId)
      .executeTakeFirstOrThrow();
    expect(profileSnapshot).toMatchObject({
      creator_account_id: creatorAccount.id,
      display_name: "Ada Lovelace",
      description: "Mathematician and writer.",
      profile_url: "https://example.com/authors/ada-lovelace",
      account_type: "person",
      adapter_name: "schema-org-jsonld",
      adapter_version: "1.0",
    });
    const captureSource = await db
      .selectFrom("source_records")
      .select("sender_label")
      .where("content_id", "=", capture.body.item.id)
      .executeTakeFirstOrThrow();
    expect(captureSource.sender_label).toBe("Forwarded by user");
  });

  it("does not invent a creator account when the webpage has no author metadata", async () => {
    const capture = await request(app).post("/api/captures").send({ url: "https://example.com/no-author" });
    expect(capture.status).toBe(201);

    const noAuthorExtractor = {
      async extract(url: string) {
        return {
          sourceUrl: url,
          finalUrl: url,
          extractor: "trafilatura" as const,
          extractorVersion: "2.4.0",
          title: "Article without author metadata",
          author: null,
          authorProfiles: [],
          publishedDate: null,
          language: "en",
          text: articleText,
          wordCount: articleText.trim().split(/\s+/).length,
          contentSha256: createHash("sha256").update(articleText, "utf8").digest("hex"),
        };
      },
    };
    const isolatedApp = createApp({
      db,
      webOrigin: appConfig.WEB_ORIGIN,
      assetStorage,
      assetMaxBytes: 64,
      webExtractor: noAuthorExtractor,
    });

    const response = await request(isolatedApp).post(`/api/inbox/${capture.body.item.id}/extract`);
    expect(response.status).toBe(201);

    const detail = await request(app).get(`/api/inbox/${capture.body.item.id}`);
    expect(detail.status).toBe(200);
    expect(detail.body.creatorAttributions).toEqual([]);
    expect(await db.selectFrom("creator_accounts").select("id").execute()).toHaveLength(0);
  });

  it("keeps a structured author claim unresolved when it has no profile URL", async () => {
    const capture = await request(app)
      .post("/api/captures")
      .send({ url: "https://example.com/author-without-url" });
    expect(capture.status).toBe(201);

    const authorExtractor = {
      async extract(url: string) {
        return {
          sourceUrl: url,
          finalUrl: url,
          extractor: "trafilatura" as const,
          extractorVersion: "2.4.0",
          title: "Article with author name only",
          author: "Grace Hopper",
          authorProfiles: [
            {
              name: "Grace Hopper",
              profileUrl: null,
              accountType: "person" as const,
              description: "Computer scientist.",
            },
          ],
          publishedDate: null,
          language: "en",
          text: articleText,
          wordCount: articleText.trim().split(/\s+/).length,
          contentSha256: createHash("sha256").update(articleText, "utf8").digest("hex"),
        };
      },
    };
    const isolatedApp = createApp({
      db,
      webOrigin: appConfig.WEB_ORIGIN,
      assetStorage,
      assetMaxBytes: 64,
      webExtractor: authorExtractor,
    });

    const response = await request(isolatedApp).post(`/api/inbox/${capture.body.item.id}/extract`);
    expect(response.status).toBe(201);

    const detail = await request(app).get(`/api/inbox/${capture.body.item.id}`);
    expect(detail.status).toBe(200);
    expect(detail.body.creatorAttributions).toHaveLength(1);
    expect(detail.body.creatorAttributions[0]).toMatchObject({
      creatorAccountId: null,
      profileSnapshotId: null,
      role: "author",
      observedCreatorName: "Grace Hopper",
      observedProfileUrl: null,
      extractionMethod: "structured_metadata",
      confidence: "unresolved",
    });
    expect(await db.selectFrom("creator_accounts").select("id").execute()).toHaveLength(0);
  });

  it("rejects unsafe structured author profile URLs from the processor", async () => {
    const capture = await request(app)
      .post("/api/captures")
      .send({ url: "https://example.com/unsafe-author-url" });
    expect(capture.status).toBe(201);

    const invalidExtractor = {
      async extract(url: string) {
        return {
          sourceUrl: url,
          finalUrl: url,
          extractor: "trafilatura" as const,
          extractorVersion: "2.4.0",
          title: "Article with invalid author URL",
          author: "Ada Lovelace",
          authorProfiles: [
            {
              name: "Ada Lovelace",
              profileUrl: "javascript:alert(1)",
              accountType: "person" as const,
              description: null,
            },
          ],
          publishedDate: null,
          language: "en",
          text: articleText,
          wordCount: articleText.trim().split(/\s+/).length,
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

    const response = await request(isolatedApp).post(`/api/inbox/${capture.body.item.id}/extract`);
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

  it("keeps overlong article author metadata intact without exceeding attribution bounds", async () => {
    const capture = await request(app).post("/api/captures").send({ url: "https://example.com/long-author" });
    expect(capture.status).toBe(201);

    const longAuthor = "A".repeat(256);
    const longAuthorExtractor = {
      async extract(url: string) {
        return {
          sourceUrl: url,
          finalUrl: url,
          extractor: "trafilatura" as const,
          extractorVersion: "2.4.0",
          title: "Article with long author metadata",
          author: longAuthor,
          authorProfiles: [],
          publishedDate: null,
          language: "en",
          text: articleText,
          wordCount: articleText.trim().split(/\s+/).length,
          contentSha256: createHash("sha256").update(articleText, "utf8").digest("hex"),
        };
      },
    };
    const isolatedApp = createApp({
      db,
      webOrigin: appConfig.WEB_ORIGIN,
      assetStorage,
      assetMaxBytes: 64,
      webExtractor: longAuthorExtractor,
    });

    const response = await request(isolatedApp).post(`/api/inbox/${capture.body.item.id}/extract`);
    expect(response.status).toBe(201);
    expect(response.body.extraction.author).toBe(longAuthor);

    const detail = await request(app).get(`/api/inbox/${capture.body.item.id}`);
    expect(detail.status).toBe(200);
    expect(detail.body.creatorAttributions).toEqual([]);
  });

  it("rejects a processor payload whose UTF-8 text exceeds the byte limit", async () => {
    const capture = await request(app).post("/api/captures").send({ url: "https://example.com/oversized" });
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
          authorProfiles: [],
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

    const response = await request(isolatedApp).post(`/api/inbox/${capture.body.item.id}/extract`);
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
          authorProfiles: [],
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

    const response = await request(isolatedApp).post(`/api/inbox/${capture.body.item.id}/extract`);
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

describe("recoverable capture removal", () => {
  it("moves a capture to Trash idempotently and restores it without losing provenance or assets", async () => {
    const originalUrl = "https://example.com/recoverable-item?utm_source=pie";
    const capture = await request(app)
      .post("/api/captures")
      .send({
        url: originalUrl,
        text: "A recoverable record must retain its source history and local asset.",
        platformHint: "instagram",
      })
      .expect(201);
    const contentId = capture.body.item.id as string;
    const bytes = Buffer.from("preserved original asset bytes");
    const upload = await request(app)
      .post(`/api/inbox/${contentId}/assets`)
      .set("Content-Type", "application/octet-stream")
      .set("X-File-Name", "preserved.bin")
      .send(bytes)
      .expect(201);
    const assetId = upload.body.asset.id as string;
    const sourceBefore = await db
      .selectFrom("source_records")
      .select(["id", "original_url", "platform", "captured_at"])
      .where("content_id", "=", contentId)
      .execute();
    const assetBefore = await db
      .selectFrom("assets")
      .select(["id", "storage_key", "sha256", "byte_size"])
      .where("content_id", "=", contentId)
      .execute();

    await request(app).delete(`/api/inbox/${contentId}`).expect(200, { success: true });
    await request(app).delete(`/api/inbox/${contentId}`).expect(200, { success: true });

    const activeInbox = await request(app).get("/api/inbox?limit=50").expect(200);
    expect(activeInbox.body.items.some((item: { id: string }) => item.id === contentId)).toBe(false);
    const search = await request(app).get("/api/inbox?q=recoverable+record").expect(200);
    expect(search.body.items.some((item: { id: string }) => item.id === contentId)).toBe(false);
    await request(app).get(`/api/inbox/${contentId}`).expect(404);

    const trash = await request(app).get("/api/trash?limit=50").expect(200);
    expect(trash.body.items).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: contentId, title: "example.com" })]),
    );
    expect(trash.body.total).toBe(1);

    const sourceAfter = await db
      .selectFrom("source_records")
      .select(["id", "original_url", "platform", "captured_at"])
      .where("content_id", "=", contentId)
      .execute();
    const assetAfter = await db
      .selectFrom("assets")
      .select(["id", "storage_key", "sha256", "byte_size"])
      .where("content_id", "=", contentId)
      .execute();
    expect(sourceAfter).toEqual(sourceBefore);
    expect(assetAfter).toEqual(assetBefore);

    const download = await request(app).get(`/api/assets/${assetId}/download`).expect(200);
    expect(download.body).toEqual(bytes);

    await request(app).post(`/api/trash/${contentId}/restore`).expect(200, { success: true });
    await request(app).post(`/api/trash/${contentId}/restore`).expect(200, { success: true });
    const restoredInbox = await request(app).get("/api/inbox?limit=50").expect(200);
    expect(restoredInbox.body.items.some((item: { id: string }) => item.id === contentId)).toBe(true);
    const restoredDetail = await request(app).get(`/api/inbox/${contentId}`).expect(200);
    expect(restoredDetail.body.sources).toHaveLength(1);
    expect(restoredDetail.body.assets).toHaveLength(1);
    expect(restoredDetail.body.assets[0].id).toBe(assetId);
    const emptyTrash = await request(app).get("/api/trash").expect(200);
    expect(emptyTrash.body.items.some((item: { id: string }) => item.id === contentId)).toBe(false);
    expect(emptyTrash.body.total).toBe(0);
  });

  it("validates IDs and returns not found for missing records", async () => {
    await request(app).delete("/api/inbox/not-a-uuid").expect(400);
    await request(app).delete(`/api/inbox/${randomUUID()}`).expect(404);
    await request(app).post(`/api/trash/${randomUUID()}/restore`).expect(404);
  });
});

describe("creator identity and attribution persistence", () => {
  it("resolves stable identities idempotently without merging across platforms", async () => {
    const first = await resolveOrCreateCreatorAccount(db, {
      platform: "youtube",
      externalAccountId: "UC-example-creator",
      canonicalIdentityUrl: "https://www.youtube.com/channel/UC-example-creator",
    });
    const retry = await resolveOrCreateCreatorAccount(db, {
      platform: "youtube",
      externalAccountId: "UC-example-creator",
    });
    const otherPlatform = await resolveOrCreateCreatorAccount(db, {
      platform: "mastodon",
      platformInstance: "https://social.example",
      externalAccountId: "UC-example-creator",
      canonicalIdentityUrl: "https://social.example/users/UC-example-creator",
    });

    expect(retry.id).toBe(first.id);
    expect(retry.canonicalIdentityUrl).toBe(first.canonicalIdentityUrl);
    const federatedOne = await resolveOrCreateCreatorAccount(db, {
      platform: "mastodon",
      externalAccountId: "same-instance-local-id",
      canonicalIdentityUrl: "https://one.social.example/users/alex",
    });
    const federatedTwo = await resolveOrCreateCreatorAccount(db, {
      platform: "mastodon",
      externalAccountId: "same-instance-local-id",
      canonicalIdentityUrl: "https://two.social.example/users/alex",
    });

    expect(otherPlatform.id).not.toBe(first.id);
    expect(otherPlatform.platformInstance).toBe("https://social.example");
    expect(federatedOne.id).not.toBe(federatedTwo.id);
    expect(federatedOne.platformInstance).toBe("https://one.social.example");
    expect(federatedTwo.platformInstance).toBe("https://two.social.example");
    expect(await db.selectFrom("creator_accounts").select("id").execute()).toHaveLength(4);
  });

  it("rejects identity keys that point to two different existing accounts", async () => {
    await resolveOrCreateCreatorAccount(db, {
      platform: "mastodon",
      platformInstance: "https://social.example",
      externalAccountId: "account-one",
      canonicalIdentityUrl: "https://social.example/users/one",
    });
    await resolveOrCreateCreatorAccount(db, {
      platform: "mastodon",
      platformInstance: "https://social.example",
      externalAccountId: "account-two",
      canonicalIdentityUrl: "https://social.example/users/two",
    });

    await expect(
      resolveOrCreateCreatorAccount(db, {
        platform: "mastodon",
        platformInstance: "https://social.example",
        externalAccountId: "account-one",
        canonicalIdentityUrl: "https://social.example/users/two",
      }),
    ).rejects.toBeInstanceOf(CreatorIdentityConflictError);
  });

  it("stores immutable profile snapshots and deduplicates unchanged observations", async () => {
    const creator = await resolveOrCreateCreatorAccount(db, {
      platform: "youtube",
      externalAccountId: "UC-history",
    });
    const initial = {
      creatorAccountId: creator.id,
      handle: "ada",
      displayName: "Ada",
      verified: false,
      publicMetadata: { channelType: "educator" },
      adapterName: "youtube-data-api",
      adapterVersion: "3",
    };

    const first = await recordCreatorProfileSnapshot(db, initial);
    const retry = await recordCreatorProfileSnapshot(db, initial);
    const changed = await recordCreatorProfileSnapshot(db, {
      ...initial,
      handle: "ada-lovelace",
      displayName: "Ada Lovelace",
    });

    expect(retry.id).toBe(first.id);
    expect(first.verified).toBe(false);
    expect(first.handle).toBe("ada");
    expect(first.publicMetadata).toEqual({ channelType: "educator" });
    expect(changed.id).not.toBe(first.id);
    expect(changed.handle).toBe("ada-lovelace");
    expect(changed.verified).toBe(false);

    const history = await db
      .selectFrom("creator_profile_snapshots")
      .select(["handle", "display_name", "verified"])
      .where("creator_account_id", "=", creator.id)
      .orderBy("created_at", "asc")
      .execute();
    expect(
      history.map((snapshot) => ({
        handle: snapshot.handle,
        displayName: snapshot.display_name,
        verified: Boolean(snapshot.verified),
      })),
    ).toEqual([
      { handle: "ada", displayName: "Ada", verified: false },
      { handle: "ada-lovelace", displayName: "Ada Lovelace", verified: false },
    ]);
  });

  it("keeps multiple attribution roles and unresolved author claims separate from capture sender", async () => {
    const { contentId, sourceRecordId } = await createCreatorContentFixture();
    const author = await resolveOrCreateCreatorAccount(db, {
      platform: "youtube",
      externalAccountId: "UC-author",
    });
    const quoted = await resolveOrCreateCreatorAccount(db, {
      platform: "mastodon",
      platformInstance: "https://social.example",
      externalAccountId: "quoted-account",
    });
    const authorSnapshot = await recordCreatorProfileSnapshot(db, {
      creatorAccountId: author.id,
      displayName: "Original Author",
      adapterName: "youtube-data-api",
      adapterVersion: "3",
    });

    const authorAttribution = await createContentCreatorAttribution(db, {
      contentId,
      creatorAccountId: author.id,
      profileSnapshotId: authorSnapshot.id,
      sourceRecordId,
      role: "author",
      extractionMethod: "platform_api",
      confidence: "platform_structured",
      evidenceLocator: "snippet.channelId",
    });
    const quotedAttribution = await createContentCreatorAttribution(db, {
      contentId,
      creatorAccountId: quoted.id,
      role: "quoted",
      extractionMethod: "structured_metadata",
      confidence: "source_declared",
    });
    const unresolved = await createContentCreatorAttribution(db, {
      contentId,
      sourceRecordId,
      role: "mentioned",
      observedCreatorName: "Unresolved Author",
      observedProfileUrl: "https://example.org/@unresolved",
      extractionMethod: "article_extractor",
      confidence: "unresolved",
      evidenceLocator: "meta[name=author]",
    });

    expect(authorAttribution.creatorAccountId).toBe(author.id);
    expect(authorAttribution.profileSnapshotId).toBe(authorSnapshot.id);
    expect(quotedAttribution.role).toBe("quoted");
    expect(quotedAttribution.creatorAccountId).toBe(quoted.id);
    expect(unresolved.creatorAccountId).toBeNull();
    expect(unresolved.observedCreatorName).toBe("Unresolved Author");

    const source = await db
      .selectFrom("source_records")
      .select("sender_label")
      .where("id", "=", sourceRecordId)
      .executeTakeFirstOrThrow();
    expect(source.sender_label).toBe("Forwarded by user");
    expect(
      await db
        .selectFrom("content_creator_attributions")
        .select("id")
        .where("content_id", "=", contentId)
        .execute(),
    ).toHaveLength(3);
  });

  it("rejects attaching another creator's profile snapshot to an attribution", async () => {
    const { contentId } = await createCreatorContentFixture();
    const creator = await resolveOrCreateCreatorAccount(db, {
      platform: "youtube",
      externalAccountId: "UC-first",
    });
    const differentCreator = await resolveOrCreateCreatorAccount(db, {
      platform: "youtube",
      externalAccountId: "UC-second",
    });
    const snapshot = await recordCreatorProfileSnapshot(db, {
      creatorAccountId: creator.id,
      displayName: "First Creator",
      adapterName: "test-adapter",
      adapterVersion: "1",
    });

    await expect(
      createContentCreatorAttribution(db, {
        contentId,
        creatorAccountId: differentCreator.id,
        profileSnapshotId: snapshot.id,
        role: "author",
        extractionMethod: "manual_review",
        confidence: "user_confirmed",
      }),
    ).rejects.toBeInstanceOf(CreatorProfileSnapshotMismatchError);
  });

  it("rejects an attribution source record that belongs to a different content item", async () => {
    const first = await createCreatorContentFixture();
    const second = await createCreatorContentFixture();

    await expect(
      createContentCreatorAttribution(db, {
        contentId: first.contentId,
        sourceRecordId: second.sourceRecordId,
        role: "author",
        observedCreatorName: "An unrelated author",
        extractionMethod: "manual_review",
        confidence: "unresolved",
      }),
    ).rejects.toBeInstanceOf(CreatorAttributionSourceMismatchError);

    expect(
      await db
        .selectFrom("content_creator_attributions")
        .select("id")
        .where("content_id", "=", first.contentId)
        .execute(),
    ).toHaveLength(0);
  });

  it("resolves one creator account when identical identities arrive concurrently", async () => {
    const input = {
      platform: "youtube",
      externalAccountId: "UC-concurrent-identity",
      canonicalIdentityUrl: "https://www.youtube.com/channel/UC-concurrent-identity",
    };

    const resolved = await Promise.all(
      Array.from({ length: 8 }, () => resolveOrCreateCreatorAccount(db, input)),
    );

    expect(new Set(resolved.map((account) => account.id)).size).toBe(1);
    const rows = await db
      .selectFrom("creator_accounts")
      .select("id")
      .where("platform", "=", input.platform)
      .where("external_account_id", "=", input.externalAccountId)
      .execute();
    expect(rows).toHaveLength(1);
  });

  it("preserves attribution evidence when linked creator and source records are deleted", async () => {
    const { contentId, sourceRecordId } = await createCreatorContentFixture();
    const creator = await resolveOrCreateCreatorAccount(db, {
      platform: "youtube",
      externalAccountId: "UC-deletion-history",
    });
    const snapshot = await recordCreatorProfileSnapshot(db, {
      creatorAccountId: creator.id,
      sourceRecordId,
      displayName: "Ada Lovelace",
      adapterName: "youtube-data-api",
      adapterVersion: "3",
    });
    const attribution = await createContentCreatorAttribution(db, {
      contentId,
      creatorAccountId: creator.id,
      profileSnapshotId: snapshot.id,
      sourceRecordId,
      role: "author",
      observedCreatorName: "Ada Lovelace",
      extractionMethod: "platform_api",
      confidence: "platform_structured",
    });

    await db.deleteFrom("source_records").where("id", "=", sourceRecordId).execute();

    const snapshotAfterSourceDeletion = await db
      .selectFrom("creator_profile_snapshots")
      .select("source_record_id")
      .where("id", "=", snapshot.id)
      .executeTakeFirstOrThrow();
    const attributionAfterSourceDeletion = await db
      .selectFrom("content_creator_attributions")
      .selectAll()
      .where("id", "=", attribution.id)
      .executeTakeFirstOrThrow();

    expect(snapshotAfterSourceDeletion.source_record_id).toBeNull();
    expect(attributionAfterSourceDeletion.source_record_id).toBeNull();
    expect(attributionAfterSourceDeletion.observed_creator_name).toBe("Ada Lovelace");

    await db.deleteFrom("creator_accounts").where("id", "=", creator.id).execute();

    const remainingSnapshots = await db
      .selectFrom("creator_profile_snapshots")
      .select("id")
      .where("creator_account_id", "=", creator.id)
      .execute();
    const preservedAttribution = await db
      .selectFrom("content_creator_attributions")
      .selectAll()
      .where("id", "=", attribution.id)
      .executeTakeFirstOrThrow();

    expect(remainingSnapshots).toHaveLength(0);
    expect(preservedAttribution).toMatchObject({
      creator_account_id: null,
      profile_snapshot_id: null,
      source_record_id: null,
      observed_creator_name: "Ada Lovelace",
    });

    await db.deleteFrom("content_items").where("id", "=", contentId).execute();
    expect(
      await db
        .selectFrom("content_creator_attributions")
        .select("id")
        .where("content_id", "=", contentId)
        .execute(),
    ).toHaveLength(0);
  });

  it("requires stable account identity and preserves unresolved attributions without inventing accounts", () => {
    expect(() => creatorAccountInputSchema.parse({ platform: "youtube" })).toThrow();
    expect(() =>
      creatorAccountInputSchema.parse({
        platform: "mastodon",
        externalAccountId: "local-id",
      }),
    ).toThrow();
    expect(() =>
      creatorAccountInputSchema.parse({
        platform: "mastodon",
        platformInstance: "https://one.social.example",
        externalAccountId: "local-id",
        canonicalIdentityUrl: "https://two.social.example/users/alex",
      }),
    ).toThrow();
    expect(() =>
      creatorAccountInputSchema.parse({
        platform: "youtube",
        canonicalIdentityUrl: "javascript:alert(1)",
      }),
    ).toThrow();
    expect(() =>
      creatorAttributionInputSchema.parse({
        contentId: randomUUID(),
        role: "author",
        extractionMethod: "article_extractor",
        confidence: "unresolved",
      }),
    ).toThrow();

    const unresolved = creatorAttributionInputSchema.parse({
      contentId: randomUUID(),
      role: "author",
      observedCreatorName: "Unresolved writer",
      extractionMethod: "article_extractor",
      confidence: "unresolved",
    });
    expect(unresolved.creatorAccountId).toBeUndefined();
  });
});

describe("local media preview and streaming API", () => {
  const imageBytes = Buffer.from([
    0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x02, 0x03, 0x04, 0x05, 0x06,
    0x07, 0x08, 0x09,
  ]);
  const videoBytes = Buffer.from("validated test mp4 bytes");
  const fakeProcessor = {
    async process(storageKey: string, byteSize: number) {
      const stored = await assetStorage.openReadStream(storageKey);
      const chunks: Buffer[] = [];
      for await (const chunk of stored) chunks.push(Buffer.from(chunk));
      const original = Buffer.concat(chunks);
      if (byteSize !== original.length) throw new Error("Test asset size mismatch.");
      if (original.equals(videoBytes)) {
        return {
          mediaKind: "video" as const,
          detectedMediaType: "video/mp4" as const,
          width: 320,
          height: 240,
          durationMs: 2_000,
          codec: "h264",
          derivativeRole: "preview" as const,
          derivativeMediaType: "image/jpeg" as const,
          derivativeBytes: imageBytes,
        };
      }
      if (original.equals(Buffer.from("unsupported media"))) return null;
      return {
        mediaKind: "image" as const,
        detectedMediaType: "image/jpeg" as const,
        width: 10,
        height: 10,
        durationMs: null,
        codec: null,
        derivativeRole: "thumbnail" as const,
        derivativeMediaType: "image/jpeg" as const,
        derivativeBytes: imageBytes,
      };
    },
  };
  const mediaApp = createApp({
    db,
    webOrigin: appConfig.WEB_ORIGIN,
    assetStorage,
    assetMaxBytes: 1024,
    mediaProcessor: fakeProcessor,
  });

  it("stores generated image previews separately and serves only the derivative inline", async () => {
    const capture = await request(mediaApp)
      .post("/api/captures")
      .send({ text: "Safe image preview fixture" })
      .expect(201);
    const contentId = capture.body.item.id as string;
    const upload = await request(mediaApp)
      .post(`/api/inbox/${contentId}/assets`)
      .set("Content-Type", "image/jpeg")
      .set("X-File-Name", "photo.jpg")
      .send(imageBytes)
      .expect(201);
    const originalId = upload.body.asset.id as string;
    const detail = await request(mediaApp).get(`/api/inbox/${contentId}`).expect(200);
    expect(detail.body.assets).toHaveLength(1);
    expect(detail.body.mediaAssets).toHaveLength(1);
    expect(detail.body.mediaAssets[0]).toMatchObject({
      originalAssetId: originalId,
      mediaKind: "image",
      processingStatus: "ready",
      detectedMediaType: "image/jpeg",
      width: 10,
      height: 10,
      sortOrder: 0,
    });
    const previewId = detail.body.mediaAssets[0].previewAssetId as string;

    const preview = await request(mediaApp).get(`/api/assets/${previewId}/inline`).expect(200);
    expect(preview.headers["content-type"]).toContain("image/jpeg");
    expect(preview.headers["content-disposition"]).toBe("inline");
    expect(preview.headers["x-content-type-options"]).toBe("nosniff");
    expect(preview.body).toEqual(imageBytes);

    await request(mediaApp).get(`/api/assets/${originalId}/inline`).expect(404);
    const download = await request(mediaApp).get(`/api/assets/${originalId}/download`).expect(200);
    expect(download.headers["content-disposition"]).toContain("attachment");
    expect(download.body).toEqual(imageBytes);
  });

  it("preserves the order of multiple image previews across detail reloads", async () => {
    const capture = await request(mediaApp)
      .post("/api/captures")
      .send({ text: "Ordered slideshow fixture" })
      .expect(201);
    const contentId = capture.body.item.id as string;
    const firstBytes = Buffer.from("first distinct image original");
    const secondBytes = Buffer.from("second distinct image original");
    const upload = (bytes: Buffer, filename: string) =>
      request(mediaApp)
        .post(`/api/inbox/${contentId}/assets`)
        .set("Content-Type", "image/jpeg")
        .set("X-File-Name", filename)
        .send(bytes);

    const first = await upload(firstBytes, "first.jpg").expect(201);
    const second = await upload(secondBytes, "second.jpg").expect(201);
    const firstId = first.body.asset.id as string;
    const secondId = second.body.asset.id as string;

    const expectedOrder = [
      { originalAssetId: firstId, sortOrder: 0 },
      { originalAssetId: secondId, sortOrder: 1 },
    ];
    const firstDetail = await request(mediaApp).get(`/api/inbox/${contentId}`).expect(200);
    expect(firstDetail.body.mediaAssets).toMatchObject(expectedOrder);

    const reloadedDetail = await request(mediaApp).get(`/api/inbox/${contentId}`).expect(200);
    expect(reloadedDetail.body.mediaAssets).toMatchObject(expectedOrder);
    expect(reloadedDetail.body.mediaAssets).toHaveLength(2);

    const duplicate = await upload(firstBytes, "first-copy.jpg").expect(200);
    expect(duplicate.body.duplicate).toBe(true);
    expect(duplicate.body.asset.id).toBe(firstId);

    const afterDuplicate = await request(mediaApp).get(`/api/inbox/${contentId}`).expect(200);
    expect(afterDuplicate.body.mediaAssets).toMatchObject(expectedOrder);
    expect(afterDuplicate.body.mediaAssets).toHaveLength(2);
  });

  it("records unsupported uploads while keeping the original downloadable", async () => {
    const capture = await request(mediaApp)
      .post("/api/captures")
      .send({ text: "Unsupported media fixture" })
      .expect(201);
    const contentId = capture.body.item.id as string;
    const original = Buffer.from("unsupported media");
    const upload = await request(mediaApp)
      .post(`/api/inbox/${contentId}/assets`)
      .set("Content-Type", "application/octet-stream")
      .set("X-File-Name", "data.bin")
      .send(original)
      .expect(201);
    const detail = await request(mediaApp).get(`/api/inbox/${contentId}`).expect(200);
    expect(detail.body.mediaAssets).toMatchObject([
      {
        originalAssetId: upload.body.asset.id,
        mediaKind: "unsupported",
        processingStatus: "unsupported",
      },
    ]);
    expect(detail.body.assets).toHaveLength(1);
    const download = await request(mediaApp).get(`/api/assets/${upload.body.asset.id}/download`).expect(200);
    expect(download.body).toEqual(original);
  });

  it("retries failed preview processing when the original is uploaded again", async () => {
    let attempts = 0;
    const retryApp = createApp({
      db,
      webOrigin: appConfig.WEB_ORIGIN,
      assetStorage,
      assetMaxBytes: 1024,
      mediaProcessor: {
        async process(storageKey: string, byteSize: number) {
          attempts += 1;
          if (attempts === 1) throw new Error("The media worker is temporarily unavailable.");
          return fakeProcessor.process(storageKey, byteSize);
        },
      },
    });
    const capture = await request(retryApp)
      .post("/api/captures")
      .send({ text: "Retry local preview fixture" })
      .expect(201);
    const contentId = capture.body.item.id as string;
    const original = Buffer.from("local image bytes for a retryable preview");
    const upload = () =>
      request(retryApp)
        .post(`/api/inbox/${contentId}/assets`)
        .set("Content-Type", "image/jpeg")
        .set("X-File-Name", "retry.jpg")
        .send(original);

    const firstUpload = await upload().expect(201);
    const originalId = firstUpload.body.asset.id as string;
    expect(attempts).toBe(1);

    const failedDetail = await request(retryApp).get(`/api/inbox/${contentId}`).expect(200);
    expect(failedDetail.body.mediaAssets).toMatchObject([
      {
        originalAssetId: originalId,
        mediaKind: "unsupported",
        processingStatus: "failed",
        previewAssetId: null,
        sortOrder: 0,
      },
    ]);
    const firstDownload = await request(retryApp).get(`/api/assets/${originalId}/download`).expect(200);
    expect(firstDownload.body).toEqual(original);

    const retryUpload = await upload().expect(200);
    expect(retryUpload.body.duplicate).toBe(true);
    expect(retryUpload.body.asset.id).toBe(originalId);
    expect(attempts).toBe(2);

    const recoveredDetail = await request(retryApp).get(`/api/inbox/${contentId}`).expect(200);
    expect(recoveredDetail.body.mediaAssets).toHaveLength(1);
    expect(recoveredDetail.body.mediaAssets[0]).toMatchObject({
      originalAssetId: originalId,
      mediaKind: "image",
      processingStatus: "ready",
      sortOrder: 0,
      previewAssetId: expect.any(String),
    });
    expect(recoveredDetail.body.assets).toHaveLength(1);
    expect(recoveredDetail.body.assets[0].id).toBe(originalId);

    const finalDownload = await request(retryApp).get(`/api/assets/${originalId}/download`).expect(200);
    expect(finalDownload.body).toEqual(original);
    const verification = await request(retryApp).post(`/api/assets/${originalId}/verify`).expect(200);
    expect(verification.body.valid).toBe(true);
  });

  it("injects metadata persistence failure after derivative publication without deleting a shared object", async () => {
    let failNextMetadataWrite = true;
    const failureApp = createApp({
      db,
      webOrigin: appConfig.WEB_ORIGIN,
      assetStorage,
      assetMaxBytes: 1024,
      mediaProcessor: {
        async process(storageKey: string, byteSize: number) {
          if (failNextMetadataWrite) {
            failNextMetadataWrite = false;
            vi.spyOn(db, "transaction").mockImplementation(() => {
              throw new Error("simulated asset-media metadata persistence failure");
            });
          }
          return fakeProcessor.process(storageKey, byteSize);
        },
      },
    });
    const firstCapture = await request(failureApp)
      .post("/api/captures")
      .send({ text: "Derivative metadata failure fixture" })
      .expect(201);
    const firstContentId = firstCapture.body.item.id as string;
    const original = Buffer.from("first original remains intact after derivative metadata failure");

    try {
      await request(failureApp)
        .post(`/api/inbox/${firstContentId}/assets`)
        .set("Content-Type", "image/jpeg")
        .set("X-File-Name", "first-original.jpg")
        .send(original)
        .expect(500);
    } finally {
      vi.restoreAllMocks();
    }

    const firstAssets = await db
      .selectFrom("assets")
      .select(["id", "role", "storage_key", "sha256", "byte_size"])
      .where("content_id", "=", firstContentId)
      .orderBy("role", "asc")
      .execute();
    expect(firstAssets.map((asset) => asset.role).sort()).toEqual(["original", "thumbnail"]);
    const firstOriginal = firstAssets.find((asset) => asset.role === "original");
    const orphanedDerivative = firstAssets.find((asset) => asset.role === "thumbnail");
    expect(firstOriginal).toBeDefined();
    expect(orphanedDerivative).toBeDefined();
    expect(
      await db.selectFrom("asset_media").select("id").where("content_id", "=", firstContentId).execute(),
    ).toHaveLength(0);

    const originalDownload = await request(failureApp)
      .get(`/api/assets/${firstOriginal?.id}/download`)
      .expect(200);
    expect(originalDownload.body).toEqual(original);
    await request(failureApp).get(`/api/assets/${orphanedDerivative?.id}/inline`).expect(404);

    const sharedCapture = await request(failureApp)
      .post("/api/captures")
      .send({ text: "Shared derivative object fixture" })
      .expect(201);
    const sharedContentId = sharedCapture.body.item.id as string;
    const sharedOriginal = await request(failureApp)
      .post(`/api/inbox/${sharedContentId}/assets`)
      .set("Content-Type", "image/jpeg")
      .set("X-File-Name", "shared-original.jpg")
      .send(imageBytes)
      .expect(201);
    expect(sharedOriginal.body.asset.sha256).toBe(orphanedDerivative?.sha256);
    expect(sharedOriginal.body.asset.id).not.toBe(orphanedDerivative?.id);

    const sharedObjectInfo = await assetStorage.getObjectInfo(orphanedDerivative?.storage_key ?? "");
    expect(sharedObjectInfo).toEqual({ byteSize: imageBytes.byteLength });
    const references = await db
      .selectFrom("assets")
      .select(["id", "content_id", "role"])
      .where("storage_key", "=", orphanedDerivative?.storage_key ?? "")
      .execute();
    expect(references).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: orphanedDerivative?.id,
          content_id: firstContentId,
          role: "thumbnail",
        }),
        expect.objectContaining({
          id: sharedOriginal.body.asset.id,
          content_id: sharedContentId,
          role: "original",
        }),
      ]),
    );

    const sharedDownload = await request(failureApp)
      .get(`/api/assets/${sharedOriginal.body.asset.id}/download`)
      .expect(200);
    expect(sharedDownload.body).toEqual(imageBytes);
    const sharedDetail = await request(failureApp).get(`/api/inbox/${sharedContentId}`).expect(200);
    expect(sharedDetail.body.mediaAssets).toMatchObject([
      {
        originalAssetId: sharedOriginal.body.asset.id,
        processingStatus: "ready",
        previewAssetId: expect.any(String),
      },
    ]);
  });

  it("preserves the original when storing a generated derivative exceeds its limit", async () => {
    const retryApp = createApp({
      db,
      webOrigin: appConfig.WEB_ORIGIN,
      assetStorage,
      assetMaxBytes: 1024,
      mediaProcessor: {
        async process() {
          return {
            mediaKind: "image" as const,
            detectedMediaType: "image/jpeg" as const,
            width: 10,
            height: 10,
            durationMs: null,
            codec: null,
            derivativeRole: "thumbnail" as const,
            derivativeMediaType: "image/jpeg" as const,
            derivativeBytes: Buffer.alloc(768 * 1024 + 1, 0x41),
          };
        },
      },
    });
    const capture = await request(retryApp)
      .post("/api/captures")
      .send({ text: "Partial derivative failure fixture" })
      .expect(201);
    const contentId = capture.body.item.id as string;
    const original = Buffer.from("preserved original after derivative failure");
    const upload = await request(retryApp)
      .post(`/api/inbox/${contentId}/assets`)
      .set("Content-Type", "image/jpeg")
      .set("X-File-Name", "original.jpg")
      .send(original)
      .expect(201);
    const originalId = upload.body.asset.id as string;

    const detail = await request(retryApp).get(`/api/inbox/${contentId}`).expect(200);
    expect(detail.body.mediaAssets).toMatchObject([
      {
        originalAssetId: originalId,
        mediaKind: "unsupported",
        processingStatus: "failed",
        previewAssetId: null,
        sortOrder: 0,
      },
    ]);
    const storedAssets = await db
      .selectFrom("assets")
      .select(["id", "role"])
      .where("content_id", "=", contentId)
      .execute();
    expect(storedAssets).toEqual([{ id: originalId, role: "original" }]);

    const download = await request(retryApp).get(`/api/assets/${originalId}/download`).expect(200);
    expect(download.body).toEqual(original);
    const verification = await request(retryApp).post(`/api/assets/${originalId}/verify`).expect(200);
    expect(verification.body.valid).toBe(true);
  });

  it("streams only validated video using bounded single byte ranges", async () => {
    const capture = await request(mediaApp)
      .post("/api/captures")
      .send({ text: "Video byte range fixture" })
      .expect(201);
    const contentId = capture.body.item.id as string;
    const upload = await request(mediaApp)
      .post(`/api/inbox/${contentId}/assets`)
      .set("Content-Type", "application/octet-stream")
      .set("X-File-Name", "clip.mp4")
      .send(videoBytes)
      .expect(201);
    const originalId = upload.body.asset.id as string;
    const detail = await request(mediaApp).get(`/api/inbox/${contentId}`).expect(200);
    expect(detail.body.mediaAssets[0]).toMatchObject({
      originalAssetId: originalId,
      mediaKind: "video",
      processingStatus: "ready",
      detectedMediaType: "video/mp4",
    });
    const full = await request(mediaApp).get(`/api/assets/${originalId}/stream`).expect(200);
    expect(full.headers["content-type"]).toContain("video/mp4");
    expect(full.headers["content-length"]).toBe(String(videoBytes.length));
    expect(full.headers["accept-ranges"]).toBe("bytes");
    expect(full.body).toEqual(videoBytes);

    const range = await request(mediaApp)
      .get(`/api/assets/${originalId}/stream`)
      .set("Range", "bytes=2-7")
      .expect(206);
    expect(range.headers["content-range"]).toBe(`bytes 2-7/${videoBytes.length}`);
    expect(range.headers["accept-ranges"]).toBe("bytes");
    expect(range.body).toEqual(videoBytes.subarray(2, 8));

    await request(mediaApp).get(`/api/assets/${originalId}/stream`).set("Range", "bytes=0-1,4-5").expect(416);
    await request(mediaApp)
      .get(`/api/assets/${originalId}/stream`)
      .set("Range", `bytes=${videoBytes.length}-`)
      .expect(416);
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

describe("creator follow API", () => {
  async function createFollowableCreator() {
    const account = await resolveOrCreateCreatorAccount(db, {
      platform: "web",
      canonicalIdentityUrl: "https://example.com/creators/ada-lovelace",
    });
    await recordCreatorProfileSnapshot(db, {
      creatorAccountId: account.id,
      displayName: "Ada Lovelace",
      handle: "ada",
      profileUrl: "https://example.com/creators/ada-lovelace",
      accountType: "person",
      adapterName: "test-fixture",
      adapterVersion: "1.0",
    });
    const content = await createCreatorContentFixture();
    await createContentCreatorAttribution(db, {
      contentId: content.contentId,
      sourceRecordId: content.sourceRecordId,
      creatorAccountId: account.id,
      role: "author",
      observedCreatorName: "Ada Lovelace",
      observedProfileUrl: "https://example.com/creators/ada-lovelace",
      extractionMethod: "manual_review",
      confidence: "user_confirmed",
    });
    return { account, content };
  }

  it("lists creators with their latest profile and attributed-content summary", async () => {
    const { account } = await createFollowableCreator();

    const response = await request(app).get("/api/creators?q=ada&status=not_followed");

    expect(response.status).toBe(200);
    expect(response.body.creators).toHaveLength(1);
    expect(response.body.creators[0]).toMatchObject({
      account: { id: account.id, platform: "web" },
      profile: { displayName: "Ada Lovelace", handle: "ada" },
      subscription: null,
      attributedContentCount: 1,
    });
    expect(response.body.creators[0].lastAttributedAt).toEqual(expect.any(String));

    const detail = await request(app).get(`/api/creators/${account.id}`);
    expect(detail.status).toBe(200);
    expect(detail.body.creator.account.id).toBe(account.id);
    expect(detail.body.profileHistory).toHaveLength(1);
    expect(detail.body.attributedContent).toHaveLength(1);
    expect(detail.body.attributedContent[0].content.title).toBe("Creator attribution fixture");
  });

  it("supports idempotent follow, pause, resume and history-preserving unfollow", async () => {
    const { account, content } = await createFollowableCreator();

    const firstFollow = await request(app).put(`/api/creators/${account.id}/follow`);
    expect(firstFollow.status).toBe(200);
    expect(firstFollow.body.subscription.status).toBe("active");
    const subscriptionId = firstFollow.body.subscription.id;

    const repeatedFollow = await request(app).put(`/api/creators/${account.id}/follow`);
    expect(repeatedFollow.status).toBe(200);
    expect(repeatedFollow.body.subscription.id).toBe(subscriptionId);
    expect(await db.selectFrom("creator_subscriptions").select("id").execute()).toHaveLength(1);

    const paused = await request(app).patch(`/api/creators/${account.id}/follow`).send({ status: "paused" });
    expect(paused.status).toBe(200);
    expect(paused.body.subscription).toMatchObject({
      id: subscriptionId,
      status: "paused",
      pausedAt: expect.any(String),
      unfollowedAt: null,
    });

    const resumed = await request(app).patch(`/api/creators/${account.id}/follow`).send({ status: "active" });
    expect(resumed.status).toBe(200);
    expect(resumed.body.subscription).toMatchObject({
      id: subscriptionId,
      status: "active",
      pausedAt: null,
      unfollowedAt: null,
    });

    const unfollowed = await request(app).delete(`/api/creators/${account.id}/follow`);
    expect(unfollowed.status).toBe(200);
    expect(unfollowed.body.subscription).toMatchObject({
      id: subscriptionId,
      status: "unfollowed",
      pausedAt: null,
      unfollowedAt: expect.any(String),
    });

    const directory = await request(app).get("/api/creators?status=unfollowed");
    expect(directory.status).toBe(200);
    const creatorIds = directory.body.creators.map(
      (creator: { account: { id: string } }) => creator.account.id,
    );
    expect(creatorIds).toContain(account.id);

    await expect(
      db.selectFrom("creator_accounts").select("id").where("id", "=", account.id).executeTakeFirst(),
    ).resolves.toBeDefined();
    await expect(
      db
        .selectFrom("content_creator_attributions")
        .select("id")
        .where("content_id", "=", content.contentId)
        .executeTakeFirst(),
    ).resolves.toBeDefined();

    const followedAgain = await request(app).put(`/api/creators/${account.id}/follow`);
    expect(followedAgain.status).toBe(200);
    expect(followedAgain.body.subscription).toMatchObject({
      id: subscriptionId,
      status: "active",
      pausedAt: null,
      unfollowedAt: null,
    });
    expect(await db.selectFrom("creator_subscriptions").select("id").execute()).toHaveLength(1);
  });

  it("validates creator IDs and follow status payloads", async () => {
    const invalidId = await request(app).put("/api/creators/not-a-uuid/follow");
    expect(invalidId.status).toBe(400);
    expect(invalidId.body.error.code).toBe("INVALID_CREATOR_ID");

    const { account } = await createFollowableCreator();
    const invalidStatus = await request(app)
      .patch(`/api/creators/${account.id}/follow`)
      .send({ status: "collecting" });
    expect(invalidStatus.status).toBe(400);
    expect(invalidStatus.body.error.code).toBe("VALIDATION_ERROR");
  });

  it("creates labels, assigns them idempotently, filters creators and deletes without deleting content", async () => {
    const { account, content } = await createFollowableCreator();
    const created = await request(app)
      .post("/api/creator-labels")
      .send({ name: "Research", color: "violet" });

    expect(created.status).toBe(201);
    expect(created.body.label).toMatchObject({ name: "Research", color: "violet" });
    const labelId = created.body.label.id as string;

    const duplicate = await request(app)
      .post("/api/creator-labels")
      .send({ name: "research", color: "blue" });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe("CREATOR_LABEL_CONFLICT");

    const assignment = await request(app).put(`/api/creators/${account.id}/labels/${labelId}`);
    expect(assignment.status).toBe(200);
    expect(assignment.body.success).toBe(true);
    await request(app).put(`/api/creators/${account.id}/labels/${labelId}`).expect(200);
    expect(
      await db
        .selectFrom("creator_label_assignments")
        .selectAll()
        .where("creator_account_id", "=", account.id)
        .where("label_id", "=", labelId)
        .execute(),
    ).toHaveLength(1);

    const filtered = await request(app).get(`/api/creators?labelId=${labelId}`);
    expect(filtered.status).toBe(200);
    expect(filtered.body.creators).toHaveLength(1);
    expect(filtered.body.creators[0]).toMatchObject({
      account: { id: account.id },
      labels: [{ id: labelId, name: "Research", color: "violet" }],
    });
    expect(filtered.body.labels).toMatchObject([{ id: labelId, name: "Research", creatorCount: 1 }]);

    const detail = await request(app).get(`/api/creators/${account.id}`);
    expect(detail.status).toBe(200);
    expect(detail.body.creator.labels).toHaveLength(1);

    const updated = await request(app)
      .patch(`/api/creator-labels/${labelId}`)
      .send({ name: "Reading", color: "blue" });
    expect(updated.status).toBe(200);
    expect(updated.body.label).toMatchObject({ id: labelId, name: "Reading", color: "blue" });

    const unassigned = await request(app).delete(`/api/creators/${account.id}/labels/${labelId}`);
    expect(unassigned.status).toBe(200);
    const reassign = await request(app).put(`/api/creators/${account.id}/labels/${labelId}`);
    expect(reassign.status).toBe(200);

    const deleted = await request(app).delete(`/api/creator-labels/${labelId}`);
    expect(deleted.status).toBe(200);
    const remaining = await request(app).get(`/api/creators?q=ada`);
    expect(remaining.status).toBe(200);
    expect(remaining.body.creators).toHaveLength(1);
    expect(remaining.body.creators[0].labels).toEqual([]);
    expect(
      await db
        .selectFrom("creator_label_assignments")
        .selectAll()
        .where("creator_account_id", "=", account.id)
        .execute(),
    ).toHaveLength(0);
    expect(
      await db
        .selectFrom("content_creator_attributions")
        .select("id")
        .where("content_id", "=", content.contentId)
        .execute(),
    ).toHaveLength(1);
  });

  it("validates creator label payloads and label assignment identifiers", async () => {
    const invalidCreate = await request(app)
      .post("/api/creator-labels")
      .send({ name: "", color: "ultraviolet" });
    expect(invalidCreate.status).toBe(400);
    expect(invalidCreate.body.error.code).toBe("VALIDATION_ERROR");

    const invalidId = await request(app).delete("/api/creator-labels/not-a-uuid");
    expect(invalidId.status).toBe(400);
    expect(invalidId.body.error.code).toBe("INVALID_CREATOR_LABEL_ID");

    const { account } = await createFollowableCreator();
    const missingLabel = await request(app).put(`/api/creators/${account.id}/labels/${randomUUID()}`);
    expect(missingLabel.status).toBe(404);
    expect(missingLabel.body.error.code).toBe("CREATOR_LABEL_NOT_FOUND");
  });
});

describe("GET /api/inbox full-text search", () => {
  it("searches saved note text with token-prefix matching and required terms", async () => {
    const first = await request(app)
      .post("/api/captures")
      .send({ text: "Quantum orchid field notes\nThe long observation about florentine architecture." })
      .expect(201);
    const second = await request(app)
      .post("/api/captures")
      .send({ text: "Quantum orchid reading list\nThe second saved source." })
      .expect(201);
    await request(app).post("/api/captures").send({ text: "Quantum fern notes" }).expect(201);

    const byPrefix = await request(app).get("/api/inbox?q=quantum%20orch").expect(200);
    expect(byPrefix.body.total).toBe(2);
    expect(byPrefix.body.items.map((item: { id: string }) => item.id)).toEqual(
      expect.arrayContaining([first.body.item.id, second.body.item.id]),
    );

    const withDefaultStopword = await request(app).get("/api/inbox?q=quantum%20the%20orch").expect(200);
    expect(withDefaultStopword.body.total).toBe(2);

    const byBodyText = await request(app).get("/api/inbox?q=florentine%20architecture").expect(200);
    expect(byBodyText.body.total).toBe(1);
    expect(byBodyText.body.items[0].id).toBe(first.body.item.id);

    const sanitized = await request(app).get("/api/inbox?q=quantum%20%2Borchid").expect(200);
    expect(sanitized.body.total).toBe(2);
  });

  it("searches extracted webpage text and filters results by content kind", async () => {
    const capture = await request(app)
      .post("/api/captures")
      .send({ url: "https://example.com/full-text-search" })
      .expect(201);
    await request(app).post(`/api/inbox/${capture.body.item.id}/extract`).expect(201);

    const extracted = await request(app).get("/api/inbox?q=provenance%20checksum").expect(200);
    expect(extracted.body.total).toBe(1);
    expect(extracted.body.items[0].id).toBe(capture.body.item.id);

    const filtered = await request(app).get("/api/inbox?q=provenance%20checksum&kind=text").expect(200);
    expect(filtered.body).toMatchObject({ items: [], total: 0 });
  });

  it("paginates results, excludes deleted content and returns total counts", async () => {
    const first = await request(app)
      .post("/api/captures")
      .send({ text: "Nebula orchid first note" })
      .expect(201);
    const second = await request(app)
      .post("/api/captures")
      .send({ text: "Nebula orchid second note" })
      .expect(201);
    const deleted = await request(app)
      .post("/api/captures")
      .send({ text: "Nebula orchid deleted note" })
      .expect(201);
    await db
      .updateTable("content_items")
      .set({ deleted_at: new Date() })
      .where("id", "=", deleted.body.item.id)
      .execute();

    const firstPage = await request(app).get("/api/inbox?q=nebula%20orchid&limit=1&offset=0").expect(200);
    const secondPage = await request(app).get("/api/inbox?q=nebula%20orchid&limit=1&offset=1").expect(200);
    expect(firstPage.body.total).toBe(2);
    expect(secondPage.body.total).toBe(2);
    expect(firstPage.body.items).toHaveLength(1);
    expect(secondPage.body.items).toHaveLength(1);
    expect(firstPage.body.items[0].id).not.toBe(secondPage.body.items[0].id);
    expect([first.body.item.id, second.body.item.id]).toEqual(
      expect.arrayContaining([firstPage.body.items[0].id, secondPage.body.items[0].id]),
    );

    const recent = await request(app).get("/api/inbox?limit=1").expect(200);
    expect(recent.body.total).toBe(2);
    expect(recent.body.items).toHaveLength(1);
  });

  it("validates pagination and search bounds", async () => {
    await request(app).get("/api/inbox?limit=101").expect(400);
    await request(app).get("/api/inbox?offset=-1").expect(400);
    await request(app)
      .get(`/api/inbox?q=${"x".repeat(121)}`)
      .expect(400);
  });

  it("returns no matches for punctuation-only or sub-token queries", async () => {
    await request(app)
      .post("/api/captures")
      .send({ text: "A note about private knowledge graphs" })
      .expect(201);
    const punctuation = await request(app).get("/api/inbox?q=%2B%2A%28%29%22").expect(200);
    const shortToken = await request(app).get("/api/inbox?q=AI").expect(200);
    expect(punctuation.body).toMatchObject({ items: [], total: 0 });
    expect(shortToken.body).toMatchObject({ items: [], total: 0 });
  });
});

describe("Creator collections API", () => {
  it("creates collections, manages idempotent membership and preserves manual order", async () => {
    const firstCreatorId = await createCreatorAccountFixture();
    const secondCreatorId = await createCreatorAccountFixture();

    const created = await request(app)
      .post("/api/creator-collections")
      .send({ name: "Research", description: "Sources to revisit" })
      .expect(201);

    const collectionId = created.body.collection.id as string;
    expect(created.body.collection).toMatchObject({
      name: "Research",
      description: "Sources to revisit",
      creatorCount: 0,
    });

    await request(app).post("/api/creator-collections").send({ name: "research" }).expect(409);

    await request(app).put(`/api/creator-collections/${collectionId}/creators/${firstCreatorId}`).expect(200);
    await request(app).put(`/api/creator-collections/${collectionId}/creators/${firstCreatorId}`).expect(200);
    await request(app)
      .put(`/api/creator-collections/${collectionId}/creators/${secondCreatorId}`)
      .expect(200);

    const initialDirectory = await request(app).get(`/api/creators?collectionId=${collectionId}`).expect(200);
    expect(
      initialDirectory.body.creators.map((creator: { account: { id: string } }) => creator.account.id),
    ).toEqual([firstCreatorId, secondCreatorId]);

    await request(app)
      .patch(`/api/creator-collections/${collectionId}/order`)
      .send({ creatorIds: [secondCreatorId, firstCreatorId] })
      .expect(200);

    const reorderedDirectory = await request(app)
      .get(`/api/creators?collectionId=${collectionId}`)
      .expect(200);
    expect(
      reorderedDirectory.body.creators.map((creator: { account: { id: string } }) => creator.account.id),
    ).toEqual([secondCreatorId, firstCreatorId]);

    await request(app)
      .patch(`/api/creator-collections/${collectionId}/order`)
      .send({ creatorIds: [firstCreatorId] })
      .expect(409);

    const collections = await request(app).get("/api/creator-collections").expect(200);
    expect(collections.body.collections).toMatchObject([
      { id: collectionId, name: "Research", creatorCount: 2 },
    ]);

    await request(app)
      .delete(`/api/creator-collections/${collectionId}/creators/${secondCreatorId}`)
      .expect(200);
    await request(app)
      .delete(`/api/creator-collections/${collectionId}/creators/${secondCreatorId}`)
      .expect(200);

    await request(app).delete(`/api/creator-collections/${collectionId}`).expect(200);

    const preservedCreators = await db
      .selectFrom("creator_accounts")
      .select("id")
      .where("id", "in", [firstCreatorId, secondCreatorId])
      .execute();
    expect(preservedCreators).toHaveLength(2);
    expect(
      await db
        .selectFrom("creator_collection_members")
        .select("creator_account_id")
        .where("collection_id", "=", collectionId)
        .execute(),
    ).toHaveLength(0);
  });
});

describe("GET /api/timeline", () => {
  it("groups WhatsApp messages with ordered links and sorts by source time rather than import time", async () => {
    const ingestedAt = new Date("2026-12-09T08:00:00.000Z");
    const sourceAt = new Date("2026-12-03T14:30:00.000Z");
    const messageId = randomUUID();
    const batchId = randomUUID();
    const rootId = randomUUID();
    const firstLinkId = randomUUID();
    const secondLinkId = randomUUID();
    const genericId = randomUUID();
    const unknownId = randomUUID();
    const unknownMessageId = randomUUID();
    const secondUnknownId = randomUUID();
    const secondUnknownMessageId = randomUUID();
    const deletedLinkId = randomUUID();
    const unknownBatchId = randomUUID();

    async function addContent(
      id: string,
      kind: "link" | "text",
      title: string,
      rawText: string | null,
      url: string | null,
    ) {
      await db
        .insertInto("content_items")
        .values({
          id,
          kind,
          status: "received",
          title,
          summary: null,
          raw_text: rawText,
          canonical_url: url,
          canonical_url_hash: url ? createHash("sha256").update(url).digest("hex") : null,
          created_at: ingestedAt,
          updated_at: ingestedAt,
        })
        .execute();
    }

    await addContent(
      rootId,
      "text",
      "WhatsApp message from Asha",
      "Design references for the new landing page.",
      null,
    );
    await addContent(firstLinkId, "link", "First design reference", null, "https://example.com/first-design");
    await addContent(
      secondLinkId,
      "link",
      "Second design reference",
      null,
      "https://example.com/second-design",
    );
    await db
      .insertInto("whatsapp_import_batches")
      .values({
        id: batchId,
        container_content_id: rootId,
        source_sha256: createHash("sha256").update("timeline-source").digest("hex"),
        source_identity_sha256: createHash("sha256").update("timeline-identity").digest("hex"),
        source_format: "text",
        source_filename: "WhatsApp Chat with Design Team.txt",
        conversation_label: "Design Team",
        source_byte_size: 128,
        raw_export_text: "sanitized",
        message_count: 1,
        url_count: 2,
        attachment_count: 0,
        duplicate_message_count: 0,
        status: "complete",
        created_at: ingestedAt,
        completed_at: ingestedAt,
      })
      .execute();
    await db
      .insertInto("whatsapp_source_messages")
      .values({
        id: messageId,
        batch_id: batchId,
        content_id: rootId,
        sequence_no: 0,
        raw_timestamp: "12/3/2026, 2:30 PM",
        source_message_at: sourceAt,
        timestamp_confidence: "unambiguous-local",
        sender_label: "Asha",
        message_type: "user",
        fingerprint: createHash("sha256").update("timeline-message-fingerprint").digest("hex"),
        ingested_at: ingestedAt,
      })
      .execute();
    await db
      .insertInto("whatsapp_source_message_links")
      .values([
        {
          id: randomUUID(),
          source_message_id: messageId,
          content_id: firstLinkId,
          position: 0,
          submitted_url: "https://example.com/first-design",
          text_offset: 0,
          created_at: ingestedAt,
        },
        {
          id: randomUUID(),
          source_message_id: messageId,
          content_id: secondLinkId,
          position: 1,
          submitted_url: "https://example.com/second-design",
          text_offset: 32,
          created_at: ingestedAt,
        },
      ])
      .execute();
    await db
      .insertInto("source_records")
      .values([
        {
          id: randomUUID(),
          content_id: firstLinkId,
          platform: "whatsapp",
          original_url: "https://example.com/first-design",
          integration: "whatsapp_export",
          external_message_id: "timeline:link:0",
          sender_label: "Asha",
          captured_at: ingestedAt,
          idempotency_key: null,
          request_hash: null,
        },
        {
          id: randomUUID(),
          content_id: secondLinkId,
          platform: "whatsapp",
          original_url: "https://example.com/second-design",
          integration: "whatsapp_export",
          external_message_id: "timeline:link:1",
          sender_label: "Asha",
          captured_at: ingestedAt,
          idempotency_key: null,
          request_hash: null,
        },
      ])
      .execute();

    const originalAssetId = randomUUID();
    const previewAssetId = randomUUID();
    await db
      .insertInto("assets")
      .values([
        {
          id: originalAssetId,
          content_id: firstLinkId,
          role: "original",
          storage_key: "objects/sha256/aa/timeline-original",
          original_filename: "design.png",
          media_type: "image/png",
          byte_size: 128,
          sha256: "a".repeat(64),
          created_at: ingestedAt,
        },
        {
          id: previewAssetId,
          content_id: firstLinkId,
          role: "preview",
          storage_key: "objects/sha256/bb/timeline-preview",
          original_filename: "design-preview.jpg",
          media_type: "image/jpeg",
          byte_size: 64,
          sha256: "b".repeat(64),
          created_at: ingestedAt,
        },
      ])
      .execute();
    await db
      .insertInto("asset_media")
      .values({
        id: randomUUID(),
        content_id: firstLinkId,
        original_asset_id: originalAssetId,
        preview_asset_id: previewAssetId,
        media_kind: "image",
        processing_status: "ready",
        detected_media_type: "image/png",
        width: 800,
        height: 600,
        duration_ms: null,
        codec: null,
        sort_order: 0,
        created_at: ingestedAt,
        updated_at: ingestedAt,
      })
      .execute();

    await addContent(genericId, "link", "Independently saved article", null, "https://example.org/article");
    await db
      .insertInto("source_records")
      .values({
        id: randomUUID(),
        content_id: genericId,
        platform: "web",
        original_url: "https://example.org/article",
        integration: null,
        external_message_id: null,
        sender_label: null,
        captured_at: new Date("2026-12-02T09:00:00.000Z"),
        idempotency_key: null,
        request_hash: null,
      })
      .execute();

    await addContent(
      unknownId,
      "text",
      "WhatsApp message with unknown date",
      "Original date is uncertain.",
      null,
    );
    await addContent(
      secondUnknownId,
      "text",
      "Second WhatsApp message with unknown date",
      "This message follows the first in the source export.",
      null,
    );
    await addContent(deletedLinkId, "link", "Deleted linked item", null, "https://example.com/deleted");
    await db
      .updateTable("content_items")
      .set({ deleted_at: ingestedAt })
      .where("id", "=", deletedLinkId)
      .execute();
    await db
      .insertInto("whatsapp_import_batches")
      .values({
        id: unknownBatchId,
        container_content_id: unknownId,
        source_sha256: createHash("sha256").update("timeline-unknown-source").digest("hex"),
        source_identity_sha256: createHash("sha256").update("timeline-unknown-identity").digest("hex"),
        source_format: "text",
        source_filename: "WhatsApp Chat with Design Team.txt",
        conversation_label: "Design Team",
        source_byte_size: 64,
        raw_export_text: "sanitized",
        message_count: 2,
        url_count: 0,
        attachment_count: 0,
        duplicate_message_count: 0,
        status: "complete",
        created_at: ingestedAt,
        completed_at: ingestedAt,
      })
      .execute();
    await db
      .insertInto("whatsapp_source_messages")
      .values({
        id: unknownMessageId,
        batch_id: unknownBatchId,
        content_id: unknownId,
        sequence_no: 0,
        raw_timestamp: "unknown locale",
        source_message_at: null,
        timestamp_confidence: "unknown",
        sender_label: "Mina",
        message_type: "user",
        fingerprint: createHash("sha256").update("timeline-unknown-fingerprint").digest("hex"),
        ingested_at: new Date(ingestedAt.getTime() + 1_000),
      })
      .execute();
    await db
      .insertInto("whatsapp_source_messages")
      .values({
        id: secondUnknownMessageId,
        batch_id: unknownBatchId,
        content_id: secondUnknownId,
        sequence_no: 1,
        raw_timestamp: "second unknown locale",
        source_message_at: null,
        timestamp_confidence: "unknown",
        sender_label: "Ravi",
        message_type: "user",
        fingerprint: createHash("sha256")
          .update("timeline-second-unknown-fingerprint")
          .digest("hex"),
        ingested_at: new Date(ingestedAt.getTime() + 1_000),
      })
      .execute();
    await db
      .insertInto("whatsapp_source_message_links")
      .values({
        id: randomUUID(),
        source_message_id: unknownMessageId,
        content_id: deletedLinkId,
        position: 0,
        submitted_url: "https://example.com/deleted",
        text_offset: 0,
        created_at: ingestedAt,
      })
      .execute();

    const response = await request(app).get("/api/timeline").expect(200);
    expect(response.body.pagination).toMatchObject({ page: 1, limit: 24, total: 4, totalPages: 1 });
    expect(response.body.groups.map((group: { id: string }) => group.id)).toEqual([
      messageId,
      genericId,
      unknownMessageId,
      secondUnknownMessageId,
    ]);
    expect(response.body.groups[0]).toMatchObject({
      type: "message",
      platform: "whatsapp",
      sourceAt: "2026-12-03T14:30:00.000",
      ingestedAt: ingestedAt.toISOString(),
      conversationLabel: "Design Team",
      message: {
        senderLabel: "Asha",
        rawTimestamp: "12/3/2026, 2:30 PM",
        sourceMessageAt: "2026-12-03T14:30:00.000",
        timestampConfidence: "unambiguous-local",
      },
      totalCardCount: 3,
      hasMoreCards: false,
    });
    expect(response.body.groups[0].cards.map((card: { content: { id: string } }) => card.content.id)).toEqual(
      [rootId, firstLinkId, secondLinkId],
    );
    expect(response.body.groups[0].cards[2]).toMatchObject({
      relationship: "link",
      position: 1,
      submittedUrl: "https://example.com/second-design",
    });
    expect(response.body.groups[0].cards[1].mediaAssets).toMatchObject([
      { mediaKind: "image", previewAssetId, processingStatus: "ready" },
    ]);
    expect(response.body.groups[2]).toMatchObject({
      sourceAt: null,
      message: { timestampConfidence: "unknown", rawTimestamp: "unknown locale" },
    });
    expect(response.body.groups[2].cards[0].content.id).toBe(unknownId);
    expect(response.body.groups[3]).toMatchObject({
      sourceAt: null,
      message: { timestampConfidence: "unknown", rawTimestamp: "second unknown locale" },
    });
    expect(response.body.groups[3].cards[0].content.id).toBe(secondUnknownId);

    const whatsappOnly = await request(app).get("/api/timeline?platform=whatsapp").expect(200);
    expect(whatsappOnly.body.groups.map((group: { id: string }) => group.id)).toEqual([
      messageId,
      unknownMessageId,
      secondUnknownMessageId,
    ]);
    const imagesOnly = await request(app).get("/api/timeline?mediaType=image").expect(200);
    expect(imagesOnly.body.groups.map((group: { id: string }) => group.id)).toEqual([messageId]);
    const linksOnly = await request(app).get("/api/timeline?mediaType=link").expect(200);
    expect(linksOnly.body.groups.map((group: { id: string }) => group.id)).toEqual([messageId, genericId]);
    const dateWindow = await request(app).get("/api/timeline?from=2026-12-03&to=2026-12-03").expect(200);
    expect(dateWindow.body.groups.map((group: { id: string }) => group.id)).toEqual([messageId]);
    const search = await request(app).get("/api/timeline?query=Design").expect(200);
    expect(search.body.groups.map((group: { id: string }) => group.id)).toEqual([messageId]);
    const nextPage = await request(app).get("/api/timeline?page=2&limit=1").expect(200);
    expect(nextPage.body.groups[0].id).toBe(genericId);
    expect(nextPage.body.pagination).toMatchObject({ page: 2, limit: 1, total: 4, totalPages: 4 });
  });

  it("rejects invalid date ranges and requests over the bounded page size", async () => {
    const range = await request(app).get("/api/timeline?from=2026-12-05&to=2026-12-01").expect(400);
    expect(range.body.error.code).toBe("VALIDATION_ERROR");
    const limit = await request(app).get("/api/timeline?limit=49").expect(400);
    expect(limit.body.error.code).toBe("VALIDATION_ERROR");
  });
});
