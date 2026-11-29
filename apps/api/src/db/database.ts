import { createPool } from "mysql2";
import { Kysely, MysqlDialect, sql } from "kysely";
import type { AppConfig } from "../config.js";
import type { DatabaseSchema } from "./types.js";

export function createDatabase(
  config: Pick<
    AppConfig,
    | "MARIADB_HOST"
    | "MARIADB_PORT"
    | "MARIADB_USER"
    | "MARIADB_PASSWORD"
    | "MARIADB_DATABASE"
    | "MARIADB_CONNECTION_LIMIT"
  >,
): Kysely<DatabaseSchema> {
  const pool = createPool({
    host: config.MARIADB_HOST,
    port: config.MARIADB_PORT,
    user: config.MARIADB_USER,
    password: config.MARIADB_PASSWORD,
    database: config.MARIADB_DATABASE,
    waitForConnections: true,
    connectionLimit: config.MARIADB_CONNECTION_LIMIT,
    connectTimeout: 15_000,
    queueLimit: 0,
    timezone: "Z",
    enableKeepAlive: true,
    keepAliveInitialDelay: 0,
  });

  return new Kysely<DatabaseSchema>({
    dialect: new MysqlDialect({ pool }),
  });
}

export async function pingDatabase(db: Kysely<DatabaseSchema>): Promise<void> {
  await sql`SELECT 1 AS ready`.execute(db);
}
