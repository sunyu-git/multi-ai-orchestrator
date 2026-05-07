import type { Task, TaskState } from '../types'
import { TaskCard } from './TaskCard'

interface Column {
  key: TaskState
  title: string
  color: string
}

const COLUMNS: Column[] = [
  { key: 'queued', title: '排队中', color: 'border-slate-500' },
  { key: 'planning', title: '规划中 (Claude)', color: 'border-blue-500' },
  { key: 'building', title: '构建中 (Codex)', color: 'border-amber-500' },
  { key: 'done', title: '已完成', color: 'border-emerald-500' },
  { key: 'failed', title: '失败', color: 'border-red-500' },
]

export function KanbanBoard({ tasks }: { tasks: Task[] }) {
  const grouped = COLUMNS.map((col) => ({
    ...col,
    tasks: tasks.filter((t) => t.state === col.key),
  }))

  return (
    <div className="grid grid-cols-5 gap-4">
      {grouped.map((col) => (
        <div key={col.key} className="min-h-[200px]">
          <div className={`border-b-2 ${col.color} mb-3 pb-2`}>
            <h2 className="text-sm font-semibold text-slate-300">
              {col.title}
              <span className="ml-2 text-xs text-slate-500">
                ({col.tasks.length})
              </span>
            </h2>
          </div>
          <div>
            {col.tasks.length === 0 ? (
              <p className="text-xs text-slate-600 text-center py-8">暂无任务</p>
            ) : (
              col.tasks.map((task) => <TaskCard key={task.id} task={task} />)
            )}
          </div>
        </div>
      ))}
    </div>
  )
}
