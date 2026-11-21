"""app_settings：坏配置一律回落默认，别把坏值带进下载流程。"""

from __future__ import annotations

import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import app_settings


class SettingsTests(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        root = Path(self._tmp.name)
        self._saved = (app_settings.SETTINGS_PATH, app_settings.COLLECTIONS_CACHE)
        app_settings.SETTINGS_PATH = root / "gui_settings.json"
        app_settings.COLLECTIONS_CACHE = root / "collections.json"

    def tearDown(self) -> None:
        app_settings.SETTINGS_PATH, app_settings.COLLECTIONS_CACHE = self._saved
        self._tmp.cleanup()

    def test_missing_file_returns_defaults(self) -> None:
        self.assertEqual(app_settings.read_settings(), app_settings.SETTINGS_DEFAULTS)

    def test_roundtrip_keeps_values(self) -> None:
        settings = dict(app_settings.SETTINGS_DEFAULTS)
        settings.update(workers=5, retries=8, limit=1200, auto=False, theme="dark")
        app_settings.write_settings(settings)
        self.assertEqual(app_settings.read_settings(), settings)

    def test_out_of_range_values_fall_back(self) -> None:
        app_settings.SETTINGS_PATH.write_text(
            json.dumps({"workers": 99, "retries": 0, "limit": -5, "theme": "neon"}),
            encoding="utf-8",
        )
        settings = app_settings.read_settings()
        self.assertEqual(settings["workers"], app_settings.SETTINGS_DEFAULTS["workers"])
        self.assertEqual(settings["retries"], app_settings.SETTINGS_DEFAULTS["retries"])
        self.assertEqual(settings["limit"], app_settings.SETTINGS_DEFAULTS["limit"])
        self.assertEqual(settings["theme"], app_settings.SETTINGS_DEFAULTS["theme"])

    def test_limit_zero_is_valid_all(self) -> None:
        app_settings.SETTINGS_PATH.write_text(json.dumps({"limit": 0}), encoding="utf-8")
        self.assertEqual(app_settings.read_settings()["limit"], 0)

    def test_collection_cache_roundtrip_and_bad_json(self) -> None:
        app_settings.write_collection_cache([{"id": "123", "name": "示例收藏夹", "count": 7}])
        self.assertEqual(
            app_settings.read_collection_cache(),
            [{"id": "123", "name": "示例收藏夹", "count": 7}],
        )
        app_settings.COLLECTIONS_CACHE.write_text("{ 坏 json", encoding="utf-8")
        self.assertEqual(app_settings.read_collection_cache(), [])


if __name__ == "__main__":
    unittest.main()
