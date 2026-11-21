"""server：自动停止翻页的判据 + 已下载作品分页。"""

from __future__ import annotations

import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import server
from downloader_core import StateStore


def works(*ids):
    return [SimpleNamespace(work_id=work_id) for work_id in ids]


class KnownStreakStopperTests(unittest.TestCase):
    def test_stops_after_a_run_of_known_works(self) -> None:
        known = {"a1", "a2", "a3"}
        check = server._known_streak_stopper(lambda wid: wid in known, threshold=3)
        self.assertFalse(check(works("a1", "a2")))
        self.assertTrue(check(works("a1", "a2", "a3")))

    def test_new_work_resets_the_run(self) -> None:
        known = {"a1", "a2", "a9", "a10", "a11"}
        check = server._known_streak_stopper(lambda wid: wid in known, threshold=3)
        check(works("a1", "a2"))
        self.assertFalse(check(works("a1", "a2", "new")))  # 新作品把连击打回 0
        self.assertFalse(check(works("a1", "a2", "new", "a9")))
        self.assertFalse(check(works("a1", "a2", "new", "a9", "a10")))
        self.assertTrue(check(works("a1", "a2", "new", "a9", "a10", "a11")))

    def test_does_not_recount_across_pages(self) -> None:
        """累积列表里旧作品已经算过，别每页重数一遍（会提前停）。"""
        check = server._known_streak_stopper(lambda wid: True, threshold=5)
        page1 = works("w1", "w2", "w3")
        self.assertFalse(check(page1))
        page2 = page1 + works("w4", "w5")
        self.assertTrue(check(page2))
        # 第 3、4 页不该因为重复计数而误判
        check2 = server._known_streak_stopper(lambda wid: True, threshold=7)
        check2(works("w1", "w2", "w3"))
        check2(works("w1", "w2", "w3", "w4", "w5"))
        self.assertFalse(check2(works("w1", "w2", "w3", "w4", "w5", "x1")))
        self.assertTrue(check2(works("w1", "w2", "w3", "w4", "w5", "x1", "x2", "x3", "x4")))


class WorksPageTests(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        self.db = Path(self._tmp.name) / "state.sqlite3"
        self._saved = server.STATE_PATH
        server.STATE_PATH = self.db
        store = StateStore(self.db)
        for work_id, title in [("1", "#2米女仆"), ("2", "#cos 白兔"), ("3", "第三个作品")]:
            store.mark_complete(
                "cid", work_id, "video", title, [self.db.parent / f"{work_id}.mp4"]
            )
        store.save_authors("cid", {"1": "酷奇儿", "2": "阿鱼丸"})
        store.close()

    def tearDown(self) -> None:
        server.STATE_PATH = self._saved
        self._tmp.cleanup()

    def test_paginates_and_reports_total(self) -> None:
        page = server._works_page("", 0, 2)
        self.assertEqual(page["total"], 3)
        self.assertEqual(len(page["works"]), 2)
        self.assertEqual(page["works"][0]["kind_label"], "视频")

    def test_query_matches_title_and_author(self) -> None:
        self.assertEqual(server._works_page("米女仆", 0, 10)["total"], 1)
        self.assertEqual(server._works_page("阿鱼丸", 0, 10)["total"], 1)
        self.assertEqual(server._works_page("不存在的词", 0, 10)["total"], 0)


class LibraryPageTests(unittest.TestCase):
    VIDEO_ID = "7701234567890123457"
    ALBUM_ID = "7701234567890123456"

    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        root = Path(self._tmp.name)
        self.out = root / "下载"
        video_dir = self.out / "视频"
        video_dir.mkdir(parents=True)
        album_dir = self.out / "图集" / f"图集作品_{self.ALBUM_ID}"
        album_dir.mkdir(parents=True)
        (video_dir / f"视频作品_{self.VIDEO_ID}.mp4").write_bytes(b"x")
        (album_dir / "001.jpg").write_bytes(b"x")
        (album_dir / "002.jpg").write_bytes(b"x")

        self.db = root / "state.sqlite3"
        self._saved = (server.STATE_PATH, server.OUTPUT_BASE)
        server.STATE_PATH = self.db
        server.OUTPUT_BASE = self.out
        server._LIBRARY_CACHE.update({"stamp": -1, "works": [], "authors": []})

        store = StateStore(self.db)
        store.mark_complete(
            "cid", self.VIDEO_ID, "video", "视频作品", [video_dir / f"视频作品_{self.VIDEO_ID}.mp4"]
        )
        store.mark_complete(
            "cid", self.ALBUM_ID, "album", "图集作品", [album_dir / "001.jpg", album_dir / "002.jpg"]
        )
        store.save_authors("cid", {self.ALBUM_ID: "阿鱼丸", self.VIDEO_ID: "酷奇儿"})
        store.close()

    def tearDown(self) -> None:
        server.STATE_PATH, server.OUTPUT_BASE = self._saved
        server._LIBRARY_CACHE.update({"stamp": -1, "works": [], "authors": []})
        self._tmp.cleanup()

    def test_lists_works_with_covers_from_disk(self) -> None:
        page = server._library_page("", "all", "works", "", 0, 10)
        self.assertEqual(page["total"], 2)
        album = next(item for item in page["items"] if item["work_id"] == self.ALBUM_ID)
        self.assertEqual(album["kind"], "album")
        self.assertEqual(album["files"], 2)
        self.assertTrue(album["cover"].endswith("001.jpg"))  # 图集封面取第一张图
        video = next(item for item in page["items"] if item["work_id"] == self.VIDEO_ID)
        self.assertEqual(video["kind"], "video")
        self.assertTrue(video["cover"].endswith(".mp4"))

    def test_filters_by_kind_and_query(self) -> None:
        self.assertEqual(server._library_page("", "album", "works", "", 0, 10)["total"], 1)
        self.assertEqual(server._library_page("", "video", "works", "", 0, 10)["total"], 1)
        self.assertEqual(server._library_page("酷奇", "all", "works", "", 0, 10)["total"], 1)
        self.assertEqual(server._library_page("没有这个词", "all", "works", "", 0, 10)["total"], 0)
        self.assertEqual(server._library_page("", "all", "works", "阿鱼丸", 0, 10)["total"], 1)

    def test_author_mode_groups_by_author(self) -> None:
        page = server._library_page("", "all", "authors", "", 0, 10)
        self.assertEqual(page["total"], 2)
        names = {item["name"] for item in page["items"]}
        self.assertEqual(names, {"阿鱼丸", "酷奇儿"})
        self.assertTrue(all(item["works"] == 1 for item in page["items"]))

    def test_library_item_fetches_one_work_for_the_detail_modal(self) -> None:
        item = server._library_item(self.ALBUM_ID)
        self.assertEqual(item["work_id"], self.ALBUM_ID)
        self.assertEqual(len(item["items"]), 2)
        with self.assertRaises(ValueError):
            server._library_item("7709999999999999999")


if __name__ == "__main__":
    unittest.main()
