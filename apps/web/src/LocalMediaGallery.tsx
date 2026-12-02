import { useRef, useState } from "react";
import type { ContentAssetDto, ContentMediaAssetDto } from "@pie/contracts/content";
import { contentAssetInlinePreviewUrl, contentAssetStreamUrl } from "./lib/api";

interface LocalMediaGalleryProps {
  mediaAssets: ContentMediaAssetDto[];
  assets: ContentAssetDto[];
}

export default function LocalMediaGallery({ mediaAssets, assets }: LocalMediaGalleryProps) {
  const [imageIndex, setImageIndex] = useState(0);
  const touchStartX = useRef<number | null>(null);

  const assetById = new Map(assets.map((asset) => [asset.id, asset]));
  const images = mediaAssets.filter(
    (media) =>
      media.mediaKind === "image" &&
      media.processingStatus === "ready" &&
      media.previewAssetId !== null &&
      assetById.has(media.originalAssetId),
  );
  const videos = mediaAssets.filter(
    (media) =>
      media.mediaKind === "video" &&
      media.processingStatus === "ready" &&
      media.previewAssetId !== null &&
      assetById.has(media.originalAssetId),
  );
  const unavailable = mediaAssets.filter(
    (media) =>
      media.processingStatus !== "ready" ||
      (media.mediaKind !== "unsupported" && !media.previewAssetId),
  );
  const currentImage = images[imageIndex];

  function moveImage(direction: -1 | 1) {
    setImageIndex((current) => Math.max(0, Math.min(images.length - 1, current + direction)));
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.key === "ArrowLeft" && images.length > 1) {
      event.preventDefault();
      moveImage(-1);
    } else if (event.key === "ArrowRight" && images.length > 1) {
      event.preventDefault();
      moveImage(1);
    }
  }

  function handleTouchStart(event: React.TouchEvent<HTMLDivElement>) {
    touchStartX.current = event.changedTouches[0]?.clientX ?? null;
  }

  function handleTouchEnd(event: React.TouchEvent<HTMLDivElement>) {
    const start = touchStartX.current;
    const end = event.changedTouches[0]?.clientX;
    touchStartX.current = null;
    if (start === null || end === undefined || images.length < 2) return;
    const delta = end - start;
    if (Math.abs(delta) < 48) return;
    moveImage(delta < 0 ? 1 : -1);
  }

  return (
    <section className="local-media-gallery" aria-label="Local media previews">
      <div className="local-media-gallery-header">
        <div>
          <p className="panel-eyebrow">LOCAL MEDIA</p>
          <h3>Previews and playback</h3>
        </div>
        <span className="source-count">{images.length + videos.length}</span>
      </div>

      {currentImage ? (
        <div
          className="media-image-viewer"
          role="region"
          aria-label="Image slideshow"
          tabIndex={0}
          onKeyDown={handleKeyDown}
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
        >
          <div className="media-image-stage">
            <img
              src={contentAssetInlinePreviewUrl(currentImage.previewAssetId as string)}
              alt={assetById.get(currentImage.originalAssetId)?.filename ?? "Saved image"}
              loading="lazy"
              decoding="async"
              draggable={false}
            />
          </div>
          <div className="media-image-controls">
            <button
              type="button"
              onClick={() => moveImage(-1)}
              disabled={imageIndex === 0}
              aria-label="Previous image"
            >
              ← Previous
            </button>
            <span className="media-image-position" aria-live="polite">
              {imageIndex + 1} / {images.length}
            </span>
            <button
              type="button"
              onClick={() => moveImage(1)}
              disabled={imageIndex >= images.length - 1}
              aria-label="Next image"
            >
              Next →
            </button>
          </div>
          <p className="media-gallery-caption">
            {assetById.get(currentImage.originalAssetId)?.filename ?? "Saved image"}
          </p>
        </div>
      ) : null}

      {videos.length > 0 ? (
        <div className="media-video-list">
          {videos.map((media) => {
            const original = assetById.get(media.originalAssetId);
            if (!original || !media.previewAssetId) return null;
            return (
              <article className="media-video-record" key={media.id}>
                <video
                  controls
                  playsInline
                  preload="metadata"
                  poster={contentAssetInlinePreviewUrl(media.previewAssetId)}
                >
                  <source
                    src={contentAssetStreamUrl(original.id)}
                    type={media.detectedMediaType ?? "video/mp4"}
                  />
                  Your browser does not support local video playback.
                </video>
                <p>{original.filename}</p>
              </article>
            );
          })}
        </div>
      ) : null}

      {unavailable.length > 0 ? (
        <div className="media-preview-unavailable" role="status">
          <span aria-hidden="true">ⓘ</span>
          <div>
            <strong>{unavailable.length} file preview(s) unavailable</strong>
            <p>The original file remains preserved in the local files list below and can still be downloaded.</p>
          </div>
        </div>
      ) : null}
    </section>
  );
}
