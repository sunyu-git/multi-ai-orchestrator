"""代理适配器基类"""
from __future__ import annotations

import abc
from typing import Awaitable, Callable

from ..models.agent_result import AgentResult

# 流式回调类型：接收 token chunk
StreamCallback = Callable[[str], Awaitable[None]]


class BaseAgent(abc.ABC):
    """所有 AI 代理适配器的抽象基类"""

    name: str = "base"

    @abc.abstractmethod
    async def run(
        self,
        prompt: str,
        on_chunk: StreamCallback | None = None,
    ) -> AgentResult:
        """执行代理任务，返回结构化结果

        Args:
            prompt: 输入提示词
            on_chunk: 可选的流式回调，每个 token chunk 都会调用
        """
        ...
