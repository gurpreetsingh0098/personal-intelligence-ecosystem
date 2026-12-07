import { useEffect, useRef, useState } from "react";
import type { ChangeEvent, DragEvent } from "react";
import type {
  WhatsAppImportCommitResponseDto,
  WhatsAppImportPreviewDto,
} from "@pie/contracts/whatsapp-import";
import { commitWhatsAppExport, previewWhatsAppExport } from "./lib/api";

const MAX_EXPORT_BYTES = 32 * 1024 * 1024;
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

function isSupportedFile(file: File): boolean {
  return /\.(txt|zip)$/i.test(file.name);
}

export default function WhatsAppImportDialog({
  onClose,
  onImported,
}: {
  onClose: () => void;
  onImported: (result: WhatsAppImportCommitResponseDto) => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<WhatsAppImportPreviewDto | null>(null);
  const [busy, setBusy] = useState<"idle" | "previewing" | "committing">("idle");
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

  function selectFile(candidate: File | undefined) {
    if (!candidate) return;
    setError("");
    setPreview(null);
    idempotencyKeyRef.current = null;
    if (!isSupportedFile(candidate)) {
      setFile(null);
      setError("Choose a WhatsApp .txt export or the .zip archive created with media.");
      return;
    }
    if (candidate.size > MAX_EXPORT_BYTES) {
      setFile(null);
      setError("This export is larger than the 32 MB upload limit.");
      return;
    }
    setFile(candidate);
    idempotencyKeyRef.current = crypto.randomUUID();
  }

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const candidate = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    selectFile(candidate);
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
    selectFile(event.dataTransfer.files[0]);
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
          Import a chat you exported from WhatsApp. PIE reads the file locally, previews its contents, and
          saves it into your library only after you choose Import.
        </p>

        <fieldset
          className={`whatsapp-dropzone${dragging ? " is-dragging" : ""}`}
          aria-label="WhatsApp export file drop area"
          onDragEnter={handleDragOver}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
        >
          <input
            ref={fileInputRef}
            className="whatsapp-file-input"
            type="file"
            accept=".txt,.zip,text/plain,application/zip,application/x-zip-compressed"
            onChange={handleFileChange}
            tabIndex={-1}
          />
          <span className="whatsapp-dropzone-icon" aria-hidden="true">
            ⇧
          </span>
          <strong>Drop your WhatsApp export here</strong>
          <span className="muted-copy">or choose a file from your device</span>
          <button
            ref={browseButtonRef}
            className="secondary-button"
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={busy !== "idle"}
          >
            Choose .txt or .zip
          </button>
          <small>Single export · Maximum 32 MB · No WhatsApp account connection</small>
        </fieldset>

        {file ? (
          <div className="whatsapp-selected-file">
            <span className="whatsapp-file-symbol" aria-hidden="true">
              FILE
            </span>
            <div>
              <strong>{file.name}</strong>
              <span>
                {formatBytes(file.size)}{" "}
                {file.name.toLowerCase().endsWith(".zip") ? "ZIP archive" : "Text export"}
              </span>
            </div>
            <button
              className="dialog-close"
              type="button"
              onClick={() => {
                setFile(null);
                setPreview(null);
                setError("");
                idempotencyKeyRef.current = null;
              }}
              disabled={busy !== "idle"}
              aria-label="Remove selected file"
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
              {busy === "previewing" ? "Preparing preview…" : "Preview export"}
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
