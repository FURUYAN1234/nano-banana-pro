"""Exercise print_book with genuine clipvec files in a private staging folder."""
import io
import json
import os
import shutil
import sqlite3
import sys
import tempfile
import unittest
from contextlib import closing
from pathlib import Path

from PIL import Image

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE), str(HERE / "clipvec")]
from clipvec.document import ClipDocument
from print_book import set_page_frame, validate_book, write_book


FRAME = dict(trimWidth=32, trimHeight=46, innerWidth=28, innerHeight=40, bleed=2)
OPTIONS = dict(binding="right", start="left", dpi=254, frame=FRAME,
               paperWidth=36, paperHeight=50, color="rgb")


def create_pages(root, spreads, options, *, spread_width=720):
    """Give each synthetic CLIP a distinct, decodable thumbnail."""
    pages = []
    index = 0
    for n, spread in enumerate(spreads, 1):
        name = f"page{n:04d}.clip"
        w, h = (spread_width if spread else 360), 500
        doc = ClipDocument.new(w, h, options["dpi"])
        try:
            set_page_frame(doc.con, w, h, options["dpi"], options["frame"], spread,
                           {**options, "pageIndex": index})
            image = Image.new("RGB", (w // 10, h // 10), (n % 255, 123, 210))
            buf = io.BytesIO()
            image.save(buf, "PNG")
            doc.con.execute("UPDATE CanvasPreview SET ImageWidth=?, ImageHeight=?, ImageData=?",
                            (*image.size, buf.getvalue()))
            doc.save(str(root / name))
        finally:
            doc.db.close()
        pages.append(dict(file=name, spread=spread, width=w, height=h))
        index += 1 + spread
    return pages


class TestBook(unittest.TestCase):
    def setUp(self):
        work = tempfile.TemporaryDirectory(dir=os.environ.get("PRINT_BOOK_TEST_DIR"))
        self.addCleanup(work.cleanup)
        self.root = Path(work.name)
        self.target = self.root / "book.cmc"

    def test_native_spread_and_relocation(self):
        pages = create_pages(self.root, [False, True, False], OPTIONS)
        result = write_book(self.root, pages, OPTIONS)
        self.assertEqual((result["logicalPages"], result["physicalFiles"], result["spreads"]),
                         (4, 3, 1))
        self.assertEqual(len(self.target.read_bytes()), result["bytes"])
        json.dumps(result)
        with closing(sqlite3.connect(":memory:")) as db:
            db.deserialize(self.target.read_bytes())
            self.assertEqual(db.execute(
                "SELECT ComicBindPosition,ComicStartPage,DefaultPageUnit,DefaultPageWidth,"
                "DefaultPageHeight,DefaultPageResolution,DefaultPageCropWidth,DefaultPageCropHeight,"
                "DefaultPageCropInnerWidth,DefaultPageCropInnerHeight,DefaultPageCropDitch,"
                "DefaultPageUseCropFrame,MaxCanvasFileIndex FROM Project"
            ).fetchone(), (1, 0, 2, 36, 50, 254, 32, 46, 28, 40, 2, 1, 3))
            self.assertEqual(db.execute(
                "SELECT MainId, NextIndex, FirstChildIndex, PageFlag, LinkPath "
                "FROM CanvasNode ORDER BY MainId"
            ).fetchall(), [(1, 0, 2, 0, None), (2, 3, 0, 0, ".:page0001.clip"),
                           (3, 4, 0, 1, ".:page0002.clip"), (4, 0, 0, 0, ".:page0003.clip")])
            self.assertEqual(db.execute(
                "SELECT MaxIndex FROM ElemScheme WHERE TableName='CanvasNode'").fetchone(), (4,))
            self.assertEqual(db.execute(
                "SELECT Flag,LinkTable FROM ParamScheme WHERE LabelName='ProjectRootCanvasNode'"
            ).fetchone(), (4, "CanvasNode"))
        for page, expected in zip(pages, [(0, 1, 2), (1, 0, 3), (3, 0, 4)]):
            doc = ClipDocument.load(str(self.root / page["file"]))
            try:
                self.assertEqual(tuple(doc.con.execute(
                    "SELECT ComicPageIndex, ComicIsLeftPage, CropFrameOptionFlag, "
                    "CropFrameUnitKind, CropFrameWidth, CropFrameHeight, CropFrameDitch FROM Canvas"
                ).fetchone()), (*expected, 2, 32, 46, 2))
            finally:
                doc.db.close()
        relocated = self.root / "移動した作品"
        relocated.mkdir()
        for item in [self.target, *(self.root / p["file"] for p in pages)]:
            shutil.copyfile(item, relocated / item.name)
        self.assertEqual(validate_book(relocated, pages, OPTIONS), result)

    def test_offset_preserved_on_every_clip_and_book_default(self):
        frame = dict(FRAME, innerOffsetY=2.5,
                     safe=dict(outer=2, spine=3, top=1.5, bottom=1.5))
        opts = dict(OPTIONS, frame=frame)
        pages = create_pages(self.root, [False, True, False], opts)
        write_book(self.root, pages, opts)
        with closing(sqlite3.connect(":memory:")) as db:
            db.deserialize(self.target.read_bytes())
            self.assertEqual(db.execute(
                "SELECT DefaultPageCropInnerOffsetY,DefaultPageCropOptionFlag FROM Project"
            ).fetchone(), (2.5, 4096))
        for page, flag in zip(pages, [4098, 4099, 4100]):
            doc = ClipDocument.load(str(self.root / page["file"]))
            try:
                self.assertEqual(tuple(doc.con.execute(
                    "SELECT CropFrameInnerOffsetY,CropFrameOptionFlag FROM Canvas"
                ).fetchone()), (2.5, flag))
            finally:
                doc.db.close()
        for invalid in (3.1, -4, float("nan")):
            with self.assertRaisesRegex(ValueError, "offset"):
                validate_book(self.root, pages, dict(opts, frame=dict(frame, innerOffsetY=invalid)))

    def test_long_books_and_both_directions(self):
        for count, binding, start in [(1, "right", "left"), (7, "left", "left"),
                                      (32, "right", "right"), (33, "left", "right")]:
            with self.subTest(count=count):
                folder = self.root / str(count)
                folder.mkdir()
                opts = dict(OPTIONS, binding=binding, start=start, frame=None)
                spread = start == binding and count >= 2
                pages = create_pages(folder, ([True] if spread else []) +
                                     [False] * (count - 2 * spread), opts)
                result = write_book(folder, pages, opts)
                self.assertEqual(result["logicalPages"], count)
                self.assertEqual(result["physicalFiles"], count - spread)
                with closing(sqlite3.connect(":memory:")) as db:
                    db.deserialize((folder / "book.cmc").read_bytes())
                    self.assertEqual(db.execute(
                        "SELECT ComicBindPosition,ComicStartPage,DefaultPageUseCropFrame FROM Project"
                    ).fetchone(), (int(binding == "right"), int(start == "right"), 0))

    def test_spread_only_with_rounded_paper_width(self):
        # At 254 dpi a leaf is 360.3 px and the two-leaf spread is 720.6 px.
        opts = dict(OPTIONS, start="right", paperWidth=36.03)
        pages = create_pages(self.root, [True], opts, spread_width=721)
        result = write_book(self.root, pages, opts)
        self.assertEqual(result["logicalPages"], 2)
        with closing(sqlite3.connect(":memory:")) as db:
            db.deserialize(self.target.read_bytes())
            self.assertEqual(db.execute("SELECT DefaultPageWidth FROM Project").fetchone()[0], 36.03)

    def test_bad_plan_never_writes_a_book(self):
        page = dict(file="page0001.clip", width=360, height=500, spread=False)
        for pages, opts in [
            ([], OPTIONS), ([dict(page, file="../page0001.clip")], OPTIONS),
            ([page, page], OPTIONS), ([dict(page, spread=True, width=720)], OPTIONS),
            ([page, dict(page, file="page0002.clip", width=363)], OPTIONS),
            ([page], dict(OPTIONS, binding="other")), ([page], dict(OPTIONS, dpi=0)),
            ([page], dict(OPTIONS, color="other")),
            ([page], dict(OPTIONS, frame=dict(FRAME, bleed=-1))),
            ([page], dict(OPTIONS, frame=dict(FRAME, innerHeight=47))),
            ([page], dict(OPTIONS, frame=dict(FRAME, trimWidth=float("nan")))),
        ]:
            with self.subTest(pages=pages, opts=opts), self.assertRaises(ValueError):
                write_book(self.root, pages, opts)
            self.assertFalse(self.target.exists())

    def test_missing_inconsistent_or_corrupt_clip(self):
        pages = create_pages(self.root, [False, False], OPTIONS)
        second = self.root / pages[1]["file"]
        first = self.root / pages[0]["file"]
        second.unlink()
        with self.assertRaisesRegex(ValueError, "Missing"):
            write_book(self.root, pages, OPTIONS)
        self.assertFalse(self.target.exists())
        shutil.copyfile(first, second)
        with self.assertRaisesRegex(ValueError, "order or binding"):
            write_book(self.root, pages, OPTIONS)
        self.assertFalse(self.target.exists())
        second.write_bytes(b"CSFCHUNK")
        with self.assertRaisesRegex(ValueError, "header"):
            write_book(self.root, pages, OPTIONS)
        self.assertFalse(self.target.exists())

    def test_preserves_existing_book_and_rejects_bad_links(self):
        pages = create_pages(self.root, [False, False], OPTIONS)
        write_book(self.root, pages, OPTIONS)
        original = self.target.read_bytes()
        with self.assertRaises(FileExistsError):
            write_book(self.root, pages, OPTIONS)
        self.assertEqual(self.target.read_bytes(), original)
        for sql in ("UPDATE CanvasNode SET NextIndex=2 WHERE MainId=3",
                    "UPDATE CanvasNode SET SelectedIndex=9 WHERE MainId=1",
                    "UPDATE ParamScheme SET Flag=0 WHERE LabelName='ProjectRootCanvasNode'",
                    "UPDATE CanvasNode SET LinkPath='.:../leak.clip' WHERE MainId=2",
                    "UPDATE Project SET ComicBindPosition=0",
                    "UPDATE CanvasNode SET PageFlag=1 WHERE MainId=3"):
            with closing(sqlite3.connect(":memory:")) as db:
                db.deserialize(original)
                db.execute(sql)
                db.commit()
                self.target.write_bytes(db.serialize())
            with self.subTest(sql=sql), self.assertRaises(ValueError):
                validate_book(self.root, pages, OPTIONS)


if __name__ == "__main__":
    unittest.main()
