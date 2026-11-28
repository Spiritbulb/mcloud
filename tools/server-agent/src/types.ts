import type { AgentContainer, AgentFeature, AgentStats, RunContainerInput } from '@mcloud/agent-protocol/types'
import type { createAuthenticator } from './auth'

export type DockerClient = {
  version(): Promise<{ running: boolean; version?: string } | null>
  list(): Promise<AgentContainer[]>
  run(input: RunContainerInput): Promise<AgentContainer>
  action(name: string, action: 'start' | 'stop' | 'restart'): Promise<void>
  remove(name: string): Promise<void>
  logs(name: string, tail: number): Promise<string[]>
}

export type AgentDeps = {
  auth: ReturnType<typeof createAuthenticator> | null
  version: string
  startedAt: number
  features: AgentFeature[]
  docker: DockerClient
  stats: { snapshot(): Promise<AgentStats> }
}
