# 多AI协同编排器

一个可视化多AI代理编排工具。三个 AI 代理按流水线协作：Claude Code 负责规划，Codex 负责编码，技术写作者负责文档生成。通过实时看板观察任务在代理之间流转，支持流式推理可视化。

## 快速开始

### 1. 安装依赖

```bash
# 后端
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt

# 前端
cd frontend && npm install && cd ..
```

### 2. 验证 Claude CLI

```bash
claude --print "hello"
```

### 3. 启动服务（需要两个终端）

**终端 1 — 后端（端口 8000）：**

```bash
cd /path/to/multi-ai-orchestrator
source .venv/bin/activate
uvicorn src.main:app --reload
```

**终端 2 — 前端（端口 3000）：**

```bash
cd /path/to/multi-ai-orchestrator/frontend
npm run dev
```

### 4. 打开浏览器

访问 `http://localhost:3000`

### 日志排查

- **后端日志：** 终端 stdout，或 `tail -f data/logs/orchestrator-YYYYMMDD.log`
- **前端日志：** 浏览器 F12 → Console，前缀 `[WS]` `[API]` `[App]` `[Settings]`
- **详细日志：** 编辑 `config.yaml` 中 `logging.level: DEBUG`

## 三代理流水线

```
QUEUED → PLANNING → BUILDING → DOCUMENTING → DONE
  │        │           │            │
  │      Claude      Codex       Writer
  │     (规划)       (编码)       (文档)
  │        ↓           ↓            ↓
  └────────┴───────────┴────────────┴──→ FAILED
```

| 代理 | 默认供应商 | 用途 |
|------|-----------|------|
| Claude Code | 本地 CLI（subprocess） | 需求分析、任务规划 |
| Codex | OpenAI | 代码实现、功能开发 |
| 技术写作者 | OpenAI | 文档生成、CHANGELOG、使用手册 |

## 多厂商供应商支持

支持 10 个 AI 服务商，每个代理可独立配置不同供应商：

| 供应商 | API 格式 | 默认模型 |
|--------|----------|----------|
| OpenAI | OpenAI 兼容 | gpt-4o, gpt-4o-mini, gpt-4.1, o4-mini |
| DeepSeek | OpenAI 兼容 | deepseek-chat, deepseek-coder, deepseek-r1 |
| 通义千问 | OpenAI 兼容 | qwen-max, qwen-plus, qwen-turbo |
| 智谱 GLM | OpenAI 兼容 | glm-4-plus, glm-4, glm-4-flash |
| 月之暗面 Kimi | OpenAI 兼容 | moonshot-v1-128k, kimi-latest |
| MiniMax | OpenAI 兼容 | MiniMax-Text-01, abab6.5-chat |
| 零一万物 | OpenAI 兼容 | yi-large, yi-medium, yi-spark |
| OpenRouter | OpenAI 兼容 | anthropic/claude-sonnet-4-6, openai/gpt-4o |
| Anthropic | Anthropic 原生 | claude-sonnet-4-6, claude-opus-4-7 |
| Google Gemini | OpenAI 兼容 | gemini-2.0-flash, gemini-1.5-pro |

在前端设置页面选择供应商后，Base URL 会自动填充，模型列表会显示该供应商的默认模型。

## 实时流式可视化

当代理执行任务时，看板卡片会实时显示代理的推理过程：
- 蓝色脉冲光标表示正在流式输出
- 每个 token 通过 WebSocket 实时推送到前端
- 任务完成后流式缓冲自动清除

## 代理配置

在前端点击「代理配置」按钮可视化编辑，或直接编辑 `config.yaml`：

```yaml
agents:
  claude:
    path: claude                    # CLI 路径
    timeout: 300
    prompt_template: "你是一个规划代理。给定这个任务：{description}。输出一个结构化的实现计划。"
  codex:
    provider: deepseek              # 供应商 ID
    base_url: https://api.deepseek.com/v1
    api_key: sk-...                 # API Key
    model: deepseek-coder           # 模型名
    timeout: 600
    prompt_template: "实现这个计划：{plan}。编写代码并输出。"
  writer:
    provider: openai
    base_url: https://api.openai.com/v1
    api_key: sk-...
    model: gpt-4o-mini
    timeout: 300
    prompt_template: "根据构建输出生成文档：{output}"
orchestrator:
  max_retries: 2
  poll_interval: 1.0
```

### AgentConfig 字段

| 字段 | 类型 | 默认值 | 说明 |
|------|------|--------|------|
| `path` | string | `""` | CLI 路径（仅 Claude 使用） |
| `timeout` | int | `300` | 超时秒数 |
| `prompt_template` | string | `""` | 提示词模板 |
| `api_key` | string | `""` | API Key |
| `model` | string | `""` | 模型名 |
| `base_url` | string | `""` | API 端点 Base URL |
| `provider` | string | `""` | 供应商 ID（如 `deepseek`、`openai`） |
| `provider_type` | string | `"api"` | 调用方式：`api` 或 `subprocess` |

## API 端点

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | `/health` | 健康检查 |
| POST | `/tasks` | 创建任务 |
| GET | `/tasks` | 列出所有任务 |
| GET | `/tasks/{id}` | 获取任务详情 |
| GET | `/config` | 获取当前配置（API key 已遮蔽） |
| PUT | `/config` | 更新配置并写入 config.yaml |
| GET | `/config/raw` | 获取 config.yaml 原始内容 |
| GET | `/config/path` | 获取配置文件绝对路径 |
| GET | `/providers` | 列出所有支持的供应商 |
| GET | `/providers/{id}/models` | 从供应商 API 获取模型列表 |
| GET | `/agents/status` | 探测所有代理连接状态 |
| WS | `/ws` | WebSocket 实时状态推送 + 流式推理 |

## 项目结构

```
multi-ai-orchestrator/
├── src/
│   ├── main.py                  # FastAPI 入口（API + WebSocket）
│   ├── config.py                # 配置加载（config.yaml）
│   ├── database.py              # SQLite 数据层
│   ├── models/
│   │   ├── task.py              # 任务模型 + 状态机
│   │   └── agent_result.py      # 代理结果模型
│   ├── agents/
│   │   ├── base.py              # 代理适配器基类（含流式回调）
│   │   ├── api_adapter.py       # 通用 API 适配器（OpenAI/Anthropic）
│   │   ├── claude_adapter.py    # Claude CLI 适配器
│   │   ├── codex_adapter.py     # Codex 适配器（内部使用 APIAdapter）
│   │   └── tech_writer_adapter.py # 技术写作者适配器
│   ├── providers/
│   │   ├── models.py            # Provider/Model 数据模型
│   │   ├── registry.py          # 供应商注册表（10 个供应商）
│   │   └── fetcher.py           # 模型列表自动获取
│   ├── orchestrator/
│   │   └── engine.py            # 编排引擎（动态流水线）
│   └── websocket/
│       └── manager.py           # WebSocket 管理（含流式推送）
├── frontend/
│   ├── src/
│   │   ├── App.tsx              # 主应用（含流式状态管理）
│   │   ├── types.ts             # TypeScript 类型定义
│   │   ├── hooks/
│   │   │   └── useWebSocket.ts  # WebSocket 钩子（含 agent_stream）
│   │   └── components/
│   │       ├── KanbanBoard.tsx  # 六列看板
│   │       ├── TaskCard.tsx     # 任务卡片（含流式推理显示）
│   │       ├── TaskForm.tsx     # 任务提交表单
│   │       └── SettingsPage.tsx # 设置页（供应商选择 + 三代理配置）
│   └── vite.config.ts           # Vite 配置（含代理）
├── docs/design.md               # 设计文档
├── config.yaml                  # 代理配置
├── requirements.txt
└── README.md
```

## 技术栈

- **后端：** Python 3.14, FastAPI, SQLAlchemy, aiosqlite, openai, anthropic, httpx
- **前端：** React 19, TypeScript, TailwindCSS, Vite
- **数据库：** SQLite（WAL 模式）
- **实时通信：** WebSocket（状态变更 + 流式推理推送）

## 设计文档

详见 `docs/design.md`
