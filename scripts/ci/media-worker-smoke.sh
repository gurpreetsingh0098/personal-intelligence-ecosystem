#!/usr/bin/env bash
set -euo pipefail

# This smoke test assumes the disposable stack started by the GitHub Actions job.
if [[ "${GITHUB_ACTIONS:-}" != "true" || "${GITHUB_REPOSITORY:-}" != "gurpreetsingh0098/personal-intelligence-ecosystem" ]]; then
  echo "Refusing to run outside the configured GitHub Actions Compose environment." >&2
  exit 2
fi

compose() { docker compose --env-file infra/.env "$@"; }
work_dir="$(mktemp -d)"
cleanup() {
  status=$?
  trap - EXIT
  rm -rf "$work_dir"
  exit "$status"
}
trap cleanup EXIT

base_url="http://127.0.0.1:8080"
# Generate a deterministic, valid PNG on the runner. Keeping the fixture on the
# host avoids relying on docker compose cp from the worker's read-only container.
python3 - "$work_dir/media-smoke.png" <<'PY'
import binascii
import struct
import sys
import zlib


def chunk(kind: bytes, data: bytes) -> bytes:
    payload = kind + data
    return struct.pack(">I", len(data)) + payload + struct.pack(">I", binascii.crc32(payload) & 0xFFFFFFFF)


width = height = 16
row = b"\x00" + bytes((20, 80, 160)) * width
raw = row * height
png = (
    b"\x89PNG\r\n\x1a\n"
    + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0))
    + chunk(b"IDAT", zlib.compress(raw))
    + chunk(b"IEND", b"")
)
with open(sys.argv[1], "wb") as fixture:
    fixture.write(png)
PY

# The media parser must be confined to one internal-only network, have no host
# port publication, and receive the canonical asset volume read-only.
media_container="$(compose ps -q media)"
test -n "$media_container"
# Inspect Docker's structured network map instead of parsing a Go-template
# range. Keep the observed topology in the failure log for actionable diagnosis.
network_json="$(docker inspect --format '{{json .NetworkSettings.Networks}}' "$media_container")"
printf 'Media worker network attachments: %s\n' "$network_json"
network_count="$(jq -er 'length' <<<"$network_json")"
if [[ "$network_count" -ne 1 ]]; then
  echo "Media worker must be attached to exactly one network; found $network_count." >&2
  exit 1
fi
network_name="$(jq -er 'keys[0]' <<<"$network_json")"
network_internal="$(docker network inspect --format '{{.Internal}}' "$network_name")"
if [[ "$network_internal" != "true" ]]; then
  echo "Media worker network must be internal-only." >&2
  exit 1
fi
published_ports="$(docker inspect --format '{{range $port, $bindings := .NetworkSettings.Ports}}{{if $bindings}}{{range $bindings}}{{println $port}}{{end}}{{end}}{{end}}' "$media_container")"
if [[ -n "$published_ports" ]]; then
  echo "Media worker must not publish host ports." >&2
  exit 1
fi
asset_mount_rw="$(docker inspect --format '{{range .Mounts}}{{if eq .Destination "/app/data/assets"}}{{.RW}}{{end}}{{end}}' "$media_container")"
if [[ "$asset_mount_rw" != "false" ]]; then
  echo "Media worker asset volume must be mounted read-only." >&2
  exit 1
fi
if compose exec -T media python -c 'from pathlib import Path; Path("/app/data/assets/.pie-write-probe").write_bytes(b"must fail")' >/dev/null 2>&1; then
  echo "Media worker unexpectedly wrote to the read-only asset volume." >&2
  exit 1
fi

# Exercise the real API -> isolated worker -> derivative asset path with a valid
# generated PNG. A healthy worker alone does not prove media processing works.
capture_payload="$(jq -cn --arg text 'Isolated media worker integration smoke test.' '{text: $text}')"
capture_response="$(curl --fail --silent --show-error -H 'Content-Type: application/json' --data "$capture_payload" "$base_url/api/captures")"
content_id="$(jq -er '.item.id' <<<"$capture_response")"
upload_response="$(curl --fail --silent --show-error \
  -H 'X-File-Name: media-smoke.png' \
  -H 'Content-Type: image/png' \
  --data-binary @"$work_dir/media-smoke.png" \
  "$base_url/api/inbox/$content_id/assets")"
original_id="$(jq -er '.asset.id' <<<"$upload_response")"
original_sha="$(jq -er '.asset.sha256' <<<"$upload_response")"

detail="$(curl --fail --silent --show-error "$base_url/api/inbox/$content_id")"
media_record="$(jq -ce --arg id "$original_id" '.mediaAssets | map(select(.originalAssetId == $id)) | first' <<<"$detail")"
jq -e '.mediaKind == "image" and .processingStatus == "ready" and (.previewAssetId | type == "string")' <<<"$media_record" >/dev/null
preview_id="$(jq -er '.previewAssetId' <<<"$media_record")"

curl --fail --silent --show-error \
  --dump-header "$work_dir/preview.headers" \
  --output "$work_dir/preview.jpg" \
  "$base_url/api/assets/$preview_id/inline"
grep -Eiq '^Content-Type: image/jpeg([;[:space:]]|$)' "$work_dir/preview.headers"
grep -Eiq '^X-Content-Type-Options: nosniff' "$work_dir/preview.headers"
preview_signature="$(od -An -tx1 -N3 "$work_dir/preview.jpg" | tr -d ' \n')"
if [[ "$preview_signature" != "ffd8ff" ]]; then
  echo "The API did not return a valid JPEG derivative." >&2
  exit 1
fi

curl --fail --silent --show-error --output "$work_dir/original.png" "$base_url/api/assets/$original_id/download"
actual_sha="$(sha256sum "$work_dir/original.png" | cut -d ' ' -f 1)"
if [[ "$actual_sha" != "$original_sha" ]]; then
  echo "The original upload changed during media processing." >&2
  exit 1
fi


# Exercise the real video path with a committed, known-good VP9/WebM bitstream.
# This crosses the API upload, isolated FFmpeg worker, derivative publication,
# and bounded byte-range streaming boundary; no subprocesses are mocked.
video_fixture="services/media/tests/fixtures/tiny-vp9.webm"
test -s "$video_fixture"
fixture_sha="$(sha256sum "$video_fixture" | cut -d ' ' -f 1)"
fixture_size="$(wc -c < "$video_fixture" | tr -d ' ')"

video_upload_response="$(curl --fail --silent --show-error \
  -H 'X-File-Name: tiny-vp9.webm' \
  -H 'Content-Type: video/webm' \
  --data-binary @"$video_fixture" \
  "$base_url/api/inbox/$content_id/assets")"
video_asset_id="$(jq -er '.asset.id' <<<"$video_upload_response")"
video_sha="$(jq -er '.asset.sha256' <<<"$video_upload_response")"
if [[ "$video_sha" != "$fixture_sha" ]]; then
  echo "The uploaded video SHA-256 does not match the committed fixture." >&2
  exit 1
fi

detail="$(curl --fail --silent --show-error "$base_url/api/inbox/$content_id")"
video_record="$(jq -ce --arg id "$video_asset_id" '.mediaAssets | map(select(.originalAssetId == $id)) | first' <<<"$detail")"
jq -e '
  .mediaKind == "video" and
  .processingStatus == "ready" and
  .detectedMediaType == "video/webm" and
  .codec == "vp9" and
  .width == 32 and
  .height == 32 and
  .durationMs == 400 and
  (.previewAssetId | type == "string")
' <<<"$video_record" >/dev/null
poster_id="$(jq -er '.previewAssetId' <<<"$video_record")"

curl --fail --silent --show-error \
  --dump-header "$work_dir/video-poster.headers" \
  --output "$work_dir/video-poster.jpg" \
  "$base_url/api/assets/$poster_id/inline"
grep -Eiq '^Content-Type: image/jpeg([;[:space:]]|$)' "$work_dir/video-poster.headers"
grep -Eiq '^X-Content-Type-Options: nosniff' "$work_dir/video-poster.headers"
poster_signature="$(od -An -tx1 -N3 "$work_dir/video-poster.jpg" | tr -d ' \n')"
if [[ "$poster_signature" != "ffd8ff" ]]; then
  echo "The real WebM input did not produce a valid JPEG poster." >&2
  exit 1
fi

curl --fail --silent --show-error \
  --output "$work_dir/original.webm" \
  "$base_url/api/assets/$video_asset_id/download"
actual_video_sha="$(sha256sum "$work_dir/original.webm" | cut -d ' ' -f 1)"
if [[ "$actual_video_sha" != "$fixture_sha" ]]; then
  echo "The original WebM bytes changed during processing." >&2
  exit 1
fi

range_status="$(curl --silent --show-error \
  --output "$work_dir/video-range.bin" \
  --dump-header "$work_dir/video-range.headers" \
  --write-out '%{http_code}' \
  --header 'Range: bytes=0-31' \
  "$base_url/api/assets/$video_asset_id/stream")"
if [[ "$range_status" != "206" ]]; then
  echo "Expected HTTP 206 for the real WebM byte-range request; received $range_status." >&2
  exit 1
fi
grep -Eiq '^Content-Type: video/webm([;[:space:]]|$)' "$work_dir/video-range.headers"
grep -Eiq "^Content-Range: bytes 0-31/$fixture_size([[:space:]]|$)" "$work_dir/video-range.headers"
grep -Eiq '^Content-Length: 32([[:space:]]|$)' "$work_dir/video-range.headers"
grep -Eiq '^Accept-Ranges: bytes' "$work_dir/video-range.headers"
head -c 32 "$video_fixture" > "$work_dir/video-range.expected"
cmp "$work_dir/video-range.expected" "$work_dir/video-range.bin"
if [[ "$(wc -c < "$work_dir/video-range.bin" | tr -d ' ')" != "32" ]]; then
  echo "The video Range response did not contain exactly 32 bytes." >&2
  exit 1
fi

echo "Media worker smoke passed: image and real VP9/WebM derivatives, isolated worker, original SHA-256 preservation, and HTTP Range delivery."
