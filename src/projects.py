"""项目文件管理 - 任务文件落地、README 生成、上下文归档"""
from __future__ import annotations

import re
from pathlib import Path

from .config import get_config


def _sanitize_name(name: str) -> str:
    """清理文件名中的特殊字符"""
    name = re.sub(r'[^\w一-鿿\-]', '_', name)
    return re.sub(r'_+', '_', name).strip('_')[:30]


def get_task_dir(task_id: int, description: str = "") -> Path:
    """获取任务的项目目录路径: projects_root/task_{id}_{简称}"""
    cfg = get_config()
    root = Path(cfg.projects_root)
    short_name = _sanitize_name(description) if description else ""
    folder = f"task_{task_id}_{short_name}" if short_name else f"task_{task_id}"
    return root / folder


def ensure_task_dir(task_id: int, description: str = "") -> Path:
    """确保任务目录存在并返回路径"""
    path = get_task_dir(task_id, description)
    path.mkdir(parents=True, exist_ok=True)
    return path


def save_task_file(task_id: int, description: str, filename: str, content: str) -> Path:
    """保存文件到任务目录"""
    task_dir = ensure_task_dir(task_id, description)
    filepath = task_dir / filename
    filepath.write_text(content, encoding="utf-8")
    return filepath


def save_code_output(task_id: int, description: str, output: str) -> list[Path]:
    """从构建输出中提取并保存代码文件"""
    saved = []
    # 尝试从 markdown 代码块中提取文件
    blocks = re.findall(r'```(\w+)?\n(.*?)```', output, re.DOTALL)
    if blocks:
        ext_map = {
            'python': '.py', 'py': '.py', 'javascript': '.js', 'js': '.js',
            'typescript': '.ts', 'ts': '.ts', 'html': '.html', 'css': '.css',
            'json': '.json', 'bash': '.sh', 'sh': '.sh', 'sql': '.sql',
            'java': '.java', 'go': '.go', 'rust': '.rs', 'cpp': '.cpp',
            'c': '.c', 'ruby': '.rb', 'php': '.php', 'yaml': '.yml',
            'yml': '.yml', 'markdown': '.md', 'md': '.md',
        }
        for i, (lang, code) in enumerate(blocks):
            code = code.strip()
            if not code:
                continue
            ext = ext_map.get(lang.lower(), '.txt')
            filename = f"code_{i + 1}{ext}"
            saved.append(save_task_file(task_id, description, filename, code))

    # 保存完整构建输出
    save_task_file(task_id, description, "building_output.md", output)
    return saved


def generate_readme(task_id: int, description: str, plan: str, output: str, version: str) -> Path:
    """生成 README.md"""
    content = f"""# 任务 #{task_id}: {description}

## 版本信息

- 版本: {version}
- 全局任务 ID: #{task_id}

## 功能说明

{description}

## 技术方案

{plan or '暂无'}

## 构建输出

{output[:2000] if output else '暂无'}

## 运行方式

请参考 `building_output.md` 中的详细输出内容。

## 文件结构

- `README.md` - 本文件
- `building_output.md` - 构建代理完整输出
- `planning.md` - 规划代理输出
- `code_*.*` - 提取的代码文件
"""
    return save_task_file(task_id, description, "README.md", content)


def save_context_archive(task_id: int, description: str, agent: str, content: str) -> Path:
    """归档代理的上下文对话记录"""
    filename = f"context_{agent}.md"
    return save_task_file(task_id, description, filename, content)


def list_task_files(task_id: int, description: str = "") -> list[dict]:
    """列出任务目录下的所有文件"""
    task_dir = get_task_dir(task_id, description)
    if not task_dir.exists():
        return []
    files = []
    for f in sorted(task_dir.iterdir()):
        if f.is_file():
            files.append({
                "name": f.name,
                "path": str(f),
                "size": f.stat().st_size,
            })
    return files
