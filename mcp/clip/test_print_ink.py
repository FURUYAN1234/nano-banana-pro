"""Regression tests for the print ink adapter and the real CLIP extractor."""
import io
import json
import math
import os
from pathlib import Path
import re
import struct
import sys
import tempfile
import unittest
from unittest.mock import patch

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
import print_ink


def png(pixels):
    buffer = io.BytesIO()
    Image.fromarray(pixels).save(buffer, format="PNG")
    return buffer.getvalue()


def page(art, owners=None, *, balloon=None):
    records = []
    images = []
    for name, pixels in [("paper", art), ("balloon", balloon)]:
        if pixels is None:
            continue
        images.append(png(pixels))
        records.append(dict(name=name, left=0, top=0, bytes=len(images[-1])))
    materials = b"" if owners is None else png(owners)
    metadata = b'{"note":"never-export-this"}'
    manifest = json.dumps(dict(width=art.shape[1], height=art.shape[0], records=records,
                               materialBytes=len(materials), productionBytes=len(metadata))).encode()
    return struct.pack("<I", len(manifest)) + manifest + b"".join(images) + materials + metadata


class TestInk(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory(dir=os.environ.get("PRINT_INK_TEST_DIR"))
        self.addCleanup(temp.cleanup)
        self.payload = Path(temp.name) / "page.bin"
        self.output = Path(temp.name) / "ink.json"
        self.art = np.full((96, 128, 4), 255, dtype=np.uint8)
        self.materials = np.ones(self.art.shape[:2], dtype=np.uint8)

    def extract(self, source):
        self.payload.write_bytes(source)
        result = print_ink.write_ink(self.payload, self.output)
        raw = self.output.read_bytes()
        body = json.loads(raw.decode("utf-8"))
        self.assertEqual((body["width"], body["height"]), (128, 96))
        self.assertEqual((result["bytes"], result["paths"]), (len(raw), len(body["paths"])))
        self.assertNotIn(b"never-export-this", raw)
        self.assertNotIn(b"balloon", raw)
        self.assertEqual(self.payload.read_bytes(), source)
        for p in body["paths"]:
            self.assertRegex(p["d"], r"^M[0-9. LA-]+Z$")
            self.assertRegex(p["center"], r"^M[0-9. L-]+$")
            self.assertEqual(1 + p["center"].count("L"), len(p["widths"]))
            self.assertTrue(all(math.isfinite(w) and w > 0 for w in p["widths"]))
            self.assertTrue(0 <= p["opacity"] <= 1)
        return body["paths"]

    def test_real_extraction_preserves_fine_disconnected_lines(self):
        self.art[24:27, 8:119, :3] = 0
        self.art[52, 33:39, :3] = 0
        self.art[70:72, 8:119, :3] = 172
        self.materials[self.art[:, :, 0] < 255] = 2
        self.materials[24:27, 55:65] |= 128
        balloon = np.zeros_like(self.art)
        balloon[84:88, 10:115, 3] = 255
        paths = self.extract(page(self.art, self.materials, balloon=balloon))
        rows = []
        for path in paths:
            points = re.findall(r"[ML]([-0-9.]+) ([-0-9.]+)", path["center"])
            xs, ys = zip(*[(float(x), float(y)) for x, y in points])
            rows.append((min(ys), max(ys), max(xs) - min(xs)))
        self.assertTrue(any(23 < low <= high < 28 and dx > 95 for low, high, dx in rows))
        self.assertTrue(any(51 < low <= high < 54 and 3 <= dx <= 8 for low, high, dx in rows))
        self.assertTrue(any(68 < low <= high < 74 and dx > 95 for low, high, dx in rows))
        self.assertTrue(all(high < 80 for _, high, _ in rows))

    def test_legacy_payload_and_transparent_art(self):
        self.art[:4, :, 3] = 0
        self.art[41:44, 10:112, :3] = 0
        paths = self.extract(page(self.art))
        self.assertTrue(paths)
        self.assertTrue(any(p["d"].count("A") >= 2 for p in paths))

    def test_blank_art_is_empty_even_when_dialogue_is_present(self):
        balloon = np.zeros_like(self.art)
        balloon[10:15, 10:100, 3] = 255
        self.assertEqual(self.extract(page(self.art, self.materials, balloon=balloon)), [])

    def test_variable_width_round_caps_and_weighted_opacity(self):
        line = [(2.25, 3.5, 0.25, 0.2), (11.25, 3.5, 2.0, 0.8)]
        path = print_ink._path(line)
        self.assertEqual(path["center"], "M2.25 3.5L11.25 3.5")
        self.assertEqual(path["widths"], [0.5, 4.0])
        self.assertIn("A2 2 0 0 0 11.25 1.5", path["d"])
        self.assertTrue(path["d"].endswith("A0.25 0.25 0 0 0 2.25 3.75Z"))
        self.assertAlmostEqual(path["opacity"], (2.5 * 0.2 + 4.25 * 0.8) / 6.75, places=6)
        mark = print_ink._path([(0.5, 0.5, 0.125, 1.0)] * 2)
        self.assertEqual(mark["d"].count("A"), 2)
        self.assertEqual(mark["widths"], [0.25])

    def test_curves_and_reversals_remain_finite(self):
        path = print_ink._path([(1.5, 2.5, 0.5, 1), (10, 9, 3, 1),
                                (15, 0, 0.75, 1), (10, 9, 1, 1)])
        self.assertGreater(path["center"].count("L"), 3)
        self.assertIn("L10 9", path["center"])
        self.assertRegex(path["d"], r"^M[0-9. LA-]+Z$")
        for bad in (float("inf"), float("nan"), -1.0, 0):
            with self.subTest(radius=bad), self.assertRaises(ValueError):
                print_ink._path([(3, 4, bad, 0.5)])
        with self.assertRaises(ValueError):
            print_ink._path([(3, 4, 1, float("nan"))])

    def test_corrupt_data_ownership_or_geometry_is_rejected(self):
        good = page(self.art, self.materials)
        large = json.dumps(dict(width=8193, height=4, records=[])).encode()
        invalid = np.zeros_like(self.materials)
        for source in (b"", good[:-1], good + b"x", struct.pack("<I", len(large)) + large,
                       page(self.art, invalid), page(self.art, invalid + 13)):
            self.payload.write_bytes(source)
            with self.assertRaises(ValueError):
                print_ink.write_ink(self.payload, self.output)
            self.assertFalse(self.output.exists())

    def test_output_size_limit_and_existing_file_protection(self):
        self.art[40:42, 20:95, :3] = 0
        self.payload.write_bytes(page(self.art))
        self.assertEqual(print_ink.MAX_BYTES, 32 * 1024 * 1024)
        with patch.object(print_ink, "MAX_BYTES", 90), self.assertRaisesRegex(ValueError, "too-complex"):
            print_ink.write_ink(self.payload, self.output)
        self.assertFalse(self.output.exists())
        self.output.write_bytes(b"existing")
        with self.assertRaises(FileExistsError):
            print_ink.write_ink(self.payload, self.output)
        self.assertEqual(self.output.read_bytes(), b"existing")


if __name__ == "__main__":
    unittest.main()
