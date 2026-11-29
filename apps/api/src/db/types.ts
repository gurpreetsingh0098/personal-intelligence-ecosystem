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
  created_at: Generated<DateTimeColumn>;
  updated_at: Generated<DateTimeColumn>;
  deleted_at: Generated<DateTimeColumn | null>;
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
  created_at: Generated<DateTimeColumn>;
}

export interface DatabaseSchema {
  content_items: ContentItemsTable;
  source_records: SourceRecordsTable;
}
