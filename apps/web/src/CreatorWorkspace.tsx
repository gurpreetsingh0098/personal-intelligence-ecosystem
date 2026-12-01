import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import type {
  CreatorCollectionDto,
  CreatorDetailDto,
  CreatorLabelColor,
  CreatorLabelSummaryDto,
  CreatorWorkspaceItemDto,
} from "@pie/contracts/creator";
import {
  addCreatorToCollection,
  assignCreatorLabel,
  createCreatorCollection,
  createCreatorLabel,
  deleteCreatorCollection,
  deleteCreatorLabel,
  followCreator,
  getCreatorCollections,
  getCreatorDetail,
  getCreators,
  removeCreatorFromCollection,
  removeCreatorLabel,
  reorderCreatorCollection,
  setCreatorFollowStatus,
  unfollowCreator,
  updateCreatorCollection,
  updateCreatorLabel,
} from "./lib/api";
import type { CreatorWorkspaceFilter } from "./lib/api";

type LoadState = "loading" | "ready" | "error";
type CreatorAction = "follow" | "pause" | "resume" | "unfollow";

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === "AbortError";
}

function formatObservedAt(value: string | null): string {
  if (!value) return "No attributed content yet";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Date unavailable";
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(date);
}

function creatorName(creator: CreatorWorkspaceItemDto): string {
  return (
    creator.profile?.displayName ??
    creator.profile?.handle ??
    creator.account.externalAccountId ??
    creator.account.canonicalIdentityUrl ??
    "Unknown creator"
  );
}

function initials(value: string): string {
  const parts = value.trim().split(/\s+/).filter(Boolean);
  return (
    parts
      .slice(0, 2)
      .map((part) => part[0]?.toLocaleUpperCase() ?? "")
      .join("") || "?"
  );
}

function statusLabel(creator: CreatorWorkspaceItemDto): string {
  return creator.subscription?.status === "active"
    ? "Following"
    : creator.subscription?.status === "paused"
      ? "Paused"
      : creator.subscription?.status === "unfollowed"
        ? "Unfollowed"
        : "Not followed";
}

export default function CreatorWorkspace() {
  const [creators, setCreators] = useState<CreatorWorkspaceItemDto[]>([]);
  const [loadState, setLoadState] = useState<LoadState>("loading");
  const [loadError, setLoadError] = useState("");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<CreatorWorkspaceFilter>("all");
  const [labels, setLabels] = useState<CreatorLabelSummaryDto[]>([]);
  const [collections, setCollections] = useState<CreatorCollectionDto[]>([]);
  const [selectedCollectionId, setSelectedCollectionId] = useState("");
  const [newCollectionName, setNewCollectionName] = useState("");
  const [newCollectionDescription, setNewCollectionDescription] = useState("");
  const [editingCollectionId, setEditingCollectionId] = useState<string | null>(null);
  const [editingCollectionName, setEditingCollectionName] = useState("");
  const [editingCollectionDescription, setEditingCollectionDescription] = useState("");
  const [collectionToAdd, setCollectionToAdd] = useState("");
  const [collectionBusy, setCollectionBusy] = useState(false);
  const [selectedLabelId, setSelectedLabelId] = useState("");
  const [newLabelName, setNewLabelName] = useState("");
  const [newLabelColor, setNewLabelColor] = useState<CreatorLabelColor>("slate");
  const [editingLabelId, setEditingLabelId] = useState<string | null>(null);
  const [editingLabelName, setEditingLabelName] = useState("");
  const [editingLabelColor, setEditingLabelColor] = useState<CreatorLabelColor>("slate");
  const [labelToAdd, setLabelToAdd] = useState("");
  const [labelBusy, setLabelBusy] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<CreatorDetailDto | null>(null);
  const [detailState, setDetailState] = useState<LoadState>("ready");
  const [detailError, setDetailError] = useState("");
  const [pendingAction, setPendingAction] = useState<string | null>(null);
  const [reloadVersion, setReloadVersion] = useState(0);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    // Read the refresh token so retry actions re-run this query.
    void reloadVersion;
    const controller = new AbortController();
    setLoadState("loading");
    setLoadError("");
    void getCreators(
      filter,
      query,
      controller.signal,
      selectedLabelId || undefined,
      selectedCollectionId || undefined,
    )
      .then((result) => {
        setCreators(result.creators);
        setLabels(result.labels);
        setLoadState("ready");
        setSelectedId((current) =>
          current && result.creators.some((creator) => creator.account.id === current)
            ? current
            : (result.creators[0]?.account.id ?? null),
        );
      })
      .catch((error: unknown) => {
        if (isAbortError(error)) return;
        setLoadError(error instanceof Error ? error.message : "Creators could not be loaded.");
        setLoadState("error");
      });
    return () => controller.abort();
  }, [filter, query, reloadVersion, selectedLabelId, selectedCollectionId]);

  useEffect(() => {
    void reloadVersion;
    const controller = new AbortController();
    void getCreatorCollections(controller.signal)
      .then((result) => {
        setCollections(result.collections);
        setSelectedCollectionId((current) =>
          current && result.collections.some((collection) => collection.id === current) ? current : "",
        );
      })
      .catch((error: unknown) => {
        if (isAbortError(error)) return;
        setNotice(error instanceof Error ? error.message : "Creator collections could not be loaded.");
      });
    return () => controller.abort();
  }, [reloadVersion]);

  useEffect(() => {
    // A selection change invalidates any unsubmitted label assignment.
    void selectedId;
    setLabelToAdd("");
    setCollectionToAdd("");
  }, [selectedId]);

  useEffect(() => {
    // Refresh the selected detail after mutations and explicit retries.
    void reloadVersion;
    if (!selectedId) {
      setDetail(null);
      setDetailState("ready");
      setDetailError("");
      return;
    }
    const controller = new AbortController();
    setDetailState("loading");
    setDetailError("");
    void getCreatorDetail(selectedId, controller.signal)
      .then((result) => {
        setDetail(result);
        setDetailState("ready");
      })
      .catch((error: unknown) => {
        if (isAbortError(error)) return;
        setDetailError(error instanceof Error ? error.message : "Creator details could not be loaded.");
        setDetailState("error");
      });
    return () => controller.abort();
  }, [selectedId, reloadVersion]);

  async function performAction(creatorId: string, action: CreatorAction) {
    setPendingAction(`${creatorId}:${action}`);
    setNotice("");
    try {
      if (action === "follow") {
        await followCreator(creatorId);
        setNotice("Creator added to your local follow list.");
      } else if (action === "pause") {
        await setCreatorFollowStatus(creatorId, "paused");
        setNotice("Creator follow paused.");
      } else if (action === "resume") {
        await setCreatorFollowStatus(creatorId, "active");
        setNotice("Creator follow resumed.");
      } else {
        await unfollowCreator(creatorId);
        setNotice("Creator unfollowed. Existing saved content remains in your library.");
      }
      setReloadVersion((current) => current + 1);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "The follow change could not be saved.");
    } finally {
      setPendingAction(null);
    }
  }

  async function handleCreateLabel(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = newLabelName.trim();
    if (!name) return;
    setLabelBusy(true);
    try {
      await createCreatorLabel({ name, color: newLabelColor });
      setNewLabelName("");
      setNotice(`Created label “${name}”.`);
      setReloadVersion((current) => current + 1);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "The label could not be created.");
    } finally {
      setLabelBusy(false);
    }
  }

  function beginEditLabel(label: CreatorLabelSummaryDto) {
    setEditingLabelId(label.id);
    setEditingLabelName(label.name);
    setEditingLabelColor(label.color);
  }

  async function handleUpdateLabel(event: FormEvent<HTMLFormElement>, labelId: string) {
    event.preventDefault();
    const name = editingLabelName.trim();
    if (!name) return;
    setLabelBusy(true);
    try {
      await updateCreatorLabel(labelId, { name, color: editingLabelColor });
      setEditingLabelId(null);
      setNotice("Creator label updated.");
      setReloadVersion((current) => current + 1);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "The label could not be updated.");
    } finally {
      setLabelBusy(false);
    }
  }

  async function handleDeleteLabel(labelId: string, labelName: string) {
    setLabelBusy(true);
    try {
      await deleteCreatorLabel(labelId);
      if (selectedLabelId === labelId) setSelectedLabelId("");
      if (labelToAdd === labelId) setLabelToAdd("");
      if (editingLabelId === labelId) setEditingLabelId(null);
      setNotice(`Deleted “${labelName}” and removed it from assigned creators.`);
      setReloadVersion((current) => current + 1);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "The label could not be deleted.");
    } finally {
      setLabelBusy(false);
    }
  }

  async function handleAssignLabel(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedId || !labelToAdd) return;
    setLabelBusy(true);
    try {
      await assignCreatorLabel(selectedId, labelToAdd);
      setLabelToAdd("");
      setNotice("Label added to creator.");
      setReloadVersion((current) => current + 1);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "The label could not be assigned.");
    } finally {
      setLabelBusy(false);
    }
  }

  async function handleRemoveCreatorLabel(labelId: string) {
    if (!selectedId) return;
    setLabelBusy(true);
    try {
      await removeCreatorLabel(selectedId, labelId);
      setNotice("Label removed from creator.");
      setReloadVersion((current) => current + 1);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "The label could not be removed.");
    } finally {
      setLabelBusy(false);
    }
  }

  async function handleCreateCollection(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = newCollectionName.trim();
    if (!name || collectionBusy) return;
    setCollectionBusy(true);
    try {
      const result = await createCreatorCollection({
        name,
        description: newCollectionDescription.trim() || null,
      });
      setNewCollectionName("");
      setNewCollectionDescription("");
      setSelectedCollectionId(result.collection.id);
      setFilter("all");
      setSelectedLabelId("");
      setQuery("");
      setNotice(`Created collection “${result.collection.name}”.`);
      setReloadVersion((current) => current + 1);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "The collection could not be created.");
    } finally {
      setCollectionBusy(false);
    }
  }

  function beginEditCollection(collection: CreatorCollectionDto) {
    setEditingCollectionId(collection.id);
    setEditingCollectionName(collection.name);
    setEditingCollectionDescription(collection.description ?? "");
  }

  async function handleUpdateCollection(event: FormEvent<HTMLFormElement>, collectionId: string) {
    event.preventDefault();
    const name = editingCollectionName.trim();
    if (!name || collectionBusy) return;
    setCollectionBusy(true);
    try {
      await updateCreatorCollection(collectionId, {
        name,
        description: editingCollectionDescription.trim() || null,
      });
      setEditingCollectionId(null);
      setNotice("Creator collection updated.");
      setReloadVersion((current) => current + 1);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "The collection could not be updated.");
    } finally {
      setCollectionBusy(false);
    }
  }

  async function handleDeleteCollection(collection: CreatorCollectionDto) {
    if (collectionBusy) return;
    const confirmed = window.confirm(
      `Delete “${collection.name}”? This removes only the collection and its memberships. Creator accounts and saved content stay in your library.`,
    );
    if (!confirmed) return;
    setCollectionBusy(true);
    try {
      await deleteCreatorCollection(collection.id);
      if (selectedCollectionId === collection.id) setSelectedCollectionId("");
      if (editingCollectionId === collection.id) setEditingCollectionId(null);
      setNotice(`Deleted collection “${collection.name}”. Creator accounts and saved content were kept.`);
      setReloadVersion((current) => current + 1);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "The collection could not be deleted.");
    } finally {
      setCollectionBusy(false);
    }
  }

  async function handleAddCreatorToCollection(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedId || !collectionToAdd || collectionBusy) return;
    setCollectionBusy(true);
    try {
      await addCreatorToCollection(collectionToAdd, selectedId);
      const collection = collections.find((item) => item.id === collectionToAdd);
      setNotice(collection ? `Added creator to “${collection.name}”.` : "Creator added to collection.");
      setCollectionToAdd("");
      setReloadVersion((current) => current + 1);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "The creator could not be added to the collection.");
    } finally {
      setCollectionBusy(false);
    }
  }

  async function handleRemoveCreatorFromCollection() {
    if (!selectedId || !selectedCollectionId || collectionBusy) return;
    setCollectionBusy(true);
    try {
      await removeCreatorFromCollection(selectedCollectionId, selectedId);
      setNotice(
        "Creator removed from this collection. The creator and saved content remain in your library.",
      );
      setReloadVersion((current) => current + 1);
    } catch (error) {
      setNotice(
        error instanceof Error ? error.message : "The creator could not be removed from the collection.",
      );
    } finally {
      setCollectionBusy(false);
    }
  }

  const canReorderCollection =
    Boolean(selectedCollectionId) && filter === "all" && query.trim() === "" && !selectedLabelId;

  async function moveCreatorInCollection(creatorId: string, direction: -1 | 1) {
    if (!selectedCollectionId || !canReorderCollection || collectionBusy) return;
    const ids = creators.map((creator) => creator.account.id);
    const index = ids.indexOf(creatorId);
    const targetIndex = index + direction;
    if (index < 0 || targetIndex < 0 || targetIndex >= ids.length) return;
    const currentId = ids[index];
    const targetId = ids[targetIndex];
    if (!currentId || !targetId) return;
    ids[index] = targetId;
    ids[targetIndex] = currentId;
    setCollectionBusy(true);
    try {
      await reorderCreatorCollection(selectedCollectionId, ids);
      setNotice("Collection order saved.");
      setReloadVersion((current) => current + 1);
    } catch (error) {
      setNotice(
        error instanceof Error
          ? error.message
          : "The collection order could not be saved. Reload and try again.",
      );
      setReloadVersion((current) => current + 1);
    } finally {
      setCollectionBusy(false);
    }
  }

  function renderActions(creator: CreatorWorkspaceItemDto) {
    const id = creator.account.id;
    const status = creator.subscription?.status ?? null;
    const busy = pendingAction?.startsWith(`${id}:`) ?? false;
    if (status === "active") {
      return (
        <>
          <button
            className="creator-action-button"
            type="button"
            disabled={busy}
            onClick={() => void performAction(id, "pause")}
          >
            {pendingAction === `${id}:pause` ? "Pausing…" : "Pause"}
          </button>
          <button
            className="creator-action-button quiet"
            type="button"
            disabled={busy}
            onClick={() => void performAction(id, "unfollow")}
          >
            Unfollow
          </button>
        </>
      );
    }
    if (status === "paused") {
      return (
        <>
          <button
            className="creator-action-button"
            type="button"
            disabled={busy}
            onClick={() => void performAction(id, "resume")}
          >
            {pendingAction === `${id}:resume` ? "Resuming…" : "Resume"}
          </button>
          <button
            className="creator-action-button quiet"
            type="button"
            disabled={busy}
            onClick={() => void performAction(id, "unfollow")}
          >
            Unfollow
          </button>
        </>
      );
    }
    return (
      <button
        className="creator-action-button primary"
        type="button"
        disabled={busy}
        onClick={() => void performAction(id, "follow")}
      >
        {pendingAction === `${id}:follow` ? "Following…" : "Follow"}
      </button>
    );
  }

  const selectedCreator = creators.find((creator) => creator.account.id === selectedId) ?? null;
  const activeCount = creators.filter((creator) => creator.subscription?.status === "active").length;
  const assignedLabelIds = new Set(detail?.creator.labels.map((label) => label.id) ?? []);
  const availableLabels = labels.filter((label) => !assignedLabelIds.has(label.id));
  const selectedCollection = collections.find((collection) => collection.id === selectedCollectionId) ?? null;

  return (
    <section className="creator-workspace" aria-label="Creator library">
      <header className="creator-page-heading">
        <div>
          <p className="eyebrow">IDENTITY · ATTRIBUTION</p>
          <h1>Creators</h1>
          <p className="page-description">
            Keep track of the people and publications behind the content in your library. Following is a local
            bookmark; it does not change anything on the source platform.
          </p>
        </div>
        <div className="creator-overview">
          <span>{creators.length.toLocaleString()} shown</span>
          <strong>{activeCount.toLocaleString()} active shown</strong>
        </div>
      </header>

      {notice ? (
        <div className="notice creator-notice" role="status">
          <span>{notice}</span>
          <button type="button" aria-label="Dismiss notification" onClick={() => setNotice("")}>
            ×
          </button>
        </div>
      ) : null}

      <section className="creator-label-manager" aria-label="Creator label management">
        <div className="creator-label-manager-heading">
          <div>
            <p className="panel-eyebrow">ORGANIZE YOUR DIRECTORY</p>
            <h2>Creator labels</h2>
          </div>
          <form className="creator-label-create-form" onSubmit={handleCreateLabel}>
            <label className="sr-only" htmlFor="new-creator-label">
              New label name
            </label>
            <input
              id="new-creator-label"
              value={newLabelName}
              onChange={(event) => setNewLabelName(event.target.value)}
              placeholder="Create a label"
              maxLength={48}
            />
            <label className="sr-only" htmlFor="new-creator-label-color">
              New label color
            </label>
            <select
              id="new-creator-label-color"
              value={newLabelColor}
              onChange={(event) => setNewLabelColor(event.target.value as CreatorLabelColor)}
            >
              <option value="slate">Slate</option>
              <option value="blue">Blue</option>
              <option value="violet">Violet</option>
              <option value="green">Green</option>
              <option value="amber">Amber</option>
              <option value="rose">Rose</option>
            </select>
            <button
              className="creator-action-button primary"
              type="submit"
              disabled={labelBusy || !newLabelName.trim()}
            >
              {labelBusy ? "Saving…" : "Create label"}
            </button>
          </form>
        </div>
        {labels.length > 0 ? (
          <div className="creator-label-manager-list">
            {labels.map((label) => (
              <div className="creator-label-manager-item" key={label.id}>
                {editingLabelId === label.id ? (
                  <form
                    className="creator-label-edit-form"
                    onSubmit={(event) => void handleUpdateLabel(event, label.id)}
                  >
                    <input
                      aria-label="Edit label name"
                      value={editingLabelName}
                      onChange={(event) => setEditingLabelName(event.target.value)}
                      maxLength={48}
                    />
                    <select
                      aria-label="Edit label color"
                      value={editingLabelColor}
                      onChange={(event) => setEditingLabelColor(event.target.value as CreatorLabelColor)}
                    >
                      <option value="slate">Slate</option>
                      <option value="blue">Blue</option>
                      <option value="violet">Violet</option>
                      <option value="green">Green</option>
                      <option value="amber">Amber</option>
                      <option value="rose">Rose</option>
                    </select>
                    <button className="text-button" type="submit" disabled={labelBusy}>
                      Save
                    </button>
                    <button className="text-button" type="button" onClick={() => setEditingLabelId(null)}>
                      Cancel
                    </button>
                  </form>
                ) : (
                  <>
                    <button
                      className={`creator-label-filter-chip${selectedLabelId === label.id ? " selected" : ""}`}
                      type="button"
                      data-color={label.color}
                      aria-pressed={selectedLabelId === label.id}
                      onClick={() => setSelectedLabelId((current) => (current === label.id ? "" : label.id))}
                    >
                      <span>{label.name}</span>
                      <small>{label.creatorCount}</small>
                    </button>
                    <button className="text-button" type="button" onClick={() => beginEditLabel(label)}>
                      Edit
                    </button>
                    <button
                      className="text-button creator-label-delete"
                      type="button"
                      disabled={labelBusy}
                      onClick={() => void handleDeleteLabel(label.id, label.name)}
                    >
                      Delete
                    </button>
                  </>
                )}
              </div>
            ))}
          </div>
        ) : (
          <p className="creator-label-empty">
            No labels yet. Create one to organize creators across your library.
          </p>
        )}
      </section>

      <section className="creator-collection-manager" aria-label="Saved creator collections">
        <div className="creator-collection-manager-heading">
          <div>
            <p className="panel-eyebrow">CURATED GROUPS</p>
            <h2>Creator collections</h2>
            <p>
              Group creators for a project or research thread. Collections never change source-platform follow
              state.
            </p>
          </div>
          <form className="creator-collection-create-form" onSubmit={handleCreateCollection}>
            <label className="sr-only" htmlFor="new-creator-collection-name">
              Collection name
            </label>
            <input
              id="new-creator-collection-name"
              value={newCollectionName}
              onChange={(event) => setNewCollectionName(event.target.value)}
              maxLength={64}
              placeholder="Collection name"
            />
            <label className="sr-only" htmlFor="new-creator-collection-description">
              Collection description
            </label>
            <input
              id="new-creator-collection-description"
              value={newCollectionDescription}
              onChange={(event) => setNewCollectionDescription(event.target.value)}
              maxLength={280}
              placeholder="Description (optional)"
            />
            <button
              className="creator-action-button primary"
              type="submit"
              disabled={collectionBusy || !newCollectionName.trim()}
            >
              {collectionBusy ? "Saving…" : "Create collection"}
            </button>
          </form>
        </div>
        <nav className="creator-collection-list" aria-label="Available creator collections">
          <button
            className={`creator-collection-chip${!selectedCollectionId ? " selected" : ""}`}
            type="button"
            aria-pressed={!selectedCollectionId}
            onClick={() => setSelectedCollectionId("")}
          >
            All creators <small>{creators.length}</small>
          </button>
          {collections.map((collection) => (
            <div className="creator-collection-item" key={collection.id}>
              {editingCollectionId === collection.id ? (
                <form
                  className="creator-collection-edit-form"
                  onSubmit={(event) => void handleUpdateCollection(event, collection.id)}
                >
                  <input
                    aria-label="Collection name"
                    value={editingCollectionName}
                    onChange={(event) => setEditingCollectionName(event.target.value)}
                    maxLength={64}
                  />
                  <input
                    aria-label="Collection description"
                    value={editingCollectionDescription}
                    onChange={(event) => setEditingCollectionDescription(event.target.value)}
                    maxLength={280}
                    placeholder="Description"
                  />
                  <button className="text-button" type="submit" disabled={collectionBusy}>
                    Save
                  </button>
                  <button className="text-button" type="button" onClick={() => setEditingCollectionId(null)}>
                    Cancel
                  </button>
                </form>
              ) : (
                <>
                  <button
                    className={`creator-collection-chip${selectedCollectionId === collection.id ? " selected" : ""}`}
                    type="button"
                    aria-pressed={selectedCollectionId === collection.id}
                    onClick={() => {
                      setSelectedCollectionId((current) => (current === collection.id ? "" : collection.id));
                      setFilter("all");
                      setSelectedLabelId("");
                      setQuery("");
                    }}
                  >
                    <span>{collection.name}</span>
                    <small>{collection.creatorCount}</small>
                  </button>
                  <button
                    className="text-button"
                    type="button"
                    onClick={() => beginEditCollection(collection)}
                  >
                    Edit
                  </button>
                  <button
                    className="text-button creator-label-delete"
                    type="button"
                    disabled={collectionBusy}
                    onClick={() => void handleDeleteCollection(collection)}
                  >
                    Delete
                  </button>
                </>
              )}
            </div>
          ))}
        </nav>
        {selectedCollection ? (
          <div className="creator-collection-selection">
            <div>
              <strong>{selectedCollection.name}</strong>
              {selectedCollection.description ? <span>{selectedCollection.description}</span> : null}
            </div>
            <span>
              {selectedCollection.creatorCount} creator{selectedCollection.creatorCount === 1 ? "" : "s"}
            </span>
          </div>
        ) : (
          <p className="creator-label-empty">
            Create a collection, then add creators from their profile panel.
          </p>
        )}
      </section>

      <div className="creator-workspace-grid">
        <section className="creator-list-panel" aria-label="Creator list">
          <header className="list-panel-header">
            <div>
              <p className="panel-eyebrow">YOUR LIBRARY</p>
              <h2>Creator directory</h2>
            </div>
            <span className="item-count">{creators.length}</span>
          </header>
          <div className="creator-list-controls">
            <label className="search-field">
              <span aria-hidden="true">⌕</span>
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search creators"
                aria-label="Search creators"
              />
              {query ? (
                <button type="button" aria-label="Clear creator search" onClick={() => setQuery("")}>
                  ×
                </button>
              ) : null}
            </label>
            <label className="sr-only" htmlFor="creator-filter">
              Filter creators
            </label>
            <select
              id="creator-filter"
              value={filter}
              onChange={(event) => setFilter(event.target.value as CreatorWorkspaceFilter)}
            >
              <option value="all">All creators</option>
              <option value="active">Following</option>
              <option value="paused">Paused</option>
              <option value="unfollowed">Unfollowed</option>
              <option value="not_followed">Not followed</option>
            </select>
            <label className="sr-only" htmlFor="creator-label-filter">
              Filter by label
            </label>
            <select
              id="creator-label-filter"
              value={selectedLabelId}
              onChange={(event) => setSelectedLabelId(event.target.value)}
            >
              <option value="">All labels</option>
              {labels.map((label) => (
                <option value={label.id} key={label.id}>
                  {label.name}
                </option>
              ))}
            </select>
          </div>

          <div className="creator-list-scroll" aria-live="polite">
            {loadState === "loading" ? (
              <div className="creator-empty-state" role="status">
                Loading creators…
              </div>
            ) : loadState === "error" ? (
              <div className="creator-empty-state error-state" role="alert">
                <h3>Creators could not be loaded</h3>
                <p>{loadError}</p>
                <button
                  className="secondary-button"
                  type="button"
                  onClick={() => setReloadVersion((current) => current + 1)}
                >
                  Try again
                </button>
              </div>
            ) : creators.length === 0 ? (
              <div className="creator-empty-state">
                <div className="state-symbol" aria-hidden="true">
                  ◎
                </div>
                <h3>No matching creators</h3>
                <p>
                  Creators appear here when captured content includes a stable profile identity. Names without
                  a profile URL remain unresolved source claims.
                </p>
                {filter !== "all" || query || selectedLabelId ? (
                  <button
                    className="text-button"
                    type="button"
                    onClick={() => {
                      setFilter("all");
                      setQuery("");
                      setSelectedLabelId("");
                    }}
                  >
                    Clear filters
                  </button>
                ) : null}
              </div>
            ) : (
              <div className="creator-card-list">
                {creators.map((creator) => {
                  const name = creatorName(creator);
                  return (
                    <article
                      className={`creator-card${selectedId === creator.account.id ? " selected" : ""}`}
                      key={creator.account.id}
                    >
                      <button
                        className="creator-card-select"
                        type="button"
                        aria-pressed={selectedId === creator.account.id}
                        onClick={() => setSelectedId(creator.account.id)}
                      >
                        <span className="creator-avatar" aria-hidden="true">
                          {initials(name)}
                        </span>
                        <span className="creator-card-copy">
                          <strong>{name}</strong>
                          <span>
                            {creator.account.platform.toUpperCase()} · {creator.attributedContentCount}{" "}
                            attributed item{creator.attributedContentCount === 1 ? "" : "s"}
                          </span>
                          <small>{statusLabel(creator)}</small>
                          {creator.labels.length > 0 ? (
                            <span className="creator-card-labels">
                              {creator.labels.slice(0, 2).map((label) => (
                                <span className="creator-card-label" data-color={label.color} key={label.id}>
                                  {label.name}
                                </span>
                              ))}
                              {creator.labels.length > 2 ? <small>+{creator.labels.length - 2}</small> : null}
                            </span>
                          ) : null}
                        </span>
                        <span className="row-chevron" aria-hidden="true">
                          ›
                        </span>
                      </button>
                      <div className="creator-card-actions">
                        {canReorderCollection ? (
                          <>
                            <button
                              className="creator-collection-order-button"
                              type="button"
                              aria-label={`Move ${name} earlier in collection`}
                              title="Move earlier"
                              disabled={
                                collectionBusy ||
                                creators.findIndex((item) => item.account.id === creator.account.id) === 0
                              }
                              onClick={() => void moveCreatorInCollection(creator.account.id, -1)}
                            >
                              ↑
                            </button>
                            <button
                              className="creator-collection-order-button"
                              type="button"
                              aria-label={`Move ${name} later in collection`}
                              title="Move later"
                              disabled={
                                collectionBusy ||
                                creators.findIndex((item) => item.account.id === creator.account.id) ===
                                  creators.length - 1
                              }
                              onClick={() => void moveCreatorInCollection(creator.account.id, 1)}
                            >
                              ↓
                            </button>
                          </>
                        ) : null}
                        {renderActions(creator)}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
          <footer className="list-footer">
            Creator identities are kept separate from unverified author-name claims.
          </footer>
        </section>

        <section className="creator-detail-panel" aria-label="Creator details">
          {detailState === "loading" ? (
            <div className="creator-detail-empty" role="status">
              Loading creator profile…
            </div>
          ) : detailState === "error" ? (
            <div className="creator-detail-empty error-state" role="alert">
              <h3>Unable to open this creator</h3>
              <p>{detailError}</p>
            </div>
          ) : detail && selectedCreator ? (
            <div className="creator-detail-content">
              <div className="creator-detail-toolbar">
                <span className="panel-eyebrow">CREATOR PROFILE</span>
                <span
                  className={`creator-status-pill ${detail.creator.subscription?.status ?? "not-followed"}`}
                >
                  {statusLabel(detail.creator)}
                </span>
              </div>
              <div className="creator-profile-heading">
                <span className="creator-avatar large" aria-hidden="true">
                  {initials(creatorName(detail.creator))}
                </span>
                <div>
                  <h2>{creatorName(detail.creator)}</h2>
                  <p>
                    {detail.creator.account.platform.toUpperCase()}
                    {detail.creator.account.platformInstance
                      ? ` · ${new URL(detail.creator.account.platformInstance).host}`
                      : ""}
                  </p>
                </div>
              </div>
              {detail.creator.profile?.description ? (
                <p className="creator-description">{detail.creator.profile.description}</p>
              ) : null}
              <div className="creator-profile-links">
                {detail.creator.account.canonicalIdentityUrl ? (
                  <a
                    href={detail.creator.account.canonicalIdentityUrl}
                    target="_blank"
                    rel="noreferrer noopener"
                  >
                    Open source profile ↗
                  </a>
                ) : null}
                {detail.creator.profile?.websiteUrl ? (
                  <a href={detail.creator.profile.websiteUrl} target="_blank" rel="noreferrer noopener">
                    Website ↗
                  </a>
                ) : null}
              </div>
              <div className="creator-detail-stats">
                <div>
                  <strong>{detail.creator.attributedContentCount}</strong>
                  <span>Attributed items</span>
                </div>
                <div>
                  <strong>{formatObservedAt(detail.creator.lastAttributedAt)}</strong>
                  <span>Last attribution</span>
                </div>
                <div>
                  <strong>{detail.profileHistory.length}</strong>
                  <span>Profile snapshots</span>
                </div>
              </div>
              <section className="creator-detail-section">
                <div className="section-title-row">
                  <div>
                    <p className="panel-eyebrow">CURATED GROUPS</p>
                    <h3>Collection membership</h3>
                  </div>
                  <span className="source-count">{selectedCollection ? "1 selected" : "—"}</span>
                </div>
                {selectedCollection ? (
                  <div className="creator-collection-current-membership">
                    <span>
                      Included in <strong>{selectedCollection.name}</strong>
                    </span>
                    <button
                      className="text-button creator-label-delete"
                      type="button"
                      disabled={collectionBusy}
                      onClick={() => void handleRemoveCreatorFromCollection()}
                    >
                      Remove from collection
                    </button>
                  </div>
                ) : (
                  <p className="muted-copy">Select a collection above to inspect and arrange its members.</p>
                )}
                {collections.length > 0 ? (
                  <form className="creator-collection-assign-form" onSubmit={handleAddCreatorToCollection}>
                    <label className="sr-only" htmlFor="creator-collection-to-add">
                        Add creator to collection
                      </label>
                    <select
                      id="creator-collection-to-add"
                      value={collectionToAdd}
                      onChange={(event) => setCollectionToAdd(event.target.value)}
                    >
                      <option value="">Choose a collection</option>
                      {collections.map((collection) => (
                        <option value={collection.id} key={collection.id}>
                          {collection.name}
                        </option>
                      ))}
                    </select>
                    <button
                      className="creator-action-button"
                      type="submit"
                      disabled={collectionBusy || !collectionToAdd}
                    >
                      Add to collection
                    </button>
                  </form>
                ) : (
                  <p className="muted-copy">Create a collection above to group this creator.</p>
                )}
                {selectedCollection ? (
                  <p className="creator-collection-order-note">
                    Use the up/down controls in the directory to change this collection’s manual order.
                    Reordering is enabled when the collection is the only active filter.
                  </p>
                ) : null}
              </section>
              <section className="creator-detail-section">
                <div className="section-title-row">
                  <div>
                    <p className="panel-eyebrow">ORGANIZATION</p>
                    <h3>Assigned labels</h3>
                  </div>
                  <span className="source-count">{detail.creator.labels.length}</span>
                </div>
                {detail.creator.labels.length > 0 ? (
                  <div className="creator-assigned-labels">
                    {detail.creator.labels.map((label) => (
                      <span className="creator-assigned-label" data-color={label.color} key={label.id}>
                        {label.name}
                        <button
                          type="button"
                          aria-label={`Remove label ${label.name}`}
                          disabled={labelBusy}
                          onClick={() => void handleRemoveCreatorLabel(label.id)}
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="muted-copy">No labels assigned to this creator.</p>
                )}
                {availableLabels.length > 0 ? (
                  <form className="creator-label-assign-form" onSubmit={handleAssignLabel}>
                    <label className="sr-only" htmlFor="creator-label-to-add">
                      Add a label
                    </label>
                    <select
                      id="creator-label-to-add"
                      value={labelToAdd}
                      onChange={(event) => setLabelToAdd(event.target.value)}
                    >
                      <option value="">Choose a label</option>
                      {availableLabels.map((label) => (
                        <option value={label.id} key={label.id}>
                          {label.name}
                        </option>
                      ))}
                    </select>
                    <button
                      className="creator-action-button"
                      type="submit"
                      disabled={labelBusy || !labelToAdd}
                    >
                      Add label
                    </button>
                  </form>
                ) : null}
              </section>
              <section className="creator-detail-section">
                <div className="section-title-row">
                  <div>
                    <p className="panel-eyebrow">LIBRARY ACTIVITY</p>
                    <h3>Attributed content</h3>
                  </div>
                  <span className="source-count">{detail.attributedContent.length}</span>
                </div>
                {detail.attributedContent.length > 0 ? (
                  <div className="creator-attributed-list">
                    {detail.attributedContent.map(({ attribution, content }) => (
                      <article className="creator-attributed-record" key={attribution.id}>
                        <div>
                          <strong>{content.title}</strong>
                          <span>
                            {attribution.role} · {formatObservedAt(attribution.observedAt)}
                          </span>
                          {content.canonicalUrl ? (
                            <a href={content.canonicalUrl} target="_blank" rel="noreferrer noopener">
                              Open saved source ↗
                            </a>
                          ) : null}
                        </div>
                        <span className="kind-chip">{content.kind}</span>
                      </article>
                    ))}
                  </div>
                ) : (
                  <p className="muted-copy">No content is attributed to this creator yet.</p>
                )}
              </section>
              <section className="creator-detail-section">
                <div className="section-title-row">
                  <div>
                    <p className="panel-eyebrow">OBSERVED HISTORY</p>
                    <h3>Profile snapshots</h3>
                  </div>
                  <span className="source-count">{detail.profileHistory.length}</span>
                </div>
                {detail.profileHistory.length > 0 ? (
                  <div className="creator-history-list">
                    {detail.profileHistory.slice(0, 5).map((snapshot) => (
                      <article className="creator-history-record" key={snapshot.id}>
                        <strong>{snapshot.displayName ?? snapshot.handle ?? "Profile observation"}</strong>
                        <span>
                          {snapshot.adapterName} {snapshot.adapterVersion} ·{" "}
                          {formatObservedAt(snapshot.observedAt)}
                        </span>
                      </article>
                    ))}
                  </div>
                ) : (
                  <p className="muted-copy">No profile snapshots have been recorded.</p>
                )}
              </section>
              <p className="creator-local-follow-note">
                Local following only. Automatic collection and platform polling are not enabled in this
                version.
              </p>
            </div>
          ) : (
            <div className="creator-detail-empty">
              <div className="detail-empty-mark" aria-hidden="true">
                ◎
              </div>
              <p className="panel-eyebrow">CREATOR DETAIL</p>
              <h2>Select a creator</h2>
              <p>Choose a creator to inspect source-declared profile details and related library content.</p>
            </div>
          )}
        </section>
      </div>
    </section>
  );
}
