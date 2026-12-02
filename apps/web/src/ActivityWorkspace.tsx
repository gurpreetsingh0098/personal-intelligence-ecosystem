import { useCallback, useDeferredValue, useEffect, useMemo, useState } from "react";
import type {
  ProcessingJobDetailDto,
  ProcessingJobStatus,
  ProcessingJobSummaryDto,
} from "@pie/contracts/jobs";
import {
  cancelProcessingJob,
  getProcessingJobDetail,
  getProcessingJobs,
  getProcessingJobSummary,
  retryProcessingJob,
} from "./lib/api";

type ActivityRange = "24h" | "7d" | "30d";
type ActivityFilter = "all" | ProcessingJobStatus;
type LoadState = "loading" | "ready" | "error";

const RANGE_OPTIONS: ReadonlyArray<{ value: ActivityRange; label: string; milliseconds: number }> = [
  { value: "24h", label: "24 hours", milliseconds: 24 * 60 * 60 * 1000 },
  { value: "7d", label: "7 days", milliseconds: 7 * 24 * 60 * 60 * 1000 },
  { value: "30d", label: "30 days", milliseconds: 30 * 24 * 60 * 60 * 1000 },
];

const FILTER_OPTIONS: ReadonlyArray<{ value: ActivityFilter; label: string }> = [
  { value: "all", label: "All activity" },
  { value: "queued", label: "Queued" },
  { value: "running", label: "Running" },
  { value: "succeeded", label: "Completed" },
  { value: "failed", label: "Failed" },
  { value: "cancelled", label: "Cancelled" },
];

function statusLabel(status: ProcessingJobStatus): string {
  const labels: Record<ProcessingJobStatus, string> = {
    queued: "Queued",
    running: "Running",
    succeeded: "Completed",
    failed: "Failed",
    cancelled: "Cancelled",
  };
  return labels[status];
}

function formatDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Date unavailable"
    : new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(date);
}

function formatElapsed(start: string | null, finish: string | null): string {
  if (!start || !finish) return "—";
  const milliseconds = Math.max(0, new Date(finish).getTime() - new Date(start).getTime());
  if (!Number.isFinite(milliseconds)) return "—";
  if (milliseconds < 1000) return `${milliseconds} ms`;
  if (milliseconds < 60_000) return `${(milliseconds / 1000).toFixed(1)} s`;
  return `${Math.floor(milliseconds / 60_000)}m ${Math.floor((milliseconds % 60_000) / 1000)}s`;
}

function shortId(value: string): string {
  return value.slice(0, 8);
}

function rangeBounds(range: ActivityRange, refreshToken: number): { from: string; to: string } {
  const selected = RANGE_OPTIONS.find((item) => item.value === range) ?? RANGE_OPTIONS[1];
  const to = new Date(Date.now() + refreshToken);
  const from = new Date(to.getTime() - selected.milliseconds);
  return { from: from.toISOString(), to: to.toISOString() };
}

export default function ActivityWorkspace() {
  const [range, setRange] = useState<ActivityRange>("7d");
  const [filter, setFilter] = useState<ActivityFilter>("all");
  const [summary, setSummary] = useState<ProcessingJobSummaryDto | null>(null);
  const [jobs, setJobs] = useState<ProcessingJobDetailDto["job"][]>([]);
  const [loadingMore, setLoadingMore] = useState(false);
  const [jobTotal, setJobTotal] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<ProcessingJobDetailDto | null>(null);
  const [loadState, setLoadState] = useState<LoadState>("loading");
  const [detailLoading, setDetailLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [pendingAction, setPendingAction] = useState<"retry" | "cancel" | null>(null);
  const [detailRefreshVersion, setDetailRefreshVersion] = useState(0);
  const [rangeEpoch, setRangeEpoch] = useState(0);
  const [search, setSearch] = useState("");
  const deferredSearch = useDeferredValue(search);

  const bounds = useMemo(() => rangeBounds(range, rangeEpoch), [range, rangeEpoch]);
  const detailRequest = useMemo(
    () => ({ id: selectedId, refreshToken: detailRefreshVersion }),
    [selectedId, detailRefreshVersion],
  );

  useEffect(() => {
    const controller = new AbortController();
    setLoadState("loading");
    setError("");
    void Promise.all([
      getProcessingJobSummary(bounds.from, bounds.to, controller.signal),
      getProcessingJobs(
        {
          ...(filter === "all" ? {} : { status: filter }),
          query: deferredSearch,
          from: bounds.from,
          to: bounds.to,
          limit: 100,
          offset: 0,
        },
        controller.signal,
      ),
    ])
      .then(([nextSummary, result]) => {
        setSummary(nextSummary);
        setJobs(result.jobs);
        setJobTotal(result.total);
        setSelectedId((current) =>
          current && result.jobs.some((job) => job.id === current) ? current : (result.jobs[0]?.id ?? null),
        );
        setLoadState("ready");
      })
      .catch((reason: unknown) => {
        if (reason instanceof DOMException && reason.name === "AbortError") return;
        setError(reason instanceof Error ? reason.message : "Activity could not be loaded.");
        setLoadState("error");
      });
    return () => controller.abort();
  }, [bounds.from, bounds.to, deferredSearch, filter]);

  useEffect(() => {
    const requestedId = detailRequest.id;
    if (!requestedId) {
      setDetail(null);
      return;
    }
    const controller = new AbortController();
    setDetailLoading(true);
    void getProcessingJobDetail(requestedId, controller.signal)
      .then(setDetail)
      .catch((reason: unknown) => {
        if (reason instanceof DOMException && reason.name === "AbortError") return;
        setDetail(null);
        setError(reason instanceof Error ? reason.message : "Job details could not be loaded.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setDetailLoading(false);
      });
    return () => controller.abort();
  }, [detailRequest]);

  const refresh = useCallback(() => {
    setRangeEpoch((value) => value + 1);
    setDetailRefreshVersion((value) => value + 1);
  }, []);

  async function runAction(action: "retry" | "cancel") {
    if (!selectedId) return;
    setPendingAction(action);
    setError("");
    setNotice("");
    try {
      if (action === "retry") {
        await retryProcessingJob(selectedId);
        setNotice("The failed job was retried and completed.");
      } else {
        await cancelProcessingJob(selectedId);
        setNotice("The queued job was cancelled.");
      }
      refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "The action could not be completed.");
      refresh();
    } finally {
      setPendingAction(null);
    }
  }

  async function loadMore() {
    if (loadingMore || jobs.length >= jobTotal) return;
    setLoadingMore(true);
    setError("");
    try {
      const result = await getProcessingJobs({
        ...(filter === "all" ? {} : { status: filter }),
        query: deferredSearch,
        from: bounds.from,
        to: bounds.to,
        limit: 100,
        offset: jobs.length,
      });
      setJobs((current) => {
        const known = new Set(current.map((job) => job.id));
        return [...current, ...result.jobs.filter((job) => !known.has(job.id))];
      });
      setJobTotal(result.total);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "More jobs could not be loaded.");
    } finally {
      setLoadingMore(false);
    }
  }

  const total = summary?.total ?? 0;
  const outcomes = [
    { key: "succeeded", label: "Completed", count: summary?.succeeded ?? 0 },
    { key: "failed", label: "Failed", count: summary?.failed ?? 0 },
    { key: "running", label: "Running", count: summary?.running ?? 0 },
    { key: "queued", label: "Queued", count: summary?.queued ?? 0 },
    { key: "cancelled", label: "Cancelled", count: summary?.cancelled ?? 0 },
  ];

  return (
    <section className="activity-workspace" aria-labelledby="activity-heading">
      <header className="activity-page-heading">
        <div>
          <p className="eyebrow">PROCESSING · HISTORY</p>
          <h1 id="activity-heading">Activity</h1>
          <p className="page-description">
            Review processing runs, inspect what happened, and recover failed work.
          </p>
        </div>
        <div className="activity-heading-actions">
          <fieldset className="activity-range-control">
            <legend className="visually-hidden">Activity date range</legend>
            {RANGE_OPTIONS.map((option) => (
              <button
                className={range === option.value ? "selected" : ""}
                type="button"
                key={option.value}
                aria-pressed={range === option.value}
                onClick={() => setRange(option.value)}
              >
                {option.label}
              </button>
            ))}
          </fieldset>
          <button
            className="secondary-button"
            type="button"
            onClick={refresh}
            disabled={loadState === "loading"}
          >
            ↻ Refresh
          </button>
        </div>
      </header>

      {notice ? (
        <div className="activity-notice" role="status">
          {notice}
        </div>
      ) : null}
      {error ? (
        <div className="activity-error" role="alert">
          {error}
        </div>
      ) : null}

      <section className="activity-summary-grid" aria-label="Processing summary">
        <article className="activity-summary-card">
          <span>Total jobs</span>
          <strong>{summary?.total ?? "—"}</strong>
          <small>Recorded in this period</small>
        </article>
        <article className="activity-summary-card">
          <span>Completed</span>
          <strong>{summary?.succeeded ?? "—"}</strong>
          <small>Successful processing runs</small>
        </article>
        <article className="activity-summary-card">
          <span>In progress</span>
          <strong>{(summary?.queued ?? 0) + (summary?.running ?? 0)}</strong>
          <small>
            {summary?.queued ?? 0} queued · {summary?.running ?? 0} running
          </small>
        </article>
        <article className="activity-summary-card activity-summary-card--attention">
          <span>Failed</span>
          <strong>{summary?.failed ?? "—"}</strong>
          <small>Review or retry these jobs</small>
        </article>
      </section>

      <section className="activity-outcomes" aria-label="Job outcomes">
        <div className="activity-outcomes-heading">
          <div>
            <p className="panel-eyebrow">OUTCOMES</p>
            <h2>Processing results</h2>
          </div>
          <span>{total} total</span>
        </div>
        <div
          className="activity-outcome-track"
          role="img"
          aria-label={outcomes.map((item) => `${item.label}: ${item.count}`).join(", ")}
        >
          {outcomes.map((item) => (
            <span
              key={item.key}
              className={`activity-outcome-segment outcome-${item.key}`}
              style={{ width: total ? `${(item.count / total) * 100}%` : "0%" }}
            />
          ))}
        </div>
        <div className="activity-outcome-legend">
          {outcomes.map((item) => (
            <span key={item.key}>
              <i className={`outcome-dot outcome-${item.key}`} />
              {item.label} <strong>{item.count}</strong>
            </span>
          ))}
        </div>
      </section>

      <section className="activity-main-grid">
        <section className="activity-list-panel" aria-label="Processing jobs">
          <header className="activity-list-heading">
            <div>
              <p className="panel-eyebrow">JOB LEDGER</p>
              <h2>Recent activity</h2>
            </div>
            <span className="item-count">{jobs.length}</span>
          </header>
          <div className="activity-list-controls">
            <label className="search-field">
              <span aria-hidden="true">⌕</span>
              <input
                type="search"
                aria-label="Search jobs"
                placeholder="Search job or content ID"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </label>
            <label className="activity-filter-label">
              <span>Status</span>
              <select value={filter} onChange={(event) => setFilter(event.target.value as ActivityFilter)}>
                {FILTER_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="activity-job-list" aria-live="polite">
            {loadState === "loading" ? (
              <div className="activity-state" role="status">
                Loading activity…
              </div>
            ) : loadState === "error" ? (
              <div className="activity-state" role="alert">
                Activity is unavailable.
              </div>
            ) : jobs.length === 0 ? (
              <div className="activity-state">
                <strong>No processing jobs in this period</strong>
                <span>Webpage extraction runs will appear here when you process saved links.</span>
              </div>
            ) : (
              jobs.map((job) => (
                <button
                  className={`activity-job-row${selectedId === job.id ? " active" : ""}`}
                  type="button"
                  key={job.id}
                  aria-pressed={selectedId === job.id}
                  onClick={() => setSelectedId(job.id)}
                >
                  <span className={`activity-job-icon status-${job.status}`} aria-hidden="true">
                    {job.status === "succeeded"
                      ? "✓"
                      : job.status === "failed"
                        ? "!"
                        : job.status === "running"
                          ? "◌"
                          : job.status === "cancelled"
                            ? "×"
                            : "·"}
                  </span>
                  <span className="activity-job-copy">
                    <strong>{job.jobType.replaceAll("_", " ")}</strong>
                    <small>
                      Content {shortId(job.contentId)} · Job {shortId(job.id)}
                    </small>
                    <small>{formatDate(job.createdAt)}</small>
                  </span>
                  <span className="activity-job-meta">
                    <span className={`status-label status-${job.status}`}>
                      {statusLabel(job.status)}
                    </span>
                    <small>
                      {job.attemptCount}/{job.maxAttempts} attempts
                    </small>
                  </span>
                </button>
              ))
            )}
          </div>
          <footer className="activity-list-footer">
            <span>
              Showing {jobs.length} of {jobTotal} matching jobs
            </span>
            {jobs.length < jobTotal ? (
              <button
                className="text-button"
                type="button"
                onClick={() => void loadMore()}
                disabled={loadingMore}
              >
                {loadingMore ? "Loading…" : "Load more"}
              </button>
            ) : null}
          </footer>
        </section>

        <aside className="activity-detail-panel" aria-label="Selected job details">
          {detailLoading ? (
            <div className="activity-state" role="status">
              Loading job details…
            </div>
          ) : detail ? (
            <>
              <header className="activity-detail-heading">
                <div>
                  <p className="panel-eyebrow">EXECUTION DETAILS</p>
                  <h2>{detail.job.jobType.replaceAll("_", " ")}</h2>
                </div>
                <span className={`status-label status-${detail.job.status}`}>
                  {statusLabel(detail.job.status)}
                </span>
              </header>
              <dl className="activity-detail-facts">
                <div>
                  <dt>Job ID</dt>
                  <dd title={detail.job.id}>{shortId(detail.job.id)}</dd>
                </div>
                <div>
                  <dt>Content ID</dt>
                  <dd title={detail.job.contentId}>{shortId(detail.job.contentId)}</dd>
                </div>
                <div>
                  <dt>Attempts</dt>
                  <dd>
                    {detail.job.attemptCount} / {detail.job.maxAttempts}
                  </dd>
                </div>
                <div>
                  <dt>Duration</dt>
                  <dd>{formatElapsed(detail.job.startedAt, detail.job.finishedAt)}</dd>
                </div>
                <div>
                  <dt>Created</dt>
                  <dd>{formatDate(detail.job.createdAt)}</dd>
                </div>
                <div>
                  <dt>Finished</dt>
                  <dd>{detail.job.finishedAt ? formatDate(detail.job.finishedAt) : "Not finished"}</dd>
                </div>
              </dl>
              {detail.job.errorMessage ? (
                <div className="activity-job-error">
                  <strong>{detail.job.errorCode ?? "Processing error"}</strong>
                  <p>{detail.job.errorMessage}</p>
                </div>
              ) : null}
              <div className="activity-detail-actions">
                {detail.job.status === "failed" ? (
                  <button
                    className="primary-button"
                    type="button"
                    onClick={() => void runAction("retry")}
                    disabled={pendingAction !== null}
                  >
                    {pendingAction === "retry" ? "Retrying…" : "Retry job"}
                  </button>
                ) : null}
                {detail.job.status === "queued" ? (
                  <button
                    className="secondary-button"
                    type="button"
                    onClick={() => void runAction("cancel")}
                    disabled={pendingAction !== null}
                  >
                    {pendingAction === "cancel" ? "Cancelling…" : "Cancel queued job"}
                  </button>
                ) : null}
              </div>
              <section className="activity-timeline" aria-labelledby="activity-timeline-heading">
                <div className="activity-timeline-heading">
                  <h3 id="activity-timeline-heading">Execution history</h3>
                  <span>{detail.events.length} events</span>
                </div>
                {detail.events.map((event) => (
                  <article className="activity-event" key={event.id}>
                    <span className={`activity-event-marker event-${event.eventType}`} aria-hidden="true" />
                    <div>
                      <div className="activity-event-title">
                        <strong>{event.eventType.replaceAll("_", " ")}</strong>
                        <time dateTime={event.createdAt}>{formatDate(event.createdAt)}</time>
                      </div>
                      <p>{event.message}</p>
                      {event.progressPercent !== null ? <small>{event.progressPercent}%</small> : null}
                    </div>
                  </article>
                ))}
              </section>
            </>
          ) : (
            <div className="activity-state activity-detail-empty">
              <strong>Select a processing job</strong>
              <span>Its state transitions and available recovery actions will appear here.</span>
            </div>
          )}
        </aside>
      </section>
      <p className="activity-footnote">
        Activity is sourced from durable MariaDB job history. Queue-backed background processing is not
        enabled yet.
      </p>
    </section>
  );
}
