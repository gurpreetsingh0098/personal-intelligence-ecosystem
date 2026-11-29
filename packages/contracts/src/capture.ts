import { z } from "zod";
import { contentPlatformSchema } from "./content.js";

export const createCaptureSchema = z
  .object({
    url: z.url().optional(),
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

export type CreateCaptureInput = z.infer<typeof createCaptureSchema>;
