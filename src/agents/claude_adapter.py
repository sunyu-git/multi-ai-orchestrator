"""Claude 适配器 - 通过 subprocess 管道调用 claude --print"""
from __future__ import annotations

import asyncio
import logging
import re
import time

from ..config import AgentConfig
from ..models.agent_result import AgentResult
from .base import BaseAgent

logger = logging.getLogger(__name__)

_ANSI_RE = re.compile(r"\x1b\[[0-9;]*[a-zA-Z]")


def _strip_ansi(text: str) -> str:
    """去除 ANSI 转义序列"""
    return _ANSI_RE.sub("", text).strip()


class ClaudeAdapter(BaseAgent):
    """Claude Code CLI 适配器"""

    name = "claude"

    def __init__(self, config: AgentConfig | None = None) -> None:
        from ..config import AgentConfig as _AC
        self.config = config or _AC(path="claude", timeout=300, prompt_template="")
        self.timeout = self.config.timeout

    async def run(self, prompt: str, on_chunk=None) -> AgentResult:
        start = time.monotonic()
        try:
            proc = await asyncio.create_subprocess_exec(
                self.config.path,
                "--print",
                stdin=asyncio.subprocess.PIPE,
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.PIPE,
            )
            stdout, stderr = await asyncio.wait_for(
                proc.communicate(input=prompt.encode("utf-8")),
                timeout=self.timeout,
            )
            duration = time.monotonic() - start
            raw_output = stdout.decode("utf-8", errors="replace")
            clean_output = _strip_ansi(raw_output)

            if proc.returncode != 0:
                err_msg = stderr.decode("utf-8", errors="replace").strip()
                logger.error(
                    "退出码 %d: %s", proc.returncode, err_msg[:200],
                    extra={"task_id": "-", "agent": "claude"},
                )
                return AgentResult(
                    success=False,
                    output=clean_output,
                    error=err_msg or f"退出码 {proc.returncode}",
                    duration_seconds=duration,
                )

            if not clean_output:
                return AgentResult(
                    success=False,
                    error="claude 返回空输出",
                    duration_seconds=duration,
                )

            return AgentResult(
                success=True,
                output=clean_output,
                duration_seconds=duration,
            )

        except asyncio.TimeoutError:
            duration = time.monotonic() - start
            logger.error("超时 (%ds)", self.timeout, extra={"task_id": "-", "agent": "claude"})
            proc.kill()
            return AgentResult(
                success=False,
                error=f"超时 ({self.timeout}s)",
                duration_seconds=duration,
            )
        except FileNotFoundError:
            return AgentResult(
                success=False,
                error=f"找不到命令: {self.config.path}",
                duration_seconds=time.monotonic() - start,
            )
        except Exception as e:
            return AgentResult(
                success=False,
                error=str(e),
                duration_seconds=time.monotonic() - start,
            )
