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
    CONFIRMING = "confirming"  # 需求待确认：规划代理需要用户补充信息
    BUILDING = "building"
    TESTING = "testing"       # 用户验证（在文档撰写之前）
    DOCUMENTING = "documenting"
    REPAIRING = "repairing"
    PAUSED = "paused"         # 用户暂停（非终态）
    DONE = "done"
    FAILED = "failed"
    STOPPED = "stopped"       # 用户终止（终态）


class Task(BaseModel):
    """任务领域模型"""
    id: Optional[int] = None
    description: str
    state: TaskState = TaskState.QUEUED
    plan: Optional[str] = None
    output: Optional[str] = None
    error: Optional[str] = None
    retries: int = 0
    version: str = "v0.1"
    conversation_id: Optional[str] = None
    test_notes: Optional[str] = None
    is_priority: bool = False
    is_deleted: bool = False  # 逻辑删除标记
    resume_state: Optional[TaskState] = None  # 暂停前的状态，恢复时使用
    stage_started_at: Optional[datetime] = None  # 当前阶段开始时间，用于ETA计算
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

    def generate_conversation_id(self, agent_name: str) -> str:
        """生成对话ID，格式: task_{id}_{agent}"""
        return f"task_{self.id}_{agent_name}"

    @staticmethod
    def increment_version(current: str) -> str:
        """版本号递增：v0.1 → v0.2 → ... → v0.9 → v1.0"""
        try:
            parts = current.lstrip("v").split(".")
            major = int(parts[0])
            minor = int(parts[1]) if len(parts) > 1 else 0
            minor += 1
            if minor >= 10:
                major += 1
                minor = 0
            return f"v{major}.{minor}"
        except (ValueError, IndexError):
            return "v0.1"


# 合法的状态转换表
_TRANSITIONS: dict[TaskState, set[TaskState]] = {
    TaskState.QUEUED:       {TaskState.PLANNING, TaskState.STOPPED},
    TaskState.PLANNING:     {TaskState.CONFIRMING, TaskState.BUILDING, TaskState.FAILED, TaskState.PAUSED, TaskState.STOPPED},
    TaskState.CONFIRMING:   {TaskState.PLANNING, TaskState.BUILDING, TaskState.FAILED, TaskState.STOPPED},
    TaskState.BUILDING:     {TaskState.TESTING, TaskState.FAILED, TaskState.PAUSED, TaskState.STOPPED},
    TaskState.TESTING:      {TaskState.DOCUMENTING, TaskState.REPAIRING, TaskState.STOPPED},
    TaskState.DOCUMENTING:  {TaskState.DONE, TaskState.FAILED, TaskState.PAUSED, TaskState.STOPPED},
    TaskState.REPAIRING:    {TaskState.PLANNING, TaskState.FAILED, TaskState.STOPPED},
    TaskState.PAUSED:       {TaskState.PLANNING, TaskState.BUILDING, TaskState.DOCUMENTING, TaskState.STOPPED},
    TaskState.DONE:         set(),
    TaskState.FAILED:       set(),
    TaskState.STOPPED:      set(),
}
