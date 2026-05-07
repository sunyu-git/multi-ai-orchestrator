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

function StatsBar({ tasks }: { tasks: Task[] }) {
  const total = tasks.length
  const active = tasks.filter((t) => ['planning', 'building', 'documenting'].includes(t.state)).length
  const waiting = tasks.filter((t) => ['queued', 'confirming', 'testing'].includes(t.state)).length
  const done = tasks.filter((t) => t.state === 'done').length
  const failed = tasks.filter((t) => t.state === 'failed').length
  const repairing = tasks.filter((t) => t.state === 'repairing').length

  const stats = [
    { label: '总计', value: total, color: 'text-slate-300' },
    { label: '执行中', value: active, color: 'text-blue-400' },
    { label: '等待中', value: waiting, color: 'text-yellow-400' },
    { label: '修复中', value: repairing, color: 'text-orange-400' },
    { label: '已完成', value: done, color: 'text-emerald-400' },
    { label: '失败', value: failed, color: 'text-red-400' },
  ]

  return (
    <div className="flex items-center gap-4 mb-4 px-1">
      {stats.map((s) => (
        <div key={s.label} className="flex items-center gap-1.5">
          <span className={`text-lg font-bold font-mono ${s.color}`}>{s.value}</span>
          <span className="text-xs text-slate-500">{s.label}</span>
        </div>
      ))}
    </div>
  )
}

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

  if (tasks.length === 0) {
    return (
      <div className="text-center py-16">
        <div className="text-4xl mb-4">📋</div>
        <p className="text-slate-400 text-sm mb-1">暂无任务</p>
        <p className="text-slate-600 text-xs">在下方输入任务描述开始第一个任务</p>
      </div>
    )
  }

  return (
    <div>
      <StatsBar tasks={tasks} />
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 lg:grid-cols-7 xl:grid-cols-9 gap-3">
        {grouped.map((col) => (
          <div key={col.key} className="min-h-[180px]">
            <div className={`border-b-2 ${col.color} mb-3 pb-2`}>
              <h2 className="text-xs font-semibold text-slate-300 truncate">
                {col.title}
                {col.tasks.length > 0 && (
                  <span className="ml-1 text-xs text-slate-500">
                    ({col.tasks.length})
                  </span>
                )}
              </h2>
            </div>
            <div className="space-y-2">
              {col.tasks.length === 0 ? (
                <p className="text-xs text-slate-700 text-center py-6">-</p>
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
    </div>
  )
}
