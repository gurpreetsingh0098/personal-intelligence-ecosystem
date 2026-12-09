import { z } from "zod";
import {
  contentAssetSchema,
  contentItemSchema,
  contentMediaAssetSchema,
  contentPlatformSchema,
  contentSourceSchema,
} from "./content.js";
import { creatorAttributionSchema } from "./creator.js";

export const timelineMediaFilterSchema = z.enum(["all", "image", "video", "file", "link", "text"]);
const timelineLocalWallClockSchema = z
  .string()
  .regex(/^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}$/);
const timelineSourceDateTimeSchema = z.union([z.iso.datetime(), timelineLocalWallClockSchema]);
export const timelineQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).max(10_000).default(1),
    limit: z.coerce.number().int().min(1).max(48).default(24),
    query: z.string().trim().max(120).default(""),
    platform: contentPlatformSchema.optional(),
    mediaType: timelineMediaFilterSchema.default("all"),
    from: z.iso.date().optional(),
    to: z.iso.date().optional(),
  })
  .superRefine((value, context) => {
    if (value.from && value.to && value.from > value.to) {
      context.addIssue({
        code: "custom",
        message: "The start date must be on or before the end date.",
        path: ["from"],
      });
    }
  });

export const timelineCardSchema = z.object({
  relationship: z.enum(["message", "link", "content"]),
  position: z.number().int().nonnegative().nullable(),
  submittedUrl: z.string().url().max(2048).nullable(),
  content: contentItemSchema,
  sources: z.array(contentSourceSchema),
  assets: z.array(contentAssetSchema),
  mediaAssets: z.array(contentMediaAssetSchema),
  creatorAttributions: z.array(creatorAttributionSchema),
});
export const timelineMessageSchema = z.object({
  id: z.uuid(),
  senderLabel: z.string().nullable(),
  text: z.string(),
  rawTimestamp: z.string().nullable(),
  sourceMessageAt: timelineLocalWallClockSchema.nullable(),
  timestampConfidence: z.enum(["unambiguous-local", "ambiguous", "invalid", "unknown"]),
});
export const timelineGroupSchema = z.object({
  id: z.uuid(),
  type: z.enum(["message", "content"]),
  platform: contentPlatformSchema,
  sourceAt: timelineSourceDateTimeSchema.nullable(),
  ingestedAt: z.iso.datetime(),
  conversationLabel: z.string().nullable(),
  message: timelineMessageSchema.nullable(),
  cards: z.array(timelineCardSchema).min(1),
  totalCardCount: z.number().int().positive(),
  hasMoreCards: z.boolean(),
});
export const timelineResponseSchema = z.object({
  groups: z.array(timelineGroupSchema),
  pagination: z.object({
    page: z.number().int().positive(),
    limit: z.number().int().positive(),
    total: z.number().int().nonnegative(),
    totalPages: z.number().int().nonnegative(),
  }),
});
export type TimelineQuery = z.infer<typeof timelineQuerySchema>;
export type TimelineMediaFilter = z.infer<typeof timelineMediaFilterSchema>;
export type TimelineCardDto = z.infer<typeof timelineCardSchema>;
export type TimelineGroupDto = z.infer<typeof timelineGroupSchema>;
export type TimelineResponseDto = z.infer<typeof timelineResponseSchema>;
