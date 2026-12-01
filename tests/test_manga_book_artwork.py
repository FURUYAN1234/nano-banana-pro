"""Regression tests for the bundled final artwork receipt, run with Python's unittest."""
import copy
import hashlib
import importlib.util
import struct
import tempfile
import unittest
import zlib
import json
from pathlib import Path

CHECKER = Path(__file__).resolve().parents[1] / "mcp/skills/manga-book-production/scripts/check_book_artwork.py"
spec = importlib.util.spec_from_file_location("book_artwork", CHECKER)
artwork = importlib.util.module_from_spec(spec)
spec.loader.exec_module(artwork)


def png_pixel():
    def chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", 1, 1, 8, 2, 0, 0, 0)) +
            chunk(b"IDAT", zlib.compress(b"\0\xff\xff\xff")) + chunk(b"IEND", b""))


class ArtworkTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        root = Path(self.temp.name)
        self.file = root / "book.json"
        pixels = png_pixel()
        digest = hashlib.sha256(pixels).hexdigest()
        (root / "page.png").write_bytes(pixels)
        self.page = dict(index=1, id="last", panelCount=1, presentation=dict(endingText="完"),
                         export=dict(pngRelativePath="page.png", imageSha256=digest))
        self.source = dict(project=dict(pages=[self.page]))
        self.targets = dict(pageCount=1, ending=dict(text="完", placement="lower-left", outline="white"),
                            hands=[dict(id="reach", page=1, panel=1, actor="甲", action="拾う",
                                        side="right", thumbPosition="toward-body")],
                            dialogue=[dict(page=1, panel=1, speaker="甲", text="はい。"),
                                      dict(page=1, panel=1, speaker="乙", text="えっ。")])
        self.row = dict(page=1, sha256=digest, panels=["二人が話す"],
                        hands=[dict(id="reach", panel=1, side="right", arm="袖と手甲が続く",
                                    thumb="甲を向けて胴側に短い指", thumbPosition="toward-body", contact="鍵")],
                        dialogue=[dict(panel=1, speaker="甲", text="はい。", tail="入口の口元"),
                                  dict(panel=1, speaker="乙", text="えっ。", tail="椅子の人物の口元")],
                        ending=dict(panel=1, text="完", placement="lower-left", location="左下の床",
                                    contrast="黒文字に白フチ", outline="white", previewText="完"))
        self.observed = dict(pages=[self.row])
        self.save()

    def save(self):
        self.file.write_text(json.dumps(self.source), encoding="utf-8")

    def test_preflight_and_final(self):
        artwork.verify(self.file, self.targets)
        artwork.verify(self.file, self.targets, self.observed)

    def test_omitted_planning_label_requires_an_explicit_reason(self):
        self.page["presentation"] = {}
        self.save()
        with self.assertRaisesRegex(ValueError, "endingText"):
            artwork.verify(self.file, self.targets)
        self.targets["ending"] = {"text": None}
        with self.assertRaisesRegex(ValueError, "省略する根拠"):
            artwork.verify(self.file, self.targets)
        self.targets["ending"]["omitReason"] = "連載の途中"
        self.row["ending"] = dict(panel=1, text=None, location="全コマを通読")
        artwork.verify(self.file, self.targets, self.observed)

    def test_layouts_and_consecutive_speech(self):
        self.targets["dialogue"][1]["speaker"] = self.row["dialogue"][1]["speaker"] = "甲"
        for placement in ("lower-right", "lower-center", "lower-left"):
            self.targets["ending"]["placement"] = self.row["ending"]["placement"] = placement
            artwork.verify(self.file, self.targets, self.observed)
        del self.targets["ending"]["placement"]
        self.row["ending"]["placement"] = "requested-position"
        artwork.verify(self.file, self.targets, self.observed)

    def test_differences_and_missing_observations(self):
        # All entries start with the same accepted page. Mutating one observation must reject it.
        failures = [
            (("hands", 0, "side"), "left", "手の左右"),
            (("hands", 0, "thumbPosition"), "away-from-body", "親指の向き"),
            (("hands", 0, "thumb"), "", "親指"),
            (("hands",), [], "未確認の手"),
            (("hands",), {}, "配列"),
            (("dialogue", 0, "speaker"), "乙", "話者"),
            (("dialogue", 1, "tail"), "", "吹き出し"),
            (("dialogue",), [], "発話数"),
            (("dialogue",), {}, "配列"),
            (("panels",), [], "通読"),
            (("sha256",), "0" * 64, "現行PNG"),
            (("ending", "placement"), "lower-right", "位置"),
            (("ending", "outline"), "black", "縁取り"),
            (("ending", "contrast"), "", "縮小"),
            (("ending", "previewText"), "", "縮小"),
            (("ending", "text"), None, "終了表記"),
        ]
        for keys, value, message in failures:
            with self.subTest(keys=keys, value=value):
                observed = copy.deepcopy(self.observed)
                obj = observed["pages"][0]
                for key in keys[:-1]:
                    obj = obj[key]
                obj[keys[-1]] = value
                with self.assertRaisesRegex(ValueError, message):
                    artwork.verify(self.file, self.targets, observed)
        with self.assertRaisesRegex(ValueError, "全ページ"):
            artwork.verify(self.file, self.targets, {"pages": []})


if __name__ == "__main__":
    unittest.main()
