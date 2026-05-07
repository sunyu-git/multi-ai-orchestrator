"""代理适配器基类"""
from __future__ import annotations

import abc

from ..models.agent_result import AgentResult


class BaseAgent(abc.ABC):
    """所有 AI 代理适配器的抽象基类"""

    name: str = "base"

    @abc.abstractmethod
    async def run(self, prompt: str) -> AgentResult:
        """执行代理任务，返回结构化结果"""
        ...
