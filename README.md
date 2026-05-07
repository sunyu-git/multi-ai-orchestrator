# 多AI协同编排器

一个可视化多AI代理编排工具。Claude Code负责规划，Codex负责开发，通过实时仪表盘观察任务在代理之间流转。

## 快速开始

```bash
# 创建虚拟环境
python -m venv venv
source venv/bin/activate

# 安装依赖
pip install -r requirements.txt

# 验证AI代理
claude --print "hello"
codex exec "hello" --quiet

# 启动后端
uvicorn src.main:app --reload

# 启动前端
cd frontend && npm install && npm run dev
```

## 项目结构

```
multi-ai-orchestrator/
├── src/
│   ├── main.py              # FastAPI 入口
│   ├── config.py            # 配置加载
│   ├── models/
│   │   ├── task.py          # 任务数据模型
│   │   └── agent_result.py  # 代理结果模型
│   ├── agents/
│   │   ├── base.py          # 代理适配器基类
│   │   ├── claude_adapter.py
│   │   └── codex_adapter.py
│   ├── orchestrator/
│   │   └── engine.py        # 编排引擎
│   └── websocket/
│       └── manager.py       # WebSocket 管理
├── frontend/                # React 前端
├── config.yaml              # 代理配置
├── requirements.txt
└── .gitignore
```

## 设计文档

详见 `docs/design.md`
