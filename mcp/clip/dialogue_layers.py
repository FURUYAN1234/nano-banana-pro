"""CLIP lettering shared by the original-size and manuscript exports."""
import base64
import io
import numpy as np
from PIL import Image
from scipy import ndimage
from clipvec.vector import Point, Stroke
from native_text import _cache, _TextPixels, add_native_text, list_fonts


def editable_spec(text, vertical, x, y, width, height):
    # Pick a real installed Japanese family. No substitute glyphs or system changes.
    families = set(list_fonts())
    choices = ("游明朝", "Yu Mincho", "游ゴシック", "Yu Gothic", "メイリオ",
               "Meiryo", "ＭＳ 明朝", "MS Mincho", "ＭＳ ゴシック", "MS Gothic",
               "Noto Serif JP", "Noto Sans JP")
    if not isinstance(text, str) or not text.strip() or len(text) > 400 or type(vertical) is not bool:
        return None
    lines = text.splitlines()
    if not lines or len(lines) > 24 or any(not line.strip() for line in lines):
        return None
    along, across = (height, width) if vertical else (width, height)
    size = int(min(2048, along / max(map(len, lines)), across / (1 + 1.2 * (len(lines)-1))))
    if size < 1:
        return None
    for family in choices:
        if family in families:
            spec = dict(text=text, vertical=vertical, left=x, top=y, width=width, height=height,
                        size=size, font=family, visible=False, erase=False)
            from native_text import render_text
            try:
                render_text(spec)
                return spec
            except ValueError as exc:
                if str(exc) not in ("font-missing-glyph", "font-unavailable", "text-overflow", "invalid-text"):
                    raise
    return None


def add_lettering(doc, template, letters):
    """The ink and text represent the same words. Only one starts visible."""
    result = []
    caches = []
    brush = doc.default_brush_id()
    doc.con.execute("UPDATE BrushStyle SET AntiAlias=1 WHERE MainId=?", (brush,))
    for index, (spec, pixels) in enumerate(letters, 1):
        x, y = spec["left"], spec["top"]
        # Letterforms include solid counters and dots. Use variable-length
        # black spans so that even tiny punctuation survives vector editing.
        alpha = pixels[:, :, 3]
        changes = np.diff(np.pad((alpha >= 100).astype(np.int8), ((0, 0), (1, 1))), axis=1)
        rows, lefts = np.nonzero(changes == 1)
        ends = np.nonzero(changes == -1)[1]
        if not len(rows) or len(rows) > 100000:
            raise ValueError("invalid-size")
        strokes = []
        for row, l, r in zip(rows.tolist(), lefts.tolist(), ends.tolist()):
            p = Point(x + l + .45, y + row + .5)
            q = Point(x + r - .45, y + row + .5)
            strokes.append(Stroke([p, q], radius=.72, brush_id=brush))
        prev, = doc.con.execute("SELECT MainId FROM Layer WHERE LayerNextIndex=?", (template,)).fetchone()
        layer = doc.add_vector_layer(f"台詞 {index}｜元の字形（ベクター）", template_layer_id=template, above=prev)
        doc.set_strokes(layer, strokes)
        doc.set_layer_props(layer, visible=True)
        caches.append((layer, _TextPixels(int(doc.canvas["width"]), int(doc.canvas["height"]), x, y, pixels)))
        native = add_native_text(doc, spec, below=template)
        label = f"台詞 {index}｜編集用文字　" + spec["text"].replace("\n", "")[:40]
        doc.con.execute("UPDATE Layer SET LayerName=? WHERE MainId=?", (label, native))
        result.append((layer, native, len(strokes)))
    doc.flush_vectors()
    for layer, tile in caches:
        _cache(doc, layer, tile, text_object=False)
    return result


def split_balloons(page, options, *, manual_texts=None):
    """Separate the bubbles in placed coordinates. Unmatched art stays intact."""
    width, height = page.size
    art = np.array(page.convert("RGBA"))
    body = np.zeros_like(art)
    letters = []
    owners=options.get("owners")
    if owners is not None:
        from panel_folders import owner
        options["bodyOwners"]=np.zeros_like(owners)
    place = options["placement"]
    for row in options["balloons"]:
        sw, sh = row["sourceWidth"], row["sourceHeight"]
        x, y, w, h = (row[k] for k in ("x", "y", "w", "h"))
        if not (0 <= x < x+w <= sw and 0 <= y < y+h <= sh and w*h <= 2000000):
            continue
        a = options.get("alignment") if options["fit"] == "match" else None
        def pos(v, axis, origin, length, total):
            if a:
                return round(a["anchor"][origin] + (v-a["rect"][axis])*a["scale"+axis.upper()])
            return round(place[origin] + v*place[length]/total)
        l, r = [pos(v, "x", "left", "width", sw) for v in (x, x+w)]
        t, b = [pos(v, "y", "top", "height", sh) for v in (y, y+h)]
        if not (0 <= l < r <= width and 0 <= t < b <= height and (r-l)*(b-t) <= 16000000):
            continue
        with Image.open(io.BytesIO(base64.b64decode(row["mask"], validate=True)), formats=("PNG",)) as im:
            if im.size != (w, h) or im.mode != "L":
                raise ValueError("invalid-image")
            mask = np.asarray(im.resize((r-l,b-t), Image.Resampling.NEAREST))
        area = art[t:b,l:r]
        covered = mask > 0
        if manual_texts is not None:
            # The manual text box has already been erased. Move the remaining
            # balloon pixels intact, without generating a second set of letters.
            glyph = mask == 255
            glyph_count = np.count_nonzero(glyph)
            if not glyph_count:
                continue
            for spec in manual_texts:
                if not spec.get("erase") or not spec.get("text"):
                    continue
                x0, y0 = spec["left"] - l, spec["top"] - t
                x1, y1 = x0 + spec["width"], y0 + spec["height"]
                if x1 <= 0 or y1 <= 0 or x0 >= r-l or y0 >= b-t:
                    continue
                # Require the majority of the recognised ink inside one confirmed box.
                if np.count_nonzero(glyph[max(0, y0):y1, max(0, x0):x1]) * 2 <= glyph_count:
                    continue
                segment = body[t:b, l:r]
                covered &= (segment[:, :, 3] == 0) & (area[:, :, 3] == 255)
                if owners is not None:
                    spec["folder"]=owner(owners,l,t,r-l,b-t)
                    options["bodyOwners"][t:b,l:r][covered]=spec["folder"]
                segment[covered] = area[covered]
                area[covered] = 255
                break
            continue
        ink = ndimage.binary_dilation(mask == 255, iterations=max(1, round(1.5*(r-l)/w))) & covered
        # Adjacent balloon outlines can touch or overlap after resampling.
        # Keep shared paper/outline pixels from the first cutout. Do not
        # cut a second glyph out of pixels that were already moved.
        occupied = body[t:b,l:r,3] > 0
        if not ink.any() or (ink & occupied).any():
            continue
        covered &= ~occupied
        # Include antialiased edges. Leave coloured artwork untouched.
        if np.percentile(np.ptp(area[ink, :3], axis=1), 95) > 22:
            continue
        ys, xs = np.where(ink)
        x0, x1, y0, y1 = int(xs.min()), int(xs.max()+1), int(ys.min()), int(ys.max()+1)
        spec = editable_spec(row["text"], row["vertical"], x0+l, y0+t, x1-x0, y1-y0)
        if not spec:
            continue
        # On white balloon paper the JPEG/scan fringe may extend past
        # the letter mask. Move these neutral tones with the glyph cache
        # so toggling it off leaves clean paper. Preserve art, tinted
        # backgrounds, outlines and pixels already owned by another cut.
        box = np.s_[y0:y1, x0:x1]
        rgb = area[box][:, :, :3]
        paper = covered[box] & ~ink[box]
        if paper.any():
            low = rgb.min(axis=2)
            if np.median(low[paper]) >= 247:
                # Near white, colour subsampling can leave a slight
                # violet or blue cast even around neutral black strokes.
                chroma = rgb.max(axis=2)-low
                ink[box] |= paper & (((low >= 220) & (chroma <= 6)) |
                                     ((low >= 240) & (chroma <= 12)))
        pixels = np.zeros((y1-y0, x1-x0, 4), np.uint8)
        glyph = ink[y0:y1,x0:x1]
        gray = np.asarray(Image.fromarray(area[y0:y1,x0:x1]).convert("L"))
        pixels[:, :, 3] = np.where(glyph, 255-gray, 0)
        if not (pixels[:, :, 3] >= 100).any():
            continue
        if owners is not None:
            spec["folder"]=owner(owners,l,t,r-l,b-t)
            options["bodyOwners"][t:b,l:r][covered]=spec["folder"]
        body[t:b,l:r][covered] = area[covered]
        body[t:b,l:r][ink] = 255
        area[covered] = 255
        letters.append((spec, pixels))
    return art, body, letters
