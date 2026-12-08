"""favorites：收藏文件的读写、去重与取消。"""

from __future__ import annotations

import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import favorites


class FavoritesTests(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.path = Path(self._tmp.name) / "favorites.json"

    def tearDown(self) -> None:
        self._tmp.cleanup()

    def test_missing_file_returns_empty(self) -> None:
        self.assertEqual(favorites.load(self.path), set())

    def test_add_and_persist(self) -> None:
        favorites.set_favorite("w1", True, self.path)
        favorites.set_favorite("w2", True, self.path)
        self.assertEqual(favorites.load(self.path), {"w1", "w2"})
        self.assertIn("w1", self.path.read_text(encoding="utf-8"))

    def test_remove(self) -> None:
        favorites.set_favorite("w1", True, self.path)
        favorites.set_favorite("w1", False, self.path)
        self.assertEqual(favorites.load(self.path), set())

    def test_broken_file_falls_back_to_empty(self) -> None:
        self.path.write_text("not json", encoding="utf-8")
        self.assertEqual(favorites.load(self.path), set())

    def test_missing_work_id_rejected(self) -> None:
        with self.assertRaises(ValueError):
            favorites.set_favorite("  ", True, self.path)


if __name__ == "__main__":
    unittest.main()