import { z } from "zod";
import { creatorAttributionSchema, publicHttpUrlSchema } from "./creator.js";

export const contentPlatformSchema = z.enum([
  "manual",
  "web",
  "whatsapp",
  "telegram",
  "discord",
  "instagram",
  "pinterest",
  "youtube",
  "x",
  "reddit",
  "tiktok",
  "other",
]);

export const contentKindSchema = z.enum(["link", "text", "image", "video", "audio", "document", "unknown"]);
export const assetRoleSchema = z.enum(["original", "thumbnail", "preview", "transcript"]);
export const contentStatusSchema = z.enum([
  "received",
  "queued",
  "acquiring",
  "processing",
  "ready",
  "needs_review",
  "failed",
]);

export const contentItemSchema = z.object({
  id: z.uuid(),
  kind: z.string(),
  status: z.string(),
  title: z.string(),
  summary: z.string().nullable(),
  rawText: z.string().nullable(),
  canonicalUrl: z.string().nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export const contentSourceSchema = z.object({
  id: z.uuid(),
  platform: z.string(),
  originalUrl: z.string().nullable(),
  integration: z.string().nullable(),
  senderLabel: z.string().nullable(),
  capturedAt: z.iso.datetime(),
});

export const contentAssetSchema = z.object({
  id: z.uuid(),
  role: assetRoleSchema,
  filename: z.string(),
  mediaType: z.string(),
  byteSize: z.number().int().nonnegative(),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  createdAt: z.iso.datetime(),
});

export const articleAuthorProfileSchema = z.object({
  name: z.string().trim().min(1).max(255),
  profileUrl: publicHttpUrlSchema.nullable(),
  accountType: z.enum(["person", "organization"]).nullable(),
  description: z.string().max(5000).nullable(),
});

export const webExtractionPayloadSchema = z.object({
  sourceUrl: z.url().max(4096),
  finalUrl: z.url().max(4096),
  extractor: z.literal("trafilatura"),
  extractorVersion: z.string().min(1).max(40),
  title: z.string().min(1).max(512),
  author: z.string().max(512).nullable(),
  authorProfiles: z.array(articleAuthorProfileSchema).max(10).default([]),
  publishedDate: z.string().max(40).nullable(),
  language: z.string().max(32).nullable(),
  text: z.string().min(1).max(1_048_576),
  wordCount: z.number().int().nonnegative(),
  contentSha256: z.string().regex(/^[a-f0-9]{64}$/),
});

export const webExtractionSchema = webExtractionPayloadSchema.omit({ authorProfiles: true }).extend({
  id: z.uuid(),
  extractedAt: z.iso.datetime(),
});

export const webExtractionResponseSchema = z.object({
  extraction: webExtractionSchema,
});

export const inboxResponseSchema = z.object({
  items: z.array(contentItemSchema),
  total: z.number().int().nonnegative(),
});
export const contentLifecycleActionResponseSchema = z.object({
  success: z.literal(true),
});
export const contentMediaAssetSchema = z.object({
  id: z.uuid(),
  originalAssetId: z.uuid(),
  previewAssetId: z.uuid().nullable(),
  mediaKind: z.enum(["image", "video", "unsupported"]),
  processingStatus: z.enum(["ready", "unsupported", "failed"]),
  detectedMediaType: z.string().max(255).nullable(),
  width: z.number().int().positive().nullable(),
  height: z.number().int().positive().nullable(),
  durationMs: z.number().int().positive().nullable(),
  codec: z.string().max(32).nullable(),
  sortOrder: z.number().int().nonnegative(),
  createdAt: z.iso.datetime(),
});

export const contentDetailResponseSchema = z.object({
  item: contentItemSchema,
  sources: z.array(contentSourceSchema),
  assets: z.array(contentAssetSchema),
  mediaAssets: z.array(contentMediaAssetSchema),
  extractions: z.array(webExtractionSchema),
  creatorAttributions: z.array(creatorAttributionSchema),
});

export const assetUploadResponseSchema = z.object({
  asset: contentAssetSchema,
  duplicate: z.boolean(),
});

export const assetVerificationResponseSchema = z.object({
  asset: contentAssetSchema,
  valid: z.boolean(),
  actualSha256: z.string().regex(/^[a-f0-9]{64}$/),
  actualByteSize: z.number().int().nonnegative(),
});

export type ContentPlatform = z.infer<typeof contentPlatformSchema>;
export type ContentKind = z.infer<typeof contentKindSchema>;
export type ContentStatus = z.infer<typeof contentStatusSchema>;
export type ContentItemDto = z.infer<typeof contentItemSchema>;
export type ContentSourceDto = z.infer<typeof contentSourceSchema>;
export type AssetRole = z.infer<typeof assetRoleSchema>;
export type ContentAssetDto = z.infer<typeof contentAssetSchema>;
export type ContentMediaAssetDto = z.infer<typeof contentMediaAssetSchema>;
export type ArticleAuthorProfileDto = z.infer<typeof articleAuthorProfileSchema>;
export type WebExtractionPayloadDto = z.infer<typeof webExtractionPayloadSchema>;
export type WebExtractionDto = z.infer<typeof webExtractionSchema>;
export type InboxResponseDto = z.infer<typeof inboxResponseSchema>;
export type ContentLifecycleActionResponseDto = z.infer<typeof contentLifecycleActionResponseSchema>;
export type ContentDetailDto = z.infer<typeof contentDetailResponseSchema>;
export type AssetUploadResponseDto = z.infer<typeof assetUploadResponseSchema>;
export type AssetVerificationResponseDto = z.infer<typeof assetVerificationResponseSchema>;
