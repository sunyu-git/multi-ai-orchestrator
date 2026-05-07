export type TaskState = 'queued' | 'planning' | 'building' | 'done' | 'failed'

export interface Task {
  id: number
  description: string
  state: TaskState
  plan: string | null
  output: string | null
  error: string | null
  retries: number
  created_at: string
  updated_at: string
}

export interface StateChangeMessage {
  type: 'state_change'
  task: Task
}
