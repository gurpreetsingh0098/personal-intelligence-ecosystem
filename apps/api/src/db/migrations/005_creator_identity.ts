import { sql, type Kysely } from "kysely";
import type { DatabaseSchema } from "../types.js";

export async function up(db: Kysely<DatabaseSchema>): Promise<void> {
  await sql`
    CREATE TABLE creator_accounts (
      id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      platform VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      platform_instance VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT '',
      external_account_id VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL,
      canonical_identity_url TEXT NULL,
      canonical_identity_url_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
      first_observed_at DATETIME(3) NOT NULL,
      last_observed_at DATETIME(3) NOT NULL,
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
        ON UPDATE CURRENT_TIMESTAMP(3),
      PRIMARY KEY (id),
      UNIQUE KEY uq_creator_accounts_provider_identity
        (platform, platform_instance, external_account_id),
      UNIQUE KEY uq_creator_accounts_canonical_identity
        (platform, canonical_identity_url_hash),
      KEY idx_creator_accounts_platform (platform, last_observed_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `.execute(db);

  await sql`
    CREATE TABLE creator_profile_snapshots (
      id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      creator_account_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      source_record_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
      handle VARCHAR(255) NULL,
      display_name VARCHAR(255) NULL,
      description TEXT NULL,
      profile_url TEXT NULL,
      website_url TEXT NULL,
      avatar_url TEXT NULL,
      banner_url TEXT NULL,
      account_type VARCHAR(32) NULL,
      verified TINYINT(1) NULL,
      language VARCHAR(32) NULL,
      public_metadata JSON NULL,
      snapshot_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      adapter_name VARCHAR(80) NOT NULL,
      adapter_version VARCHAR(40) NOT NULL,
      observed_at DATETIME(3) NOT NULL,
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      PRIMARY KEY (id),
      UNIQUE KEY uq_creator_profile_snapshots_hash (creator_account_id, snapshot_hash),
      KEY idx_creator_profile_snapshots_observed (creator_account_id, observed_at),
      KEY idx_creator_profile_snapshots_source (source_record_id),
      CONSTRAINT fk_creator_profile_snapshots_account
        FOREIGN KEY (creator_account_id) REFERENCES creator_accounts(id) ON DELETE CASCADE,
      CONSTRAINT fk_creator_profile_snapshots_source
        FOREIGN KEY (source_record_id) REFERENCES source_records(id) ON DELETE SET NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `.execute(db);

  await sql`
    CREATE TABLE content_creator_attributions (
      id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      content_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      creator_account_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
      profile_snapshot_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
      source_record_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
      role VARCHAR(32) NOT NULL,
      observed_creator_name VARCHAR(255) NULL,
      observed_profile_url TEXT NULL,
      extraction_method VARCHAR(40) NOT NULL,
      confidence VARCHAR(24) NOT NULL,
      evidence_locator VARCHAR(512) NULL,
      observed_at DATETIME(3) NOT NULL,
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      PRIMARY KEY (id),
      KEY idx_creator_attributions_content_role (content_id, role),
      KEY idx_creator_attributions_account (creator_account_id, observed_at),
      KEY idx_creator_attributions_snapshot (profile_snapshot_id),
      KEY idx_creator_attributions_source (source_record_id),
      CONSTRAINT fk_creator_attributions_content
        FOREIGN KEY (content_id) REFERENCES content_items(id) ON DELETE CASCADE,
      CONSTRAINT fk_creator_attributions_account
        FOREIGN KEY (creator_account_id) REFERENCES creator_accounts(id) ON DELETE SET NULL,
      CONSTRAINT fk_creator_attributions_snapshot
        FOREIGN KEY (profile_snapshot_id) REFERENCES creator_profile_snapshots(id) ON DELETE SET NULL,
      CONSTRAINT fk_creator_attributions_source
        FOREIGN KEY (source_record_id) REFERENCES source_records(id) ON DELETE SET NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `.execute(db);
}

export async function down(db: Kysely<DatabaseSchema>): Promise<void> {
  await sql`DROP TABLE IF EXISTS content_creator_attributions`.execute(db);
  await sql`DROP TABLE IF EXISTS creator_profile_snapshots`.execute(db);
  await sql`DROP TABLE IF EXISTS creator_accounts`.execute(db);
}
