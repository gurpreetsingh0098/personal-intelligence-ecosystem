import { useEffect, useRef, useState } from "react";
import type {
  TimelineCardDto,
  TimelineGroupDto,
  TimelineMediaFilter,
  TimelineResponseDto,
} from "@pie/contracts/timeline";
import LocalMediaGallery from "./LocalMediaGallery";
import { contentAssetDownloadUrl, contentAssetInlinePreviewUrl, getTimeline } from "./lib/api";

type Layout = "wall" | "list";
type LoadState = "loading" | "ready" | "error";

const PLATFORMS = [
  ["all", "All platforms"],
  ["whatsapp", "WhatsApp"],
  ["web", "Web"],
  ["manual", "Manual"],
  ["telegram", "Telegram"],
  ["discord", "Discord"],
  ["instagram", "Instagram"],
  ["pinterest", "Pinterest"],
  ["youtube", "YouTube"],
  ["x", "X"],
  ["reddit", "Reddit"],
  ["tiktok", "TikTok"],
  ["other", "Other"],
] as const;
const MEDIA: Array<[TimelineMediaFilter, string]> = [
  ["all", "All media"],
  ["image", "Images"],
  ["video", "Videos"],
  ["file", "Files"],
  ["link", "Links"],
  ["text", "Notes and messages"],
];

function abortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === "AbortError";
}
function platformName(value: string): string {
  return PLATFORMS.find(([id]) => id === value)?.[1] ?? value;
}
function itemKind(value: string): string {
  return (
    (
      {
        link: "Link",
        text: "Note",
        image: "Image",
        video: "Video",
        audio: "Audio",
        document: "File",
      } as Record<string, string>
    )[value] ?? "Item"
  );
}
function parseLocalWallClock(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})\.(\d{3})$/.exec(value);
  if (!match) return null;
  const [year, month, day, hour, minute, second, millisecond] = match.slice(1).map(Number);
  if (
    year === undefined ||
    month === undefined ||
    day === undefined ||
    hour === undefined ||
    minute === undefined ||
    second === undefined ||
    millisecond === undefined
  )
    return null;
  const date = new Date(Date.UTC(year, month - 1, day, hour, minute, second, millisecond));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day ||
    date.getUTCHours() !== hour ||
    date.getUTCMinutes() !== minute ||
    date.getUTCSeconds() !== second
  )
    return null;
  return date;
}

function formatSourceDate(group: TimelineGroupDto): string {
  if (!group.sourceAt)
    return group.message?.rawTimestamp
      ? `Date not interpreted · ${group.message.rawTimestamp}`
      : "Source date unknown";
  if (group.type === "message") {
    const date = parseLocalWallClock(group.sourceAt);
    return date
      ? `${new Intl.DateTimeFormat(undefined, {
          dateStyle: "medium",
          timeStyle: "short",
          timeZone: "UTC",
        }).format(date)} · source local time (timezone not provided)`
      : "Source date unavailable";
  }
  const date = new Date(group.sourceAt);
  return Number.isNaN(date.getTime())
    ? "Source date unavailable"
    : new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(date);
}
function formatImportDate(value: string): string {
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(
    new Date(value),
  );
}
function cardPreview(card: TimelineCardDto): string {
  return card.content.summary ?? card.content.rawText ?? card.content.canonicalUrl ?? "Saved item";
}
function cardUrl(card: TimelineCardDto): string | null {
  return card.content.canonicalUrl ?? card.sources.find((source) => source.originalUrl)?.originalUrl ?? null;
}
function mediaPreview(card: TimelineCardDto) {
  for (const media of card.mediaAssets) {
    if (media.processingStatus !== "ready" || !media.previewAssetId) continue;
    const asset = card.assets.find((candidate) => candidate.id === media.previewAssetId);
    if (asset) return { media, asset };
  }
  return null;
}

interface TimelineDayGroup {
  key: string;
  label: string;
  groups: TimelineGroupDto[];
}

function groupTimelineByDate(groups: readonly TimelineGroupDto[]): TimelineDayGroup[] {
  const days = new Map<string, TimelineDayGroup>();
  for (const group of groups) {
    const dateKey = group.sourceAt?.slice(0, 10);
    const parsedDate = dateKey ? new Date(`${dateKey}T00:00:00`) : null;
    const date = parsedDate && !Number.isNaN(parsedDate.getTime()) ? parsedDate : null;
    const key = date && dateKey ? dateKey : "undated";
    let day = days.get(key);
    if (!day) {
      day = {
        key,
        label: date ? new Intl.DateTimeFormat(undefined, { dateStyle: "full" }).format(date) : "Date unknown",
        groups: [],
      };
      days.set(key, day);
    }
    day.groups.push(group);
  }
  return [...days.values()];
}

export default function TimelineWorkspace() {
  const [layout, setLayout] = useState<Layout>("wall");
  const [query, setQuery] = useState("");
  const [platform, setPlatform] = useState("all");
  const [mediaType, setMediaType] = useState<TimelineMediaFilter>("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(1);
  const [retryKey, setRetryKey] = useState(0);
  const [data, setData] = useState<TimelineResponseDto | null>(null);
  const [state, setState] = useState<LoadState>("loading");
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<{
    group: TimelineGroupDto;
    card: TimelineCardDto;
  } | null>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLElement>(null);
  const restoreFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const timeout = window.setTimeout(
      () => {
        setState("loading");
        setError("");
        void getTimeline(
          {
            page,
            limit: 24,
            query,
            platform: platform === "all" ? undefined : platform,
            mediaType,
            from: from || undefined,
            to: to || undefined,
          },
          controller.signal,
        )
          .then((result) => {
            setData(result);
            setState("ready");
          })
          .catch((requestError: unknown) => {
            if (abortError(requestError)) return;
            setError(
              requestError instanceof Error ? requestError.message : "The Timeline could not be loaded.",
            );
            setState("error");
          });
      },
      query.trim() && retryKey === 0 ? 220 : 0,
    );
    return () => {
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [from, mediaType, page, platform, query, retryKey, to]);

  useEffect(() => {
    if (!selected) return;
    closeRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setSelected(null);
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = Array.from(
        dialogRef.current?.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ) ?? [],
      ).filter((element) => element.getClientRects().length > 0);
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!first || !last) {
        event.preventDefault();
        return;
      }
      const focusIsOutside = !dialogRef.current?.contains(document.activeElement);
      if (event.shiftKey && (document.activeElement === first || focusIsOutside)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || focusIsOutside)) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      restoreFocusRef.current?.focus();
    };
  }, [selected]);

  function clearFilters() {
    setQuery("");
    setPlatform("all");
    setMediaType("all");
    setFrom("");
    setTo("");
    setPage(1);
  }
  function open(group: TimelineGroupDto, card: TimelineCardDto, trigger: HTMLButtonElement) {
    restoreFocusRef.current = trigger;
    setSelected({ group, card });
  }

  const groups = data?.groups ?? [];
  const days = groupTimelineByDate(groups);
  const pagination = data?.pagination;

  return (
    <section className="timeline-workspace" aria-label="Visual Timeline">
      <header className="page-heading timeline-page-heading">
        <div>
          <p className="eyebrow">YOUR LIBRARY · CHRONOLOGY</p>
          <h1>Timeline</h1>
          <p className="page-description">
            Browse saved links, media and message context in the order they were originally shared.
          </p>
        </div>
        <fieldset className="timeline-view-switch">
          <legend className="timeline-view-legend">Timeline layout</legend>
          <button
            type="button"
            aria-pressed={layout === "wall"}
            className={layout === "wall" ? "selected" : ""}
            onClick={() => setLayout("wall")}
          >
            ▦ Wall
          </button>
          <button
            type="button"
            aria-pressed={layout === "list"}
            className={layout === "list" ? "selected" : ""}
            onClick={() => setLayout("list")}
          >
            ☷ List
          </button>
        </fieldset>
      </header>

      <section className="timeline-filter-panel" aria-label="Timeline filters">
        <label className="timeline-search-field">
          <span aria-hidden="true">⌕</span>
          <input
            type="search"
            aria-label="Search Timeline"
            placeholder="Search your saved library"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setPage(1);
            }}
          />
          {query ? (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => {
                setQuery("");
                setPage(1);
              }}
            >
              ×
            </button>
          ) : null}
        </label>
        <label className="timeline-filter-field">
          <span>Platform</span>
          <select
            value={platform}
            onChange={(event) => {
              setPlatform(event.target.value);
              setPage(1);
            }}
          >
            {PLATFORMS.map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="timeline-filter-field">
          <span>Media</span>
          <select
            value={mediaType}
            onChange={(event) => {
              setMediaType(event.target.value as TimelineMediaFilter);
              setPage(1);
            }}
          >
            {MEDIA.map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="timeline-filter-field timeline-date-field">
          <span>From</span>
          <input
            type="date"
            value={from}
            max={to || undefined}
            onChange={(event) => {
              setFrom(event.target.value);
              setPage(1);
            }}
          />
        </label>
        <label className="timeline-filter-field timeline-date-field">
          <span>To</span>
          <input
            type="date"
            value={to}
            min={from || undefined}
            onChange={(event) => {
              setTo(event.target.value);
              setPage(1);
            }}
          />
        </label>
        <button
          type="button"
          className="timeline-reset-button"
          disabled={!query && platform === "all" && mediaType === "all" && !from && !to}
          onClick={clearFilters}
        >
          Reset
        </button>
      </section>

      <div className="timeline-results-bar" aria-live="polite">
        <span>
          {pagination ? `${pagination.total.toLocaleString()} timeline entries` : "Loading timeline…"}
        </span>
        <span>Newest source activity first</span>
      </div>

      {state === "loading" ? (
        <div className="timeline-loading" role="status" aria-label="Loading Timeline">
          <span />
          <span />
          <span />
          <span />
        </div>
      ) : state === "error" ? (
        <section className="timeline-state-card" role="alert">
          <span className="timeline-state-symbol" aria-hidden="true">
            !
          </span>
          <h2>Timeline unavailable</h2>
          <p>{error}</p>
          <button
            type="button"
            className="secondary-button"
            onClick={() => setRetryKey((value) => value + 1)}
          >
            Try again
          </button>
        </section>
      ) : groups.length === 0 ? (
        <section className="timeline-state-card">
          <span className="timeline-state-symbol" aria-hidden="true">
            ⌕
          </span>
          <h2>No matching timeline entries</h2>
          <p>Try broadening your search or clearing one of the filters.</p>
          <button type="button" className="secondary-button" onClick={clearFilters}>
            Clear filters
          </button>
        </section>
      ) : (
        <div className="timeline-days">
          {days.map((day) => (
            <section className="timeline-day" key={day.key} aria-label={`Entries for ${day.label}`}>
              <header className="timeline-day-header">
                <h2>{day.label}</h2>
                <span>
                  {day.groups.length} {day.groups.length === 1 ? "entry" : "entries"}
                </span>
              </header>
              <div className={`timeline-entries ${layout === "wall" ? "timeline-wall" : "timeline-list"}`}>
                {day.groups.map((group) => (
                  <article className="timeline-group" key={group.id}>
                    <header className="timeline-group-header">
                      <div className="timeline-group-heading">
                        <span
                          className={`timeline-platform-mark platform-${group.platform}`}
                          aria-hidden="true"
                        >
                          {group.platform === "whatsapp" ? "W" : group.platform === "web" ? "↗" : "•"}
                        </span>
                        <div>
                          <p className="timeline-group-source">
                            {group.type === "message"
                              ? (group.conversationLabel ?? "WhatsApp conversation")
                              : platformName(group.platform)}
                          </p>
                          <h3>
                            {group.type === "message"
                              ? (group.message?.senderLabel ?? "Unknown sender")
                              : group.cards[0]?.content.title}
                          </h3>
                        </div>
                      </div>
                      <time
                        dateTime={group.sourceAt ?? undefined}
                        className={group.sourceAt ? "" : "date-unknown"}
                      >
                        {formatSourceDate(group)}
                      </time>
                    </header>
                    {group.message ? <p className="timeline-message-text">{group.message.text}</p> : null}
                    {!group.sourceAt && group.type === "message" ? (
                      <p className="timeline-undated-note">
                        Original time is uncertain. Imported {formatImportDate(group.ingestedAt)}; import time
                        is not used for chronology.
                      </p>
                    ) : null}
                    <div className="timeline-card-grid">
                      {group.cards.map((card, index) => (
                        <TimelineCard
                          key={`${group.id}-${card.content.id}-${card.position ?? index}`}
                          card={card}
                          onOpen={(target) => open(group, card, target)}
                        />
                      ))}
                      {group.hasMoreCards ? (
                        <p className="timeline-more-cards">
                          {group.totalCardCount - group.cards.length} additional linked items are grouped
                          under this message.
                        </p>
                      ) : null}
                    </div>
                  </article>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}

      {state === "ready" && pagination && pagination.totalPages > 1 ? (
        <nav className="timeline-pagination" aria-label="Timeline pages">
          <button
            type="button"
            className="secondary-button"
            disabled={page <= 1}
            onClick={() => setPage((value) => Math.max(1, value - 1))}
          >
            ← Previous
          </button>
          <span>
            Page {pagination.page} of {pagination.totalPages}
          </span>
          <button
            type="button"
            className="secondary-button"
            disabled={page >= pagination.totalPages}
            onClick={() => setPage((value) => value + 1)}
          >
            Next →
          </button>
        </nav>
      ) : null}

      {selected ? (
        <div className="modal-backdrop timeline-detail-backdrop" role="presentation">
          <section
            ref={dialogRef}
            className="timeline-detail-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="timeline-detail-title"
          >
            <header className="timeline-detail-header">
              <div>
                <p className="panel-eyebrow">
                  {selected.group.type === "message"
                    ? `WHATSAPP · ${selected.group.conversationLabel ?? "CONVERSATION"}`
                    : platformName(selected.group.platform).toUpperCase()}
                </p>
                <h2 id="timeline-detail-title">{selected.card.content.title}</h2>
                <p>{formatSourceDate(selected.group)}</p>
              </div>
              <button
                ref={closeRef}
                type="button"
                className="dialog-close"
                aria-label="Close Timeline detail"
                onClick={() => setSelected(null)}
              >
                ×
              </button>
            </header>
            {selected.group.message ? (
              <section className="timeline-detail-message" aria-label="Original source message">
                <div>
                  <strong>{selected.group.message.senderLabel ?? "Unknown sender"}</strong>
                  <span>{selected.group.message.rawTimestamp ?? "Timestamp unknown"}</span>
                </div>
                <p>{selected.group.message.text}</p>
                {selected.group.message.timestampConfidence !== "unambiguous-local" ? (
                  <small>
                    Timestamp confidence: {selected.group.message.timestampConfidence}. No timezone was
                    inferred.
                  </small>
                ) : null}
              </section>
            ) : null}
            <div className="timeline-detail-body">
              {selected.card.mediaAssets.length ? (
                <LocalMediaGallery mediaAssets={selected.card.mediaAssets} assets={selected.card.assets} />
              ) : null}
              {selected.card.content.summary ? (
                <p className="timeline-detail-summary">{selected.card.content.summary}</p>
              ) : null}
              {selected.card.content.rawText &&
              selected.card.content.rawText !== selected.group.message?.text ? (
                <pre className="timeline-detail-text">{selected.card.content.rawText}</pre>
              ) : null}
              {cardUrl(selected.card) ? (
                <a
                  className="timeline-detail-source-link"
                  href={cardUrl(selected.card) ?? undefined}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Open original source ↗
                </a>
              ) : null}
              {selected.card.assets.some(
                (asset) => asset.role === "original" || asset.role === "transcript",
              ) ? (
                <section className="timeline-detail-section">
                  <h3>Local files</h3>
                  <ul>
                    {selected.card.assets
                      .filter((asset) => asset.role === "original" || asset.role === "transcript")
                      .map((asset) => (
                        <li key={asset.id}>
                          <a href={contentAssetDownloadUrl(asset.id)}>{asset.filename}</a>
                          <span>{asset.byteSize.toLocaleString()} bytes</span>
                        </li>
                      ))}
                  </ul>
                </section>
              ) : null}
              {selected.card.sources.length ? (
                <section className="timeline-detail-section">
                  <h3>Source history</h3>
                  <ul>
                    {selected.card.sources.map((source) => (
                      <li key={source.id}>
                        <strong>{platformName(source.platform)}</strong>
                        <span>{source.senderLabel ?? source.integration ?? "Original capture"}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              ) : null}
              {selected.card.creatorAttributions.length ? (
                <section className="timeline-detail-section">
                  <h3>Creator attribution</h3>
                  <ul>
                    {selected.card.creatorAttributions.map((attribution) => (
                      <li key={attribution.id}>
                        <strong>{attribution.observedCreatorName ?? "Creator"}</strong>
                        <span>
                          {attribution.role.replaceAll("_", " ")} ·{" "}
                          {attribution.confidence.replaceAll("_", " ")}
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>
              ) : null}
            </div>
          </section>
        </div>
      ) : null}
    </section>
  );
}

function TimelineCard({
  card,
  onOpen,
}: {
  card: TimelineCardDto;
  onOpen: (target: HTMLButtonElement) => void;
}) {
  const media = mediaPreview(card);
  const url = cardUrl(card);
  return (
    <article className="timeline-card">
      <button className="timeline-card-open" type="button" onClick={(event) => onOpen(event.currentTarget)}>
        {media ? (
          <div className={`timeline-card-media ${media.media.mediaKind}`}>
            <img src={contentAssetInlinePreviewUrl(media.asset.id)} alt="" loading="lazy" decoding="async" />
            {media.media.mediaKind === "video" ? (
              <span className="timeline-video-mark" aria-hidden="true">
                ▶
              </span>
            ) : null}
          </div>
        ) : card.content.kind === "link" ? (
          <div className="timeline-card-link-preview">
            <span aria-hidden="true">↗</span>
            <small>LINK</small>
          </div>
        ) : (
          <div className="timeline-card-text-preview">
            <span aria-hidden="true">“</span>
            <p>{cardPreview(card)}</p>
          </div>
        )}
        <div className="timeline-card-copy">
          <div className="timeline-card-meta">
            <span>{itemKind(card.content.kind)}</span>
            {card.relationship === "link" ? <span>Linked message item</span> : null}
          </div>
          <h4>{card.content.title}</h4>
          <p>{cardPreview(card)}</p>
        </div>
      </button>
      {url ? (
        <a className="timeline-card-source" href={url} target="_blank" rel="noopener noreferrer">
          Open source ↗
        </a>
      ) : null}
    </article>
  );
}
