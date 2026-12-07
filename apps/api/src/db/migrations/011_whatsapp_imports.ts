import { sql, type Kysely } from "kysely";
import type { DatabaseSchema } from "../types.js";

export async function up(db: Kysely<DatabaseSchema>): Promise<void> {
  await sql`
    CREATE TABLE whatsapp_import_batches (
      id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      container_content_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      source_sha256 CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      source_format VARCHAR(8) NOT NULL,
      source_filename VARCHAR(255) NULL,
      conversation_label VARCHAR(160) NULL,
      source_byte_size BIGINT UNSIGNED NOT NULL,
      raw_export_text LONGTEXT NOT NULL,
      message_count INT UNSIGNED NOT NULL,
      url_count INT UNSIGNED NOT NULL,
      attachment_count INT UNSIGNED NOT NULL,
      duplicate_message_count INT UNSIGNED NOT NULL,
      status VARCHAR(24) NOT NULL,
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      completed_at DATETIME(3) NULL,
      PRIMARY KEY (id),
      UNIQUE KEY uq_whatsapp_import_source_sha256 (source_sha256),
      UNIQUE KEY uq_whatsapp_import_container_content (container_content_id),
      KEY idx_whatsapp_import_status_created (status, created_at),
      CONSTRAINT fk_whatsapp_import_container FOREIGN KEY (container_content_id)
        REFERENCES content_items(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `.execute(db);

  await sql`
    CREATE TABLE whatsapp_import_requests (
      idempotency_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      batch_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      request_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      PRIMARY KEY (idempotency_hash),
      KEY idx_whatsapp_import_requests_batch (batch_id),
      CONSTRAINT fk_whatsapp_import_requests_batch FOREIGN KEY (batch_id)
        REFERENCES whatsapp_import_batches(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `.execute(db);

  await sql`
    CREATE TABLE whatsapp_source_messages (
      id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      batch_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      content_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      sequence_no INT UNSIGNED NOT NULL,
      raw_timestamp VARCHAR(64) NULL,
      source_message_at DATETIME(3) NULL,
      timestamp_confidence VARCHAR(24) NOT NULL,
      sender_label VARCHAR(256) NULL,
      message_type VARCHAR(12) NOT NULL,
      fingerprint CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      ingested_at DATETIME(3) NOT NULL,
      PRIMARY KEY (id),
      UNIQUE KEY uq_whatsapp_source_messages_batch_sequence (batch_id, sequence_no),
      UNIQUE KEY uq_whatsapp_source_messages_batch_fingerprint (batch_id, fingerprint),
      UNIQUE KEY uq_whatsapp_source_messages_content (content_id),
      KEY idx_whatsapp_source_messages_time (source_message_at, sequence_no),
      CONSTRAINT fk_whatsapp_source_messages_batch FOREIGN KEY (batch_id)
        REFERENCES whatsapp_import_batches(id) ON DELETE CASCADE,
      CONSTRAINT fk_whatsapp_source_messages_content FOREIGN KEY (content_id)
        REFERENCES content_items(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `.execute(db);

  await sql`
    CREATE TABLE whatsapp_source_message_links (
      id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      source_message_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      content_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      position INT UNSIGNED NOT NULL,
      submitted_url VARCHAR(2048) NOT NULL,
      text_offset INT UNSIGNED NOT NULL,
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      PRIMARY KEY (id),
      UNIQUE KEY uq_whatsapp_source_message_link_position (source_message_id, position),
      KEY idx_whatsapp_source_message_links_content (content_id),
      CONSTRAINT fk_whatsapp_source_message_links_message FOREIGN KEY (source_message_id)
        REFERENCES whatsapp_source_messages(id) ON DELETE CASCADE,
      CONSTRAINT fk_whatsapp_source_message_links_content FOREIGN KEY (content_id)
        REFERENCES content_items(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `.execute(db);

  await sql`
    CREATE TABLE whatsapp_import_attachments (
      id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      batch_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      attachment_index INT UNSIGNED NOT NULL,
      asset_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      source_message_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
      filename VARCHAR(1024) NOT NULL,
      sha256 CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      byte_size BIGINT UNSIGNED NOT NULL,
      association VARCHAR(16) NOT NULL,
      candidate_message_sequences_json JSON NOT NULL,
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      PRIMARY KEY (id),
      UNIQUE KEY uq_whatsapp_import_attachment_index (batch_id, attachment_index),
      KEY idx_whatsapp_import_attachments_asset (asset_id),
      KEY idx_whatsapp_import_attachments_message (source_message_id),
      CONSTRAINT fk_whatsapp_import_attachments_batch FOREIGN KEY (batch_id)
        REFERENCES whatsapp_import_batches(id) ON DELETE CASCADE,
      CONSTRAINT fk_whatsapp_import_attachments_asset FOREIGN KEY (asset_id)
        REFERENCES assets(id) ON DELETE CASCADE,
      CONSTRAINT fk_whatsapp_import_attachments_message FOREIGN KEY (source_message_id)
        REFERENCES whatsapp_source_messages(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `.execute(db);
}

export async function down(db: Kysely<DatabaseSchema>): Promise<void> {
  await sql`DROP TABLE IF EXISTS whatsapp_import_attachments`.execute(db);
  await sql`DROP TABLE IF EXISTS whatsapp_source_message_links`.execute(db);
  await sql`DROP TABLE IF EXISTS whatsapp_source_messages`.execute(db);
  await sql`DROP TABLE IF EXISTS whatsapp_import_requests`.execute(db);
  await sql`DROP TABLE IF EXISTS whatsapp_import_batches`.execute(db);
}
