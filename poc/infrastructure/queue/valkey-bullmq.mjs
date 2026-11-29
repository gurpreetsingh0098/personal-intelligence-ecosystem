import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import IORedis from "ioredis";
import { Queue, QueueEvents, Worker } from "bullmq";

const scriptDirectory = dirname(fileURLToPath(import.meta.url));
const repositoryRoot = resolve(scriptDirectory, "../../..");
const restartValkey = process.argv.includes("--restart-valkey");
const connection = {
  host: process.env.VALKEY_HOST ?? "127.0.0.1",
  port: Number(process.env.VALKEY_PORT ?? "6379"),
  username: process.env.VALKEY_USERNAME || undefined,
  password: process.env.VALKEY_PASSWORD || undefined,
  maxRetriesPerRequest: null,
};
const queueName = `pie-infrastructure-poc-${Date.now()}`;
const composeArgs = [
  "compose",
  "--env-file",
  "infra/.env",
  "-f",
  "infra/docker-compose.yml",
];

let queue;
let events;
let worker;
let queueConnection;
let eventsConnection;
let workerConnection;
let activeJobs = 0;
let maximumConcurrency = 0;

const sleep = (milliseconds) =>
  new Promise((resolvePromise) => setTimeout(resolvePromise, milliseconds));

function createRedisClient(label) {
  const client = new IORedis(connection);
  client.on("error", (error) => {
    console.error(`Valkey connection error (${label}): ${error.message}`);
  });
  return client;
}

async function closeRedisClient(client) {
  if (!client) return;
  try {
    if (client.status === "end") return;
    await client.quit();
  } catch {
    client.disconnect();
  }
}

async function processJob(job) {
  if (job.name === "retry-until-third-attempt") {
    if (job.attemptsMade < 2) {
      throw new Error(`Intentional retry test failure on attempt ${job.attemptsMade + 1}`);
    }
    return { attemptsMadeBeforeSuccess: job.attemptsMade };
  }

  if (job.name === "concurrency") {
    activeJobs += 1;
    maximumConcurrency = Math.max(maximumConcurrency, activeJobs);
    try {
      await sleep(150);
      return { value: job.data.value };
    } finally {
      activeJobs -= 1;
    }
  }

  if (job.name === "recovery") {
    return { marker: job.data.marker, recovered: true };
  }

  return { name: job.name, payload: job.data };
}

async function createClients() {
  const newQueueConnection = createRedisClient("queue");
  const newEventsConnection = createRedisClient("queue-events");
  const newQueue = new Queue(queueName, {
    connection: newQueueConnection,
    defaultJobOptions: {
      removeOnComplete: false,
      removeOnFail: false,
    },
  });
  const newEvents = new QueueEvents(queueName, {
    connection: newEventsConnection,
  });

  try {
    await Promise.all([newQueue.waitUntilReady(), newEvents.waitUntilReady()]);
    return {
      queue: newQueue,
      events: newEvents,
      queueConnection: newQueueConnection,
      eventsConnection: newEventsConnection,
    };
  } catch (error) {
    await Promise.all([
      newQueue.close().catch(() => undefined),
      newEvents.close().catch(() => undefined),
      closeRedisClient(newQueueConnection),
      closeRedisClient(newEventsConnection),
    ]);
    throw error;
  }
}

async function createWorker() {
  const newWorkerConnection = createRedisClient("worker");
  const newWorker = new Worker(queueName, processJob, {
    connection: newWorkerConnection,
    concurrency: 3,
  });
  newWorker.on("error", (error) => {
    console.error("BullMQ worker error:", error);
  });

  try {
    await newWorker.waitUntilReady();
    return { worker: newWorker, connection: newWorkerConnection };
  } catch (error) {
    await newWorker.close().catch(() => undefined);
    await closeRedisClient(newWorkerConnection);
    throw error;
  }
}

async function closeWorker() {
  if (worker) {
    await worker.close();
    worker = undefined;
  }
  await closeRedisClient(workerConnection);
  workerConnection = undefined;
}

async function closeQueueClients() {
  if (events) {
    await events.close();
    events = undefined;
  }
  if (queue) {
    await queue.close();
    queue = undefined;
  }
  await Promise.all([
    closeRedisClient(eventsConnection),
    closeRedisClient(queueConnection),
  ]);
  eventsConnection = undefined;
  queueConnection = undefined;
}

async function restartLocalValkey() {
  const containerName = process.env.POC_VALKEY_CONTAINER_NAME;
  console.log(
    containerName
      ? `Restarting Valkey container ${containerName} to test AOF recovery...`
      : "Restarting the local Compose Valkey service to test AOF recovery...",
  );

  const restartArgs = containerName
    ? ["restart", containerName]
    : [...composeArgs, "restart", "valkey"];
  execFileSync("docker", restartArgs, {
    cwd: repositoryRoot,
    stdio: "inherit",
  });

  const pingArgs = containerName
    ? ["exec", containerName, "valkey-cli", "ping"]
    : [...composeArgs, "exec", "-T", "valkey", "valkey-cli", "ping"];
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    try {
      const output = execFileSync("docker", pingArgs, {
        cwd: repositoryRoot,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
        timeout: 3_000,
      });
      if (output.trim() === "PONG") return;
    } catch {
      // The container can briefly be unavailable while Docker restarts it.
    }
    await sleep(500);
  }
  throw new Error("Valkey did not become healthy within 30 seconds after restart.");
}

async function main() {
  console.log(`BullMQ / Valkey POC queue: ${queueName}`);
  console.log(`Valkey endpoint: ${connection.host}:${connection.port}`);
  console.log("BullMQ receives explicit ioredis client instances for native ESM compatibility.");

  ({
    queue,
    events,
    queueConnection,
    eventsConnection,
  } = await createClients());

  const workerSetup = await createWorker();
  worker = workerSetup.worker;
  workerConnection = workerSetup.connection;

  // Duplicate job IDs must not produce two independently processed copies.
  const first = await queue.add(
    "deduplication",
    { payload: "first-write-wins" },
    { jobId: "deduplication-check" },
  );
  const duplicate = await queue.add(
    "deduplication",
    { payload: "second-payload-must-not-create-a-new-job" },
    { jobId: "deduplication-check" },
  );
  assert.equal(first.id, duplicate.id, "same jobId should resolve to the same stored job");
  const dedupeResult = await first.waitUntilFinished(events, 15_000);
  assert.deepEqual(dedupeResult, { name: "deduplication", payload: { payload: "first-write-wins" } });
  console.log("PASS: duplicate job IDs are deduplicated.");

  // The processor deliberately fails twice. BullMQ must retry and then complete.
  const retryJob = await queue.add(
    "retry-until-third-attempt",
    {},
    {
      attempts: 3,
      backoff: { type: "fixed", delay: 100 },
    },
  );
  const retryResult = await retryJob.waitUntilFinished(events, 20_000);
  assert.equal(retryResult.attemptsMadeBeforeSuccess, 2);
  console.log("PASS: configured retry and backoff completed on the third attempt.");

  // Verify worker concurrency never exceeds the configured ceiling.
  const concurrentJobs = await Promise.all(
    Array.from({ length: 9 }, (_, index) =>
      queue.add("concurrency", { value: index }),
    ),
  );
  await Promise.all(
    concurrentJobs.map((job) => job.waitUntilFinished(events, 20_000)),
  );
  assert.ok(maximumConcurrency >= 2, "expected more than one job to run concurrently");
  assert.ok(maximumConcurrency <= 3, "worker exceeded configured concurrency of 3");
  console.log(`PASS: worker concurrency observed at ${maximumConcurrency} (configured maximum 3).`);

  // Stop the worker, persist a waiting job, then start a fresh worker process.
  await closeWorker();
  const recoveryJob = await queue.add(
    "recovery",
    { marker: "queued-before-worker-restart" },
    { jobId: "worker-restart-recovery" },
  );
  assert.equal(await recoveryJob.getState(), "waiting");

  if (restartValkey) {
    // The default Valkey AOF policy fsyncs once per second. Wait for the waiting-job
    // write to reach the append-only log before deliberately restarting the server.
    await sleep(1_500);
    // Close all clients before restarting the Valkey server.
    await closeQueueClients();
    await restartLocalValkey();
    ({
      queue,
      events,
      queueConnection,
      eventsConnection,
    } = await createClients());
  }

  const recoveredWorker = await createWorker();
  worker = recoveredWorker.worker;
  workerConnection = recoveredWorker.connection;

  const recoveredJob = await queue.getJob(recoveryJob.id);
  assert.ok(recoveredJob, "waiting job should still exist after worker/server restart");
  const recoveryResult = await recoveredJob.waitUntilFinished(events, 20_000);
  assert.equal(recoveryResult.marker, "queued-before-worker-restart");
  assert.equal(recoveryResult.recovered, true);
  console.log(
    restartValkey
      ? "PASS: waiting job survived a Valkey AOF restart and was processed by a new worker."
      : "PASS: waiting job survived worker shutdown and was processed by a new worker.",
  );

  console.log("ALL BULLMQ / VALKEY POC CHECKS PASSED.");
}

try {
  await main();
} finally {
  await closeWorker().catch(() => undefined);
  if (events) {
    await events.close().catch(() => undefined);
    events = undefined;
  }
  if (queue) {
    await queue.obliterate({ force: true }).catch((error) => {
      console.error("Could not remove isolated POC queue:", error);
    });
    await queue.close().catch(() => undefined);
    queue = undefined;
  }
  await Promise.all([
    closeRedisClient(eventsConnection),
    closeRedisClient(queueConnection),
  ]);
  eventsConnection = undefined;
  queueConnection = undefined;
}
