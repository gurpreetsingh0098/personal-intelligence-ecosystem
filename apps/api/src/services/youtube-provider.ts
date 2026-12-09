const YOUTUBE_VIDEO_ID_PATTERN = /^[A-Za-z0-9_-]{11}$/;
const YOUTUBE_SOURCE_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "music.youtube.com",
  "youtu.be",
]);
const YOUTUBE_EMBED_ORIGIN = "https://www.youtube-nocookie.com";

export interface YouTubeVideoDescriptor {
  provider: "youtube";
  videoId: string;
  originalUrl: string;
  canonicalUrl: string;
}

export interface YouTubeEmbedTarget {
  src: string;
  referrerPolicy: "strict-origin-when-cross-origin";
}

/**
 * Recognize public YouTube watch, Shorts and short-link URLs.
 * The original input remains intact for provenance; only the canonical URL is normalized.
 */
export function parseYouTubeUrl(input: unknown): YouTubeVideoDescriptor | null {
  if (typeof input !== "string" || input.length === 0 || input.length > 4096) return null;

  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return null;
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  if (url.username || url.password || url.port) return null;

  const host = url.hostname.toLowerCase();
  if (!YOUTUBE_SOURCE_HOSTS.has(host)) return null;

  let videoId: string | null = null;
  if (host === "youtu.be") {
    const match = /^\/([A-Za-z0-9_-]{11})\/?$/.exec(url.pathname);
    videoId = match?.[1] ?? null;
  } else if (url.pathname === "/watch") {
    const ids = url.searchParams.getAll("v");
    if (ids.length !== 1) return null;
    videoId = ids[0] ?? null;
  } else {
    const match = /^\/shorts\/([A-Za-z0-9_-]{11})\/?$/.exec(url.pathname);
    videoId = match?.[1] ?? null;
  }

  if (!videoId || !YOUTUBE_VIDEO_ID_PATTERN.test(videoId)) return null;

  return {
    provider: "youtube",
    videoId,
    originalUrl: input,
    canonicalUrl: `https://www.youtube.com/watch?v=${videoId}`,
  };
}

/**
 * Build a fixed-origin embed target for a validated YouTube video ID.
 * Callers must create/load the iframe only from an explicit user-activation handler.
 * The player keeps its native controls and default non-autoplay behavior.
 */
export function buildYouTubeEmbedTarget(videoId: string): YouTubeEmbedTarget | null {
  if (!YOUTUBE_VIDEO_ID_PATTERN.test(videoId)) return null;

  const url = new URL(`/embed/${videoId}`, YOUTUBE_EMBED_ORIGIN);
  url.searchParams.set("playsinline", "1");

  return {
    src: url.toString(),
    referrerPolicy: "strict-origin-when-cross-origin",
  };
}
