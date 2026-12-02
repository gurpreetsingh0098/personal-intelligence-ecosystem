import { createHash, randomUUID } from "node:crypto";
import type { Kysely, Selectable, Transaction } from "kysely";
import type {
  ProcessingJobDto,
  ProcessingJobEventDto,
  ProcessingJobStatus,
  ProcessingJobType,
} from "@pie/contracts/jobs";
import type { DatabaseSchema, ProcessingJobEventsTable, ProcessingJobsTable } from "../db/types.js";

type ProcessingJobRow = Selectable<ProcessingJobsTable>;
type ProcessingJobEventRow = Selectable<ProcessingJobEventsTable>;
type DbExecutor = Kysely<DatabaseSchema> | Transaction<DatabaseSchema>;

export class ProcessingJobNotFoundError extends Error {
  constructor() {
    super("The requested processing job does not exist.");
    this.name = "ProcessingJobNotFoundError";
  }
}

export class ProcessingJobStateError extends Error {
  constructor(message = "The processing job cannot make that state transition.") {
    super(message);
    this.name = "ProcessingJobStateError";
  }
}

export class ProcessingJobIdempotencyConflictError extends Error {
  constructor() {
    super("The Idempotency-Key has already been used for a different processing job.");
    this.name = "ProcessingJobIdempotencyConflictError";
  }
}

function iso(value: Date | string): string {
  return new Date(value).toISOString();
}

function toJobDto(row: ProcessingJobRow): ProcessingJobDto {
  return {
    id: row.id,
    contentId: row.content_id,
    jobType: row.job_type as ProcessingJobType,
    status: row.status as ProcessingJobStatus,
    attemptCount: Number(row.attempt_count),
    maxAttempts: Number(row.max_attempts),
    progressPercent: row.progress_percent === null ? null : Number(row.progress_percent),
    progressMessage: row.progress_message,
    errorCode: row.error_code,
    errorMessage: row.error_message,
    resultRef: row.result_ref,
    availableAt: iso(row.available_at),
    claimedAt: row.claimed_at === null ? null : iso(row.claimed_at),
    startedAt: row.started_at === null ? null : iso(row.started_at),
    finishedAt: row.finished_at === null ? null : iso(row.finished_at),
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}

function toEventDto(row: ProcessingJobEventRow): ProcessingJobEventDto {
  return {
    id: row.id,
    jobId: row.job_id,
    eventSequence: Number(row.event_sequence),
    eventType: row.event_type as ProcessingJobEventDto["eventType"],
    fromStatus: row.from_status as ProcessingJobStatus | null,
    toStatus: row.to_status as ProcessingJobStatus | null,
    progressPercent: row.progress_percent === null ? null : Number(row.progress_percent),
    message: row.message,
    createdAt: iso(row.created_at),
  };
}

function hashIdempotencyKey(value: string): string {
  return createHash("sha256").update(value.trim(), "utf8").digest("hex");
}

async function nextEventSequence(db: DbExecutor, jobId: string): Promise<number> {
  const latest = await db
    .selectFrom("processing_job_events")
    .select((eb) => eb.fn.max<number>("event_sequence").as("latest"))
    .where("job_id", "=", jobId)
    .executeTakeFirst();
  return Number(latest?.latest ?? 0) + 1;
}

async function appendEvent(
  db: DbExecutor,
  input: {
    jobId: string;
    eventType: ProcessingJobEventDto["eventType"];
    fromStatus: ProcessingJobStatus | null;
    toStatus: ProcessingJobStatus | null;
    progressPercent?: number | null;
    message: string;
  },
): Promise<void> {
  await db
    .insertInto("processing_job_events")
    .values({
      id: randomUUID(),
      job_id: input.jobId,
      event_sequence: await nextEventSequence(db, input.jobId),
      event_type: input.eventType,
      from_status: input.fromStatus,
      to_status: input.toStatus,
      progress_percent: input.progressPercent ?? null,
      message: input.message.slice(0, 512),
    })
    .execute();
}

async function findJobByIdempotencyKey(
  db: Kysely<DatabaseSchema>,
  idempotencyHash: string,
): Promise<ProcessingJobRow | undefined> {
  return db
    .selectFrom("processing_jobs")
    .selectAll()
    .where("idempotency_key", "=", idempotencyHash)
    .executeTakeFirst();
}

export interface CreateProcessingJobInput {
  contentId: string;
  jobType: ProcessingJobType;
  idempotencyKey: string;
  maxAttempts?: number;
}

export interface CreateProcessingJobResult {
  job: ProcessingJobDto;
  duplicate: boolean;
}

function isDuplicateKeyError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const candidate = error as { code?: unknown; errno?: unknown };
  return candidate.code === "ER_DUP_ENTRY" || candidate.errno === 1062;
}

export async function createProcessingJob(
  db: Kysely<DatabaseSchema>,
  input: CreateProcessingJobInput,
): Promise<CreateProcessingJobResult> {
  const idempotencyHash = hashIdempotencyKey(input.idempotencyKey);
  const existing = await findJobByIdempotencyKey(db, idempotencyHash);
  if (existing) {
    if (existing.content_id !== input.contentId || existing.job_type !== input.jobType) {
      throw new ProcessingJobIdempotencyConflictError();
    }
    return { job: toJobDto(existing), duplicate: true };
  }

  const content = await db

    .selectFrom("content_items")
    .select("id")
    .where("id", "=", input.contentId)
    .where("deleted_at", "is", null)
    .executeTakeFirst();
  if (!content) throw new ProcessingJobNotFoundError();

  const id = randomUUID();
  const now = new Date();
  const maxAttempts = input.maxAttempts ?? 3;
  const row = {
    id,
    content_id: input.contentId,
    job_type: input.jobType,
    status: "queued" as const,
    idempotency_key: idempotencyHash,
    attempt_count: 0,
    max_attempts: maxAttempts,
    progress_percent: null,
    progress_message: null,
    error_code: null,
    error_message: null,
    result_ref: null,
    available_at: now,
    claimed_at: null,
    started_at: null,
    finished_at: null,
  };

  try {
    await db.transaction().execute(async (trx) => {
      await trx.insertInto("processing_jobs").values(row).execute();
      await appendEvent(trx, {
        jobId: id,
        eventType: "created",
        fromStatus: null,
        toStatus: "queued",
        message: "Job queued.",
      });
    });
  } catch (error) {
    if (!isDuplicateKeyError(error)) throw error;
    const concurrent = await findJobByIdempotencyKey(db, idempotencyHash);
    if (!concurrent) throw error;
    if (concurrent.content_id !== input.contentId || concurrent.job_type !== input.jobType) {
      throw new ProcessingJobIdempotencyConflictError();
    }
    return { job: toJobDto(concurrent), duplicate: true };
  }

  const created = await db

    .selectFrom("processing_jobs")
    .selectAll()
    .where("id", "=", id)
    .executeTakeFirstOrThrow();
  return { job: toJobDto(created), duplicate: false };
}

export async function startProcessingJob(
  db: Kysely<DatabaseSchema>,
  jobId: string,
): Promise<ProcessingJobDto> {
  await db.transaction().execute(async (trx) => {
    const current = await trx
      .selectFrom("processing_jobs")
      .selectAll()
      .where("id", "=", jobId)
      .forUpdate()
      .executeTakeFirst();
    if (!current) throw new ProcessingJobNotFoundError();
    if (current.status !== "queued" || Number(current.attempt_count) >= Number(current.max_attempts)) {
      throw new ProcessingJobStateError();
    }

    const now = new Date();
    await trx
      .updateTable("processing_jobs")
      .set({
        status: "running",
        attempt_count: Number(current.attempt_count) + 1,
        progress_percent: 0,
        progress_message: "Starting",
        claimed_at: now,
        started_at: current.started_at ?? now,
        updated_at: now,
      })
      .where("id", "=", jobId)
      .execute();

    await appendEvent(trx, {
      jobId,
      eventType: "started",
      fromStatus: "queued",
      toStatus: "running",
      progressPercent: 0,
      message: "Processing started.",
    });
  });

  return getProcessingJob(db, jobId);
}

export async function updateProcessingJobProgress(
  db: Kysely<DatabaseSchema>,
  jobId: string,
  percent: number,
  message: string,
): Promise<ProcessingJobDto> {
  if (!Number.isInteger(percent) || percent < 0 || percent > 99) {
    throw new RangeError("Processing progress must be an integer between 0 and 99.");
  }
  await db.transaction().execute(async (trx) => {
    const current = await trx
      .selectFrom("processing_jobs")
      .selectAll()
      .where("id", "=", jobId)
      .forUpdate()
      .executeTakeFirst();
    if (!current) throw new ProcessingJobNotFoundError();
    if (current.status !== "running")
      throw new ProcessingJobStateError("Only a running job can report progress.");

    await trx

      .updateTable("processing_jobs")
      .set({
        progress_percent: percent,
        progress_message: message.slice(0, 512),
        updated_at: new Date(),
      })
      .where("id", "=", jobId)
      .execute();

    await appendEvent(trx, {
      jobId,
      eventType: "progress",
      fromStatus: "running",
      toStatus: "running",
      progressPercent: percent,
      message,
    });
  });

  return getProcessingJob(db, jobId);
}

export async function completeProcessingJob(
  db: Kysely<DatabaseSchema>,
  jobId: string,
  resultRef: string,
): Promise<ProcessingJobDto> {
  await db.transaction().execute(async (trx) => {
    const current = await trx
      .selectFrom("processing_jobs")
      .selectAll()
      .where("id", "=", jobId)
      .forUpdate()
      .executeTakeFirst();
    if (!current) throw new ProcessingJobNotFoundError();
    if (current.status !== "running") throw new ProcessingJobStateError("Only a running job can complete.");

    await trx

      .updateTable("processing_jobs")
      .set({
        status: "succeeded",
        progress_percent: 100,
        progress_message: "Completed",
        result_ref: resultRef,
        error_code: null,
        error_message: null,
        finished_at: new Date(),
        updated_at: new Date(),
      })
      .where("id", "=", jobId)
      .execute();

    await appendEvent(trx, {
      jobId,
      eventType: "succeeded",
      fromStatus: "running",
      toStatus: "succeeded",
      progressPercent: 100,
      message: "Processing completed.",
    });
  });

  return getProcessingJob(db, jobId);
}

export async function failProcessingJob(
  db: Kysely<DatabaseSchema>,
  jobId: string,
  errorCode: string,
  errorMessage: string,
): Promise<ProcessingJobDto> {
  await db.transaction().execute(async (trx) => {
    const current = await trx
      .selectFrom("processing_jobs")
      .selectAll()
      .where("id", "=", jobId)
      .forUpdate()
      .executeTakeFirst();
    if (!current) throw new ProcessingJobNotFoundError();
    if (current.status !== "running") throw new ProcessingJobStateError("Only a running job can fail.");

    await trx

      .updateTable("processing_jobs")
      .set({
        status: "failed",
        error_code: errorCode.slice(0, 80),
        error_message: errorMessage.slice(0, 512),
        progress_message: "Failed",
        finished_at: new Date(),
        updated_at: new Date(),
      })
      .where("id", "=", jobId)
      .execute();

    await appendEvent(trx, {
      jobId,
      eventType: "failed",
      fromStatus: "running",
      toStatus: "failed",
      progressPercent: current.progress_percent,
      message: errorMessage,
    });
  });

  return getProcessingJob(db, jobId);
}

export async function retryProcessingJob(
  db: Kysely<DatabaseSchema>,
  jobId: string,
): Promise<ProcessingJobDto> {
  await db.transaction().execute(async (trx) => {
    const current = await trx
      .selectFrom("processing_jobs")
      .selectAll()
      .where("id", "=", jobId)
      .forUpdate()
      .executeTakeFirst();
    if (!current) throw new ProcessingJobNotFoundError();
    if (current.status !== "failed" || Number(current.attempt_count) >= Number(current.max_attempts)) {
      throw new ProcessingJobStateError("Only a failed job with remaining attempts can be retried.");
    }

    await trx

      .updateTable("processing_jobs")
      .set({
        status: "queued",
        progress_percent: null,
        progress_message: null,
        error_code: null,
        error_message: null,
        result_ref: null,
        available_at: new Date(),
        claimed_at: null,
        finished_at: null,
        updated_at: new Date(),
      })
      .where("id", "=", jobId)
      .execute();

    await appendEvent(trx, {
      jobId,
      eventType: "retry_scheduled",
      fromStatus: "failed",
      toStatus: "queued",
      message: "Retry queued.",
    });
  });

  return getProcessingJob(db, jobId);
}

export async function cancelProcessingJob(
  db: Kysely<DatabaseSchema>,
  jobId: string,
): Promise<ProcessingJobDto> {
  await db.transaction().execute(async (trx) => {
    const current = await trx
      .selectFrom("processing_jobs")
      .selectAll()
      .where("id", "=", jobId)
      .forUpdate()
      .executeTakeFirst();
    if (!current) throw new ProcessingJobNotFoundError();
    if (current.status !== "queued") {
      throw new ProcessingJobStateError("Only a queued job can be cancelled before it starts.");
    }

    await trx

      .updateTable("processing_jobs")
      .set({
        status: "cancelled",
        progress_message: "Cancelled",
        finished_at: new Date(),
        updated_at: new Date(),
      })
      .where("id", "=", jobId)
      .execute();

    await appendEvent(trx, {
      jobId,
      eventType: "cancelled",
      fromStatus: "queued",
      toStatus: "cancelled",
      message: "Job cancelled.",
    });
  });

  return getProcessingJob(db, jobId);
}

export async function getProcessingJob(
  db: Kysely<DatabaseSchema>,
  jobId: string,
): Promise<ProcessingJobDto> {
  const row = await db
    .selectFrom("processing_jobs")
    .selectAll()
    .where("id", "=", jobId)
    .executeTakeFirst();
  if (!row) throw new ProcessingJobNotFoundError();
  return toJobDto(row);
}

export async function getProcessingJobDetail(
  db: Kysely<DatabaseSchema>,
  jobId: string,
): Promise<{ job: ProcessingJobDto; events: ProcessingJobEventDto[] }> {
  const job = await getProcessingJob(db, jobId);
  const events = await db
    .selectFrom("processing_job_events")
    .selectAll()
    .where("job_id", "=", jobId)
    .orderBy("event_sequence", "asc")
    .execute();
  return { job, events: events.map(toEventDto) };
}

export interface ListProcessingJobsOptions {
  status?: ProcessingJobStatus;
  query?: string;
  from?: Date;
  to?: Date;
  limit: number;
  offset: number;
}

export async function listProcessingJobs(
  db: Kysely<DatabaseSchema>,
  options: ListProcessingJobsOptions,
): Promise<{ jobs: ProcessingJobDto[]; total: number; limit: number; offset: number }> {
  let rowsQuery = db.selectFrom("processing_jobs").selectAll();
  let countQuery = db.selectFrom("processing_jobs").select((eb) => eb.fn.countAll<number>().as("total"));
  if (options.status) {
    rowsQuery = rowsQuery.where("status", "=", options.status);
    countQuery = countQuery.where("status", "=", options.status);
  }
  if (options.query?.trim()) {
    const pattern = `%${options.query.trim().toLowerCase()}%`;
    rowsQuery = rowsQuery.where((eb) => eb.or([
      eb("id", "like", pattern),
      eb("content_id", "like", pattern),
      eb("job_type", "like", pattern),
    ]));
    countQuery = countQuery.where((eb) => eb.or([
      eb("id", "like", pattern),
      eb("content_id", "like", pattern),
      eb("job_type", "like", pattern),
    ]));
  }
  if (options.from) {
    rowsQuery = rowsQuery.where("created_at", ">=", options.from);
    countQuery = countQuery.where("created_at", ">=", options.from);
  }
  if (options.to) {
    rowsQuery = rowsQuery.where("created_at", "<=", options.to);
    countQuery = countQuery.where("created_at", "<=", options.to);
  }
  const [rows, count] = await Promise.all([
    rowsQuery.orderBy("created_at", "desc").orderBy("id", "desc")
      .limit(options.limit).offset(options.offset).execute(),
    countQuery.executeTakeFirstOrThrow(),
  ]);
  return {
    jobs: rows.map(toJobDto),
    total: Number(count.total),
    limit: options.limit,
    offset: options.offset,
  };
}

export async function getProcessingJobSummary(
  db: Kysely<DatabaseSchema>,
  from: Date,
  to: Date,
): Promise<{
  from: string;
  to: string;
  total: number;
  queued: number;
  running: number;
  succeeded: number;
  failed: number;
  cancelled: number;
}> {
  const rows = await db
    .selectFrom("processing_jobs")
    .select("status")
    .select((eb) => eb.fn.countAll<number>().as("count"))
    .where("created_at", ">=", from)
    .where("created_at", "<=", to)
    .groupBy("status")
    .execute();

  const counts = {
    queued: 0,
    running: 0,
    succeeded: 0,
    failed: 0,
    cancelled: 0,
  };
  for (const row of rows) {
    if (Object.hasOwn(counts, row.status)) {
      counts[row.status as keyof typeof counts] = Number(row.count);
    }
  }

  return {
    from: from.toISOString(),
    to: to.toISOString(),
    total: Object.values(counts).reduce((sum, count) => sum + count, 0),
    ...counts,
  };
}
