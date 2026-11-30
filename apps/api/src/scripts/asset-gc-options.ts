export type AssetGcMode = "observe" | "dry-run";

export interface AssetGcCliOptions {
  mode: AssetGcMode;
  limit: number;
  gracePeriodMs: number;
  maxDurationMs: number;
  lockTimeoutSeconds: number;
}

const USAGE =
  "Usage: npm run assets:gc --workspace @pie/api -- [--mode dry-run|observe] [--limit 1-10000] [--grace-days 1-365] [--max-seconds 1-600] [--lock-timeout-seconds 0.1-10]";

function parseInteger(value: string, name: string, minimum: number, maximum: number): number {
  if (!/^\d+$/.test(value)) throw new Error(`${name} must be an integer.`);
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < minimum || parsed > maximum) {
    throw new Error(`${name} must be between ${minimum} and ${maximum}.`);
  }
  return parsed;
}

function parsePositiveNumber(value: string, name: string, minimum: number, maximum: number): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < minimum || parsed > maximum) {
    throw new Error(`${name} must be between ${minimum} and ${maximum}.`);
  }
  return parsed;
}

export function parseAssetGcCliOptions(args: readonly string[]): AssetGcCliOptions {
  const values = new Map<string, string>();
  const allowed = new Set(["--mode", "--limit", "--grace-days", "--max-seconds", "--lock-timeout-seconds"]);

  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];
    if (!argument) continue;
    const separator = argument.indexOf("=");
    const name = separator >= 0 ? argument.slice(0, separator) : argument;
    if (!allowed.has(name)) throw new Error(`Unknown option: ${name}. ${USAGE}`);
    if (values.has(name)) throw new Error(`Duplicate option: ${name}. ${USAGE}`);

    const value = separator >= 0 ? argument.slice(separator + 1) : args[index + 1];
    if (!value || value.startsWith("--")) throw new Error(`Missing value for ${name}. ${USAGE}`);
    if (separator < 0) index += 1;
    values.set(name, value);
  }

  const mode = values.get("--mode") ?? "dry-run";
  if (mode !== "dry-run" && mode !== "observe") {
    throw new Error(`--mode must be "dry-run" or "observe". ${USAGE}`);
  }

  const limit = parseInteger(values.get("--limit") ?? "1000", "--limit", 1, 10_000);
  const graceDays = parseInteger(values.get("--grace-days") ?? "7", "--grace-days", 1, 365);
  const maxSeconds = parseInteger(values.get("--max-seconds") ?? "60", "--max-seconds", 1, 600);
  const lockTimeoutSeconds = parsePositiveNumber(
    values.get("--lock-timeout-seconds") ?? "2",
    "--lock-timeout-seconds",
    0.1,
    10,
  );

  return {
    mode,
    limit,
    gracePeriodMs: graceDays * 24 * 60 * 60 * 1000,
    maxDurationMs: maxSeconds * 1000,
    lockTimeoutSeconds,
  };
}
