import { useState } from 'react'
import type { Task, TaskState } from '../types'

const STATE_COLORS: Record<TaskState, { dot: string; bg: string; text: string; badge: string }> = {
  queued:      { dot: 'bg-slate-400',   bg: 'bg-slate-800/60',    text: 'text-slate-400',   badge: 'bg-slate-700 text-slate-400' },
  planning:    { dot: 'bg-blue-400',    bg: 'bg-blue-900/20',     text: 'text-blue-400',    badge: 'bg-blue-900/40 text-blue-300' },
  confirming:  { dot: 'bg-yellow-400',  bg: 'bg-yellow-900/20',   text: 'text-yellow-400',  badge: 'bg-yellow-900/40 text-yellow-300' },
  building:    { dot: 'bg-amber-400',   bg: 'bg-amber-900/20',    text: 'text-amber-400',   badge: 'bg-amber-900/40 text-amber-300' },
  testing:     { dot: 'bg-cyan-400',    bg: 'bg-cyan-900/20',     text: 'text-cyan-400',    badge: 'bg-cyan-900/40 text-cyan-300' },
  documenting: { dot: 'bg-purple-400',  bg: 'bg-purple-900/20',   text: 'text-purple-400',  badge: 'bg-purple-900/40 text-purple-300' },
  repairing:   { dot: 'bg-orange-400',  bg: 'bg-orange-900/20',   text: 'text-orange-400',  badge: 'bg-orange-900/40 text-orange-300' },
  paused:      { dot: 'bg-yellow-400',  bg: 'bg-yellow-900/30',   text: 'text-yellow-400',  badge: 'bg-yellow-900/40 text-yellow-300' },
  done:        { dot: 'bg-emerald-400', bg: 'bg-emerald-900/20',  text: 'text-emerald-400', badge: 'bg-emerald-900/40 text-emerald-300' },
  failed:      { dot: 'bg-red-400',     bg: 'bg-red-900/20',      text: 'text-red-400',     badge: 'bg-red-900/40 text-red-300' },
  stopped:     { dot: 'bg-red-400/60',  bg: 'bg-red-900/15',      text: 'text-red-400/60',  badge: 'bg-red-900/25 text-red-400/60' },
}

const STATE_LABELS: Record<TaskState, string> = {
  queued: '排队中', planning: '规划中', confirming: '待确认',
  building: '构建中', testing: '待测试', documenting: '文档中',
  repairing: '修复中', paused: '已暂停', done: '已完成', failed: '失败', stopped: '已终止',
}

// 流水线阶段：排队 → 规划 → 构建 → 测试 → 文档 → 完成
const PIPELINE: TaskState[] = ['queued', 'planning', 'building', 'testing', 'documenting', 'done']
const PIPELINE_ICONS = ['⏳', '🧠', '🔨', '🧪', '📝', '✅']
const STATE_TO_IDX: Record<string, number> = {
  queued: 0, planning: 1, confirming: 1, building: 2,
  testing: 3, documenting: 4, repairing: 2, done: 5, failed: -1, paused: -1, stopped: -1,
}

// 是否需要显示子状态 badge（进行中列包含多个子状态）
const SHOW_BADGE_STATES: TaskState[] = ['planning', 'confirming', 'building', 'documenting']

function formatTime(iso: string) {
  const d = new Date(iso)
  const pad = (n: number) => n.toString().padStart(2, '0')
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function formatEta(seconds: number): string {
  if (seconds <= 0) return '未知'
  const m = Math.floor(seconds / 60)
  const s = seconds % 60
  if (m > 0) return `~${m}分${s}秒`
  return `~${s}秒`
}

interface TaskCardProps {
  task: Task
  stream?: string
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

export function TaskCard({ task, stream, onTestPass, onTestFail, onRetry, onConfirmReply, onConfirmSkip, onResume, onPause, onStop, onDelete }: TaskCardProps) {
  const [showDetail, setShowDetail] = useState(false)
  const [testNotes, setTestNotes] = useState('')
  const [confirmReply, setConfirmReply] = useState('')
  const [files, setFiles] = useState<{ name: string; path: string; size: number }[]>([])
  const [previewFile, setPreviewFile] = useState<{ name: string; content: string } | null>(null)
  const [copiedFile, setCopiedFile] = useState<string | null>(null)

  const colors = STATE_COLORS[task.state]
  const label = STATE_LABELS[task.state]
  const currentIdx = STATE_TO_IDX[task.state] ?? 0
  const isFailed = task.state === 'failed'
  const isStreaming = ['planning', 'building', 'documenting'].includes(task.state)
  const showBadge = SHOW_BADGE_STATES.includes(task.state)

  const loadFiles = async () => {
    try {
      const res = await fetch(`/api/tasks/${task.id}/files`)
      const data = await res.json()
      setFiles(data.files || [])
    } catch { setFiles([]) }
  }

  const handlePreviewFile = async (filename: string) => {
    try {
      const res = await fetch(`/api/tasks/${task.id}/files/${encodeURIComponent(filename)}`)
      const data = await res.json()
      if (data.content) {
        setPreviewFile({ name: filename, content: data.content })
      }
    } catch { /* ignore */ }
  }

  const handleCopyPath = (path: string) => {
    navigator.clipboard.writeText(path).then(() => {
      setCopiedFile(path)
      setTimeout(() => setCopiedFile(null), 1500)
    })
  }

  return (
    <>
      <div
        className={`rounded-lg ${colors.bg} border border-slate-700/50 p-2.5 cursor-pointer
                     hover:border-slate-500/80 transition-colors group`}
        onClick={() => { setShowDetail(true); loadFiles() }}
      >
        {/* 头部：ID + 子状态 badge */}
        <div className="flex items-center justify-between mb-1.5">
          <div className="flex items-center gap-1.5">
            <span className={`w-1.5 h-1.5 rounded-full ${colors.dot} ${isStreaming ? 'animate-pulse' : ''}`} />
            <span className="text-[11px] font-mono text-slate-500">#{task.id}</span>
            <span className="text-[10px] font-mono text-slate-600">{task.version}</span>
          </div>
          <div className="flex items-center gap-1">
            {task.is_priority && (
              <span className="text-[10px] px-1 py-0.5 rounded bg-amber-600/20 text-amber-500">P</span>
            )}
            {showBadge && (
              <span className={`text-[10px] px-1.5 py-0.5 rounded ${colors.badge}`}>{label}</span>
            )}
          </div>
        </div>

        {/* 描述 */}
        <p className="text-xs text-slate-300 line-clamp-2 mb-2 leading-relaxed">{task.description}</p>

        {/* 流式推理指示 */}
        {isStreaming && stream && (
          <div className="mb-2 px-1.5 py-1 rounded bg-slate-900/60">
            <pre className="text-[10px] text-slate-400 truncate font-mono">{stream.slice(-80)}</pre>
          </div>
        )}

        {/* 迷你进度条 */}
        <div className="flex gap-0.5 mb-1.5">
          {PIPELINE.map((_, i) => (
            <div
              key={i}
              className={`h-0.5 flex-1 rounded-full ${
                isFailed ? 'bg-red-800' :
                i < currentIdx ? 'bg-emerald-600' :
                i === currentIdx ? 'bg-blue-500' : 'bg-slate-700'
              }`}
            />
          ))}
        </div>

        {/* 底部：时间 + 快捷操作 */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="text-[10px] text-slate-600">{formatTime(task.created_at)}</span>
            {task.eta_seconds != null && task.eta_seconds > 0 && (
              <span className="text-[10px] text-slate-500 font-mono animate-pulse" title="预估剩余时间">⏱ {formatEta(task.eta_seconds)}</span>
            )}
          </div>
          <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
            {/* 排队中：可停止 */}
            {task.state === 'queued' && onStop && (
              <button onClick={(e) => { e.stopPropagation(); onStop(task.id) }}
                className="text-[10px] px-1.5 py-0.5 rounded bg-red-600/50 text-red-300 hover:bg-red-500/70">停止</button>
            )}
            {/* 活跃状态：可暂停/停止 */}
            {['planning', 'building', 'documenting'].includes(task.state) && (
              <>
                {onPause && (
                  <button onClick={(e) => { e.stopPropagation(); onPause(task.id) }}
                    className="text-[10px] px-1.5 py-0.5 rounded bg-yellow-600/50 text-yellow-300 hover:bg-yellow-500/70">暂停</button>
                )}
                {onStop && (
                  <button onClick={(e) => { e.stopPropagation(); onStop(task.id) }}
                    className="text-[10px] px-1.5 py-0.5 rounded bg-red-600/50 text-red-300 hover:bg-red-500/70">停止</button>
                )}
              </>
            )}
            {/* 暂停状态：恢复/停止 */}
            {task.state === 'paused' && (
              <>
                {onResume && (
                  <button onClick={(e) => { e.stopPropagation(); onResume(task.id) }}
                    className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-600/50 text-emerald-300 hover:bg-emerald-500/70">恢复</button>
                )}
                {onStop && (
                  <button onClick={(e) => { e.stopPropagation(); onStop(task.id) }}
                    className="text-[10px] px-1.5 py-0.5 rounded bg-red-600/50 text-red-300 hover:bg-red-500/70">停止</button>
                )}
              </>
            )}
            {/* 待确认 */}
            {task.state === 'confirming' && (
              <>
                <button onClick={(e) => { e.stopPropagation(); setShowDetail(true) }}
                  className="text-[10px] px-1.5 py-0.5 rounded bg-yellow-600/70 text-white hover:bg-yellow-500">回复</button>
                {onConfirmSkip && (
                  <button onClick={(e) => { e.stopPropagation(); onConfirmSkip(task.id) }}
                    className="text-[10px] px-1.5 py-0.5 rounded bg-slate-600/70 text-slate-300 hover:bg-slate-500">跳过</button>
                )}
              </>
            )}
            {/* 待测试 */}
            {task.state === 'testing' && (
              <>
                <button onClick={(e) => { e.stopPropagation(); onTestPass(task.id, '') }}
                  className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-600/70 text-white hover:bg-emerald-500">通过</button>
                <button onClick={(e) => { e.stopPropagation(); onTestFail(task.id, '') }}
                  className="text-[10px] px-1.5 py-0.5 rounded bg-red-600/70 text-white hover:bg-red-500">失败</button>
              </>
            )}
            {/* 修复/失败 */}
            {(task.state === 'repairing' || task.state === 'failed') && (
              <>
                <button onClick={(e) => { e.stopPropagation(); onRetry(task.id) }}
                  className="text-[10px] px-1.5 py-0.5 rounded bg-blue-600/70 text-white hover:bg-blue-500">重试</button>
                {onDelete && (
                  <button onClick={(e) => { e.stopPropagation(); onDelete(task.id) }}
                    className="text-[10px] px-1.5 py-0.5 rounded bg-slate-600/70 text-slate-300 hover:bg-slate-500">删除</button>
                )}
              </>
            )}
            {/* 已完成/已终止 */}
            {(task.state === 'done' || task.state === 'stopped') && onDelete && (
              <button onClick={(e) => { e.stopPropagation(); onDelete(task.id) }}
                className="text-[10px] px-1.5 py-0.5 rounded bg-slate-600/70 text-slate-300 hover:bg-slate-500">删除</button>
            )}
          </div>
        </div>

        {/* 错误提示 */}
        {task.error && (
          <p className="text-[10px] text-red-400 mt-1 truncate">{task.error}</p>
        )}
      </div>

      {/* ── 详情弹窗 ── */}
      {showDetail && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm"
          onClick={() => setShowDetail(false)}>
          <div className="bg-slate-800 rounded-xl border border-slate-600 p-5 max-w-lg w-full mx-4 max-h-[80vh] overflow-auto"
            onClick={(e) => e.stopPropagation()}>

            {/* 标题 */}
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-semibold text-white">
                <span className={`w-2 h-2 rounded-full ${colors.dot} inline-block mr-2`} />
                任务 #{task.id}
                <span className="ml-2 text-xs font-mono text-slate-500">{task.version}</span>
              </h3>
              <button onClick={() => setShowDetail(false)} className="text-slate-400 hover:text-white text-lg">&times;</button>
            </div>

            {/* 基本信息 */}
            <div className="grid grid-cols-2 gap-2 mb-4 text-xs">
              <div><span className="text-slate-500">状态：</span><span className={colors.text}>{label}</span></div>
              <div><span className="text-slate-500">对话ID：</span><span className="text-amber-400 font-mono">{task.conversation_id || '-'}</span></div>
              <div><span className="text-slate-500">创建：</span><span className="text-slate-400">{new Date(task.created_at).toLocaleString()}</span></div>
              <div><span className="text-slate-500">更新：</span><span className="text-slate-400">{new Date(task.updated_at).toLocaleString()}</span></div>
              {task.retries > 0 && <div><span className="text-slate-500">重试：</span><span className="text-orange-400">{task.retries}次</span></div>}
            </div>

            {/* 流水线进度条 */}
            <div className="flex items-center gap-1 mb-4">
              {PIPELINE.map((stage, i) => {
                const isCompleted = i < currentIdx && !isFailed
                const isCurrent = i === currentIdx && !isFailed
                return (
                  <div key={stage} className="flex items-center flex-1">
                    <div className={`w-6 h-6 rounded-full flex items-center justify-center text-[10px] border ${
                      isCurrent ? 'border-blue-400 bg-blue-900/40 text-blue-300' :
                      isCompleted ? 'border-emerald-500 bg-emerald-900/30 text-emerald-400' :
                      isFailed ? 'border-red-500 bg-red-900/30 text-red-400' :
                      'border-slate-600 bg-slate-800/50 text-slate-500'
                    }`}>
                      {isCompleted ? '✓' : PIPELINE_ICONS[i]}
                    </div>
                    {i < PIPELINE.length - 1 && (
                      <div className={`h-0.5 flex-1 mx-0.5 rounded ${isCompleted ? 'bg-emerald-500' : 'bg-slate-700'}`} />
                    )}
                  </div>
                )
              })}
            </div>

            {/* 描述 */}
            <div className="mb-3">
              <h4 className="text-xs font-medium text-slate-400 mb-1">任务描述</h4>
              <p className="text-sm text-slate-200 bg-slate-900/50 rounded p-2.5">{task.description}</p>
            </div>

            {/* 规划输出 */}
            {task.plan && (
              <div className="mb-3">
                <h4 className="text-xs font-medium text-blue-400 mb-1">规划输出</h4>
                <pre className="text-xs text-slate-300 bg-slate-900/50 rounded p-2.5 whitespace-pre-wrap max-h-32 overflow-auto">{task.plan}</pre>
              </div>
            )}

            {/* 构建输出 */}
            {task.output && (
              <div className="mb-3">
                <h4 className="text-xs font-medium text-emerald-400 mb-1">构建输出</h4>
                <pre className="text-xs text-slate-300 bg-slate-900/50 rounded p-2.5 whitespace-pre-wrap max-h-32 overflow-auto">{task.output}</pre>
              </div>
            )}

            {/* 测试备注 */}
            {task.test_notes && (
              <div className="mb-3">
                <h4 className="text-xs font-medium text-cyan-400 mb-1">测试备注</h4>
                <p className="text-xs text-slate-300 bg-slate-900/50 rounded p-2.5">{task.test_notes}</p>
              </div>
            )}

            {/* 错误信息 */}
            {task.error && (
              <div className="mb-3">
                <h4 className="text-xs font-medium text-red-400 mb-1">错误信息</h4>
                <p className="text-xs text-red-300 bg-red-950/30 rounded p-2.5">{task.error}</p>
              </div>
            )}

            {/* 项目文件 */}
            {files.length > 0 && (
              <div className="mb-3">
                <h4 className="text-xs font-medium text-slate-400 mb-1">项目文件 ({files.length})</h4>
                <div className="bg-slate-900/50 rounded divide-y divide-slate-700/50">
                  {files.map((f) => (
                    <div key={f.name} className="flex items-center justify-between px-2.5 py-2 hover:bg-slate-800/40 transition-colors group/file">
                      <span className="text-[11px] text-blue-400 font-mono truncate max-w-[180px]" title={f.path}>{f.name}</span>
                      <div className="flex items-center gap-1 opacity-0 group-hover/file:opacity-100 transition-opacity">
                        <button onClick={() => handlePreviewFile(f.name)}
                          className="text-[10px] px-1.5 py-0.5 rounded bg-slate-700 hover:bg-slate-600 text-slate-300 transition-colors">
                          预览
                        </button>
                        <button onClick={() => handleCopyPath(f.path)}
                          className="text-[10px] px-1.5 py-0.5 rounded bg-slate-700 hover:bg-slate-600 text-slate-300 transition-colors">
                          {copiedFile === f.path ? '已复制' : '复制路径'}
                        </button>
                        <span className="text-[10px] text-slate-600 min-w-[35px] text-right">{(f.size / 1024).toFixed(1)}KB</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* 文件预览弹窗 */}
            {previewFile && (
              <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 backdrop-blur-sm"
                onClick={() => setPreviewFile(null)}>
                <div className="bg-slate-800 rounded-xl border border-slate-600 max-w-2xl w-full mx-4 max-h-[85vh] flex flex-col"
                  onClick={(e) => e.stopPropagation()}>
                  <div className="flex items-center justify-between px-4 py-3 border-b border-slate-700 shrink-0">
                    <h3 className="text-sm font-medium text-white font-mono">{previewFile.name}</h3>
                    <button onClick={() => setPreviewFile(null)}
                      className="text-slate-400 hover:text-white text-lg leading-none">&times;</button>
                  </div>
                  <pre className="flex-1 overflow-auto p-4 text-xs text-slate-300 font-mono whitespace-pre-wrap break-all">
                    {previewFile.content}
                  </pre>
                </div>
              </div>
            )}

            {/* 确认阶段操作 */}
            {task.state === 'confirming' && onConfirmReply && (
              <div className="border-t border-slate-700 pt-3 mt-3">
                <textarea value={confirmReply} onChange={(e) => setConfirmReply(e.target.value)}
                  placeholder="输入补充信息..." rows={2}
                  className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-600 text-slate-200 text-sm mb-2 resize-none" />
                <div className="flex gap-2">
                  <button onClick={() => { onConfirmReply(task.id, confirmReply); setShowDetail(false); setConfirmReply('') }}
                    disabled={!confirmReply.trim()}
                    className="flex-1 px-3 py-1.5 rounded-lg bg-yellow-600 hover:bg-yellow-500 disabled:opacity-40 text-white text-sm">
                    提交回复
                  </button>
                  {onConfirmSkip && (
                    <button onClick={() => { onConfirmSkip(task.id); setShowDetail(false) }}
                      className="px-3 py-1.5 rounded-lg bg-slate-600 hover:bg-slate-500 text-white text-sm">
                      跳过
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* 测试阶段操作 */}
            {task.state === 'testing' && (
              <div className="border-t border-slate-700 pt-3 mt-3">
                <textarea value={testNotes} onChange={(e) => setTestNotes(e.target.value)}
                  placeholder="测试备注（可选）..." rows={2}
                  className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-600 text-slate-200 text-sm mb-2 resize-none" />
                <div className="flex gap-2">
                  <button onClick={() => { onTestPass(task.id, testNotes); setShowDetail(false); setTestNotes('') }}
                    className="flex-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-sm">通过</button>
                  <button onClick={() => { onTestFail(task.id, testNotes); setShowDetail(false); setTestNotes('') }}
                    className="flex-1 px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-500 text-white text-sm">失败</button>
                </div>
              </div>
            )}

            {/* 修复/失败阶段操作 */}
            {(task.state === 'repairing' || task.state === 'failed') && (
              <div className="border-t border-slate-700 pt-3 mt-3 flex gap-2">
                <button onClick={() => { onRetry(task.id); setShowDetail(false) }}
                  className="flex-1 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-sm">重新执行</button>
                {onDelete && (
                  <button onClick={() => { onDelete(task.id); setShowDetail(false) }}
                    className="px-3 py-1.5 rounded-lg bg-slate-600 hover:bg-slate-500 text-slate-300 text-sm">删除</button>
                )}
              </div>
            )}

            {/* 已完成操作 */}
            {task.state === 'done' && onDelete && (
              <div className="border-t border-slate-700 pt-3 mt-3">
                <button onClick={() => { onDelete(task.id); setShowDetail(false) }}
                  className="w-full px-3 py-1.5 rounded-lg bg-slate-600 hover:bg-slate-500 text-slate-300 text-sm">删除任务</button>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  )
}
