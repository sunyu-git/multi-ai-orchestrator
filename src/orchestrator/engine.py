"""编排引擎 - 严格串行队列 + 动态流水线 + 指数退避重试"""
from __future__ import annotations

import asyncio
import logging
from typing import Awaitable, Callable, Optional

from ..agents.base import BaseAgent, StreamCallback
from ..config import get_config
from ..database import (
    create_task,
    get_active_task,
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
# 每个阶段执行成功后的下一个状态
_NEXT_STATE: dict[TaskState, TaskState] = {
    TaskState.PLANNING: TaskState.BUILDING,
    TaskState.BUILDING: TaskState.DOCUMENTING,
    TaskState.DOCUMENTING: TaskState.TESTING,
}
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

        # QUEUED → PLANNING（进入流水线）
        if task.state == TaskState.QUEUED:
            task.transition(TaskState.PLANNING)
            # 为任务生成对话ID
            task.conversation_id = task.generate_conversation_id("claude")
            await update_task(task)
            if self.on_state_change:
                await self.on_state_change(task)
            logger.info("进入流水线，对话ID: %s", task.conversation_id, extra=_extra("engine"))
            return

        # 获取当前阶段对应的代理
        pipeline_idx = _STATE_TO_PIPELINE_INDEX.get(task.state)
        if pipeline_idx is None:
            # TESTING/REPAIRING/DONE/FAILED 不在流水线中，跳过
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
            logger.error(
                "代理 %s 未配置", agent_name,
                extra=_extra("engine"),
            )
            task.error = f"代理 {agent_name} 未配置"
            task.transition(TaskState.FAILED)
            await update_task(task)
            if self.on_state_change:
                await self.on_state_change(task)
            return

        # 更新对话ID（每个阶段独立）
        task.conversation_id = task.generate_conversation_id(agent_name)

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

        # 创建流式回调（如果配置了 on_stream）
        stream_callback = None
        if self.on_stream:

            async def _stream_chunk(chunk: str, _tid=task.id, _agent=agent_name, _phase=task.state.value):
                await self.on_stream(_tid, _agent, chunk, _phase)

            stream_callback = _stream_chunk

        # 执行代理（带指数退避重试）
        logger.info(
            "开始执行 %s (阶段: %s, 对话ID: %s)",
            agent_name, task.state.value, task.conversation_id,
            extra=_extra(agent_name),
        )

        result = await self._run_with_retry(
            agent, prompt, stream_callback, task, agent_name, cfg, _extra
        )

        if result and result.success:
            # 存储输出
            setattr(task, prompt_key, result.output)
            await self._save_output(task.id, f"{task.state.value}.md", result.output)

            # 保存到项目目录
            await self._save_to_project(task, agent_name, result.output)

            # 规划阶段：检查是否需要需求确认
            if task.state == TaskState.PLANNING and self._needs_confirmation(result.output):
                task.transition(TaskState.CONFIRMING)
                await update_task(task)
                if self.on_state_change:
                    await self.on_state_change(task)
                logger.info(
                    "%s 完成，需求待确认，耗时 %.1fs",
                    agent_name, result.duration_seconds,
                    extra=_extra(agent_name),
                )
                return

            # 转换到下一阶段
            next_state = _NEXT_STATE.get(task.state, TaskState.DONE)
            task.transition(next_state)
            await update_task(task)
            if self.on_state_change:
                await self.on_state_change(task)
            logger.info(
                "%s 完成，耗时 %.1fs，进入 %s",
                agent_name, result.duration_seconds, next_state.value,
                extra=_extra(agent_name),
            )
        elif result and not result.success:
            # 重试耗尽，标记失败
            task.error = f"{agent_name} 失败 (重试 {task.retries} 次): {result.error}"
            task.transition(TaskState.FAILED)
            await update_task(task)
            if self.on_state_change:
                await self.on_state_change(task)
            logger.error(
                "%s 最终失败: %s", agent_name, result.error,
                extra=_extra(agent_name),
            )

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
    async def _save_output(task_id: int, filename: str, content: str) -> None:
        """将代理输出保存到磁盘文件 ./data/tasks/{id}/{filename}"""
        from pathlib import Path

        out_dir = Path(f"./data/tasks/{task_id}")
        out_dir.mkdir(parents=True, exist_ok=True)
        (out_dir / filename).write_text(content, encoding="utf-8")
