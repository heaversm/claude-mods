export type ReplyIndex = number | null

declare module 'claude-code' {
  interface PluginState {
    'reply-top': { at: ReplyIndex; turns: number }
  }
}
