import { sql, type Kysely } from "kysely";
import type { DatabaseSchema } from "../types.js";

export async function up(db: Kysely<DatabaseSchema>): Promise<void> {
  const setting = await sql<{ enabled: number | string }>`
    SELECT @@GLOBAL.innodb_ft_enable_stopword AS enabled
  `.execute(db);

  if (Number(setting.rows[0]?.enabled ?? 1) !== 0) {
    throw new Error(
      "MariaDB must have innodb_ft_enable_stopword=OFF before creating the content full-text indexes.",
    );
  }

  await sql`
    ALTER TABLE content_items
    ADD FULLTEXT INDEX ft_content_items_search (title, summary, raw_text, canonical_url)
  `.execute(db);

  await sql`
    ALTER TABLE web_extractions
    ADD FULLTEXT INDEX ft_web_extractions_search (title, extracted_text)
  `.execute(db);
}

export async function down(db: Kysely<DatabaseSchema>): Promise<void> {
  await sql`ALTER TABLE web_extractions DROP INDEX ft_web_extractions_search`.execute(db);
  await sql`ALTER TABLE content_items DROP INDEX ft_content_items_search`.execute(db);
}
