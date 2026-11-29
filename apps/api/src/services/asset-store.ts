import { createHash, randomUUID } from "node:crypto";
import { createReadStream, createWriteStream, type ReadStream } from "node:fs";
import { lstat, link, mkdir, open, unlink } from "node:fs/promises";
import { dirname, join, relative, resolve, sep } from "node:path";
import { Transform } from "node:stream";
import type { Readable, TransformCallback } from "node:stream";
import { pipeline } from "node:stream/promises";

export interface StoredAssetObject {
  storageKey: string;
  sha256: string;
  byteSize: number;
}

export interface AssetIntegrityResult {
  valid: boolean;
  actualSha256: string;
  actualByteSize: number;
}

export interface AssetStorage {
  put(source: Readable, maxBytes: number): Promise<StoredAssetObject>;
  verify(
    storageKey: string,
    expectedSha256: string,
    expectedByteSize: number,
    maxBytes: number,
  ): Promise<AssetIntegrityResult>;
  openReadStream(storageKey: string): Promise<ReadStream>;
}

export class AssetTooLargeError extends Error {
  constructor(readonly maxBytes: number) {
    super("The uploaded file exceeds the configured size limit.");
    this.name = "AssetTooLargeError";
  }
}

export class AssetObjectNotFoundError extends Error {
  constructor() {
    super("The local asset object does not exist.");
    this.name = "AssetObjectNotFoundError";
  }
}

export class AssetIntegrityError extends Error {
  constructor() {
    super("The local asset object failed its checksum integrity check.");
    this.name = "AssetIntegrityError";
  }
}

export class LocalAssetStore implements AssetStorage {
  private readonly stagingDirectory: string;
  private readonly objectsDirectory: string;

  constructor(rootDirectory: string) {
    const root = resolve(rootDirectory);
    this.stagingDirectory = join(root, ".staging");
    this.objectsDirectory = join(root, "objects");
  }

  async put(source: Readable, maxBytes: number): Promise<StoredAssetObject> {
    if (!Number.isSafeInteger(maxBytes) || maxBytes < 1) {
      throw new RangeError("maxBytes must be a positive safe integer.");
    }

    await mkdir(this.stagingDirectory, { recursive: true, mode: 0o700 });
    const temporaryPath = join(this.stagingDirectory, `${randomUUID()}.part`);
    const hash = createHash("sha256");
    let byteSize = 0;

    const meter = new Transform({
      transform(chunk: Buffer | string, encoding: BufferEncoding, callback: TransformCallback) {
        const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, encoding);
        byteSize += buffer.byteLength;
        if (byteSize > maxBytes) {
          callback(new AssetTooLargeError(maxBytes));
          return;
        }
        hash.update(buffer);
        callback(null, buffer);
      },
    });

    try {
      await pipeline(source, meter, createWriteStream(temporaryPath, { flags: "wx", mode: 0o600 }));
      const stagedFile = await open(temporaryPath, "r");
      try {
        await stagedFile.sync();
      } finally {
        await stagedFile.close();
      }

      const sha256 = hash.digest("hex");
      const storageKey = `sha256/${sha256.slice(0, 2)}/${sha256}`;
      const destinationPath = this.pathForStorageKey(storageKey);
      await mkdir(dirname(destinationPath), { recursive: true, mode: 0o700 });

      try {
        // Publish only complete files; the hard link never replaces an existing object.
        await link(temporaryPath, destinationPath);
      } catch (error) {
        if (this.errorCode(error) !== "EEXIST") throw error;
        const existing = await this.inspectObject(destinationPath, maxBytes);
        if (existing.sha256 !== sha256 || existing.byteSize !== byteSize) {
          throw new AssetIntegrityError();
        }
      }

      return { storageKey, sha256, byteSize };
    } finally {
      await unlink(temporaryPath).catch(() => undefined);
    }
  }

  async verify(
    storageKey: string,
    expectedSha256: string,
    expectedByteSize: number,
    maxBytes: number,
  ): Promise<AssetIntegrityResult> {
    const actual = await this.inspectObject(this.pathForStorageKey(storageKey), maxBytes);
    return {
      valid: actual.sha256 === expectedSha256 && actual.byteSize === expectedByteSize,
      actualSha256: actual.sha256,
      actualByteSize: actual.byteSize,
    };
  }

  async openReadStream(storageKey: string): Promise<ReadStream> {
    const objectPath = this.pathForStorageKey(storageKey);
    const file = await this.statObject(objectPath);
    if (!file.isFile() || file.isSymbolicLink()) throw new AssetIntegrityError();
    return createReadStream(objectPath);
  }

  private async inspectObject(
    objectPath: string,
    maxBytes: number,
  ): Promise<{ sha256: string; byteSize: number }> {
    const file = await this.statObject(objectPath);
    if (!file.isFile() || file.isSymbolicLink() || file.size > maxBytes) {
      throw new AssetIntegrityError();
    }

    const hash = createHash("sha256");
    let byteSize = 0;
    for await (const chunk of createReadStream(objectPath)) {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      byteSize += buffer.byteLength;
      if (byteSize > maxBytes) throw new AssetIntegrityError();
      hash.update(buffer);
    }
    return { sha256: hash.digest("hex"), byteSize };
  }

  private async statObject(objectPath: string) {
    try {
      return await lstat(objectPath);
    } catch (error) {
      if (this.errorCode(error) === "ENOENT") throw new AssetObjectNotFoundError();
      throw error;
    }
  }

  private pathForStorageKey(storageKey: string): string {
    const match = /^sha256\/([a-f0-9]{2})\/([a-f0-9]{64})$/.exec(storageKey);
    const prefix = match?.[1];
    const digest = match?.[2];
    if (!match || !prefix || !digest || prefix !== digest.slice(0, 2)) {
      throw new AssetIntegrityError();
    }
    const target = resolve(this.objectsDirectory, "sha256", prefix, digest);
    const pathFromRoot = relative(this.objectsDirectory, target);
    if (!pathFromRoot || pathFromRoot.startsWith(`..${sep}`) || pathFromRoot === "..") {
      throw new AssetIntegrityError();
    }
    return target;
  }

  private errorCode(error: unknown): string | undefined {
    if (!error || typeof error !== "object" || !("code" in error)) return undefined;
    return typeof error.code === "string" ? error.code : undefined;
  }
}
