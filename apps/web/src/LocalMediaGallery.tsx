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
      media.processingStatus !== "ready" || (media.mediaKind !== "unsupported" && !media.previewAssetId),
  );
  const currentImage = images[imageIndex];

  function moveImage(direction: -1 | 1) {
    setImageIndex((current) => Math.max(0, Math.min(images.length - 1, current + direction)));
  }

  function handleTouchStart(event: React.TouchEvent<HTMLElement>) {
    touchStartX.current = event.changedTouches[0]?.clientX ?? null;
  }

  function handleTouchEnd(event: React.TouchEvent<HTMLElement>) {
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
        <section
          className="media-image-viewer"
          aria-label="Image slideshow"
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
        </section>
      ) : null}

      {videos.length > 0 ? (
        <div className="media-video-list">
          {videos.map((media) => {
            const original = assetById.get(media.originalAssetId);
            if (!original || !media.previewAssetId) return null;
            return (
              <article className="media-video-record" key={media.id}>
                {/* biome-ignore lint/a11y/useMediaCaption: No verified caption track exists for uploaded local media yet; do not fabricate captions. */}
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
                <p className="media-caption-status">
                  No caption track is available for this local video yet.
                </p>
              </article>
            );
          })}
        </div>
      ) : null}

      {unavailable.length > 0 ? (
        <div className="media-preview-unavailable" role="status">
          <span aria-hidden="true">ⓘ</span>
          <div>
            <strong>
              {unavailable.length} {unavailable.length === 1 ? "file preview is" : "file previews are"}{" "}
              unavailable
            </strong>
            <p>
              {unavailable.some((media) => media.processingStatus === "failed")
                ? "Attach the same file again below to retry its preview. The original stays preserved and downloadable."
                : "The original file stays preserved in the local files list below and can still be downloaded."}
            </p>
          </div>
        </div>
      ) : null}
    </section>
  );
}
