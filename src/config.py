"""配置加载模块"""
from __future__ import annotations

from pathlib import Path
from typing import Any

import yaml
from pydantic import BaseModel, Field


class AgentConfig(BaseModel):
    """单个代理的配置"""
    path: str = ""
    timeout: int = 300
    prompt_template: str = ""
    api_key: str = ""
    model: str = ""
    base_url: str = ""
    provider: str = ""
    provider_type: str = "api"  # "api" or "subprocess"


class OrchestratorConfig(BaseModel):
    """编排器配置"""
    max_retries: int = 2
    poll_interval: float = 1.0


class DatabaseConfig(BaseModel):
    """数据库配置"""
    path: str = "./data/orchestrator.db"


class ServerConfig(BaseModel):
    """服务器配置"""
    host: str = "127.0.0.1"
    port: int = 8000


class LoggingConfig(BaseModel):
    """日志配置"""
    level: str = "INFO"
    format: str = "structured"


class AppConfig(BaseModel):
    """应用全局配置"""
    agents: dict[str, AgentConfig] = Field(default_factory=dict)
    orchestrator: OrchestratorConfig = Field(default_factory=OrchestratorConfig)
    database: DatabaseConfig = Field(default_factory=DatabaseConfig)
    server: ServerConfig = Field(default_factory=ServerConfig)
    logging: LoggingConfig = Field(default_factory=LoggingConfig)
    projects_root: str = "./data/projects"  # 本地项目文件根目录


_CONFIG: AppConfig | None = None
_CONFIG_PATH: str = "config.yaml"


def load_config(path: str | Path = "config.yaml") -> AppConfig:
    """加载并缓存配置"""
    global _CONFIG, _CONFIG_PATH
    _CONFIG_PATH = str(path)
    if _CONFIG is not None:
        return _CONFIG
    p = Path(path)
    if not p.exists():
        _CONFIG = AppConfig()
        return _CONFIG
    with open(p, encoding="utf-8") as f:
        raw: dict[str, Any] = yaml.safe_load(f) or {}
    _CONFIG = AppConfig(**raw)
    return _CONFIG


def get_config() -> AppConfig:
    """获取已加载的配置（必须先调用 load_config）"""
    if _CONFIG is None:
        return load_config()
    return _CONFIG


def reload_config() -> AppConfig:
    """从磁盘重新加载配置"""
    global _CONFIG
    _CONFIG = None
    return load_config(_CONFIG_PATH)


def save_config(config: AppConfig) -> None:
    """将配置写回 config.yaml 并更新缓存"""
    global _CONFIG
    p = Path(_CONFIG_PATH)
    data = config.model_dump(exclude_none=True)
    with open(p, "w", encoding="utf-8") as f:
        yaml.dump(data, f, allow_unicode=True, default_flow_style=False, sort_keys=False)
    _CONFIG = config


def get_config_path() -> str:
    """返回当前配置文件的路径"""
    return _CONFIG_PATH
