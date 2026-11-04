import type { EngineInterface, Register } from 'claude-code'

// /top and the ↑ top button: jump to the first line of Claude's latest reply, instead of the bottom.
// Replies in the order they first appeared. A row drawn again when it scrolls back
// into view keeps its place, so the last one here stays the newest reply.
const seen = new Set<string>()
let latest: string | undefined

/** Scrolls to the latest reply. Returns a message when it couldn't. */
async function jump($: EngineInterface): Promise<string | undefined> {
  if (!latest) return 'No reply to jump to yet.'
  try {
    const moved = await $.ui.scroll({ to: { requestId: latest }, block: 'start' })
    return 'deny' in moved && moved.deny ? `Couldn't scroll there: ${moved.deny}` : undefined
  } catch (error) {
    return `Couldn't scroll there: ${String(error)}`
  }
}


export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'top', description: "Scroll to the start of Claude's latest reply" })
    return next(e)
  })

  on('ui.render', { component: 'AssistantMessage' }, async (_$, e, next) => {
    if (e.props.isFirstOfReply && !seen.has(e.requestId)) {
      seen.add(e.requestId)
      latest = e.requestId
    }
    return next(e)
  })

  on('command.run', { command: 'top' }, async $ => {
    const said = await jump($)
    return said ? { text: said } : {}
  })

  // The button sits above the prompt; anything other mods draw there stays beside it.
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e)
    const beside = await next(e)
    const { Box, Button, Text } = $.ui.resolve(e)
    return (
      <Box flexDirection="row" alignItems="flex-end">
        <Button
          key="top"
          plain
          label="↑ top"
          onPress={async () => {
            const said = await jump($)
            if (said) $.ui.toast(said)
          }}
        />
        <Text>   </Text>
        {beside}
      </Box>
    )
  })
}
