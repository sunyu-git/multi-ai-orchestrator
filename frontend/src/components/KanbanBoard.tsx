import type { Task, TaskState } from '../types'
import { TaskCard } from './TaskCard'

interface Column {
  key: TaskState
  title: string
  dot: string
}

const COLUMNS: Column[] = [
  { key: 'queued',      title: '排队',   dot: 'bg-slate-400' },
  { key: 'planning',    title: '规划',   dot: 'bg-blue-400' },
  { key: 'confirming',  title: '待确认', dot: 'bg-yellow-400' },
  { key: 'building',    title: '构建',   dot: 'bg-amber-400' },
  { key: 'documenting', title: '文档',   dot: 'bg-purple-400' },
  { key: 'testing',     title: '测试',   dot: 'bg-cyan-400' },
  { key: 'repairing',   title: '修复',   dot: 'bg-orange-400' },
  { key: 'done',        title: '完成',   dot: 'bg-emerald-400' },
  { key: 'failed',      title: '失败',   dot: 'bg-red-400' },
]

function StatsBar({ tasks }: { tasks: Task[] }) {
  const active = tasks.filter(t => ['planning', 'building', 'documenting'].includes(t.state)).length
  const waiting = tasks.filter(t => ['queued', 'confirming', 'testing'].includes(t.state)).length
  const done = tasks.filter(t => t.state === 'done').length
  const failed = tasks.filter(t => t.state === 'failed').length

  const items = [
    { label: '总计', value: tasks.length, color: 'text-slate-300' },
    { label: '执行中', value: active, color: 'text-blue-400' },
    { label: '等待中', value: waiting, color: 'text-yellow-400' },
    { label: '完成', value: done, color: 'text-emerald-400' },
    { label: '失败', value: failed, color: 'text-red-400' },
  ]

  return (
    <div className="flex items-center gap-5 mb-3">
      {items.map(s => (
        <div key={s.label} className="flex items-center gap-1.5">
          <span className={`text-base font-bold font-mono ${s.color}`}>{s.value}</span>
          <span className="text-[11px] text-slate-500">{s.label}</span>
        </div>
      ))}
    </div>
  )
}

export function KanbanBoard({
  tasks, streams, onTestPass, onTestFail, onRetry,
  onConfirmReply, onConfirmSkip, onResume, onDelete,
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
  const grouped = COLUMNS.map(col => ({
    ...col,
    tasks: tasks.filter(t => t.state === col.key),
  }))

  if (tasks.length === 0) {
    return (
      <div className="text-center py-20">
        <p className="text-slate-500 text-sm">暂无任务</p>
        <p className="text-slate-600 text-xs mt-1">在下方输入任务描述开始</p>
      </div>
    )
  }

  return (
    <div>
      <StatsBar tasks={tasks} />
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 lg:grid-cols-7 xl:grid-cols-9 gap-2">
        {grouped.map(col => (
          <div key={col.key} className="min-w-0">
            {/* 列头 */}
            <div className="flex items-center gap-1.5 mb-2 px-0.5">
              <span className={`w-1.5 h-1.5 rounded-full ${col.dot}`} />
              <span className="text-[11px] font-medium text-slate-400 truncate">{col.title}</span>
              {col.tasks.length > 0 && (
                <span className="text-[10px] text-slate-600 ml-auto">{col.tasks.length}</span>
              )}
            </div>
            {/* 卡片列表 */}
            <div className="space-y-1.5">
              {col.tasks.length === 0 ? (
                <div className="h-8 rounded bg-slate-800/30 flex items-center justify-center">
                  <span className="text-[10px] text-slate-700">-</span>
                </div>
              ) : (
                col.tasks.map(task => (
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
