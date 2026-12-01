import { z } from "zod";

export const publicHttpUrlSchema = z
  .url()
  .max(2048)
  .refine((value) => {
    const parsed = new URL(value);
    return (
      (parsed.protocol === "http:" || parsed.protocol === "https:") &&
      parsed.username.length === 0 &&
      parsed.password.length === 0
    );
  }, "Only HTTP(S) URLs without embedded credentials are supported.");

export const creatorPlatformSchema = z
  .string()
  .trim()
  .min(1)
  .max(32)
  .regex(/^[a-z0-9][a-z0-9_-]*$/);

export const creatorAccountInputSchema = z
  .object({
    platform: creatorPlatformSchema,
    platformInstance: publicHttpUrlSchema.nullable().optional(),
    externalAccountId: z.string().trim().min(1).max(255).nullable().optional(),
    canonicalIdentityUrl: publicHttpUrlSchema.nullable().optional(),
  })
  .superRefine((value, context) => {
    if (!value.externalAccountId && !value.canonicalIdentityUrl) {
      context.addIssue({
        code: "custom",
        message: "A stable external account ID or canonical identity URL is required.",
        path: ["externalAccountId"],
      });
    }

    const federatedPlatforms = ["activitypub", "mastodon", "misskey", "pleroma"];
    if (
      federatedPlatforms.includes(value.platform) &&
      !value.platformInstance &&
      !value.canonicalIdentityUrl
    ) {
      context.addIssue({
        code: "custom",
        message: "A federated account requires its instance URL or a canonical actor URL.",
        path: ["platformInstance"],
      });
    }

    if (
      federatedPlatforms.includes(value.platform) &&
      value.platformInstance &&
      value.canonicalIdentityUrl &&
      new URL(value.platformInstance).origin !== new URL(value.canonicalIdentityUrl).origin
    ) {
      context.addIssue({
        code: "custom",
        message: "The federated platform instance must match the canonical actor URL origin.",
        path: ["platformInstance"],
      });
    }
  });

export const creatorAccountSchema = z.object({
  id: z.uuid(),
  platform: creatorPlatformSchema,
  platformInstance: z.string().nullable(),
  externalAccountId: z.string().nullable(),
  canonicalIdentityUrl: publicHttpUrlSchema.nullable(),
  firstObservedAt: z.iso.datetime(),
  lastObservedAt: z.iso.datetime(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export const creatorAccountTypeSchema = z.enum([
  "person",
  "organization",
  "publication",
  "bot",
  "group",
  "unknown",
]);

export const creatorPublicMetadataSchema = z
  .record(z.string().min(1).max(64), z.string().max(512))
  .superRefine((value, context) => {
    if (Object.keys(value).length > 20) {
      context.addIssue({
        code: "custom",
        message: "At most 20 bounded public metadata fields are supported.",
      });
    }
  });

export const creatorProfileSnapshotInputSchema = z
  .object({
    creatorAccountId: z.uuid(),
    sourceRecordId: z.uuid().nullable().optional(),
    handle: z.string().trim().min(1).max(255).nullable().optional(),
    displayName: z.string().trim().min(1).max(255).nullable().optional(),
    description: z.string().max(10_000).nullable().optional(),
    profileUrl: publicHttpUrlSchema.nullable().optional(),
    websiteUrl: publicHttpUrlSchema.nullable().optional(),
    avatarUrl: publicHttpUrlSchema.nullable().optional(),
    bannerUrl: publicHttpUrlSchema.nullable().optional(),
    accountType: creatorAccountTypeSchema.nullable().optional(),
    verified: z.boolean().nullable().optional(),
    language: z.string().trim().min(1).max(32).nullable().optional(),
    publicMetadata: creatorPublicMetadataSchema.optional(),
    adapterName: z.string().trim().min(1).max(80),
    adapterVersion: z.string().trim().min(1).max(40),
    observedAt: z.iso.datetime().optional(),
  })
  .superRefine((value, context) => {
    const hasProfileData = [
      value.handle,
      value.displayName,
      value.description,
      value.profileUrl,
      value.websiteUrl,
      value.avatarUrl,
      value.bannerUrl,
      value.accountType,
      value.verified,
      value.language,
    ].some((field) => field !== undefined && field !== null);

    if (!hasProfileData && Object.keys(value.publicMetadata ?? {}).length === 0) {
      context.addIssue({
        code: "custom",
        message: "A profile snapshot must contain at least one observed profile field.",
      });
    }
  });

export const creatorProfileSnapshotSchema = z.object({
  id: z.uuid(),
  creatorAccountId: z.uuid(),
  sourceRecordId: z.uuid().nullable(),
  handle: z.string().nullable(),
  displayName: z.string().nullable(),
  description: z.string().nullable(),
  profileUrl: publicHttpUrlSchema.nullable(),
  websiteUrl: publicHttpUrlSchema.nullable(),
  avatarUrl: publicHttpUrlSchema.nullable(),
  bannerUrl: publicHttpUrlSchema.nullable(),
  accountType: creatorAccountTypeSchema.nullable(),
  verified: z.boolean().nullable(),
  language: z.string().nullable(),
  publicMetadata: creatorPublicMetadataSchema,
  snapshotHash: z.string().regex(/^[a-f0-9]{64}$/),
  adapterName: z.string(),
  adapterVersion: z.string(),
  observedAt: z.iso.datetime(),
  createdAt: z.iso.datetime(),
});

export const creatorAttributionRoleSchema = z.enum([
  "author",
  "creator",
  "publisher",
  "uploader",
  "collaborator",
  "quoted",
  "mentioned",
  "republisher",
]);

export const creatorAttributionMethodSchema = z.enum([
  "platform_api",
  "structured_metadata",
  "article_extractor",
  "user_input",
  "manual_review",
  "other",
]);

export const creatorAttributionConfidenceSchema = z.enum([
  "source_declared",
  "platform_structured",
  "user_confirmed",
  "inferred",
  "unresolved",
]);

export const creatorAttributionInputSchema = z
  .object({
    contentId: z.uuid(),
    creatorAccountId: z.uuid().nullable().optional(),
    profileSnapshotId: z.uuid().nullable().optional(),
    sourceRecordId: z.uuid().nullable().optional(),
    role: creatorAttributionRoleSchema,
    observedCreatorName: z.string().trim().min(1).max(255).nullable().optional(),
    observedProfileUrl: publicHttpUrlSchema.nullable().optional(),
    extractionMethod: creatorAttributionMethodSchema,
    confidence: creatorAttributionConfidenceSchema,
    evidenceLocator: z.string().trim().min(1).max(512).nullable().optional(),
    observedAt: z.iso.datetime().optional(),
  })
  .superRefine((value, context) => {
    if (!value.creatorAccountId && !value.observedCreatorName && !value.observedProfileUrl) {
      context.addIssue({
        code: "custom",
        message: "An attribution needs a creator account or an observed name/profile URL.",
      });
    }

    if (value.profileSnapshotId && !value.creatorAccountId) {
      context.addIssue({
        code: "custom",
        message: "A profile snapshot must belong to an explicitly linked creator account.",
        path: ["profileSnapshotId"],
      });
    }
  });

export const creatorAttributionSchema = z.object({
  id: z.uuid(),
  contentId: z.uuid(),
  creatorAccountId: z.uuid().nullable(),
  profileSnapshotId: z.uuid().nullable(),
  sourceRecordId: z.uuid().nullable(),
  role: creatorAttributionRoleSchema,
  observedCreatorName: z.string().nullable(),
  observedProfileUrl: publicHttpUrlSchema.nullable(),
  extractionMethod: creatorAttributionMethodSchema,
  confidence: creatorAttributionConfidenceSchema,
  evidenceLocator: z.string().nullable(),
  observedAt: z.iso.datetime(),
  createdAt: z.iso.datetime(),
});

export type CreatorAccountInput = z.infer<typeof creatorAccountInputSchema>;
export type CreatorAccountDto = z.infer<typeof creatorAccountSchema>;
export type CreatorProfileSnapshotInput = z.infer<typeof creatorProfileSnapshotInputSchema>;
export type CreatorProfileSnapshotDto = z.infer<typeof creatorProfileSnapshotSchema>;
export type CreatorAttributionInput = z.infer<typeof creatorAttributionInputSchema>;
export type CreatorAttributionDto = z.infer<typeof creatorAttributionSchema>;

export const creatorSubscriptionStatusSchema = z.enum(["active", "paused", "unfollowed"]);

export const creatorSubscriptionSchema = z.object({
  id: z.uuid(),
  creatorAccountId: z.uuid(),
  status: creatorSubscriptionStatusSchema,
  followedAt: z.iso.datetime(),
  pausedAt: z.iso.datetime().nullable(),
  unfollowedAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export const creatorLabelColorSchema = z.enum(["slate", "blue", "violet", "green", "amber", "rose"]);

export const creatorLabelInputSchema = z.object({
  name: z.string().trim().min(1).max(48),
  color: creatorLabelColorSchema.default("slate"),
});

export const creatorLabelUpdateSchema = z
  .object({
    name: z.string().trim().min(1).max(48).optional(),
    color: creatorLabelColorSchema.optional(),
  })
  .refine((value) => Object.keys(value).length > 0, "At least one label field must be updated.");

export const creatorLabelSchema = z.object({
  id: z.uuid(),
  name: z.string().min(1).max(48),
  color: creatorLabelColorSchema,
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export const creatorLabelSummarySchema = creatorLabelSchema.extend({
  creatorCount: z.number().int().nonnegative(),
});

export const creatorLabelsResponseSchema = z.object({
  labels: z.array(creatorLabelSummarySchema),
});

export const creatorLabelResponseSchema = z.object({
  label: creatorLabelSchema,
});

export const creatorLabelActionResponseSchema = z.object({
  success: z.literal(true),
});


export const creatorCollectionInputSchema = z.object({
  name: z.string().trim().min(1).max(64),
  description: z.string().trim().max(280).nullable().optional(),
});

export const creatorCollectionUpdateSchema = z
  .object({
    name: z.string().trim().min(1).max(64).optional(),
    description: z.string().trim().max(280).nullable().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, "At least one collection field must be updated.");

export const creatorCollectionSchema = z.object({
  id: z.uuid(),
  name: z.string().min(1).max(64),
  description: z.string().nullable(),
  creatorCount: z.number().int().nonnegative(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export const creatorCollectionsResponseSchema = z.object({
  collections: z.array(creatorCollectionSchema),
});

export const creatorCollectionResponseSchema = z.object({
  collection: creatorCollectionSchema,
});

export const creatorCollectionOrderInputSchema = z
  .object({
    creatorIds: z.array(z.uuid()).max(250),
  })
  .superRefine((value, context) => {
    if (new Set(value.creatorIds).size !== value.creatorIds.length) {
      context.addIssue({
        code: "custom",
        message: "A creator may appear only once in a collection order.",
        path: ["creatorIds"],
      });
    }
  });

export const creatorWorkspaceItemSchema = z.object({
  account: creatorAccountSchema,
  profile: creatorProfileSnapshotSchema.nullable(),
  subscription: creatorSubscriptionSchema.nullable(),
  labels: z.array(creatorLabelSchema),
  attributedContentCount: z.number().int().nonnegative(),
  lastAttributedAt: z.iso.datetime().nullable(),
});

export const creatorWorkspaceResponseSchema = z.object({
  creators: z.array(creatorWorkspaceItemSchema),
  labels: z.array(creatorLabelSummarySchema),
});

export const creatorSubscriptionResponseSchema = z.object({
  subscription: creatorSubscriptionSchema.nullable(),
});

export const creatorAttributedContentSchema = z.object({
  attribution: creatorAttributionSchema,
  content: z.object({
    id: z.uuid(),
    kind: z.string(),
    status: z.string(),
    title: z.string(),
    summary: z.string().nullable(),
    rawText: z.string().nullable(),
    canonicalUrl: z.string().nullable(),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
  }),
});

export const creatorDetailResponseSchema = z.object({
  creator: creatorWorkspaceItemSchema,
  profileHistory: z.array(creatorProfileSnapshotSchema),
  attributedContent: z.array(creatorAttributedContentSchema),
});

export type CreatorSubscriptionStatus = z.infer<typeof creatorSubscriptionStatusSchema>;
export type CreatorSubscriptionDto = z.infer<typeof creatorSubscriptionSchema>;
export type CreatorWorkspaceItemDto = z.infer<typeof creatorWorkspaceItemSchema>;
export type CreatorWorkspaceResponseDto = z.infer<typeof creatorWorkspaceResponseSchema>;
export type CreatorDetailDto = z.infer<typeof creatorDetailResponseSchema>;

export type CreatorLabelColor = z.infer<typeof creatorLabelColorSchema>;
export type CreatorLabelInput = z.infer<typeof creatorLabelInputSchema>;
export type CreatorLabelUpdateInput = z.infer<typeof creatorLabelUpdateSchema>;
export type CreatorLabelDto = z.infer<typeof creatorLabelSchema>;
export type CreatorLabelSummaryDto = z.infer<typeof creatorLabelSummarySchema>;
export type CreatorLabelsResponseDto = z.infer<typeof creatorLabelsResponseSchema>;

export type CreatorCollectionInput = z.infer<typeof creatorCollectionInputSchema>;
export type CreatorCollectionUpdateInput = z.infer<typeof creatorCollectionUpdateSchema>;
export type CreatorCollectionDto = z.infer<typeof creatorCollectionSchema>;
export type CreatorCollectionSummaryDto = z.infer<typeof creatorCollectionSchema>;
export type CreatorCollectionsResponseDto = z.infer<typeof creatorCollectionsResponseSchema>;
