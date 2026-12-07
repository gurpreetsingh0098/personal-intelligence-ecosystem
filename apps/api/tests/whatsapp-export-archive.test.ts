import { File } from "node:buffer";
import { describe, expect, it } from "vitest";
import { parseWhatsAppExportBuffer } from "../src/services/whatsapp-export-parser.js";
import {
  prepareWhatsAppUploadFile,
  WHATSAPP_UPLOAD_LIMITS,
} from "../../web/src/lib/whatsapp-export-archive.js";

describe("browser-side WhatsApp archive preparation", () => {
  it("bundles one text export and separately supplied media into a server-readable ZIP", async () => {
    const chat = new File(
      [
        "12/31/2025, 9:43 PM - Asha: Design handoff <attached: IMG-20251231-WA0001.jpg>\n",
      ],
      "WhatsApp Chat with Design Team.txt",
      { type: "text/plain" },
    );
    const mediaBytes = Uint8Array.from([0xff, 0xd8, 0xff, 0x00, 0x11, 0x22, 0x33, 0x44]);
    const media = new File([mediaBytes], "IMG-20251231-WA0001.jpg", { type: "image/jpeg" });

    const upload = await prepareWhatsAppUploadFile([chat, media]);
    expect(upload.name).toBe("WhatsApp-export.zip");
    expect(upload.type).toBe("application/zip");
    expect(upload.size).toBeLessThan(WHATSAPP_UPLOAD_LIMITS.archiveBytes);
    const parsed = await parseWhatsAppExportBuffer(Buffer.from(await upload.arrayBuffer()), upload.name);

    expect(parsed).toMatchObject({
      format: "zip",
      conversationLabel: "Design Team",
      messages: [{ rawText: "Design handoff <attached: IMG-20251231-WA0001.jpg>" }],
      attachments: [
        {
          filename: "IMG-20251231-WA0001.jpg",
          association: "matched",
          matchedMessageSequence: 0,
          byteSize: mediaBytes.length,
        },
      ],
    });
    expect(parsed.attachments[0]?.bytes).toEqual(Buffer.from(mediaBytes));
  });

  it("passes through one .txt or .zip without repackaging it", async () => {
    const text = new File(["31/12/2025, 10:00 - Ada: hello\n"], "chat.txt", { type: "text/plain" });
    const zip = new File([new Uint8Array([0x50, 0x4b, 0x03, 0x04])], "chat.zip", {
      type: "application/zip",
    });

    await expect(prepareWhatsAppUploadFile([text])).resolves.toBe(text);
    await expect(prepareWhatsAppUploadFile([zip])).resolves.toBe(zip);
  });

  it("rejects multiple chat text files and case-insensitive attachment name collisions", async () => {
    const firstChat = new File(["31/12/2025, 10:00 - Ada: hello\n"], "chat.txt");
    const secondChat = new File(["31/12/2025, 10:01 - Ada: again\n"], "other.TXT");
    await expect(prepareWhatsAppUploadFile([firstChat, secondChat])).rejects.toThrow(
      "exactly one WhatsApp .txt",
    );

    const upper = new File(["a"], "Photo.JPG");
    const lower = new File(["b"], "photo.jpg");
    await expect(prepareWhatsAppUploadFile([firstChat, upper, lower])).rejects.toThrow("same name");
  });

  it("rejects unsafe names and oversized attachments before creating an archive", async () => {
    const chat = new File(["31/12/2025, 10:00 - Ada: hello\n"], "chat.txt");
    const unsafe = new File(["x"], "../photo.jpg");
    await expect(prepareWhatsAppUploadFile([chat, unsafe])).rejects.toThrow("not safe");

    const oversized = new File(
      [new Uint8Array(WHATSAPP_UPLOAD_LIMITS.attachmentBytes + 1)],
      "large.bin",
    );
    await expect(prepareWhatsAppUploadFile([chat, oversized])).rejects.toThrow("16 MB");
  });

  it("rejects a ZIP combined with a separate text export", async () => {
    const chat = new File(["31/12/2025, 10:00 - Ada: hello\n"], "chat.txt");
    const zip = new File([new Uint8Array([0x50, 0x4b, 0x03, 0x04])], "existing.zip");
    await expect(prepareWhatsAppUploadFile([chat, zip])).rejects.toThrow("one .zip archive by itself");
  });

  it("rejects more than the archive entry limit", async () => {
    const files = [
      new File(["31/12/2025, 10:00 - Ada: hello\n"], "chat.txt"),
      ...Array.from({ length: WHATSAPP_UPLOAD_LIMITS.entries }, (_, index) => new File([], `media-${index}.bin`)),
    ];
    await expect(prepareWhatsAppUploadFile(files)).rejects.toThrow("no more than 500 files");
  });
});
