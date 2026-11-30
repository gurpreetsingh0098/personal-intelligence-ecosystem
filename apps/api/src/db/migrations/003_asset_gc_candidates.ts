import { sql, type Kysely } from "kysely";
import type { DatabaseSchema } from "../types.js";

export async function up(db: Kysely<DatabaseSchema>): Promise<void> {
  await sql`
    CREATE TABLE asset_gc_candidates (
      storage_key VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      first_seen_at DATETIME(3) NOT NULL,
      last_seen_at DATETIME(3) NOT NULL,
      byte_size BIGINT UNSIGNED NOT NULL,
      PRIMARY KEY (storage_key),
      KEY idx_asset_gc_candidates_first_seen (first_seen_at, storage_key)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `.execute(db);
}

export async function down(db: Kysely<DatabaseSchema>): Promise<void> {
  await sql`DROP TABLE IF EXISTS asset_gc_candidates`.execute(db);
}
