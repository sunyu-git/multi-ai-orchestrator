import { useState, useCallback, useEffect } from 'react'
import type { Task } from './types'
import { useWebSocket } from './hooks/useWebSocket'
import type { StreamChunk } from './hooks/useWebSocket'
import { KanbanBoard } from './components/KanbanBoard'
import { TaskForm } from './components/TaskForm'
import { SettingsPage } from './components/SettingsPage'

const API_BASE = '/api'

async function fetchTasks(): Promise<Task[]> {
  const res = await fetch(`${API_BASE}/tasks`)
  if (!res.ok) {
    console.error('[API] GET /tasks 失败:', res.status, res.statusText)
    return []
  }
  return res.json()
}

async function createTask(description: string): Promise<{ task?: Task; error?: string; message?: string } | null> {
  const res = await fetch(`${API_BASE}/tasks`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ description }),
  })
  if (!res.ok) {
    console.error('[API] POST /tasks 失败:', res.status, res.statusText)
    return null
  }
  return res.json()
}

async function submitTestResult(taskId: number, passed: boolean, notes: string): Promise<Task | null> {
  const res = await fetch(`${API_BASE}/tasks/${taskId}/test`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ passed, notes }),
  })
  if (!res.ok) {
    console.error('[API] POST /tasks/test 失败:', res.status, res.statusText)
    return null
  }
  const data = await res.json()
  return data.task
}

async function retryTask(taskId: number): Promise<Task | null> {
  const res = await fetch(`${API_BASE}/tasks/${taskId}/retry`, {
    method: 'POST',
  })
  if (!res.ok) {
    console.error('[API] POST /tasks/retry 失败:', res.status, res.statusText)
    return null
  }
  const data = await res.json()
  return data.task
}

async function confirmReply(taskId: number, reply: string): Promise<Task | null> {
  const res = await fetch(`${API_BASE}/tasks/${taskId}/confirm-reply`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ reply }),
  })
  if (!res.ok) {
    console.error('[API] POST /tasks/confirm-reply 失败:', res.status, res.statusText)
    return null
  }
  const data = await res.json()
  return data.task
}

async function confirmSkip(taskId: number): Promise<Task | null> {
  const res = await fetch(`${API_BASE}/tasks/${taskId}/confirm-skip`, {
    method: 'POST',
  })
  if (!res.ok) {
    console.error('[API] POST /tasks/confirm-skip 失败:', res.status, res.statusText)
    return null
  }
  const data = await res.json()
  return data.task
}

async function resumeTask(taskId: number): Promise<Task | null> {
  const res = await fetch(`${API_BASE}/tasks/${taskId}/resume`, {
    method: 'POST',
  })
  if (!res.ok) {
    console.error('[API] POST /tasks/resume 失败:', res.status, res.statusText)
    return null
  }
  const data = await res.json()
  return data.task
}

async function deleteTask(taskId: number): Promise<boolean> {
  const res = await fetch(`${API_BASE}/tasks/${taskId}/delete`, {
    method: 'POST',
  })
  return res.ok
}

type Page = 'dashboard' | 'settings'

export default function App() {
  const [page, setPage] = useState<Page>('dashboard')
  const [tasks, setTasks] = useState<Task[]>([])
  const [loading, setLoading] = useState(true)
  const [streams, setStreams] = useState<Record<number, string>>({})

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
    // 任务完成或失败时清除流式缓冲
    if (['done', 'failed', 'testing', 'repairing'].includes(updated.state)) {
      setStreams((prev) => {
        const next = { ...prev }
        delete next[updated.id]
        return next
      })
    }
  }, [])

  const onStreamChunk = useCallback((chunk: StreamChunk) => {
    setStreams((prev) => ({
      ...prev,
      [chunk.task_id]: (prev[chunk.task_id] || '') + chunk.chunk,
    }))
  }, [])

  const { connected } = useWebSocket(onTaskUpdate, onStreamChunk)

  const handleSubmit = async (description: string) => {
    const result = await createTask(description)
    if (!result) {
      console.error('[App] 创建任务失败，检查后端日志')
      return { error: '创建任务失败' }
    }
    if (result.error === 'duplicate') {
      return { error: 'duplicate', message: result.message }
    }
    const all = await fetchTasks()
    setTasks(all)
    return {}
  }

  const handleTestPass = async (taskId: number, notes: string) => {
    const task = await submitTestResult(taskId, true, notes)
    if (task) {
      setTasks((prev) => prev.map((t) => (t.id === taskId ? task : t)))
    }
  }

  const handleTestFail = async (taskId: number, notes: string) => {
    const task = await submitTestResult(taskId, false, notes)
    if (task) {
      setTasks((prev) => prev.map((t) => (t.id === taskId ? task : t)))
    }
  }

  const handleRetry = async (taskId: number) => {
    const task = await retryTask(taskId)
    if (task) {
      setTasks((prev) => prev.map((t) => (t.id === taskId ? task : t)))
    }
  }

  const handleConfirmReply = async (taskId: number, reply: string) => {
    const task = await confirmReply(taskId, reply)
    if (task) {
      setTasks((prev) => prev.map((t) => (t.id === taskId ? task : t)))
    }
  }

  const handleConfirmSkip = async (taskId: number) => {
    const task = await confirmSkip(taskId)
    if (task) {
      setTasks((prev) => prev.map((t) => (t.id === taskId ? task : t)))
    }
  }

  const handleResume = async (taskId: number) => {
    const task = await resumeTask(taskId)
    if (task) {
      setTasks((prev) => prev.map((t) => (t.id === taskId ? task : t)))
    }
  }

  const handleDelete = async (taskId: number) => {
    const ok = await deleteTask(taskId)
    if (ok) {
      setTasks((prev) => prev.filter((t) => t.id !== taskId))
    }
  }

  if (page === 'settings') {
    return <SettingsPage onBack={() => setPage('dashboard')} />
  }

  return (
    <div className="min-h-screen p-4 max-w-[1800px] mx-auto">
      <header className="flex items-center justify-between mb-4">
        <h1 className="text-lg font-semibold text-white">多AI协同编排器</h1>
        <div className="flex items-center gap-3">
          <button
            onClick={() => setPage('settings')}
            className="text-[11px] text-slate-500 hover:text-slate-300 transition-colors"
          >
            配置
          </button>
          <span className={`w-1.5 h-1.5 rounded-full ${connected ? 'bg-emerald-400' : 'bg-red-400'}`} />
        </div>
      </header>

      {loading ? (
        <div className="text-center py-20 text-slate-500">加载中...</div>
      ) : (
        <KanbanBoard
          tasks={tasks}
          streams={streams}
          onTestPass={handleTestPass}
          onTestFail={handleTestFail}
          onRetry={handleRetry}
          onConfirmReply={handleConfirmReply}
          onConfirmSkip={handleConfirmSkip}
          onResume={handleResume}
          onDelete={handleDelete}
        />
      )}

      <div className="mt-6">
        <TaskForm onSubmit={handleSubmit} />
      </div>
    </div>
  )
}
