"""Read a markdown reply aloud with Kokoro, on this Mac, offline. Part of the toolbar mod.

The voice model and its Python packages are installed by setup.sh (next to this file).

Usage:  .venv/bin/python speak.py <file.md | ->  [--voice af_heart] [--speed 1.05]
        .venv/bin/python speak.py --stop
Skips code blocks and tables. Starts playing after the first chunk is ready,
and generates the rest while it plays.
"""
import argparse
import os
import queue
import shutil
import re
import signal
import subprocess
import sys
import tempfile
import threading
from pathlib import Path

HERE = Path(__file__).resolve().parent
# Where setup.sh put the voice model: $KOKORO_HOME, else ~/.claude/kokoro.
KOKORO_HOME = Path(os.environ.get("KOKORO_HOME") or Path.home() / ".claude" / "kokoro")
PIDFILE = Path(tempfile.gettempdir()) / "claude-speak.pid"


def stop_previous():
    """Stop any reading already in progress (its player and its generator)."""
    if PIDFILE.exists():
        try:
            pid = int(PIDFILE.read_text().strip())
            os.killpg(pid, signal.SIGTERM)
        except (ValueError, ProcessLookupError, PermissionError):
            pass
        PIDFILE.unlink(missing_ok=True)
    # Audio left behind by a reading that was stopped part-way.
    for d in Path(tempfile.gettempdir()).glob("claude-speak-*"):
        if d.is_dir():
            shutil.rmtree(d, ignore_errors=True)


def to_speech_text(md: str) -> str:
    md = re.sub(r"```.*?```", "", md, flags=re.S)  # fenced code blocks
    md = re.sub(r"~~~.*?~~~", "", md, flags=re.S)
    lines = []
    for line in md.splitlines():
        s = line.strip()
        if s.startswith("|"):  # table rows and separators
            continue
        if re.fullmatch(r"[-*_]{3,}", s):  # horizontal rules
            continue
        s = re.sub(r"^#{1,6}\s*", "", s)  # headings
        s = re.sub(r"^>\s?", "", s)  # quotes
        s = re.sub(r"^([-*+]|\d+[.)])\s+", "", s)  # bullets
        lines.append(s)
    text = "\n".join(lines)
    text = re.sub(r"!\[[^\]]*\]\([^)]*\)", "", text)  # images
    text = re.sub(r"\[([^\]]+)\]\([^)]*\)", r"\1", text)  # links -> their text
    text = re.sub(r"https?://\S+", "", text)  # bare URLs

    def inline_code(m):
        c = m.group(1)
        # Short names read fine; paths and commands just sound like noise.
        if len(c) > 30 or "/" in c or "\\" in c or "=" in c:
            return ""
        return c

    text = re.sub(r"`([^`]*)`", inline_code, text)
    text = re.sub(r"(\*\*|__)(.+?)\1", r"\2", text)  # bold
    text = re.sub(r"(?<!\w)[*_](.+?)[*_](?!\w)", r"\1", text)  # italics
    for a, b in {"→": " to ", "←": " from ", "·": ", ", "—": ", ", "–": " to ", "≈": "about ", "±": "plus or minus ", "&": " and ", "%": " percent"}.items():
        text = text.replace(a, b)
    text = re.sub(r"\(verify\)", "", text, flags=re.I)
    text = re.sub(r"[ \t]+", " ", text)
    text = re.sub(r" +([,.;:!?])", r"\1", text)  # no space before punctuation
    text = re.sub(r",\s*([,.])", r"\1", text)
    text = re.sub(r"\s*\n\s*\n\s*", "\n\n", text)
    return text.strip()


def chunks(text: str, limit: int = 350):
    """Group sentences into chunks small enough to start playing fast."""
    for para in text.split("\n\n"):
        para = re.sub(r"(?<![.:?!,;])\n", ". ", para).replace("\n", " ")
        sentences = re.split(r"(?<=[.!?:])\s+", para.strip())
        buf = ""
        for s in sentences:
            if not s:
                continue
            if buf and len(buf) + len(s) > limit:
                yield buf
                buf = s
            else:
                buf = f"{buf} {s}".strip()
        if buf:
            yield buf


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("file", nargs="?")
    ap.add_argument("--voice", default="af_heart")
    ap.add_argument("--speed", type=float, default=1.05)
    ap.add_argument("--stop", action="store_true")
    ap.add_argument("--dry-run", action="store_true", help="print the text that would be read, then exit")
    args = ap.parse_args()

    stop_previous()
    if args.stop:
        print("Stopped.")
        return
    if not args.file:
        sys.exit("Give a markdown file to read.")

    raw = sys.stdin.read() if args.file == "-" else Path(args.file).read_text()
    text = to_speech_text(raw)
    if args.dry_run:
        print(text)
        return
    if not text:
        print("Nothing to read after skipping code and tables.")
        return

    os.setpgrp()  # so --stop can end this process and its player together
    PIDFILE.write_text(str(os.getpgrp()))

    import soundfile as sf
    from kokoro_onnx import Kokoro

    models = KOKORO_HOME / "models"
    kokoro = Kokoro(str(models / "kokoro-v1.0.onnx"), str(models / "voices-v1.0.bin"))
    tmp = Path(tempfile.mkdtemp(prefix="claude-speak-"))
    ready: "queue.Queue[Path | None]" = queue.Queue(maxsize=3)

    def produce():
        try:
            for i, chunk in enumerate(chunks(text)):
                samples, rate = kokoro.create(chunk, voice=args.voice, speed=args.speed, lang="en-us")
                path = tmp / f"{i:04d}.wav"
                sf.write(path, samples, rate)
                ready.put(path)
        finally:
            ready.put(None)

    threading.Thread(target=produce, daemon=True).start()
    try:
        while (path := ready.get()) is not None:
            subprocess.run(["afplay", str(path)], check=False)
            path.unlink(missing_ok=True)
    finally:
        PIDFILE.unlink(missing_ok=True)
        try:
            tmp.rmdir()
        except OSError:
            pass


if __name__ == "__main__":
    main()
