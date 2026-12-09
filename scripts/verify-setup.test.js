const assert = require("node:assert/strict");
const { test } = require("node:test");
const { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const {
  checkRepositoryPolicy,
  parseEnvFile,
  formatResult,
  runComposeValidation,
  runVerification,
  validateConfiguration,
} = require("./verify-setup.js");

const validValues = {
  APP_BIND_ADDRESS: "127.0.0.1",
  APP_PORT: "8080",
  APP_ORIGIN: "http://127.0.0.1:8080",
  MARIADB_DATABASE: "personal_intelligence",
  MARIADB_USER: "app",
  MARIADB_PASSWORD: "local-app-db-password-2026-strong",
  MARIADB_ROOT_PASSWORD: "local-root-db-password-2026-strong",
};

function makeGitFixture() {
  const root = mkdtempSync(path.join(os.tmpdir(), "pie-setup-policy-"));
  mkdirSync(path.join(root, "infra"));
  writeFileSync(
    path.join(root, ".gitignore"),
    ["infra/.env", ".env", ".env.*", "!infra/.env.example", "!infra/.env.e2e.example", ""].join("\n"),
  );
  writeFileSync(path.join(root, "infra", ".env.example"), "APP_PORT=8080\n");
  writeFileSync(path.join(root, "infra", ".env.e2e.example"), "APP_PORT=8081\n");
  spawnSync("git", ["init", "--quiet"], { cwd: root });
  spawnSync("git", ["add", ".gitignore", "infra/.env.example", "infra/.env.e2e.example"], { cwd: root });
  return root;
}

test("parses Compose-compatible single-line env values and quoted secrets", () => {
  const parsed = parseEnvFile(
    [
      "# comment",
      "APP_PORT=8080",
      'MARIADB_PASSWORD="local password with spaces"',
      "MARIADB_ROOT_PASSWORD='root=value-with-equals'",
    ].join("\n"),
  );

  assert.deepEqual(parsed.errors, []);
  assert.equal(parsed.values.APP_PORT, "8080");
  assert.equal(parsed.values.MARIADB_PASSWORD, "local password with spaces");
  assert.equal(parsed.values.MARIADB_ROOT_PASSWORD, "root=value-with-equals");
});

test("rejects malformed and duplicate environment assignments", () => {
  const parsed = parseEnvFile("APP_PORT=8080\nnot an assignment\nAPP_PORT=8081\n");

  assert.equal(parsed.errors.length, 2);
  assert.match(parsed.errors.join(" "), /line 2/i);
  assert.match(parsed.errors.join(" "), /APP_PORT.*more than once/i);
});

test("rejects an unterminated quoted environment value", () => {
  const parsed = parseEnvFile('MARIADB_PASSWORD="unterminated');

  assert.ok(parsed.errors.some((message) => /MARIADB_PASSWORD.*line 1.*close the quote/i.test(message)));
});

test("rejects the committed example passwords with key-specific safe guidance", () => {
  const result = validateConfiguration({
    ...validValues,
    MARIADB_PASSWORD: "change-this-local-password",
    MARIADB_ROOT_PASSWORD: "change-this-root-password",
  });

  assert.ok(
    result.errors.some(
      (message) => message.includes("MARIADB_PASSWORD") && /example|placeholder/i.test(message),
    ),
  );
  assert.ok(
    result.errors.some(
      (message) => message.includes("MARIADB_ROOT_PASSWORD") && /example|placeholder/i.test(message),
    ),
  );
  assert.equal(result.errors.join(" ").includes("change-this-local-password"), false);
});

test("requires both MariaDB credentials and rejects empty values", () => {
  const result = validateConfiguration({
    ...validValues,
    MARIADB_PASSWORD: "",
    MARIADB_ROOT_PASSWORD: undefined,
  });

  assert.ok(
    result.errors.some((message) => message.includes("MARIADB_PASSWORD") && /required/i.test(message)),
  );
  assert.ok(
    result.errors.some((message) => message.includes("MARIADB_ROOT_PASSWORD") && /required/i.test(message)),
  );
});

test("rejects weak and reused MariaDB credentials", () => {
  const weak = validateConfiguration({
    ...validValues,
    MARIADB_PASSWORD: "short-value-123",
    MARIADB_ROOT_PASSWORD: "local-root-db-password-2026-strong",
  });
  const sequential = validateConfiguration({
    ...validValues,
    MARIADB_PASSWORD: "Abcdefghijklmnopqrstuvwx",
  });
  const reused = validateConfiguration({
    ...validValues,
    MARIADB_PASSWORD: "local-root-db-password-2026-strong",
  });

  assert.ok(weak.errors.some((message) => message.includes("MARIADB_PASSWORD") && /weak/i.test(message)));
  assert.ok(
    sequential.errors.some((message) => message.includes("MARIADB_PASSWORD") && /weak/i.test(message)),
  );
  assert.ok(reused.errors.some((message) => /must be different/i.test(message)));
});

test("accepts strong distinct MariaDB credentials and reports loopback binding", () => {
  const result = validateConfiguration(validValues);

  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.warnings, []);
  assert.equal(result.exposure, "loopback-only (127.0.0.1)");
});

test("rejects invalid ports and mismatched application origin ports", () => {
  const badPort = validateConfiguration({ ...validValues, APP_PORT: "70000" });
  const badOriginPort = validateConfiguration({ ...validValues, APP_PORT: "8081" });

  assert.ok(badPort.errors.some((message) => message.includes("APP_PORT") && /1.*65535/i.test(message)));
  assert.ok(
    badOriginPort.errors.some((message) => /APP_ORIGIN.*APP_PORT|APP_PORT.*APP_ORIGIN/i.test(message)),
  );
});

test("rejects malformed origins, public origins and invalid image references", () => {
  const invalidUrl = validateConfiguration({ ...validValues, APP_ORIGIN: "file:///etc/passwd" });
  const wrongHost = validateConfiguration({ ...validValues, APP_ORIGIN: "http://203.0.113.12:8080" });
  const invalidImage = validateConfiguration({ ...validValues, NODE_IMAGE: "not an image ref" });

  assert.ok(invalidUrl.errors.some((message) => message.includes("APP_ORIGIN")));
  assert.ok(wrongHost.errors.some((message) => message.includes("APP_ORIGIN")));
  assert.ok(invalidImage.errors.some((message) => message.includes("NODE_IMAGE")));
});

test("requires explicit LAN opt-in and reports the unauthenticated exposure warning", () => {
  const withoutOptIn = validateConfiguration({
    ...validValues,
    APP_BIND_ADDRESS: "192.168.1.40",
    APP_ORIGIN: "http://192.168.1.40:8080",
  });
  const withOptIn = validateConfiguration({
    ...validValues,
    APP_BIND_ADDRESS: "192.168.1.40",
    APP_ORIGIN: "http://192.168.1.40:8080",
    PIE_ALLOW_LAN_EXPOSURE: "true",
  });

  assert.ok(withoutOptIn.errors.some((message) => /PIE_ALLOW_LAN_EXPOSURE=true/i.test(message)));
  assert.deepEqual(withOptIn.errors, []);
  assert.ok(withOptIn.warnings.some((message) => /no authentication/i.test(message)));
  assert.equal(withOptIn.exposure, "LAN-bound (192.168.1.40)");
});

test("rejects wildcard and public host bindings even with LAN opt-in", () => {
  const wildcard = validateConfiguration({
    ...validValues,
    APP_BIND_ADDRESS: "0.0.0.0",
    PIE_ALLOW_LAN_EXPOSURE: "true",
  });
  const publicAddress = validateConfiguration({
    ...validValues,
    APP_BIND_ADDRESS: "8.8.8.8",
    APP_ORIGIN: "http://8.8.8.8:8080",
    PIE_ALLOW_LAN_EXPOSURE: "true",
  });

  assert.ok(wildcard.errors.some((message) => /wildcard/i.test(message)));
  assert.ok(publicAddress.errors.some((message) => /public|private LAN/i.test(message)));
});

test("requires local environment variants to be ignored and allows approved tracked examples", () => {
  const root = makeGitFixture();

  try {
    const result = checkRepositoryPolicy(root);
    assert.deepEqual(result.errors, []);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("detects a local environment variant missing from Git ignore rules", () => {
  const root = makeGitFixture();

  try {
    const ignorePath = path.join(root, ".gitignore");
    writeFileSync(ignorePath, readFileSync(ignorePath, "utf8").replace(".env.*\n", ""));
    const result = checkRepositoryPolicy(root);

    assert.ok(
      result.errors.some((message) => message.includes("infra/.env.local") && /not ignored/i.test(message)),
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("detects a tracked local env file without printing its contents", () => {
  const root = makeGitFixture();
  const secret = "never-print-this-local-credential-23456";

  try {
    writeFileSync(path.join(root, "infra", ".env"), `MARIADB_PASSWORD=${secret}\n`);
    spawnSync("git", ["add", "-f", "infra/.env"], { cwd: root });
    const result = checkRepositoryPolicy(root);

    assert.ok(result.errors.some((message) => /infra\/\.env.*tracked|tracked.*infra\/\.env/i.test(message)));
    assert.equal(result.errors.join(" ").includes(secret), false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("runs Compose config in quiet mode only when requested", () => {
  let invocation;
  const result = runComposeValidation({
    envFilePath: "/repo/infra/.env",
    repoRoot: "/repo",
    environment: {
      PATH: "/usr/bin",
      APP_PORT: "9999",
      app_port: "9998",
      MARIADB_PASSWORD: "shell-secret",
    },
    spawnSyncImpl: (command, args, options) => {
      invocation = { command, args, options };
      return { status: 0, error: undefined };
    },
  });

  assert.deepEqual(result.errors, []);
  assert.equal(invocation.command, "docker");
  assert.ok(invocation.args.includes("config"));
  assert.ok(invocation.args.includes("--quiet"));
  assert.equal(invocation.options.stdio, "ignore");
  assert.equal(invocation.options.env.PATH, "/usr/bin");
  assert.equal("APP_PORT" in invocation.options.env, false);
  assert.equal("app_port" in invocation.options.env, false);
  assert.equal("MARIADB_PASSWORD" in invocation.options.env, false);
  assert.equal(
    invocation.args.some((argument) => ["up", "down", "build"].includes(argument)),
    false,
  );
});

test("reports a missing Docker CLI without leaking command output", () => {
  const result = runComposeValidation({
    envFilePath: "/repo/infra/.env",
    repoRoot: "/repo",
    spawnSyncImpl: () => ({ status: null, error: Object.assign(new Error("missing"), { code: "ENOENT" }) }),
  });

  assert.ok(result.errors.some((message) => /Docker.*not found|install Docker/i.test(message)));
});

test("never includes configured credential values in the verification report", () => {
  const root = makeGitFixture();
  const appSecret = "local-app-db-password-2026-strong";
  const rootSecret = "local-root-db-password-2026-strong";

  try {
    writeFileSync(
      path.join(root, "infra", ".env"),
      Object.entries({ ...validValues, MARIADB_PASSWORD: appSecret, MARIADB_ROOT_PASSWORD: rootSecret })
        .map(([key, value]) => `${key}=${value}`)
        .join("\n"),
    );
    const result = runVerification({ repoRoot: root, envFilePath: "infra/.env" });
    const report = formatResult(result, root);

    assert.deepEqual(result.errors, []);
    assert.equal(report.includes(appSecret), false);
    assert.equal(report.includes(rootSecret), false);
    assert.match(report, /No files or credentials were changed/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("the checked-in example fails with safe placeholder remediation", () => {
  const root = makeGitFixture();
  const example = [
    ...Object.entries(validValues).map(([key, value]) => `${key}=${value}`),
    "MARIADB_PASSWORD=change-this-local-password",
    "MARIADB_ROOT_PASSWORD=change-this-root-password",
  ].join("\n");

  try {
    writeFileSync(path.join(root, "infra", ".env.example"), example);
    const result = runVerification({ repoRoot: root, envFilePath: "infra/.env.example" });
    const report = formatResult(result, root);

    assert.ok(
      result.errors.some((message) => message.includes("MARIADB_PASSWORD") && /placeholder/i.test(message)),
    );
    assert.ok(
      result.errors.some(
        (message) => message.includes("MARIADB_ROOT_PASSWORD") && /placeholder/i.test(message),
      ),
    );
    assert.equal(report.includes("change-this-local-password"), false);
    assert.equal(report.includes("change-this-root-password"), false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
