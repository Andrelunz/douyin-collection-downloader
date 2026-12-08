"""界面与服务端共用的配置：路径、下载参数、设置读写。

一处定义，别在 server.py 和前端里各存一份默认值。
"""

from __future__ import annotations

import json
from pathlib import Path

from douyin_collection_downloader import OUTPUT_BASE, PROFILE_DIR, STATE_PATH  # noqa: F401

DATA_DIR = STATE_PATH.parent
COLLECTIONS_CACHE = DATA_DIR / "collections.json"
SETTINGS_PATH = DATA_DIR / "gui_settings.json"
# 作品收藏：单独一个小文件，和下载状态库分开
FAVORITES_PATH = DATA_DIR / "favorites.json"
# 下载时把「刚下完的视频」写进这里，Electron 主进程边下边抽首帧缓存
THUMB_QUEUE_DIR = DATA_DIR / "thumb_queue"

# 拉取条数滑杆
LIMIT_MAX = 5000
LIMIT_STEP = 50

# 小于这个字节数的文件当作下载失败
MINIMUM_BYTES = 1024

# 自动模式下，最近连续这么多个作品都下载过就认为翻到底了（两页 = 36）
KNOWN_STREAK = 36

THEMES = ("light", "dark")

SETTINGS_DEFAULTS = {
    "workers": 3,
    "retries": 3,
    "limit": 100,
    "auto": True,
    "reorg": True,
    "dry_run": False,
    "warm_thumbs": True,
    "last_collection": "",
    "theme": "light",
    "log_open": True,
}


def read_settings() -> dict:
    """记住上次用过的并发/重试/条数/主题等选项，坏值一律回落到默认。"""
    settings = dict(SETTINGS_DEFAULTS)
    try:
        raw = json.loads(SETTINGS_PATH.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return settings
    if not isinstance(raw, dict):
        return settings
    for key, default in SETTINGS_DEFAULTS.items():
        value = raw.get(key)
        if isinstance(default, bool):
            settings[key] = value if isinstance(value, bool) else default
        elif isinstance(default, int):
            settings[key] = value if isinstance(value, int) else default
        else:
            settings[key] = value if isinstance(value, str) else default
    if settings["workers"] not in range(1, 7):
        settings["workers"] = SETTINGS_DEFAULTS["workers"]
    if settings["retries"] not in range(1, 11):
        settings["retries"] = SETTINGS_DEFAULTS["retries"]
    if not 0 <= settings["limit"] <= LIMIT_MAX:
        settings["limit"] = SETTINGS_DEFAULTS["limit"]
    if settings["theme"] not in THEMES:
        settings["theme"] = SETTINGS_DEFAULTS["theme"]
    return settings


def write_settings(settings: dict) -> None:
    try:
        SETTINGS_PATH.parent.mkdir(parents=True, exist_ok=True)
        SETTINGS_PATH.write_text(
            json.dumps(settings, ensure_ascii=False, indent=1), encoding="utf-8"
        )
    except OSError:
        pass  # 记不住设置不影响下载


def read_collection_cache() -> list[dict]:
    """上次读取到的收藏夹列表，让界面在没联网时也能查看本地作品。"""
    try:
        raw = json.loads(COLLECTIONS_CACHE.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return []
    if not isinstance(raw, list):
        return []
    return [
        {
            "id": str(item["id"]),
            "name": str(item.get("name") or "未命名"),
            "count": int(item.get("count") or 0),
        }
        for item in raw
        if isinstance(item, dict) and item.get("id")
    ]


def write_collection_cache(collections) -> None:
    try:
        COLLECTIONS_CACHE.parent.mkdir(parents=True, exist_ok=True)
        COLLECTIONS_CACHE.write_text(
            json.dumps(list(collections), ensure_ascii=False, indent=1), encoding="utf-8"
        )
    except OSError:
        pass  # 缓存只是方便，写不进去不影响下载
