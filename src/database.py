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
        created_at=row.created_at,
        updated_at=row.updated_at,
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
        row.updated_at = datetime.now(timezone.utc)
        await session.commit()
        await session.refresh(row)
        return _row_to_task(row)


async def list_tasks() -> list[Task]:
    """列出所有任务"""
    async with get_session() as session:
        from sqlalchemy import select
        result = await session.execute(
            select(TaskRow).order_by(TaskRow.created_at.desc())
        )
        return [_row_to_task(row) for row in result.scalars().all()]


async def get_active_task() -> Optional[Task]:
    """获取当前活跃任务（严格串行：只返回队列中最前面的 QUEUED 或进行中的任务）"""
    async with get_session() as session:
        from sqlalchemy import select
        # 优先返回正在进行中的任务（不包含 TESTING/REPAIRING/DONE/FAILED）
        result = await session.execute(
            select(TaskRow).where(
                TaskRow.state.in_([
                    TaskState.QUEUED.value,
                    TaskState.PLANNING.value,
                    TaskState.BUILDING.value,
                    TaskState.DOCUMENTING.value,
                ])
            ).order_by(TaskRow.created_at.asc()).limit(1)
        )
        row = result.scalar_one_or_none()
        return _row_to_task(row) if row else None


async def get_next_version() -> str:
    """获取下一个版本号（v0.1, v0.2, ..., v0.9, v1.0, ...）"""
    async with get_session() as session:
        from sqlalchemy import select, func
        # 获取所有已完成任务的版本号
        result = await session.execute(
            select(TaskRow.version).where(
                TaskRow.state == TaskState.DONE.value
            ).order_by(TaskRow.id.desc())
        )
        versions = [row[0] for row in result.fetchall() if row[0]]

    if not versions:
        return "v0.1"

    # 解析最新版本号并递增
    latest = versions[0]
    try:
        parts = latest.lstrip('v').split('.')
        minor = int(parts[1]) if len(parts) > 1 else 0
        major = int(parts[0])
        minor += 1
        if minor >= 10:
            major += 1
            minor = 0
        return f"v{major}.{minor}"
    except (ValueError, IndexError):
        return "v0.1"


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


async def recover_stale_tasks() -> int:
    """启动时将 PLANNING/BUILDING/DOCUMENTING 状态的任务标记为 FAILED"""
    async with get_session() as session:
        from sqlalchemy import update
        result = await session.execute(
            update(TaskRow).where(
                TaskRow.state.in_([
                    TaskState.PLANNING.value,
                    TaskState.BUILDING.value,
                    TaskState.DOCUMENTING.value,
                ])
            ).values(
                state=TaskState.FAILED.value,
                error="服务重启，任务被中断",
                updated_at=datetime.now(timezone.utc),
            )
        )
        await session.commit()
        return result.rowcount
