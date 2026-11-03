import type { Register } from 'claude-code'

// /top: jump to the first line of Claude's latest reply, instead of the bottom.
export const register: Register = on => {
  // Replies in the order they first appeared. A row drawn again when it scrolls back
  // into view keeps its place, so the last one here stays the newest reply.
  const seen = new Set<string>()
  let latest: string | undefined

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
    if (!latest) return { text: 'No reply to jump to yet.' }
    try {
      const moved = await $.ui.scroll({ to: { requestId: latest }, block: 'start' })
      return 'deny' in moved && moved.deny ? { text: `Couldn't scroll there: ${moved.deny}` } : {}
    } catch (error) {
      return { text: `Couldn't scroll there: ${String(error)}` }
    }
  })
}
