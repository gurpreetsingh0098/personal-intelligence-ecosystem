import { sql, type Kysely } from "kysely";
import type { DatabaseSchema } from "../types.js";

export async function up(db: Kysely<DatabaseSchema>): Promise<void> {
  await sql`
    CREATE TABLE creator_subscriptions (
      id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      creator_account_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      status VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'active',
      followed_at DATETIME(3) NOT NULL,
      paused_at DATETIME(3) NULL,
      unfollowed_at DATETIME(3) NULL,
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
        ON UPDATE CURRENT_TIMESTAMP(3),
      PRIMARY KEY (id),
      UNIQUE KEY uq_creator_subscriptions_account (creator_account_id),
      KEY idx_creator_subscriptions_status (status, updated_at),
      CONSTRAINT fk_creator_subscriptions_account
        FOREIGN KEY (creator_account_id) REFERENCES creator_accounts(id) ON DELETE CASCADE,
      CONSTRAINT chk_creator_subscriptions_status
        CHECK (status IN ('active', 'paused', 'unfollowed'))
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `.execute(db);
}

export async function down(db: Kysely<DatabaseSchema>): Promise<void> {
  await sql`DROP TABLE IF EXISTS creator_subscriptions`.execute(db);
}
