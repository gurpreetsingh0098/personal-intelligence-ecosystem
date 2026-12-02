import { createHash, randomUUID } from "node:crypto";
import { createReadStream, createWriteStream, type ReadStream, type Dir, type Stats } from "node:fs";
import { lstat, link, mkdir, open, opendir, unlink } from "node:fs/promises";
import { dirname, join, relative, resolve, sep } from "node:path";
import { Transform } from "node:stream";
import type { Readable, TransformCallback } from "node:stream";
import { pipeline } from "node:stream/promises";

export interface StoredAssetObject {
  storageKey: string;
  sha256: string;
  byteSize: number;
}

export interface StagedAssetObject extends StoredAssetObject {
  readonly stageId: string;
}

interface PendingAssetStage extends StagedAssetObject {
  temporaryPath: string;
}

export interface AssetObjectListing {
  objects: StoredAssetObject[];
  hasMore: boolean;
  scannedEntries: number;
  ignoredEntries: number;
}

export interface AssetIntegrityResult {
  valid: boolean;
  actualSha256: string;
  actualByteSize: number;
}

export interface AssetStorage {
  stage(source: Readable, maxBytes: number): Promise<StagedAssetObject>;
  publish(staged: StagedAssetObject): Promise<StoredAssetObject>;
  discard(staged: StagedAssetObject): Promise<void>;
  verify(
    storageKey: string,
    expectedSha256: string,
    expectedByteSize: number,
    maxBytes: number,
  ): Promise<AssetIntegrityResult>;
  openReadStream(
    storageKey: string,
    range?: { start: number; end: number },
  ): Promise<ReadStream>;
  listObjects(limit: number, maxEntries: number): Promise<AssetObjectListing>;
  getObjectInfo(storageKey: string): Promise<{ byteSize: number } | null>;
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
  private readonly pendingStages = new Map<string, PendingAssetStage>();

  constructor(rootDirectory: string) {
    const root = resolve(rootDirectory);
    this.stagingDirectory = join(root, ".staging");
    this.objectsDirectory = join(root, "objects");
  }

  async stage(source: Readable, maxBytes: number): Promise<StagedAssetObject> {
    if (!Number.isSafeInteger(maxBytes) || maxBytes < 1) {
      throw new RangeError("maxBytes must be a positive safe integer.");
    }

    await mkdir(this.stagingDirectory, { recursive: true, mode: 0o700 });
    if (!(await this.directoryExists(this.stagingDirectory))) throw new AssetIntegrityError();

    const stageId = randomUUID();
    const temporaryPath = join(this.stagingDirectory, `${stageId}.part`);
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
      // FlushFileBuffers on Windows requires write access. r+ preserves existing contents.
      const stagedFile = await open(temporaryPath, "r+");
      try {
        await stagedFile.sync();
      } finally {
        await stagedFile.close();
      }

      const sha256 = hash.digest("hex");
      const staged: StagedAssetObject = {
        stageId,
        storageKey: `sha256/${sha256.slice(0, 2)}/${sha256}`,
        sha256,
        byteSize,
      };
      this.pendingStages.set(stageId, { ...staged, temporaryPath });
      return staged;
    } catch (error) {
      await unlink(temporaryPath).catch(() => undefined);
      throw error;
    }
  }

  async publish(staged: StagedAssetObject): Promise<StoredAssetObject> {
    const pending = this.getPendingStage(staged);
    if (!(await this.directoryExists(this.stagingDirectory))) throw new AssetIntegrityError();

    // Re-verify the staged file so a modified or substituted temporary file
    // can never be published under a digest it does not match.
    const actual = await this.inspectObject(pending.temporaryPath, Math.max(1, staged.byteSize));
    if (actual.sha256 !== staged.sha256 || actual.byteSize !== staged.byteSize) {
      throw new AssetIntegrityError();
    }

    const destinationPath = this.pathForStorageKey(staged.storageKey);
    const contentDirectory = join(this.objectsDirectory, "sha256");
    await this.ensureDirectory(this.objectsDirectory);
    await this.ensureDirectory(contentDirectory);
    await this.ensureDirectory(dirname(destinationPath));

    try {
      // Publish only complete files; the hard link never replaces an existing object.
      await link(pending.temporaryPath, destinationPath);
    } catch (error) {
      if (this.errorCode(error) !== "EEXIST") throw error;
      const existing = await this.inspectObject(destinationPath, Math.max(1, staged.byteSize));
      if (existing.sha256 !== staged.sha256 || existing.byteSize !== staged.byteSize) {
        throw new AssetIntegrityError();
      }
    }

    return {
      storageKey: staged.storageKey,
      sha256: staged.sha256,
      byteSize: staged.byteSize,
    };
  }

  async discard(staged: StagedAssetObject): Promise<void> {
    const pending = this.pendingStages.get(staged.stageId);
    if (!pending) return;
    if (
      pending.storageKey !== staged.storageKey ||
      pending.sha256 !== staged.sha256 ||
      pending.byteSize !== staged.byteSize
    ) {
      throw new AssetIntegrityError();
    }

    if (!(await this.directoryExists(this.stagingDirectory))) {
      this.pendingStages.delete(staged.stageId);
      return;
    }
    try {
      await unlink(pending.temporaryPath);
    } catch (error) {
      if (this.errorCode(error) !== "ENOENT") throw error;
    }
    this.pendingStages.delete(staged.stageId);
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

  async openReadStream(
    storageKey: string,
    range?: { start: number; end: number },
  ): Promise<ReadStream> {
    const objectPath = this.pathForStorageKey(storageKey);
    const file = await this.statObject(objectPath);
    if (!file.isFile() || file.isSymbolicLink()) throw new AssetIntegrityError();
    if (
      range &&
      (!Number.isSafeInteger(range.start) ||
        !Number.isSafeInteger(range.end) ||
        range.start < 0 ||
        range.end < range.start ||
        range.end >= file.size)
    ) {
      throw new RangeError("The requested asset byte range is invalid.");
    }
    return createReadStream(objectPath, range);
  }

  async listObjects(limit: number, maxEntries: number): Promise<AssetObjectListing> {
    if (!Number.isSafeInteger(limit) || limit < 1) {
      throw new RangeError("limit must be a positive safe integer.");
    }
    if (!Number.isSafeInteger(maxEntries) || maxEntries < 1) {
      throw new RangeError("maxEntries must be a positive safe integer.");
    }

    const result: AssetObjectListing = {
      objects: [],
      hasMore: false,
      scannedEntries: 0,
      ignoredEntries: 0,
    };

    if (!(await this.directoryExists(this.objectsDirectory))) return result;
    const contentDirectory = join(this.objectsDirectory, "sha256");
    if (!(await this.directoryExists(contentDirectory))) return result;

    let rootDirectory: Dir;
    try {
      rootDirectory = await opendir(contentDirectory);
    } catch (error) {
      if (this.errorCode(error) === "ENOENT") return result;
      throw error;
    }

    outer: for await (const prefixEntry of rootDirectory) {
      if (result.scannedEntries >= maxEntries) {
        result.hasMore = true;
        break;
      }
      result.scannedEntries += 1;

      const prefix = prefixEntry.name;
      if (!prefixEntry.isDirectory() || !/^[a-f0-9]{2}$/.test(prefix)) {
        result.ignoredEntries += 1;
        continue;
      }

      const prefixPath = join(contentDirectory, prefix);
      if (!(await this.directoryExists(prefixPath))) {
        result.ignoredEntries += 1;
        continue;
      }

      let prefixDirectory: Dir;
      try {
        prefixDirectory = await opendir(prefixPath);
      } catch (error) {
        if (this.errorCode(error) === "ENOENT") {
          result.ignoredEntries += 1;
          continue;
        }
        throw error;
      }

      for await (const objectEntry of prefixDirectory) {
        if (result.scannedEntries >= maxEntries) {
          result.hasMore = true;
          break outer;
        }
        result.scannedEntries += 1;

        const digest = objectEntry.name;
        if (!objectEntry.isFile() || !/^[a-f0-9]{64}$/.test(digest) || !digest.startsWith(prefix)) {
          result.ignoredEntries += 1;
          continue;
        }

        const objectPath = join(prefixPath, digest);
        let file: Stats;
        try {
          file = await lstat(objectPath);
        } catch (error) {
          if (this.errorCode(error) === "ENOENT") {
            result.ignoredEntries += 1;
            continue;
          }
          throw error;
        }
        if (!file.isFile() || file.isSymbolicLink()) {
          result.ignoredEntries += 1;
          continue;
        }

        if (result.objects.length >= limit) {
          result.hasMore = true;
          break outer;
        }

        result.objects.push({
          storageKey: `sha256/${prefix}/${digest}`,
          sha256: digest,
          byteSize: file.size,
        });
      }
    }

    return result;
  }

  async getObjectInfo(storageKey: string): Promise<{ byteSize: number } | null> {
    const objectPath = this.pathForStorageKey(storageKey);
    const prefixPath = dirname(objectPath);
    const contentDirectory = dirname(prefixPath);

    if (!(await this.directoryExists(this.objectsDirectory))) return null;
    if (!(await this.directoryExists(contentDirectory))) return null;
    if (!(await this.directoryExists(prefixPath))) return null;

    try {
      const file = await lstat(objectPath);
      if (!file.isFile() || file.isSymbolicLink()) throw new AssetIntegrityError();
      return { byteSize: file.size };
    } catch (error) {
      if (this.errorCode(error) === "ENOENT") return null;
      throw error;
    }
  }

  private getPendingStage(staged: StagedAssetObject): PendingAssetStage {
    const pending = this.pendingStages.get(staged.stageId);
    if (
      !pending ||
      pending.storageKey !== staged.storageKey ||
      pending.sha256 !== staged.sha256 ||
      pending.byteSize !== staged.byteSize
    ) {
      throw new AssetIntegrityError();
    }
    return pending;
  }

  private async ensureDirectory(directoryPath: string): Promise<void> {
    await mkdir(directoryPath, { recursive: true, mode: 0o700 });
    if (!(await this.directoryExists(directoryPath))) throw new AssetIntegrityError();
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

  private async directoryExists(directoryPath: string): Promise<boolean> {
    try {
      const directory = await lstat(directoryPath);
      if (!directory.isDirectory() || directory.isSymbolicLink()) throw new AssetIntegrityError();
      return true;
    } catch (error) {
      if (this.errorCode(error) === "ENOENT") return false;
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
