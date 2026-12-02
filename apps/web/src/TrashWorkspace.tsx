import { useCallback, useEffect, useState } from "react";
import type { ContentItemDto } from "@pie/contracts/content";
import { getTrashItems, restoreCapture } from "./lib/api";

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Date unavailable";
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(date);
}

export default function TrashWorkspace({ onRestored }: { onRestored: () => void }) {
  const [items, setItems] = useState<ContentItemDto[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [offset, setOffset] = useState(0);

  const load = useCallback(async (nextOffset = 0) => {
    if (nextOffset === 0) setLoading(true);
    else setLoadingMore(true);
    setError("");
    try {
      const result = await getTrashItems({ limit: 50, offset: nextOffset });
      setItems((current) => (nextOffset === 0 ? result.items : [...current, ...result.items]));
      setTotal(result.total);
      setOffset(nextOffset + result.items.length);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Trash could not be loaded.");
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleRestore(item: ContentItemDto) {
    setRestoringId(item.id);
    setError("");
    try {
      await restoreCapture(item.id);
      setItems((current) => current.filter((candidate) => candidate.id !== item.id));
      setTotal((current) => Math.max(0, current - 1));
      setNotice(`“${item.title}” was restored to your Inbox.`);
      onRestored();
    } catch (restoreError) {
      setError(restoreError instanceof Error ? restoreError.message : "The capture could not be restored.");
    } finally {
      setRestoringId(null);
    }
  }

  return (
    <>
      <section className="page-heading">
        <div>
          <p className="eyebrow">RECOVERABLE CONTENT</p>
          <h1>Trash</h1>
          <p className="page-description">
            Removed captures stay here until you restore them. Their source history and locally stored files
            remain intact; this does not delete the original post or page.
          </p>
        </div>
        <button className="secondary-button" type="button" onClick={() => void load()} disabled={loading}>
          ↻ Refresh
        </button>
      </section>

      {notice ? (
        <div className="notice" role="status">
          <span>{notice}</span>
          <button type="button" aria-label="Dismiss notification" onClick={() => setNotice("")}>
            ×
          </button>
        </div>
      ) : null}
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}

      <section className="trash-panel" aria-label="Removed captures">
        <header className="list-panel-header">
          <div>
            <p className="panel-eyebrow">RECOVERY</p>
            <h2>Removed captures</h2>
          </div>
          <span className="item-count">{total}</span>
        </header>

        {loading ? (
          <div className="state-card" role="status">
            Loading Trash…
          </div>
        ) : items.length === 0 ? (
          <div className="state-card empty-state">
            <div className="state-symbol" aria-hidden="true">
              ♲
            </div>
            <h3>Trash is empty</h3>
            <p>Captures you remove from your active library will appear here and can be restored.</p>
          </div>
        ) : (
          <div className="trash-list">
            {items.map((item) => (
              <article className="trash-row" key={item.id}>
                <div className="trash-row-copy">
                  <span className="trash-row-meta">
                    {item.kind} · Removed {formatDate(item.updatedAt)}
                  </span>
                  <h3>{item.title}</h3>
                  <p>
                    {item.summary ?? item.rawText ?? item.canonicalUrl ?? "No preview text is available."}
                  </p>
                </div>
                <button
                  className="secondary-button"
                  type="button"
                  onClick={() => void handleRestore(item)}
                  disabled={restoringId === item.id}
                >
                  {restoringId === item.id ? "Restoring…" : "Restore"}
                </button>
              </article>
            ))}
          </div>
        )}
        {items.length < total ? (
          <footer className="list-footer">
            <span>
              Showing {items.length} of {total} removed captures
            </span>
            <button
              className="text-button"
              type="button"
              onClick={() => void load(offset)}
              disabled={loadingMore}
            >
              {loadingMore ? "Loading…" : "Load more"}
            </button>
          </footer>
        ) : null}
      </section>
    </>
  );
}
