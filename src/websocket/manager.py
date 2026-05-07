"""WebSocket 管理器 - 状态变更广播"""
from __future__ import annotations

import json
import logging
from typing import Any

from fastapi import WebSocket

logger = logging.getLogger(__name__)


class ConnectionManager:
    """管理 WebSocket 连接并广播消息"""

    def __init__(self) -> None:
        self._connections: list[WebSocket] = []

    async def connect(self, ws: WebSocket) -> None:
        await ws.accept()
        self._connections.append(ws)
        logger.debug("WebSocket 客户端已连接 (共 %d)", len(self._connections))

    def disconnect(self, ws: WebSocket) -> None:
        if ws in self._connections:
            self._connections.remove(ws)
        logger.debug("WebSocket 客户端已断开 (共 %d)", len(self._connections))

    async def broadcast(self, data: dict[str, Any]) -> None:
        """向所有客户端广播 JSON 消息"""
        message = json.dumps(data, ensure_ascii=False, default=str)
        disconnected: list[WebSocket] = []
        for ws in self._connections:
            try:
                await ws.send_text(message)
            except Exception:
                disconnected.append(ws)
        for ws in disconnected:
            self._connections.remove(ws)

    async def broadcast_stream(
        self,
        task_id: int,
        agent: str,
        chunk: str,
        phase: str = "reasoning",
    ) -> None:
        """广播代理流式推理 token"""
        await self.broadcast({
            "type": "agent_stream",
            "task_id": task_id,
            "agent": agent,
            "chunk": chunk,
            "phase": phase,
        })
