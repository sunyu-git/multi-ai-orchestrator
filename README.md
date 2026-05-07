# 多AI协同编排器

一个可视化多AI代理编排工具。Claude Code负责规划，Codex负责开发，通过实时仪表盘观察任务在代理之间流转。

## 快速开始

```bash
# 创建虚拟环境
python -m venv venv
source venv/bin/activate

# 安装后端依赖
pip install -r requirements.txt

# 验证AI代理
claude --print "hello"

# 启动后端
uvicorn src.main:app --reload

# 新终端 - 启动前端
cd frontend && npm install && npm run dev
```

打开浏览器访问 `http://localhost:3000`

## 项目结构

```
multi-ai-orchestrator/
├── src/
│   ├── main.py              # FastAPI 入口（API + WebSocket）
│   ├── config.py            # 配置加载（config.yaml）
│   ├── database.py          # SQLite 数据层（SQLAlchemy + aiosqlite）
│   ├── models/
│   │   ├── task.py          # 任务模型 + 状态机
│   │   └── agent_result.py  # 代理结果模型
│   ├── agents/
│   │   ├── base.py          # 代理适配器基类
│   │   ├── claude_adapter.py  # Claude 适配器（subprocess）
│   │   └── codex_adapter.py   # Codex 适配器（OpenAI SDK）
│   ├── orchestrator/
│   │   └── engine.py        # 编排引擎
│   └── websocket/
│       └── manager.py       # WebSocket 管理
├── frontend/
│   ├── src/
│   │   ├── App.tsx          # 主应用
│   │   ├── types.ts         # TypeScript 类型定义
│   │   ├── hooks/
│   │   │   └── useWebSocket.ts  # WebSocket 钩子
│   │   └── components/
│   │       ├── KanbanBoard.tsx  # 五列看板
│   │       ├── TaskCard.tsx     # 任务卡片
│   │       └── TaskForm.tsx     # 任务提交表单
│   └── vite.config.ts       # Vite 配置（含代理）
├── docs/design.md           # 设计文档
├── config.yaml              # 代理配置
├── requirements.txt
└── README.md
```

## API 端点

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | `/health` | 健康检查 |
| POST | `/tasks` | 创建任务 |
| GET | `/tasks` | 列出所有任务 |
| GET | `/tasks/{id}` | 获取任务详情 |
| WS | `/ws` | WebSocket 实时状态推送 |

## 技术栈

- **后端：** Python 3.14, FastAPI, SQLAlchemy, aiosqlite
- **前端：** React 19, TypeScript, TailwindCSS, Vite
- **数据库：** SQLite（WAL 模式）
- **实时通信：** WebSocket

## 代理配置

编辑 `config.yaml` 配置代理参数：

```yaml
agents:
  claude:
    path: claude          # Claude CLI 路径
    timeout: 300          # 超时（秒）
    prompt_template: "..."
  codex:
    path: codex
    timeout: 600
    prompt_template: "..."
```

## 状态机

```
QUEUED → PLANNING → BUILDING → DONE
              ↓          ↓
            FAILED     FAILED
```

## 设计文档

详见 `docs/design.md`
