# API 参考文档

多AI协同编排器提供 RESTful API 和 WebSocket 实时通信接口。

**Base URL:** `http://127.0.0.1:8000`

---

## 任务管理

### 创建任务

```
POST /tasks
```

提交新任务到编排队列。自动进行重复检测，如果存在相似的活跃任务会返回提示。

**请求体：**

```json
{
  "description": "创建一个待办事项 Web 应用"
}
```

**成功响应 (201)：**

```json
{
  "task": {
    "id": 1,
    "description": "创建一个待办事项 Web 应用",
    "state": "queued",
    "plan": null,
    "output": null,
    "error": null,
    "retries": 0,
    "version": "v0.1",
    "conversation_id": null,
    "test_notes": null,
    "is_priority": false,
    "is_deleted": false,
    "created_at": "2026-05-07T10:00:00Z",
    "updated_at": "2026-05-07T10:00:00Z"
  }
}
```

**重复任务响应：**

```json
{
  "error": "duplicate",
  "message": "存在相似任务 #3（building）: 创建待办事项应用",
  "existing_task": { "...": "..." }
}
```

### 列出所有任务

```
GET /tasks
```

返回所有未删除的任务，按创建时间倒序排列。

**响应：**

```json
[
  {
    "id": 3,
    "description": "...",
    "state": "building",
    "...": "..."
  },
  {
    "id": 2,
    "description": "...",
    "state": "done",
    "...": "..."
  }
]
```

### 获取任务详情

```
GET /tasks/{task_id}
```

**路径参数：**

| 参数 | 类型 | 说明 |
|------|------|------|
| `task_id` | int | 任务 ID |

**响应：**

```json
{
  "task": {
    "id": 1,
    "description": "...",
    "state": "planning",
    "plan": "# 实现计划\n\n1. ...",
    "output": null,
    "error": null,
    "retries": 0,
    "version": "v0.1",
    "conversation_id": "task_1_claude",
    "test_notes": null,
    "is_priority": false,
    "is_deleted": false,
    "created_at": "2026-05-07T10:00:00Z",
    "updated_at": "2026-05-07T10:00:05Z"
  }
}
```

### 检查重复任务

```
GET /tasks/check-duplicate?description=创建待办事项应用
```

**查询参数：**

| 参数 | 类型 | 说明 |
|------|------|------|
| `description` | string | 任务描述 |

**响应：**

```json
{
  "duplicate": true,
  "task": { "...": "..." }
}
```

或：

```json
{
  "duplicate": false
}
```

---

## 任务操作

### 提交测试结果

```
POST /tasks/{task_id}/test
```

用户验证任务产出后提交测试结果。通过则任务进入 DONE 状态并封版，失败则进入 REPAIRING 状态。

**前置条件：** 任务状态必须为 `testing`

**请求体：**

```json
{
  "passed": true,
  "notes": "功能正常，界面美观"
}
```

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `passed` | bool | 是 | 测试是否通过 |
| `notes` | string | 否 | 测试备注（默认空字符串） |

**成功响应：**

测试通过时自动触发 git commit，提交信息格式：`[完成] 任务 #{id} [{version}]: {描述}`

```json
{
  "task": {
    "id": 1,
    "state": "done",
    "test_notes": "功能正常，界面美观",
    "version": "v0.1",
    "...": "..."
  }
}
```

**错误响应：**

```json
{
  "error": "任务当前状态为 planning，无法处理测试结果"
}
```

### 重试任务

```
POST /tasks/{task_id}/retry
```

重试失败或修复中的任务。任务重置到 QUEUED 状态，清空错误信息和已有输出，版本号自动递增。

**前置条件：** 任务状态必须为 `failed` 或 `repairing`

**响应：**

```json
{
  "task": {
    "id": 1,
    "state": "queued",
    "version": "v0.2",
    "error": null,
    "retries": 0,
    "plan": null,
    "output": null,
    "...": "..."
  }
}
```

### 续跑任务

```
POST /tasks/{task_id}/resume
```

续跑失败任务，从失败点继续执行。与重试不同，续跑会保留已有的 plan 和 output，不清空版本号。

**前置条件：** 任务状态必须为 `failed`

**响应：**

```json
{
  "task": {
    "id": 1,
    "state": "queued",
    "error": null,
    "retries": 0,
    "plan": "# 已有的计划...",
    "output": null,
    "...": "..."
  }
}
```

### 置顶任务

```
POST /tasks/{task_id}/pause
```

将指定任务标记为优先，下次编排器轮询时优先执行。

**前置条件：** 任务状态不能为 `failed`

**响应：**

```json
{
  "task": {
    "id": 1,
    "is_priority": true,
    "...": "..."
  }
}
```

### 快速执行

```
POST /tasks/{task_id}/quick-execute
```

跳过队列等待直接执行任务（风险操作）。

**前置条件：** 任务状态必须为 `queued`

**响应：**

```json
{
  "task": { "...": "..." },
  "warning": "跳过队列等待直接执行，可能导致前序任务中断"
}
```

### 回复需求确认

```
POST /tasks/{task_id}/confirm-reply
```

当规划代理输出包含 `[NEED_CONFIRM]` 标记或末尾有疑问句时，任务进入 CONFIRMING 状态。用户通过此接口回复补充信息，任务回到 PLANNING 重新规划。

**前置条件：** 任务状态必须为 `confirming`

**请求体：**

```json
{
  "reply": "使用 React + TypeScript，需要支持拖拽排序"
}
```

**响应：**

```json
{
  "task": {
    "id": 1,
    "state": "planning",
    "plan": "# 原始计划...\n\n---\n用户补充信息：使用 React + TypeScript，需要支持拖拽排序",
    "...": "..."
  }
}
```

### 跳过需求确认

```
POST /tasks/{task_id}/confirm-skip
```

跳过需求确认，直接进入构建阶段（风险操作）。模型将自行发挥，可能导致产出不符合预期。

**前置条件：** 任务状态必须为 `confirming`

**响应：**

```json
{
  "task": {
    "id": 1,
    "state": "building",
    "...": "..."
  },
  "warning": "跳过需求确认，模型将自定义发挥，可能导致最终产出不符合预期"
}
```

---

## 回收站

### 软删除

```
POST /tasks/{task_id}/delete
```

将任务移入回收站。正在执行中的任务（planning/building/documenting）无法删除。

**响应：**

```json
{
  "task": {
    "id": 1,
    "is_deleted": true,
    "...": "..."
  }
}
```

### 恢复任务

```
POST /tasks/{task_id}/restore
```

从回收站恢复任务。

**前置条件：** 任务必须在回收站中（`is_deleted = true`）

**响应：**

```json
{
  "task": {
    "id": 1,
    "is_deleted": false,
    "...": "..."
  }
}
```

### 永久删除

```
DELETE /tasks/{task_id}/permanent
```

永久删除任务的数据库记录。本地项目文件不会自动删除。

**响应：**

```json
{
  "deleted": true,
  "warning": "本地项目文件仍保留在: data/projects/task_1_xxx，请手动删除"
}
```

### 列出回收站

```
GET /trash
```

返回回收站中所有任务。

**响应：**

```json
[
  {
    "id": 5,
    "description": "...",
    "is_deleted": true,
    "...": "..."
  }
]
```

---

## 项目文件

### 列出任务文件

```
GET /tasks/{task_id}/files
```

列出任务项目目录下的所有文件。每个任务的文件保存在 `data/projects/task_{id}_{简称}/` 目录。

**响应：**

```json
{
  "task_id": 1,
  "files": [
    {
      "name": "README.md",
      "path": "data/projects/task_1_xxx/README.md",
      "size": 512
    },
    {
      "name": "building_output.md",
      "path": "data/projects/task_1_xxx/building_output.md",
      "size": 4096
    },
    {
      "name": "code_1.py",
      "path": "data/projects/task_1_xxx/code_1.py",
      "size": 1024
    },
    {
      "name": "context_claude.md",
      "path": "data/projects/task_1_xxx/context_claude.md",
      "size": 2048
    }
  ]
}
```

### 读取文件内容

```
GET /tasks/{task_id}/files/{filename}
```

**响应：**

```json
{
  "filename": "README.md",
  "content": "# 任务 #1: ...\n\n## 版本信息\n..."
}
```

---

## 配置管理

### 获取配置

```
GET /config
```

返回当前运行配置。API Key 会被遮蔽（只显示前 8 位和后 4 位）。

**响应：**

```json
{
  "config": {
    "agents": {
      "claude": {
        "path": "claude",
        "timeout": 300,
        "prompt_template": "...",
        "api_key": "",
        "model": "",
        "base_url": "",
        "provider": "",
        "provider_type": "api"
      },
      "codex": {
        "path": "codex",
        "timeout": 600,
        "prompt_template": "...",
        "api_key": "sk-1234...5678",
        "model": "deepseek-chat",
        "base_url": "https://api.deepseek.com",
        "provider": "deepseek",
        "provider_type": "api"
      },
      "writer": { "...": "..." }
    },
    "orchestrator": {
      "max_retries": 2,
      "poll_interval": 1.0
    },
    "database": {
      "path": "./data/orchestrator.db"
    },
    "server": {
      "host": "127.0.0.1",
      "port": 8000
    },
    "logging": {
      "level": "INFO",
      "format": "structured"
    }
  },
  "config_path": "/path/to/config.yaml"
}
```

### 更新配置

```
PUT /config
```

更新代理配置并写入 config.yaml。只需传入要修改的字段。

**请求体：**

```json
{
  "agents": {
    "codex": {
      "provider": "deepseek",
      "model": "deepseek-coder",
      "api_key": "sk-new-key-here",
      "base_url": "https://api.deepseek.com/v1"
    }
  }
}
```

**响应：**

```json
{
  "config": { "...": "（更新后的配置，key 已遮蔽）" },
  "saved": true
}
```

### 获取原始配置

```
GET /config/raw
```

返回 config.yaml 文件的原始文本内容。

**响应：**

```json
{
  "content": "agents:\n  claude:\n    path: claude\n...",
  "path": "/path/to/config.yaml"
}
```

### 获取配置路径

```
GET /config/path
```

**响应：**

```json
{
  "path": "/absolute/path/to/config.yaml"
}
```

---

## 代理与供应商

### 代理状态探测

```
GET /agents/status
```

并行探测所有三个代理的连接状态。Claude 通过 `claude --version` 检测，Codex 和 Writer 通过发送最小 API 请求检测。

**响应：**

```json
{
  "agents": {
    "claude": {
      "name": "claude",
      "connected": true,
      "version": "Claude Code v2.1.119",
      "model": null,
      "error": null
    },
    "codex": {
      "name": "codex",
      "connected": true,
      "version": "OpenAI 兼容 API (deepseek) (model: deepseek-chat)",
      "model": "deepseek-chat",
      "error": null
    },
    "writer": {
      "name": "writer",
      "connected": false,
      "version": null,
      "model": "gpt-4o-mini",
      "error": "401 Unauthorized"
    }
  }
}
```

### 列出供应商

```
GET /providers
```

返回所有支持的 AI 供应商及其默认模型列表。

**响应：**

```json
{
  "providers": [
    {
      "id": "openai",
      "name": "OpenAI",
      "base_url": "https://api.openai.com/v1",
      "api_format": "openai",
      "default_models": ["gpt-4o", "gpt-4o-mini", "gpt-4.1", "o4-mini"]
    },
    {
      "id": "deepseek",
      "name": "DeepSeek",
      "base_url": "https://api.deepseek.com/v1",
      "api_format": "openai",
      "default_models": ["deepseek-chat", "deepseek-coder", "deepseek-r1"]
    },
    "...": "..."
  ]
}
```

### 获取供应商模型列表

```
GET /providers/{provider_id}/models
```

从供应商的 `/v1/models` 端点自动获取可用模型列表。如果供应商不支持此端点（如 Anthropic），返回默认列表。

**路径参数：**

| 参数 | 类型 | 说明 |
|------|------|------|
| `provider_id` | string | 供应商 ID（如 `openai`、`deepseek`） |

**响应：**

```json
{
  "provider": "deepseek",
  "models": [
    {
      "id": "deepseek-chat",
      "name": "deepseek-chat",
      "owned_by": "deepseek"
    },
    {
      "id": "deepseek-coder",
      "name": "deepseek-coder",
      "owned_by": "deepseek"
    }
  ]
}
```

---

## Git 操作

### 手动提交

```
POST /git/commit
```

**请求体：**

```json
{
  "message": "feat: 新增任务 #5 的产出文件",
  "files": ["data/", "config.yaml"]
}
```

| 字段 | 类型 | 默认值 | 说明 |
|------|------|--------|------|
| `message` | string | （必填） | 提交信息 |
| `files` | string[] | `["data/", "config.yaml"]` | 要提交的文件/目录 |

**响应：**

```json
{
  "success": true,
  "message": "feat: 新增任务 #5 的产出文件"
}
```

### Git Push

```
POST /git/push
```

执行 `git push`。

**响应：**

```json
{
  "success": true,
  "output": "Everything up-to-date"
}
```

---

## 健康检查

```
GET /health
```

**响应：**

```json
{
  "status": "ok"
}
```

---

## WebSocket

### 连接

```
ws://127.0.0.1:8000/ws
```

建立 WebSocket 连接后，服务端会主动推送以下类型的消息。

### 消息类型

#### 状态变更

当任务状态发生变化时推送：

```json
{
  "type": "state_change",
  "task": {
    "id": 1,
    "description": "...",
    "state": "planning",
    "plan": null,
    "output": null,
    "error": null,
    "retries": 0,
    "version": "v0.1",
    "conversation_id": "task_1_claude",
    "test_notes": null,
    "is_priority": false,
    "is_deleted": false,
    "created_at": "2026-05-07T10:00:00Z",
    "updated_at": "2026-05-07T10:00:05Z"
  }
}
```

#### 代理流式输出

当代理正在执行任务时，实时推送推理过程的每个 token：

```json
{
  "type": "agent_stream",
  "task_id": 1,
  "agent": "claude",
  "chunk": "首先，我们需要",
  "phase": "planning"
}
```

| 字段 | 类型 | 说明 |
|------|------|------|
| `task_id` | int | 任务 ID |
| `agent` | string | 代理名称（`claude`/`codex`/`writer`） |
| `chunk` | string | 本次推送的文本片段 |
| `phase` | string | 当前阶段（`planning`/`building`/`documenting`） |

---

## 任务状态机

```
QUEUED → PLANNING → CONFIRMING → BUILDING → DOCUMENTING → TESTING → DONE
                      ↓                                          ↓
                    PLANNING                                  REPAIRING
                    (用户补充信息后重新规划)                      ↓
                                                           PLANNING
                                                           (重试后从头开始)
```

### 状态说明

| 状态 | 说明 | 可转换到 |
|------|------|----------|
| `queued` | 任务已创建，等待处理 | `planning` |
| `planning` | Claude 正在规划 | `confirming`, `building`, `failed` |
| `confirming` | 等待用户确认需求 | `planning`, `building`, `failed` |
| `building` | Codex 正在编码 | `documenting`, `failed` |
| `documenting` | Writer 正在生成文档 | `testing`, `failed` |
| `testing` | 等待用户验证 | `done`, `repairing` |
| `repairing` | 测试未通过，等待修复 | `planning`, `failed` |
| `done` | 测试通过，任务完成（终态） | — |
| `failed` | 不可恢复的错误（终态） | — |

### 重试机制

- **配置类错误**（缺少 API Key、认证失败等）：不重试，直接标记 `failed`
- **网络类错误**：指数退避重试（1s, 2s, 4s，最多 `max_retries` 次）
- 重试期间状态保持不变，前端看到 `retries` 计数递增

---

## 错误响应

所有端点在出错时返回统一格式：

```json
{
  "error": "错误描述信息"
}
```

常见错误：

| 场景 | HTTP 状态码 | 错误信息 |
|------|------------|----------|
| 任务不存在 | 200 | `"任务不存在"` |
| 状态不允许操作 | 200 | `"任务当前状态为 {state}，无法{操作}"` |
| 重复任务 | 201 | `"duplicate"` + 现有任务信息 |
| 编排器未就绪 | 201 | `"编排器未就绪"` |
