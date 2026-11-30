import type { ColumnType, Generated } from "kysely";

export type DateTimeColumn = ColumnType<Date, Date | string | undefined, Date | string>;

export interface ContentItemsTable {
  id: string;
  kind: string;
  status: string;
  title: string;
  summary: string | null;
  raw_text: string | null;
  canonical_url: string | null;
  canonical_url_hash: string | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
  deleted_at: Generated<Date | null>;
}

export interface SourceRecordsTable {
  id: string;
  content_id: string;
  platform: string;
  original_url: string | null;
  integration: string | null;
  external_message_id: string | null;
  sender_label: string | null;
  captured_at: DateTimeColumn;
  idempotency_key: string | null;
  request_hash: string | null;
  created_at: Generated<Date>;
}

export interface AssetsTable {
  id: string;
  content_id: string;
  role: "original" | "thumbnail" | "preview" | "transcript";
  storage_key: string;
  original_filename: string;
  media_type: string;
  byte_size: number;
  sha256: string;
  created_at: Generated<Date>;
}

export interface AssetGcCandidatesTable {
  storage_key: string;
  first_seen_at: DateTimeColumn;
  last_seen_at: DateTimeColumn;
  byte_size: number;
}

export interface WebExtractionsTable {
  id: string;
  content_id: string;
  source_url: string;
  final_url: string;
  extractor: string;
  extractor_version: string;
  title: string;
  author: string | null;
  published_date: string | null;
  language: string | null;
  extracted_text: string;
  word_count: number;
  content_sha256: string;
  extracted_at: Generated<Date>;
}

export interface DatabaseSchema {
  content_items: ContentItemsTable;
  source_records: SourceRecordsTable;
  assets: AssetsTable;
  asset_gc_candidates: AssetGcCandidatesTable;
  web_extractions: WebExtractionsTable;
}
