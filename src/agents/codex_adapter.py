"""Codex 适配器 - 通过 APIAdapter 调用 OpenAI 兼容 API"""
from __future__ import annotations

import logging
import os

from ..config import AgentConfig
from ..models.agent_result import AgentResult
from .api_adapter import APIAdapter
from .base import BaseAgent, StreamCallback

logger = logging.getLogger(__name__)

DEFAULT_MODEL = "o4-mini"


class CodexAdapter(BaseAgent):
    """Codex 适配器 - 使用 APIAdapter 调用 OpenAI 兼容格式 API"""

    name = "codex"

    def __init__(self, config: AgentConfig | None = None) -> None:
        from ..config import AgentConfig as _AC
        self.config = config or _AC(
            path="codex",
            timeout=600,
            prompt_template="",
            provider="openai",
        )
        # 向后兼容：如果没有配置 provider，默认使用 openai
        if not self.config.provider:
            self.config.provider = "openai"
        # 向后兼容：环境变量回退
        if not self.config.api_key:
            self.config.api_key = os.environ.get("OPENAI_API_KEY", "")
        if not self.config.model:
            self.config.model = os.environ.get("OPENAI_MODEL", DEFAULT_MODEL)
        # 创建内部 APIAdapter
        self._adapter = APIAdapter(self.config, name="codex")

    async def run(
        self,
        prompt: str,
        on_chunk: StreamCallback | None = None,
    ) -> AgentResult:
        return await self._adapter.run(prompt, on_chunk)
