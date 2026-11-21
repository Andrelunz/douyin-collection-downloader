from __future__ import annotations

import tempfile
import unittest
from pathlib import Path

from downloader_core import AssetPlan, download_asset


class FakeResponse:
    def __init__(self, chunks, content_type="application/octet-stream", status=200):
        self._chunks = chunks
        self.headers = {"Content-Type": content_type}
        self.status_code = status

    def raise_for_status(self):
        if self.status_code >= 400:
            raise RuntimeError(f"HTTP {self.status_code}")

    def iter_content(self, chunk_size):
        yield from self._chunks

    def close(self):
        pass


class FakeSession:
    def __init__(self, response):
        self.response = response
        self.calls = 0

    def get(self, *args, **kwargs):
        self.calls += 1
        return self.response


class DownloadAssetTests(unittest.TestCase):
    def test_album_image_extension_follows_response_content_type(self):
        with tempfile.TemporaryDirectory() as tmp:
            plan = AssetPlan("123", 1, "https://cdn/no-extension", "image", Path(tmp) / "001")
            session = FakeSession(FakeResponse([b"x" * 2048], "image/webp"))

            path = download_asset(plan, session, minimum_bytes=1024)

            self.assertEqual(path.suffix, ".webp")
            self.assertEqual(path.stat().st_size, 2048)

    def test_incomplete_download_does_not_replace_existing_good_file(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "video.mp4"
            path.write_bytes(b"g" * 2048)
            plan = AssetPlan("123", 1, "https://cdn/video", "video", path)
            session = FakeSession(FakeResponse([b"bad"], "video/mp4"))

            result = download_asset(plan, session, minimum_bytes=1024)

            self.assertEqual(result, path)
            self.assertEqual(path.stat().st_size, 2048)
            self.assertEqual(session.calls, 0)

    def test_small_new_download_is_deleted_and_raises(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "video.mp4"
            plan = AssetPlan("123", 1, "https://cdn/video", "video", path)
            session = FakeSession(FakeResponse([b"bad"], "video/mp4"))

            with self.assertRaises(ValueError):
                download_asset(plan, session, minimum_bytes=1024)

            self.assertFalse(path.exists())
            self.assertFalse(path.with_suffix(".mp4.part").exists())


class RunDownloadsTests(unittest.TestCase):
    def test_dry_run_reports_through_injected_log_and_progress(self):
        import douyin_collection_downloader as cli
        from downloader_core import Work

        messages: list[str] = []
        progress: list[tuple[int, int]] = []
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            old_output, old_state = cli.OUTPUT_BASE, cli.STATE_PATH
            cli.OUTPUT_BASE = root / "下载"
            cli.STATE_PATH = root / "data" / "state.sqlite3"
            try:
                code = cli.run_downloads(
                    {"id": "collection-1", "name": "测试收藏夹"},
                    [
                        Work(
                            work_id="7234567890123456789",
                            title="作品",
                            kind="video",
                            urls=("https://cdn/video.mp4",),
                        )
                    ],
                    workers=1,
                    minimum_bytes=1024,
                    retries=1,
                    dry_run=True,
                    log=messages.append,
                    on_progress=lambda done, total: progress.append((done, total)),
                )
            finally:
                cli.OUTPUT_BASE, cli.STATE_PATH = old_output, old_state

        self.assertEqual(code, 0)
        self.assertEqual(progress, [(0, 1)])
        self.assertTrue(any("待处理 1 个" in message for message in messages))
        self.assertTrue(any("保存目录" in message for message in messages))

    def test_item_callbacks_reported_for_every_download(self):
        import douyin_collection_downloader as cli
        from downloader_core import Work

        events: list[tuple[str, str]] = []
        progress: list[tuple[int, int]] = []
        works = [
            Work(work_id=f"72345678901234567{i:02d}", title=f"作品{i}", kind="video", urls=("https://cdn/v.mp4",))
            for i in range(1, 3)
        ]
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            old = (cli.OUTPUT_BASE, cli.STATE_PATH, cli.download_work)
            cli.OUTPUT_BASE = root / "下载"
            cli.STATE_PATH = root / "data" / "state.sqlite3"
            cli.download_work = lambda work, *a, **k: (work.work_id, True, "已下载 1 个文件")
            try:
                code = cli.run_downloads(
                    {"id": "c1", "name": "测试"},
                    works,
                    workers=2,
                    minimum_bytes=1024,
                    retries=1,
                    dry_run=False,
                    log=lambda message: None,
                    on_progress=lambda done, total: progress.append((done, total)),
                    on_item=lambda action, work, message="": events.append((action, work.title)),
                )
            finally:
                cli.OUTPUT_BASE, cli.STATE_PATH, cli.download_work = old

        self.assertEqual(code, 0)
        self.assertEqual(
            [event for event in events if event[0] == "queued"],
            [("queued", "作品1"), ("queued", "作品2")],
        )
        for work in works:
            self.assertIn(("start", work.title), events)
            self.assertIn(("done", work.title), events)
        self.assertEqual(sorted(progress), [(0, 2), (1, 2), (2, 2)])

    def test_stop_before_first_download_cancels_all_pending_items(self):
        import douyin_collection_downloader as cli
        from downloader_core import Work

        events: list[tuple[str, str]] = []
        calls: list[str] = []
        works = [
            Work(work_id=f"72345678901234567{i:02d}", title=f"作品{i}", kind="video", urls=("https://cdn/v.mp4",))
            for i in range(1, 4)
        ]
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            old = (cli.OUTPUT_BASE, cli.STATE_PATH, cli.download_work)
            cli.OUTPUT_BASE = root / "下载"
            cli.STATE_PATH = root / "data" / "state.sqlite3"
            cli.download_work = lambda work, *a, **k: calls.append(work.work_id) or (work.work_id, True, "ok")
            try:
                code = cli.run_downloads(
                    {"id": "c1", "name": "测试"},
                    works,
                    workers=2,
                    minimum_bytes=1024,
                    retries=1,
                    dry_run=False,
                    log=lambda message: None,
                    on_item=lambda action, work, message="": events.append((action, work.title)),
                    should_stop=lambda: True,
                )
            finally:
                cli.OUTPUT_BASE, cli.STATE_PATH, cli.download_work = old

        self.assertEqual(code, 0)
        self.assertEqual(calls, [])
        self.assertEqual(
            [event for event in events if event[0] == "cancelled"],
            [("cancelled", "作品1"), ("cancelled", "作品2"), ("cancelled", "作品3")],
        )
        self.assertFalse(any(event[0] in ("start", "done") for event in events))


if __name__ == "__main__":
    unittest.main()
