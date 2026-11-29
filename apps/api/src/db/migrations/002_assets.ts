import { sql, type Kysely } from "kysely";
import type { DatabaseSchema } from "../types.js";

export async function up(db: Kysely<DatabaseSchema>): Promise<void> {
  await sql\`
    CREATE TABLE assets (
      id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      content_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      role VARCHAR(32) NOT NULL DEFAULT 'original',
      storage_key VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      original_filename VARCHAR(512) NOT NULL,
      media_type VARCHAR(255) NOT NULL,
      byte_size BIGINT UNSIGNED NOT NULL,
      sha256 CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      PRIMARY KEY (id),
      UNIQUE KEY uq_assets_content_checksum_role (content_id, sha256, role),
      KEY idx_assets_content_created (content_id, created_at),
      KEY idx_assets_checksum (sha256),
      CONSTRAINT fk_assets_content
        FOREIGN KEY (content_id) REFERENCES content_items(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  \`.execute(db);
}

export async function down(db: Kysely<DatabaseSchema>): Promise<void> {
  await sql\`DROP TABLE IF EXISTS assets\`.execute(db);
}
