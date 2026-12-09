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

export interface AssetMediaTable {
  id: string;
  content_id: string;
  original_asset_id: string;
  preview_asset_id: string | null;
  media_kind: "image" | "video" | "unsupported";
  processing_status: "ready" | "unsupported" | "failed";
  detected_media_type: string | null;
  width: number | null;
  height: number | null;
  duration_ms: number | null;
  codec: string | null;
  sort_order: number;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface AssetGcCandidatesTable {
  storage_key: string;
  first_seen_at: DateTimeColumn;
  last_seen_at: DateTimeColumn;
  byte_size: number;
}

export interface WhatsAppImportBatchesTable {
  id: string;
  container_content_id: string;
  source_sha256: string;
  source_identity_sha256: string;
  source_format: "text" | "zip";
  source_filename: string | null;
  conversation_label: string | null;
  source_byte_size: number;
  raw_export_text: string;
  message_count: number;
  url_count: number;
  attachment_count: number;
  duplicate_message_count: number;
  status: "processing" | "retryable" | "complete";
  created_at: Generated<Date>;
  completed_at: Generated<Date | null>;
}

export interface WhatsAppImportRequestsTable {
  idempotency_hash: string;
  batch_id: string;
  request_hash: string;
  created_at: Generated<Date>;
}

export interface WhatsAppSourceMessagesTable {
  id: string;
  batch_id: string;
  content_id: string;
  sequence_no: number;
  raw_timestamp: string | null;
  source_message_at: DateTimeColumn | null;
  timestamp_confidence: "unambiguous-local" | "ambiguous" | "invalid" | "unknown";
  sender_label: string | null;
  message_type: "user" | "system";
  fingerprint: string;
  ingested_at: DateTimeColumn;
}

export interface WhatsAppSourceMessageLinksTable {
  id: string;
  source_message_id: string;
  content_id: string;
  position: number;
  submitted_url: string;
  text_offset: number;
  created_at: Generated<Date>;
}

export interface WhatsAppImportAttachmentsTable {
  id: string;
  batch_id: string;
  attachment_index: number;
  asset_id: string;
  source_message_id: string | null;
  filename: string;
  sha256: string;
  byte_size: number;
  association: "matched" | "ambiguous" | "unmatched";
  candidate_message_sequences_json: string;
  created_at: Generated<Date>;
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

export interface CreatorAccountsTable {
  id: string;
  platform: string;
  platform_instance: string;
  external_account_id: string | null;
  canonical_identity_url: string | null;
  canonical_identity_url_hash: string | null;
  first_observed_at: DateTimeColumn;
  last_observed_at: DateTimeColumn;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface CreatorProfileSnapshotsTable {
  id: string;
  creator_account_id: string;
  source_record_id: string | null;
  handle: string | null;
  display_name: string | null;
  description: string | null;
  profile_url: string | null;
  website_url: string | null;
  avatar_url: string | null;
  banner_url: string | null;
  account_type: "person" | "organization" | "publication" | "bot" | "group" | "unknown" | null;
  verified: boolean | null;
  language: string | null;
  public_metadata: string | null;
  snapshot_hash: string;
  adapter_name: string;
  adapter_version: string;
  observed_at: DateTimeColumn;
  created_at: Generated<Date>;
}

export interface ContentCreatorAttributionsTable {
  id: string;
  content_id: string;
  creator_account_id: string | null;
  profile_snapshot_id: string | null;
  source_record_id: string | null;
  role:
    | "author"
    | "creator"
    | "publisher"
    | "uploader"
    | "collaborator"
    | "quoted"
    | "mentioned"
    | "republisher";
  observed_creator_name: string | null;
  observed_profile_url: string | null;
  extraction_method:
    | "platform_api"
    | "structured_metadata"
    | "article_extractor"
    | "user_input"
    | "manual_review"
    | "other";
  confidence: "source_declared" | "platform_structured" | "user_confirmed" | "inferred" | "unresolved";
  evidence_locator: string | null;
  observed_at: DateTimeColumn;
  created_at: Generated<Date>;
}

export interface CreatorSubscriptionsTable {
  id: string;
  creator_account_id: string;
  status: "active" | "paused" | "unfollowed";
  followed_at: DateTimeColumn;
  paused_at: DateTimeColumn | null;
  unfollowed_at: DateTimeColumn | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface CreatorLabelsTable {
  id: string;
  name: string;
  color: "slate" | "blue" | "violet" | "green" | "amber" | "rose";
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface CreatorLabelAssignmentsTable {
  creator_account_id: string;
  label_id: string;
  assigned_at: DateTimeColumn;
}

export interface CreatorCollectionsTable {
  id: string;
  name: string;
  description: string | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface CreatorCollectionMembersTable {
  collection_id: string;
  creator_account_id: string;
  sort_order: number;
  added_at: DateTimeColumn;
}

export interface DatabaseSchema {
  creator_collections: CreatorCollectionsTable;
  creator_collection_members: CreatorCollectionMembersTable;
  creator_labels: CreatorLabelsTable;
  creator_label_assignments: CreatorLabelAssignmentsTable;
  creator_subscriptions: CreatorSubscriptionsTable;
  creator_accounts: CreatorAccountsTable;
  creator_profile_snapshots: CreatorProfileSnapshotsTable;
  content_creator_attributions: ContentCreatorAttributionsTable;
  content_items: ContentItemsTable;
  source_records: SourceRecordsTable;
  whatsapp_import_batches: WhatsAppImportBatchesTable;
  whatsapp_import_requests: WhatsAppImportRequestsTable;
  whatsapp_source_messages: WhatsAppSourceMessagesTable;
  whatsapp_source_message_links: WhatsAppSourceMessageLinksTable;
  whatsapp_import_attachments: WhatsAppImportAttachmentsTable;
  assets: AssetsTable;
  asset_media: AssetMediaTable;
  asset_gc_candidates: AssetGcCandidatesTable;
  web_extractions: WebExtractionsTable;
}
