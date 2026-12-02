import { sql, type Kysely } from "kysely";
import type { DatabaseSchema } from "../types.js";

export async function up(db: Kysely<DatabaseSchema>): Promise<void> {
  await sql`
    CREATE TABLE processing_jobs (
      id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      content_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      job_type VARCHAR(64) NOT NULL,
      status VARCHAR(24) NOT NULL DEFAULT 'queued',
      idempotency_key CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      attempt_count SMALLINT UNSIGNED NOT NULL DEFAULT 0,
      max_attempts SMALLINT UNSIGNED NOT NULL DEFAULT 3,
      progress_percent TINYINT UNSIGNED NULL,
      progress_message VARCHAR(512) NULL,
      error_code VARCHAR(80) NULL,
      error_message VARCHAR(512) NULL,
      result_ref CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
      available_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      claimed_at DATETIME(3) NULL,
      started_at DATETIME(3) NULL,
      finished_at DATETIME(3) NULL,
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
        ON UPDATE CURRENT_TIMESTAMP(3),
      PRIMARY KEY (id),
      UNIQUE KEY uq_processing_jobs_idempotency_key (idempotency_key),
      KEY idx_processing_jobs_status_available (status, available_at, created_at),
      KEY idx_processing_jobs_content_created (content_id, created_at),
      CONSTRAINT fk_processing_jobs_content
        FOREIGN KEY (content_id) REFERENCES content_items(id) ON DELETE CASCADE,
      CONSTRAINT chk_processing_jobs_attempts
        CHECK (max_attempts > 0 AND attempt_count <= max_attempts),
      CONSTRAINT chk_processing_jobs_progress
        CHECK (progress_percent IS NULL OR progress_percent <= 100)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `.execute(db);

  await sql`
    CREATE TABLE processing_job_events (
      id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      job_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      event_sequence SMALLINT UNSIGNED NOT NULL,
      event_type VARCHAR(32) NOT NULL,
      from_status VARCHAR(24) NULL,
      to_status VARCHAR(24) NULL,
      progress_percent TINYINT UNSIGNED NULL,
      message VARCHAR(512) NOT NULL,
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      PRIMARY KEY (id),
      UNIQUE KEY uq_processing_job_events_sequence (job_id, event_sequence),
      KEY idx_processing_job_events_job_created (job_id, event_sequence),
      CONSTRAINT fk_processing_job_events_job
        FOREIGN KEY (job_id) REFERENCES processing_jobs(id) ON DELETE CASCADE,
      CONSTRAINT chk_processing_job_events_progress
        CHECK (progress_percent IS NULL OR progress_percent <= 100)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `.execute(db);
}

export async function down(db: Kysely<DatabaseSchema>): Promise<void> {
  await sql`DROP TABLE IF EXISTS processing_job_events`.execute(db);
  await sql`DROP TABLE IF EXISTS processing_jobs`.execute(db);
}
