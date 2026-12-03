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
    Image.new("RGB", (32, 18), (25, 90, 150)).save(poster_output, format="JPEG", exif=exif)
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
        assert decoded.size == (32, 18)
    assert original_path.read_bytes() == original
    assert hashlib.sha256(original_path.read_bytes()).hexdigest() == storage_key.rsplit("/", 1)[1]
