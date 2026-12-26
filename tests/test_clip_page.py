"""Regression coverage for layered, transparent and legacy CLIP editing pairs."""
import sys
import unittest
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "mcp" / "clip"))
from export_page import editable_ink


class ClipPageTests(unittest.TestCase):
    def setUp(self):
        self.art = np.full((96, 128, 4), 255, dtype=np.uint8)
        self.owners = np.ones((96, 128), dtype=np.uint8)
        self.art[24:27, 8:119, :3] = 0
        self.owners[24:27, 8:119] = 2

    def test_faint_ink_width_and_residual(self):
        self.art[56:58, 8:119, :3] = 172
        self.owners[56:58, 8:119] = 2
        before = self.art.copy()
        lines, clean = editable_ink(self.art, self.owners)
        self.assertTrue(any(np.ptp(line[:, 0]) > 90 and np.mean(line[:, 1]) > 50 for line in lines))
        self.assertGreater(clean[25, 60, 0], 240)
        self.assertGreater(clean[56, 60, 0], 172)
        np.testing.assert_array_equal(before, self.art)

    def test_colour_edges_paper_and_guide_survive_overlapping_bounds(self):
        for y, x, owner, colour in [(3, 1, 8, (120, 0, 220)), (86, 110, 8, (50, 180, 120)),
                                    (52, 40, 9, (20, 70, 130)), (11, 90, 1, (243, 243, 243)),
                                    (61, 20, 2, (140, 50, 37)), (75, 33, 3, (0, 0, 0))]:
            self.art[y, x, :3] = colour
            self.owners[y, x] = owner
        before = self.owners.copy()
        self.owners[52, 40] |= 128
        lines, clean = editable_ink(self.art, self.owners)
        self.assertTrue(lines)
        other = np.ones_like(self.owners, dtype=bool)
        other[24:27, 8:119] = False
        np.testing.assert_array_equal(clean[other], self.art[other])
        np.testing.assert_array_equal(clean, editable_ink(self.art, before)[1])
        self.assertEqual(self.owners[52, 40], 137)

    def test_legacy_and_alpha_keep_transparency(self):
        self.art[:10, :, 3] = 0
        self.art[-8:, :, 3] = 96
        self.owners[:10] = 0
        for materials in (self.owners, None):
            lines, clean = editable_ink(self.art, materials)
            self.assertTrue(lines)
            np.testing.assert_array_equal(clean[:10], self.art[:10])
            np.testing.assert_array_equal(clean[-8:], self.art[-8:])

    def test_colour_under_movable_ink_does_not_bleed_to_paper(self):
        art = np.full((300, 96, 4), 255, np.uint8)
        owners = np.ones(art.shape[:2], np.uint8)
        art[:, :48, :3] = (235, 160, 117)
        owners[:, :48] = 8
        art[255:258, 5:90, :3] = 0
        owners[255:258, 5:90] = 2
        before = art.copy()
        lines, clean = editable_ink(art, owners)
        self.assertTrue(lines)
        np.testing.assert_array_equal(clean[256, 20], (235, 160, 117, 255))
        np.testing.assert_array_equal(clean[256, 71], (255, 255, 255, 255))
        np.testing.assert_array_equal(clean[owners != 2], before[owners != 2])
        np.testing.assert_array_equal(art, before)

    def test_paper_only(self):
        self.art.fill(255)
        self.owners.fill(1)
        lines, clean = editable_ink(self.art, self.owners)
        self.assertFalse(lines)
        np.testing.assert_array_equal(clean, self.art)


if __name__ == "__main__":
    unittest.main()
