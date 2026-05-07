import { useState, useRef, useCallback } from 'react'

interface Props {
  onSubmit: (description: string) => Promise<{ error?: string; message?: string } | void>
}

export function TaskForm({ onSubmit }: Props) {
  const [desc, setDesc] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [warning, setWarning] = useState('')
  const debounceRef = useRef<number | undefined>(undefined)

  const checkDuplicate = useCallback(async (text: string) => {
    if (!text.trim() || text.trim().length < 3) {
      setWarning('')
      return
    }
    try {
      const res = await fetch(`/api/tasks/check-duplicate?description=${encodeURIComponent(text.trim())}`)
      const data = await res.json()
      if (data.duplicate) {
        setWarning(`存在相似任务 #${data.task.id}（${data.task.state}）: ${data.task.description.slice(0, 30)}...`)
      } else {
        setWarning('')
      }
    } catch {
      setWarning('')
    }
  }, [])

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value
    setDesc(value)
    setWarning('')
    clearTimeout(debounceRef.current)
    debounceRef.current = window.setTimeout(() => checkDuplicate(value), 500)
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!desc.trim() || submitting) return
    setSubmitting(true)
    setWarning('')
    try {
      const result = await onSubmit(desc.trim())
      if (result && result.error === 'duplicate') {
        setWarning(result.message || '存在相似任务')
      } else {
        setDesc('')
      }
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <form onSubmit={handleSubmit} className="flex items-center gap-2">
      <input
        type="text"
        value={desc}
        onChange={handleChange}
        onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) handleSubmit(e as any) }}
        placeholder="输入任务描述..."
        className="flex-1 px-3 py-1.5 rounded-lg bg-slate-800 border border-slate-700
                   text-slate-200 placeholder-slate-500 text-sm
                   focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
        disabled={submitting}
      />
      <button
        type="submit"
        disabled={!desc.trim() || submitting}
        className="px-3 py-1.5 rounded-lg bg-blue-600 text-white text-sm font-medium
                   hover:bg-blue-500 disabled:opacity-50 disabled:cursor-not-allowed
                   transition-colors shrink-0"
      >
        {submitting ? '...' : '提交'}
      </button>
      {warning && (
        <span className="text-[11px] text-amber-400 truncate max-w-[200px]">{warning}</span>
      )}
    </form>
  )
}
