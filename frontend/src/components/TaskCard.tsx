import { useState } from 'react'
import type { Task, TaskState } from '../types'

const STATE_COLORS: Record<TaskState, string> = {
  queued: 'border-slate-500 bg-slate-800/50',
  planning: 'border-blue-500 bg-blue-900/30',
  building: 'border-amber-500 bg-amber-900/30',
  documenting: 'border-purple-500 bg-purple-900/30',
  testing: 'border-cyan-500 bg-cyan-900/30',
  repairing: 'border-orange-500 bg-orange-900/30',
  done: 'border-emerald-500 bg-emerald-900/30',
  failed: 'border-red-500 bg-red-900/30',
}

const STATE_LABELS: Record<TaskState, string> = {
  queued: '排队中',
  planning: '规划中',
  building: '构建中',
  documenting: '文档中',
  testing: '待测试',
  repairing: '待修复',
  done: '已完成',
  failed: '失败',
}

const STATE_ICONS: Record<TaskState, string> = {
  queued: '⏳',
  planning: '🧠',
  building: '🔨',
  documenting: '📝',
  testing: '🧪',
  repairing: '🔧',
  done: '✅',
  failed: '❌',
}

function formatTime(iso: string) {
  return new Date(iso).toLocaleTimeString('zh-CN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}

interface TaskCardProps {
  task: Task
  stream?: string
  onTestPass: (taskId: number, notes: string) => Promise<void>
  onTestFail: (taskId: number, notes: string) => Promise<void>
  onRetry: (taskId: number) => Promise<void>
}

export function TaskCard({ task, stream, onTestPass, onTestFail, onRetry }: TaskCardProps) {
  const [showDetail, setShowDetail] = useState(false)
  const [testNotes, setTestNotes] = useState('')
  const color = STATE_COLORS[task.state]
  const label = STATE_LABELS[task.state]
  const icon = STATE_ICONS[task.state]
  const isStreaming = ['planning', 'building', 'documenting'].includes(task.state)

  // 预计完成时间（根据阶段估算）
  const getEta = () => {
    if (task.state === 'done' || task.state === 'failed') return '已完成'
    if (task.state === 'queued') return '等待中'
    const elapsed = (Date.now() - new Date(task.created_at).getTime()) / 1000
    if (task.state === 'planning') return `约 ${Math.max(0, 60 - Math.floor(elapsed))}s`
    if (task.state === 'building') return `约 ${Math.max(0, 300 - Math.floor(elapsed))}s`
    if (task.state === 'documenting') return `约 ${Math.max(0, 120 - Math.floor(elapsed))}s`
    return '计算中...'
  }

  return (
    <>
      <div
        className={`rounded-lg border-l-4 p-3 ${color} transition-all duration-300 cursor-pointer hover:brightness-110 group`}
        onClick={() => setShowDetail(true)}
      >
        {/* 悬浮提示 - 关键信息 */}
        <div className="opacity-0 group-hover:opacity-100 absolute -top-8 left-0 z-10 bg-slate-900 border border-slate-600 rounded px-2 py-1 text-xs text-slate-300 whitespace-nowrap pointer-events-none transition-opacity">
          <span className="text-blue-400">#{task.id}</span>
          {task.conversation_id && (
            <span className="ml-2 text-amber-400">{task.conversation_id}</span>
          )}
          <span className="ml-2">{label}</span>
          <span className="ml-2 text-slate-500">{formatDate(task.created_at)}</span>
          <span className="ml-2 text-emerald-400">{task.version}</span>
        </div>

        <div className="flex items-center justify-between mb-1">
          <div className="flex items-center gap-2">
            <span className="text-xs font-mono text-slate-400">#{task.id}</span>
            <span className="text-xs text-slate-600 font-mono">{task.version}</span>
          </div>
          <span className="text-xs px-1.5 py-0.5 rounded-full bg-white/10 text-slate-300">
            {icon} {label}
          </span>
        </div>

        <p className="text-xs text-slate-200 mb-2 line-clamp-2">{task.description}</p>

        {/* 实时流式推理显示 */}
        {isStreaming && stream && (
          <div className="mb-2">
            <div className="flex items-center gap-1 mb-1">
              <span className="w-1.5 h-1.5 rounded-full bg-blue-400 animate-pulse" />
              <span className="text-xs text-blue-400">推理中...</span>
            </div>
            <pre className="text-xs text-slate-300 bg-slate-900/80 rounded p-1.5 max-h-16 overflow-auto whitespace-pre-wrap font-mono">
              {stream.slice(-200)}
              <span className="inline-block w-1 h-2.5 bg-blue-400 animate-pulse ml-0.5" />
            </pre>
          </div>
        )}

        {/* 等待中状态 */}
        {isStreaming && !stream && (
          <div className="mb-2 flex items-center gap-1">
            <span className="w-1.5 h-1.5 rounded-full bg-slate-500 animate-pulse" />
            <span className="text-xs text-slate-500">等待响应...</span>
          </div>
        )}

        {/* 测试阶段：通过/失败按钮 */}
        {task.state === 'testing' && (
          <div className="flex gap-2 mb-2">
            <button
              onClick={(e) => { e.stopPropagation(); onTestPass(task.id, '') }}
              className="flex-1 text-xs px-2 py-1.5 rounded bg-emerald-600/80 hover:bg-emerald-500 text-white transition-colors"
            >
              测试通过
            </button>
            <button
              onClick={(e) => { e.stopPropagation(); onTestFail(task.id, '') }}
              className="flex-1 text-xs px-2 py-1.5 rounded bg-red-600/80 hover:bg-red-500 text-white transition-colors"
            >
              测试失败
            </button>
          </div>
        )}

        {/* 修复/失败阶段：重试按钮 */}
        {(task.state === 'repairing' || task.state === 'failed') && (
          <button
            onClick={(e) => { e.stopPropagation(); onRetry(task.id) }}
            className="w-full text-xs px-2 py-1.5 rounded bg-blue-600/80 hover:bg-blue-500 text-white mb-2 transition-colors"
          >
            重新执行
          </button>
        )}

        {task.error && (
          <p className="text-xs text-red-400 mb-1 truncate">错误: {task.error}</p>
        )}

        <div className="flex items-center justify-between text-xs text-slate-500">
          <span>{formatTime(task.created_at)}</span>
          <span>{getEta()}</span>
        </div>
      </div>

      {/* 详情弹窗 */}
      {showDetail && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm"
          onClick={() => setShowDetail(false)}
        >
          <div
            className="bg-slate-800 rounded-xl border border-slate-600 p-6 max-w-2xl w-full mx-4 max-h-[80vh] overflow-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-bold text-white">
                {icon} 任务 #{task.id} 详情
              </h3>
              <button
                onClick={() => setShowDetail(false)}
                className="text-slate-400 hover:text-white text-xl"
              >
                &times;
              </button>
            </div>

            {/* 基本信息 */}
            <div className="grid grid-cols-2 gap-3 mb-4 text-sm">
              <div>
                <span className="text-slate-500">全局ID：</span>
                <span className="text-blue-400 font-mono">#{task.id}</span>
              </div>
              <div>
                <span className="text-slate-500">版本：</span>
                <span className="text-emerald-400 font-mono">{task.version}</span>
              </div>
              <div>
                <span className="text-slate-500">对话ID：</span>
                <span className="text-amber-400 font-mono">{task.conversation_id || '未生成'}</span>
              </div>
              <div>
                <span className="text-slate-500">当前状态：</span>
                <span className={`font-mono ${
                  task.state === 'done' ? 'text-emerald-400' :
                  task.state === 'failed' ? 'text-red-400' :
                  'text-blue-400'
                }`}>{label}</span>
              </div>
              <div>
                <span className="text-slate-500">创建时间：</span>
                <span className="text-slate-300">{formatDate(task.created_at)}</span>
              </div>
              <div>
                <span className="text-slate-500">更新时间：</span>
                <span className="text-slate-300">{formatDate(task.updated_at)}</span>
              </div>
              {task.retries > 0 && (
                <div>
                  <span className="text-slate-500">重试次数：</span>
                  <span className="text-orange-400">{task.retries}</span>
                </div>
              )}
            </div>

            {/* 任务描述 */}
            <div className="mb-4">
              <h4 className="text-sm font-semibold text-slate-300 mb-1">任务描述</h4>
              <p className="text-sm text-slate-200 bg-slate-900/50 rounded p-3">{task.description}</p>
            </div>

            {/* 规划输出 */}
            {task.plan && (
              <div className="mb-4">
                <h4 className="text-sm font-semibold text-blue-400 mb-1">规划输出</h4>
                <pre className="text-xs text-slate-300 bg-slate-900/50 rounded p-3 whitespace-pre-wrap max-h-40 overflow-auto">
                  {task.plan}
                </pre>
              </div>
            )}

            {/* 构建输出 */}
            {task.output && (
              <div className="mb-4">
                <h4 className="text-sm font-semibold text-emerald-400 mb-1">构建/文档输出</h4>
                <pre className="text-xs text-slate-300 bg-slate-900/50 rounded p-3 whitespace-pre-wrap max-h-40 overflow-auto">
                  {task.output}
                </pre>
              </div>
            )}

            {/* 测试备注 */}
            {task.test_notes && (
              <div className="mb-4">
                <h4 className="text-sm font-semibold text-cyan-400 mb-1">测试备注</h4>
                <p className="text-sm text-slate-300 bg-slate-900/50 rounded p-3">{task.test_notes}</p>
              </div>
            )}

            {/* 错误信息 */}
            {task.error && (
              <div className="mb-4">
                <h4 className="text-sm font-semibold text-red-400 mb-1">错误信息</h4>
                <p className="text-xs text-red-300 bg-red-950/30 rounded p-3">{task.error}</p>
              </div>
            )}

            {/* 测试阶段：输入备注 + 通过/失败 */}
            {task.state === 'testing' && (
              <div className="mb-4 border-t border-slate-700 pt-4">
                <h4 className="text-sm font-semibold text-cyan-400 mb-2">测试验证</h4>
                <textarea
                  value={testNotes}
                  onChange={(e) => setTestNotes(e.target.value)}
                  placeholder="输入测试备注（可选）..."
                  className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-600 text-slate-200 text-sm mb-3 resize-none"
                  rows={2}
                />
                <div className="flex gap-3">
                  <button
                    onClick={() => { onTestPass(task.id, testNotes); setShowDetail(false); setTestNotes('') }}
                    className="flex-1 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-medium transition-colors"
                  >
                    测试通过 - 封版
                  </button>
                  <button
                    onClick={() => { onTestFail(task.id, testNotes); setShowDetail(false); setTestNotes('') }}
                    className="flex-1 px-4 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-white text-sm font-medium transition-colors"
                  >
                    测试失败 - 修复
                  </button>
                </div>
              </div>
            )}

            {/* 修复/失败阶段：重试 */}
            {(task.state === 'repairing' || task.state === 'failed') && (
              <div className="border-t border-slate-700 pt-4">
                <button
                  onClick={() => { onRetry(task.id); setShowDetail(false) }}
                  className="w-full px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium transition-colors"
                >
                  重新执行任务
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  )
}
