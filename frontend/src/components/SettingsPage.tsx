import { useState, useEffect, useCallback } from 'react'
import type {
  AppConfig, ConfigResponse, AgentConfigUpdate, AgentStatus,
  AgentsStatusResponse, ProviderInfo, ModelInfo, ProvidersResponse, ModelsResponse,
} from '../types'

const API_BASE = '/api'

const AGENT_DOCS: Record<string, { title: string; hints: string[] }> = {
  claude: {
    title: 'Claude Code (规划代理)',
    hints: [
      'path: claude CLI 的可执行路径，终端运行 `which claude` 查看',
      'timeout: 单次规划超时（秒），默认 300（5 分钟）',
      'model: Claude 模型名，留空使用 CLI 默认模型',
      'prompt_template: 提示词模板，{description} 会被替换为任务描述',
      '无需 API key — Claude Code 使用本地 CLI 认证',
    ],
  },
  codex: {
    title: 'Codex (构建代理)',
    hints: [
      '选择供应商后 base_url 会自动填充，也可手动修改',
      'timeout: 单次构建超时（秒），默认 600（10 分钟）',
      'api_key: 供应商 API Key',
      'model: 从供应商模型列表中选择，或自定义输入',
      'prompt_template: 提示词模板，{plan} 会被替换为 Claude 生成的计划',
    ],
  },
  writer: {
    title: '技术写作者 (文档代理)',
    hints: [
      '选择供应商后 base_url 会自动填充，也可手动修改',
      'timeout: 单次文档生成超时（秒），默认 300（5 分钟）',
      'api_key: 供应商 API Key（可与构建代理使用不同供应商）',
      'model: 从供应商模型列表中选择',
      'prompt_template: 提示词模板，{output} 会被替换为构建输出',
    ],
  },
}

const DEFAULT_AGENTS = ['claude', 'codex', 'writer']

// ── 状态指示器 ──

function StatusBadge({ status }: { status: AgentStatus | undefined }) {
  if (!status) {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-full bg-slate-700 text-slate-500">
        <span className="w-1.5 h-1.5 rounded-full bg-slate-500 animate-pulse" />
        检测中...
      </span>
    )
  }
  if (status.connected) {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-full bg-emerald-900/50 text-emerald-400 border border-emerald-800">
        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
        已连接
        {status.version && <span className="text-emerald-600 ml-1">{status.version}</span>}
      </span>
    )
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-full bg-red-900/50 text-red-400 border border-red-800" title={status.error || ''}>
      <span className="w-1.5 h-1.5 rounded-full bg-red-400" />
      未连接
      {status.error && <span className="text-red-600 ml-1 max-w-[200px] truncate">{status.error}</span>}
    </span>
  )
}

function ModelDisplay({ status, configuredModel }: { status: AgentStatus | undefined; configuredModel: string }) {
  const activeModel = status?.model || configuredModel || '默认'
  const isAuto = !configuredModel
  return (
    <div className="flex items-center gap-2 text-xs">
      <span className="text-slate-500">当前模型:</span>
      <span className="font-mono text-blue-400 bg-blue-950/50 px-2 py-0.5 rounded border border-blue-900">
        {activeModel}
      </span>
      {isAuto && <span className="text-slate-600">(自动检测)</span>}
      {status?.connected && <span className="text-emerald-600">可用</span>}
      {status && !status.connected && <span className="text-red-600">不可用</span>}
    </div>
  )
}

// ── 供应商选择器 ──

function ProviderSelector({
  value,
  onChange,
  baseUrl,
  onBaseUrlChange,
}: {
  value: string
  onChange: (provider: string) => void
  baseUrl: string
  onBaseUrlChange: (url: string) => void
}) {
  const [providers, setProviders] = useState<ProviderInfo[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    fetch(`${API_BASE}/providers`)
      .then((r) => r.json())
      .then((data: ProvidersResponse) => setProviders(data.providers || []))
      .catch((e) => console.warn('[Settings] 加载供应商列表失败:', e))
      .finally(() => setLoading(false))
  }, [])

  const selected = providers.find((p) => p.id === value)

  const handleSelect = (providerId: string) => {
    onChange(providerId)
    const p = providers.find((pr) => pr.id === providerId)
    if (p) {
      onBaseUrlChange(p.base_url)
    }
  }

  return (
    <div className="space-y-3">
      <div>
        <label className="block text-xs text-slate-400 mb-1">供应商</label>
        <select
          value={value}
          onChange={(e) => handleSelect(e.target.value)}
          className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-600 text-slate-200 text-sm focus:border-blue-500 focus:outline-none"
        >
          <option value="">-- 选择供应商 --</option>
          {loading && <option disabled>加载中...</option>}
          {providers.map((p) => (
            <option key={p.id} value={p.id}>{p.name}</option>
          ))}
        </select>
      </div>
      <div>
        <label className="block text-xs text-slate-400 mb-1">
          Base URL
          {selected && <span className="ml-1 text-slate-600">({selected.api_format} 格式)</span>}
        </label>
        <input
          value={baseUrl}
          onChange={(e) => onBaseUrlChange(e.target.value)}
          className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-600 text-slate-200 text-sm font-mono focus:border-blue-500 focus:outline-none"
          placeholder="https://api.example.com/v1"
        />
      </div>
    </div>
  )
}

// ── 模型选择器 ──

function ModelSelector({
  providerId,
  value,
  onChange,
}: {
  providerId: string
  value: string
  onChange: (model: string) => void
}) {
  const [models, setModels] = useState<ModelInfo[]>([])
  const [defaultModels, setDefaultModels] = useState<string[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  // 获取默认模型列表
  useEffect(() => {
    if (!providerId) {
      setDefaultModels([])
      return
    }
    fetch(`${API_BASE}/providers`)
      .then((r) => r.json())
      .then((data: ProvidersResponse) => {
        const p = data.providers.find((pr) => pr.id === providerId)
        if (p) setDefaultModels(p.default_models)
      })
      .catch(() => {})
  }, [providerId])

  const handleRefresh = async () => {
    if (!providerId) return
    setLoading(true)
    setError('')
    try {
      const res = await fetch(`${API_BASE}/providers/${providerId}/models`)
      const data: ModelsResponse = await res.json()
      if (data.models) {
        setModels(data.models)
      } else if (data.error) {
        setError(data.error)
      }
    } catch (e) {
      console.error(`[Settings] 获取 ${providerId} 模型列表失败:`, e)
      setError(`获取失败: ${e}`)
    } finally {
      setLoading(false)
    }
  }

  const displayModels = models.length > 0
    ? models.map((m) => m.id)
    : defaultModels

  return (
    <div>
      <div className="flex items-center justify-between mb-1">
        <label className="text-xs text-slate-400">
          模型名称
          <span className="ml-1 text-slate-600">（可自定义输入）</span>
        </label>
        {providerId && (
          <button
            type="button"
            onClick={handleRefresh}
            disabled={loading}
            className="text-xs text-blue-400 hover:text-blue-300 disabled:opacity-40"
          >
            {loading ? '获取中...' : '刷新模型列表'}
          </button>
        )}
      </div>
      <div className="relative">
        <input
          value={value}
          onChange={(e) => onChange(e.target.value)}
          list={`model-list-${providerId}`}
          className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-600 text-slate-200 text-sm font-mono focus:border-blue-500 focus:outline-none"
          placeholder="留空使用默认模型"
        />
        <datalist id={`model-list-${providerId}`}>
          {displayModels.map((m) => (
            <option key={m} value={m} />
          ))}
        </datalist>
      </div>
      {error && <div className="text-xs text-amber-500 mt-1">{error}</div>}
      {displayModels.length > 0 && (
        <div className="flex flex-wrap gap-1.5 mt-2 max-h-20 overflow-auto">
          {displayModels.map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => onChange(m)}
              className={`text-xs px-2 py-0.5 rounded-md border transition-colors truncate max-w-[180px] ${
                value === m
                  ? 'bg-blue-600/30 border-blue-500 text-blue-300'
                  : 'bg-slate-900 border-slate-700 text-slate-500 hover:border-slate-500 hover:text-slate-300'
              }`}
              title={m}
            >
              {m}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

// ── 代理表单 ──

function AgentForm({
  name,
  config,
  status,
  onSave,
  saving,
}: {
  name: string
  config: AppConfig['agents'][string] | undefined
  status: AgentStatus | undefined
  onSave: (name: string, updates: AgentConfigUpdate) => Promise<void>
  saving: boolean
}) {
  const [path, setPath] = useState(config?.path ?? '')
  const [timeout_, setTimeout_] = useState(config?.timeout ?? 300)
  const [apiKey, setApiKey] = useState('')
  const [model, setModel] = useState(config?.model ?? '')
  const [promptTemplate, setPromptTemplate] = useState(config?.prompt_template ?? '')
  const [provider, setProvider] = useState(config?.provider ?? '')
  const [baseUrl, setBaseUrl] = useState(config?.base_url ?? '')
  const [showKey, setShowKey] = useState(false)
  const [dirty, setDirty] = useState(false)

  useEffect(() => {
    if (config) {
      setPath(config.path)
      setTimeout_(config.timeout)
      setModel(config.model)
      setPromptTemplate(config.prompt_template)
      setProvider(config.provider)
      setBaseUrl(config.base_url)
    }
  }, [config])

  const doc = AGENT_DOCS[name] ?? { title: name, hints: [] }
  const hasApiKey = !!config?.api_key

  const handleSave = async () => {
    const updates: AgentConfigUpdate = {}
    if (path !== (config?.path ?? '')) updates.path = path
    if (timeout_ !== (config?.timeout ?? 300)) updates.timeout = timeout_
    if (apiKey) updates.api_key = apiKey
    if (model !== (config?.model ?? '')) updates.model = model
    if (promptTemplate !== (config?.prompt_template ?? ''))
      updates.prompt_template = promptTemplate
    if (provider !== (config?.provider ?? '')) updates.provider = provider
    if (baseUrl !== (config?.base_url ?? '')) updates.base_url = baseUrl
    await onSave(name, updates)
    setApiKey('')
    setDirty(false)
  }

  const isApiAgent = name !== 'claude' // claude 使用 subprocess

  return (
    <div className="bg-slate-800/60 rounded-xl border border-slate-700 p-5">
      {/* 标题行 + 状态 */}
      <div className="flex items-center justify-between mb-1">
        <div className="flex items-center gap-3">
          <h3 className="text-base font-semibold text-white">{doc.title}</h3>
          <span className="text-xs font-mono px-2 py-1 rounded bg-slate-700 text-slate-400">
            {name}
          </span>
        </div>
        <StatusBadge status={status} />
      </div>

      {/* 当前模型展示 */}
      <div className="mb-4 mt-2">
        <ModelDisplay status={status} configuredModel={model} />
      </div>

      {/* Claude 专属：CLI 路径 */}
      {name === 'claude' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
          <div>
            <label className="block text-xs text-slate-400 mb-1">
              CLI 路径
              <span className="ml-1 text-slate-600">(which claude)</span>
            </label>
            <input
              value={path}
              onChange={(e) => { setPath(e.target.value); setDirty(true) }}
              className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-600 text-slate-200 text-sm font-mono focus:border-blue-500 focus:outline-none"
              placeholder="claude"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">超时（秒）</label>
            <input
              type="number"
              value={timeout_}
              onChange={(e) => { setTimeout_(Number(e.target.value)); setDirty(true) }}
              className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-600 text-slate-200 text-sm font-mono focus:border-blue-500 focus:outline-none"
            />
          </div>
        </div>
      )}

      {/* API 代理专属：供应商选择 + Base URL + 模型选择 */}
      {isApiAgent && (
        <div className="space-y-4 mb-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <ProviderSelector
              value={provider}
              onChange={(p) => { setProvider(p); setDirty(true) }}
              baseUrl={baseUrl}
              onBaseUrlChange={(url) => { setBaseUrl(url); setDirty(true) }}
            />
            <div>
              <label className="block text-xs text-slate-400 mb-1">超时（秒）</label>
              <input
                type="number"
                value={timeout_}
                onChange={(e) => { setTimeout_(Number(e.target.value)); setDirty(true) }}
                className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-600 text-slate-200 text-sm font-mono focus:border-blue-500 focus:outline-none"
              />
            </div>
          </div>
          <ModelSelector
            providerId={provider}
            value={model}
            onChange={(m) => { setModel(m); setDirty(true) }}
          />
        </div>
      )}

      {/* Claude 专属：模型选择（简化版） */}
      {name === 'claude' && (
        <div className="mb-4">
          <label className="block text-xs text-slate-400 mb-1">
            模型名称
            <span className="ml-1 text-slate-600">（留空使用 CLI 默认模型）</span>
          </label>
          <input
            value={model}
            onChange={(e) => { setModel(e.target.value); setDirty(true) }}
            className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-600 text-slate-200 text-sm font-mono focus:border-blue-500 focus:outline-none"
            placeholder="留空使用 CLI 默认模型"
          />
        </div>
      )}

      {/* API Key */}
      <div className="mb-4">
        <label className="block text-xs text-slate-400 mb-1">
          API Key
          {hasApiKey && (
            <span className="ml-2 text-emerald-500">已配置: {config?.api_key}</span>
          )}
          {!hasApiKey && name === 'claude' && (
            <span className="ml-2 text-slate-600">（Claude Code 使用本地 CLI 认证，通常无需配置）</span>
          )}
        </label>
        <div className="relative">
          <input
            type={showKey ? 'text' : 'password'}
            value={apiKey}
            onChange={(e) => { setApiKey(e.target.value); setDirty(true) }}
            className="w-full px-3 py-2 pr-16 rounded-lg bg-slate-900 border border-slate-600 text-slate-200 text-sm font-mono focus:border-blue-500 focus:outline-none"
            placeholder={hasApiKey ? '留空则保持现有 key' : name === 'claude' ? '通常无需填写' : 'sk-...'}
          />
          <button
            type="button"
            onClick={() => setShowKey(!showKey)}
            className="absolute right-2 top-1/2 -translate-y-1/2 text-xs text-slate-500 hover:text-slate-300"
          >
            {showKey ? '隐藏' : '显示'}
          </button>
        </div>
      </div>

      {/* 提示词模板 */}
      <div className="mb-4">
        <label className="block text-xs text-slate-400 mb-1">
          提示词模板
          <span className="ml-1 text-slate-600">
            ({name === 'claude' ? '{description}' : name === 'codex' ? '{plan}' : '{output}'} 会被自动替换)
          </span>
        </label>
        <textarea
          value={promptTemplate}
          onChange={(e) => { setPromptTemplate(e.target.value); setDirty(true) }}
          rows={3}
          className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-600 text-slate-200 text-sm font-mono focus:border-blue-500 focus:outline-none resize-y"
        />
      </div>

      {/* 提示 + 保存 */}
      <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-3">
        <div className="text-xs text-slate-600 space-y-0.5 max-w-full md:max-w-[60%]">
          {doc.hints.map((h, i) => (
            <div key={i}>{h}</div>
          ))}
        </div>
        <button
          onClick={handleSave}
          disabled={!dirty || saving}
          className="px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-medium hover:bg-blue-500 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
        >
          {saving ? '保存中...' : '保存配置'}
        </button>
      </div>
    </div>
  )
}

// ── 设置页面 ──

export function SettingsPage({ onBack }: { onBack: () => void }) {
  const [configData, setConfigData] = useState<ConfigResponse | null>(null)
  const [rawYaml, setRawYaml] = useState('')
  const [rawPath, setRawPath] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)
  const [showRaw, setShowRaw] = useState(false)
  const [agentStatuses, setAgentStatuses] = useState<Record<string, AgentStatus>>({})
  const [statusLoading, setStatusLoading] = useState(true)

  const fetchConfig = useCallback(async () => {
    try {
      const [cfgRes, rawRes, pathRes] = await Promise.all([
        fetch(`${API_BASE}/config`).then((r) => r.json()),
        fetch(`${API_BASE}/config/raw`).then((r) => r.json()),
        fetch(`${API_BASE}/config/path`).then((r) => r.json()),
      ])
      setConfigData(cfgRes)
      setRawYaml(rawRes.content)
      setRawPath(pathRes.path)
    } catch (e) {
      console.error('[Settings] 加载配置失败:', e)
      setMessage({ type: 'err', text: `加载配置失败: ${e}` })
    } finally {
      setLoading(false)
    }
  }, [])

  const fetchAgentStatus = useCallback(async () => {
    setStatusLoading(true)
    try {
      const res: AgentsStatusResponse = await fetch(`${API_BASE}/agents/status`).then((r) => r.json())
      setAgentStatuses(res.agents)
    } catch (e) {
      console.warn('[Settings] 代理状态探测失败:', e)
    } finally {
      setStatusLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchConfig()
    fetchAgentStatus()
  }, [fetchConfig, fetchAgentStatus])

  const handleSaveAgent = async (name: string, updates: AgentConfigUpdate) => {
    setSaving(true)
    setMessage(null)
    try {
      const res = await fetch(`${API_BASE}/config`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ agents: { [name]: updates } }),
      })
      const data = await res.json()
      if (data.saved) {
        console.log('[Settings] 配置已保存:', name, updates)
        setMessage({ type: 'ok', text: `${name} 配置已保存到 config.yaml` })
        await fetchConfig()
        fetchAgentStatus()
      } else {
        console.error('[Settings] 保存失败:', data)
        setMessage({ type: 'err', text: '保存失败' })
      }
    } catch (e) {
      console.error('[Settings] 保存异常:', e)
      setMessage({ type: 'err', text: `保存失败: ${e}` })
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return (
      <div className="min-h-screen p-4 md:p-6 max-w-[1200px] mx-auto overflow-x-hidden">
        <div className="text-center py-20 text-slate-500">加载配置中...</div>
      </div>
    )
  }

  const config = configData?.config

  return (
    <div className="min-h-screen p-4 md:p-6 max-w-[1200px] mx-auto overflow-x-hidden">
      <header className="mb-6">
        <div className="flex items-center gap-3 mb-2">
          <button
            onClick={onBack}
            className="text-slate-400 hover:text-white transition-colors"
          >
            &larr; 返回看板
          </button>
        </div>
        <h1 className="text-2xl font-bold text-white">代理配置</h1>
        <p className="text-sm text-slate-400 mt-1">
          配置文件：
          <code className="text-emerald-400 bg-slate-800 px-1.5 py-0.5 rounded text-xs">
            {rawPath}
          </code>
        </p>
      </header>

      {message && (
        <div
          className={`mb-4 px-4 py-3 rounded-lg text-sm ${
            message.type === 'ok'
              ? 'bg-emerald-900/40 border border-emerald-700 text-emerald-300'
              : 'bg-red-900/40 border border-red-700 text-red-300'
          }`}
        >
          {message.text}
        </div>
      )}

      {/* 代理状态总览 */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
        {DEFAULT_AGENTS.map((name) => {
          const s = agentStatuses[name]
          return (
            <div key={name} className="bg-slate-800/40 rounded-xl border border-slate-700/50 px-5 py-4">
              <div className="flex items-center justify-between mb-2">
                <span className="text-sm font-medium text-slate-300">
                  {AGENT_DOCS[name]?.title ?? name}
                </span>
                <StatusBadge status={s} />
              </div>
              <ModelDisplay status={s} configuredModel={config?.agents[name]?.model ?? ''} />
              {s?.error && (
                <div className="mt-2 text-xs text-red-400/80 bg-red-950/30 px-2 py-1 rounded truncate">
                  {s.error}
                </div>
              )}
            </div>
          )
        })}
      </div>

      <div className="space-y-6">
        {DEFAULT_AGENTS.map((name) => (
          <AgentForm
            key={name}
            name={name}
            config={config?.agents[name]}
            status={agentStatuses[name]}
            onSave={handleSaveAgent}
            saving={saving}
          />
        ))}

        {/* 编排器配置 */}
        {config?.orchestrator && (
          <div className="bg-slate-800/60 rounded-xl border border-slate-700 p-5">
            <h3 className="text-base font-semibold text-white mb-3">编排器</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
              <div>
                <span className="text-slate-400">最大重试次数：</span>
                <span className="text-slate-200 font-mono ml-2">{config.orchestrator.max_retries}</span>
              </div>
              <div>
                <span className="text-slate-400">轮询间隔：</span>
                <span className="text-slate-200 font-mono ml-2">{config.orchestrator.poll_interval}s</span>
              </div>
            </div>
            <p className="text-xs text-slate-600 mt-2">编排器参数暂不支持在线修改，请直接编辑 config.yaml</p>
          </div>
        )}

        {/* 原始 config.yaml 查看器 */}
        <div className="bg-slate-800/60 rounded-xl border border-slate-700 p-5">
          <button
            onClick={() => setShowRaw(!showRaw)}
            className="flex items-center justify-between w-full"
          >
            <h3 className="text-base font-semibold text-white">config.yaml 原始内容</h3>
            <span className="text-xs text-slate-500">{showRaw ? '收起' : '展开'}</span>
          </button>
          {showRaw && (
            <pre className="mt-3 p-4 rounded-lg bg-slate-900 text-xs text-slate-300 font-mono overflow-auto max-h-96 whitespace-pre-wrap">
              {rawYaml || '# config.yaml 不存在或为空'}
            </pre>
          )}
        </div>

        {/* 快速操作提示 */}
        <div className="bg-slate-800/60 rounded-xl border border-slate-700 p-5">
          <h3 className="text-base font-semibold text-white mb-3">快速操作</h3>
          <div className="space-y-2 text-sm text-slate-400">
            <div>
              <code className="text-amber-400 bg-slate-900 px-1.5 py-0.5 rounded text-xs">cat {rawPath}</code>
              <span className="ml-2">终端查看配置文件</span>
            </div>
            <div>
              <code className="text-amber-400 bg-slate-900 px-1.5 py-0.5 rounded text-xs">export OPENAI_API_KEY=sk-...</code>
              <span className="ml-2">临时设置 API key（终端环境变量，重启失效）</span>
            </div>
            <div>
              <code className="text-amber-400 bg-slate-900 px-1.5 py-0.5 rounded text-xs">which claude</code>
              <span className="ml-2">检查 Claude CLI 是否已安装</span>
            </div>
            <div>
              <code className="text-amber-400 bg-slate-900 px-1.5 py-0.5 rounded text-xs">claude --print "hello"</code>
              <span className="ml-2">验证 Claude CLI 连通性</span>
            </div>
            <div>
              <code className="text-amber-400 bg-slate-900 px-1.5 py-0.5 rounded text-xs">curl {`${rawPath.includes(':') ? '' : 'http://127.0.0.1:8000'}/health`}</code>
              <span className="ml-2">验证后端是否运行</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
