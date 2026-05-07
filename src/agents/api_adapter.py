"""通用 API 适配器 - 支持 OpenAI 兼容格式和 Anthropic 原生格式"""
from __future__ import annotations

import asyncio
import logging
import time
from typing import Awaitable, Callable

from ..config import AgentConfig
from ..models.agent_result import AgentResult
from ..providers.registry import get_provider
from .base import BaseAgent, StreamCallback

logger = logging.getLogger(__name__)


class APIAdapter(BaseAgent):
    """通用 API 代理，支持 OpenAI 兼容和 Anthropic 格式，带流式输出"""

    def __init__(self, config: AgentConfig, name: str = "api") -> None:
        self.config = config
        self.name = name
        self._provider = get_provider(config.provider) if config.provider else None
        # 如果 config.base_url 为空，使用 provider registry 的默认 base_url
        if not self.config.base_url and self._provider:
            self.config.base_url = self._provider.base_url

    @property
    def api_format(self) -> str:
        """判断使用哪种 API 格式"""
        if self._provider:
            return self._provider.api_format
        # 默认猜测：如果 base_url 包含 anthropic，用 anthropic 格式
        if "anthropic" in (self.config.base_url or "").lower():
            return "anthropic"
        return "openai"

    async def run(
        self,
        prompt: str,
        on_chunk: StreamCallback | None = None,
    ) -> AgentResult:
        if self.api_format == "anthropic":
            return await self._call_anthropic(prompt, on_chunk)
        return await self._call_openai_compatible(prompt, on_chunk)

    async def _call_openai_compatible(
        self,
        prompt: str,
        on_chunk: StreamCallback | None = None,
    ) -> AgentResult:
        try:
            from openai import AsyncOpenAI
        except ImportError:
            return AgentResult(
                success=False,
                error="openai 包未安装，请运行: pip install openai",
            )

        start = time.monotonic()
        try:
            client = AsyncOpenAI(
                api_key=self.config.api_key or None,
                base_url=self.config.base_url or None,
                timeout=self.config.timeout,
            )

            async def _stream_call():
                stream = await client.chat.completions.create(
                    model=self.config.model,
                    messages=[{"role": "user", "content": prompt}],
                    stream=True,
                )
                text = ""
                async for chunk in stream:
                    delta = ""
                    if chunk.choices and chunk.choices[0].delta:
                        delta = chunk.choices[0].delta.content or ""
                    text += delta
                    if on_chunk and delta:
                        await on_chunk(delta)
                return text

            # 总超时保护：防止流式读取无限等待
            full_text = await asyncio.wait_for(
                _stream_call(), timeout=self.config.timeout
            )

            duration = time.monotonic() - start
            if not full_text.strip():
                return AgentResult(
                    success=False,
                    error="API 返回空输出",
                    duration_seconds=duration,
                )

            return AgentResult(
                success=True,
                output=full_text.strip(),
                duration_seconds=duration,
            )

        except asyncio.TimeoutError:
            duration = time.monotonic() - start
            logger.error(
                "OpenAI 兼容 API 调用超时 (%ds)",
                self.config.timeout,
                extra={"task_id": "-", "agent": self.name},
            )
            return AgentResult(
                success=False,
                error=f"API 调用超时 ({self.config.timeout}s)",
                duration_seconds=duration,
            )
        except Exception as e:
            duration = time.monotonic() - start
            logger.error(
                "OpenAI 兼容 API 调用失败: %s",
                str(e)[:200],
                extra={"task_id": "-", "agent": self.name},
            )
            return AgentResult(
                success=False,
                error=str(e)[:500],
                duration_seconds=duration,
            )

    async def _call_anthropic(
        self,
        prompt: str,
        on_chunk: StreamCallback | None = None,
    ) -> AgentResult:
        try:
            import anthropic
        except ImportError:
            return AgentResult(
                success=False,
                error="anthropic 包未安装，请运行: pip install anthropic",
            )

        start = time.monotonic()
        try:
            client = anthropic.AsyncAnthropic(api_key=self.config.api_key)

            async def _stream_call():
                text = ""
                async with client.messages.stream(
                    model=self.config.model,
                    max_tokens=4096,
                    messages=[{"role": "user", "content": prompt}],
                ) as stream:
                    async for chunk in stream.text_stream:
                        text += chunk
                        if on_chunk:
                            await on_chunk(chunk)
                return text

            # 总超时保护：防止流式读取无限等待
            full_text = await asyncio.wait_for(
                _stream_call(), timeout=self.config.timeout
            )

            duration = time.monotonic() - start
            if not full_text.strip():
                return AgentResult(
                    success=False,
                    error="Anthropic 返回空输出",
                    duration_seconds=duration,
                )

            return AgentResult(
                success=True,
                output=full_text.strip(),
                duration_seconds=duration,
            )

        except asyncio.TimeoutError:
            duration = time.monotonic() - start
            logger.error(
                "Anthropic API 调用超时 (%ds)",
                self.config.timeout,
                extra={"task_id": "-", "agent": self.name},
            )
            return AgentResult(
                success=False,
                error=f"API 调用超时 ({self.config.timeout}s)",
                duration_seconds=duration,
            )
        except Exception as e:
            duration = time.monotonic() - start
            logger.error(
                "Anthropic API 调用失败: %s",
                str(e)[:200],
                extra={"task_id": "-", "agent": self.name},
            )
            return AgentResult(
                success=False,
                error=str(e)[:500],
                duration_seconds=duration,
            )
