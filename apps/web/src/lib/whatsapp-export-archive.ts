import { zipSync } from "fflate";

export const WHATSAPP_UPLOAD_LIMITS = {
  archiveBytes: 32 * 1024 * 1024,
  textBytes: 8 * 1024 * 1024,
  attachmentBytes: 16 * 1024 * 1024,
  entries: 500,
  filenameCharacters: 255,
} as const;

const FIXED_ZIP_DATE = new Date("1980-01-01T00:00:00.000Z");
const WINDOWS_RESERVED_NAME = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$/i;

function hasExtension(file: File, extension: string): boolean {
  return file.name.toLocaleLowerCase("en-US").endsWith(extension);
}

function normalizedEntryName(file: File): string {
  const filename = file.name.normalize("NFC");
  const unsafeCharacter = Array.from(filename).some((character) => {
    const codePoint = character.codePointAt(0) ?? 0;
    return (
      character === "/" ||
      character === "\\" ||
      character === ":" ||
      codePoint <= 0x1f ||
      (codePoint >= 0x7f && codePoint <= 0x9f)
    );
  });
  if (
    !filename ||
    filename.length > WHATSAPP_UPLOAD_LIMITS.filenameCharacters ||
    filename === "." ||
    filename === ".." ||
    filename.endsWith(".") ||
    filename.endsWith(" ") ||
    unsafeCharacter ||
    WINDOWS_RESERVED_NAME.test(filename)
  ) {
    throw new Error(`The filename "${file.name}" is not safe to include in a WhatsApp export.`);
  }
  return filename;
}

/**
 * Keep the server upload contract unchanged: one supplied .txt/.zip is passed
 * through; a .txt plus separately supplied files is bundled locally into a
 * standard ZIP. The server always revalidates generated archives with yauzl.
 */
export async function prepareWhatsAppUploadFile(files: readonly File[]): Promise<File> {
  if (files.length === 0) {
    throw new Error("Choose a WhatsApp .zip export or one .txt export with optional media files.");
  }
  if (files.length > WHATSAPP_UPLOAD_LIMITS.entries) {
    throw new Error(`Choose no more than ${WHATSAPP_UPLOAD_LIMITS.entries} files for one import.`);
  }

  if (files.length === 1) {
    const file = files[0];
    if (!file) throw new Error("The selected file is unavailable.");
    normalizedEntryName(file);
    if (hasExtension(file, ".zip")) {
      if (file.size > WHATSAPP_UPLOAD_LIMITS.archiveBytes) {
        throw new Error("This export is larger than the 32 MB upload limit.");
      }
      return file;
    }
    if (hasExtension(file, ".txt")) {
      if (file.size > WHATSAPP_UPLOAD_LIMITS.textBytes) {
        throw new Error("The WhatsApp text export is larger than the 8 MB text limit.");
      }
      return file;
    }
  }

  if (files.some((file) => hasExtension(file, ".zip"))) {
    throw new Error("Choose one .zip archive by itself, or one .txt with separate media files.");
  }

  const textFiles = files.filter((file) => hasExtension(file, ".txt"));
  if (textFiles.length !== 1) {
    throw new Error("Choose exactly one WhatsApp .txt export, plus any separately supplied media files.");
  }
  const chatFile = textFiles[0];
  if (!chatFile) throw new Error("The WhatsApp text export is unavailable.");
  if (chatFile.size > WHATSAPP_UPLOAD_LIMITS.textBytes) {
    throw new Error("The WhatsApp text export is larger than the 8 MB text limit.");
  }

  let totalBytes = 0;
  const entries: Record<string, Uint8Array> = Object.create(null) as Record<string, Uint8Array>;
  const seenNames = new Set<string>();
  for (const file of files) {
    const filename = normalizedEntryName(file);
    const collisionKey = filename.toLocaleLowerCase("en-US");
    if (seenNames.has(collisionKey)) {
      throw new Error("Two selected files have the same name; rename them before importing.");
    }
    seenNames.add(collisionKey);
    if (file !== chatFile && file.size > WHATSAPP_UPLOAD_LIMITS.attachmentBytes) {
      throw new Error(`The attachment "${file.name}" is larger than the 16 MB per-file limit.`);
    }
    totalBytes += file.size;
    if (totalBytes > WHATSAPP_UPLOAD_LIMITS.archiveBytes) {
      throw new Error("The selected files exceed the 32 MB total upload limit.");
    }
    entries[filename] = new Uint8Array(await file.arrayBuffer());
  }

  const archive = zipSync(entries, {
    level: 0,
    mtime: FIXED_ZIP_DATE,
  });
  if (archive.byteLength > WHATSAPP_UPLOAD_LIMITS.archiveBytes) {
    throw new Error("The packaged WhatsApp export is larger than the 32 MB upload limit.");
  }

  const archiveBuffer = archive.buffer.slice(
    archive.byteOffset,
    archive.byteOffset + archive.byteLength,
  ) as ArrayBuffer;
  return new File([archiveBuffer], "WhatsApp-export.zip", {
    type: "application/zip",
    lastModified: FIXED_ZIP_DATE.getTime(),
  });
}
