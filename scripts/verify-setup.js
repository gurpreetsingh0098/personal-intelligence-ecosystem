#!/usr/bin/env node
const fs = require("node:fs");
const net = require("node:net");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { parseArgs, parseEnv } = require("node:util");

const REPO_ROOT = path.resolve(__dirname, "..");
const APPROVED_ENV_EXAMPLES = new Set(["infra/.env.example", "infra/.env.e2e.example"]);
const ENV_ASSIGNMENT = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/;
const DEFAULTS = {
  APP_BIND_ADDRESS: "127.0.0.1",
  APP_PORT: "8080",
  APP_ORIGIN: "http://127.0.0.1:8080",
  APP_IMAGE_TAG: "local",
  MARIADB_DATABASE: "personal_intelligence",
  MARIADB_USER: "app",
  MARIADB_PORT: "3307",
  VALKEY_PORT: "6379",
  OLLAMA_PORT: "11434",
  NODE_IMAGE: "node:24-bookworm-slim",
  NGINX_IMAGE: "nginx:1.31.10-alpine3.24",
  PYTHON_IMAGE: "python:3.13-slim-bookworm",
  MARIADB_IMAGE: "mariadb:11.8.10",
  VALKEY_IMAGE: "valkey/valkey:9.2.1-alpine",
  OLLAMA_IMAGE: "ollama/ollama:0.40.19",
  PIE_ALLOW_LAN_EXPOSURE: "false",
};
const COMPOSE_VARIABLES = new Set([
  ...Object.keys(DEFAULTS),
  "MARIADB_PASSWORD",
  "MARIADB_ROOT_PASSWORD",
  "PROCESSOR_URL",
  "ASSET_MAX_BYTES",
  "MEDIA_MAX_IMAGE_BYTES",
  "MEDIA_MAX_VIDEO_BYTES",
  "MEDIA_MAX_IMAGE_PIXELS",
  "MEDIA_MAX_IMAGE_SIDE",
  "MEDIA_MAX_VIDEO_PIXELS",
  "MEDIA_MAX_VIDEO_SIDE",
  "MEDIA_MAX_VIDEO_DURATION_SECONDS",
  "MEDIA_VIDEO_CODECS",
  "COMPOSE_FILE",
  "COMPOSE_PROJECT_NAME",
  "COMPOSE_PROFILES",
  "COMPOSE_ENV_FILES",
]);
const IMAGE_VARIABLES = [
  "NODE_IMAGE",
  "NGINX_IMAGE",
  "PYTHON_IMAGE",
  "MARIADB_IMAGE",
  "VALKEY_IMAGE",
  "OLLAMA_IMAGE",
];
const PORT_VARIABLES = ["APP_PORT", "MARIADB_PORT", "VALKEY_PORT", "OLLAMA_PORT"];
const PLACEHOLDER_SECRET =
  /^(?:change[-_ ]?this|replace[-_ ]?me|your[-_ ]?(?:password|secret)|example[-_ ]?(?:password|secret)|placeholder|changeme|password|admin|secret)(?:$|[-_0-9])/i;
const IMAGE_REFERENCE =
  /^(?:[a-z0-9]+(?:[.-][a-z0-9]+)*(?::[0-9]+)?\/)?[a-z0-9]+(?:[._-][a-z0-9]+)*(?:\/[a-z0-9]+(?:[._-][a-z0-9]+)*)*(?::[A-Za-z0-9_][A-Za-z0-9_.-]{0,127})?(?:@sha256:[a-f0-9]{64})?$/;

function parseEnvFile(content) {
  const errors = [];
  const seen = new Set();

  for (const [index, line] of content.split(/\r?\n/).entries()) {
    const trimmed = line.trim();
    if (trimmed === "" || trimmed.startsWith("#")) {
      continue;
    }

    const match = line.match(ENV_ASSIGNMENT);
    if (!match) {
      errors.push(`Malformed environment assignment on line ${index + 1}. Use KEY=value on one line.`);
      continue;
    }

    const key = match[1];
    if (seen.has(key)) {
      errors.push(`${key} is defined more than once (line ${index + 1}). Remove the duplicate assignment.`);
    }
    seen.add(key);

    const rawValue = line.slice(match[0].length);
    const value = rawValue.trim();
    if (value.startsWith("'") || value.startsWith('"')) {
      const quote = value[0];
      const closingIndex = quote === '"' ? findClosingDoubleQuote(value) : value.indexOf("'", 1);
      if (
        closingIndex < 0 ||
        value
          .slice(closingIndex + 1)
          .trim()
          .replace(/^#.*$/, "") !== ""
      ) {
        errors.push(
          `Malformed quoted value for ${key} on line ${index + 1}. Keep values on one line and close the quote.`,
        );
      }
    }
  }

  let values = {};
  try {
    values = parseEnv(content);
  } catch {
    errors.push("The environment file could not be parsed. Check its KEY=value syntax and quoting.");
  }

  return { values, errors };
}

function findClosingDoubleQuote(value) {
  for (let index = 1; index < value.length; index += 1) {
    if (value[index] === '"') {
      let precedingBackslashes = 0;
      for (let previous = index - 1; previous >= 0 && value[previous] === "\\"; previous -= 1) {
        precedingBackslashes += 1;
      }
      if (precedingBackslashes % 2 === 0) {
        return index;
      }
    }
  }
  return -1;
}

function parsePort(name, value, errors) {
  if (!/^\d+$/.test(String(value ?? ""))) {
    errors.push(`${name} must be a whole-number TCP port from 1 to 65535.`);
    return null;
  }

  const port = Number(value);
  if (!Number.isSafeInteger(port) || port < 1 || port > 65535) {
    errors.push(`${name} must be a whole-number TCP port from 1 to 65535.`);
    return null;
  }
  return port;
}

function isPrivateIpv4(address) {
  const octets = address.split(".").map(Number);
  return (
    octets[0] === 10 ||
    (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31) ||
    (octets[0] === 192 && octets[1] === 168)
  );
}

function hasObviousSequentialRun(value) {
  const normalized = value.toLowerCase();
  const sequences = ["abcdefghijklmnopqrstuvwxyz", "zyxwvutsrqponmlkjihgfedcba", "0123456789", "9876543210"];
  return sequences.some((sequence) => {
    for (let index = 0; index <= sequence.length - 16; index += 1) {
      if (normalized.includes(sequence.slice(index, index + 16))) {
        return true;
      }
    }
    return false;
  });
}

function validateSecret(name, value, errors, comparisonValues) {
  if (typeof value !== "string" || value.length === 0) {
    errors.push(`${name} is required. Set a unique local credential in the selected environment file.`);
    return;
  }

  if (PLACEHOLDER_SECRET.test(value.trim())) {
    errors.push(`${name} still looks like an example or placeholder. Replace it with a unique random value.`);
    return;
  }

  const hasRepeatedPattern = /(.{1,4})\1{3,}/u.test(value);
  if (value.length < 24 || new Set(value).size < 10 || hasRepeatedPattern || hasObviousSequentialRun(value)) {
    errors.push(`${name} is too weak. Use a randomly generated unique value with at least 24 characters.`);
    return;
  }

  const matchesExistingValue = comparisonValues.some(
    (candidate) =>
      typeof candidate === "string" &&
      candidate.length > 0 &&
      value.toLowerCase() === candidate.toLowerCase(),
  );
  if (matchesExistingValue) {
    errors.push(`${name} must not reuse the database name or username.`);
  }
}

function validateConfiguration(values) {
  const errors = [];
  const warnings = [];
  const config = { ...DEFAULTS, ...values };
  const appPassword = values.MARIADB_PASSWORD;
  const rootPassword = values.MARIADB_ROOT_PASSWORD;

  validateSecret("MARIADB_PASSWORD", appPassword, errors, [config.MARIADB_DATABASE, config.MARIADB_USER]);
  validateSecret("MARIADB_ROOT_PASSWORD", rootPassword, errors, [
    config.MARIADB_DATABASE,
    config.MARIADB_USER,
  ]);
  if (typeof appPassword === "string" && appPassword.length > 0 && appPassword === rootPassword) {
    errors.push("MARIADB_PASSWORD and MARIADB_ROOT_PASSWORD must be different credentials.");
  }

  const ports = {};
  for (const name of PORT_VARIABLES) {
    ports[name] = parsePort(name, config[name], errors);
  }

  if (!/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$/.test(String(config.APP_IMAGE_TAG))) {
    errors.push("APP_IMAGE_TAG must be a valid Docker image tag.");
  }

  for (const name of IMAGE_VARIABLES) {
    const reference = String(config[name] ?? "");
    if (!IMAGE_REFERENCE.test(reference)) {
      errors.push(`${name} must be a valid Docker image reference (repository[:tag][@sha256:digest]).`);
    }
  }

  const bindAddress = String(config.APP_BIND_ADDRESS ?? "");
  const ipVersion = net.isIP(bindAddress);
  let exposure = "unknown";
  let bindIsLoopback = false;
  let bindIsLan = false;

  if (ipVersion !== 4) {
    errors.push("APP_BIND_ADDRESS must be an IPv4 address supported by the current Compose port mapping.");
  } else if (bindAddress === "0.0.0.0") {
    errors.push(
      "APP_BIND_ADDRESS cannot use the wildcard 0.0.0.0. Choose 127.0.0.1 or a private LAN address with explicit opt-in.",
    );
  } else {
    const firstOctet = Number(bindAddress.split(".")[0]);
    bindIsLoopback = firstOctet === 127;
    bindIsLan = !bindIsLoopback && isPrivateIpv4(bindAddress);

    if (bindIsLoopback) {
      exposure = `loopback-only (${bindAddress})`;
    } else if (bindIsLan) {
      exposure = `LAN-bound (${bindAddress})`;
    } else {
      errors.push(
        "APP_BIND_ADDRESS must be loopback or a private LAN IPv4 address. Public host binding is not supported.",
      );
    }
  }

  const lanOptIn = String(config.PIE_ALLOW_LAN_EXPOSURE).toLowerCase();
  if (lanOptIn !== "true" && lanOptIn !== "false") {
    errors.push("PIE_ALLOW_LAN_EXPOSURE must be either true or false.");
  }
  if (bindIsLan && lanOptIn !== "true") {
    errors.push("LAN binding requires the deliberate PIE_ALLOW_LAN_EXPOSURE=true opt-in.");
  } else if (bindIsLan && lanOptIn === "true") {
    warnings.push(
      "LAN exposure is enabled. PIE has no authentication; restrict access to a trusted private network " +
        "and firewall. Public Internet exposure is not supported.",
    );
  }

  const origin = String(config.APP_ORIGIN ?? "");
  try {
    const parsedOrigin = new URL(origin);
    if (parsedOrigin.protocol !== "http:" && parsedOrigin.protocol !== "https:") {
      errors.push("APP_ORIGIN must use http or https.");
    }
    const hasExtraOriginParts =
      parsedOrigin.username ||
      parsedOrigin.password ||
      parsedOrigin.pathname !== "/" ||
      parsedOrigin.search ||
      parsedOrigin.hash;
    if (hasExtraOriginParts) {
      errors.push(
        "APP_ORIGIN must contain only a scheme, host and optional port (no credentials, path, query or fragment).",
      );
    }
    const defaultOriginPort = parsedOrigin.protocol === "https:" ? 443 : 80;
    const effectiveOriginPort = parsedOrigin.port ? Number(parsedOrigin.port) : defaultOriginPort;
    if (ports.APP_PORT !== null && effectiveOriginPort !== ports.APP_PORT) {
      errors.push("APP_ORIGIN port must match APP_PORT.");
    }

    const originHost = parsedOrigin.hostname.toLowerCase();
    const hostMatchesBind =
      originHost === bindAddress.toLowerCase() || (bindAddress === "127.0.0.1" && originHost === "localhost");
    if (!hostMatchesBind) {
      errors.push("APP_ORIGIN host must match APP_BIND_ADDRESS (localhost is also allowed for 127.0.0.1).");
    }
  } catch {
    errors.push("APP_ORIGIN must be a valid absolute HTTP(S) origin.");
  }

  return { errors, warnings, exposure };
}

function checkRepositoryPolicy(repoRoot, spawnSyncImpl = spawnSync) {
  const errors = [];
  const localEnvPaths = [".env", "infra/.env", "infra/.env.local", "infra/.env.e2e"];
  for (const localEnvPath of localEnvPaths) {
    const ignoreResult = spawnSyncImpl("git", ["check-ignore", "--quiet", "--", localEnvPath], {
      cwd: repoRoot,
      encoding: "utf8",
      stdio: "ignore",
      windowsHide: true,
    });

    if (ignoreResult.error?.code === "ENOENT") {
      errors.push("Git is required to verify that local environment files are ignored.");
      return { errors };
    }
    if (ignoreResult.status !== 0) {
      errors.push(
        `${localEnvPath} is not ignored by Git. Add local environment files to .gitignore before storing credentials.`,
      );
    }
  }

  const trackedResult = spawnSyncImpl("git", ["ls-files", "-z"], {
    cwd: repoRoot,
    encoding: "utf8",
    windowsHide: true,
    maxBuffer: 1024 * 1024,
  });
  if (trackedResult.error?.code === "ENOENT") {
    errors.push("Git is required to verify tracked environment files.");
    return { errors };
  }
  if (trackedResult.status !== 0) {
    errors.push("Git could not list tracked files. Run the verifier from a valid repository checkout.");
    return { errors };
  }

  const trackedEnvPaths = String(trackedResult.stdout ?? "")
    .split("\0")
    .filter((entry) => /(^|\/)\.env(?:$|\.)/.test(entry));
  const unexpectedPaths = trackedEnvPaths.filter((entry) => !APPROVED_ENV_EXAMPLES.has(entry));
  if (unexpectedPaths.length > 0) {
    errors.push(
      `Only approved environment examples may be tracked. Unexpected tracked environment files: ${unexpectedPaths.join(", ")}.`,
    );
  }

  return { errors };
}

function sanitizedComposeEnvironment(environment = process.env) {
  const result = { ...environment };
  for (const name of Object.keys(result)) {
    if (COMPOSE_VARIABLES.has(name.toUpperCase())) {
      delete result[name];
    }
  }
  return result;
}

function runComposeValidation({
  envFilePath,
  repoRoot,
  spawnSyncImpl = spawnSync,
  environment = process.env,
}) {
  const result = spawnSyncImpl(
    "docker",
    [
      "compose",
      "--env-file",
      envFilePath,
      "--project-directory",
      repoRoot,
      "--file",
      path.join(repoRoot, "compose.yaml"),
      "config",
      "--quiet",
    ],
    {
      cwd: repoRoot,
      encoding: "utf8",
      env: sanitizedComposeEnvironment(environment),
      stdio: "ignore",
      timeout: 30000,
      windowsHide: true,
    },
  );

  if (result.error?.code === "ENOENT") {
    return {
      errors: [
        "Docker CLI was not found. Install Docker Desktop with Compose v2, or omit --check-compose for static checks only.",
      ],
    };
  }
  if (result.error || result.status !== 0) {
    return {
      errors: [
        "Docker Compose configuration validation failed. Output is suppressed to avoid exposing resolved environment values.",
      ],
    };
  }
  return { errors: [] };
}

function runVerification({
  envFilePath,
  repoRoot = REPO_ROOT,
  checkCompose = false,
  spawnSyncImpl = spawnSync,
  readFileSyncImpl = fs.readFileSync,
} = {}) {
  const selectedEnvFile = path.resolve(repoRoot, envFilePath || "infra/.env");
  let rawEnv;
  try {
    rawEnv = readFileSyncImpl(selectedEnvFile, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") {
      return {
        errors: [
          `Environment file not found: ${path.relative(repoRoot, selectedEnvFile) || selectedEnvFile}. ` +
            "Create it from infra/.env.example, then set unique MariaDB credentials.",
        ],
        warnings: [],
        exposure: "unknown",
      };
    }
    return {
      errors: ["The selected environment file could not be read. Check file permissions and try again."],
      warnings: [],
      exposure: "unknown",
    };
  }

  const parsed = parseEnvFile(rawEnv);
  const configuration = validateConfiguration(parsed.values);
  const repository = checkRepositoryPolicy(repoRoot, spawnSyncImpl);
  const errors = [...parsed.errors, ...configuration.errors, ...repository.errors];
  const warnings = [...configuration.warnings];

  if (checkCompose && errors.length === 0) {
    const compose = runComposeValidation({
      envFilePath: selectedEnvFile,
      repoRoot,
      spawnSyncImpl,
    });
    errors.push(...compose.errors);
  }

  return {
    errors,
    warnings,
    exposure: configuration.exposure,
    envFilePath: selectedEnvFile,
    composeChecked: checkCompose && errors.length === 0,
  };
}

function formatResult(result, repoRoot = REPO_ROOT) {
  const lines = ["PIE local setup verification"];
  if (result.envFilePath) {
    lines.push(`Environment file: ${path.relative(repoRoot, result.envFilePath) || result.envFilePath}`);
  }
  if (result.exposure && result.exposure !== "unknown") {
    lines.push(`Host exposure: ${result.exposure}`);
  }
  if (result.composeChecked) {
    lines.push("Compose configuration: valid (quiet mode)");
  }
  if (result.warnings.length > 0) {
    lines.push("Warnings:", ...result.warnings.map((warning) => `- ${warning}`));
  }
  if (result.errors.length > 0) {
    lines.push("Errors:", ...result.errors.map((error) => `- ${error}`));
  } else {
    lines.push("Result: setup checks passed. No files or credentials were changed.");
  }
  return `${lines.join("\n")}\n`;
}

function main(args = process.argv.slice(2), dependencies = {}) {
  let parsedArgs;
  try {
    parsedArgs = parseArgs({
      args,
      strict: true,
      allowPositionals: false,
      options: {
        "env-file": { type: "string", default: "infra/.env" },
        "check-compose": { type: "boolean", default: false },
        help: { type: "boolean", short: "h", default: false },
      },
    });
  } catch {
    process.stderr.write("Usage: npm run verify:setup -- [--env-file path] [--check-compose] [--help]\n");
    return 2;
  }

  if (parsedArgs.values.help) {
    process.stdout.write(
      [
        "Verify local PIE environment configuration without changing files or starting containers.",
        "",
        "Options:",
        "  --env-file path   Environment file to validate (default: infra/.env)",
        "  --check-compose   Also run docker compose config --quiet; no services are started",
        "  --help            Show this help",
        "",
      ].join("\n"),
    );
    return 0;
  }

  const result = runVerification({
    envFilePath: parsedArgs.values["env-file"],
    checkCompose: parsedArgs.values["check-compose"],
    ...dependencies,
  });
  process.stdout.write(formatResult(result, dependencies.repoRoot || REPO_ROOT));
  return result.errors.length === 0 ? 0 : 1;
}

if (require.main === module) {
  process.exitCode = main();
}

module.exports = {
  checkRepositoryPolicy,
  formatResult,
  main,
  parseEnvFile,
  runComposeValidation,
  runVerification,
  sanitizedComposeEnvironment,
  validateConfiguration,
};
