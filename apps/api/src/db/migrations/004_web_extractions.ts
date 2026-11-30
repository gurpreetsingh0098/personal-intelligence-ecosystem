import { sql, type Kysely } from "kysely";
import type { DatabaseSchema } from "../types.js";

export async function up(db: Kysely<DatabaseSchema>): Promise<void> {
  await sql`
    CREATE TABLE web_extractions (
      id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      content_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      source_url TEXT NOT NULL,
      final_url TEXT NOT NULL,
      extractor VARCHAR(80) NOT NULL,
      extractor_version VARCHAR(40) NOT NULL,
      title VARCHAR(512) NOT NULL,
      author VARCHAR(512) NULL,
      published_date VARCHAR(40) NULL,
      language VARCHAR(32) NULL,
      extracted_text LONGTEXT NOT NULL,
      word_count INT UNSIGNED NOT NULL,
      content_sha256 CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      extracted_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      PRIMARY KEY (id),
      KEY idx_web_extractions_content_extracted (content_id, extracted_at),
      CONSTRAINT fk_web_extractions_content
        FOREIGN KEY (content_id) REFERENCES content_items(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `.execute(db);
}

export async function down(db: Kysely<DatabaseSchema>): Promise<void> {
  await sql`DROP TABLE IF EXISTS web_extractions`.execute(db);
}
