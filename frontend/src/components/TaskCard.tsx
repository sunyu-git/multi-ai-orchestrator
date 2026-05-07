import type { Task, TaskState } from '../types'

const STATE_COLORS: Record<TaskState, string> = {
  queued: 'border-slate-500 bg-slate-800/50',
  planning: 'border-blue-500 bg-blue-900/30',
  building: 'border-amber-500 bg-amber-900/30',
  done: 'border-emerald-500 bg-emerald-900/30',
  failed: 'border-red-500 bg-red-900/30',
}

const STATE_LABELS: Record<TaskState, string> = {
  queued: '排队中',
  planning: '规划中',
  building: '构建中',
  done: '已完成',
  failed: '失败',
}

function formatTime(iso: string) {
  return new Date(iso).toLocaleTimeString('zh-CN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
}

export function TaskCard({ task }: { task: Task }) {
  const color = STATE_COLORS[task.state]
  const label = STATE_LABELS[task.state]

  return (
    <div className={`rounded-lg border-l-4 p-4 mb-3 ${color} transition-all duration-300`}>
      <div className="flex items-center justify-between mb-2">
        <span className="text-xs font-mono text-slate-400">#{task.id}</span>
        <span className="text-xs px-2 py-0.5 rounded-full bg-white/10 text-slate-300">
          {label}
        </span>
      </div>

      <p className="text-sm text-slate-200 mb-2 line-clamp-2">{task.description}</p>

      {task.plan && (
        <details className="mb-2">
          <summary className="text-xs text-blue-400 cursor-pointer hover:text-blue-300">
            查看计划
          </summary>
          <pre className="text-xs text-slate-400 mt-1 whitespace-pre-wrap max-h-32 overflow-auto">
            {task.plan}
          </pre>
        </details>
      )}

      {task.output && (
        <details className="mb-2">
          <summary className="text-xs text-emerald-400 cursor-pointer hover:text-emerald-300">
            查看输出
          </summary>
          <pre className="text-xs text-slate-400 mt-1 whitespace-pre-wrap max-h-32 overflow-auto">
            {task.output}
          </pre>
        </details>
      )}

      {task.error && (
        <p className="text-xs text-red-400 mb-2">错误: {task.error}</p>
      )}

      <div className="flex items-center justify-between text-xs text-slate-500">
        <span>{formatTime(task.created_at)}</span>
        {task.retries > 0 && <span>重试: {task.retries}</span>}
      </div>
    </div>
  )
}
