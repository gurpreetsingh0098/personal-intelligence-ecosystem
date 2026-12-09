import { useEffect, useRef, useState } from "react";
import type { ChangeEvent, DragEvent } from "react";
import type {
  WhatsAppImportCommitResponseDto,
  WhatsAppImportPreviewDto,
} from "@pie/contracts/whatsapp-import";
import { commitWhatsAppExport, previewWhatsAppExport } from "./lib/api";
import { prepareWhatsAppUploadFile } from "./lib/whatsapp-export-archive";

const MAX_MESSAGE_PREVIEW = 8;
const MAX_MESSAGE_PREVIEW_CHARACTERS = 900;

function formatBytes(value: number): string {
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / (1024 * 1024)).toFixed(1)} MB`;
}

function sourceDateRange(preview: WhatsAppImportPreviewDto): string {
  const dates = preview.messages
    .map((message) => message.sourceMessageAt?.slice(0, 10))
    .filter((value): value is string => Boolean(value))
    .sort();
  if (dates.length === 0) return "Date range unavailable";
  if (dates[0] === dates[dates.length - 1]) return dates[0] ?? "Date unavailable";
  return `${dates[0]} – ${dates[dates.length - 1]}`;
}

function warningLabel(code: string): string {
  const labels: Record<string, string> = {
    UNPARSED_PREFIX: "Unparsed lines before the first message",
    AMBIGUOUS_TIMESTAMP: "Ambiguous message timestamps",
    INVALID_TIMESTAMP: "Invalid message timestamps",
    MISSING_ATTACHMENT: "Referenced attachments missing from the export",
    AMBIGUOUS_ATTACHMENT: "Attachments that could match more than one message",
  };
  return labels[code] ?? code;
}

export default function WhatsAppImportDialog({
  onClose,
  onImported,
}: {
  onClose: () => void;
  onImported: (result: WhatsAppImportCommitResponseDto) => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [sourceFiles, setSourceFiles] = useState<File[]>([]);
  const [preview, setPreview] = useState<WhatsAppImportPreviewDto | null>(null);
  const [busy, setBusy] = useState<"idle" | "preparing" | "previewing" | "committing">("idle");
  const [error, setError] = useState("");
  const [dragging, setDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const browseButtonRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLElement>(null);
  const busyRef = useRef(busy);
  const idempotencyKeyRef = useRef<string | null>(null);
  busyRef.current = busy;

  useEffect(() => {
    browseButtonRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && busyRef.current === "idle") {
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

  async function selectFiles(candidates: readonly File[]) {
    if (candidates.length === 0 || busy !== "idle") return;
    setError("");
    setPreview(null);
    setFile(null);
    setSourceFiles([]);
    idempotencyKeyRef.current = null;
    setBusy("preparing");
    try {
      const preparedFile = await prepareWhatsAppUploadFile(candidates);
      setSourceFiles([...candidates]);
      setFile(preparedFile);
      idempotencyKeyRef.current = crypto.randomUUID();
    } catch (selectionError) {
      setError(
        selectionError instanceof Error
          ? selectionError.message
          : "The selected WhatsApp files could not be prepared.",
      );
    } finally {
      setBusy("idle");
    }
  }

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const candidates = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = "";
    void selectFiles(candidates);
  }

  function handleDragOver(event: DragEvent<HTMLFieldSetElement>) {
    event.preventDefault();
    if (busy === "idle") setDragging(true);
  }

  function handleDragLeave(event: DragEvent<HTMLFieldSetElement>) {
    const nextTarget = event.relatedTarget;
    if (nextTarget instanceof Node && event.currentTarget.contains(nextTarget)) return;
    setDragging(false);
  }

  function handleDrop(event: DragEvent<HTMLFieldSetElement>) {
    event.preventDefault();
    setDragging(false);
    if (busy !== "idle") return;
    void selectFiles(Array.from(event.dataTransfer.files));
  }

  async function handlePreview() {
    if (!file || busy !== "idle") return;
    setBusy("previewing");
    setError("");
    try {
      const result = await previewWhatsAppExport(file);
      setPreview(result.preview);
    } catch (previewError) {
      setPreview(null);
      setError(previewError instanceof Error ? previewError.message : "The export preview failed.");
    } finally {
      setBusy("idle");
    }
  }

  async function handleCommit() {
    if (!file || !preview || busy !== "idle") return;
    setBusy("committing");
    setError("");
    try {
      let idempotencyKey = idempotencyKeyRef.current;
      if (!idempotencyKey) {
        idempotencyKey = crypto.randomUUID();
        idempotencyKeyRef.current = idempotencyKey;
      }
      const result = await commitWhatsAppExport(file, idempotencyKey);
      onImported(result);
    } catch (commitError) {
      setError(
        commitError instanceof Error ? commitError.message : "The WhatsApp import could not be committed.",
      );
    } finally {
      setBusy("idle");
    }
  }

  const canImport = Boolean(preview && (preview.messageCount > 0 || preview.attachments.length > 0));
  const previewMessages = preview?.messages.slice(0, MAX_MESSAGE_PREVIEW) ?? [];

  return (
    <div className="modal-backdrop" role="presentation">
      <section
        ref={dialogRef}
        className="capture-dialog whatsapp-import-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="whatsapp-import-title"
        aria-describedby="whatsapp-import-description"
      >
        <header className="dialog-header">
          <div>
            <p className="eyebrow">LOCAL ARCHIVE IMPORT</p>
            <h2 id="whatsapp-import-title">Import WhatsApp chat</h2>
          </div>
          <button
            className="dialog-close"
            type="button"
            onClick={onClose}
            disabled={busy !== "idle"}
            aria-label="Close dialog"
          >
            ×
          </button>
        </header>

        <p className="whatsapp-import-intro" id="whatsapp-import-description">
          Choose a WhatsApp .zip, or a .txt chat export together with any media files shared alongside it.
          Separate files are packaged locally before preview. PIE saves them only after you choose Import.
        </p>

        <fieldset
          className={`whatsapp-dropzone${dragging ? " is-dragging" : ""}`}
          aria-label="WhatsApp export and attachment file drop area"
          onDragEnter={handleDragOver}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
        >
          <input
            ref={fileInputRef}
            className="whatsapp-file-input"
            type="file"
            multiple
            onChange={handleFileChange}
            tabIndex={-1}
          />
          <span className="whatsapp-dropzone-icon" aria-hidden="true">
            ⇧
          </span>
          <strong>Drop your export and media files here</strong>
          <span className="muted-copy">or choose a .zip, or one .txt plus separate files</span>
          <button
            ref={browseButtonRef}
            className="secondary-button"
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={busy !== "idle"}
          >
            Choose export + media files
          </button>
          <small>One .zip or one .txt + media · Maximum 32 MB · No WhatsApp account connection</small>
        </fieldset>

        {file ? (
          <div className="whatsapp-selected-file">
            <span className="whatsapp-file-symbol" aria-hidden="true">
              FILE
            </span>
            <div>
              <strong>
                {sourceFiles.length === 1
                  ? (sourceFiles[0]?.name ?? file.name)
                  : `${sourceFiles.length} files selected`}
              </strong>
              <span>
                {formatBytes(sourceFiles.reduce((total, selected) => total + selected.size, 0))} ·{" "}
                {sourceFiles.length > 1
                  ? `1 chat export + ${sourceFiles.length - 1} separate files, packaged locally`
                  : file.name.toLowerCase().endsWith(".zip")
                    ? "ZIP archive"
                    : "Text export"}
              </span>
              {sourceFiles.length > 1 ? (
                <small>
                  {sourceFiles
                    .slice(0, 3)
                    .map((selected) => selected.name)
                    .join(" · ")}
                  {sourceFiles.length > 3 ? ` · and ${sourceFiles.length - 3} more` : ""}
                </small>
              ) : null}
            </div>
            <button
              className="dialog-close"
              type="button"
              onClick={() => {
                setFile(null);
                setSourceFiles([]);
                setPreview(null);
                setError("");
                idempotencyKeyRef.current = null;
              }}
              disabled={busy !== "idle"}
              aria-label="Remove selected files"
            >
              ×
            </button>
          </div>
        ) : null}
        {error ? (
          <p className="form-error" role="alert">
            {error}
          </p>
        ) : null}

        {preview ? (
          <section className="whatsapp-preview" aria-label="WhatsApp export preview">
            <div className="whatsapp-preview-heading">
              <div>
                <p className="panel-eyebrow">DRY-RUN PREVIEW</p>
                <h3>{preview.conversationLabel ?? "Untitled conversation"}</h3>
                <p>{sourceDateRange(preview)}</p>
              </div>
              <span className="whatsapp-preview-format">{preview.format.toUpperCase()}</span>
            </div>

            <div className="whatsapp-preview-stats">
              <div>
                <strong>{preview.messageCount.toLocaleString()}</strong>
                <span>Messages</span>
              </div>
              <div>
                <strong>{preview.urlCount.toLocaleString()}</strong>
                <span>Links</span>
              </div>
              <div>
                <strong>{preview.attachments.length.toLocaleString()}</strong>
                <span>Files</span>
              </div>
              <div>
                <strong>{preview.duplicateMessageCount.toLocaleString()}</strong>
                <span>Repeated messages</span>
              </div>
            </div>

            {preview.warnings.length > 0 ? (
              <div className="whatsapp-preview-warnings" role="status">
                <strong>Review these import notes</strong>
                {preview.warnings.map((warning) => (
                  <p key={warning.code}>
                    {warningLabel(warning.code)} · {warning.count}
                  </p>
                ))}
              </div>
            ) : (
              <p className="whatsapp-preview-clean">No parser warnings were reported.</p>
            )}

            {preview.attachments.length > 0 ? (
              <div className="whatsapp-attachment-preview">
                <h4>Included files</h4>
                {preview.attachments.slice(0, 6).map((attachment) => (
                  <div
                    className="whatsapp-attachment-row"
                    key={`${attachment.filename}-${attachment.sha256}`}
                  >
                    <span>{attachment.filename}</span>
                    <small>
                      {formatBytes(attachment.byteSize)} · {attachment.association}
                    </small>
                  </div>
                ))}
                {preview.attachments.length > 6 ? (
                  <p className="field-hint">And {preview.attachments.length - 6} more files.</p>
                ) : null}
              </div>
            ) : null}

            <div className="whatsapp-message-preview">
              <h4>Message samples</h4>
              {previewMessages.map((message) => (
                <article className="whatsapp-message-row" key={message.sequence}>
                  <div>
                    <strong>
                      {message.senderLabel ??
                        (message.messageType === "system" ? "WhatsApp" : "Unknown sender")}
                    </strong>
                    <small>
                      {message.rawTimestamp ?? "Timestamp unavailable"} · {message.links.length} links
                    </small>
                  </div>
                  <p>
                    {message.rawText.length > MAX_MESSAGE_PREVIEW_CHARACTERS
                      ? `${message.rawText.slice(0, MAX_MESSAGE_PREVIEW_CHARACTERS)}…`
                      : message.rawText}
                  </p>
                </article>
              ))}
              {preview.messages.length > MAX_MESSAGE_PREVIEW ? (
                <p className="field-hint">
                  Showing {MAX_MESSAGE_PREVIEW} of {preview.messages.length.toLocaleString()} messages.
                </p>
              ) : null}
            </div>

            {!canImport ? (
              <p className="form-error">
                This export does not contain any importable messages or attachments.
              </p>
            ) : null}
          </section>
        ) : null}

        <footer className="dialog-footer whatsapp-dialog-footer">
          <button className="secondary-button" type="button" onClick={onClose} disabled={busy !== "idle"}>
            Cancel
          </button>
          {!preview ? (
            <button
              className="primary-button"
              type="button"
              onClick={() => void handlePreview()}
              disabled={!file || busy !== "idle"}
            >
              {busy === "preparing"
                ? "Preparing files…"
                : busy === "previewing"
                  ? "Preparing preview…"
                  : "Preview export"}
            </button>
          ) : (
            <button
              className="primary-button"
              type="button"
              onClick={() => void handleCommit()}
              disabled={!canImport || busy !== "idle"}
            >
              {busy === "committing"
                ? "Importing…"
                : `Import ${preview.messageCount.toLocaleString()} messages`}
            </button>
          )}
        </footer>
      </section>
    </div>
  );
}
