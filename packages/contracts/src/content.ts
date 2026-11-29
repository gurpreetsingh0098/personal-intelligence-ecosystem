import { z } from "zod";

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

export const inboxResponseSchema = z.object({ items: z.array(contentItemSchema) });
export const contentDetailResponseSchema = z.object({
  item: contentItemSchema,
  sources: z.array(contentSourceSchema),
});

export type ContentPlatform = z.infer<typeof contentPlatformSchema>;
export type ContentKind = z.infer<typeof contentKindSchema>;
export type ContentStatus = z.infer<typeof contentStatusSchema>;
export type ContentItemDto = z.infer<typeof contentItemSchema>;
export type ContentSourceDto = z.infer<typeof contentSourceSchema>;
export type InboxResponseDto = z.infer<typeof inboxResponseSchema>;
export type ContentDetailDto = z.infer<typeof contentDetailResponseSchema>;
