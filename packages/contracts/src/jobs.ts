import { z } from "zod";

export const processingJobStatusSchema = z.enum([
  "queued",
  "running",
  "succeeded",
  "failed",
  "cancelled",
]);

export const processingJobTypeSchema = z.enum(["web_extraction"]);

export const processingJobSchema = z.object({
  id: z.uuid(),
  contentId: z.uuid(),
  jobType: processingJobTypeSchema,
  status: processingJobStatusSchema,
  attemptCount: z.number().int().nonnegative(),
  maxAttempts: z.number().int().positive(),
  progressPercent: z.number().int().min(0).max(100).nullable(),
  progressMessage: z.string().max(512).nullable(),
  errorCode: z.string().max(80).nullable(),
  errorMessage: z.string().max(512).nullable(),
  resultRef: z.uuid().nullable(),
  availableAt: z.iso.datetime(),
  claimedAt: z.iso.datetime().nullable(),
  startedAt: z.iso.datetime().nullable(),
  finishedAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export const processingJobEventTypeSchema = z.enum([
  "created",
  "started",
  "progress",
  "succeeded",
  "failed",
  "retry_scheduled",
  "cancelled",
]);

export const processingJobEventSchema = z.object({
  id: z.uuid(),
  jobId: z.uuid(),
  eventSequence: z.number().int().positive(),
  eventType: processingJobEventTypeSchema,
  fromStatus: processingJobStatusSchema.nullable(),
  toStatus: processingJobStatusSchema.nullable(),
  progressPercent: z.number().int().min(0).max(100).nullable(),
  message: z.string().max(512),
  createdAt: z.iso.datetime(),
});

export const processingJobsResponseSchema = z.object({
  jobs: z.array(processingJobSchema),
  total: z.number().int().nonnegative(),
  limit: z.number().int().positive(),
  offset: z.number().int().nonnegative(),
});

export const processingJobDetailResponseSchema = z.object({
  job: processingJobSchema,
  events: z.array(processingJobEventSchema),
});


export const processingJobActionResponseSchema = z.object({
  job: processingJobSchema,
});

export const processingJobRetryResponseSchema = z.object({
  job: processingJobSchema,
  extraction: z.unknown(),
});

export const processingJobSummarySchema = z.object({
  from: z.iso.datetime(),
  to: z.iso.datetime(),
  total: z.number().int().nonnegative(),
  queued: z.number().int().nonnegative(),
  running: z.number().int().nonnegative(),
  succeeded: z.number().int().nonnegative(),
  failed: z.number().int().nonnegative(),
  cancelled: z.number().int().nonnegative(),
});

export type ProcessingJobSummaryDto = z.infer<typeof processingJobSummarySchema>;

export type ProcessingJobStatus = z.infer<typeof processingJobStatusSchema>;
export type ProcessingJobType = z.infer<typeof processingJobTypeSchema>;
export type ProcessingJobDto = z.infer<typeof processingJobSchema>;
export type ProcessingJobEventDto = z.infer<typeof processingJobEventSchema>;
export type ProcessingJobsResponseDto = z.infer<typeof processingJobsResponseSchema>;
export type ProcessingJobDetailDto = z.infer<typeof processingJobDetailResponseSchema>;
