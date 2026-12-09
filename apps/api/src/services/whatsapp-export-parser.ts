import { createHash } from "node:crypto";
import { performance } from "node:perf_hooks";
import * as yauzl from "yauzl";
import type { Entry, ZipFile } from "yauzl";

export const WHATSAPP_IMPORT_LIMITS = {
  archiveBytes: 32 * 1024 * 1024,
  textBytes: 8 * 1024 * 1024,
  entryBytes: 16 * 1024 * 1024,
  expandedBytes: 64 * 1024 * 1024,
  entries: 500,
  compressionRatio: 1_000,
  filenameCharacters: 1_024,
  archiveNestingDepth: 16,
  archiveProcessingMilliseconds: 15_000,
} as const;

export type MessageTimestampConfidence = "unambiguous-local" | "ambiguous" | "invalid" | "unknown";
export type AttachmentAssociation = "matched" | "ambiguous" | "unmatched";

export interface WhatsAppImportLink {
  position: number;
  url: string;
  textOffset: number;
}

export interface ParsedWhatsAppMessage {
  sequence: number;
  rawTimestamp: string | null;
  sourceMessageAt: string | null;
  timestampConfidence: MessageTimestampConfidence;
  senderLabel: string | null;
  messageType: "user" | "system";
  rawText: string;
  fingerprint: string;
  links: WhatsAppImportLink[];
  attachmentReferences: string[];
}

export interface ParsedWhatsAppAttachment {
  archivePath: string;
  filename: string;
  byteSize: number;
  sha256: string;
  bytes: Buffer;
  association: AttachmentAssociation;
  matchedMessageSequence: number | null;
  candidateMessageSequences: number[];
}

export interface WhatsAppImportWarning {
  code:
    | "UNPARSED_PREFIX"
    | "AMBIGUOUS_TIMESTAMP"
    | "INVALID_TIMESTAMP"
    | "MISSING_ATTACHMENT"
    | "AMBIGUOUS_ATTACHMENT";
  count: number;
}

export interface ParsedWhatsAppExport {
  format: "text" | "zip";
  sourceSha256: string;
  sourceByteSize: number;
  conversationLabel: string | null;
  rawExportText: string;
  messages: ParsedWhatsAppMessage[];
  attachments: ParsedWhatsAppAttachment[];
  urlCount: number;
  duplicateMessageCount: number;
  warnings: WhatsAppImportWarning[];
}

export type WhatsAppExportParseErrorCode =
  | "EXPORT_TOO_LARGE"
  | "EXPORT_EMPTY"
  | "EXPORT_ENCODING_INVALID"
  | "ZIP_INVALID"
  | "ZIP_ENTRY_LIMIT"
  | "ZIP_ENTRY_TOO_LARGE"
  | "ZIP_EXPANDED_LIMIT"
  | "ZIP_COMPRESSION_RATIO"
  | "ZIP_ENCRYPTED"
  | "ZIP_COMPRESSION_UNSUPPORTED"
  | "ZIP_UNSAFE_PATH"
  | "ZIP_SYMLINK"
  | "ZIP_DUPLICATE_PATH"
  | "ZIP_TIMEOUT"
  | "ZIP_TEXT_NOT_FOUND"
  | "ZIP_MULTIPLE_TEXT_FILES"
  | "TEXT_TOO_LARGE";

export class WhatsAppExportParseError extends Error {
  constructor(
    readonly code: WhatsAppExportParseErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "WhatsAppExportParseError";
  }
}

interface TimestampResult {
  value: string | null;
  confidence: MessageTimestampConfidence;
}

interface MessageHeader {
  rawTimestamp: string;
  rest: string;
  timestamp: TimestampResult;
}

interface ZipAttachment {
  archivePath: string;
  filename: string;
  bytes: Buffer;
  sha256: string;
}

interface ArchiveContents {
  text: Buffer;
  textFilename: string;
  attachments: ZipAttachment[];
}

const BRACKETED_HEADER =
  /^\[(\d{1,4}[./-]\d{1,2}[./-]\d{2,4}),\s*(\d{1,2}:\d{2}(?::\d{2})?(?:\s*[AP]M)?)\]\s?(.*)$/i;
const DASH_HEADER =
  /^(\d{1,4}[./-]\d{1,2}[./-]\d{2,4}),\s*(\d{1,2}:\d{2}(?::\d{2})?(?:\s*[AP]M)?)\s+-\s+(.*)$/i;
const URL_PATTERN = /https?:\/\/[^\s<>"']+/giu;
const ATTACHED_TAG_PATTERN = /<attached:\s*([^>\r\n]+)>/giu;
const FILE_ATTACHED_PATTERN =
  /([A-Za-z0-9][A-Za-z0-9._ -]{0,240}\.[A-Za-z0-9]{1,12})\s+\((?:file|image|video|audio|sticker)\s+attached\)/giu;

function sha256(value: Buffer | string): string {
  return createHash("sha256").update(value).digest("hex");
}

function decodeUtf8(bytes: Buffer): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes).replace(/^\uFEFF/, "");
  } catch {
    throw new WhatsAppExportParseError("EXPORT_ENCODING_INVALID", "The export must be valid UTF-8 text.");
  }
}

function twoDigitYear(value: number): number {
  return value < 100 ? 2000 + value : value;
}

function parseTimestamp(datePart: string, timePart: string): TimestampResult {
  const dateMatch = /^(\d{1,4})[./-](\d{1,2})[./-](\d{2,4})$/.exec(datePart);
  const normalizedTime = timePart.replace(/[\u00a0\u202f]/g, " ").trim();
  const timeMatch = /^(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*([AP])M)?$/i.exec(normalizedTime);
  if (!dateMatch || !timeMatch) return { value: null, confidence: "invalid" };

  const partA = Number(dateMatch[1]);
  const partB = Number(dateMatch[2]);
  const partC = Number(dateMatch[3]);
  let year: number;
  let month: number;
  let day: number;

  if (String(dateMatch[1]).length === 4) {
    year = partA;
    month = partB;
    day = partC;
  } else {
    year = twoDigitYear(partC);
    if (partA > 12 && partB <= 12) {
      day = partA;
      month = partB;
    } else if (partB > 12 && partA <= 12) {
      month = partA;
      day = partB;
    } else if (partA < 1 || partB < 1 || (partA > 12 && partB > 12)) {
      return { value: null, confidence: "invalid" };
    } else if (partA === partB) {
      month = partA;
      day = partB;
    } else {
      return { value: null, confidence: "ambiguous" };
    }
  }

  let hour = Number(timeMatch[1]);
  const minute = Number(timeMatch[2]);
  const second = Number(timeMatch[3] ?? "0");
  const meridiem = timeMatch[4]?.toUpperCase();
  if (meridiem) {
    if (hour < 1 || hour > 12) return { value: null, confidence: "invalid" };
    if (meridiem === "A" && hour === 12) hour = 0;
    if (meridiem === "P" && hour !== 12) hour += 12;
  } else if (hour > 23) {
    return { value: null, confidence: "invalid" };
  }

  if (
    year < 2000 ||
    year > 2100 ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31 ||
    minute > 59 ||
    second > 59
  ) {
    return { value: null, confidence: "invalid" };
  }

  const monthValue = String(month).padStart(2, "0");
  const dayValue = String(day).padStart(2, "0");
  const hourValue = String(hour).padStart(2, "0");
  const minuteValue = String(minute).padStart(2, "0");
  const secondValue = String(second).padStart(2, "0");
  const calendar = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
  if (
    calendar.getUTCFullYear() !== year ||
    calendar.getUTCMonth() !== month - 1 ||
    calendar.getUTCDate() !== day
  ) {
    return { value: null, confidence: "invalid" };
  }

  return {
    value: `${year}-${monthValue}-${dayValue}T${hourValue}:${minuteValue}:${secondValue}`,
    confidence: "unambiguous-local",
  };
}

function readHeader(line: string): MessageHeader | null {
  // iOS exports may prefix each header with a left-to-right or right-to-left mark.
  // Remove only the leading marks for header detection; preserve the captured body.
  const headerLine = line.replace(/^[\u200e\u200f]+/u, "");
  const bracketed = BRACKETED_HEADER.exec(headerLine);
  const dashed = bracketed ? null : DASH_HEADER.exec(headerLine);
  const match = bracketed ?? dashed;
  if (!match) return null;
  const datePart = match[1];
  const timePart = match[2];
  const rest = match[3];
  if (!datePart || !timePart || rest === undefined) return null;
  return {
    rawTimestamp: `${datePart}, ${timePart}`,
    rest,
    timestamp: parseTimestamp(datePart, timePart),
  };
}

function splitSender(rest: string): {
  senderLabel: string | null;
  messageType: "user" | "system";
  rawText: string;
} {
  const separator = rest.indexOf(":");
  if (separator > 0 && separator <= 256) {
    const senderLabel = rest
      .slice(0, separator)
      .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu, "")
      .trim();
    if (senderLabel.length > 0) {
      return {
        senderLabel: senderLabel.slice(0, 256),
        messageType: "user",
        rawText: rest.slice(separator + 1).replace(/^ /, ""),
      };
    }
  }
  return { senderLabel: null, messageType: "system", rawText: rest };
}

function trimUrlPunctuation(value: string): string {
  let result = value;
  while (/[.,!?;:،؛。！？…]$/u.test(result)) result = result.slice(0, -1);
  while (result.endsWith(")") && (result.match(/\(/g)?.length ?? 0) < (result.match(/\)/g)?.length ?? 0)) {
    result = result.slice(0, -1);
  }
  while (result.endsWith("]") && (result.match(/\[/g)?.length ?? 0) < (result.match(/\]/g)?.length ?? 0)) {
    result = result.slice(0, -1);
  }
  return result;
}

function extractLinks(rawText: string): WhatsAppImportLink[] {
  const result: WhatsAppImportLink[] = [];
  URL_PATTERN.lastIndex = 0;
  for (const match of rawText.matchAll(URL_PATTERN)) {
    const url = trimUrlPunctuation(match[0]);
    if (!url || url.length > 2_048) continue;
    try {
      const parsed = new URL(url);
      if (
        (parsed.protocol === "http:" || parsed.protocol === "https:") &&
        parsed.username.length === 0 &&
        parsed.password.length === 0
      ) {
        result.push({ position: result.length, url, textOffset: match.index ?? 0 });
      }
    } catch {
      // Leave malformed or non-web URLs in the original message body.
    }
  }
  return result;
}

function normalizeAttachmentReference(filename: string): string {
  return filename.normalize("NFC").replace(/\\/g, "/").split("/").pop()?.toLocaleLowerCase("en-US") ?? "";
}

function extractAttachmentReferences(rawText: string): string[] {
  const refs: string[] = [];
  ATTACHED_TAG_PATTERN.lastIndex = 0;
  FILE_ATTACHED_PATTERN.lastIndex = 0;
  for (const match of rawText.matchAll(ATTACHED_TAG_PATTERN)) {
    const filename = match[1]?.trim();
    if (filename) refs.push(filename);
  }
  for (const match of rawText.matchAll(FILE_ATTACHED_PATTERN)) {
    const filename = match[1]?.trim();
    if (filename) refs.push(filename);
  }
  return [...new Set(refs.map(normalizeAttachmentReference).filter(Boolean))];
}

function conversationLabel(filename: string | undefined): string | null {
  if (!filename) return null;
  const basename = filename.replace(/\\/g, "/").split("/").pop() ?? "";
  const withoutExtension = basename.replace(/\.txt$/i, "");
  const label = withoutExtension.replace(/^WhatsApp Chat with\s+/i, "").trim();
  return label ? Array.from(label).slice(0, 160).join("") : null;
}

function buildMessages(rawText: string): {
  messages: ParsedWhatsAppMessage[];
  duplicateMessageCount: number;
  warnings: WhatsAppImportWarning[];
} {
  // A final line terminator closes the last file line; it is not message-body content.
  const normalizedText = rawText.replace(/\r\n?/g, "\n").replace(/\n$/u, "");
  const messages: ParsedWhatsAppMessage[] = [];
  let preambleLines = 0;
  let current: {
    rawTimestamp: string;
    timestamp: TimestampResult;
    senderLabel: string | null;
    messageType: "user" | "system";
    rawText: string;
  } | null = null;

  const flush = () => {
    if (!current) return;
    const sequence = messages.length;
    const fingerprint = sha256(
      `${sequence}\0${current.rawTimestamp}\0${current.senderLabel ?? ""}\0${current.rawText}`,
    );
    messages.push({
      sequence,
      rawTimestamp: current.rawTimestamp,
      sourceMessageAt: current.timestamp.value,
      timestampConfidence: current.timestamp.confidence,
      senderLabel: current.senderLabel,
      messageType: current.messageType,
      rawText: current.rawText,
      fingerprint,
      links: extractLinks(current.rawText),
      attachmentReferences: extractAttachmentReferences(current.rawText),
    });
    current = null;
  };

  for (const line of normalizedText.split("\n")) {
    const header = readHeader(line);
    if (header) {
      flush();
      const sender = splitSender(header.rest);
      current = {
        rawTimestamp: header.rawTimestamp,
        timestamp: header.timestamp,
        senderLabel: sender.senderLabel,
        messageType: sender.messageType,
        rawText: sender.rawText,
      };
    } else if (current) {
      current.rawText += `\n${line}`;
    } else if (line.length > 0) {
      preambleLines += 1;
    }
  }
  flush();

  const signatures = new Set<string>();
  let duplicateMessageCount = 0;
  for (const message of messages) {
    const signature = `${message.rawTimestamp ?? ""}\0${message.senderLabel ?? ""}\0${message.rawText}`;
    if (signatures.has(signature)) duplicateMessageCount += 1;
    else signatures.add(signature);
  }

  const ambiguous = messages.filter((message) => message.timestampConfidence === "ambiguous").length;
  const invalid = messages.filter((message) => message.timestampConfidence === "invalid").length;
  const warnings: WhatsAppImportWarning[] = [];
  if (preambleLines > 0) warnings.push({ code: "UNPARSED_PREFIX", count: preambleLines });
  if (ambiguous > 0) warnings.push({ code: "AMBIGUOUS_TIMESTAMP", count: ambiguous });
  if (invalid > 0) warnings.push({ code: "INVALID_TIMESTAMP", count: invalid });
  return { messages, duplicateMessageCount, warnings };
}

function validateArchivePath(filename: string): string {
  const libraryValidation = yauzl.validateFileName(filename);
  const normalized = filename.normalize("NFC");
  const isDirectory = normalized.endsWith("/");
  const segments = normalized.slice(0, isDirectory ? -1 : undefined).split("/");
  const reservedWindowsName = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$/i;
  if (
    libraryValidation ||
    normalized.length === 0 ||
    normalized.length > WHATSAPP_IMPORT_LIMITS.filenameCharacters ||
    segments.length > WHATSAPP_IMPORT_LIMITS.archiveNestingDepth ||
    normalized.startsWith("/") ||
    normalized.startsWith("\\") ||
    normalized.includes("\\") ||
    normalized.includes(":") ||
    normalized.includes("\0") ||
    Array.from(normalized).some((character) => {
      const codePoint = character.codePointAt(0) ?? 0;
      return codePoint <= 0x1f || (codePoint >= 0x7f && codePoint <= 0x9f);
    }) ||
    segments.some(
      (segment) =>
        segment.length === 0 ||
        segment === "." ||
        segment === ".." ||
        segment.endsWith(".") ||
        segment.endsWith(" ") ||
        reservedWindowsName.test(segment),
    )
  ) {
    throw new WhatsAppExportParseError(
      "ZIP_UNSAFE_PATH",
      "The ZIP contains an unsafe or unsupported entry path.",
    );
  }
  return normalized;
}

function isSymlink(entry: Entry): boolean {
  const windowsReparsePoint = (entry.externalFileAttributes & 0x400) !== 0;
  if (windowsReparsePoint) return true;

  const operatingSystem = (entry.versionMadeBy >>> 8) & 0xff;
  if (operatingSystem !== 3 && operatingSystem !== 19) return false;

  const unixMode = (entry.externalFileAttributes >>> 16) & 0xffff;
  const fileType = unixMode & 0o170000;
  return fileType === 0o120000 || (fileType !== 0 && fileType !== 0o100000 && fileType !== 0o040000);
}

function assertArchiveDeadline(deadline: number): void {
  if (performance.now() > deadline) {
    throw new WhatsAppExportParseError("ZIP_TIMEOUT", "The ZIP exceeded its processing-time limit.");
  }
}

async function readEntryBytes(
  zipFile: ZipFile,
  entry: Entry,
  maximumBytes: number,
  deadline: number,
): Promise<Buffer> {
  assertArchiveDeadline(deadline);
  const stream = await zipFile.openReadStreamPromise(entry);
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of stream) {
    try {
      assertArchiveDeadline(deadline);
    } catch (error) {
      stream.destroy();
      throw error;
    }
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array);
    total += bytes.length;
    if (total > maximumBytes || total > entry.uncompressedSize) {
      stream.destroy();
      throw new WhatsAppExportParseError(
        "ZIP_ENTRY_TOO_LARGE",
        "A ZIP entry exceeded its validated uncompressed size.",
      );
    }
    chunks.push(bytes);
  }
  assertArchiveDeadline(deadline);
  if (total !== entry.uncompressedSize) {
    throw new WhatsAppExportParseError(
      "ZIP_INVALID",
      "A ZIP entry's actual size did not match its directory metadata.",
    );
  }
  return Buffer.concat(chunks, total);
}

async function readZipArchive(buffer: Buffer): Promise<ArchiveContents> {
  const deadline = performance.now() + WHATSAPP_IMPORT_LIMITS.archiveProcessingMilliseconds;
  let zipFile: ZipFile;
  try {
    zipFile = await yauzl.fromBufferPromise(buffer, {
      autoClose: false,
      lazyEntries: true,
      decodeStrings: true,
      validateEntrySizes: true,
      // Let the application classify unsafe paths with a stable domain error.
      strictFileNames: false,
    });
  } catch {
    throw new WhatsAppExportParseError(
      "ZIP_INVALID",
      "The supplied ZIP archive is malformed or unsupported.",
    );
  }

  try {
    assertArchiveDeadline(deadline);
    if (zipFile.entryCount > WHATSAPP_IMPORT_LIMITS.entries) {
      throw new WhatsAppExportParseError("ZIP_ENTRY_LIMIT", "The ZIP contains too many entries.");
    }
    const seenPaths = new Set<string>();
    const textEntries: Array<{ filename: string; bytes: Buffer }> = [];
    const attachments: ZipAttachment[] = [];
    let expandedBytes = 0;

    for await (const entry of zipFile.eachEntry()) {
      assertArchiveDeadline(deadline);
      const safePath = validateArchivePath(entry.fileName);
      const collisionKey = safePath.toLocaleLowerCase("en-US");
      if (seenPaths.has(collisionKey)) {
        throw new WhatsAppExportParseError("ZIP_DUPLICATE_PATH", "The ZIP contains colliding entry paths.");
      }
      seenPaths.add(collisionKey);

      if (isSymlink(entry)) {
        throw new WhatsAppExportParseError(
          "ZIP_SYMLINK",
          "Symbolic links are not allowed in WhatsApp exports.",
        );
      }
      if (entry.fileName.endsWith("/")) continue;
      if ((entry.generalPurposeBitFlag & 0x0001) !== 0 || entry.isEncrypted()) {
        throw new WhatsAppExportParseError("ZIP_ENCRYPTED", "Encrypted ZIP entries are not supported.");
      }
      if (!entry.canDecodeFileData() || (entry.compressionMethod !== 0 && entry.compressionMethod !== 8)) {
        throw new WhatsAppExportParseError(
          "ZIP_COMPRESSION_UNSUPPORTED",
          "The ZIP uses an unsupported compression method.",
        );
      }

      const isText = /\.txt$/i.test(entry.fileName);
      const perEntryLimit = isText ? WHATSAPP_IMPORT_LIMITS.textBytes : WHATSAPP_IMPORT_LIMITS.entryBytes;
      const expanded = entry.uncompressedSize;
      const compressed = entry.compressedSize;
      if (
        !Number.isSafeInteger(expanded) ||
        !Number.isSafeInteger(compressed) ||
        expanded < 0 ||
        compressed < 0 ||
        expanded > perEntryLimit
      ) {
        throw new WhatsAppExportParseError("ZIP_ENTRY_TOO_LARGE", "A ZIP entry exceeds its size limit.");
      }
      if (
        expanded > 0 &&
        (compressed === 0 || expanded / compressed > WHATSAPP_IMPORT_LIMITS.compressionRatio)
      ) {
        throw new WhatsAppExportParseError(
          "ZIP_COMPRESSION_RATIO",
          "A ZIP entry's compression ratio exceeds the import safety limit.",
        );
      }
      expandedBytes += expanded;
      if (expandedBytes > WHATSAPP_IMPORT_LIMITS.expandedBytes) {
        throw new WhatsAppExportParseError(
          "ZIP_EXPANDED_LIMIT",
          "The ZIP expands beyond the total import limit.",
        );
      }

      const pathParts = safePath.split("/");
      if (pathParts[0] === "__MACOSX" || pathParts[pathParts.length - 1] === ".DS_Store") continue;
      const bytes = await readEntryBytes(zipFile, entry, perEntryLimit, deadline);
      if (isText) {
        textEntries.push({ filename: safePath, bytes });
      } else {
        attachments.push({
          archivePath: safePath,
          filename: pathParts[pathParts.length - 1] ?? safePath,
          bytes,
          sha256: sha256(bytes),
        });
      }
    }

    if (textEntries.length === 0) {
      throw new WhatsAppExportParseError(
        "ZIP_TEXT_NOT_FOUND",
        "The ZIP must contain one WhatsApp .txt export.",
      );
    }
    if (textEntries.length > 1) {
      throw new WhatsAppExportParseError(
        "ZIP_MULTIPLE_TEXT_FILES",
        "The ZIP contains multiple .txt files; choose one chat export per import.",
      );
    }
    assertArchiveDeadline(deadline);
    const textEntry = textEntries[0];
    if (!textEntry) {
      throw new WhatsAppExportParseError(
        "ZIP_TEXT_NOT_FOUND",
        "The ZIP must contain one WhatsApp .txt export.",
      );
    }
    return { text: textEntry.bytes, textFilename: textEntry.filename, attachments };
  } catch (error) {
    if (error instanceof WhatsAppExportParseError) throw error;
    // yauzl validates traversal, absolute and backslash paths before it emits an entry.
    // Translate its pinned-version errors into PIE's stable archive-safety contract.
    if (
      error instanceof Error &&
      /^(?:invalid relative path:|absolute path:|invalid characters in fileName:)/.test(error.message)
    ) {
      throw new WhatsAppExportParseError(
        "ZIP_UNSAFE_PATH",
        "The ZIP contains an unsafe or unsupported entry path.",
      );
    }
    throw new WhatsAppExportParseError("ZIP_INVALID", "The ZIP could not be safely read.");
  } finally {
    zipFile.close();
  }
}

function matchAttachments(
  archiveAttachments: ZipAttachment[],
  messages: ParsedWhatsAppMessage[],
): ParsedWhatsAppAttachment[] {
  const filenameCounts = new Map<string, number>();
  for (const attachment of archiveAttachments) {
    const key = normalizeAttachmentReference(attachment.filename);
    filenameCounts.set(key, (filenameCounts.get(key) ?? 0) + 1);
  }

  return archiveAttachments.map((attachment) => {
    const key = normalizeAttachmentReference(attachment.filename);
    const candidateMessageSequences = messages
      .filter((message) => message.attachmentReferences.includes(key))
      .map((message) => message.sequence);
    const sameNameCount = filenameCounts.get(key) ?? 0;
    const association: AttachmentAssociation =
      candidateMessageSequences.length === 1 && sameNameCount === 1
        ? "matched"
        : candidateMessageSequences.length > 0
          ? "ambiguous"
          : "unmatched";
    return {
      ...attachment,
      byteSize: attachment.bytes.length,
      association,
      matchedMessageSequence: association === "matched" ? (candidateMessageSequences[0] ?? null) : null,
      candidateMessageSequences,
    };
  });
}

function finalizeExport(
  format: "text" | "zip",
  sourceBuffer: Buffer,
  textBuffer: Buffer,
  filename: string | undefined,
  archiveAttachments: ZipAttachment[] = [],
): ParsedWhatsAppExport {
  if (textBuffer.length > WHATSAPP_IMPORT_LIMITS.textBytes) {
    throw new WhatsAppExportParseError(
      "TEXT_TOO_LARGE",
      "The WhatsApp text export exceeds the text size limit.",
    );
  }
  const rawExportText = decodeUtf8(textBuffer);
  if (rawExportText.includes("\0")) {
    throw new WhatsAppExportParseError("EXPORT_ENCODING_INVALID", "The export contains null bytes.");
  }
  const parsed = buildMessages(rawExportText);
  if (parsed.messages.length === 0) {
    throw new WhatsAppExportParseError(
      "EXPORT_EMPTY",
      "No timestamped WhatsApp messages were found in the export.",
    );
  }
  const attachments = matchAttachments(archiveAttachments, parsed.messages);
  const missingAttachments = parsed.messages.reduce((total, message) => {
    return (
      total +
      message.attachmentReferences.filter((reference) => {
        return !attachments.some(
          (attachment) => normalizeAttachmentReference(attachment.filename) === reference,
        );
      }).length
    );
  }, 0);
  const ambiguousAttachments = attachments.filter(
    (attachment) => attachment.association === "ambiguous",
  ).length;
  const warnings = [...parsed.warnings];
  if (missingAttachments > 0) warnings.push({ code: "MISSING_ATTACHMENT", count: missingAttachments });
  if (ambiguousAttachments > 0) warnings.push({ code: "AMBIGUOUS_ATTACHMENT", count: ambiguousAttachments });

  return {
    format,
    sourceSha256: sha256(sourceBuffer),
    sourceByteSize: sourceBuffer.length,
    conversationLabel: conversationLabel(filename),
    rawExportText,
    messages: parsed.messages,
    attachments,
    urlCount: parsed.messages.reduce((total, message) => total + message.links.length, 0),
    duplicateMessageCount: parsed.duplicateMessageCount,
    warnings,
  };
}

export async function parseWhatsAppExportBuffer(
  sourceBuffer: Buffer,
  filename?: string,
): Promise<ParsedWhatsAppExport> {
  if (sourceBuffer.length === 0) {
    throw new WhatsAppExportParseError("EXPORT_EMPTY", "The supplied export is empty.");
  }
  if (sourceBuffer.length > WHATSAPP_IMPORT_LIMITS.archiveBytes) {
    throw new WhatsAppExportParseError(
      "EXPORT_TOO_LARGE",
      "The supplied export exceeds the upload size limit.",
    );
  }
  const isZip =
    sourceBuffer.length >= 4 &&
    sourceBuffer[0] === 0x50 &&
    sourceBuffer[1] === 0x4b &&
    sourceBuffer[2] === 0x03 &&
    sourceBuffer[3] === 0x04;

  if (isZip) {
    const archive = await readZipArchive(sourceBuffer);
    return finalizeExport("zip", sourceBuffer, archive.text, archive.textFilename, archive.attachments);
  }
  if (filename?.toLowerCase().endsWith(".zip")) {
    throw new WhatsAppExportParseError(
      "ZIP_INVALID",
      "The selected .zip file does not contain a ZIP archive.",
    );
  }
  return finalizeExport("text", sourceBuffer, sourceBuffer, filename);
}
