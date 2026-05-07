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
      'timeout: 单次规划超时（秒），默认 300',
      'model: Claude 模型名，留空使用 CLI 默认模型',
      'prompt_template: 提示词模板，{description} 会被替换为任务描述',
    ],
  },
  codex: {
    title: 'Codex (构建代理)',
    hints: [
      '选择供应商后 base_url 会自动填充，也可手动修改',
      'timeout: 单次构建超时（秒），默认 600',
      'api_key: 供应商 API Key',
      'model: 从供应商模型列表中选择，或自定义输入',
    ],
  },
  writer: {
    title: '技术写作者 (文档代理)',
    hints: [
      '选择供应商后 base_url 会自动填充，也可手动修改',
      'timeout: 单次文档生成超时（秒），默认 300',
      'api_key: 供应商 API Key',
      'model: 从供应商模型列表中选择',
    ],
  },
}

const DEFAULT_AGENTS = ['claude', 'codex', 'writer']

// ── 状态指示器 ──

function StatusBadge({ status }: { status: AgentStatus | undefined }) {
  if (!status) {
    return (
      <span className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full bg-slate-700 text-slate-500">
        <span className="w-1.5 h-1.5 rounded-full bg-slate-500 animate-pulse" />
        检测中
      </span>
    )
  }
  if (status.connected) {
    return (
      <span className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full bg-emerald-900/50 text-emerald-400 border border-emerald-800 max-w-full">
        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
        <span className="shrink-0">已连接</span>
        {status.version && <span className="text-emerald-600 ml-0.5 truncate max-w-[160px]" title={status.version}>{status.version}</span>}
      </span>
    )
  }
  return (
    <span className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full bg-red-900/50 text-red-400 border border-red-800" title={status.error || ''}>
      <span className="w-1.5 h-1.5 rounded-full bg-red-400" />
      未连接
    </span>
  )
}

// ── 供应商选择器 ──

function ProviderSelector({
  value, onChange, baseUrl, onBaseUrlChange,
}: {
  value: string; onChange: (p: string) => void; baseUrl: string; onBaseUrlChange: (u: string) => void
}) {
  const [providers, setProviders] = useState<ProviderInfo[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    fetch(`${API_BASE}/providers`)
      .then((r) => r.json())
      .then((data: ProvidersResponse) => setProviders(data.providers || []))
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [])

  const selected = providers.find((p) => p.id === value)

  const handleSelect = (providerId: string) => {
    onChange(providerId)
    const p = providers.find((pr) => pr.id === providerId)
    if (p) onBaseUrlChange(p.base_url)
  }

  return (
    <div className="space-y-3">
      <div>
        <label className="block text-[11px] text-slate-500 mb-1">供应商</label>
        <select
          value={value}
          onChange={(e) => handleSelect(e.target.value)}
          className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-slate-200 text-sm focus:border-blue-500 focus:outline-none"
        >
          <option value="">-- 选择供应商 --</option>
          {loading && <option disabled>加载中...</option>}
          {providers.map((p) => (
            <option key={p.id} value={p.id}>{p.name}</option>
          ))}
        </select>
      </div>
      <div>
        <label className="block text-[11px] text-slate-500 mb-1">
          Base URL
          {selected && <span className="ml-1 text-slate-600">({selected.api_format})</span>}
        </label>
        <input
          value={baseUrl}
          onChange={(e) => onBaseUrlChange(e.target.value)}
          className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-slate-200 text-xs font-mono focus:border-blue-500 focus:outline-none"
          placeholder="https://api.example.com/v1"
        />
      </div>
    </div>
  )
}

// ── 模型选择器 ──

function ModelSelector({ providerId, value, onChange }: { providerId: string; value: string; onChange: (m: string) => void }) {
  const [models, setModels] = useState<ModelInfo[]>([])
  const [defaultModels, setDefaultModels] = useState<string[]>([])
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!providerId) { setDefaultModels([]); return }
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
    try {
      const res = await fetch(`${API_BASE}/providers/${providerId}/models`)
      const data: ModelsResponse = await res.json()
      if (data.models) setModels(data.models)
    } catch {} finally { setLoading(false) }
  }

  const displayModels = models.length > 0 ? models.map((m) => m.id) : defaultModels

  return (
    <div>
      <div className="flex items-center justify-between mb-1">
        <label className="text-[11px] text-slate-500">模型名称 <span className="text-slate-600">（可自定义）</span></label>
        {providerId && (
          <button type="button" onClick={handleRefresh} disabled={loading}
            className="text-[11px] text-blue-400 hover:text-blue-300 disabled:opacity-40">
            {loading ? '获取中...' : '刷新列表'}
          </button>
        )}
      </div>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        list={`model-list-${providerId}`}
        className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-slate-200 text-xs font-mono focus:border-blue-500 focus:outline-none"
        placeholder="留空使用默认模型"
      />
      <datalist id={`model-list-${providerId}`}>
        {displayModels.map((m) => <option key={m} value={m} />)}
      </datalist>
      {displayModels.length > 0 && (
        <div className="flex flex-wrap gap-1 mt-1.5 max-h-16 overflow-auto">
          {displayModels.map((m) => (
            <button key={m} type="button" onClick={() => onChange(m)}
              className={`text-[10px] px-1.5 py-0.5 rounded border transition-colors truncate max-w-[150px] ${
                value === m ? 'bg-blue-600/30 border-blue-500 text-blue-300' : 'bg-slate-900 border-slate-700 text-slate-500 hover:border-slate-500'
              }`} title={m}>
              {m}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

// ── 代理表单（可折叠） ──

function AgentForm({
  name, config, status, onSave, saving,
}: {
  name: string; config: AppConfig['agents'][string] | undefined; status: AgentStatus | undefined
  onSave: (name: string, updates: AgentConfigUpdate) => Promise<void>; saving: boolean
}) {
  const [expanded, setExpanded] = useState(false)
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
      setPath(config.path); setTimeout_(config.timeout); setModel(config.model)
      setPromptTemplate(config.prompt_template); setProvider(config.provider); setBaseUrl(config.base_url)
    }
  }, [config])

  const doc = AGENT_DOCS[name] ?? { title: name, hints: [] }
  const hasApiKey = !!config?.api_key
  const isApiAgent = name !== 'claude'
  const activeModel = status?.model || model || '默认'

  const handleSave = async () => {
    const updates: AgentConfigUpdate = {}
    if (path !== (config?.path ?? '')) updates.path = path
    if (timeout_ !== (config?.timeout ?? 300)) updates.timeout = timeout_
    if (apiKey) updates.api_key = apiKey
    if (model !== (config?.model ?? '')) updates.model = model
    if (promptTemplate !== (config?.prompt_template ?? '')) updates.prompt_template = promptTemplate
    if (provider !== (config?.provider ?? '')) updates.provider = provider
    if (baseUrl !== (config?.base_url ?? '')) updates.base_url = baseUrl
    await onSave(name, updates)
    setApiKey(''); setDirty(false)
  }

  return (
    <div className="bg-slate-800/60 rounded-lg border border-slate-700/50 overflow-hidden">
      {/* 头部 — 始终可见 */}
      <button
        onClick={() => setExpanded(!expanded)}
        className="w-full flex items-center justify-between px-4 py-3 hover:bg-slate-700/30 transition-colors"
      >
        <div className="flex items-center gap-2">
          <span className="text-sm font-medium text-white">{doc.title}</span>
          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-700 text-slate-400">{name}</span>
        </div>
        <div className="flex items-center gap-2">
          <StatusBadge status={status} />
          <span className="text-xs text-slate-500 font-mono truncate max-w-[140px]" title={activeModel}>{activeModel}</span>
          <span className={`text-slate-500 transition-transform shrink-0 ${expanded ? 'rotate-180' : ''}`}>▾</span>
        </div>
      </button>

      {/* 展开内容 */}
      {expanded && (
        <div className="px-4 pb-4 border-t border-slate-700/50 pt-3 space-y-3">
          {/* Claude 专属 */}
          {name === 'claude' && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">CLI 路径</label>
                <input value={path} onChange={(e) => { setPath(e.target.value); setDirty(true) }}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-slate-200 text-xs font-mono focus:border-blue-500 focus:outline-none" placeholder="claude" />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">超时（秒）</label>
                <input type="number" value={timeout_} onChange={(e) => { setTimeout_(Number(e.target.value)); setDirty(true) }}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-slate-200 text-xs font-mono focus:border-blue-500 focus:outline-none" />
              </div>
            </div>
          )}

          {/* API 代理专属 */}
          {isApiAgent && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <ProviderSelector value={provider} onChange={(p) => { setProvider(p); setDirty(true) }}
                  baseUrl={baseUrl} onBaseUrlChange={(url) => { setBaseUrl(url); setDirty(true) }} />
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">超时（秒）</label>
                  <input type="number" value={timeout_} onChange={(e) => { setTimeout_(Number(e.target.value)); setDirty(true) }}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-slate-200 text-xs font-mono focus:border-blue-500 focus:outline-none" />
                </div>
              </div>
              <ModelSelector providerId={provider} value={model} onChange={(m) => { setModel(m); setDirty(true) }} />
            </>
          )}

          {/* Claude 模型 */}
          {name === 'claude' && (
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">模型名称 <span className="text-slate-600">（留空使用 CLI 默认）</span></label>
              <input value={model} onChange={(e) => { setModel(e.target.value); setDirty(true) }}
                className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-slate-200 text-xs font-mono focus:border-blue-500 focus:outline-none"
                placeholder="留空使用 CLI 默认模型" />
            </div>
          )}

          {/* API Key */}
          <div>
            <label className="block text-[11px] text-slate-500 mb-1">
              API Key
              {hasApiKey && <span className="ml-1 text-emerald-500">已配置: {config?.api_key}</span>}
            </label>
            <div className="relative">
              <input type={showKey ? 'text' : 'password'} value={apiKey}
                onChange={(e) => { setApiKey(e.target.value); setDirty(true) }}
                className="w-full px-2.5 py-1.5 pr-14 rounded-lg bg-slate-900 border border-slate-700 text-slate-200 text-xs font-mono focus:border-blue-500 focus:outline-none"
                placeholder={hasApiKey ? '留空保持现有' : 'sk-...'} />
              <button type="button" onClick={() => setShowKey(!showKey)}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-[11px] text-slate-500 hover:text-slate-300">
                {showKey ? '隐藏' : '显示'}
              </button>
            </div>
          </div>

          {/* 提示词模板 */}
          <div>
            <label className="block text-[11px] text-slate-500 mb-1">
              提示词模板 <span className="text-slate-600">({name === 'claude' ? '{description}' : name === 'codex' ? '{plan}' : '{output}'})</span>
            </label>
            <textarea value={promptTemplate} onChange={(e) => { setPromptTemplate(e.target.value); setDirty(true) }}
              rows={2}
              className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-slate-200 text-xs font-mono focus:border-blue-500 focus:outline-none resize-y" />
          </div>

          {/* 保存按钮 */}
          <div className="flex items-center justify-between">
            <div className="text-[10px] text-slate-600 max-w-[60%]">
              {doc.hints.slice(0, 2).map((h, i) => <div key={i}>{h}</div>)}
            </div>
            <button onClick={handleSave} disabled={!dirty || saving}
              className="px-3 py-1.5 rounded-lg bg-blue-600 text-white text-sm hover:bg-blue-500 disabled:opacity-40 disabled:cursor-not-allowed transition-colors">
              {saving ? '保存中...' : '保存'}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

// ── 设置抽屉 ──

export function SettingsDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [configData, setConfigData] = useState<ConfigResponse | null>(null)
  const [rawYaml, setRawYaml] = useState('')
  const [rawPath, setRawPath] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)
  const [showRaw, setShowRaw] = useState(false)
  const [agentStatuses, setAgentStatuses] = useState<Record<string, AgentStatus>>({})

  const fetchConfig = useCallback(async () => {
    try {
      const [cfgRes, rawRes, pathRes] = await Promise.all([
        fetch(`${API_BASE}/config`).then((r) => r.json()),
        fetch(`${API_BASE}/config/raw`).then((r) => r.json()),
        fetch(`${API_BASE}/config/path`).then((r) => r.json()),
      ])
      setConfigData(cfgRes); setRawYaml(rawRes.content); setRawPath(pathRes.path)
    } catch (e) {
      setMessage({ type: 'err', text: `加载配置失败: ${e}` })
    } finally { setLoading(false) }
  }, [])

  const fetchAgentStatus = useCallback(async () => {
    try {
      const res: AgentsStatusResponse = await fetch(`${API_BASE}/agents/status`).then((r) => r.json())
      setAgentStatuses(res.agents)
    } catch {}
  }, [])

  useEffect(() => {
    if (open) { fetchConfig(); fetchAgentStatus() }
  }, [open, fetchConfig, fetchAgentStatus])

  const handleSaveAgent = async (name: string, updates: AgentConfigUpdate) => {
    setSaving(true); setMessage(null)
    try {
      const res = await fetch(`${API_BASE}/config`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ agents: { [name]: updates } }),
      })
      const data = await res.json()
      if (data.saved) {
        setMessage({ type: 'ok', text: `${name} 配置已保存` })
        await fetchConfig(); fetchAgentStatus()
      } else {
        setMessage({ type: 'err', text: '保存失败' })
      }
    } catch (e) {
      setMessage({ type: 'err', text: `保存失败: ${e}` })
    } finally { setSaving(false) }
  }

  if (!open) return null

  const connectedCount = Object.values(agentStatuses).filter(s => s.connected).length
  const totalAgents = DEFAULT_AGENTS.length
  const allConnected = connectedCount === totalAgents

  return (
    <>
      {/* 遮罩 */}
      <div className="fixed inset-0 z-40 bg-black/40 backdrop-blur-sm" onClick={onClose} />
      {/* 抽屉 */}
      <div className="fixed right-0 top-0 bottom-0 z-50 w-[560px] max-w-[90vw] bg-slate-900 border-l border-slate-700 flex flex-col shadow-2xl">

        {/* 头部 */}
        <div className="shrink-0 px-5 py-4 border-b border-slate-800">
          <div className="flex items-center justify-between mb-1">
            <div className="flex items-center gap-2.5">
              <div className={`w-2 h-2 rounded-full ${allConnected ? 'bg-emerald-400' : connectedCount > 0 ? 'bg-yellow-400' : 'bg-red-400'}`} />
              <h2 className="text-base font-semibold text-white">系统配置</h2>
            </div>
            <button onClick={onClose} className="text-slate-400 hover:text-white text-xl leading-none transition-colors">&times;</button>
          </div>
          <div className="flex items-center gap-3 text-[11px] text-slate-500">
            <span>{totalAgents} 个代理 · {connectedCount} 个已连接</span>
            <span className="text-slate-600">|</span>
            <span className="font-mono text-slate-600 truncate max-w-[280px]" title={rawPath}>{rawPath}</span>
          </div>
        </div>

        {/* 内容 */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
          {message && (
            <div className={`px-3 py-2 rounded-lg text-xs ${
              message.type === 'ok' ? 'bg-emerald-900/40 border border-emerald-700 text-emerald-300' : 'bg-red-900/40 border border-red-700 text-red-300'
            }`}>{message.text}</div>
          )}

          {loading ? (
            <div className="text-center py-10 text-slate-500 text-sm">加载中...</div>
          ) : (
            <>
              {/* 代理配置区 */}
              <div>
                <h3 className="text-[11px] font-medium text-slate-500 uppercase tracking-wider mb-3">代理配置</h3>
                <div className="space-y-3">
                  {DEFAULT_AGENTS.map((name) => (
                    <AgentForm
                      key={name}
                      name={name}
                      config={configData?.config?.agents[name]}
                      status={agentStatuses[name]}
                      onSave={handleSaveAgent}
                      saving={saving}
                    />
                  ))}
                </div>
              </div>

              {/* 分隔 */}
              <div className="border-t border-slate-800" />

              {/* 编排器参数 */}
              {configData?.config?.orchestrator && (
                <div>
                  <h3 className="text-[11px] font-medium text-slate-500 uppercase tracking-wider mb-3">编排器</h3>
                  <div className="bg-slate-800/40 rounded-lg border border-slate-700/50 px-4 py-3">
                    <div className="grid grid-cols-2 gap-3">
                      <div className="bg-slate-900/50 rounded-lg px-3 py-2.5">
                        <div className="text-[10px] text-slate-500 mb-0.5">最大重试次数</div>
                        <div className="text-lg font-mono text-white">{configData.config.orchestrator.max_retries}</div>
                      </div>
                      <div className="bg-slate-900/50 rounded-lg px-3 py-2.5">
                        <div className="text-[10px] text-slate-500 mb-0.5">轮询间隔</div>
                        <div className="text-lg font-mono text-white">{configData.config.orchestrator.poll_interval}<span className="text-xs text-slate-500 ml-1">s</span></div>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* 分隔 */}
              <div className="border-t border-slate-800" />

              {/* 原始 YAML */}
              <div>
                <button onClick={() => setShowRaw(!showRaw)}
                  className="flex items-center justify-between w-full text-[11px] text-slate-500 hover:text-slate-300 transition-colors uppercase tracking-wider font-medium">
                  <span>config.yaml 原始内容</span>
                  <span className={`transition-transform ${showRaw ? 'rotate-180' : ''}`}>▾</span>
                </button>
                {showRaw && (
                  <pre className="mt-2 p-3 rounded-lg bg-slate-950 border border-slate-800 text-[11px] text-slate-300 font-mono overflow-auto max-h-64 whitespace-pre-wrap">
                    {rawYaml || '# 空'}
                  </pre>
                )}
              </div>
            </>
          )}
        </div>

        {/* 底部 */}
        <div className="shrink-0 px-5 py-3 border-t border-slate-800 flex items-center justify-between text-[10px] text-slate-600">
          <span>多AI协同编排器</span>
          <button onClick={() => { fetchConfig(); fetchAgentStatus() }}
            className="text-blue-400 hover:text-blue-300 transition-colors">刷新状态</button>
        </div>
      </div>
    </>
  )
}
