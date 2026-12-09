const META_URL_MAX_LENGTH = 4_096;
const META_SHORTCODE_PATTERN = /^[A-Za-z0-9_-]{4,64}$/;
const INSTAGRAM_USERNAME_HOSTS = new Set(["instagram.com", "www.instagram.com"]);
const THREADS_USERNAME_HOSTS = new Set([
  "threads.com",
  "www.threads.com",
  "threads.net",
  "www.threads.net",
]);

export type MetaProvider = "instagram" | "threads";
export type MetaContentType = "post" | "reel" | "thread";

export interface MetaPublicPostDescriptor {
  provider: MetaProvider;
  contentType: MetaContentType;
  shortcode: string;
  originalUrl: string;
  canonicalUrl: string;
}

function isSafeHttpUrl(input: string): URL | null {
  if (input.length === 0 || input.length > META_URL_MAX_LENGTH) return null;

  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return null;
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  if (url.username || url.password || url.port) return null;
  return url;
}

/**
 * Recognize only supported public Instagram post/Reel and Threads post/share-link forms.
 * The submitted URL is preserved for provenance; canonical URLs target Meta's current web domains.
 */
export function parseMetaPublicPostUrl(input: unknown): MetaPublicPostDescriptor | null {
  if (typeof input !== "string") return null;
  const url = isSafeHttpUrl(input);
  if (!url) return null;

  const host = url.hostname.toLowerCase();
  const instagram = INSTAGRAM_USERNAME_HOSTS.has(host);
  const threads = THREADS_USERNAME_HOSTS.has(host);
  if (!instagram && !threads) return null;

  if (instagram) {
    const match = /^\/(p|reel)\/([A-Za-z0-9_-]{4,64})\/?$/.exec(url.pathname);
    const route = match?.[1];
    const shortcode = match?.[2];
    if (!route || !shortcode || !META_SHORTCODE_PATTERN.test(shortcode)) return null;

    const contentType = route === "reel" ? "reel" : "post";
    return {
      provider: "instagram",
      contentType,
      shortcode,
      originalUrl: input,
      canonicalUrl: `https://www.instagram.com/${route}/${shortcode}/`,
    };
  }

  const shortLink = /^\/t\/([A-Za-z0-9_-]{4,64})\/?$/.exec(url.pathname);
  if (shortLink?.[1] && META_SHORTCODE_PATTERN.test(shortLink[1])) {
    return {
      provider: "threads",
      contentType: "thread",
      shortcode: shortLink[1],
      originalUrl: input,
      canonicalUrl: `https://www.threads.com/t/${shortLink[1]}/`,
    };
  }

  const postLink = /^\/@([A-Za-z0-9._]{1,30})\/post\/([A-Za-z0-9_-]{4,64})\/?$/.exec(
    url.pathname,
  );
  const username = postLink?.[1];
  const shortcode = postLink?.[2];
  if (!username || !shortcode || !META_SHORTCODE_PATTERN.test(shortcode)) return null;

  return {
    provider: "threads",
    contentType: "thread",
    shortcode,
    originalUrl: input,
    canonicalUrl: `https://www.threads.com/@${username}/post/${shortcode}/`,
  };
}
