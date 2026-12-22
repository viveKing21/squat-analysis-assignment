#!/usr/bin/env bash
# Download the MediaPipe PoseLandmarker model(s) used by the Python engine.
# The heavy model is already bundled in engine/models; this script reproduces it
# or fetches another variant when POSE_MODEL is changed.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MODEL_DIR="$ROOT/engine/models"
mkdir -p "$MODEL_DIR"

fetch_model() {
  local name="$1"
  local url="https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_${name}/float16/latest/pose_landmarker_${name}.task"
  local dest="$MODEL_DIR/pose_landmarker_${name}.task"
  if [[ -f "$dest" ]]; then
    echo "✓ pose_landmarker_${name}.task already present ($(du -h "$dest" | cut -f1))"
    return
  fi
  echo "↓ Downloading pose_landmarker_${name}.task"
  curl -fL --retry 3 -o "$dest" "$url"
  echo "✓ Saved $dest"
}

for name in heavy ${POSE_MODEL:-}; do
  if [[ -n "$name" && "$name" != "heavy" && "$name" != "full" && "$name" != "lite" ]]; then
    echo "Unknown POSE_MODEL '$name' (expected heavy, full or lite)" >&2
    exit 1
  fi
  fetch_model "$name"
done
