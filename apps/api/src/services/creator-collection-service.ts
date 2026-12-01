import { randomUUID } from "node:crypto";
import type { Kysely } from "kysely";
import type {
  CreatorCollectionDto,
  CreatorCollectionInput,
  CreatorCollectionSummaryDto,
  CreatorCollectionUpdateInput,
} from "@pie/contracts/creator";
import {
  creatorCollectionInputSchema,
  creatorCollectionUpdateSchema,
} from "@pie/contracts/creator";
import type { DatabaseSchema } from "../db/types.js";
import { CreatorAccountNotFoundError } from "./creator-service.js";

export const MAX_CREATOR_COLLECTION_MEMBERS = 250;

type CreatorCollectionRow = {
  id: string;
  name: string;
  description: string | null;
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

function toCreatorCollectionDto(
  row: CreatorCollectionRow,
  creatorCount = 0,
): CreatorCollectionDto {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    creatorCount,
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}

export class CreatorCollectionNotFoundError extends Error {
  constructor() {
    super("The creator collection does not exist.");
    this.name = "CreatorCollectionNotFoundError";
  }
}

export class CreatorCollectionConflictError extends Error {
  constructor() {
    super("A creator collection with that name already exists.");
    this.name = "CreatorCollectionConflictError";
  }
}

export class CreatorCollectionMemberLimitError extends Error {
  constructor() {
    super("A creator collection can contain at most 250 creators.");
    this.name = "CreatorCollectionMemberLimitError";
  }
}

export class CreatorCollectionOrderConflictError extends Error {
  constructor() {
    super("The collection membership changed. Reload the collection before reordering it.");
    this.name = "CreatorCollectionOrderConflictError";
  }
}

export async function listCreatorCollections(
  db: Kysely<DatabaseSchema>,
): Promise<CreatorCollectionSummaryDto[]> {
  const [collectionRows, memberRows] = await Promise.all([
    db.selectFrom("creator_collections").selectAll().orderBy("name", "asc").execute(),
    db.selectFrom("creator_collection_members").select("collection_id").execute(),
  ]);
  const counts = new Map<string, number>();
  for (const member of memberRows) {
    counts.set(member.collection_id, (counts.get(member.collection_id) ?? 0) + 1);
  }

  return (collectionRows as CreatorCollectionRow[]).map((row) =>
    toCreatorCollectionDto(row, counts.get(row.id) ?? 0),
  );
}

export async function listCreatorCollectionCreatorIds(
  db: Kysely<DatabaseSchema>,
  collectionId: string,
): Promise<string[] | null> {
  const collection = await db
    .selectFrom("creator_collections")
    .select("id")
    .where("id", "=", collectionId)
    .executeTakeFirst();
  if (!collection) return null;

  const rows = await db
    .selectFrom("creator_collection_members")
    .select("creator_account_id")
    .where("collection_id", "=", collectionId)
    .orderBy("sort_order", "asc")
    .orderBy("added_at", "asc")
    .orderBy("creator_account_id", "asc")
    .execute();

  return rows.map((row) => row.creator_account_id);
}

export async function createCreatorCollection(
  db: Kysely<DatabaseSchema>,
  input: CreatorCollectionInput,
): Promise<CreatorCollectionDto> {
  const parsed = creatorCollectionInputSchema.parse(input);
  const id = randomUUID();
  try {
    await db
      .insertInto("creator_collections")
      .values({
        id,
        name: parsed.name,
        description: parsed.description?.trim() || null,
      })
      .execute();
  } catch (error) {
    if (isDuplicateKeyError(error)) throw new CreatorCollectionConflictError();
    throw error;
  }

  const created = (await db
    .selectFrom("creator_collections")
    .selectAll()
    .where("id", "=", id)
    .executeTakeFirstOrThrow()) as CreatorCollectionRow;
  return toCreatorCollectionDto(created);
}

export async function updateCreatorCollection(
  db: Kysely<DatabaseSchema>,
  collectionId: string,
  input: CreatorCollectionUpdateInput,
): Promise<CreatorCollectionDto> {
  const parsed = creatorCollectionUpdateSchema.parse(input);
  const existing = (await db
    .selectFrom("creator_collections")
    .selectAll()
    .where("id", "=", collectionId)
    .executeTakeFirst()) as CreatorCollectionRow | undefined;
  if (!existing) throw new CreatorCollectionNotFoundError();

  try {
    await db
      .updateTable("creator_collections")
      .set({
        name: parsed.name ?? existing.name,
        description:
          parsed.description === undefined ? existing.description : parsed.description?.trim() || null,
        updated_at: new Date(),
      })
      .where("id", "=", collectionId)
      .execute();
  } catch (error) {
    if (isDuplicateKeyError(error)) throw new CreatorCollectionConflictError();
    throw error;
  }

  const [updated, members] = await Promise.all([
    db
      .selectFrom("creator_collections")
      .selectAll()
      .where("id", "=", collectionId)
      .executeTakeFirstOrThrow(),
    db
      .selectFrom("creator_collection_members")
      .select("creator_account_id")
      .where("collection_id", "=", collectionId)
      .execute(),
  ]);
  return toCreatorCollectionDto(updated as CreatorCollectionRow, members.length);
}

export async function deleteCreatorCollection(
  db: Kysely<DatabaseSchema>,
  collectionId: string,
): Promise<void> {
  const result = await db
    .deleteFrom("creator_collections")
    .where("id", "=", collectionId)
    .executeTakeFirst();
  if (Number(result.numDeletedRows) === 0) throw new CreatorCollectionNotFoundError();
}

export async function addCreatorToCollection(
  db: Kysely<DatabaseSchema>,
  collectionId: string,
  creatorAccountId: string,
): Promise<void> {
  await db.transaction().execute(async (transaction) => {
    const collection = await transaction
      .selectFrom("creator_collections")
      .select("id")
      .where("id", "=", collectionId)
      .forUpdate()
      .executeTakeFirst();
    if (!collection) throw new CreatorCollectionNotFoundError();

    const creator = await transaction
      .selectFrom("creator_accounts")
      .select("id")
      .where("id", "=", creatorAccountId)
      .executeTakeFirst();
    if (!creator) throw new CreatorAccountNotFoundError();

    const existing = await transaction
      .selectFrom("creator_collection_members")
      .select("creator_account_id")
      .where("collection_id", "=", collectionId)
      .where("creator_account_id", "=", creatorAccountId)
      .executeTakeFirst();
    if (existing) return;

    const memberRows = await transaction
      .selectFrom("creator_collection_members")
      .select("sort_order")
      .where("collection_id", "=", collectionId)
      .orderBy("sort_order", "desc")
      .execute();
    if (memberRows.length >= MAX_CREATOR_COLLECTION_MEMBERS) {
      throw new CreatorCollectionMemberLimitError();
    }
    const lastMember = memberRows[0];
    const nextPosition = lastMember ? lastMember.sort_order + 1 : 0;

    await transaction
      .insertInto("creator_collection_members")
      .values({
        collection_id: collectionId,
        creator_account_id: creatorAccountId,
        sort_order: nextPosition,
        added_at: new Date(),
      })
      .execute();
  });
}

export async function removeCreatorFromCollection(
  db: Kysely<DatabaseSchema>,
  collectionId: string,
  creatorAccountId: string,
): Promise<void> {
  await db.transaction().execute(async (transaction) => {
    const collection = await transaction
      .selectFrom("creator_collections")
      .select("id")
      .where("id", "=", collectionId)
      .forUpdate()
      .executeTakeFirst();
    if (!collection) throw new CreatorCollectionNotFoundError();

    const creator = await transaction
      .selectFrom("creator_accounts")
      .select("id")
      .where("id", "=", creatorAccountId)
      .executeTakeFirst();
    if (!creator) throw new CreatorAccountNotFoundError();

    await transaction
      .deleteFrom("creator_collection_members")
      .where("collection_id", "=", collectionId)
      .where("creator_account_id", "=", creatorAccountId)
      .execute();
  });
}

export async function reorderCreatorCollection(
  db: Kysely<DatabaseSchema>,
  collectionId: string,
  creatorAccountIds: string[],
): Promise<void> {
  await db.transaction().execute(async (transaction) => {
    const collection = await transaction
      .selectFrom("creator_collections")
      .select("id")
      .where("id", "=", collectionId)
      .forUpdate()
      .executeTakeFirst();
    if (!collection) throw new CreatorCollectionNotFoundError();

    const members = await transaction
      .selectFrom("creator_collection_members")
      .select("creator_account_id")
      .where("collection_id", "=", collectionId)
      .orderBy("sort_order", "asc")
      .orderBy("added_at", "asc")
      .forUpdate()
      .execute();

    const currentIds = new Set(members.map((member) => member.creator_account_id));
    const requestedIds = new Set(creatorAccountIds);
    if (
      creatorAccountIds.length !== members.length ||
      requestedIds.size !== creatorAccountIds.length ||
      requestedIds.size !== currentIds.size ||
      creatorAccountIds.some((id) => !currentIds.has(id))
    ) {
      throw new CreatorCollectionOrderConflictError();
    }

    for (const [position, creatorAccountId] of creatorAccountIds.entries()) {
      await transaction
        .updateTable("creator_collection_members")
        .set({ sort_order: position })
        .where("collection_id", "=", collectionId)
        .where("creator_account_id", "=", creatorAccountId)
        .execute();
    }
  });
}
