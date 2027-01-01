"""Offline regression checks for the one-page desktop print writer."""
import base64
import io
import struct
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import numpy as np
from PIL import Image, PngImagePlugin

import print_page
from clipvec import raster
from clipvec.document import ClipDocument


class PrintPageTest(unittest.TestCase):
    output_root = None

    def test_individual_clip_preview_uses_visible_layers_in_stack_order(self):
        import json
        from export_page import export_page
        art = Image.new("RGBA", (128, 96), (247, 220, 150, 255))
        top = Image.new("RGBA", (24, 30), (34, 48, 62, 255))
        bottom = Image.new("RGBA", (49, 40), (255, 255, 255, 180))
        images = [(art, 0, 0), (top, 22, 17), (bottom, 10, 10)]
        records, chunks = [], []
        for i, (im, x, y) in enumerate(images):
            data = io.BytesIO()
            im.save(data, format="PNG")
            chunks.append(data.getvalue())
            records.append(dict(name=f"layer{i}", left=x, top=y, bytes=len(chunks[-1])))
        manifest = json.dumps(dict(width=128, height=96, records=records, productionBytes=0)).encode()
        source, result = self.root / "page.bin", self.root / "test.clip"
        source.write_bytes(struct.pack("<I", len(manifest)) + manifest + b"".join(chunks))
        export_page(source, result)
        doc = ClipDocument.load(str(result))
        try:
            w, h, data = doc.con.execute("SELECT ImageWidth, ImageHeight, ImageData FROM CanvasPreview").fetchone()
            self.assertEqual((w, h), art.size)
            art.alpha_composite(bottom, (10, 10))
            art.alpha_composite(top, (22, 17))
            with Image.open(io.BytesIO(data)) as preview:
                np.testing.assert_array_equal(np.array(preview.convert("RGBA")), np.array(art))
        finally:
            doc.db.close()

    def test_panel_balloon_and_native_text_stay_together_after_save(self):
        import json
        from export_page import export_page
        from dialogue_layers import editable_spec
        art=Image.new("RGBA",(192,160),(239,198,130,255))
        glyph=Image.new("RGBA",(24,40),(22,22,22,255))
        balloon=Image.new("RGBA",(80,78),(255,255,255,255))
        mask=Image.new("L",art.size,1)
        mask.paste(2,(96,0,192,160))
        def png(im):
            out=io.BytesIO()
            im.save(out,format="PNG")
            return out.getvalue()
        data=[png(im) for im in [art,glyph,balloon,mask]]
        records=[
            dict(name="原画",left=0,top=0,bytes=len(data[0])),
            dict(name="吹出1｜セリフ",left=118,top=33,panel=9,bytes=len(data[1]),dialogue=dict(text="声",vertical=True)),
            dict(name="吹出1｜形",left=79,top=16,panel=9,bytes=len(data[2])),
        ]
        for hide in (False,True):
            with self.subTest(hide=hide):
                manifest=json.dumps(dict(width=192,height=160,records=records,productionBytes=0,
                    panelBytes=len(data[3]),hideDialogue=hide)).encode()
                source,result=self.root/"source.bin",self.root/f"crossing-{hide}.clip"
                source.write_bytes(struct.pack("<I",len(manifest))+manifest+b"".join(data))
                export_page(source,result)
                doc=ClipDocument.load(str(result))
                try:
                    tree=list(doc.layer_tree())
                    roots={r["LayerName"]:r["MainId"] for depth,r,_ in tree if depth==0 and r["LayerFolder"]}
                    self.assertEqual(set(roots),{"01コマ目","02コマ目","枠をまたぐ演出"})
                    children={r["LayerName"]:bool(r["LayerVisibility"]) for _,r,p in tree if p==roots["枠をまたぐ演出"]}
                    self.assertTrue(children["吹出1｜形"])
                    if editable_spec("声",True,118,33,24,40):
                        self.assertFalse(children["台詞 1｜編集用文字　声"])
                        self.assertEqual(children["台詞 1｜元の字形（ベクター）"],not hide)
                    else:
                        self.assertEqual(children["吹出1｜セリフ"],not hide)
                    expected=art.copy()
                    expected.alpha_composite(balloon,(79,16))
                    if not hide:
                        expected.alpha_composite(glyph,(118,33))
                    preview=doc.con.execute("SELECT ImageData FROM CanvasPreview").fetchone()[0]
                    with Image.open(io.BytesIO(preview)) as actual:
                        np.testing.assert_array_equal(np.array(actual.convert("RGBA")),np.array(expected))
                finally:
                    doc.db.close()

    def test_individual_clip_transparent_panel_keeps_a_blank_editable_child(self):
        from export_page import export_page
        import json
        art=Image.new("RGBA",(128,96))
        art.paste((20,45,180,255),(64,0,128,96))
        mask=Image.new("L",art.size,1)
        mask.paste(2,(64,0,128,96))
        parts=Image.new("L",art.size)
        parts.paste(8,(64,0,128,96))
        chunks=[]
        for image in [art,parts,mask]:
            out=io.BytesIO()
            image.save(out,format="PNG")
            chunks.append(out.getvalue())
        manifest=json.dumps(dict(width=128,height=96,productionBytes=0,materialBytes=len(chunks[1]),
            panelBytes=len(chunks[2]),records=[dict(name="原画",left=0,top=0,bytes=len(chunks[0]))])).encode()
        source,result=self.root/"transparent.bin",self.root/"transparent.clip"
        source.write_bytes(struct.pack("<I",len(manifest))+manifest+b"".join(chunks))
        export_page(source,result)
        doc=ClipDocument.load(str(result))
        try:
            tree=list(doc.layer_tree())
            roots={r["LayerName"]:r["MainId"] for depth,r,_ in tree if depth==0 and r["LayerFolder"]}
            self.assertEqual(set(roots),{"01コマ目","02コマ目"})
            child,=[r for _,r,p in tree if p==roots["01コマ目"]]
            self.assertTrue(child["LayerVisibility"])
            pixels=raster.layer_render(doc.clip,doc.db,child["MainId"])
            self.assertFalse(pixels[:,:,3].any())
        finally:
            doc.db.close()

    def setUp(self):
        folder = tempfile.TemporaryDirectory(dir=self.output_root)
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        self.input = self.root / "art.png"
        image = Image.new("RGBA", (121, 85), "white")
        image.paste((0, 0, 0, 255), (0, 0, 8, 80))
        image.paste((160, 0, 80, 128), (45, 6, 90, 76))
        image.paste((16, 32, 48, 0), (90, 6, 110, 76))
        tag = PngImagePlugin.PngInfo()
        tag.add_text("Comment", "REMOVED_PNG_COMMENT")
        image.save(self.input, pnginfo=tag)
        self.options = dict(width=121, height=85, fit="exact", dpi=600, color="rgb", editable=True)
        self.erase = dict(left=0, top=0, width=8, height=48, erase=True, text="")

    def test_remove_decorative_frame_preserves_heading_panel_and_overhang(self):
        from PIL import ImageDraw
        image = Image.new("RGB", (121, 85), "white")
        draw = ImageDraw.Draw(image)
        draw.rectangle((2, 2, 118, 82), outline="black", width=2)
        draw.rectangle((44, 8, 75, 16), fill="black")
        draw.rectangle((10, 21, 110, 75), outline="black", width=2)
        draw.rectangle((7, 36, 15, 45), fill="red")
        image.save(self.input)
        options = dict(self.options, fit="match", contentBox=dict(x=5, y=5, w=111, h=75),
                       alignment=dict(rect=dict(x=10, y=21, w=101, h=55),
                                      anchor=dict(left=10, top=21, width=101, height=55)))
        for clip in (False, True):
            page = print_page._art(self.input, image.size, options, [], clip).convert("RGB")
            expected = Image.new("RGB", image.size, "white")
            expected.paste(image.crop((5, 5, 116, 80)), (5, 5))
            self.assertEqual(page.tobytes(), expected.tobytes())
        self.assertEqual(print_page._art(self.input, image.size, self.options, [], False).tobytes(),
                         image.tobytes())

    def test_title_escapes_top_echo_mask_without_moving_panel_or_balloon(self):
        page = Image.new("RGB", (121, 85), "white")
        page.paste((244,)*3, (0, 5, 121, 7))
        page.paste("black", (45, 5, 74, 10))
        page.paste("red", (87, 8, 96, 16))
        page.paste("black", (10, 21, 111, 23))
        page.save(self.input)
        title = dict(source=dict(x=45, y=5, w=29, h=5),
                     original=dict(left=45, top=5, width=29, height=5),
                     target=dict(left=45, top=13, width=29, height=5), eraseBand=dict(height=7))
        opts = dict(self.options, fit="match", contentBox=dict(x=5, y=5, w=111, h=75), titleFit=title,
                    alignment=dict(rect=dict(x=10, y=21, w=101, h=55),
                                   anchor=dict(left=10, top=21, width=101, height=55)))
        for clip in (False, True):
            out = print_page._art(self.input, page.size, opts, [], clip).convert("RGB")
            self.assertTrue((np.asarray(out)[:7] == 255).all())
            self.assertEqual(out.getpixel((45, 13)), (0, 0, 0))
            self.assertEqual(out.getpixel((87, 8)), (255, 0, 0))
            self.assertEqual(out.getpixel((10, 21)), (0, 0, 0))

    def test_book_preview_uses_whole_mip_levels_and_keeps_print_canvas(self):
        for size, expected in [((6071, 8598), (1518, 2150)), ((12142, 8598), (3036, 2150)),
                               ((1200, 1600), (1200, 1600))]:
            page = Image.new("1", size, 1)
            page.paste(0, (20, 20, 100, 100))
            dims, data = print_page._preview(page)
            self.assertEqual(page.size, size)
            self.assertEqual(dims, expected)
            with Image.open(io.BytesIO(data)) as preview:
                self.assertEqual(preview.size, expected)
                self.assertEqual(round(preview.info["dpi"][0]), 72)
                self.assertEqual(preview.convert("L").getextrema(), (0, 255))

    def test_manual_text_splits_only_confirmed_balloons_without_changing_pixels(self):
        from dialogue_layers import split_balloons
        image = Image.new("RGB", (121, 85), "white")
        image.paste("black", (12, 12, 14, 60))
        image.paste("red", (74, 20, 85, 30))
        mask = Image.new("L", (40, 55), 128)
        mask.paste(255, (10, 10, 18, 20))
        encoded = io.BytesIO()
        mask.save(encoded, "PNG")
        row = dict(sourceWidth=121, sourceHeight=85, x=10, y=10, w=40, h=55,
                   mask=base64.b64encode(encoded.getvalue()).decode("ascii"))
        options = dict(self.options, placement=dict(left=0, top=0, width=121, height=85),
                       balloons=[row, dict(row, x=60)])
        spec = dict(left=18, top=18, width=13, height=18, erase=True, text="海")
        art, body, letters = split_balloons(image, options, manual_texts=[spec])
        self.assertFalse(letters)
        self.assertEqual(tuple(art[16, 12]), (255, 255, 255, 255))
        self.assertEqual(tuple(body[16, 12]), (0, 0, 0, 255))
        self.assertFalse(body[:, 60:, 3].any())
        self.assertTrue(np.array_equal(np.where(body[:, :, 3:] > 0, body, art),
                                       np.asarray(image.convert("RGBA"))))
        for skipped in ([], [dict(spec, erase=False)], [dict(spec, text="")]):
            art, body, letters = split_balloons(image, options, manual_texts=skipped)
            self.assertFalse(body.any())
            self.assertFalse(letters)

    def test_default_dialogue_and_unmatched_text(self):
        mask = Image.new("L", (44, 56), 1)
        mask.paste(255, (10, 10, 34, 46))
        buffer = io.BytesIO()
        mask.save(buffer, format="PNG")
        row = dict(sourceWidth=121, sourceHeight=85, x=0, y=4, w=44, h=56,
                   mask=base64.b64encode(buffer.getvalue()).decode("ascii"), vertical=True, text="札")
        original = Image.new("RGB", (121, 85), "white")
        original.paste("black", (10, 14, 34, 50))
        original.paste("red", (55, 27, 66, 43))
        original.save(self.input)
        opts = dict(self.options, editable=False, placement=dict(left=0, top=0, width=121, height=85))
        for name, bubble in (("matched", row), ("no-script", dict(row, text="")),
                             ("coloured", dict(row, x=40))):
            path = self.root / (name + ".clip")
            result = print_page.write_page(self.input, path, dict(opts, balloons=[bubble]), [])
            self.assertEqual(result["nativeTexts"], int(name == "matched"))
            doc = ClipDocument.load(str(path))
            try:
                layers = {layer["LayerName"]: layer for _, layer, _ in doc.layer_tree()}
                art = raster.layer_render(doc.clip, doc.db, layers["原稿"]["MainId"])
                self.assertTupleEqual(tuple(art[30, 57]), (255, 0, 0, 255))
                if name == "matched":
                    self.assertTrue(layers["吹き出し"]["LayerVisibility"])
                    vector = layers["台詞 1｜元の字形（ベクター）"]
                    self.assertTrue(vector["LayerVisibility"])
                    self.assertTrue(doc.vector_layer(vector["MainId"]).strokes)
                    text = layers["台詞 1｜編集用文字　札"]
                    self.assertFalse(text["LayerVisibility"])
                    self.assertEqual(text["TextLayerString"], "札".encode())
                    self.assertEqual(art[29, 17, 0], 255)
                else:
                    self.assertNotIn("吹き出し", layers)
                    self.assertTrue(np.array_equal(art[:, :, :3], np.asarray(original)))
            finally:
                doc.db.close()

    def test_white_balloon_hides_neutral_letter_halos_without_cleaning_art(self):
        from dialogue_layers import split_balloons
        mask = Image.new("L", (42, 52), 128)
        mask.paste(255, (10, 11, 13, 43))
        mask.paste(255, (28, 11, 31, 43))
        buf = io.BytesIO()
        mask.save(buf, format="PNG")
        row = dict(sourceWidth=121, sourceHeight=85, x=5, y=10, w=42, h=52,
                   mask=base64.b64encode(buf.getvalue()).decode("ascii"), vertical=True, text="札")
        opts = dict(self.options, placement=dict(left=0, top=0, width=121, height=85), balloons=[row])
        for paper in (255, 224):
            page = Image.new("RGB", (121, 85), (paper,)*3)
            page.paste("black", (15, 21, 18, 53))
            page.paste("black", (33, 21, 36, 53))
            page.paste((233, 234, 233), (20, 27, 22, 37))
            page.putpixel((27, 30), (246, 242, 252))
            page.putpixel((27, 31), (241, 255, 242))
            page.putpixel((26, 32), (233, 249, 245))
            page.putpixel((27, 33), (0, 0, 0))
            page.putpixel((6, 32), (236,)*3)
            _, body, letters = split_balloons(page, opts)
            self.assertEqual(len(letters), 1)
            self.assertTupleEqual(tuple(body[32, 20, :3]), (255,)*3 if paper == 255 else (233, 234, 233))
            self.assertTupleEqual(tuple(body[30, 27, :3]), (255,)*3 if paper == 255 else (246, 242, 252))
            for point in ((26, 32), (27, 31), (27, 33), (6, 32)):
                self.assertTupleEqual(tuple(body[point[1], point[0], :3]), page.getpixel(point))

    def test_touching_balloon_rims_are_shared_and_duplicate_ink_is_not_moved_twice(self):
        from dialogue_layers import split_balloons
        mask = Image.new("L", (42, 52), 128)
        mask.paste(255, (10, 11, 31, 43))
        buffer = io.BytesIO()
        mask.save(buffer, format="PNG")
        bubble = dict(sourceWidth=121, sourceHeight=85, x=5, y=10, w=42, h=52,
                      mask=base64.b64encode(buffer.getvalue()).decode("ascii"), vertical=True, text="札")
        page = Image.new("RGB", (121, 85), "white")
        for x in (5, 45):
            page.paste("black", (x+10, 21, x+31, 53))
        page.paste("black", (45, 10, 47, 62))
        opts = dict(self.options, placement=dict(left=0, top=0, width=121, height=85),
                    balloons=[bubble, dict(bubble, x=45, text="凛"), bubble])
        art, body, letters = split_balloons(page, opts)
        self.assertEqual([entry[0]["text"] for entry in letters], ["札", "凛"])
        self.assertTupleEqual(tuple(body[25, 45]), (0, 0, 0, 255))
        self.assertTrue((art[:, :, :3] == 255).all())

    def test_art_expression_matches_new_layer_and_book_defaults(self):
        for color, expression in (("rgb", 0), ("gray", 1), ("mono", 2), ("halftone", 2)):
            path = self.root / (color + ".clip")
            print_page.write_page(self.input, path, dict(self.options, color=color), [])
            doc = ClipDocument.load(str(path))
            try:
                values = doc.con.execute(
                    "SELECT CanvasDefaultColorTypeIndex, LayerColorTypeIndex, ThumbnailColorTypeIndex "
                    "FROM Canvas JOIN Layer ON Layer.MainId=Canvas.CanvasCurrentLayer "
                    "JOIN LayerThumbnail ON LayerThumbnail.LayerId=Layer.MainId").fetchone()
                self.assertEqual(tuple(values), (expression,) * 3)
            finally:
                doc.db.close()

    def test_noninteger_enlargement_preserves_all_four_thresholded_edges(self):
        from print_page import _place
        image = Image.new("L", (320, 480), 255)
        image.paste(0, (20, 30, 300, 450))
        image.paste(255, (22, 32, 298, 448))
        frame = dict(rect=dict(x=20, y=30, w=280, h=420),
                     anchor=dict(left=909, top=1169, width=4252, height=6378))
        result = _place(image, 6071, 8598, "match", frame)
        self.assertEqual(result.point(lambda p: 255 if p < 128 else 0).getbbox(),
                         (909, 1169, 5161, 7547))

    def test_outer_rules_align_to_exact_inner_edges_and_keep_an_overhang(self):
        original = Image.new("RGB", (360, 480), "white")
        original.paste("black", (18,25,342,455))
        original.paste("white", (20,27,340,453))
        original.paste("black", (7,90,22,96))
        original.save(self.input)
        rect = dict(x=18, y=25, w=324, h=430)
        anchor = dict(left=99, top=130, width=702, height=940)
        opts = dict(self.options, width=900,height=1200,fit="match",
                    alignment=dict(rect=rect,anchor=anchor))
        for ext in ['tif','psd','clip']:
            path = self.root / ("outer." + ext)
            print_page.write_page(self.input,path,opts,[])
            if ext == "clip":
                doc = ClipDocument.load(str(path))
                lid = next(iter(doc.layer_tree()))[1]["MainId"]
                values = raster.layer_render(doc.clip,doc.db,lid)[:,:,0]
                doc.db.close()
            else:
                with Image.open(path) as im:
                    values = np.asarray(im.convert("L"))
            xs = np.nonzero(values[600,:] < 128)[0]
            ys = np.nonzero(values[:,450] < 128)[0]
            self.assertEqual((xs[0],xs[-1]+1,ys[0],ys[-1]+1),(99,801,130,1070))
            self.assertTrue((values[:,70:95] < 128).any())

    def test_paper_ink_is_hidden_editable_and_independent_of_crop_marks(self):
        from PIL import ImageDraw
        image = Image.new("RGB", (121, 85), "white")
        ImageDraw.Draw(image).line([(5, 5), (60, 25), (88, 60)], fill="black", width=3)
        image.save(self.input)
        options = dict(self.options, width=242, height=170, fit="contain", editable=False,
                       marks=[[1, 26, 9, 27]], frame=dict(trimWidth=8, trimHeight=5,
                       innerWidth=6, innerHeight=4, bleed=1))
        for suffix in ("clip", "psd", "svg"):
            print_page.write_page(self.input, self.root / ("ink." + suffix), options, [])
        doc = ClipDocument.load(str(self.root / "ink.clip"))
        self.addCleanup(doc.db.close)
        layers = [row for _, row, _ in doc.layer_tree()]
        self.assertEqual([(row["LayerName"], bool(row["LayerVisibility"])) for row in layers],
                         [("原稿", True), ("編集用のペン線（ベクター）", False), ("トンボ", False)])
        count = len(doc.vector_layer(layers[1]["MainId"]).strokes)
        self.assertGreater(count, 0)
        self.assertEqual((self.root / "ink.svg").read_bytes().count(b"<path "), count)
        data = (self.root / "ink.psd").read_bytes()
        self.assertEqual(struct.unpack_from(">h", data, 70)[0], 3)
        self.assertIn("高精細ペン線".encode("utf-16be"), data)
        start = data.index(b"8BIMvmsk") + 12
        self.assertEqual(struct.unpack_from(">II", data, start), (3, 0))
        self.assertEqual(struct.unpack_from(">H", data, start + 60)[0], 0)

        plain = self.root / "no-marks.psd"
        print_page.write_page(self.input, plain, dict(self.options, flatPsd=False), [])
        self.assertIn(b"8BIMvmsk", plain.read_bytes())
        self.assertNotIn("トンボ".encode("utf-16be"), plain.read_bytes())

    def test_crop_marks_are_switchable_and_tiff_is_explicit(self):
        opts = dict(self.options, width=121, height=85, fit="exact", color="mono", dpi=100,
                    marks=[[1, 26, 9, 27], [110, 26, 120, 27]],
                    frame=dict(trimWidth=22, trimHeight=15, innerWidth=19, innerHeight=12, bleed=1))
        for name, extras in [("raw.tif", {}), ("stamp.tif", {"tiffMarks": True}),
                             ("art.psd", {}), ("flat.psd", {"flatPsd": True}), ("art.clip", {})]:
            print_page.write_page(self.input, self.root / name, {**opts, **extras}, [])
        with Image.open(self.root / "raw.tif") as raw, Image.open(self.root / "stamp.tif") as stamp:
            self.assertEqual(raw.mode, "1")
            self.assertNotEqual(raw.getpixel((115, 26)), 0)
            self.assertEqual(stamp.getpixel((115, 26)), 0)
            raw.load()
            for box in opts["marks"]:
                raw.paste(0, tuple(box))
            self.assertEqual(raw.tobytes(), stamp.tobytes())
        data = (self.root / "art.psd").read_bytes()
        self.assertEqual(struct.unpack_from(">HH", data, 22), (8, 1))
        self.assertEqual(struct.unpack_from(">h", data, 70)[0], 3)
        self.assertIn("トンボ".encode("utf-16be"), data)
        flat = (self.root / "flat.psd").read_bytes()
        self.assertEqual(struct.unpack_from(">HH", flat, 22), (1, 0))
        self.assertEqual(flat[62:68], bytes(6))
        with Image.open(self.root / "art.psd") as psd, Image.open(self.root / "raw.tif") as raw:
            self.assertEqual(psd.tobytes(), raw.convert("L").tobytes())
        doc = ClipDocument.load(str(self.root / "art.clip"))
        try:
            rows = [r for _, r, _ in doc.layer_tree()]
            self.assertEqual([(r["LayerName"], bool(r["LayerVisibility"])) for r in rows],
                             [("原稿", True), ("編集用のペン線（ベクター）", False), ("トンボ", False)])
            layer = raster.layer_render(doc.clip, doc.db, rows[-1]["MainId"])
            self.assertEqual(np.count_nonzero(layer[:, :, 3]), 18)
        finally:
            doc.db.close()
        for bad in ([[0, 0, 122, 2]], [[0, 0, 1, -1]], [["1", 1, 2, 2]], []):
            with self.assertRaisesRegex(ValueError, "invalid-frame"):
                print_page.write_page(self.input, self.root / "bad.tif", dict(opts, marks=bad, tiffMarks=True), [])

    def test_tiff_and_psd_flatten_without_leaks(self):
        hidden = dict(text="HIDDEN_PLACEHOLDER", font="ignored", left=0, top=50, size=12,
                      width=54, height=20, visible=False, vertical=False)
        for color, mode, depth in (("rgb", "RGB", 8), ("gray", "L", 8),
                                   ("mono", "1", 1), ("halftone", "1", 1)):
            with self.subTest(color=color):
                opts = dict(self.options, color=color)
                tiff = self.root / (color + ".tif")
                psd = self.root / (color + ".psd")
                png = self.root / (color + ".png")
                for path in (tiff, psd, png):
                    stats = print_page.write_page(self.input, path, opts, [self.erase, hidden])
                    self.assertEqual(stats["nativeTexts"], 0)
                    self.assertEqual(stats["bytes"], path.stat().st_size)
                    self.assertNotIn(b"REMOVED_PNG_COMMENT", path.read_bytes())
                    self.assertNotIn(hidden["text"].encode(), path.read_bytes())
                with Image.open(tiff) as image:
                    with Image.open(png) as check:
                        self.assertEqual(check.mode, mode)
                        self.assertEqual(check.size, image.size)
                        self.assertEqual(tuple(round(x) for x in check.info["dpi"]), (600, 600))
                        self.assertEqual(check.tobytes(), image.tobytes())
                    self.assertEqual(image.mode, mode)
                    self.assertEqual(image.info["dpi"], (600, 600))
                    self.assertEqual(image.tag_v2[259], 4 if depth == 1 else 8)
                    rgb = image.convert("RGB")
                    self.assertEqual(rgb.getpixel((1, 1)), (255, 255, 255))
                    self.assertEqual(rgb.getpixel((1, 55)), (0, 0, 0))
                    self.assertEqual(rgb.getpixel((96, 18)), (255, 255, 255))
                    if mode == "RGB":
                        self.assertEqual(rgb.getpixel((65, 18)), (207, 127, 167))
                    data = psd.read_bytes()
                    self.assertEqual(data[:4], b"8BPS")
                    self.assertEqual(struct.unpack_from(">IIHH", data, 14),
                                     (85, 121, depth, {"1": 0, "L": 1, "RGB": 3}[mode]))
                    self.assertEqual(struct.unpack_from(">IHHIHH", data, 46), (600 << 16, 1, 1, 600 << 16, 1, 1))
                    self.assertEqual(data[62:68], bytes(6))  # no layers, uncompressed
                    if depth == 1:
                        packed = np.frombuffer(data[68:], dtype=np.uint8).reshape(85, -1)
                        bits = np.unpackbits(packed, axis=1)[:, :121]
                        np.testing.assert_array_equal(bits == 0, np.asarray(image))
                    else:
                        with Image.open(psd) as decoded:
                            self.assertEqual(decoded.tobytes(), image.tobytes())

    def test_clip_default_expression_color(self):
        for mode, expected in (("rgb", (33, 0)), ("gray", (17, 1)),
                               ("mono", (17, 2)), ("halftone", (17, 2))):
            out = self.root / (mode + ".clip")
            print_page.write_page(self.input, out, dict(self.options, color=mode), [])
            doc = ClipDocument.load(str(out))
            try:
                self.assertEqual(tuple(doc.con.execute(
                    "SELECT CanvasDefaultChannelOrder, CanvasDefaultColorTypeIndex FROM Canvas"
                ).fetchone()), expected)
            finally:
                doc.db.close()

    def test_clip_pixel_alpha_and_preview(self):
        out = self.root / "page.clip"
        print_page.write_page(self.input, out, self.options, [self.erase])
        doc = ClipDocument.load(str(out))
        self.addCleanup(doc.db.close)
        self.assertEqual(doc.canvas, {"width": 121, "height": 85, "dpi": 600})
        layers = [row for _, row, _ in doc.layer_tree()]
        self.assertEqual([(r["LayerName"], bool(r["LayerVisibility"])) for r in layers],
                         [("原稿", True), ("編集用のペン線（ベクター）", False)])
        pixels = raster.layer_render(doc.clip, doc.db, layers[0]["MainId"])
        self.assertEqual(tuple(pixels[26, 50]), (160, 0, 80, 128))
        self.assertEqual(tuple(pixels[26, 96]), (0, 0, 0, 0))
        self.assertEqual(tuple(pixels[26, 1]), (255, 255, 255, 255))
        preview = doc.con.execute("select ImageData from CanvasPreview").fetchone()[0]
        with Image.open(io.BytesIO(preview)) as image:
            np.testing.assert_array_equal(np.asarray(image), pixels)
        self.assertNotIn(b"REMOVED_PNG_COMMENT", out.read_bytes())

    def test_reject_malformed_inputs_and_never_replace(self):
        out = self.root / "page.tif"
        for change in (dict(width=99), dict(dpi=True), dict(height=-1), dict(color="unknown"),
                       dict(width=16384, height=16384), dict(fit="stretch")):
            with self.assertRaises(ValueError):
                print_page.write_page(self.input, out, dict(self.options, **change), [])
        for change in (dict(left=-1), dict(height=86), dict(erase=1)):
            with self.assertRaises(ValueError):
                print_page.write_page(self.input, out, self.options, [dict(self.erase, **change)])
        with patch.object(print_page, "_tiff", side_effect=OSError("simulated disk full")):
            with self.assertRaises(OSError):
                print_page.write_page(self.input, out, self.options, [])
        self.assertEqual(list(self.root.iterdir()), [self.input])
        self.input.write_bytes(self.input.read_bytes()[:38])
        with self.assertRaises((OSError, SyntaxError, ValueError)):
            print_page.write_page(self.input, out, self.options, [])
        self.assertFalse(out.exists())
        out.write_bytes(b"existing")
        with self.assertRaises(ValueError):
            print_page.write_page(self.input, out, self.options, [])
        self.assertEqual(out.read_bytes(), b"existing")

    def test_composition_and_banded_screen(self):
        omitted = dict(self.erase, erase=False)
        path = self.root / "omitted.tif"
        print_page.write_page(self.input, path, self.options, [omitted] * 256)
        with Image.open(path) as output:
            self.assertEqual(output.getpixel((1, 1)), (0, 0, 0))
        strip = Image.fromarray(np.arange(10, dtype=np.uint8).reshape(1, 10))
        self.assertEqual(list(print_page._place(strip, 5, 1, "cover").tobytes()), [3, 4, 5, 6, 7])
        img = Image.new("L", (500, 100), 0)
        contained = print_page._place(img, 125, 125, "contain")
        self.assertEqual(contained.crop((0, 50, 125, 75)).getextrema(), (0, 0))
        self.assertEqual(contained.crop((0, 0, 125, 50)).getextrema(), (255, 255))
        self.assertEqual(print_page._place(img, 125, 125, "cover").getextrema(), (0, 0))
        samples = np.random.default_rng(42).integers(0, 256, (321, 417), dtype=np.uint8)
        samples[:, 208] = 0
        samples[:, 209] = 255
        gray = Image.fromarray(samples)
        expected = print_page._halftone(gray, rows=gray.height)
        for height in (1, 17, 127):
            screened = print_page._halftone(gray, rows=height)
            self.assertEqual(screened.tobytes(), expected.tobytes())
            self.assertEqual(screened.crop((208, 0, 209, 321)).getextrema(), (0, 0))
            self.assertEqual(screened.crop((209, 0, 210, 321)).getextrema(), (255, 255))

    def test_mipmaps_normalize_alpha_and_odd_edges(self):
        source = np.random.default_rng(73).integers(0, 256, (131, 47, 4), dtype=np.uint8)
        source[:2, :2] = 255
        source[64:66, :2, 3] = 0
        source[-1, -1] = (187, 54, 83, 200)
        actual = raster.halve(source)
        reference = np.zeros((66, 24, 4), dtype=np.uint8)
        for row in range(66):
            for col in range(24):
                tile = source[2*row:2*row+2, 2*col:2*col+2].astype(np.float64)
                alpha = tile[..., 3]
                reference[row, col, 3] = np.rint(alpha.mean())
                if alpha.sum():
                    value = np.average(tile[..., :3].reshape(-1, 3), weights=alpha.ravel(), axis=0)
                    reference[row, col, :3] = np.rint(value)
        np.testing.assert_array_equal(actual, reference)


if __name__ == "__main__":
    unittest.main()
