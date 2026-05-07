import { useState } from 'react'

interface Props {
  onSubmit: (description: string) => Promise<void>
}

export function TaskForm({ onSubmit }: Props) {
  const [desc, setDesc] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!desc.trim() || submitting) return
    setSubmitting(true)
    try {
      await onSubmit(desc.trim())
      setDesc('')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <form onSubmit={handleSubmit} className="flex gap-3 mb-6">
      <input
        type="text"
        value={desc}
        onChange={(e) => setDesc(e.target.value)}
        placeholder="输入任务描述，例如：实现一个贪吃蛇游戏"
        className="flex-1 px-4 py-2.5 rounded-lg bg-slate-800 border border-slate-600
                   text-slate-200 placeholder-slate-500 text-sm
                   focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
        disabled={submitting}
      />
      <button
        type="submit"
        disabled={!desc.trim() || submitting}
        className="px-5 py-2.5 rounded-lg bg-blue-600 text-white text-sm font-medium
                   hover:bg-blue-500 disabled:opacity-50 disabled:cursor-not-allowed
                   transition-colors"
      >
        {submitting ? '提交中...' : '提交任务'}
      </button>
    </form>
  )
}
