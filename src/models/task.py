"""任务数据模型"""
from __future__ import annotations

import enum
from datetime import datetime, timezone
from typing import Optional

from pydantic import BaseModel, Field


class TaskState(str, enum.Enum):
    """任务状态机"""
    QUEUED = "queued"
    PLANNING = "planning"
    BUILDING = "building"
    DONE = "done"
    FAILED = "failed"


class Task(BaseModel):
    """任务领域模型"""
    id: Optional[int] = None
    description: str
    state: TaskState = TaskState.QUEUED
    plan: Optional[str] = None
    output: Optional[str] = None
    error: Optional[str] = None
    retries: int = 0
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    updated_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))

    def transition(self, new_state: TaskState) -> None:
        """校验并执行状态转换"""
        allowed = _TRANSITIONS.get(self.state, set())
        if new_state not in allowed:
            raise ValueError(
                f"非法状态转换: {self.state.value} → {new_state.value}"
            )
        self.state = new_state
        self.updated_at = datetime.now(timezone.utc)


# 合法的状态转换表
_TRANSITIONS: dict[TaskState, set[TaskState]] = {
    TaskState.QUEUED: {TaskState.PLANNING},
    TaskState.PLANNING: {TaskState.BUILDING, TaskState.FAILED},
    TaskState.BUILDING: {TaskState.DONE, TaskState.FAILED},
    TaskState.DONE: set(),
    TaskState.FAILED: set(),
}
