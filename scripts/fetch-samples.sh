#!/usr/bin/env bash
# Reproduce the sample videos used for verification.
#   - samples/common-sample.mp4          : the common sample linked in the assignment
#                                          https://youtube.com/shorts/TRvg083BrXY
#   - samples/difficult-split-screen.mp4 : a difficult / unsuitable split-screen clip
#                                          https://www.youtube.com/watch?v=Xu7HycdqJnc
# Both are transcoded to H.264/AAC MP4 so every browser can play them.
# These files are for local verification/demo only; credit belongs to their creators.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OUT="$ROOT/samples"
mkdir -p "$OUT" "$ROOT/web/public/samples"

if ! command -v yt-dlp >/dev/null 2>&1; then
  echo "yt-dlp is required to download the samples (e.g. 'brew install yt-dlp' or 'uv tool install yt-dlp')." >&2
  exit 1
fi
if ! command -v ffmpeg >/dev/null 2>&1; then
  echo "ffmpeg is required to transcode the samples." >&2
  exit 1
fi

download() {
  local url="$1" dest="$2" tmp
  tmp="$(mktemp -d)"
  echo "↓ $url"
  yt-dlp --no-playlist -f "bv*[height<=720][ext=mp4]+ba[ext=m4a]/b[height<=720][ext=mp4]/b" \
    --merge-output-format mp4 -o "$tmp/source.%(ext)s" "$url"
  ffmpeg -y -v error -i "$tmp/source.mp4" -c:v libx264 -preset medium -crf 22 \
    -pix_fmt yuv420p -movflags +faststart -c:a aac -b:a 128k "$dest"
  rm -rf "$tmp"
  echo "✓ $dest"
}

if [[ "${1:-}" != "--force" && -f "$OUT/common-sample.mp4" ]]; then
  echo "✓ samples/common-sample.mp4 already present (use --force to re-download)"
else
  download "https://youtube.com/shorts/TRvg083BrXY" "$OUT/common-sample.mp4"
fi
cp "$OUT/common-sample.mp4" "$ROOT/web/public/samples/common-sample.mp4"

if [[ "${1:-}" != "--force" && -f "$OUT/difficult-split-screen.mp4" ]]; then
  echo "✓ samples/difficult-split-screen.mp4 already present (use --force to re-download)"
else
  download "https://www.youtube.com/watch?v=Xu7HycdqJnc" "$OUT/difficult-split-screen.mp4"
fi
