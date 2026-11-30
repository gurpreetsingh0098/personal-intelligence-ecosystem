import { sql, type Kysely } from "kysely";
import type { DatabaseSchema } from "../types.js";

export async function up(db: Kysely<DatabaseSchema>): Promise<void> {
  await sql`
    CREATE TABLE creator_labels (
      id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      name VARCHAR(48) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
      color VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'slate',
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
        ON UPDATE CURRENT_TIMESTAMP(3),
      PRIMARY KEY (id),
      UNIQUE KEY uq_creator_labels_name (name),
      CONSTRAINT chk_creator_labels_color
        CHECK (color IN ('slate', 'blue', 'violet', 'green', 'amber', 'rose'))
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `.execute(db);

  await sql`
    CREATE TABLE creator_label_assignments (
      creator_account_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      label_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      assigned_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      PRIMARY KEY (creator_account_id, label_id),
      KEY idx_creator_label_assignments_label (label_id, creator_account_id),
      CONSTRAINT fk_creator_label_assignments_creator
        FOREIGN KEY (creator_account_id) REFERENCES creator_accounts(id) ON DELETE CASCADE,
      CONSTRAINT fk_creator_label_assignments_label
        FOREIGN KEY (label_id) REFERENCES creator_labels(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `.execute(db);
}

export async function down(db: Kysely<DatabaseSchema>): Promise<void> {
  await sql`DROP TABLE IF EXISTS creator_label_assignments`.execute(db);
  await sql`DROP TABLE IF EXISTS creator_labels`.execute(db);
}
