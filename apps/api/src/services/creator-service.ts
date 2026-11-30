import { createHash, randomUUID } from "node:crypto";
import {
  creatorAccountInputSchema,
  creatorAttributionInputSchema,
  creatorProfileSnapshotInputSchema,
  creatorPublicMetadataSchema,
} from "@pie/contracts/creator";
import type { ArticleAuthorProfileDto } from "@pie/contracts/content";
import type {
  CreatorAccountDto,
  CreatorAccountInput,
  CreatorAttributionDto,
  CreatorAttributionInput,
  CreatorProfileSnapshotDto,
  CreatorProfileSnapshotInput,
} from "@pie/contracts/creator";
import type { Kysely } from "kysely";
import type { DatabaseSchema } from "../db/types.js";

export class CreatorIdentityConflictError extends Error {
  constructor() {
    super("The supplied creator identity keys resolve to different or conflicting accounts.");
    this.name = "CreatorIdentityConflictError";
  }
}

export class CreatorAccountNotFoundError extends Error {
  constructor() {
    super("The creator account does not exist.");
    this.name = "CreatorAccountNotFoundError";
  }
}

export class CreatorProfileSnapshotMismatchError extends Error {
  constructor() {
    super("The profile snapshot does not belong to the supplied creator account.");
    this.name = "CreatorProfileSnapshotMismatchError";
  }
}

export class CreatorAttributionSourceMismatchError extends Error {
  constructor() {
    super("The capture source record does not belong to the attributed content item.");
    this.name = "CreatorAttributionSourceMismatchError";
  }
}

function sha256(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function normalizeHttpUrl(value: string): string {
  const parsed = new URL(value);
  parsed.hash = "";
  return parsed.toString();
}

function normalizePlatformInstance(value?: string | null): string {
  return value ? new URL(value).origin.toLowerCase() : "";
}

function isDuplicateKeyError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const candidate = error as { code?: unknown; errno?: unknown };
  return candidate.code === "ER_DUP_ENTRY" || candidate.errno === 1062;
}

async function findCreatorAccount(
  db: Kysely<DatabaseSchema>,
  identity: {
    platform: string;
    platformInstance: string;
    externalAccountId: string | null;
    canonicalIdentityUrlHash: string | null;
  },
) {
  const byProviderIdentity = identity.externalAccountId
    ? await db
        .selectFrom("creator_accounts")
        .selectAll()
        .where("platform", "=", identity.platform)
        .where("platform_instance", "=", identity.platformInstance)
        .where("external_account_id", "=", identity.externalAccountId)
        .executeTakeFirst()
    : undefined;

  const byCanonicalIdentity = identity.canonicalIdentityUrlHash
    ? await db
        .selectFrom("creator_accounts")
        .selectAll()
        .where("platform", "=", identity.platform)
        .where("canonical_identity_url_hash", "=", identity.canonicalIdentityUrlHash)
        .executeTakeFirst()
    : undefined;

  if (byProviderIdentity && byCanonicalIdentity && byProviderIdentity.id !== byCanonicalIdentity.id) {
    throw new CreatorIdentityConflictError();
  }

  return byProviderIdentity ?? byCanonicalIdentity;
}

function assertIdentityCompatible(
  existing: {
    platform_instance: string;
    external_account_id: string | null;
    canonical_identity_url_hash: string | null;
  },
  identity: {
    platformInstance: string;
    externalAccountId: string | null;
    canonicalIdentityUrlHash: string | null;
  },
): void {
  if (existing.platform_instance !== identity.platformInstance) {
    throw new CreatorIdentityConflictError();
  }
  if (
    existing.external_account_id &&
    identity.externalAccountId &&
    existing.external_account_id !== identity.externalAccountId
  ) {
    throw new CreatorIdentityConflictError();
  }
  if (
    existing.canonical_identity_url_hash &&
    identity.canonicalIdentityUrlHash &&
    existing.canonical_identity_url_hash !== identity.canonicalIdentityUrlHash
  ) {
    throw new CreatorIdentityConflictError();
  }
}

function toCreatorAccountDto(row: {
  id: string;
  platform: string;
  platform_instance: string;
  external_account_id: string | null;
  canonical_identity_url: string | null;
  first_observed_at: Date;
  last_observed_at: Date;
  created_at: Date;
  updated_at: Date;
}): CreatorAccountDto {
  return {
    id: row.id,
    platform: row.platform,
    platformInstance: row.platform_instance || null,
    externalAccountId: row.external_account_id,
    canonicalIdentityUrl: row.canonical_identity_url,
    firstObservedAt: row.first_observed_at.toISOString(),
    lastObservedAt: row.last_observed_at.toISOString(),
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

async function refreshCreatorAccount(
  db: Kysely<DatabaseSchema>,
  existing: {
    id: string;
    platform_instance: string;
    external_account_id: string | null;
    canonical_identity_url: string | null;
    canonical_identity_url_hash: string | null;
  },
  identity: {
    platformInstance: string;
    externalAccountId: string | null;
    canonicalIdentityUrl: string | null;
    canonicalIdentityUrlHash: string | null;
  },
): Promise<CreatorAccountDto> {
  assertIdentityCompatible(existing, identity);

  await db
    .updateTable("creator_accounts")
    .set({
      external_account_id: existing.external_account_id ?? identity.externalAccountId,
      canonical_identity_url: existing.canonical_identity_url ?? identity.canonicalIdentityUrl,
      canonical_identity_url_hash: existing.canonical_identity_url_hash ?? identity.canonicalIdentityUrlHash,
      last_observed_at: new Date(),
    })
    .where("id", "=", existing.id)
    .execute();

  const refreshed = await db
    .selectFrom("creator_accounts")
    .selectAll()
    .where("id", "=", existing.id)
    .executeTakeFirstOrThrow();
  return toCreatorAccountDto(refreshed);
}

export async function resolveOrCreateCreatorAccount(
  db: Kysely<DatabaseSchema>,
  input: CreatorAccountInput,
): Promise<CreatorAccountDto> {
  const parsed = creatorAccountInputSchema.parse(input);
  const canonicalIdentityUrl = parsed.canonicalIdentityUrl
    ? normalizeHttpUrl(parsed.canonicalIdentityUrl)
    : null;
  const federatedPlatforms = new Set(["activitypub", "mastodon", "misskey", "pleroma"]);
  const platformInstance =
    normalizePlatformInstance(parsed.platformInstance) ||
    (federatedPlatforms.has(parsed.platform) && canonicalIdentityUrl
      ? normalizePlatformInstance(canonicalIdentityUrl)
      : "");
  const identity = {
    platform: parsed.platform,
    platformInstance,
    externalAccountId: parsed.externalAccountId ?? null,
    canonicalIdentityUrl,
    canonicalIdentityUrlHash: canonicalIdentityUrl ? sha256(canonicalIdentityUrl) : null,
  };

  const existing = await findCreatorAccount(db, identity);
  if (existing) return refreshCreatorAccount(db, existing, identity);

  const id = randomUUID();
  const now = new Date();
  try {
    await db
      .insertInto("creator_accounts")
      .values({
        id,
        platform: identity.platform,
        platform_instance: identity.platformInstance,
        external_account_id: identity.externalAccountId,
        canonical_identity_url: identity.canonicalIdentityUrl,
        canonical_identity_url_hash: identity.canonicalIdentityUrlHash,
        first_observed_at: now,
        last_observed_at: now,
      })
      .execute();
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      const concurrent = await findCreatorAccount(db, identity);
      if (concurrent) return refreshCreatorAccount(db, concurrent, identity);
    }
    throw error;
  }

  const created = await db
    .selectFrom("creator_accounts")
    .selectAll()
    .where("id", "=", id)
    .executeTakeFirstOrThrow();
  return toCreatorAccountDto(created);
}

function parsePublicMetadata(value: unknown): Record<string, string> {
  if (value === null || value === undefined || value === "") return {};

  const parsed: unknown = typeof value === "string" ? JSON.parse(value) : value;
  return creatorPublicMetadataSchema.parse(parsed);
}

function toCreatorProfileSnapshotDto(row: {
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
}): CreatorProfileSnapshotDto {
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
    publicMetadata: parsePublicMetadata(row.public_metadata),
    snapshotHash: row.snapshot_hash,
    adapterName: row.adapter_name,
    adapterVersion: row.adapter_version,
    observedAt: row.observed_at.toISOString(),
    createdAt: row.created_at.toISOString(),
  };
}

export async function recordCreatorProfileSnapshot(
  db: Kysely<DatabaseSchema>,
  input: CreatorProfileSnapshotInput,
): Promise<CreatorProfileSnapshotDto> {
  const parsed = creatorProfileSnapshotInputSchema.parse(input);
  const account = await db
    .selectFrom("creator_accounts")
    .select("id")
    .where("id", "=", parsed.creatorAccountId)
    .executeTakeFirst();
  if (!account) throw new CreatorAccountNotFoundError();

  const publicMetadata = Object.fromEntries(
    Object.entries(parsed.publicMetadata ?? {}).sort(([left], [right]) => left.localeCompare(right)),
  );
  const normalized = {
    creatorAccountId: parsed.creatorAccountId,
    sourceRecordId: parsed.sourceRecordId ?? null,
    handle: parsed.handle ?? null,
    displayName: parsed.displayName ?? null,
    description: parsed.description ?? null,
    profileUrl: parsed.profileUrl ? normalizeHttpUrl(parsed.profileUrl) : null,
    websiteUrl: parsed.websiteUrl ? normalizeHttpUrl(parsed.websiteUrl) : null,
    avatarUrl: parsed.avatarUrl ? normalizeHttpUrl(parsed.avatarUrl) : null,
    bannerUrl: parsed.bannerUrl ? normalizeHttpUrl(parsed.bannerUrl) : null,
    accountType: parsed.accountType ?? null,
    verified: parsed.verified ?? null,
    language: parsed.language ?? null,
    publicMetadata,
    adapterName: parsed.adapterName,
    adapterVersion: parsed.adapterVersion,
  };
  const snapshotHash = sha256(JSON.stringify(normalized));
  const existing = await db
    .selectFrom("creator_profile_snapshots")
    .selectAll()
    .where("creator_account_id", "=", parsed.creatorAccountId)
    .where("snapshot_hash", "=", snapshotHash)
    .executeTakeFirst();
  if (existing) return toCreatorProfileSnapshotDto(existing);

  const id = randomUUID();
  const observedAt = parsed.observedAt ? new Date(parsed.observedAt) : new Date();
  try {
    await db
      .insertInto("creator_profile_snapshots")
      .values({
        id,
        creator_account_id: normalized.creatorAccountId,
        source_record_id: normalized.sourceRecordId,
        handle: normalized.handle,
        display_name: normalized.displayName,
        description: normalized.description,
        profile_url: normalized.profileUrl,
        website_url: normalized.websiteUrl,
        avatar_url: normalized.avatarUrl,
        banner_url: normalized.bannerUrl,
        account_type: normalized.accountType,
        verified: normalized.verified,
        language: normalized.language,
        public_metadata: Object.keys(publicMetadata).length > 0 ? JSON.stringify(publicMetadata) : null,
        snapshot_hash: snapshotHash,
        adapter_name: normalized.adapterName,
        adapter_version: normalized.adapterVersion,
        observed_at: observedAt,
      })
      .execute();
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      const concurrent = await db
        .selectFrom("creator_profile_snapshots")
        .selectAll()
        .where("creator_account_id", "=", parsed.creatorAccountId)
        .where("snapshot_hash", "=", snapshotHash)
        .executeTakeFirst();
      if (concurrent) return toCreatorProfileSnapshotDto(concurrent);
    }
    throw error;
  }

  const created = await db
    .selectFrom("creator_profile_snapshots")
    .selectAll()
    .where("id", "=", id)
    .executeTakeFirstOrThrow();
  return toCreatorProfileSnapshotDto(created);
}

function toCreatorAttributionDto(row: {
  id: string;
  content_id: string;
  creator_account_id: string | null;
  profile_snapshot_id: string | null;
  source_record_id: string | null;
  role: CreatorAttributionDto["role"];
  observed_creator_name: string | null;
  observed_profile_url: string | null;
  extraction_method: CreatorAttributionDto["extractionMethod"];
  confidence: CreatorAttributionDto["confidence"];
  evidence_locator: string | null;
  observed_at: Date;
  created_at: Date;
}): CreatorAttributionDto {
  return {
    id: row.id,
    contentId: row.content_id,
    creatorAccountId: row.creator_account_id,
    profileSnapshotId: row.profile_snapshot_id,
    sourceRecordId: row.source_record_id,
    role: row.role,
    observedCreatorName: row.observed_creator_name,
    observedProfileUrl: row.observed_profile_url,
    extractionMethod: row.extraction_method,
    confidence: row.confidence,
    evidenceLocator: row.evidence_locator,
    observedAt: row.observed_at.toISOString(),
    createdAt: row.created_at.toISOString(),
  };
}

export async function createContentCreatorAttribution(
  db: Kysely<DatabaseSchema>,
  input: CreatorAttributionInput,
): Promise<CreatorAttributionDto> {
  const parsed = creatorAttributionInputSchema.parse(input);
  const creatorAccountId = parsed.creatorAccountId ?? null;
  const profileSnapshotId = parsed.profileSnapshotId ?? null;

  if (creatorAccountId) {
    const account = await db
      .selectFrom("creator_accounts")
      .select("id")
      .where("id", "=", creatorAccountId)
      .executeTakeFirst();
    if (!account) throw new CreatorAccountNotFoundError();
  }

  if (profileSnapshotId) {
    const snapshot = await db
      .selectFrom("creator_profile_snapshots")
      .select(["id", "creator_account_id"])
      .where("id", "=", profileSnapshotId)
      .executeTakeFirst();
    if (!snapshot || snapshot.creator_account_id !== creatorAccountId) {
      throw new CreatorProfileSnapshotMismatchError();
    }
  }

  if (parsed.sourceRecordId) {
    const source = await db
      .selectFrom("source_records")
      .select(["id", "content_id"])
      .where("id", "=", parsed.sourceRecordId)
      .executeTakeFirst();

    if (!source || source.content_id !== parsed.contentId) {
      throw new CreatorAttributionSourceMismatchError();
    }
  }

  const id = randomUUID();
  const observedAt = parsed.observedAt ? new Date(parsed.observedAt) : new Date();
  await db
    .insertInto("content_creator_attributions")
    .values({
      id,
      content_id: parsed.contentId,
      creator_account_id: creatorAccountId,
      profile_snapshot_id: profileSnapshotId,
      source_record_id: parsed.sourceRecordId ?? null,
      role: parsed.role,
      observed_creator_name: parsed.observedCreatorName ?? null,
      observed_profile_url: parsed.observedProfileUrl ? normalizeHttpUrl(parsed.observedProfileUrl) : null,
      extraction_method: parsed.extractionMethod,
      confidence: parsed.confidence,
      evidence_locator: parsed.evidenceLocator ?? null,
      observed_at: observedAt,
    })
    .execute();

  const created = await db
    .selectFrom("content_creator_attributions")
    .selectAll()
    .where("id", "=", id)
    .executeTakeFirstOrThrow();
  return toCreatorAttributionDto(created);
}

/**
 * Persist an article extractor's plain-text author claim without resolving it to an account.
 * The extraction row is the evidence source; a capture sender is deliberately not reused here.
 */
export async function recordArticleAuthorAttribution(
  db: Kysely<DatabaseSchema>,
  input: {
    contentId: string;
    extractionId: string;
    author: string | null;
    observedAt: string;
  },
): Promise<CreatorAttributionDto | null> {
  const observedCreatorName = input.author?.trim() ?? "";
  // Keep the original 512-character extractor value in web_extractions; the attribution contract
  // is intentionally bounded to the existing 255-character database column.
  if (!observedCreatorName || observedCreatorName.length > 255) return null;

  return createContentCreatorAttribution(db, {
    contentId: input.contentId,
    role: "author",
    observedCreatorName,
    extractionMethod: "article_extractor",
    confidence: "unresolved",
    evidenceLocator: `web_extractions/${input.extractionId}#author`,
    observedAt: input.observedAt,
  });
}

export async function recordArticleAuthorAttributions(
  db: Kysely<DatabaseSchema>,
  input: {
    contentId: string;
    extractionId: string;
    author: string | null;
    authorProfiles: ArticleAuthorProfileDto[];
    observedAt: string;
  },
): Promise<void> {
  const profiles = input.authorProfiles.slice(0, 10);
  if (profiles.length === 0) {
    await recordArticleAuthorAttribution(db, input);
    return;
  }

  const seen = new Set<string>();
  for (const [index, profile] of profiles.entries()) {
    const name = profile.name.trim();
    if (!name || name.length > 255) continue;

    const profileUrl = profile.profileUrl;
    const dedupeKey = `${name.toLocaleLowerCase("en-US")}|${profileUrl ?? ""}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    let creatorAccountId: string | undefined;
    let profileSnapshotId: string | undefined;
    if (profileUrl) {
      const account = await resolveOrCreateCreatorAccount(db, {
        platform: "web",
        canonicalIdentityUrl: profileUrl,
      });
      creatorAccountId = account.id;

      const snapshot = await recordCreatorProfileSnapshot(db, {
        creatorAccountId: account.id,
        displayName: name,
        description: profile.description,
        profileUrl,
        accountType: profile.accountType,
        adapterName: "schema-org-jsonld",
        adapterVersion: "1.0",
        observedAt: input.observedAt,
      });
      profileSnapshotId = snapshot.id;
    }

    await createContentCreatorAttribution(db, {
      contentId: input.contentId,
      creatorAccountId,
      profileSnapshotId,
      role: "author",
      observedCreatorName: name,
      observedProfileUrl: profileUrl,
      extractionMethod: "structured_metadata",
      confidence: profileUrl ? "source_declared" : "unresolved",
      evidenceLocator: `web_extractions/${input.extractionId}#author[${index}]`,
      observedAt: input.observedAt,
    });
  }
}

export async function listContentCreatorAttributions(
  db: Kysely<DatabaseSchema>,
  contentId: string,
): Promise<CreatorAttributionDto[]> {
  const rows = await db
    .selectFrom("content_creator_attributions")
    .selectAll()
    .where("content_id", "=", contentId)
    .orderBy("observed_at", "desc")
    .orderBy("created_at", "desc")
    .orderBy("id", "desc")
    .execute();

  return rows.map(toCreatorAttributionDto);
}
