"""多AI协同编排器 - FastAPI 入口"""
from __future__ import annotations

import asyncio
import logging
from contextlib import asynccontextmanager
from datetime import datetime
from pathlib import Path
from typing import Any

from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from pydantic import BaseModel

from .agents import ClaudeAdapter, CodexAdapter, TechWriterAdapter
from .config import get_config, get_config_path, load_config, reload_config, save_config
from .database import close_db, get_task, update_task, get_session, init_db, list_tasks, list_deleted_tasks, check_duplicate, TaskRow
from .models.task import Task, TaskState
from .orchestrator import OrchestratorEngine
from .orchestrator.engine import compute_eta
from .websocket import ConnectionManager


class _SafeFormatter(logging.Formatter):
    """安全格式化器：task_id 和 agent 字段缺失时自动填默认值"""

    def format(self, record: logging.LogRecord) -> str:
        if not hasattr(record, "task_id"):
            record.task_id = "-"
        if not hasattr(record, "agent"):
            record.agent = "-"
        return super().format(record)


def _setup_logging(level: str = "INFO") -> None:
    """配置日志：按日期拆分，输出到 stdout 和 data/logs/{日期}/system_{时间}.log"""
    now = datetime.now()
    log_dir = Path(f"./data/logs/{now:%Y%m%d}")
    log_dir.mkdir(parents=True, exist_ok=True)

    log_file = log_dir / f"system_{now:%H%M%S}.log"
    fmt = "%(asctime)s [%(name)s] %(levelname)s task=%(task_id)s agent=%(agent)s %(message)s"
    formatter = _SafeFormatter(fmt)

    # 根 logger 配置
    root = logging.getLogger()
    root.setLevel(getattr(logging, level.upper(), logging.INFO))
    root.handlers.clear()

    # stdout handler
    stdout_handler = logging.StreamHandler()
    stdout_handler.setFormatter(formatter)
    root.addHandler(stdout_handler)

    # 文件 handler
    file_handler = logging.FileHandler(log_file, encoding="utf-8")
    file_handler.setFormatter(formatter)
    root.addHandler(file_handler)

    # 抑制噪音日志（降级为 WARNING）
    for noisy in ("httpx", "openai", "openai._base_client", "websocket"):
        logging.getLogger(noisy).setLevel(logging.WARNING)

    logger.info("日志文件: %s", log_file)


logger = logging.getLogger(__name__)

# ── 全局实例 ──
ws_manager = ConnectionManager()
engine: OrchestratorEngine | None = None


async def _on_state_change(task: Task) -> None:
    """状态变更时广播到 WebSocket 客户端"""
    task_data = task.model_dump(mode="json")
    task_data["eta_seconds"] = compute_eta(task)
    await ws_manager.broadcast({
        "type": "state_change",
        "task": task_data,
    })
    # DOCUMENTING→DONE 时自动 git commit
    if task.state == TaskState.DONE:
        await _auto_git_commit(task)


@asynccontextmanager
async def lifespan(app: FastAPI):
    """应用生命周期：启动/关闭"""
    global engine
    cfg = load_config()
    _setup_logging(cfg.logging.level)

    await init_db()
    logger.info("数据库已初始化")

    planner = ClaudeAdapter(cfg.agents.get("claude"))
    builder = CodexAdapter(cfg.agents.get("codex"))
    writer = TechWriterAdapter(cfg.agents.get("writer"))
    agents = {"claude": planner, "codex": builder, "writer": writer}
    pipeline = ["claude", "codex", "writer"]
    engine = OrchestratorEngine(
        agents=agents,
        pipeline=pipeline,
        on_state_change=_on_state_change,
        on_stream=ws_manager.broadcast_stream,
    )
    await engine.start()

    yield

    await engine.stop()
    await close_db()


app = FastAPI(title="多AI协同编排器", version="0.1.0", lifespan=lifespan)


# ── 请求模型 ──

class TaskCreateRequest(BaseModel):
    description: str


class TestResultRequest(BaseModel):
    """测试结果请求"""
    passed: bool
    notes: str = ""


class ConfirmReplyRequest(BaseModel):
    """需求确认回复"""
    reply: str


# ── API 端点 ──

@app.get("/health")
async def health():
    return {"status": "ok"}


@app.post("/tasks", status_code=201)
async def create_task_endpoint(req: TaskCreateRequest) -> dict[str, Any]:
    """提交新任务"""
    if engine is None:
        return {"error": "编排器未就绪"}
    # 重复检测
    dup = await check_duplicate(req.description)
    if dup:
        return {
            "error": "duplicate",
            "message": f"存在相似任务 #{dup.id}（{dup.state.value}）: {dup.description}",
            "existing_task": dup.model_dump(mode="json"),
        }
    task = await engine.submit_task(req.description)
    return {"task": task.model_dump(mode="json")}


@app.post("/tasks/{task_id}/test")
async def test_task_endpoint(task_id: int, req: TestResultRequest) -> dict[str, Any]:
    """处理测试结果：通过→DONE，失败→REPAIRING"""
    task = await get_task(task_id)
    if not task:
        return {"error": "任务不存在"}
    if task.state != TaskState.TESTING:
        return {"error": f"任务当前状态为 {task.state.value}，无法处理测试结果"}

    if req.passed:
        # 测试通过 → DOCUMENTING（文档撰写在测试之后）
        task.transition(TaskState.DOCUMENTING)
        task.test_notes = req.notes or "测试通过"
        task.stage_started_at = datetime.now(timezone.utc)
        await update_task(task)
        logger.info(
            "任务 #%d 测试通过，进入文档撰写阶段",
            task_id,
            extra={"task_id": str(task_id), "agent": "engine"},
        )
        await _on_state_change(task)
    else:
        # 测试失败 → REPAIRING
        task.transition(TaskState.REPAIRING)
        task.test_notes = req.notes or "测试未通过，需要修复"
        task.error = req.notes
        await update_task(task)
        logger.info(
            "任务 #%d 测试未通过，进入修复阶段",
            task_id,
            extra={"task_id": str(task_id), "agent": "engine"},
        )
        await _on_state_change(task)

    return {"task": task.model_dump(mode="json")}


@app.post("/tasks/{task_id}/retry")
async def retry_task_endpoint(task_id: int) -> dict[str, Any]:
    """重试失败/修复中的任务"""
    task = await get_task(task_id)
    if not task:
        return {"error": "任务不存在"}
    if task.state not in (TaskState.FAILED, TaskState.REPAIRING):
        return {"error": f"任务当前状态为 {task.state.value}，无法重试"}

    # 重置到 QUEUED，清空错误信息，版本号自动递增
    task.version = Task.increment_version(task.version)
    task.state = TaskState.QUEUED
    task.error = None
    task.retries = 0
    task.plan = None
    task.output = None
    task.test_notes = None
    await update_task(task)
    logger.info(
        "任务 #%d 已重新加入队列",
        task_id,
        extra={"task_id": str(task_id), "agent": "engine"},
    )
    await _on_state_change(task)
    return {"task": task.model_dump(mode="json")}


@app.post("/tasks/{task_id}/prioritize")
async def prioritize_task_endpoint(task_id: int) -> dict[str, Any]:
    """将指定任务置顶优先执行"""
    task = await get_task(task_id)
    if not task:
        return {"error": "任务不存在"}
    if task.state == TaskState.FAILED:
        return {"error": "已失败的任务无法置顶，请使用重试"}

    task.is_priority = True
    await update_task(task)
    logger.info(
        "任务 #%d 已置顶优先执行",
        task_id,
        extra={"task_id": str(task_id), "agent": "engine"},
    )
    await _on_state_change(task)
    return {"task": task.model_dump(mode="json")}

@app.post("/tasks/{task_id}/pause")
async def pause_task_endpoint(task_id: int) -> dict[str, Any]:
    """暂停正在执行的任务"""
    if engine is None:
        return {"error": "编排器未就绪"}
    success = await engine.pause_task(task_id)
    if not success:
        task = await get_task(task_id)
        if task:
            return {"error": f"任务当前状态为 {task.state.value}，无法暂停（仅规划/构建/文档阶段可暂停）"}
        return {"error": "任务不存在"}
    task = await get_task(task_id)
    return {"task": task.model_dump(mode="json") if task else {}}

@app.post("/tasks/{task_id}/stop")
async def stop_task_endpoint(task_id: int) -> dict[str, Any]:
    """终止任务（终态）"""
    if engine is None:
        return {"error": "编排器未就绪"}
    success = await engine.stop_task(task_id)
    if not success:
        return {"error": "任务当前状态无法终止（可能已是终态）"}
    task = await get_task(task_id)
    return {"task": task.model_dump(mode="json") if task else {}}


@app.post("/tasks/{task_id}/quick-execute")
async def quick_execute_endpoint(task_id: int) -> dict[str, Any]:
    """快速执行：跳过队列等待直接执行（风险操作）"""
    global engine
    task = await get_task(task_id)
    if not task:
        return {"error": "任务不存在"}
    if task.state not in (TaskState.QUEUED,):
        return {"error": f"任务当前状态为 {task.state.value}，仅排队中的任务可快速执行"}

    # 标记为优先并立即进入流水线
    task.is_priority = True
    await update_task(task)
    if engine:
        await engine.submit_task(task.description)
    logger.info(
        "任务 #%d 触发快速执行",
        task_id,
        extra={"task_id": str(task_id), "agent": "engine"},
    )
    return {"task": task.model_dump(mode="json"), "warning": "跳过队列等待直接执行，可能导致前序任务中断"}


@app.get("/tasks/check-duplicate")
async def check_duplicate_endpoint(description: str) -> dict[str, Any]:
    """检查是否有相似任务"""
    dup = await check_duplicate(description)
    if dup:
        return {
            "duplicate": True,
            "task": dup.model_dump(mode="json"),
        }
    return {"duplicate": False}


@app.post("/tasks/{task_id}/confirm-reply")
async def confirm_reply_endpoint(task_id: int, req: ConfirmReplyRequest) -> dict[str, Any]:
    """用户回复需求确认问题，任务回到规划阶段"""
    task = await get_task(task_id)
    if not task:
        return {"error": "任务不存在"}
    if task.state != TaskState.CONFIRMING:
        return {"error": f"任务当前状态为 {task.state.value}，无法回复确认"}

    # 将用户回复追加到计划中，回到规划阶段让代理重新规划
    task.plan = (task.plan or "") + "\n\n---\n用户补充信息：" + req.reply
    task.transition(TaskState.PLANNING)
    await update_task(task)
    logger.info(
        "任务 #%d 用户已回复需求确认，重新进入规划",
        task_id,
        extra={"task_id": str(task_id), "agent": "engine"},
    )
    await _on_state_change(task)
    return {"task": task.model_dump(mode="json")}


@app.post("/tasks/{task_id}/confirm-skip")
async def confirm_skip_endpoint(task_id: int) -> dict[str, Any]:
    """跳过需求确认，直接进入构建（风险操作）"""
    task = await get_task(task_id)
    if not task:
        return {"error": "任务不存在"}
    if task.state != TaskState.CONFIRMING:
        return {"error": f"任务当前状态为 {task.state.value}，无法跳过确认"}

    task.transition(TaskState.BUILDING)
    await update_task(task)
    logger.info(
        "任务 #%d 跳过需求确认，直接进入构建",
        task_id,
        extra={"task_id": str(task_id), "agent": "engine"},
    )
    await _on_state_change(task)
    return {
        "task": task.model_dump(mode="json"),
        "warning": "跳过需求确认，模型将自定义发挥，可能导致最终产出不符合预期",
    }


@app.post("/tasks/{task_id}/resume")
async def resume_task_endpoint(task_id: int) -> dict[str, Any]:
    """恢复任务：暂停任务恢复到原状态 / 失败任务续跑"""
    task = await get_task(task_id)
    if not task:
        return {"error": "任务不存在"}

    # 暂停任务恢复
    if task.state == TaskState.PAUSED:
        if engine is None:
            return {"error": "编排器未就绪"}
        success = await engine.resume_task(task_id)
        if not success:
            return {"error": "恢复失败"}
        task = await get_task(task_id)
        return {"task": task.model_dump(mode="json") if task else {}}

    # 失败任务续跑
    if task.state != TaskState.FAILED:
        return {"error": f"任务当前状态为 {task.state.value}，仅暂停/失败任务可恢复"}

    task.state = TaskState.QUEUED
    task.error = None
    task.retries = 0
    await update_task(task)
    logger.info(
        "任务 #%d 触发续跑，从失败点继续",
        task_id,
        extra={"task_id": str(task_id), "agent": "engine"},
    )
    await _on_state_change(task)
    return {"task": task.model_dump(mode="json")}


@app.post("/tasks/{task_id}/delete")
async def delete_task_endpoint(task_id: int) -> dict[str, Any]:
    """软删除任务（移入回收站）"""
    task = await get_task(task_id)
    if not task:
        return {"error": "任务不存在"}
    if task.state in (TaskState.PLANNING, TaskState.BUILDING, TaskState.DOCUMENTING):
        return {"error": "任务正在执行中，无法删除"}

    task.is_deleted = True
    await update_task(task)
    logger.info("任务 #%d 已移入回收站", task_id, extra={"task_id": str(task_id), "agent": "engine"})
    return {"task": task.model_dump(mode="json")}


@app.post("/tasks/{task_id}/restore")
async def restore_task_endpoint(task_id: int) -> dict[str, Any]:
    """从回收站恢复任务"""
    task = await get_task(task_id)
    if not task:
        return {"error": "任务不存在"}
    if not task.is_deleted:
        return {"error": "任务不在回收站中"}

    task.is_deleted = False
    await update_task(task)
    logger.info("任务 #%d 已从回收站恢复", task_id, extra={"task_id": str(task_id), "agent": "engine"})
    return {"task": task.model_dump(mode="json")}


@app.delete("/tasks/{task_id}/permanent")
async def permanent_delete_endpoint(task_id: int) -> dict[str, Any]:
    """永久删除任务（需确认）"""
    task = await get_task(task_id)
    if not task:
        return {"error": "任务不存在"}

    # 检查本地文件是否存在
    from .projects import get_task_dir, list_task_files
    task_dir = get_task_dir(task_id, task.description)
    has_files = task_dir.exists() and any(task_dir.iterdir())

    # 删除数据库记录
    async with get_session() as session:
        row = await session.get(TaskRow, task_id)
        if row:
            await session.delete(row)
            await session.commit()

    warning = ""
    if has_files:
        warning = f"本地项目文件仍保留在: {task_dir}，请手动删除"

    logger.info("任务 #%d 已永久删除", task_id, extra={"task_id": str(task_id), "agent": "engine"})
    return {"deleted": True, "warning": warning}


@app.get("/trash")
async def list_trash_endpoint() -> list[dict[str, Any]]:
    """列出回收站中的任务"""
    tasks = await list_deleted_tasks()
    return [t.model_dump(mode="json") for t in tasks]


@app.get("/tasks/{task_id}/eta")
async def task_eta_endpoint(task_id: int) -> dict[str, Any]:
    """获取任务预估剩余时间"""
    task = await get_task(task_id)
    if not task:
        return {"error": "任务不存在"}
    eta = compute_eta(task)
    return {"task_id": task_id, "eta_seconds": eta}

@app.get("/tasks/{task_id}/files")
async def list_task_files_endpoint(task_id: int) -> dict[str, Any]:
    """列出任务的项目文件"""
    task = await get_task(task_id)
    if not task:
        return {"error": "任务不存在"}
    from .projects import list_task_files
    files = list_task_files(task_id, task.description)
    return {"task_id": task_id, "files": files}


@app.get("/tasks/{task_id}/files/{filename}")
async def get_task_file_endpoint(task_id: int, filename: str):
    """读取任务的项目文件内容"""
    task = await get_task(task_id)
    if not task:
        return {"error": "任务不存在"}
    from .projects import get_task_dir
    filepath = get_task_dir(task_id, task.description) / filename
    if not filepath.exists():
        return {"error": "文件不存在"}
    content = filepath.read_text(encoding="utf-8")
    return {"filename": filename, "content": content}


async def _auto_git_commit(task: Task) -> None:
    """任务完成后自动 git commit"""
    import asyncio as _aio
    try:
        proc = await _aio.create_subprocess_exec(
            "git", "add", "data/", "config.yaml",
            stdout=_aio.subprocess.PIPE,
            stderr=_aio.subprocess.PIPE,
        )
        await proc.communicate()

        msg = f"[完成] 任务 #{task.id} [{task.version}]: {task.description[:50]}"
        proc = await _aio.create_subprocess_exec(
            "git", "commit", "-m", msg,
            stdout=_aio.subprocess.PIPE,
            stderr=_aio.subprocess.PIPE,
        )
        stdout, stderr = await proc.communicate()
        if proc.returncode == 0:
            logger.info("自动提交: %s", msg, extra={"task_id": str(task.id), "agent": "engine"})
        else:
            err = stderr.decode("utf-8", errors="replace").strip()
            if "nothing to commit" not in err:
                logger.warning("自动提交失败: %s", err[:200], extra={"task_id": "-", "agent": "engine"})
    except Exception as e:
        logger.warning("自动提交异常: %s", str(e)[:200], extra={"task_id": "-", "agent": "engine"})


class GitCommitRequest(BaseModel):
    """手动 Git 提交请求"""
    message: str
    files: list[str] = ["data/", "config.yaml"]


@app.post("/git/commit")
async def git_commit_endpoint(req: GitCommitRequest) -> dict[str, Any]:
    """手动触发 Git 提交"""
    import asyncio as _aio
    try:
        proc = await _aio.create_subprocess_exec(
            "git", "add", *req.files,
            stdout=_aio.subprocess.PIPE,
            stderr=_aio.subprocess.PIPE,
        )
        await proc.communicate()

        proc = await _aio.create_subprocess_exec(
            "git", "commit", "-m", req.message,
            stdout=_aio.subprocess.PIPE,
            stderr=_aio.subprocess.PIPE,
        )
        stdout, stderr = await proc.communicate()
        if proc.returncode == 0:
            return {"success": True, "message": req.message}
        else:
            err = stderr.decode("utf-8", errors="replace").strip()
            return {"success": False, "error": err[:300]}
    except Exception as e:
        return {"success": False, "error": str(e)[:300]}


@app.post("/git/push")
async def git_push_endpoint() -> dict[str, Any]:
    """一键 Git Push"""
    import asyncio as _aio
    try:
        proc = await _aio.create_subprocess_exec(
            "git", "push",
            stdout=_aio.subprocess.PIPE,
            stderr=_aio.subprocess.PIPE,
        )
        stdout, stderr = await proc.communicate()
        out = stdout.decode("utf-8", errors="replace").strip()
        err = stderr.decode("utf-8", errors="replace").strip()
        if proc.returncode == 0:
            return {"success": True, "output": out or err}
        else:
            return {"success": False, "error": err[:500]}
    except Exception as e:
        return {"success": False, "error": str(e)[:300]}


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


# ── 配置管理 API ──

def _mask_key(key: str) -> str:
    """遮蔽 API key，只显示前 8 位和后 4 位"""
    if not key or len(key) <= 12:
        return "****" if key else ""
    return key[:8] + "..." + key[-4:]


class AgentConfigUpdate(BaseModel):
    """代理配置更新请求"""
    path: str | None = None
    timeout: int | None = None
    prompt_template: str | None = None
    api_key: str | None = None
    model: str | None = None
    base_url: str | None = None
    provider: str | None = None
    provider_type: str | None = None


class ConfigUpdateRequest(BaseModel):
    """配置更新请求"""
    agents: dict[str, AgentConfigUpdate] | None = None


@app.get("/config")
async def get_config_endpoint() -> dict[str, Any]:
    """获取当前配置（API key 已遮蔽）"""
    cfg = get_config()
    data = cfg.model_dump()
    # 遮蔽 api_key
    for agent_cfg in data.get("agents", {}).values():
        if agent_cfg.get("api_key"):
            agent_cfg["api_key"] = _mask_key(agent_cfg["api_key"])
        else:
            agent_cfg["api_key"] = ""
    return {
        "config": data,
        "config_path": get_config_path(),
    }


@app.put("/config")
async def update_config_endpoint(req: ConfigUpdateRequest) -> dict[str, Any]:
    """更新配置并写入 config.yaml"""
    cfg = get_config()

    if req.agents:
        for agent_name, updates in req.agents.items():
            agent = cfg.agents.get(agent_name)
            if not agent:
                from .config import AgentConfig
                agent = AgentConfig(path=agent_name)
                cfg.agents[agent_name] = agent
            if updates.path is not None:
                agent.path = updates.path
            if updates.timeout is not None:
                agent.timeout = updates.timeout
            if updates.prompt_template is not None:
                agent.prompt_template = updates.prompt_template
            if updates.api_key is not None:
                agent.api_key = updates.api_key
            if updates.model is not None:
                agent.model = updates.model
            if updates.base_url is not None:
                agent.base_url = updates.base_url
            if updates.provider is not None:
                agent.provider = updates.provider
            if updates.provider_type is not None:
                agent.provider_type = updates.provider_type

    save_config(cfg)
    logger.info("配置已更新并保存")

    # 返回更新后的配置（遮蔽 key）
    data = cfg.model_dump()
    for agent_cfg in data.get("agents", {}).values():
        if agent_cfg.get("api_key"):
            agent_cfg["api_key"] = _mask_key(agent_cfg["api_key"])
        else:
            agent_cfg["api_key"] = ""
    return {"config": data, "saved": True}


@app.get("/config/raw")
async def get_config_raw_endpoint() -> dict[str, str]:
    """返回 config.yaml 原始内容"""
    path = Path(get_config_path())
    if not path.exists():
        return {"content": "", "path": str(path)}
    return {"content": path.read_text(encoding="utf-8"), "path": str(path)}


@app.get("/config/path")
async def get_config_path_endpoint() -> dict[str, str]:
    """返回配置文件的绝对路径"""
    return {"path": str(Path(get_config_path()).resolve())}


# ── 代理状态探测 ──

async def _probe_claude(cfg_agent) -> dict[str, Any]:
    """探测 Claude CLI 是否可用，返回版本和模型信息"""
    import asyncio as _aio
    path = cfg_agent.path if cfg_agent else "claude"
    info: dict[str, Any] = {"name": "claude", "connected": False, "version": None, "model": None, "error": None}
    try:
        proc = await _aio.create_subprocess_exec(
            path, "--version",
            stdout=_aio.subprocess.PIPE,
            stderr=_aio.subprocess.PIPE,
        )
        stdout, stderr = await _aio.wait_for(proc.communicate(), timeout=10)
        if proc.returncode == 0:
            ver = stdout.decode("utf-8", errors="replace").strip()
            info["connected"] = True
            info["version"] = ver.split("\n")[0] if ver else None
            # 检测配置文件中指定的模型
            if cfg_agent and cfg_agent.model:
                info["model"] = cfg_agent.model
        else:
            info["error"] = stderr.decode("utf-8", errors="replace").strip()[:200]
    except FileNotFoundError:
        info["error"] = f"找不到命令: {path}"
    except _aio.TimeoutError:
        info["error"] = "探测超时 (10s)"
    except Exception as e:
        info["error"] = str(e)[:200]
    return info


async def _probe_codex(cfg_agent) -> dict[str, Any]:
    """探测 Codex/OpenAI 是否可用，返回模型和 API 连通性"""
    import asyncio as _aio
    info: dict[str, Any] = {"name": "codex", "connected": False, "version": None, "model": None, "error": None}
    api_key = ""
    model = ""
    base_url = ""
    provider = ""
    if cfg_agent:
        api_key = cfg_agent.api_key or ""
        model = cfg_agent.model or ""
        base_url = cfg_agent.base_url or ""
        provider = cfg_agent.provider or ""
    if not api_key:
        import os
        api_key = os.environ.get("OPENAI_API_KEY", "")
    if not model:
        import os
        model = os.environ.get("OPENAI_MODEL", "o4-mini")
    info["model"] = model

    if not api_key:
        info["error"] = "未配置 API Key"
        return info

    try:
        from openai import AsyncOpenAI
        client_kwargs: dict[str, Any] = {"api_key": api_key, "timeout": 10}
        if base_url:
            client_kwargs["base_url"] = base_url
        client = AsyncOpenAI(**client_kwargs)
        # 用最小请求探测连通性
        resp = await client.chat.completions.create(
            model=model,
            messages=[{"role": "user", "content": "hi"}],
            max_tokens=5,
        )
        info["connected"] = True
        provider_label = f" ({provider})" if provider else ""
        info["version"] = f"OpenAI 兼容 API{provider_label} (model: {model})"
    except ImportError:
        info["error"] = "openai 包未安装"
    except Exception as e:
        err = str(e)[:200]
        info["error"] = err
        if "model" in err.lower() or "not found" in err.lower():
            info["error"] = f"模型 {model} 不可用: {err}"
    return info


async def _probe_api_agent(cfg_agent, name: str) -> dict[str, Any]:
    """通用 API 代理探测（用于 writer 等使用 APIAdapter 的代理）"""
    info: dict[str, Any] = {"name": name, "connected": False, "version": None, "model": None, "error": None}
    api_key = ""
    model = ""
    base_url = ""
    provider = ""
    if cfg_agent:
        api_key = cfg_agent.api_key or ""
        model = cfg_agent.model or ""
        base_url = cfg_agent.base_url or ""
        provider = cfg_agent.provider or ""
    if not api_key:
        import os
        api_key = os.environ.get("OPENAI_API_KEY", "")
    if not model:
        info["error"] = "未配置模型"
        return info
    info["model"] = model

    if not api_key:
        info["error"] = "未配置 API Key"
        return info

    # 根据 provider 判断 API 格式
    from .providers.registry import get_provider
    provider_info = get_provider(provider) if provider else None
    api_format = provider_info.api_format if provider_info else "openai"

    try:
        if api_format == "anthropic":
            import anthropic
            client = anthropic.AsyncAnthropic(api_key=api_key)
            resp = await client.messages.create(
                model=model,
                max_tokens=5,
                messages=[{"role": "user", "content": "hi"}],
            )
        else:
            from openai import AsyncOpenAI
            client_kwargs: dict[str, Any] = {"api_key": api_key, "timeout": 10}
            if base_url:
                client_kwargs["base_url"] = base_url
            elif provider_info:
                client_kwargs["base_url"] = provider_info.base_url
            client = AsyncOpenAI(**client_kwargs)
            resp = await client.chat.completions.create(
                model=model,
                messages=[{"role": "user", "content": "hi"}],
                max_tokens=5,
            )
        info["connected"] = True
        provider_label = f" ({provider})" if provider else ""
        info["version"] = f"API{provider_label} (model: {model})"
    except ImportError:
        pkg = "anthropic" if api_format == "anthropic" else "openai"
        info["error"] = f"{pkg} 包未安装"
    except Exception as e:
        err = str(e)[:200]
        info["error"] = err
    return info


@app.get("/agents/status")
async def agents_status_endpoint() -> dict[str, Any]:
    """探测所有代理的连接状态和当前模型"""
    cfg = get_config()
    claude_cfg = cfg.agents.get("claude")
    codex_cfg = cfg.agents.get("codex")
    writer_cfg = cfg.agents.get("writer")

    claude_info, codex_info, writer_info = await asyncio.gather(
        _probe_claude(claude_cfg),
        _probe_codex(codex_cfg),
        _probe_api_agent(writer_cfg, "writer"),
    )

    return {
        "agents": {
            "claude": claude_info,
            "codex": codex_info,
            "writer": writer_info,
        }
    }


# ── 供应商 API ──

@app.get("/providers")
async def list_providers_endpoint() -> dict[str, Any]:
    """列出所有支持的供应商及其默认模型"""
    from .providers import list_providers
    providers = list_providers()
    return {
        "providers": [p.model_dump() for p in providers],
    }


@app.get("/providers/{provider_id}/models")
async def fetch_provider_models_endpoint(provider_id: str) -> dict[str, Any]:
    """从供应商 API 自动获取模型列表"""
    from .providers import fetch_models, get_provider
    provider = get_provider(provider_id)
    if not provider:
        return {"error": f"未知供应商: {provider_id}", "models": []}

    cfg = get_config()
    # 尝试从配置中获取 API key
    api_key = ""
    for agent_cfg in cfg.agents.values():
        if agent_cfg.provider == provider_id and agent_cfg.api_key:
            api_key = agent_cfg.api_key
            break

    models = await fetch_models(provider_id, api_key)
    return {
        "provider": provider_id,
        "models": [m.model_dump() for m in models],
    }
