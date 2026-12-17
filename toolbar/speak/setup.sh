#!/bin/sh
# Installs the Kokoro voice for the toolbar mod's 🔊 speak: a Python environment with
# kokoro-onnx, and the voice model (about 350 MB), in ~/.claude/kokoro (or $KOKORO_HOME).
# Without it, speak uses the Mac's built-in voice instead. Safe to run again.
set -e
DIR="${KOKORO_HOME:-$HOME/.claude/kokoro}"
REL="https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0"
mkdir -p "$DIR/models"

if [ ! -x "$DIR/.venv/bin/python" ]; then
  echo "Making a Python environment in $DIR/.venv"
  if command -v uv >/dev/null 2>&1; then
    uv venv --quiet --python 3.12 "$DIR/.venv"
  else
    python3 -m venv "$DIR/.venv"
  fi
fi
echo "Installing kokoro-onnx and soundfile"
if command -v uv >/dev/null 2>&1; then
  uv pip install --quiet --python "$DIR/.venv/bin/python" "kokoro-onnx==0.6.1" soundfile
else
  "$DIR/.venv/bin/python" -m pip install --quiet "kokoro-onnx==0.6.1" soundfile
fi

fetch() { # file, sha256
  if [ -f "$DIR/models/$1" ] && [ "$(shasum -a 256 "$DIR/models/$1" | cut -d' ' -f1)" = "$2" ]; then
    echo "$1 already downloaded"; return
  fi
  echo "Downloading $1"
  curl -fL --progress-bar -o "$DIR/models/$1.part" "$REL/$1"
  [ "$(shasum -a 256 "$DIR/models/$1.part" | cut -d' ' -f1)" = "$2" ] || { echo "$1 failed its checksum"; exit 1; }
  mv "$DIR/models/$1.part" "$DIR/models/$1"
}
fetch kokoro-v1.0.onnx 7d5df8ecf7d4b1878015a32686053fd0eebe2bc377234608764cc0ef3636a6c5
fetch voices-v1.0.bin bca610b8308e8d99f32e6fe4197e7ec01679264efed0cac9140fe9c29f1fbf7d
echo "Done: the Kokoro voice is ready in $DIR"
