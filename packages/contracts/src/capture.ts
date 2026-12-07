import { z } from "zod";
import { contentItemSchema, contentPlatformSchema } from "./content.js";

export const createCaptureSchema = z
  .object({
    url: z
      .url()
      .max(4096)
      .refine((value) => {
        const parsed = new URL(value);
        return (
          (parsed.protocol === "http:" || parsed.protocol === "https:") &&
          parsed.username.length === 0 &&
          parsed.password.length === 0
        );
      }, "Only HTTP(S) URLs without embedded credentials are supported.")
      .optional(),
    text: z.string().trim().min(1).max(20_000).optional(),
    platformHint: contentPlatformSchema.optional(),
    sourceContext: z
      .object({
        integration: z.string().trim().min(1).max(80).optional(),
        externalMessageId: z.string().trim().max(256).optional(),
        senderLabel: z.string().trim().max(256).optional(),
        capturedAt: z.iso.datetime().optional(),
      })
      .optional(),
  })
  .refine((value) => Boolean(value.url || value.text), {
    message: "At least one of url or text must be provided",
  });

export const shareCaptureSchema = z
  .object({
    title: z.string().trim().min(1).max(512).optional(),
    text: z.string().trim().min(1).max(20_000).optional(),
    url: z
      .url()
      .max(4096)
      .refine((value) => {
        const parsed = new URL(value);
        return (
          (parsed.protocol === "http:" || parsed.protocol === "https:") &&
          parsed.username.length === 0 &&
          parsed.password.length === 0
        );
      }, "Only HTTP(S) URLs without embedded credentials are supported.")
      .optional(),
  })
  .refine((value) => Boolean(value.title || value.text || value.url), {
    message: "At least one of title, text or url must be provided",
  });

export const captureResultSchema = z.object({
  item: contentItemSchema,
  duplicate: z.boolean(),
});

export type CreateCaptureInput = z.infer<typeof createCaptureSchema>;
export const shareCaptureResultSchema = z.object({
  captures: z.array(captureResultSchema).min(1).max(20),
  duplicate: z.boolean(),
});

export type CreateShareCaptureInput = z.infer<typeof shareCaptureSchema>;
export type CaptureResultDto = z.infer<typeof captureResultSchema>;
export type ShareCaptureResultDto = z.infer<typeof shareCaptureResultSchema>;
