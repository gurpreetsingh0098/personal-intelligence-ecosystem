import { useCallback, useEffect, useRef, useState } from "react";
import type { ChangeEvent, FormEvent } from "react";
import type { CreateCaptureInput } from "@pie/contracts/capture";
import CreatorWorkspace from "./CreatorWorkspace";
import TrashWorkspace from "./TrashWorkspace";
import LocalMediaGallery from "./LocalMediaGallery";
import WhatsAppImportDialog from "./WhatsAppImportDialog";
import TimelineWorkspace from "./TimelineWorkspace";
import type { WhatsAppImportCommitResponseDto } from "@pie/contracts/whatsapp-import";
import type { ContentAssetDto, ContentDetailDto, ContentItemDto } from "@pie/contracts/content";
import {
  checkReadiness,
  contentAssetDownloadUrl,
  createCapture,
  extractWebPage,
  getContentDetail,
  getInbox,
  removeCapture,
  restoreCapture,
  uploadContentAsset,
  verifyContentAsset,
} from "./lib/api";

type InboxState = "loading" | "ready" | "error";
type DetailState = "idle" | "loading" | "ready" | "error";
type ServiceState = "checking" | "ready" | "offline";
type ItemFilter = "all" | "link" | "text";

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === "AbortError";
}

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Date unavailable";
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(date);
}

function formatDateTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Date unavailable";
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(date);
}

function kindLabel(kind: string): string {
  const labels: Record<string, string> = {
    link: "Link",
    text: "Note",
    image: "Image",
    video: "Video",
    audio: "Audio",
    document: "Document",
  };
  return labels[kind] ?? "Item";
}

function statusLabel(status: string): string {
  const labels: Record<string, string> = {
    received: "Received",
    queued: "Queued",
    acquiring: "Acquiring",
    processing: "Processing",
    ready: "Ready",
    needs_review: "Review needed",
    failed: "Failed",
  };
  return labels[status] ?? "Unknown status";
}

function previewText(item: ContentItemDto): string {
  return item.summary ?? item.rawText ?? item.canonicalUrl ?? "No preview text is available yet.";
}

function formatBytes(value: number): string {
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  if (value < 1024 * 1024 * 1024) return `${(value / (1024 * 1024)).toFixed(1)} MB`;
  return `${(value / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function platformLabel(platform: string): string {
  const labels: Record<string, string> = {
    manual: "Manual capture",
    web: "Web",
    whatsapp: "WhatsApp",
    telegram: "Telegram",
    discord: "Discord",
    instagram: "Instagram",
    pinterest: "Pinterest",
    youtube: "YouTube",
    x: "X",
    reddit: "Reddit",
    tiktok: "TikTok",
    other: "Other source",
  };
  return labels[platform] ?? platform;
}

export default function App() {
  const [activeWorkspace, setActiveWorkspace] = useState<"inbox" | "timeline" | "creators" | "trash">(
    "inbox",
  );
  const [items, setItems] = useState<ContentItemDto[]>([]);
  const [totalItems, setTotalItems] = useState(0);
  const [inboxState, setInboxState] = useState<InboxState>("loading");
  const [inboxError, setInboxError] = useState("");
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState("");
  const inboxRequestRef = useRef<AbortController | null>(null);
  const moreRequestRef = useRef<AbortController | null>(null);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<ContentDetailDto | null>(null);
  const [detailState, setDetailState] = useState<DetailState>("idle");
  const [detailError, setDetailError] = useState("");
  const detailRequestRef = useRef<AbortController | null>(null);

  const [serviceState, setServiceState] = useState<ServiceState>("checking");
  const [filter, setFilter] = useState<ItemFilter>("all");
  const [search, setSearch] = useState("");
  const [captureOpen, setCaptureOpen] = useState(false);
  const [whatsAppImportOpen, setWhatsAppImportOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const [undoContentId, setUndoContentId] = useState<string | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const captureTriggerRef = useRef<HTMLButtonElement>(null);
  const wasCaptureOpenRef = useRef(false);
  const whatsAppImportTriggerRef = useRef<HTMLButtonElement>(null);
  const wasWhatsAppImportOpenRef = useRef(false);

  const refreshInbox = useCallback(() => {
    inboxRequestRef.current?.abort();
    moreRequestRef.current?.abort();
    setLoadingMore(false);
    setLoadMoreError("");
    const controller = new AbortController();
    inboxRequestRef.current = controller;
    setInboxState("loading");
    setInboxError("");

    void getInbox(
      {
        query: search,
        kind: filter === "all" ? undefined : filter,
        limit: 50,
        offset: 0,
      },
      controller.signal,
    )
      .then((result) => {
        setItems(result.items);
        setTotalItems(result.total);
        setInboxState("ready");
      })
      .catch((error: unknown) => {
        if (isAbortError(error)) return;
        setInboxError(error instanceof Error ? error.message : "The inbox could not be loaded.");
        setInboxState("error");
      });
  }, [filter, search]);

  const loadMore = useCallback(() => {
    if (loadingMore || items.length >= totalItems) return;
    const controller = new AbortController();
    moreRequestRef.current?.abort();
    moreRequestRef.current = controller;
    setLoadingMore(true);
    setLoadMoreError("");

    void getInbox(
      {
        query: search,
        kind: filter === "all" ? undefined : filter,
        limit: 50,
        offset: items.length,
      },
      controller.signal,
    )
      .then((result) => {
        setItems((current) => {
          const existingIds = new Set(current.map((item) => item.id));
          return [...current, ...result.items.filter((item) => !existingIds.has(item.id))];
        });
        setTotalItems(result.total);
      })
      .catch((error: unknown) => {
        if (!isAbortError(error)) {
          setLoadMoreError(error instanceof Error ? error.message : "More captures could not be loaded.");
        }
      })
      .finally(() => {
        if (moreRequestRef.current === controller) {
          moreRequestRef.current = null;
          setLoadingMore(false);
        }
      });
  }, [filter, items.length, loadingMore, search, totalItems]);

  const closeCapture = useCallback(() => setCaptureOpen(false), []);
  const closeWhatsAppImport = useCallback(() => setWhatsAppImportOpen(false), []);

  useEffect(() => {
    const timeout = window.setTimeout(refreshInbox, search.trim() ? 250 : 0);
    return () => {
      window.clearTimeout(timeout);
      inboxRequestRef.current?.abort();
      moreRequestRef.current?.abort();
    };
  }, [refreshInbox, search]);

  const loadDetail = useCallback((id: string) => {
    detailRequestRef.current?.abort();
    const controller = new AbortController();
    detailRequestRef.current = controller;
    setDetail(null);
    setDetailState("loading");
    setDetailError("");

    void getContentDetail(id, controller.signal)
      .then((result) => {
        setDetail(result);
        setDetailState("ready");
      })
      .catch((error: unknown) => {
        if (isAbortError(error)) return;
        setDetailError(error instanceof Error ? error.message : "This item could not be opened.");
        setDetailState("error");
      });
  }, []);

  useEffect(() => {
    if (!selectedId) {
      detailRequestRef.current?.abort();
      setDetail(null);
      setDetailState("idle");
      setDetailError("");
      return;
    }

    loadDetail(selectedId);
    return () => detailRequestRef.current?.abort();
  }, [selectedId, loadDetail]);

  useEffect(() => {
    const controller = new AbortController();
    void checkReadiness(controller.signal)
      .then((ready) => setServiceState(ready ? "ready" : "offline"))
      .catch((error: unknown) => {
        if (!isAbortError(error)) setServiceState("offline");
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!captureOpen && wasCaptureOpenRef.current) captureTriggerRef.current?.focus();
    wasCaptureOpenRef.current = captureOpen;
  }, [captureOpen]);

  useEffect(() => {
    if (!whatsAppImportOpen && wasWhatsAppImportOpenRef.current) whatsAppImportTriggerRef.current?.focus();
    wasWhatsAppImportOpenRef.current = whatsAppImportOpen;
  }, [whatsAppImportOpen]);

  const retryDetail = useCallback(() => {
    if (selectedId) loadDetail(selectedId);
  }, [loadDetail, selectedId]);

  const handleAssetUploaded = useCallback(
    (duplicate: boolean) => {
      if (selectedId) loadDetail(selectedId);
      setNotice(
        duplicate
          ? "This file is already attached to the item."
          : "File stored locally and checksum recorded.",
      );
    },
    [loadDetail, selectedId],
  );

  const handleWebExtraction = useCallback(() => {
    if (selectedId) loadDetail(selectedId);
    setNotice("Article text and extraction provenance were saved locally.");
  }, [loadDetail, selectedId]);

  const handleRemoveCapture = useCallback(
    async (id: string) => {
      setRemovingId(id);
      try {
        await removeCapture(id);
        setItems((current) => current.filter((item) => item.id !== id));
        setTotalItems((current) => Math.max(0, current - 1));
        if (selectedId === id) setSelectedId(null);
        setUndoContentId(id);
        setNotice("Moved to Trash. Its source history and local files are preserved.");
      } catch (error) {
        setUndoContentId(null);
        setNotice(error instanceof Error ? error.message : "The capture could not be moved to Trash.");
      } finally {
        setRemovingId(null);
      }
    },
    [selectedId],
  );

  const handleUndoRemoval = useCallback(async () => {
    if (!undoContentId) return;
    try {
      await restoreCapture(undoContentId);
      setUndoContentId(null);
      refreshInbox();
      setNotice("Capture restored to your Inbox.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "The capture could not be restored.");
    }
  }, [refreshInbox, undoContentId]);

  const handleCaptureCreated = useCallback((item: ContentItemDto, duplicate: boolean) => {
    setUndoContentId(null);
    setSearch("");
    setFilter("all");
    setItems((current) => [item, ...current.filter((existing) => existing.id !== item.id)].slice(0, 50));
    setTotalItems((current) => (duplicate ? current : current + 1));
    setSelectedId(item.id);
    setNotice(
      duplicate ? "This item was already saved. Its existing entry is open." : "Added to your inbox.",
    );
    setCaptureOpen(false);
  }, []);

  const handleWhatsAppImported = useCallback(
    (result: WhatsAppImportCommitResponseDto) => {
      const hadActiveFilters = Boolean(search.trim()) || filter !== "all";
      setUndoContentId(null);
      setSearch("");
      setFilter("all");
      setSelectedId(null);
      setNotice(
        result.duplicate
          ? `This WhatsApp export was already imported: ${result.messageCount.toLocaleString()} messages, ${result.urlCount.toLocaleString()} links and ${result.attachmentCount.toLocaleString()} attachments.`
          : `Imported ${result.messageCount.toLocaleString()} WhatsApp messages, ${result.urlCount.toLocaleString()} links and ${result.attachmentCount.toLocaleString()} attachments.`,
      );
      setWhatsAppImportOpen(false);
      if (!hadActiveFilters) refreshInbox();
    },
    [filter, refreshInbox, search],
  );

  return (
    <main className="app-shell">
      <aside className="sidebar">
        <div className="brand-lockup">
          <div className="brand-mark" aria-hidden="true">
            PI
          </div>
          <div>
            <div className="brand-name">Personal Intelligence</div>
            <div className="brand-caption">LOCAL WORKSPACE</div>
          </div>
        </div>

        <button className="capture-button" type="button" onClick={() => setCaptureOpen(true)}>
          <span aria-hidden="true">＋</span>
          Capture something
        </button>

        <nav className="sidebar-nav" aria-label="Primary navigation">
          <p className="nav-label">WORKSPACE</p>
          <button
            className={`nav-item${activeWorkspace === "inbox" ? " active" : ""}`}
            type="button"
            aria-current={activeWorkspace === "inbox" ? "page" : undefined}
            onClick={() => setActiveWorkspace("inbox")}
          >
            <span className="nav-icon" aria-hidden="true">
              ▤
            </span>
            <span>Inbox</span>
            <span className="nav-count">{items.length}</span>
          </button>
          <button
            className={`nav-item${activeWorkspace === "timeline" ? " active" : ""}`}
            type="button"
            aria-current={activeWorkspace === "timeline" ? "page" : undefined}
            onClick={() => {
              setSelectedId(null);
              setActiveWorkspace("timeline");
            }}
          >
            <span className="nav-icon" aria-hidden="true">
              ◷
            </span>
            <span>Timeline</span>
          </button>
          <button
            className={`nav-item${activeWorkspace === "creators" ? " active" : ""}`}
            type="button"
            aria-current={activeWorkspace === "creators" ? "page" : undefined}
            onClick={() => setActiveWorkspace("creators")}
          >
            <span className="nav-icon" aria-hidden="true">
              ◎
            </span>
            <span>Creators</span>
          </button>
          <button
            className={`nav-item${activeWorkspace === "trash" ? " active" : ""}`}
            type="button"
            aria-current={activeWorkspace === "trash" ? "page" : undefined}
            onClick={() => {
              setSelectedId(null);
              setUndoContentId(null);
              setActiveWorkspace("trash");
            }}
          >
            <span className="nav-icon" aria-hidden="true">
              ♲
            </span>
            <span>Trash</span>
          </button>
        </nav>

        <div className="sidebar-footer">
          <div className="service-status">
            <span className={`status-dot service-dot ${serviceState}`} aria-hidden="true" />
            <span>
              {serviceState === "ready"
                ? "API and database connected"
                : serviceState === "offline"
                  ? "API is not reachable"
                  : "Checking local services"}
            </span>
          </div>
          <p>Captured links and notes stay in your local workspace.</p>
        </div>
      </aside>

      <section className="main-panel" id={activeWorkspace}>
        <header className="topbar">
          <div className="breadcrumbs">
            Workspace <span aria-hidden="true">/</span>{" "}
            <strong>
              {activeWorkspace === "inbox"
                ? "Inbox"
                : activeWorkspace === "timeline"
                  ? "Timeline"
                  : activeWorkspace === "trash"
                    ? "Trash"
                    : "Creators"}
            </strong>
          </div>
          <div className="topbar-right">
            <span className="local-pill">
              <span aria-hidden="true">●</span> LOCAL FIRST
            </span>
            <span className="topbar-mark" aria-hidden="true">
              PI
            </span>
          </div>
        </header>

        <div className="content-wrap">
          {activeWorkspace === "timeline" ? (
            <TimelineWorkspace />
          ) : activeWorkspace === "creators" ? (
            <CreatorWorkspace />
          ) : activeWorkspace === "trash" ? (
            <TrashWorkspace onRestored={refreshInbox} />
          ) : (
            <>
              <section className="page-heading">
                <div>
                  <p className="eyebrow">CAPTURE · REVIEW</p>
                  <h1>Your inbox</h1>
                  <p className="page-description">
                    A calm place for the links and notes worth keeping. Open an item to inspect its original
                    content and where it came from.
                  </p>
                </div>
                <div className="heading-actions">
                  <button
                    ref={whatsAppImportTriggerRef}
                    className="secondary-button heading-import"
                    type="button"
                    onClick={() => setWhatsAppImportOpen(true)}
                  >
                    <span aria-hidden="true">↧</span> Import WhatsApp
                  </button>
                  <button
                    ref={captureTriggerRef}
                    className="primary-button heading-capture"
                    type="button"
                    onClick={() => setCaptureOpen(true)}
                  >
                    <span aria-hidden="true">＋</span> New capture
                  </button>
                </div>
              </section>

              {notice ? (
                <div className="notice" role="status">
                  <span>{notice}</span>
                  {undoContentId ? (
                    <button className="notice-action" type="button" onClick={() => void handleUndoRemoval()}>
                      Undo
                    </button>
                  ) : null}
                  <button
                    type="button"
                    aria-label="Dismiss notification"
                    onClick={() => {
                      setNotice("");
                      setUndoContentId(null);
                    }}
                  >
                    ×
                  </button>
                </div>
              ) : null}

              <section
                className={`inbox-workspace${selectedId ? " has-selection" : ""}`}
                aria-label="Inbox and content detail"
              >
                <section className="list-panel" aria-label="Recent captures">
                  <header className="list-panel-header">
                    <div>
                      <p className="panel-eyebrow">YOUR COLLECTION</p>
                      <h2>{search.trim() ? "Search results" : "Recent captures"}</h2>
                    </div>
                    <div className="list-header-actions">
                      <span className="item-count">{items.length}</span>
                      <button
                        className="icon-button"
                        type="button"
                        aria-label="Refresh inbox"
                        title="Refresh inbox"
                        onClick={refreshInbox}
                      >
                        ↻
                      </button>
                    </div>
                  </header>

                  <div className="list-controls">
                    <label className="search-field">
                      <span aria-hidden="true">⌕</span>
                      <input
                        type="search"
                        value={search}
                        onChange={(event) => setSearch(event.target.value)}
                        placeholder="Search all saved content"
                        aria-label="Search recent captures"
                      />
                      {search ? (
                        <button type="button" aria-label="Clear search" onClick={() => setSearch("")}>
                          ×
                        </button>
                      ) : null}
                    </label>
                    <fieldset className="filter-row">
                      <legend className="sr-only">Filter captures</legend>
                      {(
                        [
                          ["all", "All"],
                          ["link", "Links"],
                          ["text", "Notes"],
                        ] as const
                      ).map(([value, label]) => (
                        <button
                          className={`filter-button${filter === value ? " selected" : ""}`}
                          type="button"
                          key={value}
                          aria-pressed={filter === value}
                          onClick={() => setFilter(value)}
                        >
                          {label}
                        </button>
                      ))}
                      <span className="filter-result-count">
                        {items.length} of {totalItems}
                      </span>
                    </fieldset>
                  </div>

                  <div className="list-scroll" aria-live="polite">
                    {inboxState === "loading" ? (
                      <div className="skeleton-list" role="status" aria-label="Loading inbox">
                        {["skeleton-a", "skeleton-b", "skeleton-c", "skeleton-d", "skeleton-e"].map((key) => (
                          <div className="skeleton-item" key={key}>
                            <span className="skeleton-icon" />
                            <span className="skeleton-copy">
                              <span />
                              <span />
                              <span />
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : inboxState === "error" ? (
                      <div className="state-card error-state" role="alert">
                        <div className="state-symbol" aria-hidden="true">
                          !
                        </div>
                        <h3>We couldn’t load your inbox</h3>
                        <p>{inboxError}</p>
                        <button className="secondary-button" type="button" onClick={refreshInbox}>
                          Try again
                        </button>
                      </div>
                    ) : items.length === 0 && !search.trim() && filter === "all" ? (
                      <div className="state-card empty-state">
                        <div className="state-symbol" aria-hidden="true">
                          ＋
                        </div>
                        <h3>Nothing here yet</h3>
                        <p>Save a link or a note and it will appear here, ready for you to review.</p>
                        <button
                          className="secondary-button"
                          type="button"
                          onClick={() => setCaptureOpen(true)}
                        >
                          Create your first capture
                        </button>
                      </div>
                    ) : items.length === 0 ? (
                      <div className="state-card empty-state">
                        <div className="state-symbol" aria-hidden="true">
                          ⌕
                        </div>
                        <h3>No matching captures</h3>
                        <p>Try another search or switch the content filter.</p>
                        <button
                          className="text-button"
                          type="button"
                          onClick={() => {
                            setSearch("");
                            setFilter("all");
                          }}
                        >
                          Clear filters
                        </button>
                      </div>
                    ) : (
                      <div className="capture-list">
                        {items.map((item) => (
                          <div className="capture-row-wrap" key={item.id}>
                            <button
                              className={`capture-row${selectedId === item.id ? " active" : ""}`}
                              type="button"
                              aria-pressed={selectedId === item.id}
                              onClick={() => setSelectedId(item.id)}
                            >
                              <span className={`capture-type-icon ${item.kind}`} aria-hidden="true">
                                {item.kind === "link" ? "↗" : item.kind === "text" ? "T" : "·"}
                              </span>
                              <span className="capture-row-content">
                                <span className="capture-row-meta">
                                  <span className="kind-label">{kindLabel(item.kind)}</span>
                                  <span className={`status-label status-${item.status}`}>
                                    {statusLabel(item.status)}
                                  </span>
                                  <time dateTime={item.createdAt}>{formatDate(item.createdAt)}</time>
                                </span>
                                <span className="capture-row-title">{item.title}</span>
                                <span className="capture-row-preview">{previewText(item)}</span>
                              </span>
                              <span className="row-chevron" aria-hidden="true">
                                ›
                              </span>
                            </button>
                            <button
                              className="capture-remove-button"
                              type="button"
                              aria-label={`Move ${item.title} to Trash`}
                              title="Move to Trash"
                              disabled={removingId === item.id}
                              onClick={() => void handleRemoveCapture(item.id)}
                            >
                              {removingId === item.id ? "…" : "×"}
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <footer className="list-footer">
                    <span>
                      {inboxState === "ready"
                        ? `Showing ${items.length} of ${totalItems} ${search.trim() || filter !== "all" ? "matching " : ""}saved item${totalItems === 1 ? "" : "s"}`
                        : "Your saved items will appear here"}
                    </span>
                    {loadMoreError ? <span role="alert">{loadMoreError}</span> : null}
                    {items.length < totalItems ? (
                      <button className="text-button" type="button" onClick={loadMore} disabled={loadingMore}>
                        {loadingMore ? "Loading…" : "Load more"}
                      </button>
                    ) : null}
                  </footer>
                </section>

                <section className="detail-panel" aria-label="Content detail">
                  {detailState === "idle" ? (
                    <div className="detail-empty">
                      <div className="detail-empty-mark" aria-hidden="true">
                        ↖
                      </div>
                      <p className="panel-eyebrow">CONTENT PREVIEW</p>
                      <h2>Select a capture</h2>
                      <p>
                        Choose something from your inbox to inspect its original text, saved link and source
                        history.
                      </p>
                    </div>
                  ) : detailState === "loading" ? (
                    <div className="detail-loading" role="status" aria-label="Loading content detail">
                      <button className="back-button" type="button" onClick={() => setSelectedId(null)}>
                        ← Back to inbox
                      </button>
                      <span className="detail-skeleton-line short" />
                      <span className="detail-skeleton-line title" />
                      <span className="detail-skeleton-line" />
                      <span className="detail-skeleton-block" />
                      <span className="detail-skeleton-line short" />
                    </div>
                  ) : detailState === "error" ? (
                    <div className="state-card error-state detail-error" role="alert">
                      <div className="state-symbol" aria-hidden="true">
                        !
                      </div>
                      <h3>Unable to open this item</h3>
                      <p>{detailError}</p>
                      <button className="secondary-button" type="button" onClick={retryDetail}>
                        Try again
                      </button>
                      <button className="back-button" type="button" onClick={() => setSelectedId(null)}>
                        ← Back to inbox
                      </button>
                    </div>
                  ) : detail ? (
                    <ContentDetail
                      detail={detail}
                      onBack={() => setSelectedId(null)}
                      onAssetUploaded={handleAssetUploaded}
                      onWebExtracted={handleWebExtraction}
                      onRemove={() => void handleRemoveCapture(detail.item.id)}
                      removing={removingId === detail.item.id}
                    />
                  ) : (
                    <div className="detail-empty">
                      <h2>Content not available</h2>
                      <p>This item may have been removed. Refresh the inbox to see the latest records.</p>
                      <button className="secondary-button" type="button" onClick={refreshInbox}>
                        Refresh inbox
                      </button>
                    </div>
                  )}
                </section>
              </section>

              <footer className="page-footer">
                <span>Sources stay attached to the content they introduced.</span>
                <span>Capture, local assets and webpage extraction are available.</span>
              </footer>
            </>
          )}
        </div>
      </section>

      {captureOpen ? <CaptureDialog onClose={closeCapture} onCreated={handleCaptureCreated} /> : null}
      {whatsAppImportOpen ? (
        <WhatsAppImportDialog onClose={closeWhatsAppImport} onImported={handleWhatsAppImported} />
      ) : null}
    </main>
  );
}

function ContentDetail({
  detail,
  onBack,
  onAssetUploaded,
  onWebExtracted,
  onRemove,
  removing,
}: {
  detail: ContentDetailDto;
  onBack: () => void;
  onAssetUploaded: (duplicate: boolean) => void;
  onWebExtracted: () => void;
  onRemove: () => void;
  removing: boolean;
}) {
  const item = detail.item;
  const [uploading, setUploading] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const [extractionError, setExtractionError] = useState("");
  const [assetError, setAssetError] = useState("");
  const [verification, setVerification] = useState<
    Record<string, "checking" | "valid" | "invalid" | "error">
  >({});
  const fileInputRef = useRef<HTMLInputElement>(null);

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;

    setUploading(true);
    setAssetError("");
    let duplicate: boolean | undefined;
    try {
      const result = await uploadContentAsset(item.id, file);
      duplicate = result.duplicate;
    } catch (error) {
      setAssetError(error instanceof Error ? error.message : "The file could not be saved.");
    } finally {
      setUploading(false);
    }

    if (duplicate !== undefined) onAssetUploaded(duplicate);
  }

  async function handleVerify(asset: ContentAssetDto) {
    setVerification((current) => ({ ...current, [asset.id]: "checking" }));
    try {
      const result = await verifyContentAsset(asset.id);
      setVerification((current) => ({ ...current, [asset.id]: result.valid ? "valid" : "invalid" }));
    } catch {
      setVerification((current) => ({ ...current, [asset.id]: "error" }));
    }
  }

  async function handleExtract() {
    setExtracting(true);
    setExtractionError("");
    try {
      await extractWebPage(item.id);
      onWebExtracted();
    } catch (error) {
      setExtractionError(error instanceof Error ? error.message : "The webpage could not be extracted.");
    } finally {
      setExtracting(false);
    }
  }
  return (
    <div className="detail-content">
      <div className="detail-toolbar">
        <button className="back-button" type="button" onClick={onBack}>
          ← Back to inbox
        </button>
        <div className="detail-toolbar-actions">
          <span className="detail-id">Saved item</span>
          <button className="danger-text-button" type="button" onClick={onRemove} disabled={removing}>
            {removing ? "Moving…" : "Move to Trash"}
          </button>
        </div>
      </div>

      <div className="detail-tags">
        <span className="kind-chip">{kindLabel(item.kind)}</span>
        <span className={`detail-status status-${item.status}`}>{statusLabel(item.status)}</span>
      </div>

      <h2 className="detail-title">{item.title}</h2>
      <div className="detail-metadata">
        <span>Added {formatDateTime(item.createdAt)}</span>
        <span className="metadata-divider" aria-hidden="true">
          ·
        </span>
        <span>Updated {formatDateTime(item.updatedAt)}</span>
      </div>

      {item.summary ? (
        <section className="detail-section">
          <h3>Summary</h3>
          <p className="detail-summary">{item.summary}</p>
        </section>
      ) : null}

      {item.canonicalUrl ? (
        <section className="detail-section">
          <h3>Saved link</h3>
          <a className="source-link" href={item.canonicalUrl} target="_blank" rel="noreferrer noopener">
            <span>{item.canonicalUrl}</span>
            <span aria-hidden="true">↗</span>
          </a>
        </section>
      ) : null}
      {item.canonicalUrl ? (
        <section className="detail-section webpage-extraction-section">
          <div className="section-title-row">
            <div>
              <p className="panel-eyebrow">WEB ACQUISITION</p>
              <h3>Article text</h3>
            </div>
            <span className="source-count">{detail.extractions.length}</span>
          </div>
          <div className="asset-upload-row">
            <button
              className="secondary-button"
              type="button"
              onClick={() => void handleExtract()}
              disabled={extracting}
            >
              {extracting
                ? "Extracting article…"
                : detail.extractions.length > 0
                  ? "↻ Extract again"
                  : "＋ Extract article text"}
            </button>
            <span>Public webpage · saved locally with provenance</span>
          </div>
          <p className="asset-help">
            Fetches the public HTML page and extracts its main text. Pages requiring sign-in or browser-side
            JavaScript may not be readable.
          </p>
          {extractionError ? (
            <p className="form-error" role="alert">
              {extractionError}
            </p>
          ) : null}
          {detail.extractions.length > 0 ? (
            <div className="web-extraction-list">
              {detail.extractions.map((extraction) => (
                <article className="web-extraction-record" key={extraction.id}>
                  <h4>{extraction.title}</h4>
                  <div className="web-extraction-meta">
                    {extraction.author ? <span>By {extraction.author}</span> : null}
                    {extraction.publishedDate ? <span>Published {extraction.publishedDate}</span> : null}
                    <span>Fetched {formatDateTime(extraction.extractedAt)}</span>
                    <span>{extraction.wordCount.toLocaleString()} words</span>
                  </div>
                  <a href={extraction.finalUrl} target="_blank" rel="noreferrer noopener">
                    Open fetched page ↗
                  </a>
                  <pre className="extracted-text">{extraction.text}</pre>
                  <div className="web-extraction-footer">
                    <span>
                      {extraction.extractor} {extraction.extractorVersion}
                    </span>
                    <code title={extraction.contentSha256}>
                      SHA-256 {extraction.contentSha256.slice(0, 16)}…
                    </code>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <p className="muted-copy">No article text has been extracted for this link yet.</p>
          )}
        </section>
      ) : null}

      {detail.creatorAttributions.length > 0 ? (
        <section className="detail-section creator-attributions-section">
          <div className="section-title-row">
            <div>
              <p className="panel-eyebrow">SOURCE ATTRIBUTION</p>
              <h3>Creator claims</h3>
            </div>
            <span className="source-count">{detail.creatorAttributions.length}</span>
          </div>
          <div className="creator-attribution-list">
            {detail.creatorAttributions.map((attribution) => (
              <article className="creator-attribution-record" key={attribution.id}>
                <div className="creator-attribution-copy">
                  <strong>{attribution.observedCreatorName ?? "Linked creator account"}</strong>
                  <span className="creator-attribution-role">{attribution.role}</span>
                  {attribution.observedProfileUrl ? (
                    <a
                      className="creator-attribution-profile-link"
                      href={attribution.observedProfileUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Open source-declared profile ↗
                    </a>
                  ) : null}
                </div>
                <span
                  className={`creator-attribution-state ${attribution.creatorAccountId ? "linked" : "unresolved"}`}
                >
                  {attribution.creatorAccountId ? "Profile URL captured" : "Unresolved claim"}
                </span>
              </article>
            ))}
          </div>
          <p className="asset-help">
            Article author names remain source claims until they can be linked to a stable platform account.
          </p>
        </section>
      ) : null}

      {item.rawText ? (
        <section className="detail-section">
          <h3>Original text</h3>
          <pre className="original-text">{item.rawText}</pre>
        </section>
      ) : null}

      {detail.mediaAssets.length > 0 ? (
        <LocalMediaGallery key={item.id} mediaAssets={detail.mediaAssets} assets={detail.assets} />
      ) : null}

      {!item.summary && !item.rawText && !item.canonicalUrl ? (
        <section className="detail-section">
          <p className="muted-copy">No additional content has been stored for this item yet.</p>
        </section>
      ) : null}

      <section className="detail-section local-assets-section">
        <div className="section-title-row">
          <div>
            <p className="panel-eyebrow">LOCAL FILES</p>
            <h3>Preserved assets</h3>
          </div>
          <span className="source-count">{detail.assets.length}</span>
        </div>

        <input
          ref={fileInputRef}
          className="sr-only"
          type="file"
          aria-label="Choose a file to preserve with this item"
          onChange={handleFileChange}
          disabled={uploading}
        />
        <div className="asset-upload-row">
          <button
            className="secondary-button"
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={uploading}
          >
            {uploading ? "Saving file…" : "＋ Attach a file"}
          </button>
          <span>Original bytes · SHA-256 checksummed storage</span>
        </div>
        <p className="asset-help">
          Files are stored locally as-is. This does not extract links or download media from websites.
        </p>
        {assetError ? (
          <p className="form-error" role="alert">
            {assetError}
          </p>
        ) : null}

        {detail.assets.length > 0 ? (
          <div className="asset-list">
            {detail.assets.map((asset) => {
              const state = verification[asset.id];
              return (
                <article className="asset-record" key={asset.id}>
                  <div className="asset-file-mark" aria-hidden="true">
                    ↧
                  </div>
                  <div className="asset-record-copy">
                    <strong>{asset.filename}</strong>
                    <span>
                      {asset.role} · {formatBytes(asset.byteSize)} · {asset.mediaType}
                    </span>
                    <code title={asset.sha256}>SHA-256 {asset.sha256.slice(0, 16)}…</code>
                    {state ? (
                      <span className={`asset-verification ${state}`} role="status">
                        {state === "checking"
                          ? "Checking file integrity…"
                          : state === "valid"
                            ? "Checksum and file size match"
                            : state === "invalid"
                              ? "Integrity mismatch detected"
                              : "Verification could not be completed"}
                      </span>
                    ) : null}
                  </div>
                  <div className="asset-actions">
                    <a className="asset-action" href={contentAssetDownloadUrl(asset.id)}>
                      Download
                    </a>
                    <button
                      className="asset-action"
                      type="button"
                      onClick={() => void handleVerify(asset)}
                      disabled={state === "checking"}
                    >
                      Verify
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <p className="muted-copy">No files have been preserved with this item yet.</p>
        )}
      </section>

      <section className="detail-section sources-section">
        <div className="section-title-row">
          <div>
            <p className="panel-eyebrow">PROVENANCE</p>
            <h3>Source history</h3>
          </div>
          <span className="source-count">{detail.sources.length}</span>
        </div>
        {detail.sources.length > 0 ? (
          <div className="source-list">
            {detail.sources.map((source) => (
              <article className="source-record" key={source.id}>
                <div className="source-record-icon" aria-hidden="true">
                  ↗
                </div>
                <div className="source-record-copy">
                  <div className="source-record-heading">
                    <strong>{platformLabel(source.platform)}</strong>
                    <time dateTime={source.capturedAt}>{formatDateTime(source.capturedAt)}</time>
                  </div>
                  {source.senderLabel ? <p>From {source.senderLabel}</p> : null}
                  {source.integration ? <p>Captured via {source.integration}</p> : null}
                  {source.originalUrl ? (
                    <a href={source.originalUrl} target="_blank" rel="noreferrer noopener">
                      {source.originalUrl}
                    </a>
                  ) : null}
                </div>
              </article>
            ))}
          </div>
        ) : (
          <p className="muted-copy">No source records are attached to this item.</p>
        )}
      </section>
    </div>
  );
}

function CaptureDialog({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (item: ContentItemDto, duplicate: boolean) => void;
}) {
  const [url, setUrl] = useState("");
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const urlInputRef = useRef<HTMLInputElement>(null);
  const idempotencyKeyRef = useRef<string | null>(null);
  const dialogRef = useRef<HTMLElement>(null);
  const savingRef = useRef(saving);
  savingRef.current = saving;

  useEffect(() => {
    urlInputRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !savingRef.current) {
        event.preventDefault();
        onClose();
        return;
      }

      if (event.key !== "Tab" || !dialogRef.current) return;
      const focusable = Array.from(
        dialogRef.current.querySelectorAll<HTMLElement>(
          'a[href], button:not(:disabled), input:not(:disabled), textarea:not(:disabled), select:not(:disabled), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((element) => element.offsetWidth > 0 || element.offsetHeight > 0);
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cleanUrl = url.trim();
    const cleanText = text.trim();

    if (!cleanUrl && !cleanText) {
      setError("Add a link, a note, or both before saving.");
      return;
    }

    const payload: CreateCaptureInput = {};
    if (cleanUrl) payload.url = cleanUrl;
    if (cleanText) payload.text = cleanText;

    const idempotencyKey = idempotencyKeyRef.current ?? crypto.randomUUID();
    idempotencyKeyRef.current = idempotencyKey;

    setSaving(true);
    setError("");
    try {
      const result = await createCapture(payload, idempotencyKey);
      onCreated(result.item, result.duplicate);
    } catch (captureError) {
      setError(captureError instanceof Error ? captureError.message : "The capture could not be saved.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="modal-backdrop" role="presentation">
      <section
        ref={dialogRef}
        className="capture-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="capture-title"
        aria-describedby="capture-description"
      >
        <header className="dialog-header">
          <div>
            <p className="eyebrow">SAVE TO YOUR WORKSPACE</p>
            <h2 id="capture-title">New capture</h2>
          </div>
          <button
            className="dialog-close"
            type="button"
            onClick={onClose}
            disabled={saving}
            aria-label="Close dialog"
          >
            ×
          </button>
        </header>

        <form onSubmit={handleSubmit}>
          <label className="form-field">
            <span>
              Link URL <small>OPTIONAL</small>
            </span>
            <input
              ref={urlInputRef}
              type="url"
              value={url}
              onChange={(event) => {
                setUrl(event.target.value);
                idempotencyKeyRef.current = null;
                setError("");
              }}
              placeholder="https://example.com/article"
              maxLength={4096}
              autoComplete="url"
            />
          </label>

          <label className="form-field">
            <span>
              Text or note <small>OPTIONAL</small>
            </span>
            <textarea
              value={text}
              onChange={(event) => {
                setText(event.target.value);
                idempotencyKeyRef.current = null;
                setError("");
              }}
              placeholder="Paste a message, idea, quote or anything you want to keep..."
              rows={6}
              maxLength={20000}
            />
            <span className="field-hint">{text.length.toLocaleString()} / 20,000 characters</span>
          </label>

          <p className="capture-disclaimer" id="capture-description">
            A link and/or text is saved with its source record. Page extraction and local asset downloads are
            not connected yet.
          </p>

          {error ? (
            <p className="form-error" role="alert">
              {error}
            </p>
          ) : null}

          <footer className="dialog-footer">
            <button className="secondary-button" type="button" onClick={onClose} disabled={saving}>
              Cancel
            </button>
            <button
              className="primary-button"
              type="submit"
              disabled={saving || (!url.trim() && !text.trim())}
            >
              {saving ? "Saving…" : "Save to inbox"}
            </button>
          </footer>
        </form>
      </section>
    </div>
  );
}
