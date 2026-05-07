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

### 2. 配置

复制配置模板并填入 API Key：

```bash
cp config.yaml.example config.yaml
# 编辑 config.yaml，填入各代理的 api_key
```

或启动后在前端「代理配置」页面可视化编辑。

### 3. 验证 Claude CLI

```bash
claude --print "hello"
```

### 4. 启动服务（需要两个终端）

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

### 5. 打开浏览器

访问 `http://localhost:3000`

### 日志排查

- **后端日志：** 终端 stdout，或 `tail -f data/logs/YYYYMMDD/system_*.log`
- **前端日志：** 浏览器 F12 → Console，前缀 `[WS]` `[API]` `[App]` `[Settings]`
- **详细日志：** 编辑 `config.yaml` 中 `logging.level: DEBUG`

## 三代理流水线

```
QUEUED → PLANNING → CONFIRMING → BUILDING → DOCUMENTING → TESTING → DONE
  │        │           │            │            │           │
  │      Claude      用户确认      Codex       Writer      用户验证
  │     (规划)       (补充需求)    (编码)       (文档)      (通过/失败)
  │        ↓           ↓            ↓            ↓           ↓
  └────────┴───────────┴────────────┴────────────┴───────────┴──→ FAILED
                                                                     ↑
                                                          REPAIRING ──┘
                                                          (修复后重新测试)
```

| 阶段 | 代理 | 说明 |
|------|------|------|
| PLANNING | Claude Code | 需求分析、任务规划，可通过 `[NEED_CONFIRM]` 标记触发需求确认 |
| CONFIRMING | 用户交互 | 用户回复补充信息或跳过确认 |
| BUILDING | Codex | 代码实现、功能开发 |
| DOCUMENTING | 技术写作者 | 生成 API 文档、CHANGELOG、使用手册 |
| TESTING | 用户交互 | 用户验证产出，点击「通过」→ DONE，「失败」→ REPAIRING |
| REPAIRING | 编排引擎 | 记录失败原因，用户可重试回到 PLANNING |

### 版本管理

- 每个任务从 `v0.1` 开始
- 重试/修复时版本号自动递增：`v0.1 → v0.2 → ... → v0.9 → v1.0`
- 测试通过后版本号封版，记录在项目文件中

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
| `prompt_template` | string | `""` | 提示词模板，支持 `{description}`、`{plan}`、`{output}` 变量 |
| `api_key` | string | `""` | API Key |
| `model` | string | `""` | 模型名 |
| `base_url` | string | `""` | API 端点 Base URL |
| `provider` | string | `""` | 供应商 ID（如 `deepseek`、`openai`） |
| `provider_type` | string | `"api"` | 调用方式：`api` 或 `subprocess` |

## API 端点

### 任务管理

| 方法 | 路径 | 说明 |
|------|------|------|
| POST | `/tasks` | 创建任务（自动重复检测） |
| GET | `/tasks` | 列出所有未删除的任务 |
| GET | `/tasks/{id}` | 获取单个任务详情 |
| GET | `/tasks/check-duplicate?description=...` | 检查是否有相似任务 |

### 任务操作

| 方法 | 路径 | 说明 |
|------|------|------|
| POST | `/tasks/{id}/test` | 提交测试结果（`passed: true/false`） |
| POST | `/tasks/{id}/retry` | 重试失败/修复中的任务（重置到 QUEUED） |
| POST | `/tasks/{id}/resume` | 续跑失败任务（从失败点继续，保留已有输出） |
| POST | `/tasks/{id}/pause` | 置顶任务优先执行 |
| POST | `/tasks/{id}/quick-execute` | 快速执行（跳过队列等待） |
| POST | `/tasks/{id}/confirm-reply` | 回复需求确认（补充信息后重新规划） |
| POST | `/tasks/{id}/confirm-skip` | 跳过需求确认（直接进入构建） |

### 回收站

| 方法 | 路径 | 说明 |
|------|------|------|
| POST | `/tasks/{id}/delete` | 软删除任务（移入回收站） |
| POST | `/tasks/{id}/restore` | 从回收站恢复任务 |
| DELETE | `/tasks/{id}/permanent` | 永久删除任务（不可逆） |
| GET | `/trash` | 列出回收站中的任务 |

### 项目文件

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | `/tasks/{id}/files` | 列出任务的项目文件 |
| GET | `/tasks/{id}/files/{filename}` | 读取指定文件内容 |

### 配置管理

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | `/config` | 获取当前配置（API key 已遮蔽） |
| PUT | `/config` | 更新配置并写入 config.yaml |
| GET | `/config/raw` | 获取 config.yaml 原始内容 |
| GET | `/config/path` | 获取配置文件绝对路径 |

### 代理与供应商

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | `/agents/status` | 探测所有代理连接状态 |
| GET | `/providers` | 列出所有支持的供应商 |
| GET | `/providers/{id}/models` | 从供应商 API 获取模型列表 |

### Git 操作

| 方法 | 路径 | 说明 |
|------|------|------|
| POST | `/git/commit` | 手动触发 Git 提交 |
| POST | `/git/push` | 一键 Git Push |

### 实时通信

| 方法 | 路径 | 说明 |
|------|------|------|
| WS | `/ws` | WebSocket 实时状态推送 + 流式推理 |

### 其他

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | `/health` | 健康检查 |

## 项目结构

```
multi-ai-orchestrator/
├── src/
│   ├── main.py                  # FastAPI 入口（API + WebSocket）
│   ├── config.py                # 配置加载（config.yaml）
│   ├── database.py              # SQLite 数据层（WAL 模式）
│   ├── projects.py              # 项目文件管理（代码提取、README 生成、上下文归档）
│   ├── models/
│   │   ├── task.py              # 任务模型 + 状态机（9 个状态）
│   │   └── agent_result.py      # 代理结果模型
│   ├── agents/
│   │   ├── base.py              # 代理适配器基类（含流式回调类型）
│   │   ├── api_adapter.py       # 通用 API 适配器（OpenAI/Anthropic 双格式）
│   │   ├── claude_adapter.py    # Claude CLI 适配器（subprocess 管道）
│   │   ├── codex_adapter.py     # Codex 适配器（委托 APIAdapter）
│   │   └── tech_writer_adapter.py # 技术写作者适配器（委托 APIAdapter）
│   ├── providers/
│   │   ├── models.py            # Provider/Model 数据模型
│   │   ├── registry.py          # 供应商注册表（10 个供应商）
│   │   └── fetcher.py           # 模型列表自动获取
│   ├── orchestrator/
│   │   └── engine.py            # 编排引擎（串行队列 + 指数退避重试）
│   └── websocket/
│       └── manager.py           # WebSocket 管理（广播 + 流式推送）
├── frontend/
│   ├── src/
│   │   ├── App.tsx              # 主应用（状态管理 + API 调用）
│   │   ├── types.ts             # TypeScript 类型定义
│   │   ├── hooks/
│   │   │   └── useWebSocket.ts  # WebSocket 钩子（3 秒自动重连）
│   │   └── components/
│   │       ├── KanbanBoard.tsx  # 五列看板
│   │       ├── TaskCard.tsx     # 任务卡片（流式推理 + 详情弹窗）
│   │       ├── TaskForm.tsx     # 任务提交表单（防抖重复检测）
│   │       └── SettingsPage.tsx # 设置页（供应商选择 + 三代理配置）
│   └── vite.config.ts           # Vite 配置（含 API/WS 代理）
├── docs/
│   ├── design.md                # 设计文档（问题分析、方案对比）
│   ├── api.md                   # API 参考文档（REST + WebSocket）
│   └── architecture.md          # 架构文档（系统架构、数据流）
├── config.yaml.example          # 配置模板
├── CHANGELOG.md                 # 变更日志
├── requirements.txt
└── README.md
```

## 技术栈

- **后端：** Python 3.14, FastAPI, SQLAlchemy + aiosqlite, Pydantic 2.0, openai, anthropic, httpx
- **前端：** React 19, TypeScript, TailwindCSS 4, Vite 8
- **数据库：** SQLite（WAL 模式）
- **实时通信：** WebSocket（状态变更 + 流式推理推送）

## 文档

- [设计文档](docs/design.md) — 问题分析、方案对比、Phase 1 架构设计
- [API 参考](docs/api.md) — 完整的 REST API + WebSocket 文档
- [架构文档](docs/architecture.md) — 系统架构详解
