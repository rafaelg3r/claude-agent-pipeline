export type Role =
  | 'orquestrador'
  | 'criador'
  | 'analista'
  | 'critico'
  | 'implementador'

/** One agent of the pipeline as last read from $.agent.list(). */
export type AgentSnap = {
  role: Role
  isRunning: boolean
  tokens: number
  usd: number
}

declare module 'claude-code' {
  interface PluginState {
    pipeline: {
      agents: Shaped<Record<string, AgentSnap>>
      totalUsd: number
      isEnabled: boolean
    }
  }
}
