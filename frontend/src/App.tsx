import { useState, useCallback, useEffect } from 'react'
import type { Task } from './types'
import { useWebSocket } from './hooks/useWebSocket'
import { KanbanBoard } from './components/KanbanBoard'
import { TaskForm } from './components/TaskForm'

const API_BASE = '/api'

async function fetchTasks(): Promise<Task[]> {
  const res = await fetch(`${API_BASE}/tasks`)
  return res.json()
}

async function createTask(description: string): Promise<Task> {
  const res = await fetch(`${API_BASE}/tasks`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ description }),
  })
  const data = await res.json()
  return data.task
}

export default function App() {
  const [tasks, setTasks] = useState<Task[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    fetchTasks()
      .then(setTasks)
      .finally(() => setLoading(false))
  }, [])

  const onTaskUpdate = useCallback((updated: Task) => {
    setTasks((prev) => {
      const idx = prev.findIndex((t) => t.id === updated.id)
      if (idx >= 0) {
        const next = [...prev]
        next[idx] = updated
        return next
      }
      return [updated, ...prev]
    })
  }, [])

  const { connected } = useWebSocket(onTaskUpdate)

  const handleSubmit = async (description: string) => {
    await createTask(description)
    // WebSocket 会推送新任务，但为保险起见也刷新一下
    const all = await fetchTasks()
    setTasks(all)
  }

  return (
    <div className="min-h-screen p-6 max-w-[1400px] mx-auto">
      <header className="mb-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold text-white">多AI协同编排器</h1>
            <p className="text-sm text-slate-400 mt-1">
              Claude 规划 → Codex 构建 → 实时看板
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span
              className={`w-2 h-2 rounded-full ${
                connected ? 'bg-emerald-400' : 'bg-red-400'
              }`}
            />
            <span className="text-xs text-slate-500">
              {connected ? '已连接' : '连接中...'}
            </span>
          </div>
        </div>
      </header>

      <TaskForm onSubmit={handleSubmit} />

      {loading ? (
        <div className="text-center py-20 text-slate-500">加载中...</div>
      ) : (
        <KanbanBoard tasks={tasks} />
      )}
    </div>
  )
}
