"""多AI协同编排器 - FastAPI 入口"""
from __future__ import annotations

import logging
from contextlib import asynccontextmanager
from typing import Any

from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from pydantic import BaseModel

from .agents import ClaudeAdapter, CodexAdapter
from .config import load_config
from .database import close_db, get_task, init_db, list_tasks
from .models.task import Task, TaskState
from .orchestrator import OrchestratorEngine
from .websocket import ConnectionManager

# ── 日志配置 ──
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(name)s] %(levelname)s %(message)s",
)
logger = logging.getLogger(__name__)

# ── 全局实例 ──
ws_manager = ConnectionManager()
engine: OrchestratorEngine | None = None


async def _on_state_change(task: Task) -> None:
    """状态变更时广播到 WebSocket 客户端"""
    await ws_manager.broadcast({
        "type": "state_change",
        "task": task.model_dump(mode="json"),
    })


@asynccontextmanager
async def lifespan(app: FastAPI):
    """应用生命周期：启动/关闭"""
    global engine
    cfg = load_config()
    logging.getLogger().setLevel(cfg.logging.level)

    await init_db()
    logger.info("数据库已初始化")

    planner = ClaudeAdapter(cfg.agents.get("claude"))
    builder = CodexAdapter(cfg.agents.get("codex"))
    engine = OrchestratorEngine(
        planner=planner,
        builder=builder,
        on_state_change=_on_state_change,
    )
    await engine.start()

    yield

    await engine.stop()
    await close_db()


app = FastAPI(title="多AI协同编排器", version="0.1.0", lifespan=lifespan)


# ── 请求模型 ──

class TaskCreateRequest(BaseModel):
    description: str


# ── API 端点 ──

@app.get("/health")
async def health():
    return {"status": "ok"}


@app.post("/tasks", status_code=201)
async def create_task_endpoint(req: TaskCreateRequest) -> dict[str, Any]:
    """提交新任务"""
    if engine is None:
        return {"error": "编排器未就绪"}
    task = await engine.submit_task(req.description)
    return {"task": task.model_dump(mode="json")}


@app.get("/tasks")
async def list_tasks_endpoint() -> list[dict[str, Any]]:
    """列出所有任务"""
    tasks = await list_tasks()
    return [t.model_dump(mode="json") for t in tasks]


@app.get("/tasks/{task_id}")
async def get_task_endpoint(task_id: int) -> dict[str, Any]:
    """获取单个任务详情"""
    task = await get_task(task_id)
    if not task:
        return {"error": "任务不存在"}
    return {"task": task.model_dump(mode="json")}


# ── WebSocket ──

@app.websocket("/ws")
async def websocket_endpoint(ws: WebSocket):
    await ws_manager.connect(ws)
    try:
        while True:
            await ws.receive_text()
    except WebSocketDisconnect:
        ws_manager.disconnect(ws)
