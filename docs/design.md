# 设计：多AI协同编排仪表盘

由 /office-hours 生成于 2026-05-07
分支: unknown
仓库: local
状态: DRAFT
模式: Builder

## 问题描述

用户希望构建一个多AI协作工具，让不同的AI代理（Claude Code负责规划，Codex负责开发，后续加入Gemini负责文档）通过实时可视化流水线仪表盘协同工作。核心需求是从零搭建一个多代理系统来学习其工作原理。

## 这个东西酷在哪

看智能流动。仪表盘本身就是产品，不是附加功能。打开它，看到任务进入流水线，看Claude做规划，看Codex做开发，卡片在列之间实时滑动。

**未来愿景（v1不做）：** 代理之间互相推回，分歧亮红灯，共识亮绿灯。两个智能收敛到一个谁也单独达不到的结果。这是10倍版本——先做线性流水线，跑通后再加反馈循环。

## 约束条件

- **环境：** Claude Code (v2.1.119) 和 Codex CLI (v0.80.0) 已安装。Gemini CLI 未安装——推迟到Phase 2。
- **技能水平：** 用户正在学编程。架构要干净但不过度工程化。
- **范围：** 先做两个代理（Claude Code + Codex）。架构必须可扩展以接入第三个（Gemini）。
- **平台：** macOS (Darwin 24.6.0)
- **数据库：** Phase 1只用SQLite，不用Postgres。

## 前提

1. 先用两个AI（Claude Code + Codex），架构可扩展以接入第三个 — 已确认
2. 实时可视化是核心价值，不是锦上添花 — 已确认
3. 错误恢复是必须的，不是"以后再说" — 已确认
4. 目前用于自学，未来可能扩展/开源 — 已确认

## 跨模型视角

Claude子代理的独立意见（Codex不可用——不在git仓库中）：

- **最酷的版本：** 不是流水线，是对抗协作循环。Claude提方案，Codex反驳，他们谈判。仪表盘显示张力（红色）和收敛（绿色）。
- **关键洞察：** "仪表盘就是产品。其他一切都是为了让他们坐下来观看智能流动而搭的脚手架。"
- **50%的现有方案：** Langfuse（开源）提供LLM调用追踪、成本监控、实时trace查看器。但它只追踪单个代理，不追踪代理间的协作。
- **周末原型：** Node.js + SQLite + 子进程启动器 + Next.js三列仪表盘。

综合判断：对抗协作想法是10倍版本，对v1来说太复杂。先做线性流水线，跑通后再加反馈循环。Langfuse推迟到Phase 2——先跑通核心循环，再加可观测性。

## 考虑过的方案

### 方案A：最小原型（Node.js + SQLite）
- **概述：** 单个Node.js进程，SQLite任务队列，子进程启动Claude Code/Codex CLI，WebSocket仪表盘三列（规划中/构建中/完成）。
- **工作量：** S（1-2个周末）
- **风险：** 低
- **优点：** 最快看到效果；依赖最少；SQLite零配置
- **缺点：** 结构较松散；难以扩展；无内置可观测性
- **复用：** 无——从零搭建

### 方案B：标准架构（Python + FastAPI + React）[已选择]
- **概述：** Python后端（FastAPI），React前端，SQLAlchemy + SQLite管理任务状态，WebSocket实时更新。
- **工作量：** S-M（1-2个周末，约13-19小时）
- **风险：** 中
- **优点：** 行业标准技术栈；Python生态有优秀的AI/ML库；FastAPI原生异步（适合子进程管理）；React文档最全
- **缺点：** 更多组件；如果Python web开发不熟则学习曲线更陡；React样板代码多
- **复用：** Phase 1无

### 方案C：借力现有平台（n8n/Dify）
- **概述：** 用n8n或Dify做编排后端，自建代理适配器和可视化监控层。
- **工作量：** S（1个周末）
- **风险：** 高
- **优点：** 最快出成品；内置工作流编辑器；已有集成
- **缺点：** 最不灵活；依赖第三方路线图；自定义可视化更难
- **复用：** n8n/Dify工作流引擎

**推荐：** 选择B（Python + FastAPI + React），因为用户的核心目标是学习，这个技术栈教最多可迁移的技能，同时具备生产可行性。

## 推荐方案

**Python + FastAPI + React（Phase 1）**

### 架构（Phase 1）

```
┌─────────────────────────────────────────────────────┐
│                   React 前端                          │
│  ┌──────────┐  ┌──────────┐  ┌──────────┐          │
│  │ 排队中   │  │ 执行中   │  │  完成    │          │
│  │  [卡片]  │  │  [卡片]  │  │  [卡片]  │          │
│  └──────────┘  └──────────┘  └──────────┘          │
│         WebSocket 连接（实时更新）                      │
└──────────────────────┬──────────────────────────────┘
                       │
┌──────────────────────┴──────────────────────────────┐
│                FastAPI 后端                           │
│  ┌──────────────┐  ┌──────────────┐                 │
│  │ 任务管理器   │  │  编排器      │                 │
│  │（状态CRUD）  │  │（子进程启动） │                 │
│  └──────┬───────┘  └──────┬───────┘                 │
│         │                  │                         │
│  ┌──────┴───────┐  ┌──────┴───────┐                 │
│  │  SQLite      │  │ 代理适配器   │                 │
│  │ （任务状态） │  │ ┌──────────┐ │                 │
│  │              │  │ │ Claude   │ │                 │
│  └──────────────┘  │ │ 适配器   │ │                 │
│                    │ ├──────────┤ │                 │
│                    │ │ Codex    │ │                 │
│                    │ │ 适配器   │ │                 │
│                    │ └──────────┘ │                 │
│                    └──────────────┘                 │
└─────────────────────────────────────────────────────┘

Phase 2 新增：Gemini 适配器、Langfuse、配置UI
```

### 数据模型

```python
from pydantic import BaseModel
from enum import Enum
from datetime import datetime

class TaskState(str, Enum):
    QUEUED = "queued"          # 任务已创建，等待代理
    PLANNING = "planning"      # Claude Code 正在工作
    BUILDING = "building"      # Codex 正在工作
    DONE = "done"              # 成功完成
    FAILED = "failed"          # 不可恢复的错误（终态，重试耗尽后进入）

class Task(BaseModel):
    id: str                    # uuid
    title: str                 # 用户提供的任务名
    description: str           # 需要做什么
    state: TaskState = TaskState.QUEUED
    assigned_agent: str | None = None  # "claude" | "codex" | None
    plan_path: str | None = None       # 文件路径: ./data/tasks/{id}/plan.md
    plan_preview: str | None = None    # 前500字符，用于仪表盘显示
    implementation_path: str | None = None  # 文件路径: ./data/tasks/{id}/impl/
    implementation_preview: str | None = None  # 前500字符
    error: str | None = None   # 失败时的错误信息
    retry_count: int = 0
    created_at: datetime
    updated_at: datetime

class AgentResult(BaseModel):
    success: bool
    output: str                # 代理的原始标准输出
    error: str | None = None   # 失败时的标准错误
    duration_seconds: float    # 耗时
```

**输出存储：** 代理输出（计划、代码）存储为磁盘文件（`./data/tasks/{id}/`），不内联在SQLite中。SQLite只存500字符预览用于仪表盘显示。避免SQLite行大小限制，输出文件也方便浏览。

### 代理输入/输出约定

提示词通过标准输入（stdin）传递，避免shell引号问题。

**Claude Code 适配器：**
```python
proc = await asyncio.create_subprocess_exec(
    "claude", "--print",
    stdin=asyncio.subprocess.PIPE,
    stdout=asyncio.subprocess.PIPE,
    stderr=asyncio.subprocess.PIPE,
)
prompt = f"你是一个规划代理。给定这个任务：{task.description}。输出一个结构化的实现计划（markdown格式）。"
stdout, stderr = await asyncio.wait_for(
    proc.communicate(input=prompt.encode()),
    timeout=300
)
```
- 输出：从标准输出捕获的markdown计划
- 存储到：`./data/tasks/{id}/plan.md`（完整）+ `task.plan_preview`（前500字符）
- 超时：300秒（5分钟）

**Codex 适配器（OpenAI SDK 回退方案）：**

Codex CLI (`codex exec`) 存在 Cloudflare 403 问题，无法在当前环境使用。
回退方案：使用 OpenAI Python SDK 直接调用 API。

```python
from openai import AsyncOpenAI

client = AsyncOpenAI(timeout=600)
response = await client.responses.create(
    model="o4-mini",
    input=prompt,
    instructions="你是一个代码实现代理。根据计划编写完整、可运行的代码。",
)
```
- 模型可通过环境变量 `OPENAI_MODEL` 覆盖（默认 `o4-mini`）
- 输出：从响应中提取文本内容
- 超时：600秒（10分钟）

**输出清洗：** 去除ANSI颜色码（`\x1b[...m`），移除进度条行。如果输出 < 10字符或匹配错误模式（如 `command not found`、`Error:`、`Traceback`），视为垃圾输出。

**CLI 验证结果：**
- `claude --print "hello"` → 成功，返回干净的标准输出
- `codex exec "hello" --skip-git-repo-check -s read-only` → 失败，Cloudflare 403 Forbidden
- 结论：Claude 适配器使用 subprocess 管道，Codex 适配器回退到 OpenAI SDK

### 任务路由（v1）

简单顺序路由——Phase 1不需要任务类型：
1. 用户创建任务 → 状态：`QUEUED`
2. 编排器拾取任务 → 分配给Claude Code → 状态：`PLANNING`
3. Claude Code完成 → 计划已存储 → 分配给Codex → 状态：`BUILDING`
4. Codex完成 → 实现已存储 → 状态：`DONE`
5. 任何步骤失败 → 重试最多2次 → 然后状态：`FAILED`

### 状态机

```
QUEUED ──→ PLANNING ──→ BUILDING ──→ DONE
              │             │
              ▼             ▼
           (重试)        (重试)
              │             │
              ▼             ▼
           FAILED        FAILED
          （终态）       （终态）
```

FAILED是终态，仅在重试耗尽后进入。重试在内部发生——状态在重试期间保持PLANNING或BUILDING。前端看到重试计数递增，但卡片留在同一列，直到成功或最终失败。

状态转换通过WebSocket实时推送到前端。

### 并发模型

**Phase 1：单任务串行处理。** 编排器一次只处理一个任务的完整流水线，处理完再拾取下一个。这消除了SQLite写入竞争，简化了错误处理。第一个任务之后的任务在QUEUED状态等待。

**重启状态恢复：** 启动时，编排器扫描处于PLANNING或BUILDING状态的任务，标记为FAILED并记录错误"系统重启期间处理中断"。防止任务卡住。

### 错误处理

| 失败模式 | 检测方式 | 响应 |
|---|---|---|
| 子进程超时 | `asyncio.wait_for` 超过300s/600s | 杀掉进程，重试（最多2次） |
| 子进程非零退出 | 返回码检查 | 捕获stderr，重试或标记FAILED |
| 垃圾输出 | 输出 < 10字符或匹配错误模式 | 用不同提示词重试 |
| WebSocket断连 | 客户端断连事件 | 前端自动重连 |
| 数据库锁定 | SQLite `OperationalError` | 100ms后重试写入（WAL模式已启用） |
| 代理CLI未找到 | 启动时 `FileNotFoundError` | 标记任务FAILED，在仪表盘显示错误 |

**默认配置值：**
- `max_retries`：2
- `claude_timeout`：300秒
- `codex_timeout`：600秒
- `db_path`：`./data/orchestrator.db`

### 配置（Phase 1）

`config.yaml` 文件（Phase 1不做配置UI）：
```yaml
agents:
  claude:
    path: claude
    timeout: 300
    prompt_template: "你是一个规划代理..."
  codex:
    path: codex
    timeout: 600
    prompt_template: "实现这个计划..."

orchestrator:
  max_retries: 2
  poll_interval: 1   # 每隔几秒轮询SQLite中的QUEUED任务

database:
  path: ./data/orchestrator.db

server:
  host: 127.0.0.1    # 仅本机访问——不暴露到局域网
  port: 8000

logging:
  level: INFO        # 开发用DEBUG，正常使用用INFO
  format: structured  # 每条日志包含 task_id、agent、state
```

### 日志

Python `logging` 模块，结构化输出到标准输出：
```
2026-05-07 13:10:01 [INFO] task=abc123 agent=claude state=PLANNING msg="开始规划"
2026-05-07 13:10:45 [INFO] task=abc123 agent=claude state=PLANNING msg="规划完成" duration=44s
2026-05-07 13:10:46 [INFO] task=abc123 agent=codex state=BUILDING msg="开始实现"
```
每条日志包含：时间戳、级别、task_id、代理、状态、消息。正常使用用 `logging.INFO`，开发用 `logging.DEBUG`。

### 前端架构

```
frontend/src/
├── App.tsx              # 主应用：状态管理 + API 调用
├── types.ts             # TypeScript 类型定义
├── hooks/
│   └── useWebSocket.ts  # WebSocket 钩子（自动重连）
└── components/
    ├── KanbanBoard.tsx   # 五列看板（排队/规划/构建/完成/失败）
    ├── TaskCard.tsx      # 任务卡片（状态颜色 + 详情展开）
    └── TaskForm.tsx      # 任务提交表单
```

- **状态管理：** React useState + useCallback，无外部状态库
- **WebSocket：** 自定义 useWebSocket 钩子，3秒自动重连
- **样式：** TailwindCSS，深色主题（slate 色系）
- **代理：** Vite 开发服务器代理 `/api` 和 `/ws` 到后端

### 技术栈（Phase 1）
- **后端：** Python 3.14，FastAPI，SQLAlchemy + aiosqlite，asyncio
- **前端：** React 19，TypeScript，TailwindCSS，Vite
- **数据库：** SQLite（WAL模式）
- **进程管理：** asyncio.create_subprocess_exec
- **实时通信：** WebSocket（FastAPI原生）

### Phase 2（未来）
- Gemini 适配器
- Langfuse 集成（逐代理追踪）
- 配置UI（替代config.yaml）
- 对抗协作循环（代理互相推回）
- 任务类型和路由规则

## 未解决的问题

1. ~~**CLI验证：**~~ 已完成。`claude --print` 正常工作，`codex exec` 因 Cloudflare 403 不可用，已回退到 OpenAI SDK。

## 测试策略

1. **冒烟测试（手动）：** 通过API调用创建任务，在仪表盘中观察它经过各个状态
2. **单元测试：** 每个适配器独立测试，用模拟的子进程输出
3. **集成测试：** 从任务创建到DONE状态的完整流水线
4. **错误测试：** 在任务执行中杀掉代理，验证重试和FAILED状态

## 成功标准

1. 任务通过仪表盘进入系统
2. Claude Code 规划任务（输出在仪表盘可见）
3. Codex 实现计划（输出在仪表盘可见）
4. 任务卡片实时在列之间移动
5. 代理失败时，仪表盘显示错误状态并重试
6. 用户可以通过 config.yaml 配置代理设置

## 分发计划

Phase 1仅本地开发。不需要部署流水线。
未来：Docker Compose便于安装，GitHub Releases用于分发。

## 后续步骤

1. ✅ **搭建项目**：已完成
2. ✅ **验证CLI模式**：`claude --print` 正常，`codex exec` 回退到 OpenAI SDK
3. ✅ **构建数据模型**：Pydantic 模型已完成
4. ✅ **构建SQLite层**：SQLAlchemy + aiosqlite，WAL 模式
5. ✅ **构建Claude适配器**：子进程 stdin 管道 + 输出清洗 + 超时处理
6. ✅ **构建编排器**：任务轮询 + 顺序路由 + 重试逻辑
7. ✅ **构建WebSocket层**：状态转换广播
8. ✅ **构建仪表盘UI**：React + TailwindCSS，五列看板，WebSocket 消费者
9. ✅ **构建Codex适配器**：回退到 OpenAI SDK（`o4-mini`）
10. **端到端测试**（待做）：启动前后端，提交任务，验证完整流水线

## 作业

打开终端。运行 `python --version` 和 `pip --version`。如果都能用，创建项目目录，设置虚拟环境，安装依赖。然后测试 `claude --print "say hello"` ——如果返回干净的文本，你就可以开始构建了。

## 我注意到的你的思维方式

- 你选了"实时可视化流水线"——你选了让不可见的东西变得可见的选项。那是设计师的直觉，不只是程序员的。你想**看到**系统工作，不只是知道它在工作。
- 你说了"先做两个，Gemini后补"——当我告诉你Gemini没装时，你没有硬撑。你立刻缩小范围。那是纪律。大多数初学者都想煮沸海洋。
- 你选了更难的路（Python + FastAPI + React）而不是更简单的（Node.js原型）——你在优化学习，而不只是交付。当目标是教育时，这是正确的权衡。
- 你让我用中文做选项——你知道自己需要什么才能做出好的决定，而且你不害羞去要求它。

---

## 实现现状（2026-05-07）

> 本节记录实际实现与原始设计的差异。原始设计文档保持不变以保留决策历史。

### 状态机演进

原始设计只有 5 个状态，实际实现扩展为 9 个：

```
原始设计：QUEUED → PLANNING → BUILDING → DONE / FAILED

实际实现：QUEUED → PLANNING → CONFIRMING → BUILDING → DOCUMENTING → TESTING → DONE
                                                                         ↓
                                                                      REPAIRING
```

新增状态：
- **CONFIRMING**：规划代理输出含 `[NEED_CONFIRM]` 标记或疑问句时触发，等待用户补充需求
- **DOCUMENTING**：独立的文档生成阶段（原设计中 Codex 完成后直接 DONE）
- **TESTING**：等待用户验证产出
- **REPAIRING**：测试未通过，等待用户决定重试方式

### 任务模型演进

原始设计的 Task 模型只有基本字段，实际实现新增：

| 新增字段 | 用途 |
|----------|------|
| `version` | 版本号（v0.1 起步，重试/修复时自动递增） |
| `conversation_id` | 对话上下文 ID（格式：`task_{id}_{agent}`） |
| `test_notes` | 测试备注 |
| `is_priority` | 优先级标记（置顶任务优先执行） |
| `is_deleted` | 逻辑删除标记（回收站） |

### 代理架构演进

原始设计中 Codex 使用 subprocess 调用 `codex exec`，因 Cloudflare 403 问题回退到 OpenAI SDK。

实际实现的代理架构：

```
BaseAgent (ABC)
    ├── ClaudeAdapter      # subprocess: claude --print
    └── APIAdapter          # 通用 API 适配器
         ├── CodexAdapter       # 委托 APIAdapter
         └── TechWriterAdapter  # 委托 APIAdapter
```

`APIAdapter` 支持两种 API 格式：
- **OpenAI 兼容格式**：AsyncOpenAI 客户端
- **Anthropic 原生格式**：AsyncAnthropic 客户端

格式选择由供应商注册表的 `api_format` 字段决定。

### 供应商支持

原始设计只支持 OpenAI，实际实现支持 10 个供应商：

OpenAI、DeepSeek、通义千问、智谱 GLM、月之暗面 Kimi、MiniMax、零一万物、OpenRouter、Anthropic、Google Gemini

每个代理可独立配置不同供应商，前端设置页面支持供应商选择和模型列表获取。

### 新增功能

以下功能在原始设计中未提及，实际实现中新增：

1. **需求确认机制**：规划代理可在输出中包含 `[NEED_CONFIRM]` 标记，触发用户确认流程
2. **回收站**：软删除 → 恢复 → 永久删除的完整回收站机制
3. **优先级置顶**：标记任务优先执行
4. **续跑**：从失败点继续，保留已有输出（区别于重试的完全重置）
5. **快速执行**：跳过队列等待直接执行
6. **重复检测**：提交任务时自动检查相似任务
7. **项目文件管理**：自动提取代码块、生成 README、归档上下文
8. **Git 集成**：任务完成时自动 commit，手动 commit/push 接口
9. **代理状态探测**：前端显示各代理的连接状态
10. **多供应商支持**：10 个预定义供应商，自动填充 Base URL

### 成功标准对照

| 原始标准 | 状态 | 说明 |
|----------|------|------|
| 任务通过仪表盘进入系统 | ✅ | TaskForm + POST /tasks |
| Claude Code 规划任务 | ✅ | ClaudeAdapter + subprocess |
| Codex 实现计划 | ✅ | CodexAdapter + APIAdapter |
| 任务卡片实时在列之间移动 | ✅ | WebSocket + KanbanBoard |
| 代理失败时重试 | ✅ | 指数退避重试 + 状态机 |
| config.yaml 配置 | ✅ | 前端可视化 + API |

### 后续方向

- 对抗协作循环（代理互相推回）
- 任务类型和路由规则
- Langfuse 集成（逐代理追踪）
- Docker Compose 部署
