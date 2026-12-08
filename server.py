"""本地 HTTP 接口：给 Electron/React 界面用的后端。

启动：
    .venv\\Scripts\\python.exe server.py --port 8765
    .venv\\Scripts\\python.exe server.py --port 0     # 随机端口，把实际端口打印成 JSON 行

Electron 主进程会拉起它、读走端口，再打开窗口；开发时用 Vite（前端 fetch 这些接口）。
业务逻辑全部复用现成模块：douyin_api 读收藏夹、run_downloads 下载、reorganizer 归类。
"""

from __future__ import annotations

import argparse
import json
import mimetypes
import os
import shutil
import subprocess
import sys
import threading
import time
import traceback
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

from app_settings import (
    COLLECTIONS_CACHE,
    KNOWN_STREAK,
    LIMIT_MAX,
    LIMIT_STEP,
    MINIMUM_BYTES,
    OUTPUT_BASE,
    PROFILE_DIR,
    SETTINGS_PATH,
    STATE_PATH,
    THUMB_QUEUE_DIR,
    read_collection_cache,
    read_settings,
    write_collection_cache,
    write_settings,
)
from douyin_api import BrowserApi, fetch_collection_works, fetch_collections
from douyin_collection_downloader import prepare_profile, run_downloads
from downloader_core import IMAGE_EXTENSIONS, StateStore, safe_name

import favorites
from reorganizer import merge_collection_dirs, reorganize_by_author, scan_local_files

APP_TITLE = "抖音收藏夹下载器"
KIND_LABELS = {"video": "视频", "album": "图集"}
# 已下载列表一次最多给多少条（全量 JSON 太重，界面按需翻页）
PAGE_SIZE = 300


class Busy(RuntimeError):
    """同一个时间只允许跑一个任务（下载/刷新/归类共用浏览器和状态库）。"""


class Hub:
    """任务状态、日志、进度；所有读写都在锁里，供 HTTP 线程和任务线程共用。"""

    def __init__(self):
        self.lock = threading.Lock()
        self.collections: list[dict] = read_collection_cache()
        self.logs: list[dict] = []
        self.items: list[dict] = []
        self.log_seq = 0
        self.item_seq = 0
        self.progress = {"done": 0, "total": 0}
        self.status = "就绪"
        self.running = False
        self.kind = ""
        self.stop_requested = False
        self._thread: threading.Thread | None = None
        # 每跑完一个任务就自增：资料库索引靠它判断要不要重新扫盘
        self.library_stamp = 0

    # ---- 供任务线程调用 ----

    def log(self, message: str, level: str = "info") -> None:
        with self.lock:
            self.log_seq += 1
            self.logs.append(
                {
                    "seq": self.log_seq,
                    "time": time.strftime("%H:%M:%S"),
                    "level": level,
                    "text": str(message),
                }
            )
            del self.logs[:-4000]  # 只留最近 4000 行，和原界面一致

    def set_status(self, text: str) -> None:
        with self.lock:
            self.status = str(text)

    def set_progress(self, done: int, total: int) -> None:
        with self.lock:
            self.progress = {"done": int(done), "total": int(total)}

    def add_item(self, action: str, work, detail: str = "") -> None:
        with self.lock:
            self.item_seq += 1
            self.items.append(
                {
                    "seq": self.item_seq,
                    "action": action,
                    "work_id": getattr(work, "work_id", ""),
                    "title": getattr(work, "title", ""),
                    "kind": getattr(work, "kind", ""),
                    "detail": detail,
                }
            )
            del self.items[:-2000]

    def stop(self) -> bool:
        with self.lock:
            if not self.running:
                return False
            self.stop_requested = True
        self.log("已请求停止：正在下的文件会下完，没开始的不会开始。", "warn")
        return True

    # ---- 任务调度 ----

    def start(self, kind: str, worker) -> None:
        with self.lock:
            if self.running:
                raise Busy("还有任务在跑，等它结束再试。")
            self.running = True
            self.kind = kind
            self.stop_requested = False
            self.progress = {"done": 0, "total": 0}
            self.items = []
            self.item_seq = 0
            self.status = kind

        def runner():
            try:
                worker()
            except Exception as error:  # noqa: BLE001 —— 任务线程里任何异常都要变成日志
                self.log(f"{type(error).__name__}: {error}", "err")
                self.log(traceback.format_exc(limit=3), "err")
            finally:
                with self.lock:
                    self.running = False
                    self.kind = ""
                    self.status = "就绪"
                    self.library_stamp += 1

        self._thread = threading.Thread(target=runner, daemon=True)
        self._thread.start()

    def snapshot(self, log_cursor: int, item_cursor: int) -> dict:
        with self.lock:
            logs = [entry for entry in self.logs if entry["seq"] > log_cursor]
            items = [entry for entry in self.items if entry["seq"] > item_cursor]
            return {
                "running": self.running,
                "kind": self.kind,
                "status": self.status,
                "progress": self.progress,
                "stop_requested": self.stop_requested,
                "logs": logs,
                "items": items,
                "log_cursor": self.log_seq,
                "item_cursor": self.item_seq,
            }

    # ---- 集合数据 ----

    def collection_rows(self) -> list[dict]:
        store = StateStore(STATE_PATH)
        try:
            rows = []
            for item in self.collections:
                rows.append(
                    {
                        "id": item["id"],
                        "name": item["name"],
                        "count": int(item.get("count") or 0),
                        "local": store.completed_count(item["id"]),
                    }
                )
            return rows
        finally:
            store.close()

    def set_collections(self, collections: list[dict]) -> None:
        with self.lock:
            self.collections = list(collections)
        write_collection_cache(collections)


HUB = Hub()


# ---------------------------------------------------------------- 任务实现


def _known_streak_stopper(is_known, threshold: int = KNOWN_STREAK):
    """收藏夹按时间倒序：连续这么多个作品都已下载过，就认为后面都是老作品。"""
    seen: set[str] = set()
    streak = 0

    def check(works) -> bool:
        nonlocal streak
        for work in works:  # works 是累积列表，靠 seen 去重，别重复计数
            if work.work_id in seen:
                continue
            seen.add(work.work_id)
            streak = streak + 1 if is_known(work.work_id) else 0
            if streak >= threshold:
                return True
        return False

    return check


def task_refresh() -> None:
    prepare_profile()
    HUB.log("正在打开浏览器（首次需要扫码登录，最多等待 5 分钟）…")
    with BrowserApi(PROFILE_DIR) as api:
        collections = fetch_collections(api)
    HUB.set_collections(collections)
    if collections:
        HUB.log(f"读取到 {len(collections)} 个收藏夹。", "ok")
    else:
        HUB.log("没有读取到收藏夹，请确认账号已登录且存在收藏夹。", "warn")


def _queue_video_thumb(work_id: str, path: Path) -> None:
    """下载器每下完一个视频写一条，Electron 主进程消费后抽首帧缓存。"""
    try:
        THUMB_QUEUE_DIR.mkdir(parents=True, exist_ok=True)
        (THUMB_QUEUE_DIR / f"{work_id}.json").write_text(
            json.dumps({"work_id": work_id, "path": str(path)}, ensure_ascii=False),
            encoding="utf-8",
        )
    except OSError:
        pass


def task_download(collection_id: str) -> None:
    settings = read_settings()
    prepare_profile()
    HUB.log(
        f"读取收藏夹（{'最近 ' + str(settings['limit']) + ' 条' if settings['limit'] else '全部作品'}）…"
    )
    if settings["auto"]:
        HUB.log(f"自动模式：连续 {KNOWN_STREAK} 个作品都已下载时停止翻页。")
    with BrowserApi(PROFILE_DIR) as api:
        current_list = fetch_collections(api)
        HUB.set_collections(current_list)
        current = next((item for item in current_list if item["id"] == collection_id), None)
        if current is None:
            HUB.log("这个收藏夹已经不在账号里了，请点「刷新收藏夹」后重试。", "err")
            return
        HUB.log(f"收藏夹「{current['name']}」")

        def progress(page: int, count: int) -> None:
            HUB.set_status(f"读取第 {page} 页，累计 {count} 个作品")

        store = StateStore(STATE_PATH)
        try:
            works, author_map = fetch_collection_works(
                api,
                current["id"],
                page_delay=1.0,
                max_works=settings["limit"],
                progress=progress,
                should_stop=_known_streak_stopper(store.has_record) if settings["auto"] else None,
            )
            if author_map:
                store.save_authors(current["id"], author_map)
        finally:
            store.close()
    HUB.log(f"读取完成：{len(works)} 个作品。", "ok")
    HUB.set_status("下载中…")
    code = run_downloads(
        current,
        works,
        settings["workers"],
        MINIMUM_BYTES,
        settings["retries"],
        settings["dry_run"],
        author_map=author_map,
        skip_reorg=not settings["reorg"],
        log=HUB.log,
        on_progress=HUB.set_progress,
        on_item=HUB.add_item,
        should_stop=lambda: HUB.stop_requested,
        on_video_ready=_queue_video_thumb if settings["warm_thumbs"] else None,
    )
    if HUB.stop_requested:
        HUB.log("已停止：没开始的作品没有下载，下次运行同一收藏夹会继续。", "warn")
    elif code == 0:
        HUB.log("任务完成。", "ok")
    elif code == 2:
        HUB.log("有作品没下载成功，稍后重跑同一收藏夹即可只重试失败项。", "warn")


def task_reorg() -> None:
    output_root = OUTPUT_BASE
    if not output_root.is_dir():
        HUB.log(f"本地还没有下载目录：{output_root}", "err")
        return
    store = StateStore(STATE_PATH)
    try:
        author_map = store.author_map_all()
        if not author_map:
            HUB.log("还没有作者信息，请先完整下载一次。", "err")
            return
        merge_collection_dirs(output_root, store)
        result = reorganize_by_author(output_root, author_map, store, "")
    finally:
        store.close()
    if result:
        for author_name, count in sorted(result.items()):
            HUB.log(f"{author_name}：{count} 个作品 → 作者/{safe_name(author_name)}/", "ok")
    else:
        HUB.log("所有作者的作品数都 ≤2，无需归类。")


# ---------------------------------------------------------------- HTTP 层


def _works_page(query: str, offset: int, limit: int) -> dict:
    store = StateStore(STATE_PATH)
    try:
        works = store.list_all_completed()
        authors = store.author_map_all()
    finally:
        store.close()
    if query:
        needle = query.casefold()
        works = [
            work
            for work in works
            if needle in work["title"].casefold() or needle in authors.get(work["work_id"], "").casefold()
        ]
    total = len(works)
    page = works[offset : offset + limit]
    for work in page:
        work["author"] = authors.get(work["work_id"], "")
        work["kind_label"] = KIND_LABELS.get(work["kind"], work["kind"])
    return {"total": total, "offset": offset, "limit": limit, "works": page}


def _bootstrap() -> dict:
    settings = read_settings()
    store = StateStore(STATE_PATH)
    try:
        total = len(store.list_all_completed())
    finally:
        store.close()
    return {
        "title": APP_TITLE,
        "output_dir": str(OUTPUT_BASE),
        "data_dir": str(STATE_PATH.parent),
        "settings": settings,
        "collections": HUB.collection_rows(),
        "totals": {"works": total, "collections": len(HUB.collections)},
        "limits": {
            "limit_max": LIMIT_MAX,
            "limit_step": LIMIT_STEP,
            "known_streak": KNOWN_STREAK,
            "page_size": PAGE_SIZE,
        },
    }


# ---------------------------------------------------------------- 资料库（按磁盘真实内容）

_LIBRARY_CACHE: dict = {"stamp": -1, "works": [], "authors": []}
# 一个作品最多带多少条文件给界面（图集预览用，别把整页 JSON 撑爆）
LIBRARY_FILES_PER_WORK = 80


def _title_from_path(path: Path, work_id: str) -> str:
    """数据库里没标题时从文件名反推：去掉尾部的 _<19位作品ID>。"""
    name = path.parent.name if path.parent.name.endswith(work_id) else path.stem
    suffix = f"_{work_id}"
    return name[: -len(suffix)] if name.endswith(suffix) else name


def _library_index() -> tuple[list[dict], list[dict]]:
    """扫一遍下载目录，返回（作品列表, 作者列表）。任务跑完会失效重扫。"""
    stamp = HUB.library_stamp
    if _LIBRARY_CACHE["stamp"] == stamp:
        return _LIBRARY_CACHE["works"], _LIBRARY_CACHE["authors"]

    groups: dict[str, list[Path]] = {}
    for work_id, path in scan_local_files(OUTPUT_BASE):
        if work_id:
            groups.setdefault(work_id, []).append(path)

    store = StateStore(STATE_PATH)
    try:
        meta = {row["work_id"]: row for row in store.list_all_completed()}
        author_map = store.author_map_all()
    finally:
        store.close()

    works: list[dict] = []
    for work_id, paths in groups.items():
        paths.sort(key=lambda item: item.name)
        cover = next(
            (item for item in paths if item.suffix.lower() in IMAGE_EXTENSIONS), paths[0]
        )
        size = 0
        newest = 0.0
        for item in paths:
            try:
                stat = item.stat()
            except OSError:
                continue
            size += stat.st_size
            newest = max(newest, stat.st_mtime)
        works.append(
            {
                "work_id": work_id,
                "title": meta.get(work_id, {}).get("title") or _title_from_path(paths[0], work_id),
                "author": author_map.get(work_id, ""),
                "kind": "album" if cover.suffix.lower() in IMAGE_EXTENSIONS else "video",
                "files": len(paths),
                "cover": str(cover),
                "folder": str(paths[0].parent),
                "size": size,
                "mtime": newest,
                "items": [
                    {"name": item.name, "path": str(item)}
                    for item in paths[:LIBRARY_FILES_PER_WORK]
                ],
            }
        )
    works.sort(key=lambda item: item["mtime"], reverse=True)

    buckets: dict[str, list[dict]] = {}
    for work in works:
        buckets.setdefault(work["author"], []).append(work)
    authors: list[dict] = []
    for name, items in buckets.items():
        # 封面优先用图片：浏览器直接解码，不用主进程抽视频首帧（那是滚动卡的主因）。
        # cover_work_id 供前端把缩略图缓存绑到作品上，归类移动后仍能复用。
        cover_item = next(
            (item for item in items if item["kind"] == "album"),
            items[0],
        )
        authors.append(
            {
                "name": name or "未知作者",
                "works": len(items),
                "videos": sum(1 for item in items if item["kind"] == "video"),
                "albums": sum(1 for item in items if item["kind"] == "album"),
                "files": sum(item["files"] for item in items),
                "size": sum(item["size"] for item in items),
                "cover": cover_item["cover"],
                "cover_work_id": cover_item["work_id"],
                "folder": str(OUTPUT_BASE / "作者" / safe_name(name))
                if name
                else str(OUTPUT_BASE),
                "mtime": items[0]["mtime"],
            }
        )
    authors.sort(key=lambda item: item["works"], reverse=True)

    _LIBRARY_CACHE.update({"stamp": stamp, "works": works, "authors": authors})
    return works, authors


def _library_page(
    query: str,
    kind: str,
    mode: str,
    author: str,
    offset: int,
    limit: int,
    sort: str = "works",
    loose: bool = False,
) -> dict:
    works, authors = _library_index()
    if mode == "authors":
        rows = list(authors)
        if sort == "updated":
            rows.sort(key=lambda item: item["mtime"], reverse=True)
        else:
            rows.sort(key=lambda item: item["works"], reverse=True)
    else:
        rows = works
        if kind in ("video", "album"):
            rows = [item for item in rows if item["kind"] == kind]
        if author:
            rows = [item for item in rows if item["author"] == author]
        if loose:
            # 还没被「按作者归类」搬进 作者/<昵称>/ 的作品（仍在 视频/ 或 图集/ 下）
            rows = [item for item in rows if Path(item["folder"]).parent.name != "作者"]

    if query:
        needle = query.casefold()
        rows = [
            item
            for item in rows
            if needle in (item.get("title") or item.get("name") or "").casefold()
            or needle in (item.get("author") or item.get("name") or "").casefold()
        ]

    limit = limit if limit > 0 else len(rows)  # limit<=0 = 全给
    return {
        "mode": "authors" if mode == "authors" else "works",
        "total": len(rows),
        "offset": offset,
        "limit": limit,
        "authors": [{"name": item["name"], "works": item["works"]} for item in authors],
        "items": rows[offset : offset + limit],
    }


def _media_path(raw: str) -> Path:
    """只允许读下载目录里的文件（界面拿它当本地图片/视频源）。"""
    if not raw:
        raise ValueError("缺少 path")
    target = Path(raw).resolve()
    root = OUTPUT_BASE.resolve()
    if root not in target.parents or not target.is_file():
        raise ValueError("只能读取下载目录里的文件")
    return target


def _library_item(work_id: str) -> dict:
    """按作品 ID 取一条资料库条目（作品表双击跳到资料库详情用）。"""
    works, _ = _library_index()
    for item in works:
        if item["work_id"] == work_id:
            return item
    raise ValueError(f"下载目录里找不到这个作品：{work_id}")


def _open_path(path: str, reveal: bool = False) -> None:
    target = Path(path)
    if str(target).lower() in ("output", ""):
        target = OUTPUT_BASE
        reveal = False
    if not target.exists():
        raise ValueError(f"路径还不存在：{target}")
    if reveal:
        resolved = target.resolve()
        base = OUTPUT_BASE.resolve()
        if resolved != base and base not in resolved.parents:
            raise ValueError("只能定位下载目录里的文件")
        if os.name == "nt":
            subprocess.Popen(["explorer", "/select,", str(resolved)])  # noqa: S603,S607
            return
        target = resolved.parent
    os.startfile(str(target))  # noqa: S606 —— Windows 打开文件管理器，参数来自本机界面


class Handler(BaseHTTPRequestHandler):
    server_version = "DouyinDownloader/2.0"
    protocol_version = "HTTP/1.1"

    # ---- 工具 ----

    def _cors(self) -> None:
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "content-type, range")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Expose-Headers", "content-range, content-length, accept-ranges")

    def _send(self, payload: dict, status: int = 200) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self._cors()
        self.end_headers()
        self.wfile.write(body)

    def _body(self) -> dict:
        length = int(self.headers.get("Content-Length") or 0)
        if not length:
            return {}
        try:
            raw = json.loads(self.rfile.read(length).decode("utf-8"))
        except (ValueError, UnicodeDecodeError):
            return {}
        return raw if isinstance(raw, dict) else {}

    def log_message(self, *args) -> None:  # 别把每条请求打到 stderr
        pass

    def _send_file(self, target: Path) -> None:
        """把下载目录里的文件原样喂给界面（支持 Range，视频能拖动进度）。"""
        size = target.stat().st_size
        content_type = mimetypes.guess_type(target.name)[0] or "application/octet-stream"
        start, end, status = 0, size - 1, 200

        header = self.headers.get("Range") or ""
        if header.startswith("bytes="):
            first = header[len("bytes=") :].split(",")[0].strip()
            head, _, tail = first.partition("-")
            try:
                if head:
                    start = int(head)
                if tail:
                    end = min(int(tail), size - 1)
            except ValueError:
                start, end = 0, size - 1
            if 0 <= start <= end < size:
                status = 206
            else:
                start, end = 0, size - 1

        length = end - start + 1
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Content-Length", str(length))
        self.send_header("Cache-Control", "private, max-age=3600")
        if status == 206:
            self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
        self._cors()
        self.end_headers()

        with target.open("rb") as handle:
            handle.seek(start)
            remaining = length
            while remaining > 0:
                chunk = handle.read(min(262144, remaining))
                if not chunk:
                    break
                self.wfile.write(chunk)
                remaining -= len(chunk)

    # ---- 路由 ----

    def do_OPTIONS(self) -> None:  # noqa: N802
        self._send({})

    def do_GET(self) -> None:  # noqa: N802
        url = urlparse(self.path)
        params = parse_qs(url.query)
        try:
            if url.path == "/api/ping":
                self._send({"ok": True, "title": APP_TITLE})
            elif url.path == "/api/bootstrap":
                self._send(_bootstrap())
            elif url.path == "/api/task":
                cursor = int(params.get("log_cursor", ["0"])[0] or 0)
                item_cursor = int(params.get("item_cursor", ["0"])[0] or 0)
                self._send(HUB.snapshot(cursor, item_cursor))
            elif url.path == "/api/works":
                query = (params.get("q", [""])[0] or "").strip()
                offset = max(int(params.get("offset", ["0"])[0] or 0), 0)
                limit = min(max(int(params.get("limit", [str(PAGE_SIZE)])[0] or PAGE_SIZE), 1), 1000)
                self._send(_works_page(query, offset, limit))
            elif url.path == "/api/library":
                self._send(
                    _library_page(
                        (params.get("q", [""])[0] or "").strip(),
                        (params.get("kind", ["all"])[0] or "all"),
                        (params.get("mode", ["works"])[0] or "works"),
                        (params.get("author", [""])[0] or ""),
                        max(int(params.get("offset", ["0"])[0] or 0), 0),
                        # 0 = 一次给全（资料库默认就是全量拉，不分页）
                        max(int(params.get("limit", ["0"])[0] or 0), 0),
                        (params.get("sort", ["works"])[0] or "works"),
                        (params.get("loose", ["0"])[0] or "0") in ("1", "true"),
                    )
                )
            elif url.path == "/api/library/item":
                self._send(_library_item((params.get("work_id", [""])[0] or "")))
            elif url.path == "/api/favorites":
                self._send({"work_ids": sorted(favorites.load())})
            elif url.path == "/api/file":
                self._send_file(_media_path((params.get("path", [""])[0] or "")))
            else:
                self._send({"error": "未知接口"}, 404)
        except Exception as error:  # noqa: BLE001
            self._send({"error": f"{type(error).__name__}: {error}"}, 500)

    def do_POST(self) -> None:  # noqa: N802
        url = urlparse(self.path)
        body = self._body()
        try:
            if url.path == "/api/refresh":
                HUB.start("读取收藏夹", task_refresh)
                self._send({"ok": True})
            elif url.path == "/api/download":
                collection_id = str(body.get("collection_id") or "")
                if not collection_id:
                    raise ValueError("缺少 collection_id")
                settings = read_settings()
                settings["last_collection"] = collection_id
                write_settings(settings)
                HUB.start("下载", lambda: task_download(collection_id))
                self._send({"ok": True})
            elif url.path == "/api/reorg":
                HUB.start("按作者归类", task_reorg)
                self._send({"ok": True})
            elif url.path == "/api/stop":
                self._send({"ok": HUB.stop()})
            elif url.path == "/api/settings":
                settings = read_settings()
                for key, value in body.items():
                    if key in settings:
                        settings[key] = value
                write_settings(settings)
                self._send({"ok": True, "settings": read_settings()})
            elif url.path == "/api/open":
                _open_path(str(body.get("path") or "output"), reveal=bool(body.get("reveal")))
                self._send({"ok": True})
            elif url.path == "/api/clear-login":
                if PROFILE_DIR.exists():
                    shutil.rmtree(PROFILE_DIR, ignore_errors=True)
                HUB.log("已清除登录数据，下次运行需要重新扫码。", "warn")
                self._send({"ok": True})
            elif url.path == "/api/collections":
                HUB.set_collections([c for c in body.get("collections", []) if isinstance(c, dict)])
                self._send({"ok": True})
            elif url.path == "/api/favorite":
                work_id = str(body.get("work_id") or "").strip()
                if not work_id:
                    raise ValueError("缺少 work_id")
                requested = body.get("favorite")
                current = favorites.load()
                target = requested if isinstance(requested, bool) else work_id not in current
                ids = favorites.set_favorite(work_id, target)
                self._send({"ok": True, "work_id": work_id, "favorite": work_id in ids})
            elif url.path == "/api/shutdown":
                self._send({"ok": True})
                threading.Thread(target=self.server.shutdown, daemon=True).start()
            else:
                self._send({"error": "未知接口"}, 404)
        except Busy as error:
            self._send({"error": str(error)}, 409)
        except ValueError as error:
            self._send({"error": str(error)}, 400)
        except Exception as error:  # noqa: BLE001
            self._send({"error": f"{type(error).__name__}: {error}"}, 500)


def self_check() -> int:
    """不联网、不开端口的冒烟：数据层能读、分页能出。"""
    data = _bootstrap()
    page = _works_page("", 0, 5)
    print(
        f"SERVER self-check OK：收藏夹 {len(data['collections'])} 个，"
        f"作品 {data['totals']['works']} 个，首批 {len(page['works'])} 条"
    )
    return 0


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description="抖音收藏夹下载器 本地接口")
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--self-check", action="store_true", help="只做数据层冒烟，不开端口")
    args = parser.parse_args(argv)

    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8")
        except (AttributeError, ValueError):
            pass

    if args.self_check:
        return self_check()

    httpd = ThreadingHTTPServer((args.host, args.port), Handler)
    port = httpd.server_address[1]
    print(json.dumps({"port": port, "pid": os.getpid()}), flush=True)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        httpd.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
