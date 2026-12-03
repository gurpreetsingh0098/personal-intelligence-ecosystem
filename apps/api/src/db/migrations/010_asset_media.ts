import { sql, type Kysely } from "kysely";
import type { DatabaseSchema } from "../types.js";

export async function up(db: Kysely<DatabaseSchema>): Promise<void> {
  await sql`
    CREATE TABLE asset_media (
      id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      content_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      original_asset_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      preview_asset_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
      media_kind VARCHAR(24) NOT NULL,
      processing_status VARCHAR(24) NOT NULL,
      detected_media_type VARCHAR(255) NULL,
      width INT UNSIGNED NULL,
      height INT UNSIGNED NULL,
      duration_ms INT UNSIGNED NULL,
      codec VARCHAR(32) NULL,
      sort_order INT UNSIGNED NOT NULL,
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
      PRIMARY KEY (id),
      UNIQUE KEY uq_asset_media_original (original_asset_id),
      UNIQUE KEY uq_asset_media_content_order (content_id, sort_order),
      KEY idx_asset_media_content_order (content_id, sort_order),
      KEY idx_asset_media_preview (preview_asset_id),
      CONSTRAINT fk_asset_media_content
        FOREIGN KEY (content_id) REFERENCES content_items(id) ON DELETE CASCADE,
      CONSTRAINT fk_asset_media_original
        FOREIGN KEY (original_asset_id) REFERENCES assets(id) ON DELETE CASCADE,
      CONSTRAINT fk_asset_media_preview
        FOREIGN KEY (preview_asset_id) REFERENCES assets(id) ON DELETE SET NULL,
      CONSTRAINT chk_asset_media_kind
        CHECK (media_kind IN ('image', 'video', 'unsupported')),
      CONSTRAINT chk_asset_media_status
        CHECK (processing_status IN ('ready', 'unsupported', 'failed')),
      CONSTRAINT chk_asset_media_dimensions
        CHECK ((width IS NULL AND height IS NULL) OR (width > 0 AND height > 0))
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `.execute(db);
}

export async function down(db: Kysely<DatabaseSchema>): Promise<void> {
  await sql`DROP TABLE IF EXISTS asset_media`.execute(db);
}
