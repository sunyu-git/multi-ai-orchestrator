"""Codex 适配器 - 回退到 OpenAI Python SDK"""
from __future__ import annotations

import logging
import os
import time

from ..config import AgentConfig
from ..models.agent_result import AgentResult
from .base import BaseAgent

logger = logging.getLogger(__name__)

# 默认模型（可通过环境变量 OPENAI_MODEL 覆盖）
DEFAULT_MODEL = "o4-mini"


class CodexAdapter(BaseAgent):
    """Codex 适配器 - 使用 OpenAI SDK 作为 CLI 回退方案"""

    name = "codex"

    def __init__(self, config: AgentConfig) -> None:
        self.config = config
        self.timeout = config.timeout
        self.model = os.environ.get("OPENAI_MODEL", DEFAULT_MODEL)

    async def run(self, prompt: str) -> AgentResult:
        try:
            from openai import AsyncOpenAI
        except ImportError:
            return AgentResult(
                success=False,
                error="openai 包未安装，请运行: pip install openai",
            )

        start = time.monotonic()
        client = AsyncOpenAI(timeout=self.timeout)

        try:
            response = await client.responses.create(
                model=self.model,
                input=prompt,
                instructions="你是一个代码实现代理。根据计划编写完整、可运行的代码。",
            )
            duration = time.monotonic() - start

            # 提取输出文本
            output_text = ""
            for item in response.output:
                if hasattr(item, "content") and item.content:
                    for block in item.content:
                        if hasattr(block, "text"):
                            output_text += block.text

            if not output_text.strip():
                return AgentResult(
                    success=False,
                    error="OpenAI 返回空输出",
                    duration_seconds=duration,
                )

            return AgentResult(
                success=True,
                output=output_text.strip(),
                duration_seconds=duration,
            )

        except Exception as e:
            duration = time.monotonic() - start
            logger.error("codex 调用失败: %s", str(e)[:200])
            return AgentResult(
                success=False,
                error=str(e)[:500],
                duration_seconds=duration,
            )
