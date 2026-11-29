import { sql } from "kysely";

export async function up(db) {
  // MariaDB-specific vector DDL remains explicit SQL rather than being
  // approximated by a generic MySQL schema generator.
  await sql`
    CREATE TABLE pie_kysely_vector_records (
      id BIGINT UNSIGNED NOT NULL PRIMARY KEY,
      title VARCHAR(120) NOT NULL,
      embedding VECTOR(8) NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB
  `.execute(db);

  await sql`
    ALTER TABLE pie_kysely_vector_records
    ADD VECTOR INDEX (embedding) M=16 DISTANCE=cosine
  `.execute(db);
}

export async function down(db) {
  await sql`DROP TABLE IF EXISTS pie_kysely_vector_records`.execute(db);
}
