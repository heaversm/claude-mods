import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

// ↑ up and ↓ down (or /up and /down): step through Claude's replies one at a time,
// landing on each reply's first line. The first ↑ goes to the newest reply; each
// further ↑ goes one older. A new reply starts over from the newest.

// Reply ids in the order they first appeared. A row drawn again when it scrolls
// back into view keeps its place, so the last id stays the newest reply. Plain
// variables: drawing can't write state, so the band redraws off `turns` instead.
const list: string[] = []
const seen = new Set<string>()
// Index into `list` of the reply last jumped to; null until ↑ is first pressed.
const at = atom({ plugin: 'reply-top', key: 'at' } as const, null as number | null)
// Bumped as each turn ends, so the band redraws with the new reply counted.
const turns = atom({ plugin: 'reply-top', key: 'turns' } as const, 0)

const upTarget = (list: readonly string[], i: number | null) =>
  list.length === 0 ? null : i === null ? list.length - 1 : i > 0 ? i - 1 : null
const downTarget = (list: readonly string[], i: number | null) =>
  i !== null && i < list.length - 1 ? i + 1 : null

/** Scrolls one reply up or down. Returns a message when it couldn't. */
async function step($: EngineInterface, way: 'up' | 'down'): Promise<string | undefined> {
  const i = await read($, at)
  const target = way === 'up' ? upTarget(list, i) : downTarget(list, i)
  if (target === null) {
    if (list.length === 0) return 'No reply to jump to yet.'
    return way === 'up' ? 'Already at the oldest reply.' : 'Already at the newest reply.'
  }
  try {
    const moved = await $.ui.scroll({ to: { requestId: list[target] }, block: 'start' })
    if ('deny' in moved && moved.deny) return `Couldn't scroll there: ${moved.deny}`
    await update($, at, () => target)
    return undefined
  } catch (error) {
    return `Couldn't scroll there: ${String(error)}`
  }
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'up', description: "Scroll to the start of Claude's previous reply" })
    await $.command.register({ name: 'down', description: "Scroll to the start of Claude's next reply" })
    return next(e)
  })

  on('ui.render', { component: 'AssistantMessage' }, async (_$, e, next) => {
    if (e.props.isFirstOfReply && !seen.has(e.requestId)) {
      seen.add(e.requestId)
      list.push(e.requestId)
    }
    return next(e)
  })

  // A new reply starts ↑ over from the newest.
  on('turn.complete', async ($, e, next) => {
    await update($, at, () => null)
    await update($, turns, n => n + 1)
    return next(e)
  })

  for (const way of ['up', 'down'] as const) {
    on('command.run', { command: way }, async $ => {
      const said = await step($, way)
      return said ? { text: said } : {}
    })
  }

  // The buttons sit above the prompt, each only when there's somewhere to go;
  // anything other mods draw there stays beside them.
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e)
    await read($, turns)
    const i = await read($, at)
    const canUp = upTarget(list, i) !== null
    const canDown = downTarget(list, i) !== null
    if (!canUp && !canDown) return next(e)

    const beside = await next(e)
    const { Box, Button, Text } = $.ui.resolve(e)
    const press = (way: 'up' | 'down') => async () => {
      const said = await step($, way)
      if (said) $.ui.toast(said)
    }
    return (
      <Box flexDirection="row" alignItems="flex-end">
        {canUp ? <Button key="up" plain label="↑ up" onPress={press('up')} /> : null}
        {canUp && canDown ? <Text>  </Text> : null}
        {canDown ? <Button key="down" plain label="↓ down" onPress={press('down')} /> : null}
        <Text>   </Text>
        {beside}
      </Box>
    )
  })
}
