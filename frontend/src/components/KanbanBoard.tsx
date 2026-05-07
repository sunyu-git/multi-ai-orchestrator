import type { Task, TaskState } from '../types'
import type { StreamChunk } from '../hooks/useWebSocket'
import { TaskCard } from './TaskCard'

interface Column {
  key: TaskState
  title: string
  color: string
}

const COLUMNS: Column[] = [
  { key: 'queued', title: '排队中', color: 'border-slate-500' },
  { key: 'planning', title: '规划中 (Claude)', color: 'border-blue-500' },
  { key: 'confirming', title: '需求待确认', color: 'border-yellow-500' },
  { key: 'building', title: '构建中 (Codex)', color: 'border-amber-500' },
  { key: 'documenting', title: '文档中 (Writer)', color: 'border-purple-500' },
  { key: 'testing', title: '待测试', color: 'border-cyan-500' },
  { key: 'repairing', title: '待修复', color: 'border-orange-500' },
  { key: 'done', title: '已完成', color: 'border-emerald-500' },
  { key: 'failed', title: '失败', color: 'border-red-500' },
]

export function KanbanBoard({
  tasks,
  streams,
  onTestPass,
  onTestFail,
  onRetry,
  onConfirmReply,
  onConfirmSkip,
  onResume,
  onDelete,
}: {
  tasks: Task[]
  streams: Record<number, string>
  onTestPass: (taskId: number, notes: string) => Promise<void>
  onTestFail: (taskId: number, notes: string) => Promise<void>
  onRetry: (taskId: number) => Promise<void>
  onConfirmReply?: (taskId: number, reply: string) => Promise<void>
  onConfirmSkip?: (taskId: number) => Promise<void>
  onResume?: (taskId: number) => Promise<void>
  onDelete?: (taskId: number) => Promise<void>
}) {
  const grouped = COLUMNS.map((col) => ({
    ...col,
    tasks: tasks.filter((t) => t.state === col.key),
  }))

  return (
    <div className="grid grid-cols-3 md:grid-cols-5 xl:grid-cols-9 gap-3">
      {grouped.map((col) => (
        <div key={col.key} className="min-h-[200px]">
          <div className={`border-b-2 ${col.color} mb-3 pb-2`}>
            <h2 className="text-xs font-semibold text-slate-300 truncate">
              {col.title}
              <span className="ml-1 text-xs text-slate-500">
                ({col.tasks.length})
              </span>
            </h2>
          </div>
          <div className="space-y-2">
            {col.tasks.length === 0 ? (
              <p className="text-xs text-slate-600 text-center py-8">暂无任务</p>
            ) : (
              col.tasks.map((task) => (
                <TaskCard
                  key={task.id}
                  task={task}
                  stream={streams[task.id]}
                  onTestPass={onTestPass}
                  onTestFail={onTestFail}
                  onRetry={onRetry}
                  onConfirmReply={onConfirmReply}
                  onConfirmSkip={onConfirmSkip}
                  onResume={onResume}
                  onDelete={onDelete}
                />
              ))
            )}
          </div>
        </div>
      ))}
    </div>
  )
}
