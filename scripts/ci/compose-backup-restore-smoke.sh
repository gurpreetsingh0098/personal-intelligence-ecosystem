#!/usr/bin/env bash
set -euo pipefail

# Destructive by design: restricted to GitHub Actions' disposable Compose environment.
if [[ "${GITHUB_ACTIONS:-}" != "true" || "${GITHUB_REPOSITORY:-}" != "gurpreetsingh0098/personal-intelligence-ecosystem" ]]; then
  echo "Refusing to run outside this repository\x27s GitHub Actions workflow; this test deletes Compose volumes." >&2
  exit 2
fi

compose() { docker compose --env-file infra/.env "$@"; }
work_dir="$(mktemp -d)"
backup_container="pie-assets-backup-ci-$$"
restore_container="pie-assets-restore-ci-$$"
api_stopped=0

cleanup() {
  status=$?
  trap - EXIT
  docker rm -f "$backup_container" "$restore_container" >/dev/null 2>&1 || true
  rm -rf "$work_dir"
  if [[ "$api_stopped" == "1" ]]; then compose start api >/dev/null 2>&1 || true; fi
  exit "$status"
}
trap cleanup EXIT

base_url="http://127.0.0.1:8080"
curl --fail --silent --show-error "$base_url/health/ready" >/dev/null
printf '%s\n' 'Personal Intelligence Ecosystem backup/restore sentinel.' > "$work_dir/sentinel.txt"

capture_payload="$(jq -cn --arg text 'Backup restore integration sentinel.' '{text: $text}')"
capture_response="$(curl --fail --silent --show-error -H 'Content-Type: application/json' --data "$capture_payload" "$base_url/api/captures")"
content_id="$(jq -er '.item.id' <<<"$capture_response")"
upload_response="$(curl --fail --silent --show-error \
  -H 'X-File-Name: backup-restore-smoke.txt' \
  -H 'Content-Type: text/plain' \
  --data-binary @"$work_dir/sentinel.txt" \
  "$base_url/api/inbox/$content_id/assets")"
asset_id="$(jq -er '.asset.id' <<<"$upload_response")"
asset_sha="$(jq -er '.asset.sha256' <<<"$upload_response")"

# Stop app writes so the database and asset snapshots describe the same state.
compose stop api
api_stopped=1
db_container="$(compose ps -q mariadb)"
test -n "$db_container"
compose exec -T mariadb sh -ec 'mariadb-dump --single-transaction --quick --routines --events --triggers --hex-blob --add-drop-database --user=root --password="$MARIADB_ROOT_PASSWORD" --databases "$MARIADB_DATABASE" > /tmp/pie-backup.sql'
docker cp "$db_container:/tmp/pie-backup.sql" "$work_dir/database.sql"
compose exec -T mariadb rm -f /tmp/pie-backup.sql

docker run --name "$backup_container" \
  --mount type=volume,source=personal-intelligence_asset_data,target=/source,readonly \
  alpine:3.22 sh -ec 'tar -czf /tmp/assets.tar.gz -C /source .'
docker cp "$backup_container:/tmp/assets.tar.gz" "$work_dir/assets.tar.gz"
docker rm "$backup_container" >/dev/null
test -s "$work_dir/database.sql"
test -s "$work_dir/assets.tar.gz"
sha256sum "$work_dir/database.sql" "$work_dir/assets.tar.gz"

# Resume app before the deliberately destructive CI-only volume reset.
compose start api
api_stopped=0
compose down --volumes --remove-orphans

compose up --detach --wait --wait-timeout 120 mariadb
db_container="$(compose ps -q mariadb)"
test -n "$db_container"
docker cp "$work_dir/database.sql" "$db_container:/tmp/pie-restore.sql"
compose exec -T mariadb sh -ec 'mariadb --user=root --password="$MARIADB_ROOT_PASSWORD" < /tmp/pie-restore.sql && rm -f /tmp/pie-restore.sql'

docker volume create personal-intelligence_asset_data >/dev/null
docker run --detach --name "$restore_container" \
  --mount type=volume,source=personal-intelligence_asset_data,target=/destination \
  alpine:3.22 sleep 600 >/dev/null
docker cp "$work_dir/assets.tar.gz" "$restore_container:/tmp/assets.tar.gz"
docker exec "$restore_container" sh -ec '
  set -e
  tar -tzf /tmp/assets.tar.gz >/dev/null
  for entry in /destination/* /destination/.[!.]* /destination/..?*; do
    [ -e "$entry" ] || [ -L "$entry" ] || continue
    rm -rf -- "$entry"
  done
  tar -xzf /tmp/assets.tar.gz -C /destination
'
docker rm -f "$restore_container" >/dev/null

compose up --detach --wait --wait-timeout 180
curl --fail --silent --show-error "$base_url/health/ready" >/dev/null
detail="$(curl --fail --silent --show-error "$base_url/api/inbox/$content_id")"
jq -e --arg id "$asset_id" --arg sha "$asset_sha" '.assets | any(.id == $id and .sha256 == $sha)' <<<"$detail" >/dev/null
verification="$(curl --fail --silent --show-error -X POST "$base_url/api/assets/$asset_id/verify")"
jq -e '.valid == true' <<<"$verification" >/dev/null
curl --fail --silent --show-error "$base_url/api/assets/$asset_id/download" --output "$work_dir/restored.txt"
cmp "$work_dir/sentinel.txt" "$work_dir/restored.txt"
echo "Paired backup/restore passed: metadata, asset verification and byte-for-byte download."
