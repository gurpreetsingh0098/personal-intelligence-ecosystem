ARG PYTHON_IMAGE=python:3.13-slim-bookworm

FROM ${PYTHON_IMAGE} AS ffmpeg-build

ARG FFMPEG_VERSION=9.1
ENV DEBIAN_FRONTEND=noninteractive

RUN apt-get update \
    && apt-get install -y --no-install-recommends build-essential ca-certificates curl gnupg xz-utils \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /tmp/ffmpeg-build

RUN curl --proto '=https' --tlsv1.2 -fsSLo ffmpeg-devel.asc https://ffmpeg.org/ffmpeg-devel.asc \
    && fingerprint="$(gpg --show-keys --with-colons ffmpeg-devel.asc | awk -F: '$1 == "fpr" { print $10; exit }')" \
    && test "$fingerprint" = "FCF986EA15E6E293A5644F10B4322F04D67658D8" \
    && curl --proto '=https' --tlsv1.2 -fsSLo ffmpeg.tar.xz "https://ffmpeg.org/releases/ffmpeg-${FFMPEG_VERSION}.tar.xz" \
    && curl --proto '=https' --tlsv1.2 -fsSLo ffmpeg.tar.xz.asc "https://ffmpeg.org/releases/ffmpeg-${FFMPEG_VERSION}.tar.xz.asc" \
    && gpg --batch --no-default-keyring --keyring ./ffmpeg-keyring.gpg --import ffmpeg-devel.asc \
    && gpgv --keyring ./ffmpeg-keyring.gpg ffmpeg.tar.xz.asc ffmpeg.tar.xz \
    && mkdir source \
    && tar -xf ffmpeg.tar.xz -C source --strip-components=1 \
    && cd source \
    && ./configure \
      --prefix=/usr/local \
      --disable-static \
      --enable-shared \
      --disable-debug \
      --disable-doc \
      --disable-ffplay \
      --disable-avdevice \
      --disable-x86asm \
      --disable-network \
      --disable-autodetect \
      --disable-protocols \
      --enable-protocol=file \
    && make -j2 \
    && make install \
    && mkdir -p /ffmpeg-dist/licenses /ffmpeg-dist/source \
    && cp COPYING.LGPLv2.1 /ffmpeg-dist/licenses/ \
    && cp ../ffmpeg.tar.xz ../ffmpeg.tar.xz.asc ../ffmpeg-devel.asc /ffmpeg-dist/source/ \
    && printf '%s\n' "FFmpeg ${FFMPEG_VERSION}; LGPL-only configuration; --enable-gpl and --enable-nonfree disabled; network support disabled; file protocol only; built from PGP-verified official source." > /ffmpeg-dist/build-options.txt

FROM ${PYTHON_IMAGE} AS runtime

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    ASSET_STORAGE_ROOT=/app/data/assets

WORKDIR /app

COPY services/media/pyproject.toml ./pyproject.toml
COPY services/media/src ./src
COPY --from=ffmpeg-build /usr/local/bin/ffmpeg /usr/local/bin/ffprobe /usr/local/bin/
COPY --from=ffmpeg-build /usr/local/lib/ /usr/local/lib/
COPY --from=ffmpeg-build /ffmpeg-dist/ /usr/share/doc/ffmpeg/

RUN ldconfig \
    && python -m pip install --no-cache-dir --disable-pip-version-check . \
    && groupadd --gid 1000 media \
    && useradd --system --uid 1000 --gid 1000 --create-home --shell /usr/sbin/nologin media \
    && ffmpeg -version | head -n 1 \
    && ffprobe -version | head -n 1 \
    && ! ffmpeg -protocols 2>&1 | grep -E '(^|[[:space:]])(http|https|tcp|udp|ftp)([[:space:]]|$)'

USER 1000:1000
EXPOSE 8101
# Uvicorn counts the active connection against this limit; 1 rejects the first request.
CMD ["python", "-m", "uvicorn", "pie_media.main:app", "--host", "0.0.0.0", "--port", "8101", "--limit-concurrency", "2"]
