# claude-mods

Claude Code mods. Early access: the mod API may change between Claude Code releases.

## pins

Keep bits of the conversation in view while you scroll. Highlight text in the transcript and click **📌 pin selection** above the prompt; the text stays in a band with a **×** to remove it. Long pins show the first 140 characters; click to expand.

- `/pin` pins your current highlight, or the text after it: `/pin npm run demo`
- `/unpin` clears all pins
- Pins last for the session.

Reading a highlight needs Claude Code's fullscreen layout (the default outside tmux). Without it, use `/pin <text>`.

### Install

At the Claude Code prompt:

```
/plugin install pins --marketplace heaversm/claude-mods
```

Answer `y` to add the marketplace, then pick the user scope.

## reply-top

**↑ up** and **↓ down** above the prompt (or `/up` and `/down`) step through Claude's replies, landing on each one's first line. The first ↑ goes to the latest reply, each further ↑ one older; ↓ goes back the other way. Each button shows only when there's somewhere to go, and a new reply starts over from the latest. Handy for long answers. With pins installed too, the buttons sit beside **📌 pin selection**.

### Install

At the Claude Code prompt:

```
/plugin install reply-top --marketplace heaversm/claude-mods
```

Or from a terminal:

```
claude plugin marketplace add heaversm/claude-mods
claude plugin install reply-top@claude-mods
```

## toolbar

Everything above in one row, plus two more buttons: **📌 pin selection · ↑ up · ↓ down · 🔊 speak · ✎ revise**. Claude Code stacks each mod's row separately, so this one mod draws them all to keep them on one line. Install it instead of pins and reply-top, not alongside them.

- **📌 pin selection**, `/pin`, `/unpin`, and **↑ up / ↓ down**, `/up`, `/down`: as in pins and reply-top.
- **🔊 speak** reads aloud the reply whose start is on screen (so ↑ up, then 🔊, reads that reply), or the latest. It turns into **■ stop** while playing.
  - `/speak` reads the latest reply, `/speak 3` the third-to-last. `/speak 2 apple` or `/speak 2 bf_emma 1.2` picks a voice or speed for that one reading. `/speak stop` stops.
  - **Read the answer to a prompt:** end it with `//s`, or, when dictating, say "read it aloud" (or "slash slash s") as the last words. Sent on its own, the marker reads the last reply. `//s stop` or "stop reading" stops.
  - **Voices:** Kokoro (natural, offline, heavier) is the default; Apple's built-in `say` (instant, more robotic) is the fallback when Kokoro fails. `/speak voice` shows the default, `/speak voice apple Samantha` or `/speak voice kokoro bf_emma` changes it, kept across sessions.
- **✎ revise** rewrites the prompt you've typed but not sent, in place, with one model call that sees the conversation. It uses the instructions in `~/.claude/skills/revise/SKILL.md` if present.

Speaking needs the offline Kokoro voice set up at `~/.claude/skills/speak/`: `speak.py`, a Python virtualenv in `.venv` with `kokoro-onnx` and `soundfile`, and `models/kokoro-v1.0.onnx` plus `models/voices-v1.0.bin`. macOS only (it plays with `afplay`).

### Install

```
/plugin install toolbar --marketplace heaversm/claude-mods
```
