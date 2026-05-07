import type { Task, TaskState } from '../types'
import { TaskCard } from './TaskCard'

// 5 列流水线 + 右侧状态栏
interface ColumnGroup {
  key: string
  title: string
  agent?: string
  dot: string
  glow: string
  icon: string
  states: TaskState[]
}

const PIPELINE_COLUMNS: ColumnGroup[] = [
  { key: 'queued',      title: '排队',   dot: 'bg-slate-400',   glow: '',                       icon: '⊡',  states: ['queued'] },
  { key: 'planning',    title: '规划',   dot: 'bg-blue-400',    glow: 'shadow-[0_0_12px_rgba(59,130,246,0.3)]',   icon: '🧠',  agent: 'Claude',  states: ['planning', 'confirming'] },
  { key: 'building',    title: '构建',   dot: 'bg-amber-400',   glow: 'shadow-[0_0_12px_rgba(251,191,36,0.3)]',   icon: '🔨',  agent: 'Codex',   states: ['building'] },
  { key: 'testing',     title: '测试',   dot: 'bg-cyan-400',    glow: 'shadow-[0_0_12px_rgba(34,211,238,0.3)]',   icon: '🧪',  states: ['testing'] },
  { key: 'documenting', title: '文档',   dot: 'bg-purple-400',  glow: 'shadow-[0_0_12px_rgba(168,85,247,0.3)]',   icon: '📝',  agent: 'Writer',  states: ['documenting'] },
]

const SIDEBAR_SECTIONS: { key: string; title: string; dot: string; states: TaskState[] }[] = [
  { key: 'done',    title: '已完成',   dot: 'bg-emerald-400', states: ['done'] },
  { key: 'paused',  title: '已暂停',   dot: 'bg-yellow-400',  states: ['paused'] },
  { key: 'failed',  title: '失败/终止', dot: 'bg-red-400',     states: ['failed', 'stopped', 'repairing'] },
]

interface Props {
  tasks: Task[]
  streams: Record<number, string>
  onTestPass: (taskId: number, notes: string) => Promise<void>
  onTestFail: (taskId: number, notes: string) => Promise<void>
  onRetry: (taskId: number) => Promise<void>
  onConfirmReply?: (taskId: number, reply: string) => Promise<void>
  onConfirmSkip?: (taskId: number) => Promise<void>
  onResume?: (taskId: number) => Promise<void>
  onPause?: (taskId: number) => Promise<void>
  onStop?: (taskId: number) => Promise<void>
  onDelete?: (taskId: number) => Promise<void>
}

export function KanbanBoard({
  tasks, streams, onTestPass, onTestFail, onRetry,
  onConfirmReply, onConfirmSkip, onResume, onPause, onStop, onDelete,
}: Props) {
  const pipelineColumns = PIPELINE_COLUMNS.map(col => ({
    ...col,
    tasks: tasks.filter(t => col.states.includes(t.state)),
  }))

  const sidebarSections = SIDEBAR_SECTIONS.map(sec => ({
    ...sec,
    tasks: tasks.filter(t => sec.states.includes(t.state)),
  }))

  return (
    <div className="flex-1 min-h-0 flex gap-3">
      {/* ── 5 列流水线 ── */}
      <div className="flex-1 min-h-0 grid grid-cols-5 gap-3">
        {pipelineColumns.map(col => (
          <div key={col.key} className="flex flex-col min-h-0">
            {/* 列头 */}
            <div className="shrink-0 mb-2">
              <div className={`flex items-center gap-2 px-1.5 py-1.5 rounded-lg ${col.glow} bg-slate-800/40 border border-slate-700/40`}>
                <span className="text-sm">{col.icon}</span>
                <div className="flex-1 min-w-0">
                  <span className="text-[11px] font-medium text-slate-300">{col.title}</span>
                  {col.agent && (
                    <span className="text-[9px] text-slate-600 ml-1.5 font-mono">{col.agent}</span>
                  )}
                </div>
                <span className="text-[11px] text-slate-500 font-mono">{col.tasks.length}</span>
              </div>
            </div>
            {/* 卡片列表 */}
            <div className="flex-1 min-h-0 overflow-y-auto space-y-2 pr-0.5">
              {col.tasks.length === 0 ? (
                <div className="h-12 rounded-lg border border-dashed border-slate-700/40 flex items-center justify-center">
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
                    onPause={onPause}
                    onStop={onStop}
                    onDelete={onDelete}
                  />
                ))
              )}
            </div>
          </div>
        ))}
      </div>

      {/* ── 右侧状态栏 ── */}
      <div className="w-[240px] shrink-0 flex flex-col min-h-0 gap-3">
        {sidebarSections.map(sec => (
          <div key={sec.key} className="flex flex-col min-h-0" style={{ maxHeight: sec.key === 'done' ? '50%' : sec.key === 'paused' ? '25%' : '25%' }}>
            <div className="flex items-center gap-1.5 mb-1.5 shrink-0">
              <span className={`w-1.5 h-1.5 rounded-full ${sec.dot}`} />
              <span className="text-[10px] font-medium text-slate-500 uppercase tracking-wider">{sec.title}</span>
              <span className="text-[10px] text-slate-600 font-mono">{sec.tasks.length}</span>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto space-y-1.5 pr-0.5">
              {sec.tasks.length === 0 ? (
                <div className="text-[10px] text-slate-700 px-1">—</div>
              ) : (
                sec.tasks.map(task => (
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
                    onPause={onPause}
                    onStop={onStop}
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
