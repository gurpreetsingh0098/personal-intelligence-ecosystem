import { createHash, randomUUID } from "node:crypto";
import type { Kysely, Selectable } from "kysely";
import {
  webExtractionPayloadSchema,
  type WebExtractionDto,
  type WebExtractionPayloadDto,
} from "@pie/contracts/content";
import type { DatabaseSchema, WebExtractionsTable } from "../db/types.js";
import { recordArticleAuthorAttributions } from "./creator-service.js";

type WebExtractionRow = Selectable<WebExtractionsTable>;

export interface WebPageExtractor {
  extract(url: string): Promise<WebExtractionPayloadDto>;
}

export class ContentNotFoundError extends Error {
  constructor() {
    super("The requested content item does not exist.");
    this.name = "ContentNotFoundError";
  }
}

export class WebExtractionNotAvailableError extends Error {
  constructor() {
    super("Only saved HTTP(S) links can be extracted.");
    this.name = "WebExtractionNotAvailableError";
  }
}

export class WebExtractionIntegrityError extends Error {
  constructor() {
    super("The processor returned content that failed integrity validation.");
    this.name = "WebExtractionIntegrityError";
  }
}

function toDto(row: WebExtractionRow): WebExtractionDto {
  return {
    id: row.id,
    sourceUrl: row.source_url,
    finalUrl: row.final_url,
    extractor: row.extractor as "trafilatura",
    extractorVersion: row.extractor_version,
    title: row.title,
    author: row.author,
    publishedDate: row.published_date,
    language: row.language,
    text: row.extracted_text,
    wordCount: row.word_count,
    contentSha256: row.content_sha256,
    extractedAt: row.extracted_at.toISOString(),
  };
}

function isSafeWebUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return (
      (parsed.protocol === "http:" || parsed.protocol === "https:") &&
      parsed.username.length === 0 &&
      parsed.password.length === 0
    );
  } catch {
    return false;
  }
}

export async function extractWebPageForContent(
  db: Kysely<DatabaseSchema>,
  extractor: WebPageExtractor,
  contentId: string,
): Promise<WebExtractionDto> {
  const item = await db
    .selectFrom("content_items")
    .select(["id", "canonical_url"])
    .where("id", "=", contentId)
    .where("deleted_at", "is", null)
    .executeTakeFirst();

  if (!item) throw new ContentNotFoundError();
  if (!item.canonical_url || !isSafeWebUrl(item.canonical_url)) {
    throw new WebExtractionNotAvailableError();
  }

  const processorPayload = await extractor.extract(item.canonical_url);
  const validation = webExtractionPayloadSchema.safeParse(processorPayload);
  if (!validation.success) throw new WebExtractionIntegrityError();
  const extracted = validation.data;

  if (
    !isSafeWebUrl(extracted.sourceUrl) ||
    !isSafeWebUrl(extracted.finalUrl) ||
    new URL(extracted.sourceUrl).toString() !== new URL(item.canonical_url).toString()
  ) {
    throw new WebExtractionIntegrityError();
  }

  if (
    extracted.extractor !== "trafilatura" ||
    Buffer.byteLength(extracted.text, "utf8") > 1_048_576 ||
    extracted.text.length === 0
  ) {
    throw new WebExtractionIntegrityError();
  }

  const contentSha256 = createHash("sha256").update(extracted.text, "utf8").digest("hex");
  if (contentSha256 !== extracted.contentSha256) throw new WebExtractionIntegrityError();

  const wordCount = extracted.text.trim().split(/\s+/).filter(Boolean).length;
  if (wordCount !== extracted.wordCount) throw new WebExtractionIntegrityError();
  const row = {
    id: randomUUID(),
    content_id: contentId,
    source_url: item.canonical_url,
    final_url: extracted.finalUrl,
    extractor: extracted.extractor,
    extractor_version: extracted.extractorVersion,
    title: extracted.title,
    author: extracted.author,
    published_date: extracted.publishedDate,
    language: extracted.language,
    extracted_text: extracted.text,
    word_count: wordCount,
    content_sha256: contentSha256,
    extracted_at: new Date(),
  };

  await db.transaction().execute(async (trx) => {
    await trx.insertInto("web_extractions").values(row).execute();
    await recordArticleAuthorAttributions(trx, {
      contentId,
      extractionId: row.id,
      author: row.author,
      authorProfiles: extracted.authorProfiles,
      observedAt: row.extracted_at.toISOString(),
    });
  });
  return toDto(row);
}
