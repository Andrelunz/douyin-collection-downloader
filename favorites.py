"""作品收藏：独立的小 JSON 文件，和下载状态库分开，清库不会影响收藏。"""

from __future__ import annotations

import json
import os
import threading
from pathlib import Path

from app_settings import FAVORITES_PATH

_LOCK = threading.Lock()


def _load(path: Path) -> set[str]:
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return set()
    values = data.get("work_ids") if isinstance(data, dict) else data
    if not isinstance(values, list):
        return set()
    return {str(value) for value in values if value}


def _write(path: Path, ids: set[str]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    payload = json.dumps({"work_ids": sorted(ids)}, ensure_ascii=False)
    temp = path.with_name(path.name + ".tmp")
    temp.write_text(payload, encoding="utf-8")
    os.replace(temp, path)


def load(path: Path | None = None) -> set[str]:
    target = Path(path) if path else FAVORITES_PATH
    with _LOCK:
        return _load(target)


def set_favorite(work_id: str, favorite: bool, path: Path | None = None) -> set[str]:
    target = Path(path) if path else FAVORITES_PATH
    key = (work_id or "").strip()
    if not key:
        raise ValueError("缺少 work_id")
    with _LOCK:
        ids = _load(target)
        if favorite:
            ids.add(key)
        else:
            ids.discard(key)
        _write(target, ids)
        return ids