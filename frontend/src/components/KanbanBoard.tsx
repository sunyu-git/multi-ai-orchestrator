import type { Task, TaskState } from '../types'
import { TaskCard } from './TaskCard'

// 5 列分组
interface ColumnGroup {
  key: string
  title: string
  dot: string
  states: TaskState[]
}

const COLUMNS: ColumnGroup[] = [
  { key: 'queued',  title: '排队',   dot: 'bg-slate-400',   states: ['queued'] },
  { key: 'active',  title: '进行中', dot: 'bg-blue-400',    states: ['planning', 'confirming', 'building', 'documenting'] },
  { key: 'testing', title: '测试',   dot: 'bg-cyan-400',    states: ['testing'] },
  { key: 'repair',  title: '修复',   dot: 'bg-orange-400',  states: ['repairing'] },
  { key: 'done',    title: '完成',   dot: 'bg-emerald-400', states: ['done', 'failed'] },
]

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
    tasks: tasks.filter(t => col.states.includes(t.state)),
  }))

  return (
    <div className="flex-1 min-h-0 grid grid-cols-5 gap-3">
      {grouped.map(col => (
        <div key={col.key} className="flex flex-col min-h-0">
          {/* 列头 */}
          <div className="flex items-center gap-2 px-1 mb-2 shrink-0">
            <span className={`w-2 h-2 rounded-full ${col.dot}`} />
            <span className="text-xs font-medium text-slate-400">{col.title}</span>
            <span className="text-[11px] text-slate-600 font-mono">{col.tasks.length}</span>
          </div>
          {/* 卡片列表 — 内部滚动 */}
          <div className="flex-1 min-h-0 overflow-y-auto space-y-2 pr-1">
            {col.tasks.length === 0 ? (
              <div className="h-10 rounded-lg border border-dashed border-slate-700/50 flex items-center justify-center">
                <span className="text-[10px] text-slate-700">空</span>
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
  )
}
