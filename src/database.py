"""SQLite 数据层 - SQLAlchemy + aiosqlite, WAL 模式"""
from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path
from typing import Optional

from sqlalchemy import Column, DateTime, Integer, String, Text, event, text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import DeclarativeBase

from .config import get_config
from .models.task import Task, TaskState


class Base(DeclarativeBase):
    pass


class TaskRow(Base):
    """任务表 ORM 映射"""
    __tablename__ = "tasks"

    id = Column(Integer, primary_key=True, autoincrement=True)
    description = Column(Text, nullable=False)
    state = Column(String(20), nullable=False, default=TaskState.QUEUED.value)
    plan = Column(Text, nullable=True)
    output = Column(Text, nullable=True)
    error = Column(Text, nullable=True)
    retries = Column(Integer, nullable=False, default=0)
    version = Column(String(20), nullable=False, default="v0.1")
    conversation_id = Column(String(100), nullable=True)
    test_notes = Column(Text, nullable=True)
    is_priority = Column(Integer, nullable=False, default=0)  # 0=普通, 1=优先
    is_deleted = Column(Integer, nullable=False, default=0)  # 0=正常, 1=已删除(回收站)
    resume_state = Column(String(20), nullable=True)  # 暂停前的状态
    stage_started_at = Column(DateTime, nullable=True)  # 当前阶段开始时间（ETA计算）
    created_at = Column(DateTime, nullable=False, default=lambda: datetime.now(timezone.utc))
    updated_at = Column(DateTime, nullable=False, default=lambda: datetime.now(timezone.utc))


_engine = None
_session_factory: Optional[async_sessionmaker[AsyncSession]] = None


async def init_db() -> None:
    """初始化数据库引擎和表结构"""
    global _engine, _session_factory
    cfg = get_config().database
    db_path = Path(cfg.path)
    db_path.parent.mkdir(parents=True, exist_ok=True)

    url = f"sqlite+aiosqlite:///{db_path}"
    _engine = create_async_engine(url, echo=False)

    # WAL 模式：通过连接事件设置
    @event.listens_for(_engine.sync_engine, "connect")
    def _set_wal(dbapi_conn, connection_record):
        cursor = dbapi_conn.cursor()
        cursor.execute("PRAGMA journal_mode=WAL")
        cursor.execute("PRAGMA busy_timeout=5000")
        cursor.close()

    async with _engine.begin() as conn:
        # 创建表（如果不存在）
        await conn.run_sync(Base.metadata.create_all)
        # 迁移：为旧表添加新列
        await _migrate_columns(conn)

    _session_factory = async_sessionmaker(_engine, expire_on_commit=False)


async def _migrate_columns(conn) -> None:
    """数据库迁移：为旧表添加新列"""
    # 检查并添加 version 列
    try:
        await conn.execute(text("ALTER TABLE tasks ADD COLUMN version VARCHAR(20) DEFAULT 'v0.1'"))
    except Exception:
        pass  # 列已存在

    # 检查并添加 conversation_id 列
    try:
        await conn.execute(text("ALTER TABLE tasks ADD COLUMN conversation_id VARCHAR(100)"))
    except Exception:
        pass

    # 检查并添加 test_notes 列
    try:
        await conn.execute(text("ALTER TABLE tasks ADD COLUMN test_notes TEXT"))
    except Exception:
        pass

    # 检查并添加 is_priority 列
    try:
        await conn.execute(text("ALTER TABLE tasks ADD COLUMN is_priority INTEGER DEFAULT 0"))
    except Exception:
        pass

    # 检查并添加 is_deleted 列
    try:
        await conn.execute(text("ALTER TABLE tasks ADD COLUMN is_deleted INTEGER DEFAULT 0"))
    except Exception:
        pass

    # 检查并添加 resume_state 列
    try:
        await conn.execute(text("ALTER TABLE tasks ADD COLUMN resume_state VARCHAR(20)"))
    except Exception:
        pass

    # 检查并添加 stage_started_at 列
    try:
        await conn.execute(text("ALTER TABLE tasks ADD COLUMN stage_started_at TIMESTAMP"))
    except Exception:
        pass


def get_session() -> AsyncSession:
    """获取数据库会话"""
    if _session_factory is None:
        raise RuntimeError("数据库未初始化，请先调用 init_db()")
    return _session_factory()


async def close_db() -> None:
    """关闭数据库引擎"""
    global _engine, _session_factory
    if _engine:
        await _engine.dispose()
        _engine = None
        _session_factory = None


def _ensure_utc(dt: datetime | None) -> datetime | None:
    """SQLite 不保存时区信息，读回时补上 UTC 标记，确保前端能正确解析"""
    if dt is not None and dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt


def _row_to_task(row: TaskRow) -> Task:
    """ORM 行 → 领域模型"""
    return Task(
        id=row.id,
        description=row.description,
        state=TaskState(row.state),
        plan=row.plan,
        output=row.output,
        error=row.error,
        retries=row.retries,
        version=row.version or "v0.1",
        conversation_id=row.conversation_id,
        test_notes=row.test_notes,
        is_priority=bool(row.is_priority),
        is_deleted=bool(row.is_deleted),
        resume_state=TaskState(row.resume_state) if row.resume_state else None,
        stage_started_at=_ensure_utc(row.stage_started_at) if row.stage_started_at else None,
        created_at=_ensure_utc(row.created_at),
        updated_at=_ensure_utc(row.updated_at),
    )


# ── CRUD 操作 ──


async def create_task(description: str) -> Task:
    """创建新任务"""
    async with get_session() as session:
        row = TaskRow(description=description)
        session.add(row)
        await session.commit()
        await session.refresh(row)
        return _row_to_task(row)


async def get_task(task_id: int) -> Optional[Task]:
    """按 ID 获取任务"""
    async with get_session() as session:
        row = await session.get(TaskRow, task_id)
        return _row_to_task(row) if row else None


async def update_task(task: Task) -> Task:
    """更新任务"""
    async with get_session() as session:
        row = await session.get(TaskRow, task.id)
        if not row:
            raise ValueError(f"任务不存在: {task.id}")
        row.state = task.state.value
        row.plan = task.plan
        row.output = task.output
        row.error = task.error
        row.retries = task.retries
        row.version = task.version
        row.conversation_id = task.conversation_id
        row.test_notes = task.test_notes
        row.is_priority = int(task.is_priority)
        row.is_deleted = int(task.is_deleted)
        row.resume_state = task.resume_state.value if task.resume_state else None
        row.stage_started_at = task.stage_started_at
        row.updated_at = datetime.now(timezone.utc)
        await session.commit()
        await session.refresh(row)
        return _row_to_task(row)


async def list_tasks() -> list[Task]:
    """列出所有未删除的任务"""
    async with get_session() as session:
        from sqlalchemy import select
        result = await session.execute(
            select(TaskRow).where(TaskRow.is_deleted == 0).order_by(TaskRow.created_at.desc())
        )
        return [_row_to_task(row) for row in result.scalars().all()]


async def list_deleted_tasks() -> list[Task]:
    """列出回收站中的任务"""
    async with get_session() as session:
        from sqlalchemy import select
        result = await session.execute(
            select(TaskRow).where(TaskRow.is_deleted == 1).order_by(TaskRow.updated_at.desc())
        )
        return [_row_to_task(row) for row in result.scalars().all()]


async def get_active_task() -> Optional[Task]:
    """获取当前活跃任务（严格串行：优先级任务优先，同级 FIFO）"""
    async with get_session() as session:
        from sqlalchemy import select
        result = await session.execute(
            select(TaskRow).where(
                TaskRow.state.in_([
                    TaskState.QUEUED.value,
                    TaskState.PLANNING.value,
                    TaskState.BUILDING.value,
                    TaskState.DOCUMENTING.value,
                ])
            ).order_by(
                TaskRow.is_priority.desc(),  # 优先级任务排前面
                TaskRow.created_at.asc(),     # 同级按创建时间 FIFO
            ).limit(1)
        )
        row = result.scalar_one_or_none()
        return _row_to_task(row) if row else None


async def get_confirming_task() -> Optional[Task]:
    """获取处于「需求待确认」状态的任务"""
    async with get_session() as session:
        from sqlalchemy import select
        result = await session.execute(
            select(TaskRow).where(
                TaskRow.state == TaskState.CONFIRMING.value
            ).order_by(TaskRow.created_at.asc()).limit(1)
        )
        row = result.scalar_one_or_none()
        return _row_to_task(row) if row else None


async def get_next_version(task_id: int) -> str:
    """获取指定任务的下一个版本号（按任务独立递增）"""
    task = await get_task(task_id)
    if not task:
        return "v0.1"
    return Task.increment_version(task.version)


async def check_duplicate(description: str) -> Optional[Task]:
    """检查是否有相似描述的任务（简单字符串匹配）"""
    async with get_session() as session:
        from sqlalchemy import select
        # 获取所有非终态任务
        result = await session.execute(
            select(TaskRow).where(
                TaskRow.state.in_([
                    TaskState.QUEUED.value,
                    TaskState.PLANNING.value,
                    TaskState.BUILDING.value,
                    TaskState.DOCUMENTING.value,
                    TaskState.TESTING.value,
                    TaskState.REPAIRING.value,
                ])
            ).order_by(TaskRow.created_at.desc()).limit(20)
        )
        rows = result.scalars().all()
        desc_lower = description.lower().strip()
        for row in rows:
            existing = row.description.lower().strip()
            # 简单相似度：完全匹配或包含关系
            if desc_lower == existing or desc_lower in existing or existing in desc_lower:
                return _row_to_task(row)
    return None


async def recover_stale_tasks() -> list[Task]:
    """启动时恢复中断的任务：保持原状态，让引擎自动续跑"""
    async with get_session() as session:
        from sqlalchemy import select
        result = await session.execute(
            select(TaskRow).where(
                TaskRow.state.in_([
                    TaskState.PLANNING.value,
                    TaskState.CONFIRMING.value,
                    TaskState.BUILDING.value,
                    TaskState.DOCUMENTING.value,
                ])
            )
        )
        rows = result.scalars().all()
        tasks = [_row_to_task(row) for row in rows]
        return tasks
