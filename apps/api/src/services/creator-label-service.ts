import { randomUUID } from "node:crypto";
import { sql, type Kysely } from "kysely";
import type {
  CreatorLabelDto,
  CreatorLabelInput,
  CreatorLabelSummaryDto,
  CreatorLabelUpdateInput,
} from "@pie/contracts/creator";
import { creatorLabelInputSchema, creatorLabelUpdateSchema } from "@pie/contracts/creator";
import type { DatabaseSchema } from "../db/types.js";
import { CreatorAccountNotFoundError } from "./creator-service.js";

type CreatorLabelRow = {
  id: string;
  name: string;
  color: CreatorLabelDto["color"];
  created_at: Date;
  updated_at: Date;
};

function iso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function isDuplicateKeyError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const candidate = error as { code?: unknown; errno?: unknown };
  return candidate.code === "ER_DUP_ENTRY" || candidate.errno === 1062;
}

function toCreatorLabelDto(row: CreatorLabelRow): CreatorLabelDto {
  return {
    id: row.id,
    name: row.name,
    color: row.color,
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}

export class CreatorLabelNotFoundError extends Error {
  constructor() {
    super("The creator label does not exist.");
    this.name = "CreatorLabelNotFoundError";
  }
}

export class CreatorLabelConflictError extends Error {
  constructor() {
    super("A creator label with that name already exists.");
    this.name = "CreatorLabelConflictError";
  }
}

export async function listCreatorLabels(
  db: Kysely<DatabaseSchema>,
): Promise<CreatorLabelSummaryDto[]> {
  const rows = await db
    .selectFrom("creator_labels as label")
    .leftJoin("creator_label_assignments as assignment", "assignment.label_id", "label.id")
    .select([
      "label.id",
      "label.name",
      "label.color",
      "label.created_at",
      "label.updated_at",
      sql<number>`COUNT(DISTINCT ${sql.ref("assignment.creator_account_id")})`.as("creator_count"),
    ])
    .groupBy([
      "label.id",
      "label.name",
      "label.color",
      "label.created_at",
      "label.updated_at",
    ])
    .orderBy("label.name", "asc")
    .execute();

  return rows.map((row) => ({
    ...toCreatorLabelDto(row as CreatorLabelRow),
    creatorCount: Number(row.creator_count),
  }));
}

export async function listCreatorLabelsForCreators(
  db: Kysely<DatabaseSchema>,
  creatorAccountIds: string[],
): Promise<Map<string, CreatorLabelDto[]>> {
  const result = new Map<string, CreatorLabelDto[]>();
  if (creatorAccountIds.length === 0) return result;

  const rows = await db
    .selectFrom("creator_label_assignments as assignment")
    .innerJoin("creator_labels as label", "label.id", "assignment.label_id")
    .select([
      "assignment.creator_account_id",
      "label.id",
      "label.name",
      "label.color",
      "label.created_at",
      "label.updated_at",
    ])
    .where("assignment.creator_account_id", "in", creatorAccountIds)
    .orderBy("label.name", "asc")
    .execute();

  for (const row of rows) {
    const labels = result.get(row.creator_account_id) ?? [];
    labels.push(toCreatorLabelDto(row as CreatorLabelRow));
    result.set(row.creator_account_id, labels);
  }
  return result;
}

export async function createCreatorLabel(
  db: Kysely<DatabaseSchema>,
  input: CreatorLabelInput,
): Promise<CreatorLabelDto> {
  const parsed = creatorLabelInputSchema.parse(input);
  const id = randomUUID();
  try {
    await db
      .insertInto("creator_labels")
      .values({
        id,
        name: parsed.name,
        color: parsed.color,
      })
      .execute();
  } catch (error) {
    if (isDuplicateKeyError(error)) throw new CreatorLabelConflictError();
    throw error;
  }

  const created = (await db
    .selectFrom("creator_labels")
    .selectAll()
    .where("id", "=", id)
    .executeTakeFirstOrThrow()) as CreatorLabelRow;
  return toCreatorLabelDto(created);
}

export async function updateCreatorLabel(
  db: Kysely<DatabaseSchema>,
  labelId: string,
  input: CreatorLabelUpdateInput,
): Promise<CreatorLabelDto> {
  const parsed = creatorLabelUpdateSchema.parse(input);
  const existing = (await db
    .selectFrom("creator_labels")
    .selectAll()
    .where("id", "=", labelId)
    .executeTakeFirst()) as CreatorLabelRow | undefined;
  if (!existing) throw new CreatorLabelNotFoundError();

  try {
    await db
      .updateTable("creator_labels")
      .set({
        name: parsed.name ?? existing.name,
        color: parsed.color ?? existing.color,
        updated_at: new Date(),
      })
      .where("id", "=", labelId)
      .execute();
  } catch (error) {
    if (isDuplicateKeyError(error)) throw new CreatorLabelConflictError();
    throw error;
  }

  const updated = (await db
    .selectFrom("creator_labels")
    .selectAll()
    .where("id", "=", labelId)
    .executeTakeFirstOrThrow()) as CreatorLabelRow;
  return toCreatorLabelDto(updated);
}

export async function deleteCreatorLabel(db: Kysely<DatabaseSchema>, labelId: string): Promise<void> {
  const result = await db.deleteFrom("creator_labels").where("id", "=", labelId).executeTakeFirst();
  if (Number(result.numDeletedRows) === 0) throw new CreatorLabelNotFoundError();
}

export async function assignCreatorLabel(
  db: Kysely<DatabaseSchema>,
  creatorAccountId: string,
  labelId: string,
): Promise<void> {
  const [account, label, assignment] = await Promise.all([
    db
      .selectFrom("creator_accounts")
      .select("id")
      .where("id", "=", creatorAccountId)
      .executeTakeFirst(),
    db.selectFrom("creator_labels").select("id").where("id", "=", labelId).executeTakeFirst(),
    db
      .selectFrom("creator_label_assignments")
      .select("creator_account_id")
      .where("creator_account_id", "=", creatorAccountId)
      .where("label_id", "=", labelId)
      .executeTakeFirst(),
  ]);

  if (!account) throw new CreatorAccountNotFoundError();
  if (!label) throw new CreatorLabelNotFoundError();
  if (assignment) return;

  try {
    await db
      .insertInto("creator_label_assignments")
      .values({
        creator_account_id: creatorAccountId,
        label_id: labelId,
        assigned_at: new Date(),
      })
      .execute();
  } catch (error) {
    // The composite primary key makes concurrent assignment requests idempotent.
    if (!isDuplicateKeyError(error)) throw error;
  }
}

export async function removeCreatorLabelAssignment(
  db: Kysely<DatabaseSchema>,
  creatorAccountId: string,
  labelId: string,
): Promise<void> {
  const [account, label] = await Promise.all([
    db
      .selectFrom("creator_accounts")
      .select("id")
      .where("id", "=", creatorAccountId)
      .executeTakeFirst(),
    db.selectFrom("creator_labels").select("id").where("id", "=", labelId).executeTakeFirst(),
  ]);
  if (!account) throw new CreatorAccountNotFoundError();
  if (!label) throw new CreatorLabelNotFoundError();

  await db
    .deleteFrom("creator_label_assignments")
    .where("creator_account_id", "=", creatorAccountId)
    .where("label_id", "=", labelId)
    .execute();
}
