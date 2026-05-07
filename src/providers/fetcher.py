"""模型列表自动获取器"""
from __future__ import annotations

import logging
from typing import Any

import httpx

from .models import ModelInfo
from .registry import get_provider

logger = logging.getLogger(__name__)


async def fetch_models(provider_id: str, api_key: str) -> list[ModelInfo]:
    """从供应商 API 自动获取模型列表

    目前支持 OpenAI 兼容格式的 /v1/models 端点。
    Anthropic 没有公开的 models 端点，返回默认列表。
    """
    provider = get_provider(provider_id)
    if not provider:
        logger.warning("未知供应商: %s", provider_id)
        return []

    # Anthropic 没有 models 端点，返回默认列表
    if not provider.models_endpoint:
        return [
            ModelInfo(id=m, name=m, owned_by=provider.name)
            for m in provider.default_models
        ]

    url = f"{provider.base_url.rstrip('/')}{provider.models_endpoint}"
    headers: dict[str, str] = {}

    # 构建认证头
    if api_key and provider.auth_header:
        header_str = provider.auth_header.format(api_key=api_key)
        if ":" in header_str:
            key, val = header_str.split(":", 1)
            headers[key.strip()] = val.strip()

    try:
        async with httpx.AsyncClient(timeout=15) as client:
            resp = await client.get(url, headers=headers)
            resp.raise_for_status()
            data: dict[str, Any] = resp.json()

        models: list[ModelInfo] = []
        for item in data.get("data", []):
            model_id = item.get("id", "")
            if model_id:
                models.append(ModelInfo(
                    id=model_id,
                    name=model_id,
                    owned_by=item.get("owned_by", ""),
                ))

        # 按 ID 排序
        models.sort(key=lambda m: m.id)
        logger.info("从 %s 获取到 %d 个模型", provider.name, len(models))
        return models

    except Exception as e:
        logger.warning("从 %s 获取模型列表失败: %s", provider.name, str(e)[:200])
        # 回退到默认列表
        return [
            ModelInfo(id=m, name=m, owned_by=provider.name)
            for m in provider.default_models
        ]
