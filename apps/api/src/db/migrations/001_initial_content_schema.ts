import { sql, type Kysely } from "kysely";
import type { DatabaseSchema } from "../types.js";

export async function up(db: Kysely<DatabaseSchema>): Promise<void> {
  await sql`
    CREATE TABLE content_items (
      id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      kind VARCHAR(32) NOT NULL,
      status VARCHAR(32) NOT NULL DEFAULT 'received',
      title VARCHAR(512) NOT NULL,
      summary TEXT NULL,
      raw_text LONGTEXT NULL,
      canonical_url TEXT NULL,
      canonical_url_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
        ON UPDATE CURRENT_TIMESTAMP(3),
      deleted_at DATETIME(3) NULL,
      PRIMARY KEY (id),
      UNIQUE KEY uq_content_items_canonical_url_hash (canonical_url_hash),
      KEY idx_content_items_status_created (status, created_at),
      KEY idx_content_items_kind_created (kind, created_at),
      KEY idx_content_items_deleted_at (deleted_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `.execute(db);

  await sql`
    CREATE TABLE source_records (
      id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      content_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      platform VARCHAR(32) NOT NULL,
      original_url TEXT NULL,
      integration VARCHAR(80) NULL,
      external_message_id VARCHAR(256) NULL,
      sender_label VARCHAR(256) NULL,
      captured_at DATETIME(3) NOT NULL,
      idempotency_key CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
      request_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      PRIMARY KEY (id),
      UNIQUE KEY uq_source_records_idempotency_key (idempotency_key),
      KEY idx_source_records_content_captured (content_id, captured_at),
      KEY idx_source_records_platform_external (platform, external_message_id),
      CONSTRAINT fk_source_records_content
        FOREIGN KEY (content_id) REFERENCES content_items(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `.execute(db);
}

export async function down(db: Kysely<DatabaseSchema>): Promise<void> {
  await sql`DROP TABLE IF EXISTS source_records`.execute(db);
  await sql`DROP TABLE IF EXISTS content_items`.execute(db);
}
