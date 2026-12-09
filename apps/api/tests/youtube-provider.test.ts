import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildYouTubeEmbedTarget, parseYouTubeUrl } from "../src/services/youtube-provider.js";

interface YouTubeUrlFixture {
  supported: Array<{ name: string; input: string; videoId: string }>;
  rejected: Array<{ name: string; input: unknown }>;
}

const fixtures = JSON.parse(
  readFileSync(new URL("./fixtures/youtube-url-cases.json", import.meta.url), "utf8"),
) as YouTubeUrlFixture;

describe("parseYouTubeUrl", () => {
  for (const fixture of fixtures.supported) {
    it(`recognizes ${fixture.name}`, () => {
      const descriptor = parseYouTubeUrl(fixture.input);

      expect(descriptor).toMatchObject({
        provider: "youtube",
        videoId: fixture.videoId,
        originalUrl: fixture.input,
        canonicalUrl: `https://www.youtube.com/watch?v=${fixture.videoId}`,
      });
    });
  }

  for (const fixture of fixtures.rejected) {
    it(`rejects ${fixture.name}`, () => {
      expect(parseYouTubeUrl(fixture.input)).toBeNull();
    });
  }

  it("preserves the exact submitted URL while producing a stable canonical URL", () => {
    const input = " https://youtu.be/dQw4w9WgXcQ?si=shared&t=20 ";
    expect(parseYouTubeUrl(input)).toEqual({
      provider: "youtube",
      videoId: "dQw4w9WgXcQ",
      originalUrl: input,
      canonicalUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    });
  });
});

describe("buildYouTubeEmbedTarget", () => {
  it("targets the official privacy-enhanced player and preserves native playback defaults", () => {
    const target = buildYouTubeEmbedTarget("dQw4w9WgXcQ");

    expect(target).toEqual({
      src: "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?playsinline=1",
      referrerPolicy: "strict-origin-when-cross-origin",
    });

    const parsed = new URL(target?.src ?? "");
    expect(parsed.origin).toBe("https://www.youtube-nocookie.com");
    expect(parsed.pathname).toBe("/embed/dQw4w9WgXcQ");
    expect(parsed.searchParams.get("playsinline")).toBe("1");
    expect(parsed.searchParams.has("autoplay")).toBe(false);
    expect(parsed.searchParams.has("controls")).toBe(false);
  });

  it("does not build player targets from malformed IDs", () => {
    for (const invalidId of ["short", "dQw4w9WgXcQ/extra", "dQw4w9WgXc!", ""]) {
      expect(buildYouTubeEmbedTarget(invalidId)).toBeNull();
    }
  });
});
