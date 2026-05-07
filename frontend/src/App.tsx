import { useState, useCallback, useEffect } from 'react'
import type { Task } from './types'
import { useWebSocket } from './hooks/useWebSocket'
import type { StreamChunk } from './hooks/useWebSocket'
import { KanbanBoard } from './components/KanbanBoard'
import { TaskForm } from './components/TaskForm'
import { SettingsDrawer } from './components/SettingsPage'

const API_BASE = '/api'

async function fetchTasks(): Promise<Task[]> {
  const res = await fetch(`${API_BASE}/tasks`)
  if (!res.ok) { console.error('[API] GET /tasks 失败:', res.status); return [] }
  return res.json()
}

async function createTask(description: string): Promise<{ task?: Task; error?: string; message?: string } | null> {
  const res = await fetch(`${API_BASE}/tasks`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ description }),
  })
  if (!res.ok) { console.error('[API] POST /tasks 失败:', res.status); return null }
  return res.json()
}

async function submitTestResult(taskId: number, passed: boolean, notes: string): Promise<Task | null> {
  const res = await fetch(`${API_BASE}/tasks/${taskId}/test`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ passed, notes }),
  })
  if (!res.ok) return null
  return (await res.json()).task
}

async function retryTask(taskId: number): Promise<Task | null> {
  const res = await fetch(`${API_BASE}/tasks/${taskId}/retry`, { method: 'POST' })
  if (!res.ok) return null
  return (await res.json()).task
}

async function confirmReply(taskId: number, reply: string): Promise<Task | null> {
  const res = await fetch(`${API_BASE}/tasks/${taskId}/confirm-reply`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ reply }),
  })
  if (!res.ok) return null
  return (await res.json()).task
}

async function confirmSkip(taskId: number): Promise<Task | null> {
  const res = await fetch(`${API_BASE}/tasks/${taskId}/confirm-skip`, { method: 'POST' })
  if (!res.ok) return null
  return (await res.json()).task
}

async function resumeTask(taskId: number): Promise<Task | null> {
  const res = await fetch(`${API_BASE}/tasks/${taskId}/resume`, { method: 'POST' })
  if (!res.ok) return null
  return (await res.json()).task
}

async function pauseTask(taskId: number): Promise<Task | null> {
  const res = await fetch(`${API_BASE}/tasks/${taskId}/pause`, { method: 'POST' })
  if (!res.ok) return null
  const data = await res.json()
  return data.task || null
}

async function stopTask(taskId: number): Promise<Task | null> {
  const res = await fetch(`${API_BASE}/tasks/${taskId}/stop`, { method: 'POST' })
  if (!res.ok) return null
  const data = await res.json()
  return data.task || null
}

async function deleteTask(taskId: number): Promise<boolean> {
  const res = await fetch(`${API_BASE}/tasks/${taskId}/delete`, { method: 'POST' })
  return res.ok
}

export default function App() {
  const [tasks, setTasks] = useState<Task[]>([])
  const [loading, setLoading] = useState(true)
  const [streams, setStreams] = useState<Record<number, string>>({})
  const [showSettings, setShowSettings] = useState(false)

  useEffect(() => {
    fetchTasks().then(setTasks).finally(() => setLoading(false))
  }, [])

  const onTaskUpdate = useCallback((updated: Task) => {
    setTasks((prev) => {
      const idx = prev.findIndex((t) => t.id === updated.id)
      if (idx >= 0) { const next = [...prev]; next[idx] = updated; return next }
      return [updated, ...prev]
    })
    if (['done', 'failed', 'testing', 'repairing'].includes(updated.state)) {
      setStreams((prev) => { const next = { ...prev }; delete next[updated.id]; return next })
    }
  }, [])

  const onStreamChunk = useCallback((chunk: StreamChunk) => {
    setStreams((prev) => ({ ...prev, [chunk.task_id]: (prev[chunk.task_id] || '') + chunk.chunk }))
  }, [])

  const { connected } = useWebSocket(onTaskUpdate, onStreamChunk)

  const handleSubmit = async (description: string) => {
    const result = await createTask(description)
    if (!result) return { error: '创建任务失败' }
    if (result.error === 'duplicate') return { error: 'duplicate', message: result.message }
    const all = await fetchTasks()
    setTasks(all)
    return {}
  }

  const handleTestPass = async (taskId: number, notes: string) => {
    const task = await submitTestResult(taskId, true, notes)
    if (task) setTasks((prev) => prev.map((t) => (t.id === taskId ? task : t)))
  }
  const handleTestFail = async (taskId: number, notes: string) => {
    const task = await submitTestResult(taskId, false, notes)
    if (task) setTasks((prev) => prev.map((t) => (t.id === taskId ? task : t)))
  }
  const handleRetry = async (taskId: number) => {
    const task = await retryTask(taskId)
    if (task) setTasks((prev) => prev.map((t) => (t.id === taskId ? task : t)))
  }
  const handleConfirmReply = async (taskId: number, reply: string) => {
    const task = await confirmReply(taskId, reply)
    if (task) setTasks((prev) => prev.map((t) => (t.id === taskId ? task : t)))
  }
  const handleConfirmSkip = async (taskId: number) => {
    const task = await confirmSkip(taskId)
    if (task) setTasks((prev) => prev.map((t) => (t.id === taskId ? task : t)))
  }
  const handleResume = async (taskId: number) => {
    const task = await resumeTask(taskId)
    if (task) setTasks((prev) => prev.map((t) => (t.id === taskId ? task : t)))
  }
  const handlePause = async (taskId: number) => {
    const task = await pauseTask(taskId)
    if (task) setTasks((prev) => prev.map((t) => (t.id === taskId ? task : t)))
  }
  const handleStop = async (taskId: number) => {
    const task = await stopTask(taskId)
    if (task) setTasks((prev) => prev.map((t) => (t.id === taskId ? task : t)))
  }
  const handleDelete = async (taskId: number) => {
    const ok = await deleteTask(taskId)
    if (ok) setTasks((prev) => prev.filter((t) => t.id !== taskId))
  }

  // 统计
  const active = tasks.filter(t => ['planning', 'confirming', 'building'].includes(t.state)).length
  const waiting = tasks.filter(t => ['queued', 'testing', 'documenting'].includes(t.state)).length
  const paused = tasks.filter(t => t.state === 'paused').length
  const done = tasks.filter(t => t.state === 'done').length
  const failed = tasks.filter(t => t.state === 'failed' || t.state === 'stopped').length

  return (
    <div className="h-screen flex flex-col overflow-hidden">
      {/* ── 顶部栏 ── */}
      <header className="shrink-0 border-b border-slate-800 px-4 py-2.5">
        <div className="flex items-center gap-4">
          {/* 标题 */}
          <h1 className="text-sm font-semibold text-white shrink-0">多AI协同编排器</h1>

          {/* 统计 */}
          <div className="flex items-center gap-3 text-[11px]">
            <span className="text-slate-500">共 <span className="text-slate-300 font-mono">{tasks.length}</span></span>
            <span className="text-blue-400/80">执行中 {active}</span>
            <span className="text-yellow-400/80">等待 {waiting}</span>
            <span className="text-emerald-400/80">完成 {done}</span>
            {failed > 0 && <span className="text-red-400/80">失败 {failed}</span>}
          </div>

          {/* 任务输入 */}
          <div className="flex-1 max-w-xl">
            <TaskForm onSubmit={handleSubmit} />
          </div>

          {/* 右侧 */}
          <div className="flex items-center gap-2 shrink-0">
            <button onClick={() => setShowSettings(true)}
              className="text-[11px] text-slate-500 hover:text-slate-300 transition-colors px-2 py-1">
              配置
            </button>
            <span className={`w-1.5 h-1.5 rounded-full ${connected ? 'bg-emerald-400' : 'bg-red-400'}`} />
          </div>
        </div>
      </header>

      {/* ── 看板主体 ── */}
      <main className="flex-1 min-h-0 p-3">
        {loading ? (
          <div className="flex items-center justify-center h-full text-slate-500 text-sm">加载中...</div>
        ) : tasks.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full gap-2">
            <p className="text-slate-500 text-sm">暂无任务</p>
            <p className="text-slate-600 text-xs">在顶部输入任务描述开始</p>
          </div>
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
            onPause={handlePause}
            onStop={handleStop}
            onDelete={handleDelete}
          />
        )}
      </main>

      {/* ── 设置抽屉 ── */}
      <SettingsDrawer open={showSettings} onClose={() => setShowSettings(false)} />
    </div>
  )
}
