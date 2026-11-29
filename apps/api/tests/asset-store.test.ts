import { createHash } from "node:crypto";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  AssetIntegrityError,
  AssetTooLargeError,
  LocalAssetStore,
} from "../src/services/asset-store.js";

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
      storageKey: "sha256/" + expectedSha256.slice(0, 2) + "/" + expectedSha256,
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
    await expect(
      store.verify("sha256/aa/" + "b".repeat(64), "b".repeat(64), 1, 1024),
    ).rejects.toBeInstanceOf(AssetIntegrityError);
  });
});
