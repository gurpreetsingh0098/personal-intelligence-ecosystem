import { sql, type Kysely } from "kysely";
import type { DatabaseSchema } from "../types.js";

export async function up(db: Kysely<DatabaseSchema>): Promise<void> {
  await sql\`
    CREATE TABLE creator_collections (
      id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      name VARCHAR(64) NOT NULL,
      description VARCHAR(280) NULL,
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
        ON UPDATE CURRENT_TIMESTAMP(3),
      PRIMARY KEY (id),
      UNIQUE KEY uq_creator_collections_name (name),
      CONSTRAINT chk_creator_collections_name CHECK (CHAR_LENGTH(TRIM(name)) > 0)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  \`.execute(db);

  await sql\`
    CREATE TABLE creator_collection_members (
      collection_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      creator_account_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      sort_order INT UNSIGNED NOT NULL DEFAULT 0,
      added_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      PRIMARY KEY (collection_id, creator_account_id),
      KEY idx_creator_collection_members_order (collection_id, sort_order, added_at),
      KEY idx_creator_collection_members_creator (creator_account_id, collection_id),
      CONSTRAINT fk_creator_collection_members_collection
        FOREIGN KEY (collection_id) REFERENCES creator_collections(id) ON DELETE CASCADE,
      CONSTRAINT fk_creator_collection_members_creator
        FOREIGN KEY (creator_account_id) REFERENCES creator_accounts(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  \`.execute(db);
}

export async function down(db: Kysely<DatabaseSchema>): Promise<void> {
  await sql\`DROP TABLE IF EXISTS creator_collection_members\`.execute(db);
  await sql\`DROP TABLE IF EXISTS creator_collections\`.execute(db);
}
