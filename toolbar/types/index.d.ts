export type Pin = { id: string; text: string }

declare module 'claude-code' {
  interface PluginState {
    toolbar: {
      pins: Pin[]
      expanded: string | null
      at: number | null
      turns: number
      playing: boolean
      revising: boolean
    }
  }
}
