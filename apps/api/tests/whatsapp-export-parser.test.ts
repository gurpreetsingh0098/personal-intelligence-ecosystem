import { readFile } from "node:fs/promises";
import { performance } from "node:perf_hooks";
import { deflateRawSync } from "node:zlib";
import { describe, expect, it, vi } from "vitest";
import { parseWhatsAppExportBuffer, WHATSAPP_IMPORT_LIMITS } from "../src/services/whatsapp-export-parser.js";

async function fixture(name: string): Promise<Buffer> {
  return readFile(new URL(`./fixtures/whatsapp-export/${name}`, import.meta.url));
}

interface ZipFixtureEntry {
  filename: string;
  uncompressedData?: Buffer;
  compressedData?: Buffer;
  compressionMethod?: number;
  declaredCompressedSize?: number;
  declaredUncompressedSize?: number;
}

const crc32Table = Uint32Array.from({ length: 256 }, (_, value) => {
  let checksum = value;
  for (let bit = 0; bit < 8; bit += 1) {
    checksum = (checksum & 1) === 1 ? (checksum >>> 1) ^ 0xedb88320 : checksum >>> 1;
  }
  return checksum >>> 0;
});

function crc32(value: Buffer): number {
  let checksum = 0xffffffff;
  for (const byte of value) {
    const tableIndex = (checksum ^ byte) & 0xff;
    checksum = (checksum >>> 8) ^ (crc32Table[tableIndex] ?? 0);
  }
  return (checksum ^ 0xffffffff) >>> 0;
}

// Builds small, deterministic ZIP metadata fixtures, including deliberately hostile
// size/compression declarations. Data streams are valid whenever a test reads them.
function createZipFixture(entries: readonly ZipFixtureEntry[]): Buffer {
  const localRecords: Buffer[] = [];
  const centralRecords: Buffer[] = [];
  let localOffset = 0;

  for (const entry of entries) {
    const filename = Buffer.from(entry.filename, "utf8");
    const uncompressedData = entry.uncompressedData ?? Buffer.alloc(0);
    const compressedData = entry.compressedData ?? uncompressedData;
    const compressionMethod = entry.compressionMethod ?? 0;
    const checksum = crc32(uncompressedData);
    const compressedSize = entry.declaredCompressedSize ?? compressedData.length;
    const uncompressedSize = entry.declaredUncompressedSize ?? uncompressedData.length;

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0, 6);
    localHeader.writeUInt16LE(compressionMethod, 8);
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0, 12);
    localHeader.writeUInt32LE(checksum, 14);
    localHeader.writeUInt32LE(compressedSize, 18);
    localHeader.writeUInt32LE(uncompressedSize, 22);
    localHeader.writeUInt16LE(filename.length, 26);
    localHeader.writeUInt16LE(0, 28);
    const localRecord = Buffer.concat([localHeader, filename, compressedData]);
    localRecords.push(localRecord);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(0x0314, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0, 8);
    centralHeader.writeUInt16LE(compressionMethod, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0, 14);
    centralHeader.writeUInt32LE(checksum, 16);
    centralHeader.writeUInt32LE(compressedSize, 20);
    centralHeader.writeUInt32LE(uncompressedSize, 24);
    centralHeader.writeUInt16LE(filename.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(localOffset, 42);
    centralRecords.push(Buffer.concat([centralHeader, filename]));
    localOffset += localRecord.length;
  }

  const centralDirectory = Buffer.concat(centralRecords);
  const endOfCentralDirectory = Buffer.alloc(22);
  endOfCentralDirectory.writeUInt32LE(0x06054b50, 0);
  endOfCentralDirectory.writeUInt16LE(0, 4);
  endOfCentralDirectory.writeUInt16LE(0, 6);
  endOfCentralDirectory.writeUInt16LE(entries.length, 8);
  endOfCentralDirectory.writeUInt16LE(entries.length, 10);
  endOfCentralDirectory.writeUInt32LE(centralDirectory.length, 12);
  endOfCentralDirectory.writeUInt32LE(localOffset, 16);
  endOfCentralDirectory.writeUInt16LE(0, 20);

  return Buffer.concat([...localRecords, centralDirectory, endOfCentralDirectory]);
}

describe("WhatsApp text export parser", () => {
  it("rejects empty input and non-message text exports explicitly", async () => {
    await expect(parseWhatsAppExportBuffer(Buffer.alloc(0), "empty.txt")).rejects.toMatchObject({
      code: "EXPORT_EMPTY",
    });
    await expect(
      parseWhatsAppExportBuffer(
        Buffer.from("WhatsApp export with no timestamped messages.\n", "utf8"),
        "empty.txt",
      ),
    ).rejects.toMatchObject({
      code: "EXPORT_EMPTY",
    });
  });

  it("parses Android exports without losing message and placeholder details", async () => {
    const parsed = await parseWhatsAppExportBuffer(
      await fixture("android-export.txt"),
      "WhatsApp Chat with Product Team.txt",
    );

    expect(parsed.conversationLabel).toBe("Product Team");
    expect(parsed.messages).toHaveLength(8);
    expect(parsed.messages.map((message) => message.sequence)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(parsed.messages[0]).toMatchObject({
      rawTimestamp: "12/31/2025, 9:41 PM",
      sourceMessageAt: "2025-12-31T21:41:00",
      senderLabel: "Asha",
      rawText: "Happy New Year 🎉",
    });
    expect(parsed.messages[1]?.rawText).toBe("First line\nSecond line keeps its colon: and emoji 🧵");
    expect(parsed.messages[2]?.links.map((link) => link.url)).toEqual([
      "https://example.com/one",
      "https://example.com/two",
    ]);
    expect(parsed.messages[3]?.attachmentReferences).toEqual(["img-20251231-wa0001.jpg"]);
    expect(parsed.messages[4]?.rawText).toBe("This message was deleted");
    expect(parsed.messages[5]?.rawText).toBe("The corrected text <This message was edited>");
    expect(parsed.messages[6]?.sourceMessageAt).toBe("2026-01-01T00:02:00");
    expect(parsed.messages[7]?.sourceMessageAt).toBe("2026-01-01T12:05:00");
    expect(parsed.messages[7]?.messageType).toBe("system");
    expect(parsed.urlCount).toBe(2);
    expect(parsed.warnings).toEqual([{ code: "MISSING_ATTACHMENT", count: 1 }]);
  });

  it("parses iOS exports with direction marks while preserving the original body", async () => {
    const parsed = await parseWhatsAppExportBuffer(await fixture("ios-export.txt"), "_chat.txt");

    expect(parsed.messages).toHaveLength(4);
    expect(parsed.messages.map((message) => message.sequence)).toEqual([0, 1, 2, 3]);
    expect(parsed.messages[0]).toMatchObject({
      rawTimestamp: "31/12/2025, 21:41:05",
      sourceMessageAt: "2025-12-31T21:41:05",
      timestampConfidence: "unambiguous-local",
      senderLabel: "Zoë 🧑🏽‍🎨",
      rawText: "Café design handoff — ready ✨",
    });
    expect(parsed.messages[1]?.rawText).toBe("First line\nSecond line remains in this message.");
    expect(parsed.messages[2]?.rawText).toContain("\u200e<attached:");
    expect(parsed.messages[2]?.attachmentReferences).toEqual(["00000012-photo-2025-12-31-21-43-07.jpg"]);
    expect(parsed.messages[3]?.messageType).toBe("system");
    expect(parsed.messages[3]?.rawText).toContain("end-to-end encrypted");
  });

  it("preserves multiline text, original order, links, and locale ambiguity", async () => {
    const text = [
      "12/07/2026, 10:02 - Alex: First https://example.com/a, then https://example.com/b.",
      "31/12/2025, 10:15:30 PM - Bea: First line",
      "second line with emoji 🚀",
      "[31/12/25, 11:30 PM] Chris: https://example.org/path_(with_parentheses).",
      "31/13/2025, 10:00 - System message without sender colon",
    ].join("\r\n");

    const parsed = await parseWhatsAppExportBuffer(Buffer.from(text, "utf8"), "WhatsApp Chat with Team.txt");
    expect(parsed.conversationLabel).toBe("Team");
    expect(parsed.messages).toHaveLength(4);
    expect(parsed.messages[0]?.timestampConfidence).toBe("ambiguous");
    expect(parsed.messages[0]?.sourceMessageAt).toBeNull();
    expect(parsed.messages[0]?.links.map((link) => link.url)).toEqual([
      "https://example.com/a",
      "https://example.com/b",
    ]);
    expect(parsed.messages[1]?.sourceMessageAt).toBe("2025-12-31T22:15:30");
    expect(parsed.messages[1]?.rawText).toBe("First line\nsecond line with emoji 🚀");
    expect(parsed.messages[2]?.sourceMessageAt).toBe("2025-12-31T23:30:00");
    expect(parsed.messages[2]?.links[0]?.url).toBe("https://example.org/path_(with_parentheses)");
    expect(parsed.messages[3]?.messageType).toBe("system");
    expect(parsed.messages[3]?.timestampConfidence).toBe("invalid");
    expect(parsed.urlCount).toBe(3);
    expect(parsed.warnings).toContainEqual({ code: "AMBIGUOUS_TIMESTAMP", count: 1 });
    expect(parsed.warnings).toContainEqual({ code: "INVALID_TIMESTAMP", count: 1 });
  });

  it("retains identical repeated messages as distinct ordered records", async () => {
    const text = `${[
      "31/12/2025, 10:00 - Ada: Save this https://example.com/item",
      "31/12/2025, 10:00 - Ada: Save this https://example.com/item",
    ].join("\n")}\n`;
    const parsed = await parseWhatsAppExportBuffer(Buffer.from(text, "utf8"), "export.txt");
    expect(parsed.messages).toHaveLength(2);
    expect(parsed.messages[0]?.sequence).toBe(0);
    expect(parsed.messages[1]?.sequence).toBe(1);
    expect(parsed.messages[0]?.rawText).toBe("Save this https://example.com/item");
    expect(parsed.messages[1]?.rawText).toBe(parsed.messages[0]?.rawText);
    expect(parsed.messages[0]?.fingerprint).not.toBe(parsed.messages[1]?.fingerprint);
    expect(parsed.duplicateMessageCount).toBe(1);
  });

  it("reports missing attachment references without guessing a match", async () => {
    const text = "31/12/2025, 10:00 - Ada: Invoice.pdf (file attached)";
    const parsed = await parseWhatsAppExportBuffer(Buffer.from(text, "utf8"), "export.txt");
    expect(parsed.messages[0]?.attachmentReferences).toEqual(["invoice.pdf"]);
    expect(parsed.attachments).toHaveLength(0);
    expect(parsed.warnings).toContainEqual({ code: "MISSING_ATTACHMENT", count: 1 });
  });

  it("ignores javascript and credential-bearing URLs while retaining raw message text", async () => {
    const parsed = await parseWhatsAppExportBuffer(
      Buffer.from(
        "31/12/2025, 10:00 - Ada: javascript:alert(1) https://user:secret@example.com/private https://example.com/good",
        "utf8",
      ),
      "export.txt",
    );
    expect(parsed.messages[0]?.links.map((link) => link.url)).toEqual(["https://example.com/good"]);
    expect(parsed.messages[0]?.rawText).toContain("javascript:alert(1)");
  });
});

describe("WhatsApp ZIP export parser", () => {
  it("parses one chat text file and returns inert attachments with explicit associations", async () => {
    const parsed = await parseWhatsAppExportBuffer(await fixture("valid-export.zip"), "export.zip");
    expect(parsed.format).toBe("zip");
    expect(parsed.conversationLabel).toBe("Product Team");
    expect(parsed.messages).toHaveLength(3);
    expect(parsed.urlCount).toBe(2);
    expect(parsed.attachments).toHaveLength(2);
    const image = parsed.attachments.find((attachment) => attachment.filename.endsWith(".jpg"));
    expect(image?.association).toBe("matched");
    expect(image?.matchedMessageSequence).toBe(1);
    expect(image?.bytes.subarray(0, 3).toString("hex")).toBe("ffd8ff");
    const voice = parsed.attachments.find((attachment) => attachment.filename === "voice-note.unknown");
    expect(voice?.association).toBe("unmatched");
    expect(voice?.matchedMessageSequence).toBeNull();
    expect(parsed.warnings).not.toContainEqual({ code: "MISSING_ATTACHMENT", count: 1 });
  });

  it("rejects traversal paths before extracting or publishing any file", async () => {
    await expect(
      parseWhatsAppExportBuffer(await fixture("path-traversal.zip"), "export.zip"),
    ).rejects.toMatchObject({ code: "ZIP_UNSAFE_PATH" });
  });

  it("rejects symbolic links", async () => {
    await expect(parseWhatsAppExportBuffer(await fixture("symlink.zip"), "export.zip")).rejects.toMatchObject(
      { code: "ZIP_SYMLINK" },
    );
  });

  it("rejects a non-archive named with a .zip extension", async () => {
    await expect(parseWhatsAppExportBuffer(Buffer.from("not a zip"), "export.zip")).rejects.toMatchObject({
      code: "ZIP_INVALID",
    });
  });

  it("rejects invalid UTF-8 input", async () => {
    await expect(
      parseWhatsAppExportBuffer(Buffer.from([0xff, 0xfe, 0xfd]), "export.txt"),
    ).rejects.toMatchObject({ code: "EXPORT_ENCODING_INVALID" });
  });

  it("rejects absolute and malformed ZIP entry names", async () => {
    await Promise.all(
      ["/absolute.bin", "bad\u0000name.bin"].map(async (filename) => {
        const archive = createZipFixture([{ filename, uncompressedData: Buffer.from("x") }]);
        await expect(parseWhatsAppExportBuffer(archive, "export.zip")).rejects.toMatchObject({
          code: "ZIP_UNSAFE_PATH",
        });
      }),
    );
  });

  it("rejects case-insensitive duplicate entry paths", async () => {
    const archive = createZipFixture([
      { filename: "Chat.txt", uncompressedData: Buffer.from("31/12/2025, 10:00 - Ada: hello") },
      { filename: "chat.TXT", uncompressedData: Buffer.from("31/12/2025, 10:01 - Ada: duplicate") },
    ]);
    await expect(parseWhatsAppExportBuffer(archive, "export.zip")).rejects.toMatchObject({
      code: "ZIP_DUPLICATE_PATH",
    });
  });

  it("rejects unsupported ZIP compression methods", async () => {
    const archive = createZipFixture([
      {
        filename: "chat.txt",
        uncompressedData: Buffer.from("31/12/2025, 10:00 - Ada: hello"),
        compressionMethod: 12,
      },
    ]);
    await expect(parseWhatsAppExportBuffer(archive, "export.zip")).rejects.toMatchObject({
      code: "ZIP_COMPRESSION_UNSUPPORTED",
    });
  });

  it("rejects an oversized entry before opening its data stream", async () => {
    const archive = createZipFixture([
      {
        filename: "oversized.bin",
        compressedData: Buffer.from([0]),
        declaredCompressedSize: 1,
        declaredUncompressedSize: WHATSAPP_IMPORT_LIMITS.entryBytes + 1,
        compressionMethod: 8,
      },
    ]);
    await expect(parseWhatsAppExportBuffer(archive, "export.zip")).rejects.toMatchObject({
      code: "ZIP_ENTRY_TOO_LARGE",
    });
  });

  it("rejects an excessive ZIP compression ratio before opening its data stream", async () => {
    const archive = createZipFixture([
      {
        filename: "compressed.bin",
        uncompressedData: Buffer.alloc(1_001, 0x41),
        compressedData: Buffer.from([0]),
        declaredCompressedSize: 1,
        declaredUncompressedSize: 1_001,
        compressionMethod: 8,
      },
    ]);
    await expect(parseWhatsAppExportBuffer(archive, "export.zip")).rejects.toMatchObject({
      code: "ZIP_COMPRESSION_RATIO",
    });
  });

  it("rejects excessive aggregate expansion while keeping each entry within its limit", async () => {
    const pattern = Buffer.alloc(24 * 1024);
    let state = 0x12345678;
    for (let index = 0; index < pattern.length; index += 1) {
      state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
      pattern[index] = state >>> 24;
    }
    const uncompressedData = Buffer.alloc(13 * 1024 * 1024);
    for (let offset = 0; offset < uncompressedData.length; offset += pattern.length) {
      pattern.copy(uncompressedData, offset, 0, Math.min(pattern.length, uncompressedData.length - offset));
    }
    const compressedData = deflateRawSync(uncompressedData);
    expect(uncompressedData.length / compressedData.length).toBeLessThanOrEqual(
      WHATSAPP_IMPORT_LIMITS.compressionRatio,
    );
    const entries = Array.from({ length: 5 }, (_, index) => ({
      filename: `media-${index}.bin`,
      uncompressedData,
      compressedData,
      compressionMethod: 8,
    }));
    const archive = createZipFixture(entries);
    expect(archive.length).toBeLessThan(WHATSAPP_IMPORT_LIMITS.archiveBytes);
    await expect(parseWhatsAppExportBuffer(archive, "export.zip")).rejects.toMatchObject({
      code: "ZIP_EXPANDED_LIMIT",
    });
  });

  it("rejects archives that exceed the entry-count limit", async () => {
    const entries = Array.from({ length: WHATSAPP_IMPORT_LIMITS.entries + 1 }, (_, index) => ({
      filename: `directory-${index.toString().padStart(3, "0")}/`,
    }));
    const archive = createZipFixture(entries);
    await expect(parseWhatsAppExportBuffer(archive, "export.zip")).rejects.toMatchObject({
      code: "ZIP_ENTRY_LIMIT",
    });
  });

  it("rejects entry paths deeper than the configured nesting limit", async () => {
    const directories = Array.from(
      { length: WHATSAPP_IMPORT_LIMITS.archiveNestingDepth },
      (_, index) => `folder-${index}`,
    );
    const archive = createZipFixture([
      {
        filename: [...directories, "media.bin"].join("/"),
        uncompressedData: Buffer.from("x"),
      },
    ]);
    await expect(parseWhatsAppExportBuffer(archive, "export.zip")).rejects.toMatchObject({
      code: "ZIP_UNSAFE_PATH",
    });
  });

  it("rejects ZIP processing that exceeds its monotonic time budget", async () => {
    const archive = createZipFixture([
      {
        filename: "chat.txt",
        uncompressedData: Buffer.from("31/12/2025, 10:00 - Ada: hello"),
      },
    ]);
    let elapsed = 0;
    const clock = vi.spyOn(performance, "now").mockImplementation(() => {
      elapsed += WHATSAPP_IMPORT_LIMITS.archiveProcessingMilliseconds + 1;
      return elapsed;
    });
    try {
      await expect(parseWhatsAppExportBuffer(archive, "export.zip")).rejects.toMatchObject({
        code: "ZIP_TIMEOUT",
      });
    } finally {
      clock.mockRestore();
    }
  });
});
