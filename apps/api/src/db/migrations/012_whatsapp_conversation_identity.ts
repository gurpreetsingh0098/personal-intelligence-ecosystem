import { sql, type Kysely } from "kysely";
import type { DatabaseSchema } from "../types.js";

/**
 * Separate byte integrity from conversation identity.
 *
 * MariaDB DDL implicitly commits. Every statement is safe to retry if the
 * migrator stops between statements; the down migration fails closed before
 * changing data when the previous uniqueness rule cannot be restored safely.
 */
export async function up(db: Kysely<DatabaseSchema>): Promise<void> {
  await sql`
    ALTER TABLE whatsapp_import_batches
      ADD COLUMN IF NOT EXISTS source_identity_sha256
        CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL
        AFTER source_sha256
  `.execute(db);

  await sql`
    UPDATE whatsapp_import_batches
    SET source_identity_sha256 = LOWER(
      SHA2(CONCAT(source_sha256, ':', COALESCE(conversation_label, '')), 256)
    )
    WHERE source_identity_sha256 IS NULL
  `.execute(db);

  await sql`
    UPDATE whatsapp_import_requests AS requests
    INNER JOIN whatsapp_import_batches AS batches ON batches.id = requests.batch_id
    SET requests.request_hash = batches.source_identity_sha256
    WHERE requests.request_hash = batches.source_sha256
  `.execute(db);

  await sql`
    UPDATE source_records AS records
    INNER JOIN whatsapp_import_batches AS batches
      ON records.content_id = batches.container_content_id
    SET
      records.external_message_id = CONCAT('batch:', batches.source_identity_sha256),
      records.idempotency_key = LOWER(
        SHA2(CONCAT('whatsapp-export:', batches.source_identity_sha256, ':container'), 256)
      ),
      records.request_hash = batches.source_identity_sha256
    WHERE records.platform = 'whatsapp'
      AND records.integration = 'whatsapp_export'
      AND records.external_message_id = CONCAT('batch:', batches.source_sha256)
  `.execute(db);

  await sql`
    UPDATE source_records AS records
    INNER JOIN whatsapp_source_messages AS messages ON records.content_id = messages.content_id
    INNER JOIN whatsapp_import_batches AS batches ON batches.id = messages.batch_id
    SET
      records.external_message_id = CONCAT(
        batches.source_identity_sha256, ':message:', messages.sequence_no
      ),
      records.idempotency_key = LOWER(
        SHA2(
          CONCAT(
            'whatsapp-export:', batches.source_identity_sha256,
            ':message:', messages.sequence_no
          ),
          256
        )
      )
    WHERE records.platform = 'whatsapp'
      AND records.integration = 'whatsapp_export'
      AND records.external_message_id = CONCAT(
        batches.source_sha256, ':message:', messages.sequence_no
      )
  `.execute(db);

  await sql`
    UPDATE source_records AS records
    INNER JOIN (
      SELECT
        batches.source_sha256,
        batches.source_identity_sha256,
        messages.sequence_no,
        links.position
      FROM whatsapp_source_message_links AS links
      INNER JOIN whatsapp_source_messages AS messages ON messages.id = links.source_message_id
      INNER JOIN whatsapp_import_batches AS batches ON batches.id = messages.batch_id
    ) AS link_identities
      ON records.external_message_id = CONCAT(
        link_identities.source_sha256,
        ':message:', link_identities.sequence_no,
        ':link:', link_identities.position
      )
    SET
      records.external_message_id = CONCAT(
        link_identities.source_identity_sha256,
        ':message:', link_identities.sequence_no,
        ':link:', link_identities.position
      ),
      records.idempotency_key = LOWER(
        SHA2(
          CONCAT(
            'whatsapp-export:', link_identities.source_identity_sha256,
            ':message:', link_identities.sequence_no, ':link:', link_identities.position
          ),
          256
        )
      )
    WHERE records.platform = 'whatsapp'
      AND records.integration = 'whatsapp_export'
  `.execute(db);

  await sql`
    ALTER TABLE whatsapp_import_batches
      MODIFY COLUMN source_identity_sha256
        CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL
  `.execute(db);

  await sql`
    ALTER TABLE whatsapp_import_batches
      DROP INDEX IF EXISTS uq_whatsapp_import_source_sha256,
      ADD INDEX IF NOT EXISTS idx_whatsapp_import_source_sha256 (source_sha256),
      ADD UNIQUE INDEX IF NOT EXISTS uq_whatsapp_import_source_identity_sha256 (source_identity_sha256)
  `.execute(db);
}

export async function down(db: Kysely<DatabaseSchema>): Promise<void> {
  const duplicateRawHashes = await sql<{ source_sha256: string; batch_count: number }>`
    SELECT source_sha256, COUNT(*) AS batch_count
    FROM whatsapp_import_batches
    GROUP BY source_sha256
    HAVING COUNT(*) > 1
    LIMIT 1
  `.execute(db);

  if (duplicateRawHashes.rows.length > 0) {
    throw new Error(
      "Cannot safely downgrade WhatsApp conversation identity while identical raw archive bytes exist under different conversation labels.",
    );
  }

  await sql`
    UPDATE whatsapp_import_requests AS requests
    INNER JOIN whatsapp_import_batches AS batches ON batches.id = requests.batch_id
    SET requests.request_hash = batches.source_sha256
  `.execute(db);

  await sql`
    UPDATE source_records AS records
    INNER JOIN whatsapp_import_batches AS batches
      ON records.content_id = batches.container_content_id
    SET
      records.external_message_id = CONCAT('batch:', batches.source_sha256),
      records.idempotency_key = LOWER(
        SHA2(CONCAT('whatsapp-export:', batches.source_sha256, ':container'), 256)
      ),
      records.request_hash = batches.source_sha256
    WHERE records.platform = 'whatsapp'
      AND records.integration = 'whatsapp_export'
      AND records.external_message_id = CONCAT('batch:', batches.source_identity_sha256)
  `.execute(db);

  await sql`
    UPDATE source_records AS records
    INNER JOIN whatsapp_source_messages AS messages ON records.content_id = messages.content_id
    INNER JOIN whatsapp_import_batches AS batches ON batches.id = messages.batch_id
    SET
      records.external_message_id = CONCAT(
        batches.source_sha256, ':message:', messages.sequence_no
      ),
      records.idempotency_key = LOWER(
        SHA2(
          CONCAT('whatsapp-export:', batches.source_sha256, ':message:', messages.sequence_no),
          256
        )
      )
    WHERE records.platform = 'whatsapp'
      AND records.integration = 'whatsapp_export'
      AND records.external_message_id = CONCAT(
        batches.source_identity_sha256, ':message:', messages.sequence_no
      )
  `.execute(db);

  await sql`
    UPDATE source_records AS records
    INNER JOIN (
      SELECT
        batches.source_sha256,
        batches.source_identity_sha256,
        messages.sequence_no,
        links.position
      FROM whatsapp_source_message_links AS links
      INNER JOIN whatsapp_source_messages AS messages ON messages.id = links.source_message_id
      INNER JOIN whatsapp_import_batches AS batches ON batches.id = messages.batch_id
    ) AS link_identities
      ON records.external_message_id = CONCAT(
        link_identities.source_identity_sha256,
        ':message:', link_identities.sequence_no,
        ':link:', link_identities.position
      )
    SET
      records.external_message_id = CONCAT(
        link_identities.source_sha256,
        ':message:', link_identities.sequence_no,
        ':link:', link_identities.position
      ),
      records.idempotency_key = LOWER(
        SHA2(
          CONCAT(
            'whatsapp-export:', link_identities.source_sha256,
            ':message:', link_identities.sequence_no, ':link:', link_identities.position
          ),
          256
        )
      )
    WHERE records.platform = 'whatsapp'
      AND records.integration = 'whatsapp_export'
  `.execute(db);

  await sql`
    ALTER TABLE whatsapp_import_batches
      DROP INDEX IF EXISTS idx_whatsapp_import_source_sha256,
      DROP INDEX IF EXISTS uq_whatsapp_import_source_identity_sha256,
      ADD UNIQUE INDEX IF NOT EXISTS uq_whatsapp_import_source_sha256 (source_sha256),
      DROP COLUMN IF EXISTS source_identity_sha256
  `.execute(db);
}
