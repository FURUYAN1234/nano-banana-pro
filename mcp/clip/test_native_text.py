"""Exercise the bundled CLIP writer and installed fonts, with no CSP fixture."""
import os
from pathlib import Path
import struct
import sys
import tempfile
import unittest

import numpy as np
from PIL import Image

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE), str(HERE / "clipvec")]

from clipvec.document import ClipDocument
from clipvec import raster
from native_text import add_native_text, list_fonts, render_text


def fields(data):
    offset = 0
    result = {}
    while offset < len(data):
        tag, length = struct.unpack_from("<II", data, offset)
        offset += 8
        result[tag] = data[offset:offset + length]
        offset += length
    if offset != len(data):
        raise AssertionError("Truncated CLIP text record")
    return result


def sample(**options):
    return dict(dict(text="海へ行こう", font="游明朝", size=32, vertical=True,
                     left=206, top=137, width=130, height=247, visible=True), **options)


@unittest.skipUnless("游明朝" in list_fonts() and "游ゴシック" in list_fonts(),
                     "This test uses the Windows Japanese fonts.")
class NativeTextTest(unittest.TestCase):
    def test_print_glyph_backups_stay_below_crop_marks(self):
        from print_page import write_page
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            source = root / "source.png"
            image = Image.new("RGB", (121, 85), "white")
            for x in (20, 73):
                image.paste("black", (x, 16, x + 4, 47))
            image.save(source)
            texts = [sample(text="海", size=16, left=x, top=10, width=37, height=52,
                            erase=True, captureGlyphs=True) for x in (12, 65)]
            options = dict(width=121, height=85, dpi=100, fit="exact", color="rgb",
                           frame=dict(trimWidth=22, trimHeight=15, innerWidth=19, innerHeight=12, bleed=1),
                           placement=dict(left=0, top=0, width=121, height=85), editable=True)
            for keep, marks in [(True, [[1, 26, 9, 27]]), (True, []), (False, [[1, 26, 9, 27]])]:
                with self.subTest(keep=keep, marks=marks):
                    target = root / f"paper-{keep}-{len(marks)}.clip"
                    write_page(source, target, dict(options, keepGlyphs=keep, marks=marks), texts)
                    doc = ClipDocument.load(str(target))
                    try:
                        layers = [r for _, r, _ in doc.layer_tree()]
                        glyphs = [r for r in layers if r["LayerName"].startswith("元の字形 ")]
                        self.assertEqual([r["LayerName"] for r in glyphs],
                                         [f"元の字形 {i}（ベクター控え）" for i in (1, 2)] if keep else [])
                        self.assertEqual(sum(r["TextLayerString"] is not None for r in layers), 2)
                        for row in glyphs:
                            self.assertFalse(row["LayerVisibility"])
                            self.assertTrue(doc.vector_layer(row["MainId"]).strokes)
                        self.assertEqual([r["LayerName"] for r in layers if r["LayerName"] == "トンボ"],
                                         ["トンボ"] if marks else [])
                        if marks:
                            self.assertEqual(layers[-1]["LayerName"], "トンボ")
                            self.assertFalse(layers[-1]["LayerVisibility"])
                    finally:
                        doc.db.close()

    def test_overlay_and_missing_input(self):
        families = list_fonts()
        self.assertEqual(len(families), len(set(families)))
        self.assertTrue(all(isinstance(f, str) and f for f in families))
        vertical = render_text(sample(text="海の音", width=160, height=160))
        horizontal = render_text(sample(text="海の音", width=160, height=160, vertical=False))
        for im, vert in ((vertical, True), (horizontal, False)):
            self.assertEqual(im.mode, "RGBA")
            self.assertEqual(im.size, (160, 160))
            x, y, r, b = im.getbbox()
            self.assertEqual(b-y > r-x, vert)
            self.assertGreater(im.getchannel("A").getextrema()[1], 150)
        for changes, error in [
                (dict(font="../unknown.ttf"), "font-unavailable"),
                (dict(text="\U0010ffff"), "font-missing-glyph"),
                (dict(text="甲\x00乙"), "invalid-text"),
                (dict(text="\n "), "invalid-text"),
                (dict(size=float("nan")), "invalid-text"),
                (dict(height=20), "text-overflow"),
                (dict(width=30, vertical=False), "text-overflow"),
                (dict(text="甲\n乙\n丙", width=64), "text-overflow")]:
            with self.subTest(changes=changes), self.assertRaisesRegex(ValueError, error):
                render_text(sample(**changes))

    def test_native_round_trip(self):
        specs = [
            sample(text="海"),
            sample(text="雨あがり\n虹だ！", font="游ゴシック", left=433, top=41),
            sample(text="海の向こうに\n何が見える？", size=27, vertical=False,
                   width=282, height=126, top=410, visible=False),
        ]
        doc = ClipDocument.new(733, 641, dpi=600)
        self.addCleanup(doc.db.close)
        vector = doc.vector_layers()[0].layer_id
        with self.assertRaisesRegex(ValueError, "invalid-text"):
            add_native_text(doc, sample(left=701))
        self.assertEqual(len(list(doc.layer_tree())), 1)
        ids = [add_native_text(doc, spec, below=vector) for spec in specs]
        self.assertEqual([v.layer_id for v in doc.vector_layers()], [vector])
        doc.remove_layer(vector)
        with tempfile.TemporaryDirectory(dir=os.environ.get("CLIP_TEXT_TEST_DIR")) as folder:
            target = str(Path(folder) / "round-trip.clip")
            doc.save(target)
            loaded = ClipDocument.load(target)
            self.addCleanup(loaded.db.close)
            self.assertEqual(loaded.con.execute("pragma integrity_check").fetchone()[0], "ok")
            self.assertEqual([r["MainId"] for _, r, _ in loaded.layer_tree()], ids)
            self.assertFalse(loaded.vector_layers())
            for layer_id, spec in zip(ids, specs):
                with self.subTest(layer=layer_id):
                    self._check_object(loaded, layer_id, spec)

    def _check_object(self, doc, layer_id, spec):
        row = doc.con.execute("select * from Layer where MainId=?", (layer_id,)).fetchone()
        self.assertEqual((row["LayerType"], row["TextLayerType"], row["MaterialContentType"],
                          row["DrawToRenderOffscreenType"]), (0, 0, 110, 40))
        self.assertEqual(row["LayerVisibility"], spec["visible"])
        self.assertEqual(row["TextLayerString"].decode("utf-8"), spec["text"])
        attrs = fields(row["TextLayerAttributes"])
        supplemental = row["TextLayerAddAttributesV01"]
        self.assertEqual(len(supplemental)-4, struct.unpack_from("<I", supplemental)[0])
        extra = fields(supplemental[4:])
        self.assertEqual(attrs[31].decode(), spec["font"])
        self.assertIn(attrs[31], attrs[57])
        self.assertIn(b"YuGothic" if spec["font"] == "游ゴシック" else b"YuMincho", attrs[57])
        self.assertEqual(struct.unpack("<I", attrs[32])[0], spec["size"] * 100)
        self.assertEqual(struct.unpack("<I", attrs[33])[0], 16 if spec["vertical"] else 0)
        self.assertEqual(struct.unpack_from("<H", attrs[11], 16)[0], 0)
        self.assertEqual(struct.unpack_from("<H", attrs[12], 16)[0], 2)
        self.assertEqual(struct.unpack("<I", attrs[35])[0], 2)
        for key in (31, 32, 33, 42, 50, 63, 64):
            self.assertEqual(attrs[key], extra[key])
        for tag in (11, 12, 13, 14, 18, 26, 29, 30, 65):
            self.assertEqual(struct.unpack_from("<III", attrs[tag]), (1, 0, len(spec["text"])))

        glyph_id, = struct.unpack("<I", attrs[50])
        local = render_text(spec)
        expected = Image.new("RGBA", (733, 641))
        expected.paste(local, (spec["left"], spec["top"]))
        full = raster.layer_render(doc.clip, doc.db, layer_id)
        np.testing.assert_array_equal(full, np.asarray(expected))
        x, y, r, b = struct.unpack("<4i", attrs[42])
        ink_left, ink_top, ink_right, ink_bottom = expected.getbbox()
        self.assertEqual((x, r+1, b+1), (ink_left, ink_right, ink_bottom))
        if spec["vertical"]:
            self.assertEqual(y, ink_top)
        else:
            self.assertLess(y, ink_top)
        attr, ext = doc.con.execute("select Attribute, BlockData from Offscreen "
                                    "where MainId=? and LayerId=?", (glyph_id, layer_id)).fetchone()
        glyph = raster.decode_offscreen(attr, doc.clip.external_body(ext))
        np.testing.assert_array_equal(glyph, full[y:b+1, x:r+1])
        for off, data in doc.con.execute("select Attribute, BlockData from Offscreen where LayerId=?",
                                         (layer_id,)):
            image = raster.decode_offscreen(off, doc.clip.external_body(data))
            self.assertTrue(image[:, :, 3].any())


if __name__ == "__main__":
    unittest.main()
