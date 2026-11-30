import { describe, expect, it } from "vitest";
import { parseAssetGcCliOptions } from "../src/scripts/asset-gc-options.js";

describe("parseAssetGcCliOptions", () => {
  it("defaults to read-only dry-run mode with bounded limits", () => {
    expect(parseAssetGcCliOptions([])).toEqual({
      mode: "dry-run",
      limit: 1000,
      gracePeriodMs: 7 * 24 * 60 * 60 * 1000,
      maxDurationMs: 60_000,
      lockTimeoutSeconds: 2,
    });
  });

  it("accepts explicit observation mode and equals-style options", () => {
    expect(
      parseAssetGcCliOptions([
        "--mode=observe",
        "--limit=250",
        "--grace-days=14",
        "--max-seconds=90",
        "--lock-timeout-seconds=1.5",
      ]),
    ).toEqual({
      mode: "observe",
      limit: 250,
      gracePeriodMs: 14 * 24 * 60 * 60 * 1000,
      maxDurationMs: 90_000,
      lockTimeoutSeconds: 1.5,
    });
  });

  it("accepts space-separated options", () => {
    expect(parseAssetGcCliOptions(["--mode", "dry-run", "--limit", "10"]).limit).toBe(10);
  });

  it("rejects destructive or unknown flags", () => {
    expect(() => parseAssetGcCliOptions(["--delete"])).toThrow("Unknown option: --delete");
  });

  it("rejects invalid modes, ranges and duplicate flags", () => {
    expect(() => parseAssetGcCliOptions(["--mode", "delete"])).toThrow("--mode must be");
    expect(() => parseAssetGcCliOptions(["--limit", "0"])).toThrow("--limit must be between");
    expect(() => parseAssetGcCliOptions(["--grace-days", "500"])).toThrow("--grace-days must be between");
    expect(() => parseAssetGcCliOptions(["--limit=10", "--limit=20"])).toThrow("Duplicate option");
  });
});
