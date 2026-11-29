import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createPool } from "mysql2";
import { Kysely, MysqlDialect, sql } from "kysely";
import { FileMigrationProvider, Migrator } from "kysely/migration";

const directory = dirname(fileURLToPath(import.meta.url));

async function readEnvFile(filePath) {
  try {
    const content = await fs.readFile(filePath, "utf8");
    const values = {};
    for (const rawLine of content.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith("#") || !line.includes("=")) continue;
      const separator = line.indexOf("=");
      const key = line.slice(0, separator).trim();
      const value = line.slice(separator + 1).trim().replace(/^["']|["']$/g, "");
      values[key] = value;
    }
    return values;
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "ENOENT") {
      return {};
    }
    throw error;
  }
}

const envFile = await readEnvFile(join(directory, "../../../infra/.env"));
const setting = (name, fallback = "") => process.env[name] ?? envFile[name] ?? fallback;
const config = {
  host: setting("MARIADB_HOST", "127.0.0.1"),
  port: Number(setting("MARIADB_PORT", "3307")),
  user: setting("MARIADB_USER", "app"),
  password: setting("MARIADB_PASSWORD"),
  database: setting("MARIADB_DATABASE", "personal_intelligence"),
};

if (!config.password) {
  throw new Error("MARIADB_PASSWORD is missing. Configure infra/.env or environment variables.");
}

// Kysely's built-in MysqlDialect consumes mysql2's callback-style Pool.
// Kysely wraps connection/query callbacks in Promises internally.
const pool = createPool({
  host: config.host,
  port: config.port,
  user: config.user,
  password: config.password,
  database: config.database,
  waitForConnections: true,
  connectionLimit: 4,
  connectTimeout: 15000,
  queueLimit: 0,
  enableKeepAlive: true,
  keepAliveInitialDelay: 0,
});

const db = new Kysely({
  dialect: new MysqlDialect({ pool }),
});

const promisesFileSystem = {
  readdir: (directoryPath) => fs.readdir(directoryPath),
};

async function migrateToLatest() {
  const migrator = new Migrator({
    db,
    provider: new FileMigrationProvider({
      fs: promisesFileSystem,
      path: { join },
      migrationFolder: join(directory, "migrations"),
      // Use file URLs so native ESM works with absolute Windows paths.
      import: (filePath) => import(pathToFileURL(filePath).href),
    }),
    // MariaDB DDL implicitly commits.
    disableTransactions: true,
  });

  const result = await migrator.migrateToLatest();
  if (result.error) throw result.error;

  const failures = (result.results ?? []).filter((item) => item.status !== "Success");
  if (failures.length > 0) {
    throw new Error(
      "Kysely migration failure: " + failures.map((item) => item.migrationName).join(", "),
    );
  }

  assert.ok((result.results ?? []).length >= 1, "expected at least one migration to execute");
  return result.results ?? [];
}

async function main() {
  console.log("POC 1/5: connect to MariaDB using mysql2 callback pool");
  const versionRows = await sql`SELECT VERSION() AS version`.execute(db);
  console.log("Connected to MariaDB " + versionRows.rows[0].version + " using mysql2 + Kysely.");

  console.log("POC 2/5: run Kysely FileMigrationProvider and Migrator");
  const migrations = await migrateToLatest();
  console.log("PASS: Kysely applied " + migrations.length + " migration(s).");

  console.log("POC 3/5: exercise native MariaDB vector DDL and typed query");
  const vectorA = "[1,0,0,0,0,0,0,0]";
  const vectorB = "[0,1,0,0,0,0,0,0]";

  await sql`
    INSERT INTO pie_kysely_vector_records (id, title, embedding)
    VALUES
      (1, "known nearest vector", VEC_FromText(${vectorA})),
      (2, "orthogonal vector", VEC_FromText(${vectorB}))
  `.execute(db);

  const relational = await db
    .selectFrom("pie_kysely_vector_records")
    .select(["id", "title"])
    .where("id", "=", 1)
    .executeTakeFirstOrThrow();

  assert.equal(Number(relational.id), 1);
  assert.equal(relational.title, "known nearest vector");
  console.log("PASS: Kysely typed SELECT query executed.");

  console.log("POC 4/5: query MariaDB native VECTOR functions");
  const vectorResults = await sql`
    SELECT
      id,
      title,
      VEC_DISTANCE_COSINE(embedding, VEC_FromText(${vectorA})) AS distance
    FROM pie_kysely_vector_records
    ORDER BY VEC_DISTANCE_COSINE(embedding, VEC_FromText(${vectorA})) ASC
    LIMIT 1
  `.execute(db);

  assert.equal(vectorResults.rows.length, 1);
  assert.equal(Number(vectorResults.rows[0].id), 1);
  assert.ok(Math.abs(Number(vectorResults.rows[0].distance)) < 0.000001);
  console.log("PASS: MariaDB native VECTOR functions execute through Kysely + mysql2.");

  console.log("POC 5/5: verify MariaDB native vector index selection");
  const explain = await sql`
    EXPLAIN
    SELECT id
    FROM pie_kysely_vector_records
    ORDER BY VEC_DISTANCE_COSINE(embedding, VEC_FromText(${vectorA})) ASC
    LIMIT 1
  `.execute(db);

  assert.equal(explain.rows[0].key, "embedding");
  console.log("PASS: EXPLAIN selected the MariaDB native VECTOR index.");
  console.log("ALL MARIADB / MYSQL2 / KYSELY POC CHECKS PASSED.");
}

try {
  await main();
} finally {
  // This script runs only against the dedicated disposable POC database.
  await sql`DROP TABLE IF EXISTS pie_kysely_vector_records`.execute(db).catch(() => undefined);
  await sql`DROP TABLE IF EXISTS kysely_migration_lock`.execute(db).catch(() => undefined);
  await sql`DROP TABLE IF EXISTS kysely_migration`.execute(db).catch(() => undefined);
  await db.destroy();
}
