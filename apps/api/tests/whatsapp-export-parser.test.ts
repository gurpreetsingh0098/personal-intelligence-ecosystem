import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { parseWhatsAppExportBuffer } from "../src/services/whatsapp-export-parser.js";

async function fixture(name: string): Promise<Buffer> {
  return readFile(new URL(`./fixtures/whatsapp-export/${name}`, import.meta.url));
}

describe("WhatsApp text export parser", () => {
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
    const text = [
      "31/12/2025, 10:00 - Ada: Save this https://example.com/item",
      "31/12/2025, 10:00 - Ada: Save this https://example.com/item",
    ].join("\n");
    const parsed = await parseWhatsAppExportBuffer(Buffer.from(text, "utf8"), "export.txt");
    expect(parsed.messages).toHaveLength(2);
    expect(parsed.messages[0]?.sequence).toBe(0);
    expect(parsed.messages[1]?.sequence).toBe(1);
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
});
