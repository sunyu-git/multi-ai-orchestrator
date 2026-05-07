"""编排引擎 - 严格串行队列 + 动态流水线 + 指数退避重试"""
from __future__ import annotations

import asyncio
import logging
from datetime import datetime, timezone
from typing import Awaitable, Callable, Optional

from ..agents.base import BaseAgent, StreamCallback
from ..config import get_config
from ..database import (
    create_task,
    get_active_task,
    get_task,
    recover_stale_tasks,
    update_task,
)
from ..models.agent_result import AgentResult
from ..models.task import Task, TaskState

logger = logging.getLogger(__name__)

# 状态变更回调类型
StateCallback = Callable[[Task], Awaitable[None]]

# 流水线阶段映射：状态 → 代理名称
_DEFAULT_PIPELINE = ["claude", "codex", "writer"]
_STATE_TO_PIPELINE_INDEX: dict[TaskState, int] = {
    TaskState.PLANNING: 0,
    TaskState.BUILDING: 1,
    TaskState.DOCUMENTING: 2,
}
# 流水线顺序已重排：PLANNING → BUILDING → TESTING → DOCUMENTING → DONE
# TESTING 是用户驱动状态，非代理执行
_NEXT_STATE: dict[TaskState, TaskState] = {
    TaskState.PLANNING: TaskState.BUILDING,
    TaskState.BUILDING: TaskState.TESTING,      # 构建完成后进入测试
    TaskState.DOCUMENTING: TaskState.DONE,       # 文档完成后直接完成
}
# 用户驱动状态（引擎跳过，等待用户操作）
class InterruptException(Exception):
    """用户中断异常（暂停/终止）"""
    pass


_USER_DRIVEN_STATES = {TaskState.TESTING, TaskState.REPAIRING, TaskState.CONFIRMING, TaskState.PAUSED}

# ETA 历史耗时记录（内存滑动窗口，重启后清空）
_STAGE_HISTORY: dict[str, list[float]] = {}
_PIPELINE_ORDER_ETA = [
    (TaskState.PLANNING, "claude"),
    (TaskState.BUILDING, "codex"),
    (TaskState.DOCUMENTING, "writer"),
]


def record_stage_duration(agent_name: str, duration: float) -> None:
    """记录阶段执行耗时（最近10次滑动窗口）"""
    if agent_name not in _STAGE_HISTORY:
        _STAGE_HISTORY[agent_name] = []
    _STAGE_HISTORY[agent_name].append(duration)
    if len(_STAGE_HISTORY[agent_name]) > 10:
        _STAGE_HISTORY[agent_name] = _STAGE_HISTORY[agent_name][-10:]


def _get_stage_estimate(agent_name: str) -> float:
    """基于历史数据或配置估算单个代理阶段耗时"""
    history = _STAGE_HISTORY.get(agent_name, [])
    if history:
        return sum(history) / len(history) * 1.2  # 20%缓冲
    agents_cfg = get_config().agents
    agent_cfg = agents_cfg.get(agent_name)
    if agent_cfg:
        return agent_cfg.timeout * 0.6
    return 180  # 默认3分钟


def compute_eta(task: Task) -> int:
    """计算任务剩余预估耗时（秒）。返回 -1 表示无法预估。"""
    agents_cfg = get_config().agents
    total = 0
    found_current = False

    for state, agent_name in _PIPELINE_ORDER_ETA:
        if not found_current:
            if task.state == state:
                found_current = True
            else:
                continue

        if task.state == state and task.stage_started_at:
            agent_cfg = agents_cfg.get(agent_name)
            timeout = agent_cfg.timeout if agent_cfg else 300
            elapsed = (datetime.now(timezone.utc) - task.stage_started_at).total_seconds()
            remaining = max(10, timeout - elapsed)
            total += remaining
        else:
            total += _get_stage_estimate(agent_name)

    if task.state == TaskState.QUEUED:
        for _, agent_name in _PIPELINE_ORDER_ETA:
            total += _get_stage_estimate(agent_name)

    return int(total) if total > 0 else -1
# 每个阶段对应的 prompt 模板变量名
_STAGE_PROMPT_KEY: dict[TaskState, str] = {
    TaskState.PLANNING: "description",
    TaskState.BUILDING: "plan",
    TaskState.DOCUMENTING: "output",
}


class OrchestratorEngine:
    """编排引擎：严格串行队列，按流水线顺序执行多代理"""

    def __init__(
        self,
        agents: dict[str, BaseAgent],
        pipeline: list[str] | None = None,
        on_state_change: StateCallback | None = None,
        on_stream: StreamCallback | None = None,
    ) -> None:
        self.agents = agents
        self.pipeline = pipeline or _DEFAULT_PIPELINE
        self.on_state_change = on_state_change
        self.on_stream = on_stream
        self._running = False
        self._task: Optional[asyncio.Task] = None
        self._processing = False  # 严格串行锁
        self._interrupt_event: asyncio.Event | None = None
        self._interrupt_reason: str | None = None
        self._processing_task_id: int | None = None

    async def start(self) -> None:
        """启动编排引擎"""
        cfg = get_config().orchestrator
        recovered_tasks = await recover_stale_tasks()
        if recovered_tasks:
            ids = ", ".join(f"#{t.id}" for t in recovered_tasks)
            logger.info(
                "恢复 %d 个中断任务，自动续跑: %s",
                len(recovered_tasks), ids,
                extra={"task_id": "-", "agent": "engine"},
            )

        self._running = True
        self._task = asyncio.create_task(self._loop(cfg.poll_interval))
        logger.info(
            "编排引擎已启动 (轮询间隔: %ds, 流水线: %s)",
            cfg.poll_interval, " → ".join(self.pipeline),
            extra={"task_id": "-", "agent": "engine"},
        )

    async def stop(self) -> None:
        """停止编排引擎"""
        self._running = False
        if self._task:
            self._task.cancel()
            try:
                await self._task
            except asyncio.CancelledError:
                pass
        logger.info("编排引擎已停止", extra={"task_id": "-", "agent": "engine"})

    async def submit_task(self, description: str) -> Task:
        """提交新任务"""
        task = await create_task(description)
        logger.info(
            "新任务已提交",
            extra={"task_id": str(task.id), "agent": "engine"},
        )
        if self.on_state_change:
            await self.on_state_change(task)
        return task

    async def _loop(self, poll_interval: float) -> None:
        """主轮询循环 - 严格串行，同一时间只处理一个任务"""
        while self._running:
            try:
                # 如果正在处理任务，跳过本轮
                if self._processing:
                    await asyncio.sleep(poll_interval)
                    continue

                task = await get_active_task()
                if task:
                    self._processing = True
                    try:
                        await self._process(task)
                    except Exception as e:
                        # 未捕获的异常：将当前任务标记为 FAILED，防止死循环
                        error_msg = str(e)[:500]
                        logger.error(
                            "任务 %d 处理异常，标记为 FAILED: %s",
                            task.id, error_msg,
                            extra={"task_id": str(task.id), "agent": "engine"},
                        )
                        task.error = f"引擎异常: {error_msg}"
                        task.transition(TaskState.FAILED)
                        await update_task(task)
                        if self.on_state_change:
                            await self.on_state_change(task)
                    finally:
                        self._processing = False
                else:
                    await asyncio.sleep(poll_interval)
            except asyncio.CancelledError:
                break
            except Exception:
                logger.exception(
                    "编排循环异常",
                    extra={"task_id": "-", "agent": "engine"},
                )
                self._processing = False
                await asyncio.sleep(poll_interval)

    async def _process(self, task: Task) -> None:
        """处理单个任务的完整流水线"""
        cfg = get_config().orchestrator
        tid = str(task.id)
        _extra = lambda agent: {"task_id": tid, "agent": agent}

        # 用户驱动状态：跳过（等待用户操作）
        if task.state in _USER_DRIVEN_STATES:
            return

        # QUEUED → PLANNING（进入流水线）
        if task.state == TaskState.QUEUED:
            task.transition(TaskState.PLANNING)
            task.conversation_id = task.generate_conversation_id("claude")
            task.stage_started_at = datetime.now(timezone.utc)
            await update_task(task)
            if self.on_state_change:
                await self.on_state_change(task)
            logger.info("进入流水线，对话ID: %s", task.conversation_id, extra=_extra("engine"))
            return

        # 获取当前阶段对应的代理
        pipeline_idx = _STATE_TO_PIPELINE_INDEX.get(task.state)
        if pipeline_idx is None:
            return

        if pipeline_idx >= len(self.pipeline):
            logger.error(
                "流水线索引 %d 超出范围 (pipeline=%s)",
                pipeline_idx, self.pipeline,
                extra=_extra("engine"),
            )
            return

        agent_name = self.pipeline[pipeline_idx]
        agent = self.agents.get(agent_name)
        if not agent:
            logger.error("代理 %s 未配置", agent_name, extra=_extra("engine"))
            task.error = f"代理 {agent_name} 未配置"
            task.transition(TaskState.FAILED)
            await update_task(task)
            if self.on_state_change:
                await self.on_state_change(task)
            return

        # 更新对话ID和阶段开始时间
        task.conversation_id = task.generate_conversation_id(agent_name)
        if not task.stage_started_at:
            task.stage_started_at = datetime.now(timezone.utc)

        # 构建 prompt
        agent_cfg = get_config().agents.get(agent_name)
        prompt_key = _STAGE_PROMPT_KEY.get(task.state, "description")
        prompt_value = getattr(task, prompt_key, task.description) or task.description
        if agent_cfg and agent_cfg.prompt_template:
            try:
                prompt = agent_cfg.prompt_template.format(**{prompt_key: prompt_value})
            except KeyError:
                prompt = prompt_value
        else:
            prompt = prompt_value

        # 创建流式回调
        stream_callback = None
        if self.on_stream:

            async def _stream_chunk(chunk: str, _tid=task.id, _agent=agent_name, _phase=task.state.value):
                await self.on_stream(_tid, _agent, chunk, _phase)

            stream_callback = _stream_chunk

        logger.info(
            "开始执行 %s (阶段: %s, 对话ID: %s)",
            agent_name, task.state.value, task.conversation_id,
            extra=_extra(agent_name),
        )

        # 设置中断事件
        self._interrupt_event = asyncio.Event()
        self._processing_task_id = task.id
        self._interrupt_reason = None

        try:
            result = await self._run_with_retry(
                agent, prompt, stream_callback, task, agent_name, cfg, _extra
            )
        except InterruptException:
            logger.info(
                "任务 #%d 被中断: %s", task.id, self._interrupt_reason or "未知",
                extra=_extra(agent_name),
            )
            result = AgentResult(success=False, error=f"用户{'暂停' if self._interrupt_reason == 'pause' else '终止'}")
        finally:
            self._interrupt_event = None
            self._processing_task_id = None
            self._interrupt_reason = None

        if result and result.success:
            setattr(task, prompt_key, result.output)
            await self._save_output(task.id, f"{task.state.value}.md", result.output)

            # 记录阶段耗时
            record_stage_duration(agent_name, result.duration_seconds)

            await self._save_to_project(task, agent_name, result.output)

            # PLANNING：检查是否需要需求确认
            if task.state == TaskState.PLANNING and self._needs_confirmation(result.output):
                task.transition(TaskState.CONFIRMING)
                task.stage_started_at = None
                await update_task(task)
                if self.on_state_change:
                    await self.on_state_change(task)
                logger.info(
                    "%s 完成，需求待确认，耗时 %.1fs",
                    agent_name, result.duration_seconds,
                    extra=_extra(agent_name),
                )
                return

            # BUILDING：保存测试流程文档
            if task.state == TaskState.BUILDING:
                self._save_test_procedures(task, result.output)

            # 转换到下一阶段
            next_state = _NEXT_STATE.get(task.state, TaskState.DONE)
            task.transition(next_state)
            task.stage_started_at = datetime.now(timezone.utc) if next_state not in _USER_DRIVEN_STATES else None
            await update_task(task)
            if self.on_state_change:
                await self.on_state_change(task)
            logger.info(
                "%s 完成，耗时 %.1fs，进入 %s",
                agent_name, result.duration_seconds, next_state.value,
                extra=_extra(agent_name),
            )
        elif result and not result.success:
            task.error = f"{agent_name} 失败 (重试 {task.retries} 次): {result.error}"
            task.transition(TaskState.FAILED)
            task.stage_started_at = None
            await update_task(task)
            if self.on_state_change:
                await self.on_state_change(task)
            logger.error(
                "%s 最终失败: %s", agent_name, result.error,
                extra=_extra(agent_name),
            )

    async def pause_task(self, task_id: int) -> bool:
        """暂停任务（仅代理执行中的状态可暂停）"""
        task = await get_task(task_id)
        if not task or task.state not in (TaskState.PLANNING, TaskState.BUILDING, TaskState.DOCUMENTING):
            return False
        task.resume_state = task.state
        task.transition(TaskState.PAUSED)
        task.stage_started_at = None
        await update_task(task)
        if self._processing and self._processing_task_id == task_id:
            self._interrupt_reason = "pause"
            if self._interrupt_event:
                self._interrupt_event.set()
        if self.on_state_change:
            await self.on_state_change(task)
        logger.info("任务 #%d 已暂停", task_id, extra={"task_id": str(task_id), "agent": "engine"})
        return True

    async def stop_task(self, task_id: int) -> bool:
        """终止任务（终态 STOPPED）"""
        task = await get_task(task_id)
        if not task or task.state in (TaskState.DONE, TaskState.FAILED, TaskState.STOPPED):
            return False
        task.transition(TaskState.STOPPED)
        task.stage_started_at = None
        task.error = "用户终止"
        await update_task(task)
        if self._processing and self._processing_task_id == task_id:
            self._interrupt_reason = "stop"
            if self._interrupt_event:
                self._interrupt_event.set()
        if self.on_state_change:
            await self.on_state_change(task)
        logger.info("任务 #%d 已终止", task_id, extra={"task_id": str(task_id), "agent": "engine"})
        return True

    async def resume_task(self, task_id: int) -> bool:
        """恢复暂停的任务"""
        task = await get_task(task_id)
        if not task or task.state != TaskState.PAUSED:
            return False
        resume_to = task.resume_state or TaskState.PLANNING
        task.transition(resume_to)
        task.resume_state = None
        task.stage_started_at = datetime.now(timezone.utc)
        task.error = None
        await update_task(task)
        if self.on_state_change:
            await self.on_state_change(task)
        logger.info("任务 #%d 已恢复 → %s", task_id, resume_to.value,
                    extra={"task_id": str(task_id), "agent": "engine"})
        return True

    async def _run_with_retry(
        self,
        agent: BaseAgent,
        prompt: str,
        stream_callback,
        task: Task,
        agent_name: str,
        cfg,
        _extra,
    ) -> AgentResult | None:
        """带指数退避的重试逻辑"""
        max_retries = cfg.max_retries
        last_result = None

        for attempt in range(max_retries + 1):
            # 检查用户中断
            if self._interrupt_event and self._interrupt_event.is_set():
                raise InterruptException(self._interrupt_reason or "中断")

            try:
                result = await agent.run(prompt, on_chunk=stream_callback)
            except Exception as e:
                # agent.run() 本身抛异常，包装为 AgentResult
                error_msg = str(e)[:500]
                logger.error(
                    "%s 调用异常: %s", agent_name, error_msg,
                    extra=_extra(agent_name),
                )
                result = AgentResult(success=False, error=error_msg)

            if result.success:
                return result

            last_result = result
            task.retries = attempt + 1

            # 判断是否为配置类错误（不可重试）
            if self._is_config_error(result.error):
                logger.error(
                    "%s 配置错误，不重试: %s",
                    agent_name, result.error,
                    extra=_extra(agent_name),
                )
                return result

            # 网络类错误：指数退避重试
            if attempt < max_retries:
                delay = min(2 ** attempt, 30)  # 最大30秒
                logger.warning(
                    "%s 失败，%ds 后重试 (%d/%d): %s",
                    agent_name, delay, attempt + 1, max_retries,
                    str(result.error)[:200],
                    extra=_extra(agent_name),
                )
                await asyncio.sleep(delay)

        return last_result

    @staticmethod
    def _is_config_error(error: str | None) -> bool:
        """判断是否为配置类错误（不应重试）"""
        if not error:
            return False
        config_keywords = [
            "Missing credentials",
            "api_key",
            "API key",
            "authentication",
            "Unauthorized",
            "401",
            "未配置",
        ]
        return any(kw.lower() in error.lower() for kw in config_keywords)

    @staticmethod
    def _needs_confirmation(output: str) -> bool:
        """判断规划输出是否需要用户确认（含 [NEED_CONFIRM] 标记或常见疑问句式）"""
        if not output:
            return False
        # 显式标记
        if "[NEED_CONFIRM]" in output:
            return True
        # 检测疑问句式（规划代理主动提问）
        question_markers = ["？", "?", "请问", "需要确认", "需要澄清", "是否需要"]
        lines = output.strip().split("\n")
        # 检查最后5行是否有问句
        tail = "\n".join(lines[-5:])
        return any(m in tail for m in question_markers)

    @staticmethod
    async def _save_to_project(task: Task, agent_name: str, output: str) -> None:
        """保存输出到项目目录"""
        from ..projects import (
            generate_readme,
            save_code_output,
            save_context_archive,
        )

        tid = task.id
        desc = task.description

        # 归档代理上下文
        save_context_archive(tid, desc, agent_name, output)

        # 构建阶段：提取代码文件
        if agent_name == "codex":
            save_code_output(tid, desc, output)

        # 文档阶段：生成 README
        if agent_name == "writer":
            generate_readme(tid, desc, task.plan or "", output, task.version)

    @staticmethod
    def _save_test_procedures(task: Task, output: str) -> None:
        """从构建输出中提取测试流程文档"""
        from ..projects import save_task_file

        test_section = ""
        if "[TEST_PROCEDURES]" in output:
            parts = output.split("[TEST_PROCEDURES]", 1)
            if len(parts) > 1:
                test_section = parts[1].strip()
        if not test_section:
            test_section = output
        save_task_file(task.id, task.description, "test_procedures.md", test_section[:5000])

    @staticmethod
    async def _save_output(task_id: int, filename: str, content: str) -> None:
        """将代理输出保存到磁盘文件 ./data/tasks/{id}/{filename}"""
        from pathlib import Path

        out_dir = Path(f"./data/tasks/{task_id}")
        out_dir.mkdir(parents=True, exist_ok=True)
        (out_dir / filename).write_text(content, encoding="utf-8")
