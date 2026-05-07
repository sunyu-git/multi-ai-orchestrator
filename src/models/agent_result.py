"""代理执行结果模型"""
from __future__ import annotations

from pydantic import BaseModel


class AgentResult(BaseModel):
    """代理执行后返回的结构化结果"""
    success: bool
    output: str = ""
    error: str = ""
    duration_seconds: float = 0.0
