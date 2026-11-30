import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AssetIntegrityError, AssetTooLargeError, LocalAssetStore } from "../src/services/asset-store.js";

describe("LocalAssetStore", () => {
  let root: string;
  let store: LocalAssetStore;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "pie-asset-store-"));
    store = new LocalAssetStore(root);
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it("stores bytes under their SHA-256 key and verifies their integrity", async () => {
    const bytes = Buffer.from("Personal Intelligence asset fixture");
    const expectedSha256 = createHash("sha256").update(bytes).digest("hex");

    const first = await store.put(Readable.from([bytes]), 1024);
    const second = await store.put(Readable.from([bytes]), 1024);

    expect(first).toEqual({
      storageKey: `sha256/${expectedSha256.slice(0, 2)}/${expectedSha256}`,
      sha256: expectedSha256,
      byteSize: bytes.byteLength,
    });
    expect(second).toEqual(first);

    const verified = await store.verify(first.storageKey, expectedSha256, bytes.byteLength, 1024);
    expect(verified).toEqual({
      valid: true,
      actualSha256: expectedSha256,
      actualByteSize: bytes.byteLength,
    });

    const objectPath = join(root, "objects", "sha256", expectedSha256.slice(0, 2), expectedSha256);
    expect(await readFile(objectPath)).toEqual(bytes);
  });

  it("rejects oversized streams and removes their staging files", async () => {
    await expect(store.put(Readable.from([Buffer.alloc(33)]), 32)).rejects.toBeInstanceOf(AssetTooLargeError);
    expect(await readdir(join(root, ".staging"))).toEqual([]);
    await expect(readdir(join(root, "objects"))).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("detects bytes that have changed after storage", async () => {
    const original = Buffer.from("original");
    const stored = await store.put(Readable.from([original]), 1024);
    const objectPath = join(root, "objects", "sha256", stored.sha256.slice(0, 2), stored.sha256);
    await writeFile(objectPath, "modified");

    const verified = await store.verify(stored.storageKey, stored.sha256, original.byteLength, 1024);
    expect(verified.valid).toBe(false);
    expect(verified.actualSha256).toBe(createHash("sha256").update("modified").digest("hex"));
    expect(verified.actualByteSize).toBe(Buffer.byteLength("modified"));
  });

  it("rejects storage keys outside the internal content-addressed format", async () => {
    await expect(store.openReadStream("../outside")).rejects.toBeInstanceOf(AssetIntegrityError);
    await expect(store.verify(`sha256/aa/${"b".repeat(64)}`, "b".repeat(64), 1, 1024)).rejects.toBeInstanceOf(
      AssetIntegrityError,
    );
  });

  it("enumerates objects with a bounded page and reports when more remain", async () => {
    const first = await store.put(Readable.from([Buffer.from("first object")]), 1024);
    const second = await store.put(Readable.from([Buffer.from("second object")]), 1024);

    const page = await store.listObjects(1, 100);
    expect(page.objects).toHaveLength(1);
    expect(page.hasMore).toBe(true);
    expect(page.scannedEntries).toBeGreaterThan(0);

    const complete = await store.listObjects(2, 100);
    expect(complete.hasMore).toBe(false);
    expect(complete.objects.map((object) => object.storageKey).sort()).toEqual(
      [first.storageKey, second.storageKey].sort(),
    );
  });

  it("ignores malformed object entries and does not follow unexpected directory names", async () => {
    const malformedPrefix = join(root, "objects", "sha256", "not-a-prefix");
    const malformedObject = join(root, "objects", "sha256", "aa");
    await mkdir(malformedPrefix, { recursive: true });
    await mkdir(malformedObject, { recursive: true });
    await writeFile(join(malformedPrefix, "not-a-digest"), "ignored");
    await writeFile(join(malformedObject, "not-a-digest"), "ignored");

    const listing = await store.listObjects(10, 100);
    expect(listing.objects).toEqual([]);
    expect(listing.ignoredEntries).toBeGreaterThanOrEqual(2);
    expect(listing.hasMore).toBe(false);
  });

  it("returns metadata for a stored object, null for a missing object, and rejects malformed keys", async () => {
    const bytes = Buffer.from("object info");
    const stored = await store.put(Readable.from([bytes]), 1024);

    await expect(store.getObjectInfo(stored.storageKey)).resolves.toEqual({ byteSize: bytes.byteLength });
    await expect(store.getObjectInfo(`sha256/aa/${"a".repeat(64)}`)).resolves.toBeNull();
    await expect(store.getObjectInfo("../outside")).rejects.toBeInstanceOf(AssetIntegrityError);
  });
});
