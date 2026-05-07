# 架构文档

本文档详细描述多AI协同编排器的系统架构、核心模块和数据流。

## 系统总览

```
┌─────────────────────────────────────────────────────────────────┐
│                        浏览器 (localhost:3000)                    │
│  ┌─────────────┐  ┌─────────────┐  ┌─────────────┐             │
│  │  KanbanBoard │  │  TaskCard   │  │ SettingsPage │             │
│  │  (五列看板)  │  │ (卡片+详情) │  │ (代理配置)   │             │
│  └──────┬──────┘  └──────┬──────┘  └──────┬──────┘             │
│         │                │                │                     │
│         └────────────────┼────────────────┘                     │
│                          │                                      │
│                   ┌──────┴──────┐                               │
│                   │  useWebSocket │                              │
│                   │  (自动重连)   │                              │
│                   └──────┬──────┘                               │
└──────────────────────────┼──────────────────────────────────────┘
                           │ HTTP + WebSocket
┌──────────────────────────┼──────────────────────────────────────┐
│                   FastAPI 后端 (localhost:8000)                   │
│                          │                                      │
│         ┌────────────────┼────────────────┐                     │
│         │                │                │                     │
│  ┌──────┴──────┐  ┌──────┴──────┐  ┌──────┴──────┐             │
│  │  REST API   │  │  WebSocket  │  │   Config    │             │
│  │ (任务CRUD)  │  │  Manager    │  │   Manager   │             │
│  └──────┬──────┘  └──────┬──────┘  └─────────────┘             │
│         │                │                                      │
│  ┌──────┴────────────────┴──────┐                               │
│  │       OrchestratorEngine      │                               │
│  │    (串行队列 + 流水线编排)     │                               │
│  └──────┬────────────────┬──────┘                               │
│         │                │                                      │
│  ┌──────┴──────┐  ┌──────┴──────┐                               │
│  │  AgentPool  │  │  SQLite DB  │                               │
│  │  (三代理)   │  │  (WAL模式)  │                               │
│  └─────────────┘  └─────────────┘                               │
└─────────────────────────────────────────────────────────────────┘
```

## 核心模块

### 1. 编排引擎 (OrchestratorEngine)

**文件：** `src/orchestrator/engine.py`

编排引擎是系统的核心，负责任务的调度和流水线执行。

#### 设计原则

- **严格串行**：同一时间只处理一个任务的完整流水线
- **优先级排序**：标记为优先的任务优先执行
- **自动恢复**：启动时扫描中断任务，自动续跑

#### 工作流程

```
启动
  │
  ▼
recover_stale_tasks() ──→ 恢复中断任务
  │
  ▼
┌─→ poll_interval 轮询 ──→ get_active_task()
│         │                      │
│    无活跃任务              有活跃任务
│         │                      │
│    sleep(1s) ──→ _process(task)
│                        │
│                   ┌────┴────┐
│                   │ QUEUED? │
│                   └────┬────┘
│                   是   │   否
│                   │    │    │
│            转PLANNING  │   获取当前阶段代理
│                   │    │    │
│                   │    │   构建 prompt
│                   │    │    │
│                   │    │   _run_with_retry()
│                   │    │    │
│                   │    │   成功? ──→ 存储输出，转下一阶段
│                   │    │    │
│                   │    │   失败? ──→ 标记 FAILED
│                   │    │
│                   └────┴──────────────┘
│                        │
└────────────────────────┘
```

#### 重试策略

```python
for attempt in range(max_retries + 1):
    result = await agent.run(prompt)
    if result.success:
        return result

    if is_config_error(result.error):
        return result  # 配置错误不重试

    delay = min(2 ** attempt, 30)  # 指数退避，最大 30 秒
    await asyncio.sleep(delay)
```

- **配置类错误**（缺少 API Key、401 等）：立即返回，不重试
- **网络类错误**：指数退避重试（1s → 2s → 4s，最大 30s）

### 2. 代理适配器 (Agents)

**目录：** `src/agents/`

所有代理适配器继承 `BaseAgent` 抽象基类：

```python
class BaseAgent(ABC):
    name: str = "base"

    @abstractmethod
    async def run(self, prompt: str, on_chunk: StreamCallback | None = None) -> AgentResult:
        ...
```

#### 适配器层次

```
BaseAgent (抽象基类)
    │
    ├── ClaudeAdapter      # subprocess 管道调用 claude --print
    │
    └── APIAdapter          # 通用 API 适配器
         │
         ├── CodexAdapter       # 委托 APIAdapter，OpenAI 兼容格式
         └── TechWriterAdapter  # 委托 APIAdapter，内置默认 prompt
```

#### ClaudeAdapter

通过 `asyncio.create_subprocess_exec` 调用 `claude --print`：

- prompt 通过 stdin 管道传入（避免 shell 引号问题）
- 自动去除 ANSI 转义序列
- 处理超时和非零退出码

#### APIAdapter

支持两种 API 格式：

**OpenAI 兼容格式：**
```python
client = AsyncOpenAI(api_key=key, base_url=url)
stream = await client.chat.completions.create(
    model=model,
    messages=[{"role": "user", "content": prompt}],
    stream=True,
)
```

**Anthropic 原生格式：**
```python
client = AsyncAnthropic(api_key=key)
async with client.messages.stream(
    model=model,
    max_tokens=4096,
    messages=[{"role": "user", "content": prompt}],
) as stream:
    async for chunk in stream.text_stream:
        ...
```

格式选择由供应商注册表的 `api_format` 字段决定。

### 3. 数据层 (Database)

**文件：** `src/database.py`

使用 SQLAlchemy 2.0 + aiosqlite 异步 ORM，SQLite WAL 模式。

#### 表结构

```sql
CREATE TABLE tasks (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    description     TEXT NOT NULL,
    state           VARCHAR(20) NOT NULL DEFAULT 'queued',
    plan            TEXT,
    output          TEXT,
    error           TEXT,
    retries         INTEGER NOT NULL DEFAULT 0,
    version         VARCHAR(20) NOT NULL DEFAULT 'v0.1',
    conversation_id VARCHAR(100),
    test_notes      TEXT,
    is_priority     INTEGER NOT NULL DEFAULT 0,
    is_deleted      INTEGER NOT NULL DEFAULT 0,
    created_at      DATETIME NOT NULL,
    updated_at      DATETIME NOT NULL
);
```

#### 关键查询

- **get_active_task()**：获取当前应处理的任务，优先级排序 + FIFO
- **check_duplicate()**：简单字符串匹配检测重复任务
- **recover_stale_tasks()**：启动时恢复中断任务

#### WAL 模式

通过连接事件设置：
```python
@event.listens_for(engine.sync_engine, "connect")
def _set_wal(dbapi_conn, connection_record):
    cursor = dbapi_conn.cursor()
    cursor.execute("PRAGMA journal_mode=WAL")
    cursor.execute("PRAGMA busy_timeout=5000")
    cursor.close()
```

WAL 模式允许读写并发，`busy_timeout=5000` 避免写入竞争时立即报错。

### 4. 配置管理 (Config)

**文件：** `src/config.py`

使用 Pydantic BaseModel 定义配置结构，支持从 config.yaml 加载、缓存、重新加载、保存回写。

#### 配置结构

```python
class AppConfig(BaseModel):
    agents: dict[str, AgentConfig]       # 代理配置
    orchestrator: OrchestratorConfig     # 编排器参数
    database: DatabaseConfig             # 数据库路径
    server: ServerConfig                 # 服务器地址
    logging: LoggingConfig               # 日志级别
```

#### 配置热更新

前端设置页面修改配置后，通过 `PUT /config` 写入 config.yaml 并更新内存缓存。编排器在下一次轮询时自动使用新配置。

### 5. 供应商注册表 (Providers)

**目录：** `src/providers/`

预定义 10 个 AI 服务商的连接信息：

```python
PROVIDERS = {
    "openai": ProviderInfo(
        id="openai",
        name="OpenAI",
        base_url="https://api.openai.com/v1",
        api_format="openai",
        default_models=["gpt-4o", "gpt-4o-mini", ...],
    ),
    "anthropic": ProviderInfo(
        id="anthropic",
        name="Anthropic",
        base_url="https://api.anthropic.com",
        api_format="anthropic",
        default_models=["claude-sonnet-4-6", ...],
    ),
    ...
}
```

#### 模型列表获取

`fetcher.py` 从供应商的 `/v1/models` 端点自动获取可用模型列表。Anthropic 因无公开端点返回默认列表，失败时回退到默认列表。

### 6. WebSocket 管理

**文件：** `src/websocket/manager.py`

ConnectionManager 管理所有 WebSocket 连接：

```python
class ConnectionManager:
    connections: list[WebSocket]

    async def connect(ws)      # 新连接
    def disconnect(ws)         # 断开连接
    async def broadcast(msg)   # 广播 JSON 消息
    async def broadcast_stream(task_id, agent, chunk, phase)  # 流式推送
```

#### 消息类型

1. **state_change**：任务状态变更时广播完整任务对象
2. **agent_stream**：代理执行时实时推送 token chunk

### 7. 项目文件管理 (Projects)

**文件：** `src/projects.py`

负责任务产出的文件管理：

- **save_code_output()**：从构建输出中提取 markdown 代码块，按语言保存为独立文件
- **generate_readme()**：为任务生成 README.md
- **save_context_archive()**：归档代理的上下文对话记录

文件保存在 `data/projects/task_{id}_{简称}/` 目录。

## 数据流

### 任务生命周期

```
用户提交任务
    │
    ▼
POST /tasks ──→ create_task() ──→ SQLite (state=queued)
    │
    ▼
OrchestratorEngine._loop() 轮询
    │
    ▼
get_active_task() ──→ 取出 QUEUED 任务
    │
    ▼
_process(task)
    │
    ├─→ QUEUED → PLANNING
    │       │
    │       ▼
    │   ClaudeAdapter.run(prompt)
    │       │
    │       ├─→ 成功 → 存储 plan
    │       │       │
    │       │       ├─→ 需要确认? → CONFIRMING → 等待用户操作
    │       │       │
    │       │       └─→ PLANNING → BUILDING
    │       │
    │       └─→ 失败 → 重试 → FAILED
    │
    ├─→ BUILDING
    │       │
    │       ▼
    │   CodexAdapter.run(prompt)
    │       │
    │       ├─→ 成功 → 存储 output → DOCUMENTING
    │       └─→ 失败 → 重试 → FAILED
    │
    ├─→ DOCUMENTING
    │       │
    │       ▼
    │   TechWriterAdapter.run(prompt)
    │       │
    │       ├─→ 成功 → 存储文档 → TESTING
    │       └─→ 失败 → 重试 → FAILED
    │
    └─→ TESTING
            │
            ▼
        等待用户操作
            │
            ├─→ POST /tasks/{id}/test (passed=true) → DONE
            │       │
            │       └─→ 自动 git commit
            │
            └─→ POST /tasks/{id}/test (passed=false) → REPAIRING
                    │
                    ├─→ POST /tasks/{id}/retry → QUEUED (重新开始)
                    └─→ POST /tasks/{id}/resume → QUEUED (从失败点继续)
```

### 实时通信流

```
代理执行中
    │
    ▼
on_chunk(chunk) 回调
    │
    ▼
ws_manager.broadcast_stream(task_id, agent, chunk, phase)
    │
    ▼
WebSocket 推送到所有连接的客户端
    │
    ▼
前端 useWebSocket 接收
    │
    ▼
App.tsx 更新 streamBuffers state
    │
    ▼
TaskCard 显示流式推理内容
```

## 并发模型

### 严格串行

编排器使用 `_processing` 标志确保同一时间只处理一个任务：

```python
async def _loop(self, poll_interval):
    while self._running:
        if self._processing:
            await asyncio.sleep(poll_interval)
            continue

        task = await get_active_task()
        if task:
            self._processing = True
            try:
                await self._process(task)
            finally:
                self._processing = False
```

### 优先级排序

```python
# get_active_task() 查询
.order_by(
    TaskRow.is_priority.desc(),  # 优先级任务排前面
    TaskRow.created_at.asc(),    # 同级按创建时间 FIFO
)
```

### 启动恢复

启动时 `recover_stale_tasks()` 扫描处于中间状态的任务（planning/building/documenting），保持原状态让引擎自动续跑。

## 错误处理矩阵

| 失败模式 | 检测方式 | 响应 |
|----------|----------|------|
| 子进程超时 | `asyncio.wait_for` | 杀掉进程，重试 |
| 子进程非零退出 | 返回码检查 | 捕获 stderr，重试 |
| API 超时 | `asyncio.wait_for` | 重试 |
| API 认证失败 | 异常捕获 | 不重试，标记 FAILED |
| 空输出 | 长度检查 | 重试 |
| 数据库锁定 | SQLite OperationalError | WAL 模式 + busy_timeout |
| WebSocket 断连 | 客户端断连事件 | 自动重连（3 秒） |

## 日志架构

```
stdout (终端输出)
    │
data/logs/
    └── YYYYMMDD/
        └── system_HHMMSS.log
```

日志格式：
```
2026-05-07 13:10:01 [orchestrator.engine] INFO task=1 agent=claude 进入流水线
2026-05-07 13:10:45 [agents.claude_adapter] INFO task=1 agent=claude 规划完成
```

每条日志包含：时间戳、模块名、级别、task_id、agent、消息。

噪音日志（httpx、openai 等）降级为 WARNING。
