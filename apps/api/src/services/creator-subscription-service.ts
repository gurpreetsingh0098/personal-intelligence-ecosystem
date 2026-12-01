import { randomUUID } from "node:crypto";
import { sql, type Kysely } from "kysely";
import type {
  CreatorAccountDto,
  CreatorAttributionDto,
  CreatorDetailDto,
  CreatorProfileSnapshotDto,
  CreatorSubscriptionDto,
  CreatorSubscriptionStatus,
  CreatorWorkspaceItemDto,
} from "@pie/contracts/creator";
import { creatorPublicMetadataSchema } from "@pie/contracts/creator";
import type { ContentItemDto } from "@pie/contracts/content";
import type { DatabaseSchema } from "../db/types.js";
import { CreatorAccountNotFoundError } from "./creator-service.js";
import { listCreatorLabelsForCreators } from "./creator-label-service.js";

type CreatorAccountRow = {
  id: string;
  platform: string;
  platform_instance: string;
  external_account_id: string | null;
  canonical_identity_url: string | null;
  first_observed_at: Date;
  last_observed_at: Date;
  created_at: Date;
  updated_at: Date;
};

type CreatorProfileRow = {
  id: string;
  creator_account_id: string;
  source_record_id: string | null;
  handle: string | null;
  display_name: string | null;
  description: string | null;
  profile_url: string | null;
  website_url: string | null;
  avatar_url: string | null;
  banner_url: string | null;
  account_type: CreatorProfileSnapshotDto["accountType"];
  verified: boolean | null;
  language: string | null;
  public_metadata: string | null;
  snapshot_hash: string;
  adapter_name: string;
  adapter_version: string;
  observed_at: Date;
  created_at: Date;
};

type CreatorSubscriptionRow = {
  id: string;
  creator_account_id: string;
  status: CreatorSubscriptionStatus;
  followed_at: Date;
  paused_at: Date | null;
  unfollowed_at: Date | null;
  created_at: Date;
  updated_at: Date;
};

function iso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function toCreatorAccountDto(row: CreatorAccountRow): CreatorAccountDto {
  return {
    id: row.id,
    platform: row.platform,
    platformInstance: row.platform_instance || null,
    externalAccountId: row.external_account_id,
    canonicalIdentityUrl: row.canonical_identity_url,
    firstObservedAt: iso(row.first_observed_at),
    lastObservedAt: iso(row.last_observed_at),
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}

function toCreatorProfileSnapshotDto(row: CreatorProfileRow): CreatorProfileSnapshotDto {
  const rawMetadata: unknown =
    typeof row.public_metadata === "string" ? JSON.parse(row.public_metadata) : (row.public_metadata ?? {});
  return {
    id: row.id,
    creatorAccountId: row.creator_account_id,
    sourceRecordId: row.source_record_id,
    handle: row.handle,
    displayName: row.display_name,
    description: row.description,
    profileUrl: row.profile_url,
    websiteUrl: row.website_url,
    avatarUrl: row.avatar_url,
    bannerUrl: row.banner_url,
    accountType: row.account_type,
    verified: row.verified === null ? null : Boolean(row.verified),
    language: row.language,
    publicMetadata: creatorPublicMetadataSchema.parse(rawMetadata),
    snapshotHash: row.snapshot_hash,
    adapterName: row.adapter_name,
    adapterVersion: row.adapter_version,
    observedAt: iso(row.observed_at),
    createdAt: iso(row.created_at),
  };
}

function toCreatorSubscriptionDto(row: CreatorSubscriptionRow): CreatorSubscriptionDto {
  return {
    id: row.id,
    creatorAccountId: row.creator_account_id,
    status: row.status,
    followedAt: iso(row.followed_at),
    pausedAt: row.paused_at ? iso(row.paused_at) : null,
    unfollowedAt: row.unfollowed_at ? iso(row.unfollowed_at) : null,
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}

async function buildWorkspaceItems(
  db: Kysely<DatabaseSchema>,
  accounts: CreatorAccountRow[],
): Promise<CreatorWorkspaceItemDto[]> {
  if (accounts.length === 0) return [];
  const ids = accounts.map((account) => account.id);
  const [profileRows, subscriptionRows, attributionStats, labelsByCreator] = await Promise.all([
    db
      .selectFrom("creator_profile_snapshots")
      .selectAll()
      .where("creator_account_id", "in", ids)
      .orderBy("observed_at", "desc")
      .orderBy("created_at", "desc")
      .execute(),
    db.selectFrom("creator_subscriptions").selectAll().where("creator_account_id", "in", ids).execute(),
    db
      .selectFrom("content_creator_attributions")
      .select([
        "creator_account_id",
        sql<number>`COUNT(DISTINCT ${sql.ref("content_id")})`.as("content_count"),
        sql<Date | null>`MAX(${sql.ref("observed_at")})`.as("last_attributed_at"),
      ])
      .where("creator_account_id", "in", ids)
      .groupBy("creator_account_id")
      .execute(),
    listCreatorLabelsForCreators(db, ids),
  ]);

  const latestProfiles = new Map<string, CreatorProfileSnapshotDto>();
  for (const row of profileRows as CreatorProfileRow[]) {
    if (!latestProfiles.has(row.creator_account_id)) {
      latestProfiles.set(row.creator_account_id, toCreatorProfileSnapshotDto(row));
    }
  }
  const subscriptions = new Map(
    (subscriptionRows as CreatorSubscriptionRow[]).map((row) => [
      row.creator_account_id,
      toCreatorSubscriptionDto(row),
    ]),
  );
  const stats = new Map(
    attributionStats.map((row) => [
      row.creator_account_id,
      {
        count: Number(row.content_count),
        lastAt: row.last_attributed_at ? iso(row.last_attributed_at) : null,
      },
    ]),
  );

  return accounts.map((row) => {
    const stat = stats.get(row.id);
    return {
      account: toCreatorAccountDto(row),
      profile: latestProfiles.get(row.id) ?? null,
      subscription: subscriptions.get(row.id) ?? null,
      labels: labelsByCreator.get(row.id) ?? [],
      attributedContentCount: stat?.count ?? 0,
      lastAttributedAt: stat?.lastAt ?? null,
    };
  });
}

export class CreatorSubscriptionNotFoundError extends Error {
  constructor() {
    super("The creator is not currently followed in this library.");
    this.name = "CreatorSubscriptionNotFoundError";
  }
}

export async function listCreatorWorkspace(
  db: Kysely<DatabaseSchema>,
  options: {
    status: "all" | "active" | "paused" | "unfollowed" | "not_followed";
    query: string;
    labelId?: string | null;
    creatorAccountIds?: string[];
  },
): Promise<CreatorWorkspaceItemDto[]> {
  let accountQuery = db.selectFrom("creator_accounts").selectAll();
  if (options.status === "active" || options.status === "paused" || options.status === "unfollowed") {
    accountQuery = accountQuery.where(
      "id",
      "in",
      db
        .selectFrom("creator_subscriptions")
        .select("creator_account_id")
        .where("status", "=", options.status),
    );
  } else if (options.status === "not_followed") {
    accountQuery = accountQuery.where(
      "id",
      "not in",
      db.selectFrom("creator_subscriptions").select("creator_account_id"),
    );
  }

  if (options.labelId) {
    accountQuery = accountQuery.where(
      "id",
      "in",
      db
        .selectFrom("creator_label_assignments")
        .select("creator_account_id")
        .where("label_id", "=", options.labelId),
    );
  }

  if (options.creatorAccountIds !== undefined) {
    if (options.creatorAccountIds.length === 0) return [];
    accountQuery = accountQuery.where("id", "in", options.creatorAccountIds);
  }

  const accounts = (await accountQuery
    .orderBy("last_observed_at", "desc")
    .orderBy("id", "desc")
    .limit(250)
    .execute()) as CreatorAccountRow[];
  const items = await buildWorkspaceItems(db, accounts);
  if (options.creatorAccountIds !== undefined) {
    const positions = new Map(options.creatorAccountIds.map((id, index) => [id, index]));
    items.sort(
      (left, right) =>
        (positions.get(left.account.id) ?? Number.MAX_SAFE_INTEGER) -
        (positions.get(right.account.id) ?? Number.MAX_SAFE_INTEGER),
    );
  }
  const query = options.query.trim().toLocaleLowerCase();
  if (!query) return items;
  return items.filter((item) => {
    const searchable = [
      item.profile?.displayName ?? "",
      item.profile?.handle ?? "",
      item.account.platform,
      item.account.platformInstance ?? "",
      item.account.externalAccountId ?? "",
      item.account.canonicalIdentityUrl ?? "",
    ]
      .join(" ")
      .toLocaleLowerCase();
    return searchable.includes(query);
  });
}

export async function getCreatorDetail(
  db: Kysely<DatabaseSchema>,
  creatorAccountId: string,
): Promise<CreatorDetailDto | null> {
  const account = (await db
    .selectFrom("creator_accounts")
    .selectAll()
    .where("id", "=", creatorAccountId)
    .executeTakeFirst()) as CreatorAccountRow | undefined;
  if (!account) return null;

  const [creatorItems, profileRows, attributionRows] = await Promise.all([
    buildWorkspaceItems(db, [account]),
    db
      .selectFrom("creator_profile_snapshots")
      .selectAll()
      .where("creator_account_id", "=", creatorAccountId)
      .orderBy("observed_at", "desc")
      .orderBy("created_at", "desc")
      .limit(50)
      .execute(),
    db
      .selectFrom("content_creator_attributions as attribution")
      .innerJoin("content_items as content", "content.id", "attribution.content_id")
      .select([
        "attribution.id as attribution_id",
        "attribution.content_id as attribution_content_id",
        "attribution.creator_account_id as attribution_creator_account_id",
        "attribution.profile_snapshot_id as attribution_profile_snapshot_id",
        "attribution.source_record_id as attribution_source_record_id",
        "attribution.role as attribution_role",
        "attribution.observed_creator_name as attribution_observed_creator_name",
        "attribution.observed_profile_url as attribution_observed_profile_url",
        "attribution.extraction_method as attribution_extraction_method",
        "attribution.confidence as attribution_confidence",
        "attribution.evidence_locator as attribution_evidence_locator",
        "attribution.observed_at as attribution_observed_at",
        "attribution.created_at as attribution_created_at",
        "content.id as content_id",
        "content.kind as content_kind",
        "content.status as content_status",
        "content.title as content_title",
        "content.summary as content_summary",
        "content.raw_text as content_raw_text",
        "content.canonical_url as content_canonical_url",
        "content.created_at as content_created_at",
        "content.updated_at as content_updated_at",
      ])
      .where("attribution.creator_account_id", "=", creatorAccountId)
      .orderBy("attribution.observed_at", "desc")
      .orderBy("content.created_at", "desc")
      .limit(100)
      .execute(),
  ]);

  const attributedContent = attributionRows.map((row) => ({
    attribution: {
      id: row.attribution_id,
      contentId: row.attribution_content_id,
      creatorAccountId: row.attribution_creator_account_id,
      profileSnapshotId: row.attribution_profile_snapshot_id,
      sourceRecordId: row.attribution_source_record_id,
      role: row.attribution_role,
      observedCreatorName: row.attribution_observed_creator_name,
      observedProfileUrl: row.attribution_observed_profile_url,
      extractionMethod: row.attribution_extraction_method,
      confidence: row.attribution_confidence,
      evidenceLocator: row.attribution_evidence_locator,
      observedAt: iso(row.attribution_observed_at),
      createdAt: iso(row.attribution_created_at),
    } satisfies CreatorAttributionDto,
    content: {
      id: row.content_id,
      kind: row.content_kind,
      status: row.content_status,
      title: row.content_title,
      summary: row.content_summary,
      rawText: row.content_raw_text,
      canonicalUrl: row.content_canonical_url,
      createdAt: iso(row.content_created_at),
      updatedAt: iso(row.content_updated_at),
    } satisfies ContentItemDto,
  }));

  const creator = creatorItems[0];
  if (!creator) return null;

  return {
    creator,
    profileHistory: (profileRows as CreatorProfileRow[]).map(toCreatorProfileSnapshotDto),
    attributedContent,
  };
}

export async function followCreator(
  db: Kysely<DatabaseSchema>,
  creatorAccountId: string,
): Promise<CreatorSubscriptionDto> {
  const account = await db
    .selectFrom("creator_accounts")
    .select("id")
    .where("id", "=", creatorAccountId)
    .executeTakeFirst();
  if (!account) throw new CreatorAccountNotFoundError();

  const existing = (await db
    .selectFrom("creator_subscriptions")
    .selectAll()
    .where("creator_account_id", "=", creatorAccountId)
    .executeTakeFirst()) as CreatorSubscriptionRow | undefined;

  if (existing) {
    if (existing.status === "unfollowed") {
      await db
        .updateTable("creator_subscriptions")
        .set({ status: "active", followed_at: new Date(), paused_at: null, unfollowed_at: null })
        .where("id", "=", existing.id)
        .execute();
      const refreshed = (await db
        .selectFrom("creator_subscriptions")
        .selectAll()
        .where("id", "=", existing.id)
        .executeTakeFirstOrThrow()) as CreatorSubscriptionRow;
      return toCreatorSubscriptionDto(refreshed);
    }
    return toCreatorSubscriptionDto(existing);
  }

  const id = randomUUID();
  try {
    await db
      .insertInto("creator_subscriptions")
      .values({
        id,
        creator_account_id: creatorAccountId,
        status: "active",
        followed_at: new Date(),
        paused_at: null,
        unfollowed_at: null,
      })
      .execute();
  } catch (error) {
    const candidate = error as { code?: unknown; errno?: unknown };
    if (candidate?.code !== "ER_DUP_ENTRY" && candidate?.errno !== 1062) throw error;
    const concurrent = (await db
      .selectFrom("creator_subscriptions")
      .selectAll()
      .where("creator_account_id", "=", creatorAccountId)
      .executeTakeFirst()) as CreatorSubscriptionRow | undefined;
    if (!concurrent) throw error;
    return toCreatorSubscriptionDto(concurrent);
  }

  const created = (await db
    .selectFrom("creator_subscriptions")
    .selectAll()
    .where("id", "=", id)
    .executeTakeFirstOrThrow()) as CreatorSubscriptionRow;
  return toCreatorSubscriptionDto(created);
}

export async function setCreatorFollowStatus(
  db: Kysely<DatabaseSchema>,
  creatorAccountId: string,
  status: "active" | "paused",
): Promise<CreatorSubscriptionDto> {
  const existing = (await db
    .selectFrom("creator_subscriptions")
    .selectAll()
    .where("creator_account_id", "=", creatorAccountId)
    .executeTakeFirst()) as CreatorSubscriptionRow | undefined;
  if (!existing || existing.status === "unfollowed") throw new CreatorSubscriptionNotFoundError();

  await db
    .updateTable("creator_subscriptions")
    .set({
      status,
      paused_at: status === "paused" ? new Date() : null,
      unfollowed_at: null,
    })
    .where("id", "=", existing.id)
    .execute();
  const updated = (await db
    .selectFrom("creator_subscriptions")
    .selectAll()
    .where("id", "=", existing.id)
    .executeTakeFirstOrThrow()) as CreatorSubscriptionRow;
  return toCreatorSubscriptionDto(updated);
}

export async function unfollowCreator(
  db: Kysely<DatabaseSchema>,
  creatorAccountId: string,
): Promise<CreatorSubscriptionDto | null> {
  const existing = (await db
    .selectFrom("creator_subscriptions")
    .selectAll()
    .where("creator_account_id", "=", creatorAccountId)
    .executeTakeFirst()) as CreatorSubscriptionRow | undefined;
  if (!existing) return null;
  if (existing.status !== "unfollowed") {
    await db
      .updateTable("creator_subscriptions")
      .set({ status: "unfollowed", paused_at: null, unfollowed_at: new Date() })
      .where("id", "=", existing.id)
      .execute();
  }
  const updated = (await db
    .selectFrom("creator_subscriptions")
    .selectAll()
    .where("id", "=", existing.id)
    .executeTakeFirstOrThrow()) as CreatorSubscriptionRow;
  return toCreatorSubscriptionDto(updated);
}
