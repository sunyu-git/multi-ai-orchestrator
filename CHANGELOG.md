# 多AI协同编排器 - 变更日志

所有重要变更记录在此文件中。格式基于 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.0.0/)。

## [0.1.0] - 2026-05-07

### 新增

**后端核心**
- FastAPI 异步后端，完整的 REST API + WebSocket 实时通信
- SQLite 数据层（WAL 模式），SQLAlchemy + aiosqlite 异步 ORM
- 编排引擎：严格串行队列，按流水线顺序执行多代理
- 9 状态任务状态机：queued → planning → confirming → building → documenting → testing → repairing → done → failed
- 指数退避重试机制（区分配置类错误和网络类错误）
- 启动时自动恢复中断任务
- 版本号管理：v0.1 起步，重试/修复时自动递增

**代理适配器**
- Claude CLI 适配器：通过 subprocess 管道调用 `claude --print`
- 通用 API 适配器：支持 OpenAI 兼容格式和 Anthropic 原生格式
- Codex 适配器：委托 APIAdapter，支持环境变量回退
- 技术写作者适配器：内置默认文档生成 prompt
- 流式输出支持：每个 token 实时推送

**多供应商支持**
- 预定义 10 个 AI 服务商：OpenAI、DeepSeek、通义千问、智谱 GLM、月之暗面 Kimi、MiniMax、零一万物、OpenRouter、Anthropic、Google Gemini
- 供应商注册表：自动填充 Base URL，显示默认模型列表
- 模型列表自动获取：从 `/v1/models` 端点获取

**任务管理**
- 任务 CRUD：创建、查询、列表
- 重复检测：提交时自动检查相似任务
- 需求确认：规划代理可通过 `[NEED_CONFIRM]` 标记触发用户确认
- 测试验证：用户可提交测试结果（通过/失败）
- 回收站：软删除、恢复、永久删除
- 优先级置顶：标记任务优先执行
- 快速执行：跳过队列等待直接执行
- 续跑：从失败点继续，保留已有输出

**项目文件管理**
- 自动提取代码块并保存为独立文件
- 自动生成 README.md
- 归档代理上下文对话记录

**配置管理**
- config.yaml 配置文件，支持热更新
- API Key 遮蔽显示
- 前端可视化配置

**WebSocket 实时通信**
- 任务状态变更广播
- 代理流式推理推送

**Git 集成**
- 任务完成时自动 git commit
- 手动 git commit/push 接口

**前端**
- React 19 + TypeScript + TailwindCSS 4 + Vite 8
- 五列看板：排队、进行中、测试、修复、完成
- 任务卡片：状态颜色、流式推理显示、迷你进度条、详情弹窗
- 任务表单：防抖重复检测，Cmd/Ctrl+Enter 快捷提交
- 设置页面：供应商选择、模型选择、代理状态探测
- WebSocket 自动重连（3 秒间隔）
- 深色主题（slate 色系）

**文档**
- 项目 README：快速开始、架构图、API 端点列表
- 设计文档：问题分析、方案对比、架构设计
- API 参考文档：完整的 REST + WebSocket 文档
- 架构文档：系统架构详解、数据流、并发模型
- Claude Code 项目规则

### 技术栈

- **后端：** Python 3.14, FastAPI, SQLAlchemy + aiosqlite, Pydantic 2.0, openai, anthropic, httpx
- **前端：** React 19, TypeScript, TailwindCSS 4, Vite 8
- **数据库：** SQLite（WAL 模式）
- **实时通信：** WebSocket
