import { promises as fs } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { FileMigrationProvider, Migrator } from "kysely/migration";
import type { Kysely } from "kysely";
import { appConfig } from "../config.js";
import { createDatabase } from "./database.js";
import type { DatabaseSchema } from "./types.js";

const migrationsDirectory = fileURLToPath(new URL("./migrations/", import.meta.url));

export async function migrateDatabase(db: Kysely<DatabaseSchema>): Promise<string[]> {
  const migrator = new Migrator({
    db,
    provider: new FileMigrationProvider({
      fs: { readdir: (directoryPath) => fs.readdir(directoryPath) },
      path: { join },
      migrationFolder: migrationsDirectory,
      import: (filePath) => import(pathToFileURL(filePath).href)
    }),
    // MariaDB DDL implicitly commits, so avoid promising transactional DDL rollback.
    disableTransactions: true
  });

  const result = await migrator.migrateToLatest();
  if (result.error) throw result.error;

  const failures = (result.results ?? []).filter((item) => item.status !== "Success");
  if (failures.length > 0) {
    throw new Error(
      `Migration failure: ${failures.map((item) => item.migrationName).join(", ")}`
    );
  }

  return (result.results ?? [])
    .filter((item) => item.status === "Success")
    .map((item) => item.migrationName);
}

async function main(): Promise<void> {
  const db = createDatabase(appConfig);
  try {
    const migrated = await migrateDatabase(db);
    if (migrated.length === 0) {
      process.stdout.write("Database schema is already up to date.\n");
    } else {
      for (const migration of migrated) {
        process.stdout.write(`Applied migration: ${migration}\n`);
      }
    }
  } finally {
    await db.destroy();
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  main().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : "Unknown migration error";
    process.stderr.write(`Database migration failed: ${message}\n`);
    process.exitCode = 1;
  });
}
