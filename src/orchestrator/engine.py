"""编排引擎 - 任务轮询 + 顺序路由 + 重试逻辑"""
from __future__ import annotations

import asyncio
import logging
from typing import Callable, Awaitable, Optional

from ..agents.base import BaseAgent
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


class OrchestratorEngine:
    """编排引擎：轮询任务，按 CLAUDE→CODEX 流水线执行"""

    def __init__(
        self,
        planner: BaseAgent,
        builder: BaseAgent,
        on_state_change: Optional[StateCallback] = None,
    ) -> None:
        self.planner = planner
        self.builder = builder
        self.on_state_change = on_state_change
        self._running = False
        self._task: Optional[asyncio.Task] = None

    async def start(self) -> None:
        """启动编排引擎"""
        cfg = get_config().orchestrator
        recovered = await recover_stale_tasks()
        if recovered:
            logger.info("恢复了 %d 个中断的任务为 FAILED", recovered)

        self._running = True
        self._task = asyncio.create_task(self._loop(cfg.poll_interval))
        logger.info("编排引擎已启动 (轮询间隔: %ds)", cfg.poll_interval)

    async def stop(self) -> None:
        """停止编排引擎"""
        self._running = False
        if self._task:
            self._task.cancel()
            try:
                await self._task
            except asyncio.CancelledError:
                pass
        logger.info("编排引擎已停止")

    async def submit_task(self, description: str) -> Task:
        """提交新任务"""
        task = await create_task(description)
        logger.info("新任务已提交: id=%d", task.id)
        if self.on_state_change:
            await self.on_state_change(task)
        return task

    async def _loop(self, poll_interval: float) -> None:
        """主轮询循环"""
        while self._running:
            try:
                task = await get_active_task()
                if task:
                    await self._process(task)
                else:
                    await asyncio.sleep(poll_interval)
            except asyncio.CancelledError:
                break
            except Exception:
                logger.exception("编排循环异常")
                await asyncio.sleep(poll_interval)

    async def _process(self, task: Task) -> None:
        """处理单个任务的完整流水线"""
        cfg = get_config().orchestrator

        if task.state == TaskState.QUEUED:
            await self._run_phase(task, TaskState.PLANNING, self._plan)
        elif task.state == TaskState.PLANNING:
            # PLANNING 失败则重试或放弃
            result = await self._plan(task)
            if result.success:
                task.plan = result.output
                task.transition(TaskState.BUILDING)
                await update_task(task)
                if self.on_state_change:
                    await self.on_state_change(task)
                logger.info("任务 %d 规划完成，进入构建", task.id)
            else:
                task.retries += 1
                if task.retries >= cfg.max_retries:
                    task.error = f"规划失败 (重试 {task.retries} 次): {result.error}"
                    task.transition(TaskState.FAILED)
                    await update_task(task)
                    if self.on_state_change:
                        await self.on_state_change(task)
                    logger.error("任务 %d 规划最终失败: %s", task.id, result.error)
                else:
                    await update_task(task)
                    logger.warning(
                        "任务 %d 规划失败，重试 %d/%d",
                        task.id, task.retries, cfg.max_retries,
                    )
        elif task.state == TaskState.BUILDING:
            result = await self._build(task)
            if result.success:
                task.output = result.output
                task.transition(TaskState.DONE)
                await update_task(task)
                if self.on_state_change:
                    await self.on_state_change(task)
                logger.info("任务 %d 构建完成 ✓", task.id)
            else:
                task.retries += 1
                if task.retries >= cfg.max_retries:
                    task.error = f"构建失败 (重试 {task.retries} 次): {result.error}"
                    task.transition(TaskState.FAILED)
                    await update_task(task)
                    if self.on_state_change:
                        await self.on_state_change(task)
                    logger.error("任务 %d 构建最终失败: %s", task.id, result.error)
                else:
                    await update_task(task)
                    logger.warning(
                        "任务 %d 构建失败，重试 %d/%d",
                        task.id, task.retries, cfg.max_retries,
                    )

    async def _run_phase(
        self, task: Task, target_state: TaskState, phase_fn: Callable
    ) -> None:
        """执行一个阶段：转换状态 → 执行 → 更新"""
        task.transition(target_state)
        await update_task(task)
        if self.on_state_change:
            await self.on_state_change(task)

    async def _plan(self, task: Task) -> AgentResult:
        """调用规划代理"""
        cfg = get_config().agents.get("claude")
        if not cfg:
            return AgentResult(success=False, error="claude 代理未配置")
        prompt = cfg.prompt_template.format(description=task.description)
        return await self.planner.run(prompt)

    async def _build(self, task: Task) -> AgentResult:
        """调用构建代理"""
        cfg = get_config().agents.get("codex")
        if not cfg:
            return AgentResult(success=False, error="codex 代理未配置")
        prompt = cfg.prompt_template.format(plan=task.plan or "")
        return await self.builder.run(prompt)
