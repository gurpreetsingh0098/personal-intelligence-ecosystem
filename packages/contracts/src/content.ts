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

export type ContentPlatform = z.infer<typeof contentPlatformSchema>;
export type ContentKind = z.infer<typeof contentKindSchema>;
export type ContentStatus = z.infer<typeof contentStatusSchema>;
