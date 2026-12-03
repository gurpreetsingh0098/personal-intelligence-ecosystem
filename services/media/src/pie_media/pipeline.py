from __future__ import annotations

import base64
import hashlib
import io
import json
import os
import re
import stat
import subprocess
import tempfile
import warnings
from collections.abc import Mapping
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from PIL import Image, ImageOps, UnidentifiedImageError

ASSET_STORAGE_ROOT = Path(os.environ.get("ASSET_STORAGE_ROOT", "/app/data/assets"))
SUPPORTED_VIDEO_CODECS = frozenset({"h264", "vp8", "vp9", "av1"})


@dataclass(frozen=True)
class MediaLimits:
    max_image_bytes: int
    max_video_bytes: int
    max_image_pixels: int
    max_image_side: int
    max_video_pixels: int
    max_video_side: int
    max_video_duration_seconds: int
    video_codecs: frozenset[str]


def _configured_limit(
    environment: Mapping[str, str],
    name: str,
    default: int,
    ceiling: int,
) -> int:
    raw_value = environment.get(name)
    if raw_value is None:
        return default
    try:
        value = int(raw_value.strip(), 10)
    except ValueError as error:
        raise ValueError(f"{name} must be an integer between 1 and {ceiling}.") from error
    if not 1 <= value <= ceiling:
        raise ValueError(f"{name} must be an integer between 1 and {ceiling}.")
    return value


def load_media_limits(environment: Mapping[str, str] | None = None) -> MediaLimits:
    values = os.environ if environment is None else environment
    raw_codecs = values.get("MEDIA_VIDEO_CODECS")
    if raw_codecs is None:
        video_codecs = SUPPORTED_VIDEO_CODECS
    else:
        parts = [part.strip().lower() for part in raw_codecs.split(",")]
        if not parts or any(not part for part in parts):
            raise ValueError("MEDIA_VIDEO_CODECS must be a non-empty subset of h264,vp8,vp9,av1.")
        video_codecs = frozenset(parts)
        if len(video_codecs) != len(parts) or not video_codecs.issubset(SUPPORTED_VIDEO_CODECS):
            raise ValueError("MEDIA_VIDEO_CODECS must be a unique subset of h264,vp8,vp9,av1.")

    return MediaLimits(
        max_image_bytes=_configured_limit(
            values, "MEDIA_MAX_IMAGE_BYTES", 50 * 1024 * 1024, 50 * 1024 * 1024
        ),
        max_video_bytes=_configured_limit(
            values, "MEDIA_MAX_VIDEO_BYTES", 512 * 1024 * 1024, 512 * 1024 * 1024
        ),
        max_image_pixels=_configured_limit(
            values, "MEDIA_MAX_IMAGE_PIXELS", 40_000_000, 40_000_000
        ),
        max_image_side=_configured_limit(values, "MEDIA_MAX_IMAGE_SIDE", 12_000, 12_000),
        max_video_pixels=_configured_limit(values, "MEDIA_MAX_VIDEO_PIXELS", 8_294_400, 8_294_400),
        max_video_side=_configured_limit(values, "MEDIA_MAX_VIDEO_SIDE", 3_840, 3_840),
        max_video_duration_seconds=_configured_limit(
            values, "MEDIA_MAX_VIDEO_DURATION_SECONDS", 3_600, 3_600
        ),
        video_codecs=video_codecs,
    )


MEDIA_LIMITS = load_media_limits()
MAX_IMAGE_BYTES = MEDIA_LIMITS.max_image_bytes
MAX_VIDEO_BYTES = MEDIA_LIMITS.max_video_bytes
MAX_MEDIA_BYTES = max(MAX_IMAGE_BYTES, MAX_VIDEO_BYTES)
MAX_IMAGE_PIXELS = MEDIA_LIMITS.max_image_pixels
MAX_IMAGE_SIDE = MEDIA_LIMITS.max_image_side
MAX_VIDEO_PIXELS = MEDIA_LIMITS.max_video_pixels
MAX_VIDEO_SIDE = MEDIA_LIMITS.max_video_side
MAX_VIDEO_DURATION_SECONDS = MEDIA_LIMITS.max_video_duration_seconds
MAX_DERIVATIVE_BYTES = 768 * 1024
IMAGE_FORMATS = ("JPEG", "PNG", "WEBP")
VIDEO_CODECS = MEDIA_LIMITS.video_codecs
VIDEO_DEMUXERS = "mov,matroska"
STORAGE_KEY_PATTERN = re.compile(r"^sha256/([a-f0-9]{2})/([a-f0-9]{64})$")


class MediaError(Exception):
    """Base class for safe media-processing failures."""


class UnsupportedMediaError(MediaError):
    """The bytes are not a supported media file."""


class InvalidMediaError(MediaError):
    """The file is malformed or does not match the stored object metadata."""


class MediaLimitError(MediaError):
    """The file exceeds an explicit resource bound."""


class MediaProcessingError(MediaError):
    """A bounded media operation failed."""


def _open_asset(storage_key: str, expected_size: int) -> int:
    match = STORAGE_KEY_PATTERN.fullmatch(storage_key)
    if match is None or match.group(1) != match.group(2)[:2]:
        raise InvalidMediaError("The asset storage key is invalid.")
    if expected_size < 1 or expected_size > MAX_MEDIA_BYTES:
        raise MediaLimitError("The file exceeds the media worker byte limit.")

    root = ASSET_STORAGE_ROOT.resolve()
    path = root / "objects" / "sha256" / match.group(1) / match.group(2)
    try:
        for directory in (root, root / "objects", root / "objects" / "sha256", path.parent):
            info = directory.lstat()
            if not stat.S_ISDIR(info.st_mode) or stat.S_ISLNK(info.st_mode):
                raise InvalidMediaError("The asset object path is not a regular directory.")
        descriptor = os.open(path, os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0))
    except FileNotFoundError as error:
        raise InvalidMediaError("The stored asset object does not exist.") from error
    except OSError as error:
        raise InvalidMediaError("The stored asset object could not be opened safely.") from error

    info = os.fstat(descriptor)
    if not stat.S_ISREG(info.st_mode) or info.st_size != expected_size:
        os.close(descriptor)
        raise InvalidMediaError("The stored asset size or file type does not match its record.")

    try:
        with os.fdopen(os.dup(descriptor), "rb") as source_file:
            actual_digest = hashlib.file_digest(source_file, "sha256").hexdigest()
    except OSError as error:
        os.close(descriptor)
        raise InvalidMediaError("The stored asset could not be verified safely.") from error
    if actual_digest != match.group(2):
        os.close(descriptor)
        raise InvalidMediaError("The stored asset does not match its content-addressed key.")
    return descriptor


def _image_preview(descriptor: int) -> dict[str, Any]:
    Image.MAX_IMAGE_PIXELS = MAX_IMAGE_PIXELS
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error", Image.DecompressionBombWarning)
            with os.fdopen(os.dup(descriptor), "rb") as source_file:
                with Image.open(source_file, formats=list(IMAGE_FORMATS)) as source:
                    image_format = source.format
                    width, height = source.size
                    if image_format not in IMAGE_FORMATS:
                        raise UnsupportedMediaError("This image format is not supported.")
                    if width < 1 or height < 1 or width > MAX_IMAGE_SIDE or height > MAX_IMAGE_SIDE:
                        raise MediaLimitError("The image dimensions exceed the supported limit.")
                    if width * height > MAX_IMAGE_PIXELS:
                        raise MediaLimitError(
                            "The decoded image pixel count exceeds the supported limit."
                        )
                    source.verify()

            with os.fdopen(os.dup(descriptor), "rb") as source_file:
                with Image.open(source_file, formats=list(IMAGE_FORMATS)) as source:
                    source.load()
                    oriented = ImageOps.exif_transpose(source)
                    if oriented.mode in ("RGBA", "LA") or "transparency" in oriented.info:
                        rgba = oriented.convert("RGBA")
                        background = Image.new("RGB", rgba.size, (255, 255, 255))
                        background.paste(rgba, mask=rgba.getchannel("A"))
                        image = background
                    else:
                        image = oriented.convert("RGB")
                    image.thumbnail((1280, 1280), Image.Resampling.LANCZOS)
                    output = io.BytesIO()
                    image.save(output, format="JPEG", quality=82, optimize=False, exif=b"")
    except MediaError:
        raise
    except (Image.DecompressionBombError, Image.DecompressionBombWarning) as error:
        raise MediaLimitError(
            "The image triggered Pillow's decompression-bomb protection."
        ) from error
    except (UnidentifiedImageError, OSError, ValueError, SyntaxError) as error:
        raise InvalidMediaError("The image could not be safely decoded.") from error

    derivative = output.getvalue()
    if not derivative.startswith(b"\xff\xd8\xff") or len(derivative) > MAX_DERIVATIVE_BYTES:
        raise MediaLimitError("The generated image preview exceeds the derivative size limit.")
    return {
        "supported": True,
        "media_kind": "image",
        "detected_media_type": {
            "JPEG": "image/jpeg",
            "PNG": "image/png",
            "WEBP": "image/webp",
        }[image_format],
        "width": width,
        "height": height,
        "duration_ms": None,
        "codec": None,
        "derivative_role": "thumbnail",
        "derivative_media_type": "image/jpeg",
        "derivative_base64": base64.b64encode(derivative).decode("ascii"),
    }


def _run_media_command(
    arguments: list[str], descriptor: int, timeout: int
) -> subprocess.CompletedProcess[str]:
    environment = {"PATH": "/usr/local/bin:/usr/bin:/bin", "HOME": "/tmp", "LANG": "C"}
    try:
        result = subprocess.run(
            arguments,
            check=False,
            close_fds=True,
            pass_fds=(descriptor,),
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            env=environment,
            timeout=timeout,
        )
    except subprocess.TimeoutExpired as error:
        raise MediaLimitError("Video processing exceeded its time limit.") from error
    except OSError as error:
        raise MediaProcessingError("The video processor could not be started.") from error
    return result


def _video_preview(descriptor: int, byte_size: int, header: bytes) -> dict[str, Any]:
    is_mp4 = len(header) >= 12 and header[4:8] == b"ftyp"
    is_webm = header.startswith(bytes.fromhex("1a45dfa3"))
    if not is_mp4 and not is_webm:
        raise UnsupportedMediaError(
            "The file is not a supported JPEG, PNG, WebP, MP4 or WebM file."
        )
    if byte_size > MAX_VIDEO_BYTES:
        raise MediaLimitError("The video exceeds the supported byte limit.")

    input_path = f"/proc/self/fd/{descriptor}"
    mov_input_options = ["-enable_drefs", "0", "-use_absolute_path", "0"] if is_mp4 else []
    probe = _run_media_command(
        [
            "ffprobe",
            "-v",
            "error",
            "-protocol_whitelist",
            "file",
            "-format_whitelist",
            VIDEO_DEMUXERS,
            *mov_input_options,
            "-show_entries",
            "format=format_name,duration:format_tags=major_brand:stream=codec_type,codec_name,width,height,duration",
            "-of",
            "json",
            input_path,
        ],
        descriptor,
        timeout=8,
    )
    if probe.returncode != 0:
        raise InvalidMediaError("The video container could not be safely probed.")

    try:
        metadata = json.loads(probe.stdout)
        container = metadata["format"]
        streams = metadata["streams"]
        format_names = set(str(container["format_name"]).split(","))
        if is_mp4:
            tags = container.get("tags") or {}
            brand = str(tags.get("major_brand", "")).strip()
            if "mov" not in format_names or brand not in {"isom", "iso2", "mp41", "mp42", "avc1"}:
                raise UnsupportedMediaError("The MP4 container brand is not supported.")
            detected_type = "video/mp4"
        else:
            if not format_names.intersection({"matroska", "webm"}):
                raise UnsupportedMediaError("The WebM container is not supported.")
            detected_type = "video/webm"

        if not isinstance(streams, list) or len(streams) > 4:
            raise MediaLimitError("The video contains too many streams.")
        video_streams = [stream for stream in streams if stream.get("codec_type") == "video"]
        if len(video_streams) != 1:
            raise UnsupportedMediaError("The video must contain exactly one video stream.")
        video = video_streams[0]
        codec = str(video.get("codec_name", ""))
        if codec not in VIDEO_CODECS:
            raise UnsupportedMediaError("The video codec is not supported for local playback.")
        width = int(video["width"])
        height = int(video["height"])
        duration_seconds = float(container.get("duration") or video.get("duration") or 0)
    except MediaError:
        raise
    except (KeyError, TypeError, ValueError, json.JSONDecodeError) as error:
        raise InvalidMediaError("The video metadata is incomplete or malformed.") from error

    if width < 1 or height < 1 or width > MAX_VIDEO_SIDE or height > MAX_VIDEO_SIDE:
        raise MediaLimitError("The video dimensions exceed the supported limit.")
    if width * height > MAX_VIDEO_PIXELS:
        raise MediaLimitError("The video resolution exceeds the supported pixel limit.")
    if not 0.2 <= duration_seconds <= MAX_VIDEO_DURATION_SECONDS:
        raise MediaLimitError("The video duration is outside the supported range.")

    sample_time = min(1.0, max(0.0, duration_seconds / 4))
    with tempfile.TemporaryDirectory(prefix="pie-video-", dir="/tmp") as temporary_directory:
        poster_path = str(Path(temporary_directory) / "poster.jpg")
        converted = _run_media_command(
            [
                "ffmpeg",
                "-hide_banner",
                "-nostdin",
                "-v",
                "error",
                "-threads",
                "1",
                "-protocol_whitelist",
                "file",
                "-format_whitelist",
                VIDEO_DEMUXERS,
                *mov_input_options,
                "-ss",
                f"{sample_time:.3f}",
                "-i",
                input_path,
                "-map",
                "0:v:0",
                "-frames:v",
                "1",
                "-vf",
                "scale=640:640:force_original_aspect_ratio=decrease",
                "-q:v",
                "4",
                "-f",
                "image2",
                poster_path,
            ],
            descriptor,
            timeout=15,
        )
        if converted.returncode != 0:
            raise InvalidMediaError("A safe video poster could not be generated.")
        try:
            with Path(poster_path).open("rb") as poster_file:
                poster = poster_file.read(MAX_DERIVATIVE_BYTES + 1)
        except OSError as error:
            raise MediaProcessingError("The generated video poster could not be read.") from error
        if len(poster) > MAX_DERIVATIVE_BYTES:
            raise MediaLimitError("The generated video poster exceeds the derivative size limit.")

    Image.MAX_IMAGE_PIXELS = MAX_IMAGE_PIXELS
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error", Image.DecompressionBombWarning)
            with Image.open(io.BytesIO(poster), formats=["JPEG"]) as source:
                if source.width > 640 or source.height > 640:
                    raise MediaLimitError("The generated video poster dimensions exceed the limit.")
                source.load()
                sanitized_poster = io.BytesIO()
                source.convert("RGB").save(
                    sanitized_poster,
                    format="JPEG",
                    quality=82,
                    optimize=False,
                    exif=b"",
                )
    except MediaError:
        raise
    except (Image.DecompressionBombError, Image.DecompressionBombWarning) as error:
        raise MediaLimitError(
            "The generated video poster exceeded the decoded pixel limit."
        ) from error
    except (UnidentifiedImageError, OSError, ValueError, SyntaxError) as error:
        raise InvalidMediaError(
            "The generated video poster could not be safely decoded."
        ) from error

    poster = sanitized_poster.getvalue()
    if not poster.startswith(b"\xff\xd8\xff") or len(poster) > MAX_DERIVATIVE_BYTES:
        raise MediaLimitError("The generated video poster exceeds the derivative size limit.")
    return {
        "supported": True,
        "media_kind": "video",
        "detected_media_type": detected_type,
        "width": width,
        "height": height,
        "duration_ms": int(duration_seconds * 1000),
        "codec": codec,
        "derivative_role": "preview",
        "derivative_media_type": "image/jpeg",
        "derivative_base64": base64.b64encode(poster).decode("ascii"),
    }


def process_media(storage_key: str, byte_size: int) -> dict[str, Any]:
    descriptor = _open_asset(storage_key, byte_size)
    try:
        header = os.pread(descriptor, 16, 0)
        if (
            header.startswith(b"\xff\xd8\xff")
            or header.startswith(b"\x89PNG\r\n\x1a\n")
            or (len(header) >= 12 and header[:4] == b"RIFF" and header[8:12] == b"WEBP")
        ):
            if byte_size > MAX_IMAGE_BYTES:
                raise MediaLimitError("The image exceeds the supported byte limit.")
            return _image_preview(descriptor)
        return _video_preview(descriptor, byte_size, header)
    finally:
        os.close(descriptor)
