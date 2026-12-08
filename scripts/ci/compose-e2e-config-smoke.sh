#!/usr/bin/env bash
set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$repo_root"

tmp_dir="$(mktemp -d)"
trap 'rm -rf "$tmp_dir"' EXIT

e2e_prefix="pie-e2e-config-check"
E2E_VOLUME_PREFIX="$e2e_prefix" docker compose \
  --project-name "$e2e_prefix" \
  --env-file infra/.env.e2e.example \
  --file compose.yaml \
  --file compose.e2e.yaml \
  config --format json > "$tmp_dir/e2e-compose.json"

jq -e --arg prefix "$e2e_prefix" '
  .volumes.mariadb_data.name == ($prefix + "_mariadb_data")
  and .volumes.asset_data.name == ($prefix + "_asset_data")
  and (
    [.services.web.ports[]?
      | select(.host_ip == "127.0.0.1" and .published == "8081" and .target == 8080)]
    | length == 1
  )
' "$tmp_dir/e2e-compose.json" > /dev/null

docker compose \
  --project-name personal-intelligence \
  --env-file infra/.env.example \
  --file compose.yaml \
  config --format json > "$tmp_dir/normal-compose.json"

jq -e '
  .volumes.mariadb_data.name == "personal-intelligence_mariadb_data"
  and .volumes.asset_data.name == "personal-intelligence_asset_data"
' "$tmp_dir/normal-compose.json" > /dev/null

if jq -e --arg prefix "$e2e_prefix" '
  .volumes.mariadb_data.name == ($prefix + "_mariadb_data")
  or .volumes.asset_data.name == ($prefix + "_asset_data")
' "$tmp_dir/normal-compose.json" > /dev/null; then
  echo "::error::Normal Compose configuration unexpectedly references E2E volumes."
  exit 1
fi

echo "PASS: E2E Compose uses isolated MariaDB/asset volumes and loopback port 8081."
echo "PASS: normal Compose retains personal-intelligence persistent volume names."
