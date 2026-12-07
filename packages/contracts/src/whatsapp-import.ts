import { z } from "zod";

export const whatsappImportFormatSchema = z.enum(["text", "zip"]);
export const whatsappImportTimestampConfidenceSchema = z.enum([
  "unambiguous-local",
  "ambiguous",
  "invalid",
  "unknown",
]);
export const whatsappImportMessageTypeSchema = z.enum(["user", "system"]);
export const whatsappImportAttachmentAssociationSchema = z.enum(["matched", "ambiguous", "unmatched"]);
export const whatsappImportWarningCodeSchema = z.enum([
  "UNPARSED_PREFIX",
  "AMBIGUOUS_TIMESTAMP",
  "INVALID_TIMESTAMP",
  "MISSING_ATTACHMENT",
  "AMBIGUOUS_ATTACHMENT",
]);

export const whatsappImportLinkPreviewSchema = z.object({
  position: z.number().int().nonnegative(),
  url: z.string().url().max(2048),
  textOffset: z.number().int().nonnegative(),
});

export const whatsappImportMessagePreviewSchema = z.object({
  sequence: z.number().int().nonnegative(),
  rawTimestamp: z.string().max(64).nullable(),
  sourceMessageAt: z.string().max(32).nullable(),
  timestampConfidence: whatsappImportTimestampConfidenceSchema,
  senderLabel: z.string().max(256).nullable(),
  messageType: whatsappImportMessageTypeSchema,
  rawText: z.string().max(8 * 1024 * 1024),
  links: z.array(whatsappImportLinkPreviewSchema),
  attachmentReferences: z.array(z.string().max(1024)),
});

export const whatsappImportAttachmentPreviewSchema = z.object({
  filename: z.string().min(1).max(1024),
  byteSize: z.number().int().nonnegative(),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  association: whatsappImportAttachmentAssociationSchema,
  matchedMessageSequence: z.number().int().nonnegative().nullable(),
  candidateMessageSequences: z.array(z.number().int().nonnegative()),
});

export const whatsappImportWarningSchema = z.object({
  code: whatsappImportWarningCodeSchema,
  count: z.number().int().nonnegative(),
});

export const whatsappImportPreviewSchema = z.object({
  format: whatsappImportFormatSchema,
  sourceSha256: z.string().regex(/^[a-f0-9]{64}$/),
  sourceByteSize: z.number().int().nonnegative(),
  conversationLabel: z.string().max(160).nullable(),
  messageCount: z.number().int().nonnegative(),
  urlCount: z.number().int().nonnegative(),
  duplicateMessageCount: z.number().int().nonnegative(),
  messages: z.array(whatsappImportMessagePreviewSchema),
  attachments: z.array(whatsappImportAttachmentPreviewSchema),
  warnings: z.array(whatsappImportWarningSchema),
});

export const whatsappImportPreviewResponseSchema = z.object({
  preview: whatsappImportPreviewSchema,
});

export type WhatsAppImportPreviewDto = z.infer<typeof whatsappImportPreviewSchema>;
export type WhatsAppImportPreviewResponseDto = z.infer<typeof whatsappImportPreviewResponseSchema>;

export const whatsappImportCommitResponseSchema = z.object({
  batchId: z.uuid(),
  containerContentId: z.uuid(),
  duplicate: z.boolean(),
  status: z.literal("complete"),
  conversationLabel: z.string().max(160).nullable(),
  messageCount: z.number().int().nonnegative(),
  urlCount: z.number().int().nonnegative(),
  attachmentCount: z.number().int().nonnegative(),
  duplicateMessageCount: z.number().int().nonnegative(),
  createdAt: z.iso.datetime(),
});

export type WhatsAppImportCommitResponseDto = z.infer<typeof whatsappImportCommitResponseSchema>;
