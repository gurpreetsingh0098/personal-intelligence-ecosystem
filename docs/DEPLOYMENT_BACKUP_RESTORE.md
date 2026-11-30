# Deployment backup and restore

The current application stores capture metadata in MariaDB and original uploaded bytes in a separate Docker named volume. Back up and restore them as one logical set:

- MariaDB volume: `personal-intelligence_mariadb_data`
- Asset volume: `personal-intelligence_asset_data`

This operator-run procedure uses MariaDB's bundled `mariadb-dump` utility and a short-lived Alpine container with `tar`. It adds no app dependency or permanent backup service.

Keep a secure copy of `infra/.env` and the deployment's Compose configuration separately. Do not commit the environment file or put it beside an unencrypted backup. Optional Valkey/Ollama volumes are excluded because the app does not yet use them for durable user state.

## Safety

- Stop the API and any other application writer while taking the pair. Do not run migrations or DDL concurrently.
- Store the SQL dump and asset archive from the same run together, outside Docker volumes. Prefer an encrypted disk or NAS; these commands do not encrypt backups.
- Verify checksums and make a separate safety backup before restoring. Restore replaces the configured application database and the contents of the asset volume.
- Ordinary stop/restore uses `docker compose down` without `-v`. Never use `down -v` as a routine operation.
- Restore only backups you trust. SHA-256 detects accidental corruption, not malicious replacement.

## Backup on Windows — PowerShell

Run in the repository root with Docker Desktop and the full Compose stack healthy.

~~~powershell
$ErrorActionPreference = 'Stop'
if (-not (Test-Path 'infra/.env')) { throw 'infra/.env is required.' }
$composeArgs = @('compose', '--env-file', 'infra/.env')
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$backupDir = Join-Path (Get-Location).Path ('backups/' + $stamp)
$assetContainer = 'pie-assets-backup-' + $stamp
New-Item -ItemType Directory -Force -Path $backupDir | Out-Null
$dbContainer = (& docker @composeArgs ps -q mariadb).Trim()
if ($LASTEXITCODE -ne 0 -or -not $dbContainer) { throw 'MariaDB container is not running.' }
$apiContainer = (& docker @composeArgs ps -q api).Trim()
if ($LASTEXITCODE -ne 0 -or -not $apiContainer) { throw 'API container is not running.' }

$apiStopped = $false
try {
  & docker @composeArgs stop api
  if ($LASTEXITCODE -ne 0) { throw 'Could not stop API.' }
  $apiStopped = $true
  & docker @composeArgs exec -T mariadb sh -ec 'mariadb-dump --single-transaction --quick --routines --events --triggers --hex-blob --add-drop-database --user=root --password="$MARIADB_ROOT_PASSWORD" --databases "$MARIADB_DATABASE" > /tmp/pie-backup.sql'
  if ($LASTEXITCODE -ne 0) { throw 'MariaDB dump failed.' }
  & docker cp ($dbContainer + ':/tmp/pie-backup.sql') (Join-Path $backupDir 'database.sql')
  if ($LASTEXITCODE -ne 0) { throw 'Could not copy database dump.' }
  & docker @composeArgs exec -T mariadb rm -f /tmp/pie-backup.sql
  if ($LASTEXITCODE -ne 0) { throw 'Could not remove temporary SQL dump.' }

  & docker run --name $assetContainer --mount 'type=volume,source=personal-intelligence_asset_data,target=/source,readonly' alpine:3.22 sh -ec 'tar -czf /tmp/assets.tar.gz -C /source .'
  if ($LASTEXITCODE -ne 0) { throw 'Asset archive creation failed.' }
  & docker cp ($assetContainer + ':/tmp/assets.tar.gz') (Join-Path $backupDir 'assets.tar.gz')
  if ($LASTEXITCODE -ne 0) { throw 'Could not copy asset archive.' }

  $dbHash = (Get-FileHash (Join-Path $backupDir 'database.sql') -Algorithm SHA256).Hash
  $assetHash = (Get-FileHash (Join-Path $backupDir 'assets.tar.gz') -Algorithm SHA256).Hash
  @("$dbHash  database.sql", "$assetHash  assets.tar.gz") |
    Set-Content -Path (Join-Path $backupDir 'SHA256SUMS') -Encoding ascii
}
finally {
  & docker rm -f $assetContainer 2>$null | Out-Null
  if ($apiStopped) {
    & docker @composeArgs start api
    if ($LASTEXITCODE -ne 0) { Write-Warning 'Backup finished with an API restart failure. Start the API manually.' }
  }
}
Write-Host "Backup created at: $backupDir"
~~~

The API is restarted by the PowerShell `finally` block even when a backup command fails. Confirm that the two data files and `SHA256SUMS` exist before copying the backup off the machine.

## Backup on Linux / NAS — Bash

Run from the repository root.

~~~bash
set -euo pipefail
test -f infra/.env
compose() { docker compose --env-file infra/.env "$@"; }
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
backup_dir="backups/$stamp"
asset_container="pie-assets-backup-$$"
mkdir -p "$backup_dir"
db_container="$(compose ps -q mariadb)"
api_container="$(compose ps -q api)"
test -n "$db_container" && test -n "$api_container"

api_stopped=0
cleanup() {
  status=$?
  trap - EXIT
  docker rm -f "$asset_container" >/dev/null 2>&1 || true
  if [ "$api_stopped" -eq 1 ]; then compose start api >/dev/null || true; fi
  exit "$status"
}
trap cleanup EXIT
compose stop api
api_stopped=1
compose exec -T mariadb sh -ec 'mariadb-dump --single-transaction --quick --routines --events --triggers --hex-blob --add-drop-database --user=root --password="$MARIADB_ROOT_PASSWORD" --databases "$MARIADB_DATABASE" > /tmp/pie-backup.sql'
docker cp "$db_container:/tmp/pie-backup.sql" "$backup_dir/database.sql"
compose exec -T mariadb rm -f /tmp/pie-backup.sql
docker run --name "$asset_container" --mount type=volume,source=personal-intelligence_asset_data,target=/source,readonly alpine:3.22 sh -ec 'tar -czf /tmp/assets.tar.gz -C /source .'
docker cp "$asset_container:/tmp/assets.tar.gz" "$backup_dir/assets.tar.gz"
docker rm "$asset_container" >/dev/null
(cd "$backup_dir" && sha256sum database.sql assets.tar.gz > SHA256SUMS)
compose start api
api_stopped=0
trap - EXIT
echo "Backup created at: $backup_dir"
~~~

## Restore on Windows — PowerShell

Replace the sample timestamp with the folder created by the backup command. This operation overwrites the configured application database and asset-volume contents.

~~~powershell
$ErrorActionPreference = 'Stop'
$backupDir = (Resolve-Path '.\backups\YYYYMMDD-HHMMSS').Path
$composeArgs = @('compose', '--env-file', 'infra/.env')
$hashLines = @(Get-Content (Join-Path $backupDir 'SHA256SUMS'))
if ($hashLines.Count -lt 2) { throw 'SHA256SUMS is missing or incomplete.' }
if ((Get-FileHash (Join-Path $backupDir 'database.sql') -Algorithm SHA256).Hash -ine (($hashLines[0] -split '\s+')[0])) { throw 'Database checksum mismatch.' }
if ((Get-FileHash (Join-Path $backupDir 'assets.tar.gz') -Algorithm SHA256).Hash -ine (($hashLines[1] -split '\s+')[0])) { throw 'Asset archive checksum mismatch.' }

& docker @composeArgs down
if ($LASTEXITCODE -ne 0) { throw 'Could not stop Compose stack.' }
& docker @composeArgs up -d --wait mariadb
if ($LASTEXITCODE -ne 0) { throw 'MariaDB did not become healthy.' }
$dbContainer = (& docker @composeArgs ps -q mariadb).Trim()
if ($LASTEXITCODE -ne 0 -or -not $dbContainer) { throw 'MariaDB container not found.' }
& docker cp (Join-Path $backupDir 'database.sql') ($dbContainer + ':/tmp/pie-restore.sql')
if ($LASTEXITCODE -ne 0) { throw 'Could not copy SQL dump into MariaDB.' }
& docker @composeArgs exec -T mariadb sh -ec 'mariadb --user=root --password="$MARIADB_ROOT_PASSWORD" < /tmp/pie-restore.sql && rm -f /tmp/pie-restore.sql'
if ($LASTEXITCODE -ne 0) { throw 'Database restore failed.' }

& docker volume create personal-intelligence_asset_data | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Could not create or inspect asset volume.' }
$restoreContainer = 'pie-assets-restore-' + [guid]::NewGuid().ToString('N')
& docker run --detach --name $restoreContainer --mount 'type=volume,source=personal-intelligence_asset_data,target=/destination' alpine:3.22 sleep 600 | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Could not mount asset volume.' }
try {
  & docker cp (Join-Path $backupDir 'assets.tar.gz') ($restoreContainer + ':/tmp/assets.tar.gz')
  if ($LASTEXITCODE -ne 0) { throw 'Could not copy asset archive into helper container.' }
  $restoreCommand = @'
set -e
tar -tzf /tmp/assets.tar.gz >/dev/null
for entry in /destination/* /destination/.[!.]* /destination/..?*; do
  [ -e "$entry" ] || [ -L "$entry" ] || continue
  rm -rf -- "$entry"
done
tar -xzf /tmp/assets.tar.gz -C /destination
'@
  & docker exec $restoreContainer sh -ec $restoreCommand
  if ($LASTEXITCODE -ne 0) { throw 'Asset-volume restore failed.' }
}
finally {
  & docker rm -f $restoreContainer 2>$null | Out-Null
}
& docker @composeArgs up -d --wait
if ($LASTEXITCODE -ne 0) { throw 'Application did not become healthy after restore.' }
Write-Host 'Restore completed. Open the app, download a restored file and run Verify.'
~~~

## Restore on Linux / NAS — Bash

Replace the example directory before running. The procedure validates checksums, imports the dump and replaces the files inside the asset volume.

~~~bash
set -euo pipefail
test -f infra/.env
backup_dir="backups/YYYYMMDDTHHMMSSZ"
test -d "$backup_dir"
backup_dir="$(cd "$backup_dir" && pwd)"
(cd "$backup_dir" && sha256sum --check SHA256SUMS)
compose() { docker compose --env-file infra/.env "$@"; }

compose down
compose up -d --wait mariadb
db_container="$(compose ps -q mariadb)"
test -n "$db_container"
docker cp "$backup_dir/database.sql" "$db_container:/tmp/pie-restore.sql"
compose exec -T mariadb sh -ec 'mariadb --user=root --password="$MARIADB_ROOT_PASSWORD" < /tmp/pie-restore.sql && rm -f /tmp/pie-restore.sql'

docker volume create personal-intelligence_asset_data >/dev/null
restore_container="pie-assets-restore-$$"
docker run --detach --name "$restore_container" --mount type=volume,source=personal-intelligence_asset_data,target=/destination alpine:3.22 sleep 600 >/dev/null
cleanup_restore() { docker rm -f "$restore_container" >/dev/null 2>&1 || true; }
trap cleanup_restore EXIT
docker cp "$backup_dir/assets.tar.gz" "$restore_container:/tmp/assets.tar.gz"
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
trap - EXIT
compose up -d --wait
echo "Restore completed. Open the app, download a restored file and run Verify."
~~~

The SQL dump includes drop/create database statements and overwrites the configured application database. The asset restore validates that the archive can be listed before clearing the volume contents.

## Validation and limitations

The Compose CI job runs a disposable end-to-end restore test: it creates a capture and uploads a text asset, backs up MariaDB and the asset volume, removes only disposable CI volumes, restores both, verifies the asset metadata and checksum, then downloads the asset and compares its original bytes.

Manual Windows Docker Desktop testing reported on 2026-11-30 confirmed that a TXT asset survived an API-container restart and full container removal/recreation. That verifies container-lifecycle persistence, not a restore drill. Target NAS restore, host reboot, process-crash recovery, automated scheduling, retention, encryption and off-site backup remain separate work.

This procedure covers only the MariaDB application database and primary asset volume. Add optional volumes before Valkey or Ollama becomes a source of durable application state.
