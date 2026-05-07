"""Provider 和 Model 的 Pydantic 数据模型"""
from __future__ import annotations

from pydantic import BaseModel


class ModelInfo(BaseModel):
    """单个模型信息"""
    id: str
    name: str
    owned_by: str = ""


class ProviderInfo(BaseModel):
    """供应商信息"""
    id: str
    name: str
    base_url: str
    api_format: str = "openai"  # "openai" or "anthropic"
    auth_header: str = "Authorization: Bearer {api_key}"
    models_endpoint: str = "/models"
    default_models: list[str] = []
