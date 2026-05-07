# 前端 - 多AI协同编排器看板

## 启动

```bash
cd frontend
npm install    # 首次运行需要安装依赖
npm run dev    # 启动开发服务器（默认 3000 端口）
```

访问 `http://localhost:3000`

## 开发调试

- **类型检查：** `npx tsc --noEmit`
- **浏览器调试：** F12 → Console 面板，日志前缀说明：
  - `[WS]` — WebSocket 连接状态
  - `[API]` — HTTP 请求失败
  - `[App]` — 任务操作
  - `[Settings]` — 配置页面操作

## 代理配置

Vite 开发服务器会自动代理：
- `/api/*` → `http://127.0.0.1:8000/*`（后端 API）
- `/ws` → `ws://127.0.0.1:8000/ws`（WebSocket）

需要先启动后端。
