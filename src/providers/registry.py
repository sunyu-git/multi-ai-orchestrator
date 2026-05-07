"""供应商注册表 - 预定义的 AI 服务商配置"""
from __future__ import annotations

from .models import ProviderInfo

PROVIDERS: dict[str, ProviderInfo] = {
    "openai": ProviderInfo(
        id="openai",
        name="OpenAI",
        base_url="https://api.openai.com/v1",
        api_format="openai",
        auth_header="Authorization: Bearer {api_key}",
        models_endpoint="/models",
        default_models=["gpt-4o", "gpt-4o-mini", "gpt-4.1", "gpt-4.1-mini", "o4-mini"],
    ),
    "deepseek": ProviderInfo(
        id="deepseek",
        name="DeepSeek",
        base_url="https://api.deepseek.com/v1",
        api_format="openai",
        default_models=["deepseek-chat", "deepseek-coder", "deepseek-reasoner", "deepseek-v3", "deepseek-r1"],
    ),
    "qwen": ProviderInfo(
        id="qwen",
        name="通义千问",
        base_url="https://dashscope.aliyuncs.com/compatible-mode/v1",
        api_format="openai",
        default_models=["qwen-max", "qwen-plus", "qwen-turbo", "qwen-long", "qwen-vl-max"],
    ),
    "glm": ProviderInfo(
        id="glm",
        name="智谱 GLM",
        base_url="https://open.bigmodel.cn/api/paas/v4",
        api_format="openai",
        default_models=["glm-4-plus", "glm-4", "glm-4-flash", "glm-4v-plus", "glm-4-long"],
    ),
    "moonshot": ProviderInfo(
        id="moonshot",
        name="月之暗面 Kimi",
        base_url="https://api.moonshot.cn/v1",
        api_format="openai",
        default_models=["moonshot-v1-128k", "moonshot-v1-32k", "moonshot-v1-8k", "moonshot-v1-auto", "kimi-latest"],
    ),
    "minimax": ProviderInfo(
        id="minimax",
        name="MiniMax",
        base_url="https://api.minimax.chat/v1",
        api_format="openai",
        default_models=["MiniMax-Text-01", "abab6.5s-chat", "abab6.5-chat", "abab6-chat", "abab5.5-chat"],
    ),
    "yi": ProviderInfo(
        id="yi",
        name="零一万物",
        base_url="https://api.lingyiwanwu.com/v1",
        api_format="openai",
        default_models=["yi-large", "yi-medium", "yi-spark", "yi-large-turbo", "yi-vision"],
    ),
    "openrouter": ProviderInfo(
        id="openrouter",
        name="OpenRouter",
        base_url="https://openrouter.ai/api/v1",
        api_format="openai",
        default_models=[
            "anthropic/claude-sonnet-4-6",
            "openai/gpt-4o",
            "google/gemini-pro-1.5",
            "meta-llama/llama-3.1-405b-instruct",
            "deepseek/deepseek-chat",
        ],
    ),
    "anthropic": ProviderInfo(
        id="anthropic",
        name="Anthropic",
        base_url="https://api.anthropic.com",
        api_format="anthropic",
        auth_header="x-api-key: {api_key}",
        models_endpoint="",  # Anthropic 没有 /models 端点
        default_models=[
            "claude-sonnet-4-6",
            "claude-opus-4-7",
            "claude-haiku-4-5",
            "claude-sonnet-4-5",
            "claude-3-haiku-20240307",
        ],
    ),
    "gemini": ProviderInfo(
        id="gemini",
        name="Google Gemini",
        base_url="https://generativelanguage.googleapis.com/v1beta",
        api_format="openai",
        default_models=["gemini-2.0-flash", "gemini-1.5-pro", "gemini-1.5-flash", "gemini-2.0-flash-lite", "gemini-pro"],
    ),
}


def list_providers() -> list[ProviderInfo]:
    """列出所有已注册的供应商"""
    return list(PROVIDERS.values())


def get_provider(provider_id: str) -> ProviderInfo | None:
    """根据 ID 获取供应商信息"""
    return PROVIDERS.get(provider_id)
