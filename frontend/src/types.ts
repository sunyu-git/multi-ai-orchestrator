export type TaskState = 'queued' | 'planning' | 'confirming' | 'building' | 'testing' | 'documenting' | 'repairing' | 'paused' | 'done' | 'failed' | 'stopped'

export interface Task {
  id: number
  description: string
  state: TaskState
  plan: string | null
  output: string | null
  error: string | null
  retries: number
  version: string
  conversation_id: string | null
  test_notes: string | null
  is_priority: boolean
  is_deleted: boolean
  resume_state: TaskState | null
  stage_started_at: string | null
  eta_seconds: number | null
  created_at: string
  updated_at: string
}

export interface StateChangeMessage {
  type: 'state_change'
  task: Task
}

export interface AgentStreamMessage {
  type: 'agent_stream'
  task_id: number
  agent: string
  chunk: string
  phase: string
}

// ── 配置相关类型 ──

export interface AgentConfig {
  path: string
  timeout: number
  prompt_template: string
  api_key: string
  model: string
  base_url: string
  provider: string
  provider_type: string
}

export interface OrchestratorConfig {
  max_retries: number
  poll_interval: number
}

export interface DatabaseConfig {
  path: string
}

export interface ServerConfig {
  host: string
  port: number
}

export interface LoggingConfig {
  level: string
  format: string
}

export interface AppConfig {
  agents: Record<string, AgentConfig>
  orchestrator: OrchestratorConfig
  database: DatabaseConfig
  server: ServerConfig
  logging: LoggingConfig
}

export interface ConfigResponse {
  config: AppConfig
  config_path: string
}

export interface AgentConfigUpdate {
  path?: string
  timeout?: number
  prompt_template?: string
  api_key?: string
  model?: string
  base_url?: string
  provider?: string
  provider_type?: string
}

// ── 代理状态探测 ──

export interface AgentStatus {
  name: string
  connected: boolean
  version: string | null
  model: string | null
  error: string | null
}

export interface AgentsStatusResponse {
  agents: Record<string, AgentStatus>
}

// ── 供应商相关类型 ──

export interface ModelInfo {
  id: string
  name: string
  owned_by: string
}

export interface ProviderInfo {
  id: string
  name: string
  base_url: string
  api_format: string
  default_models: string[]
}

export interface ProvidersResponse {
  providers: ProviderInfo[]
}

export interface ModelsResponse {
  provider: string
  models: ModelInfo[]
}
