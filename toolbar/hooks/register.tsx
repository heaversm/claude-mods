import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, SessionMessage } from 'claude-code'

import type { Pin } from '../types'

// One row of buttons above the prompt, from what were three mods:
// - 📌 pin selection, /pin, /unpin: keep bits of the conversation in view (was pins).
// - ↑ up / ↓ down, /up, /down: step through the starts of Claude's replies (was reply-top).
// - 🔊 speak, /speak [N] [voice] [speed], /speak stop, //s: read a reply aloud with the
//   Kokoro script in ~/.claude/skills/speak, offline. A "reply" is the last text Claude
//   wrote before handing back to the person.
// - ✎ revise: rewrite the draft in the prompt box, using the revise skill's instructions.
// Claude Code stacks each mod's band row by itself, so one mod draws them all to get one row.

// Kokoro: the speech script shipped in this mod's speak/ folder (passed as $1), run with the
// Python environment and voice model speak/setup.sh installs in ~/.claude/kokoro ($KOKORO_HOME).
// An older install at ~/.claude/skills/speak also counts. Exit 90: not set up.
const KOKORO = [
  'script="$1"; shift',
  'k="${KOKORO_HOME:-$HOME/.claude/kokoro}"',
  '[ -x "$k/.venv/bin/python" ] || k="$HOME/.claude/skills/speak"',
  '[ -x "$k/.venv/bin/python" ] && [ -f "$k/models/kokoro-v1.0.onnx" ] || exit 90',
  'KOKORO_HOME="$k" exec "$k/.venv/bin/python" "$script" "$@"',
].join('\n')
const NOT_SET_UP = 90
const TEN_MINUTES = 600_000
// Apple's built-in voice: macOS `say`, reading the cleaned-up text from stdin. Needs no setup.
const APPLE = 'exec say -f - "$@"'
// Stops either voice: the Kokoro script's process group (from its pid file), and `say`.
const STOP_ALL = [
  'f="${TMPDIR:-/tmp}/claude-speak.pid"',
  'if [ -f "$f" ]; then kill -TERM -"$(cat "$f")" 2>/dev/null; rm -f "$f"; fi',
  'pkill -x say',
  'true',
].join('\n')
/** What Apple's `say` reads per minute at speed 1. */
const APPLE_RATE = 175

export type Engine = 'kokoro' | 'apple'
/** The person's voice choice, kept across sessions in $.store. */
type VoiceChoice = { engine: Engine; kokoroVoice?: string; appleVoice?: string }
const DEFAULT_CHOICE: VoiceChoice = { engine: 'kokoro' }

// The ending that asks for a reading, typed or dictated, any case: /speak, //speak, //s,
// "slash speak", "slash slash s", or "read aloud" / "read it aloud" as the last words.
const SPEAK_WORD = String.raw`(?:\/\/?\s?speak|\/\/\s?s|slash speak|slash slash s)`
const MARKER = new RegExp(String.raw`(?:^|\s)(?:${SPEAK_WORD}|read (?:it |this )?(?:out )?aloud)[.!?]*$`, 'i')
const STOP = new RegExp(String.raw`^(?:${SPEAK_WORD}\s+stop|stop\s+(?:${SPEAK_WORD}|reading))[.!?]*$`, 'i')
// The ending that asks for the draft to be rewritten in the box: /revise, //revise, "slash revise".
const REVISE_MARKER = /(?:^|\s)(?:\/\/?\s?revise|slash revise)[.!?]*$/i

// Pins last for the session.
const pins = atom({ plugin: 'toolbar', key: 'pins' } as const, [] as Pin[])
const expanded = atom({ plugin: 'toolbar', key: 'expanded' } as const, null as string | null)
/** Characters a collapsed pin shows; a click on it shows the whole text. */
const PREVIEW = 140

// ↑ up / ↓ down: reply ids in the order they first appeared, and the index last jumped to.
const order: string[] = []
const seen = new Set<string>()
const at = atom({ plugin: 'toolbar', key: 'at' } as const, null as number | null)

const playing = atom({ plugin: 'toolbar', key: 'playing' } as const, false)
// Bumped as each turn ends, so the band redraws with the new reply counted.
const turns = atom({ plugin: 'toolbar', key: 'turns' } as const, 0)
// True while ✎ revise is rewriting the draft.
const revising = atom({ plugin: 'toolbar', key: 'revising' } as const, false)


// A prompt ended in //s: read the answer when the turn ends.
let readNextAnswer = false
// Bumped on each new reading, so a stopped one doesn't clear a newer one's state.
let reading = 0
// Said once a session: Kokoro isn't installed, so the Mac's voice is reading.
let toldSetup = false

/** Each reply as a list of its text blocks; the last block is the one read aloud. */
export function replies(messages: readonly SessionMessage[]): string[][] {
  const out: string[][] = []
  let cur: string[] = []
  for (const m of messages) {
    if (m.role === 'user' && !(m.toolResults?.length) && m.text.trim()) {
      if (cur.length) out.push(cur)
      cur = []
    } else if (m.role === 'assistant' && m.text.trim()) {
      cur.push(m.text)
    }
  }
  if (cur.length) out.push(cur)
  return out
}

/** How one reading should sound: which engine, and optionally a voice and speed. */
export type Sound = { engine?: Engine; voice?: string; speed?: number }

/** `"3 apple 1.2"` or `"2 bf_emma"` → which reply from the end, and how it should sound this once. */
export function parseArgs(args: string): { back: number; sound: Sound } | { error: string } {
  let back = 1
  const sound: Sound = {}
  for (const word of args.trim().split(/\s+/).filter(Boolean)) {
    if (/^\d+$/.test(word)) back = Math.max(1, Number(word))
    else if (/^\d*\.\d+$/.test(word)) sound.speed = Number(word)
    else if (/^(apple|kokoro)$/i.test(word)) sound.engine = word.toLowerCase() as Engine
    else if (/^[a-z]{2}_[a-z]+$/.test(word)) Object.assign(sound, { engine: 'kokoro', voice: word })
    else return { error: `Didn't understand "${word}". Try /speak, /speak 3, /speak 2 apple, /speak stop, or /speak voice.` }
  }
  return { back, sound }
}

/** The marker at the end of a prompt, if any: the prompt without it. */
export function stripMarker(text: string): string | undefined {
  const t = text.trim()
  const m = t.match(MARKER)
  return m ? t.slice(0, m.index).trim() : undefined
}
export const isStopAsk = (text: string) => STOP.test(text.trim())
/** The prompt without a trailing /revise, if it has one. */
export function stripRevise(text: string): string | undefined {
  const t = text.trim()
  const m = t.match(REVISE_MARKER)
  return m ? t.slice(0, m.index).trim() : undefined
}

async function choice($: EngineInterface): Promise<VoiceChoice> {
  const held = await $.store.get('voice').catch(() => undefined)
  return held && typeof held === 'object' && 'engine' in held ? { ...DEFAULT_CHOICE, ...(held as VoiceChoice) } : DEFAULT_CHOICE
}

/** `/speak voice …`: show or change the default voice. Says what happened. */
async function setVoice($: EngineInterface, words: string[]): Promise<string> {
  const now = await choice($)
  const engine = words[0]?.toLowerCase()
  if (!engine) {
    const who = now.engine === 'kokoro' ? `Kokoro (${now.kokoroVoice ?? 'af_heart'})` : `Apple (${now.appleVoice ?? 'your system voice'})`
    return `Default voice: ${who}. Switch with /speak voice kokoro [af_heart|bf_emma|am_michael…] or /speak voice apple [Samantha|Daniel…].`
  }
  if (engine !== 'kokoro' && engine !== 'apple') return 'Choose kokoro or apple: /speak voice kokoro, or /speak voice apple Samantha.'
  const name = words.slice(1).join(' ') || undefined
  const next: VoiceChoice = { ...now, engine, ...(name ? (engine === 'kokoro' ? { kokoroVoice: name } : { appleVoice: name }) : {}) }
  await $.store.set('voice', next)
  return engine === 'kokoro'
    ? `Default voice is now Kokoro${name ? ` (${name})` : ''}. Apple's voice stays the fallback if Kokoro fails.`
    : `Default voice is now Apple${name ? ` (${name})` : ''}.`
}

async function stop($: EngineInterface): Promise<void> {
  reading++
  await $.process.run(['/bin/sh', '-c', STOP_ALL]).catch(() => undefined)
  await update($, playing, () => false)
}

/** Markdown to plain spoken text: no code, tables, links, paths or markup. Mirrors speak.py's. */
export function toSpeechText(md: string): string {
  let text = md.replace(/```[\s\S]*?```/g, '').replace(/~~~[\s\S]*?~~~/g, '')
  text = text
    .split('\n')
    .map(line => line.trim())
    .filter(s => !s.startsWith('|') && !/^[-*_]{3,}$/.test(s))
    .map(s => s.replace(/^#{1,6}\s*/, '').replace(/^>\s?/, '').replace(/^([-*+]|\d+[.)])\s+/, ''))
    .join('\n')
  text = text
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/`([^`]*)`/g, (_m, c: string) => (c.length > 30 || /[\/\\=]/.test(c) ? '' : c))
    .replace(/(\*\*|__)(.+?)\1/g, '$2')
    .replace(/(?<!\w)[*_](.+?)[*_](?!\w)/g, '$1')
  const words: Record<string, string> = { '→': ' to ', '←': ' from ', '·': ', ', '—': ', ', '–': ' to ', '≈': 'about ', '±': 'plus or minus ', '&': ' and ', '%': ' percent' }
  for (const [a, b] of Object.entries(words)) text = text.split(a).join(b)
  return text
    .replace(/\(verify\)/gi, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/ +([,.;:!?])/g, '$1')
    .replace(/,\s*([,.])/g, '$1')
    .replace(/\s*\n\s*\n\s*/g, '\n\n')
    .trim()
}

/** The command that reads stdin aloud with one engine. */
function command($: EngineInterface, engine: Engine, c: VoiceChoice, sound: Sound): string[] {
  const speed = sound.speed
  if (engine === 'kokoro') {
    const voice = sound.engine === 'kokoro' && sound.voice ? sound.voice : c.kokoroVoice
    const script = `${$.plugin.root}/speak/speak.py`
    return ['/bin/sh', '-c', KOKORO, 'speak', script, '-', ...(voice ? ['--voice', voice] : []), ...(speed ? ['--speed', String(speed)] : [])]
  }
  const voice = sound.engine === 'apple' && sound.voice ? sound.voice : c.appleVoice
  return ['/bin/sh', '-c', APPLE, 'speak', ...(voice ? ['-v', voice] : []), ...(speed ? ['-r', String(Math.round(APPLE_RATE * speed))] : [])]
}

/**
 * Starts reading `text` aloud and returns at once: the default voice, or the one
 * `sound` asks for this once. If Kokoro fails, Apple's voice reads it instead.
 */
async function say($: EngineInterface, text: string, sound: Sound = {}): Promise<void> {
  await stop($)
  const mine = ++reading
  await update($, playing, () => true)
  const c = await choice($)
  const first = sound.engine ?? c.engine
  const spoken = toSpeechText(text)
  if (!spoken) {
    await update($, playing, () => false)
    return $.ui.toast('Nothing to read after skipping code and tables.')
  }
  const run = (engine: Engine) => $.process.run(command($, engine, c, sound), { stdin: spoken, timeoutMs: TEN_MINUTES })
  const why = (r: { stderr: string }) => (r.stderr.trim().split('\n').at(-1) ?? '').slice(0, 160)
  void (async () => {
    try {
      const done = await run(first).catch(error => ({ exitCode: 1, stderr: String(error) }))
      if (done.exitCode === 0 || mine !== reading) return
      if (first === 'kokoro') {
        if (done.exitCode !== NOT_SET_UP) $.ui.toast(`Kokoro couldn't read it (${why(done)}), so Apple's voice is reading it.`)
        else if (!toldSetup) {
          toldSetup = true
          $.ui.toast("Using the Mac's built-in voice. For the natural Kokoro voice, type /speak setup.")
        }
        const again = await run('apple').catch(error => ({ exitCode: 1, stderr: String(error) }))
        if (again.exitCode !== 0 && mine === reading) $.ui.toast(`Couldn't read it aloud: ${why(again)}`)
      } else {
        $.ui.toast(`Couldn't read it aloud: ${why(done)}`)
      }
    } finally {
      if (mine === reading) await update($, playing, () => false)
    }
  })()
}

/** Reads the reply `back` from the end (1 = latest). Returns a message when it couldn't. */
async function speakBack($: EngineInterface, back: number, sound: Sound = {}): Promise<string | undefined> {
  const messages = await $.session.messages()
  if ('deny' in messages) return `Couldn't read the conversation: ${messages.deny}`
  const all = replies(messages)
  if (all.length === 0) return 'No reply to read yet.'
  if (back > all.length) return `There are only ${all.length} replies so far.`
  await say($, all[all.length - back]!.at(-1)!, sound)
  return undefined
}

/** Takes the code fence off a reply that wrapped the prompt in one. */
export function unfence(text: string): string {
  const t = text.trim()
  const m = t.match(/^```[\w-]*\n([\s\S]*?)\n```$/)
  return (m ? m[1]! : t).trim()
}

/** ✎ revise: rewrites the draft in the prompt box, in place. Returns a message when it couldn't. */
async function revise($: EngineInterface, typed?: string): Promise<string | undefined> {
  if (await read($, revising)) return 'Already revising.'
  const draft = typed ?? (await $.prompt.read()).text
  if (!draft.trim()) return 'Type a prompt first, then press ✎ revise.'
  await update($, revising, () => true)
  try {
    const skill = await $.fs.read(`${$.plugin.root}/skills/revise/SKILL.md`).catch(() => undefined)
    const rules = typeof skill === 'string' ? skill.replace(/^---[\s\S]*?---\s*/, '') : ''
    const reply = await $.model.fork({
      prompt: [
        'The person pressed the revise button on a prompt they have typed but not sent.',
        'Rewrite it following the instructions below, using this conversation for specifics. Do not carry out the task.',
        "Reply with ONLY the revised prompt as plain text: no code block, no notes, no list of changes, no 'Say go'.",
        'Where something only they can decide is missing, leave a blank in square brackets inside the prompt.',
        '',
        '<instructions>', rules || 'Make the prompt clearer and more specific, keeping its intent, scope, voice and rough length.', '</instructions>',
        '',
        '<draft>', draft, '</draft>',
      ].join('\n'),
    })
    if (!reply.isAnswered) return `Couldn't revise it: ${reply.reason}`
    const revised = unfence(reply.text)
    if (!revised) return "Couldn't revise it: the rewrite came back empty."
    const filled = await $.prompt.fill({ text: revised, mode: 'replace' })
    if (!filled.isFilled) return "Couldn't put the rewrite in the prompt box."
    return undefined
  } finally {
    await update($, revising, () => false)
  }
}

/** Pins the person's last highlighted text, or `typed` when given. Says what happened. */
async function pin($: EngineInterface, typed?: string): Promise<string> {
  const text = typed?.trim() || (await $.ui.selection())?.text.trim()
  if (!text) return 'Nothing to pin: highlight some text first, or type it after /pin. (Reading a highlight needs the fullscreen layout.)'
  const id = String(await $.clock.now())
  await update($, pins, list => [...list, { id, text }])
  return 'Pinned.'
}

export const upTarget = (list: readonly string[], i: number | null) =>
  list.length === 0 ? null : i === null ? list.length - 1 : i > 0 ? i - 1 : null
export const downTarget = (list: readonly string[], i: number | null) =>
  i !== null && i < list.length - 1 ? i + 1 : null

/** Scrolls one reply up or down. Returns a message when it couldn't. */
async function step($: EngineInterface, way: 'up' | 'down'): Promise<string | undefined> {
  const i = await read($, at)
  const target = way === 'up' ? upTarget(order, i) : downTarget(order, i)
  if (target === null) {
    if (order.length === 0) return 'No reply to jump to yet.'
    return way === 'up' ? 'Already at the oldest reply.' : 'Already at the newest reply.'
  }
  try {
    const moved = await $.ui.scroll({ to: { requestId: order[target]! }, block: 'start' })
    if ('deny' in moved && moved.deny) return `Couldn't scroll there: ${moved.deny}`
    await update($, at, () => target)
    return undefined
  } catch (error) {
    return `Couldn't scroll there: ${String(error)}`
  }
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'pin', description: 'Pin your highlighted text, or the text after /pin, above the prompt' })
    await $.command.register({ name: 'unpin', description: 'Clear all pins' })
    await $.command.register({ name: 'up', description: "Scroll to the start of Claude's previous reply" })
    await $.command.register({ name: 'down', description: "Scroll to the start of Claude's next reply" })
    await $.command.register({ name: 'speak', description: "Read Claude's last reply aloud. /speak 3 for the third-to-last, /speak stop, /speak voice to switch voices, /speak setup to install the natural voice" })
    return next(e)
  })

  on('command.run', { command: 'pin' }, async ($, e) => ({ text: await pin($, e.args) }))
  on('command.run', { command: 'unpin' }, async $ => {
    await update($, pins, () => [])
    return { text: 'Pins cleared.' }
  })
  for (const way of ['up', 'down'] as const) {
    on('command.run', { command: way }, async $ => {
      const said = await step($, way)
      return said ? { text: said } : {}
    })
  }

  on('command.run', { command: 'speak' }, async ($, e) => {
    if (e.args.trim() === 'stop') {
      await stop($)
      return { text: 'Stopped.' }
    }
    const words = e.args.trim().split(/\s+/).filter(Boolean)
    if (words[0]?.toLowerCase() === 'voice') return { text: await setVoice($, words.slice(1)) }
    if (words[0]?.toLowerCase() === 'setup') {
      $.ui.toast('Installing the Kokoro voice (about 350 MB). This can take a few minutes.')
      const setup = `${$.plugin.root}/speak/setup.sh`
      const done = await $.process.run(['/bin/sh', setup], { timeoutMs: TEN_MINUTES }).catch(error => ({ exitCode: 1, stdout: '', stderr: String(error) }))
      return {
        text: done.exitCode === 0
          ? 'The Kokoro voice is installed. /speak voice kokoro makes it the default.'
          : `Setup didn't finish: ${(done.stderr || done.stdout).trim().split('\n').at(-1) ?? ''}. You can run it from a terminal instead: sh "${setup}"`,
      }
    }
    const parsed = parseArgs(e.args)
    if ('error' in parsed) return { text: parsed.error }
    const said = await speakBack($, parsed.back, parsed.sound)
    if (said) return { text: said }
    const which = parsed.back === 1 ? 'the last reply' : `reply ${parsed.back} from the end`
    return { text: `Reading ${which} aloud. /speak stop to stop.` }
  })

  on('ui.render', { component: 'AssistantMessage' }, async (_$, e, next) => {
    if (e.props.isFirstOfReply && !seen.has(e.requestId)) {
      seen.add(e.requestId)
      order.push(e.requestId)
    }
    return next(e)
  })

  on('prompt.submit', async ($, e, next) => {
    if (e.command || e.isMeta) return next(e)
    const text = e.text.trim()
    if (isStopAsk(text)) {
      await stop($)
      return { drop: 'Stopped.' }
    }
    const toRevise = stripRevise(text)
    if (toRevise !== undefined) {
      if (!toRevise) return { drop: 'Type a prompt before /revise, or press ✎ revise.' }
      // The box empties as the prompt is sent; the rewrite fills it again.
      void revise($, toRevise).then(said => {
        if (said) {
          $.ui.toast(said)
          void $.prompt.fill({ text: toRevise, mode: 'replace' })
        }
      })
      return { drop: 'Revising: the rewrite will appear in the prompt box.' }
    }
    const rest = stripMarker(text)
    if (rest === '') {
      const said = await speakBack($, 1)
      return { drop: said ?? 'Reading the last reply aloud. /speak stop to stop.' }
    }
    if (rest !== undefined) {
      readNextAnswer = true
      return next({ ...e, text: rest })
    }
    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    if (e.agentId === undefined) {
      await update($, at, () => null) // a new reply starts ↑ over from the newest
      await update($, turns, n => n + 1)
      if (readNextAnswer) {
        readNextAnswer = false
        if (!e.isAborted && e.answer.trim()) await say($, e.answer)
      }
    }
    return next(e)
  })

  // The band: pinned text first, one per line, then one row of buttons.
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e)
    await read($, turns)
    const list = await read($, pins)
    const open = await read($, expanded)
    const i = await read($, at)
    const isPlaying = await read($, playing)
    const isRevising = await read($, revising)
    const canUp = upTarget(order, i) !== null
    const canDown = downTarget(order, i) !== null
    const { Box, Button, Text } = $.ui.resolve(e)

    const toast = (said: string | undefined) => {
      if (said) $.ui.toast(said)
    }
    const speakPress = async () => {
      if (await read($, playing)) return stop($)
      const messages = await $.session.messages()
      if ('deny' in messages) return $.ui.toast(`Couldn't read the conversation: ${messages.deny}`)
      const all = replies(messages)
      if (all.length === 0) return $.ui.toast('No reply to read yet.')
      await say($, all.at(-1)!.at(-1)!)
    }

    const gap = () => <Text>   </Text>
    const buttons = [
      <Button key="pin-selection" plain label="📌 pin selection" onPress={async () => {
        const said = await pin($)
        if (said !== 'Pinned.') $.ui.toast(said)
      }} />,
      canUp ? <Button key="up" plain label="↑ up" onPress={async () => toast(await step($, 'up'))} /> : null,
      canDown ? <Button key="down" plain label="↓ down" onPress={async () => toast(await step($, 'down'))} /> : null,
      <Button key="speak" plain label={isPlaying ? '■ stop' : '🔊 speak'} onPress={speakPress} />,
      <Button key="revise" plain label={isRevising ? '✎ revising…' : '✎ revise'} onPress={async () => toast(await revise($))} />,
    ].filter(b => b !== null)

    return (
      <Box flexDirection="column">
        {list.map(p => {
          const isOpen = open === p.id
          const short = p.text.length > PREVIEW && !isOpen
          const shown = short ? `${p.text.slice(0, PREVIEW).replace(/\s+/g, ' ')}…` : p.text
          return (
            <Box flexDirection="row">
              <Button key={`x-${p.id}`} plain label="×" onPress={() => update($, pins, all => all.filter(o => o.id !== p.id))} />
              <Text> </Text>
              {p.text.length > PREVIEW ? (
                <Button key={`open-${p.id}`} plain onPress={() => update($, expanded, cur => (cur === p.id ? null : p.id))}>
                  {shown}
                </Button>
              ) : (
                <Text>{shown}</Text>
              )}
            </Box>
          )
        })}
        <Box flexDirection="row">{buttons.flatMap((b, n) => (n === 0 ? [b] : [gap(), b]))}</Box>
      </Box>
    )
  })
}
