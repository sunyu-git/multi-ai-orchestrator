"""技术写作者适配器 - 生成文档、日志、使用手册等"""
from __future__ import annotations

import logging
import os

from ..config import AgentConfig
from ..models.agent_result import AgentResult
from .api_adapter import APIAdapter
from .base import BaseAgent, StreamCallback

logger = logging.getLogger(__name__)

DEFAULT_PROMPT_TEMPLATE = """你是一个技术写作者。根据以下构建输出，生成清晰、结构化的文档。

要求：
- 如果构建输出包含代码，生成 API 文档和使用说明
- 如果是功能变更，生成 CHANGELOG 条目
- 如果是错误修复，生成问题描述和修复说明
- 使用 Markdown 格式
- 包含代码示例（如果适用）

构建输出：
{output}

请生成文档："""


class TechWriterAdapter(BaseAgent):
    """技术写作者适配器 - 使用 APIAdapter 生成文档"""

    name = "writer"

    def __init__(self, config: AgentConfig | None = None) -> None:
        from ..config import AgentConfig as _AC
        self.config = config or _AC(
            path="",
            timeout=300,
            prompt_template=DEFAULT_PROMPT_TEMPLATE,
        )
        # 如果没有指定 provider，默认使用 openai
        if not self.config.provider:
            self.config.provider = "openai"
        # 环境变量回退
        if not self.config.api_key:
            self.config.api_key = os.environ.get("OPENAI_API_KEY", "")
        if not self.config.model:
            self.config.model = os.environ.get("WRITER_MODEL", "gpt-4o-mini")
        # 创建内部 APIAdapter
        self._adapter = APIAdapter(self.config, name="writer")

    async def run(
        self,
        prompt: str,
        on_chunk: StreamCallback | None = None,
    ) -> AgentResult:
        return await self._adapter.run(prompt, on_chunk)
