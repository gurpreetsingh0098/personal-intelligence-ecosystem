import base64
import hashlib
import io
import json
import subprocess
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from pie_media import pipeline
from pie_media.main import app

client = TestClient(app)


def write_asset(root: Path, content: bytes) -> tuple[str, Path]:
    digest = hashlib.sha256(content).hexdigest()
    storage_key = f"sha256/{digest[:2]}/{digest}"
    target = root / "objects" / "sha256" / digest[:2] / digest
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(content)
    return storage_key, target


def image_bytes(width: int = 24, height: int = 18, image_format: str = "PNG") -> bytes:
    output = io.BytesIO()
    Image.new("RGB", (width, height), (12, 80, 160)).save(output, format=image_format)
    return output.getvalue()


def mp4_fixture() -> bytes:
    return bytes([0, 0, 0, 24]) + b"ftypisom" + b"bounded video fixture"


def stub_video_worker(
    monkeypatch: pytest.MonkeyPatch,
    *,
    duration: str = "2.0",
    codec: str = "h264",
    width: int = 320,
    height: int = 240,
    poster: bytes | None = None,
) -> list[str]:
    commands: list[str] = []
    poster_bytes = poster if poster is not None else image_bytes(8, 8, "JPEG")

    def run_media_command(arguments: list[str], descriptor: int, timeout: int):
        commands.append(arguments[0])
        if arguments[0] == "ffprobe":
            return subprocess.CompletedProcess(
                arguments,
                0,
                json.dumps(
                    {
                        "format": {
                            "format_name": "mov",
                            "duration": duration,
                            "tags": {"major_brand": "isom"},
                        },
                        "streams": [
                            {
                                "codec_type": "video",
                                "codec_name": codec,
                                "width": width,
                                "height": height,
                                "duration": duration,
                            }
                        ],
                    }
                ),
                "",
            )
        Path(arguments[-1]).write_bytes(poster_bytes)
        return subprocess.CompletedProcess(arguments, 0, "", "")

    monkeypatch.setattr(pipeline, "_run_media_command", run_media_command)
    return commands


def test_media_limits_support_operator_overrides_within_hard_safety_ceilings() -> None:
    limits = pipeline.load_media_limits(
        {
            "MEDIA_MAX_IMAGE_BYTES": str(4 * 1024 * 1024),
            "MEDIA_MAX_VIDEO_BYTES": str(128 * 1024 * 1024),
            "MEDIA_MAX_IMAGE_PIXELS": "1000000",
            "MEDIA_MAX_IMAGE_SIDE": "4096",
            "MEDIA_MAX_VIDEO_PIXELS": "2073600",
            "MEDIA_MAX_VIDEO_SIDE": "1920",
            "MEDIA_MAX_VIDEO_DURATION_SECONDS": "600",
            "MEDIA_VIDEO_CODECS": " H264, vp9 ",
        }
    )

    assert limits.max_image_bytes == 4 * 1024 * 1024
    assert limits.max_video_bytes == 128 * 1024 * 1024
    assert limits.max_image_pixels == 1_000_000
    assert limits.max_image_side == 4_096
    assert limits.max_video_pixels == 2_073_600
    assert limits.max_video_side == 1_920
    assert limits.max_video_duration_seconds == 600
    assert limits.video_codecs == frozenset({"h264", "vp9"})


def test_media_limits_keep_safe_defaults_and_reject_invalid_overrides() -> None:
    defaults = pipeline.load_media_limits({})
    assert defaults.max_image_bytes == 50 * 1024 * 1024
    assert defaults.max_video_bytes == 512 * 1024 * 1024
    assert defaults.video_codecs == frozenset({"h264", "vp8", "vp9", "av1"})

    invalid_overrides = [
        {"MEDIA_MAX_IMAGE_BYTES": "0"},
        {"MEDIA_MAX_VIDEO_DURATION_SECONDS": "3601"},
        {"MEDIA_MAX_VIDEO_PIXELS": "not-a-number"},
        {"MEDIA_VIDEO_CODECS": "h264,hevc"},
        {"MEDIA_VIDEO_CODECS": ""},
    ]
    for override in invalid_overrides:
        with pytest.raises(ValueError):
            pipeline.load_media_limits(override)


def test_rejects_asset_bytes_that_do_not_match_the_content_addressed_key(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(pipeline, "ASSET_STORAGE_ROOT", tmp_path)
    original = image_bytes()
    storage_key, path = write_asset(tmp_path, original)
    replacement_output = io.BytesIO()
    Image.new("RGB", (24, 18), (200, 30, 50)).save(replacement_output, format="PNG")
    replacement = replacement_output.getvalue()
    assert len(replacement) == len(original)
    path.write_bytes(replacement)

    response = client.post(
        "/media/process", json={"storageKey": storage_key, "byteSize": len(original)}
    )

    assert response.status_code == 422


def test_png_creates_bounded_jpeg_preview_and_preserves_original(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(pipeline, "ASSET_STORAGE_ROOT", tmp_path)
    original = image_bytes()
    storage_key, path = write_asset(tmp_path, original)
    response = client.post(
        "/media/process", json={"storageKey": storage_key, "byteSize": len(original)}
    )

    assert response.status_code == 200
    result = response.json()
    assert result["mediaKind"] == "image"
    assert result["detectedMediaType"] == "image/png"
    assert result["derivativeRole"] == "thumbnail"
    preview = base64.b64decode(result["derivativeBase64"], validate=True)
    assert preview.startswith(b"\xff\xd8\xff")
    assert len(preview) <= pipeline.MAX_DERIVATIVE_BYTES
    with Image.open(io.BytesIO(preview)) as decoded:
        assert decoded.format == "JPEG"
        assert decoded.size == (24, 18)
    assert path.read_bytes() == original
    assert hashlib.sha256(path.read_bytes()).hexdigest() == storage_key.rsplit("/", 1)[1]


def test_webp_and_jpeg_are_recognized_from_their_file_signatures(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(pipeline, "ASSET_STORAGE_ROOT", tmp_path)
    for image_format, expected_mime in [("WEBP", "image/webp"), ("JPEG", "image/jpeg")]:
        original = image_bytes(image_format=image_format)
        storage_key, _ = write_asset(tmp_path, original)
        response = client.post(
            "/media/process", json={"storageKey": storage_key, "byteSize": len(original)}
        )
        assert response.status_code == 200
        assert response.json()["detectedMediaType"] == expected_mime


def test_rejects_corrupt_image_even_when_its_signature_looks_valid(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(pipeline, "ASSET_STORAGE_ROOT", tmp_path)
    original = b"\x89PNG\r\n\x1a\n" + b"not a png"
    storage_key, _ = write_asset(tmp_path, original)
    response = client.post(
        "/media/process", json={"storageKey": storage_key, "byteSize": len(original)}
    )
    assert response.status_code == 422


def test_rejects_unrecognized_files_without_exposing_them_inline(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(pipeline, "ASSET_STORAGE_ROOT", tmp_path)
    original = b"not an image, video or supported media file"
    storage_key, _ = write_asset(tmp_path, original)
    response = client.post(
        "/media/process", json={"storageKey": storage_key, "byteSize": len(original)}
    )
    assert response.status_code == 415


def test_rejects_pixel_bomb_before_thumbnail_generation(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(pipeline, "ASSET_STORAGE_ROOT", tmp_path)
    monkeypatch.setattr(pipeline, "MAX_IMAGE_PIXELS", 100)
    original = image_bytes(20, 20)
    storage_key, _ = write_asset(tmp_path, original)
    response = client.post(
        "/media/process", json={"storageKey": storage_key, "byteSize": len(original)}
    )
    assert response.status_code == 413


def test_rejects_storage_key_traversal(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(pipeline, "ASSET_STORAGE_ROOT", tmp_path)
    response = client.post(
        "/media/process",
        json={"storageKey": "sha256/../" + "a" * 64, "byteSize": 100},
    )
    assert response.status_code == 422


def test_rejects_stored_size_mismatch(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(pipeline, "ASSET_STORAGE_ROOT", tmp_path)
    original = image_bytes()
    storage_key, _ = write_asset(tmp_path, original)
    response = client.post(
        "/media/process", json={"storageKey": storage_key, "byteSize": len(original) + 1}
    )
    assert response.status_code == 422


def test_rejects_image_byte_limit(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(pipeline, "ASSET_STORAGE_ROOT", tmp_path)
    monkeypatch.setattr(pipeline, "MAX_IMAGE_BYTES", 2)
    original = image_bytes()
    storage_key, _ = write_asset(tmp_path, original)
    response = client.post(
        "/media/process", json={"storageKey": storage_key, "byteSize": len(original)}
    )
    assert response.status_code == 413


def test_video_poster_metadata_is_stripped_and_original_bytes_are_preserved(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(pipeline, "ASSET_STORAGE_ROOT", tmp_path)
    original = bytes([0, 0, 0, 24]) + b"ftypisom" + b"bounded video fixture"
    storage_key, original_path = write_asset(tmp_path, original)

    exif = Image.Exif()
    exif[270] = "private source metadata"
    poster_output = io.BytesIO()
    Image.new("RGB", (8, 8), (25, 90, 150)).save(poster_output, format="JPEG", exif=exif)
    source_poster = poster_output.getvalue()

    def run_media_command(arguments: list[str], descriptor: int, timeout: int):
        if arguments[0] == "ffprobe":
            return subprocess.CompletedProcess(
                arguments,
                0,
                json.dumps(
                    {
                        "format": {
                            "format_name": "mov",
                            "duration": "2.0",
                            "tags": {"major_brand": "isom"},
                        },
                        "streams": [
                            {
                                "codec_type": "video",
                                "codec_name": "h264",
                                "width": 320,
                                "height": 240,
                                "duration": "2.0",
                            }
                        ],
                    }
                ),
                "",
            )
        Path(arguments[-1]).write_bytes(source_poster)
        return subprocess.CompletedProcess(arguments, 0, "", "")

    monkeypatch.setattr(pipeline, "_run_media_command", run_media_command)
    response = client.post(
        "/media/process", json={"storageKey": storage_key, "byteSize": len(original)}
    )

    assert response.status_code == 200
    result = response.json()
    assert result["mediaKind"] == "video"
    assert result["detectedMediaType"] == "video/mp4"
    preview = base64.b64decode(result["derivativeBase64"], validate=True)
    with Image.open(io.BytesIO(preview)) as decoded:
        assert decoded.format == "JPEG"
        assert decoded.getexif() == {}
        assert decoded.size == (8, 8)
    assert original_path.read_bytes() == original
    assert hashlib.sha256(original_path.read_bytes()).hexdigest() == storage_key.rsplit("/", 1)[1]


def test_rejects_video_byte_limit_before_probing(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(pipeline, "ASSET_STORAGE_ROOT", tmp_path)
    monkeypatch.setattr(pipeline, "MAX_VIDEO_BYTES", 2)
    original = mp4_fixture()
    storage_key, path = write_asset(tmp_path, original)
    response = client.post(
        "/media/process", json={"storageKey": storage_key, "byteSize": len(original)}
    )

    assert response.status_code == 413
    assert path.read_bytes() == original


def test_rejects_video_duration_over_limit_before_poster_generation(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(pipeline, "ASSET_STORAGE_ROOT", tmp_path)
    monkeypatch.setattr(pipeline, "MAX_VIDEO_DURATION_SECONDS", 1)
    original = mp4_fixture()
    storage_key, path = write_asset(tmp_path, original)
    commands = stub_video_worker(monkeypatch, duration="2.0")
    response = client.post(
        "/media/process", json={"storageKey": storage_key, "byteSize": len(original)}
    )

    assert response.status_code == 413
    assert commands == ["ffprobe"]
    assert path.read_bytes() == original


def test_rejects_unsupported_video_codec_before_poster_generation(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(pipeline, "ASSET_STORAGE_ROOT", tmp_path)
    original = mp4_fixture()
    storage_key, _ = write_asset(tmp_path, original)
    commands = stub_video_worker(monkeypatch, codec="hevc")
    response = client.post(
        "/media/process", json={"storageKey": storage_key, "byteSize": len(original)}
    )

    assert response.status_code == 415
    assert commands == ["ffprobe"]


def test_rejects_video_resolution_over_pixel_limit_before_poster_generation(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(pipeline, "ASSET_STORAGE_ROOT", tmp_path)
    monkeypatch.setattr(pipeline, "MAX_VIDEO_PIXELS", 100)
    original = mp4_fixture()
    storage_key, _ = write_asset(tmp_path, original)
    commands = stub_video_worker(monkeypatch, width=11, height=10)
    response = client.post(
        "/media/process", json={"storageKey": storage_key, "byteSize": len(original)}
    )

    assert response.status_code == 413
    assert commands == ["ffprobe"]


def test_rejects_oversized_generated_poster_without_unbounded_read(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(pipeline, "ASSET_STORAGE_ROOT", tmp_path)
    monkeypatch.setattr(pipeline, "MAX_DERIVATIVE_BYTES", 8)
    original = mp4_fixture()
    storage_key, path = write_asset(tmp_path, original)
    stub_video_worker(monkeypatch, poster=b"\xff\xd8\xff" + b"x" * 8)
    original_read_bytes = Path.read_bytes

    def reject_unbounded_poster_read(file_path: Path) -> bytes:
        if file_path.name == "poster.jpg":
            raise OSError("Generated poster must be read with an explicit byte limit.")
        return original_read_bytes(file_path)

    monkeypatch.setattr(Path, "read_bytes", reject_unbounded_poster_read)
    response = client.post(
        "/media/process", json={"storageKey": storage_key, "byteSize": len(original)}
    )

    assert response.status_code == 413
    assert original_read_bytes(path) == original
