import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseMetaPublicPostUrl } from "../src/services/meta-provider.js";

interface MetaUrlFixture {
  supported: Array<{
    name: string;
    input: string;
    provider: "instagram" | "threads";
    contentType: "post" | "reel" | "thread";
    id: string;
  }>;
  rejected: Array<{ name: string; input: unknown }>;
}

const fixtures = JSON.parse(
  readFileSync(new URL("./fixtures/meta-provider-url-cases.json", import.meta.url), "utf8"),
) as MetaUrlFixture;

describe("parseMetaPublicPostUrl", () => {
  for (const fixture of fixtures.supported) {
    it(`recognizes ${fixture.name}`, () => {
      expect(parseMetaPublicPostUrl(fixture.input)).toMatchObject({
        provider: fixture.provider,
        contentType: fixture.contentType,
        shortcode: fixture.id,
        originalUrl: fixture.input,
      });
    });
  }

  for (const fixture of fixtures.rejected) {
    it(`rejects ${fixture.name}`, () => {
      expect(parseMetaPublicPostUrl(fixture.input)).toBeNull();
    });
  }

  it("canonicalizes Instagram and Threads domains while preserving the submitted URL", () => {
    expect(parseMetaPublicPostUrl(" https://threads.net/@threads/post/DWjTI0cgH5O?xmt=share ")).toEqual({
      provider: "threads",
      contentType: "thread",
      shortcode: "DWjTI0cgH5O",
      originalUrl: " https://threads.net/@threads/post/DWjTI0cgH5O?xmt=share ",
      canonicalUrl: "https://www.threads.com/@threads/post/DWjTI0cgH5O/",
    });
    expect(parseMetaPublicPostUrl("http://instagram.com/reel/C9xYz_12345")).toEqual({
      provider: "instagram",
      contentType: "reel",
      shortcode: "C9xYz_12345",
      originalUrl: "http://instagram.com/reel/C9xYz_12345",
      canonicalUrl: "https://www.instagram.com/reel/C9xYz_12345/",
    });
  });
});
