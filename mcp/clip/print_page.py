"""Write one print page. Only the supplied PNG and explicitly selected text are used."""
from __future__ import annotations

import base64
import hashlib
import io
import math
import os
import struct
import sys
import tempfile
from pathlib import Path

import numpy as np
from PIL import Image

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE), str(HERE / "clipvec")]

from clipvec import raster
from clipvec.document import ClipDocument
from print_marks import checked_marks, layered_psd, mark_layer


def _check(condition, message="invalid-print-page"):
    if not condition:
        raise ValueError(message)


def _validate(options, texts):
    _check(isinstance(options, dict) and isinstance(texts, list) and len(texts) <= 256)
    w, h, dpi = (options.get(k) for k in ("width", "height", "dpi"))
    _check(all(type(n) is int and 0 < n <= 16384 for n in (w, h)))
    _check(w * h <= 105_000_000 and type(dpi) is int and 72 <= dpi <= 1200)
    _check(options.get("fit") in ("exact", "contain", "cover", "inner", "match"))
    _check(options.get("color") in ("rgb", "gray", "mono", "halftone"))
    _check(all(type(options.get(k, False)) is bool for k in ("editable", "spread", "keepGlyphs", "flatPsd", "tiffMarks")))
    pixels = 0
    for spec in texts:
        _check(isinstance(spec, dict) and isinstance(spec.get("text"), str))
        x, y, tw, th = (spec.get(k) for k in ("left", "top", "width", "height"))
        _check(all(type(n) is int for n in (x, y, tw, th)))
        _check(0 <= x < x + tw <= w and 0 <= y < y + th <= h, "invalid-print-text-box")
        pixels += tw * th
        _check(tw * th <= 16_000_000 and pixels <= 105_000_000 and len(spec["text"]) <= 2000)
        _check(all(type(spec.get(k, False)) is bool for k in ("vertical", "visible", "erase")))
        if spec["text"]:
            size = spec.get("size")
            _check(spec["text"].strip() and type(size) in (int, float) and 1 <= size <= 2048)
            _check(isinstance(spec.get("font"), str) and 0 < len(spec["font"]) <= 256)
        # A new caption omitted from a text-free version has no source ink
        # to erase and is intentionally an empty, non-erasing record.
    return w, h, dpi


def _source(path, alpha):
    _check(path.is_file() and not path.is_symlink() and 45 <= path.stat().st_size <= 128 * 1024**2,
           "invalid-print-source")
    with path.open("rb") as fp:
        # Pillow silently reduces RGB16 to eight bits. Reject that conversion,
        # and reject a broken end marker even where the PNG verifier stops early.
        header = fp.read(25)
        fp.seek(-12, os.SEEK_END)
        _check(len(header) == 25 and header[24] <= 8
               and fp.read() == b"\x00\x00\x00\x00IEND\xaeB\x60\x82", "invalid-print-source")
        fp.seek(0)
        with Image.open(fp, formats=("PNG",)) as png:
            _check(png.width * png.height <= 32_000_000 and max(png.size) <= 16384
                   and not png.is_animated, "invalid-print-source")
            png.verify()
        fp.seek(0)
        with Image.open(fp, formats=("PNG",)) as png:
            _check(png.mode in ("1", "L", "LA", "P", "RGB", "RGBA"), "invalid-print-source")
            image = png.convert("RGBA")
    # PNG metadata and hidden colours of fully transparent pixels must not
    # survive in the printed image. Keep genuine transparency for CLIP.
    image.info.clear()
    mask = image.getchannel("A")
    if alpha:
        image.paste((0, 0, 0, 0), mask=mask.point([255] + [0] * 255))
        return image
    paper = Image.new("RGB", image.size, "white")
    paper.paste(image, mask=mask)
    return paper


def _frame_segments(source_size, start, span, dest_size, target, length):
    """Map each margin and the frame independently at exact pixel boundaries."""
    scale = length / span
    edges = ((0, target - start * scale), (start, target),
             (start + span, target + length),
             (source_size, target + length + (source_size - start - span) * scale))
    for (s0, d0), (s1, d1) in zip(edges, edges[1:]):
        a, b = max(0, math.floor(d0 + .5)), min(dest_size, math.floor(d1 + .5))
        if a < b and s0 < s1:
            # Clip a large overhang in source space. Do not allocate pixels
            # that would fall beyond the paper.
            yield s0, s1, a, b, max(0., -d0 / scale), min(s1 - s0, (dest_size - d0) / scale)


def _place(image, w, h, fit, alignment=None, owners=False):
    filter_mode = Image.Resampling.NEAREST if owners else Image.Resampling.LANCZOS
    if fit in ("inner", "match"):
        _check(isinstance(alignment, dict), "invalid-frame")
        rect, anchor = alignment["rect"], alignment["anchor"]
        x, y, rw, rh = (rect[k] for k in ("x", "y", "w", "h"))
        left, top, aw, ah = (anchor[k] for k in ("left", "top", "width", "height"))
        _check(all(type(n) is int for n in (x,y,rw,rh,left,top,aw,ah)) and
               0 <= x < x + rw <= image.width and 0 <= y < y + rh <= image.height and
               0 <= left < left + aw <= w and 0 <= top < top + ah <= h, "invalid-frame")
        if fit == "match":
            # A filter crossing a black rule into a white margin can move
            # either edge by a pixel on thresholding. Limit its support to
            # each region, preserving real artwork outside the four rules.
            page = Image.new(image.mode, (w, h), 0 if owners else "white")
            columns = list(_frame_segments(image.width, x, rw, w, left, aw))
            for v0, v1, y0, y1, t, b in _frame_segments(image.height, y, rh, h, top, ah):
                for u0, u1, x0, x1, l, r in columns:
                    tile = image.crop((u0, v0, u1, v1))
                    page.paste(tile.resize((x1-x0, y1-y0), filter_mode,
                                           box=(l, t, r, b)), (x0, y0))
            return page
        sx = sy = min(aw / rw, ah / rh)
        # Align the actual frame boundaries, including off-centre margins.
        # Never allocate a full resized image for a small source rectangle.
        ox, oy = left + (aw-rw*sx)/2 - x*sx, top + (ah-rh*sy)/2 - y*sy
        x0, y0 = max(0, math.floor(ox+.5)), max(0, math.floor(oy+.5))
        x1 = min(w, math.floor(ox+image.width*sx+.5))
        y1 = min(h, math.floor(oy+image.height*sy+.5))
        _check(x1 > x0 and y1 > y0, "invalid-frame")
        box = (max(0., (x0-ox)/sx), max(0., (y0-oy)/sy),
               min(image.width, (x1-ox)/sx), min(image.height, (y1-oy)/sy))
        placed = image.resize((x1-x0, y1-y0), filter_mode, box=box)
        if placed.size == (w,h):
            return placed
        page = Image.new(image.mode, (w,h), 0 if owners else "white")
        page.paste(placed, (x0,y0))
        return page
    if image.size == (w, h):
        return image
    _check(fit != "exact", "print-size-mismatch")
    # Crop in source coordinates so even an extremely wide image never
    # allocates an intermediate canvas wider than the requested page.
    if fit == "cover":
        scale = max(w / image.width, h / image.height)
        tw, th = (math.floor(d * scale + .5) for d in image.size)
        # Match the JS placement even when an odd number of pixels is cropped.
        x, y = -((w - tw) // 2), -((h - th) // 2)
        box = (x * image.width / tw, y * image.height / th,
               (x+w) * image.width / tw, (y+h) * image.height / th)
        return image.resize((w, h), filter_mode, box=box)
    scale = min(w / image.width, h / image.height)
    tw, th = (max(1, math.floor(d * scale + .5)) for d in image.size)
    placed = image.resize((tw, th), filter_mode)
    if placed.size == (w, h):
        return placed
    page = Image.new(image.mode, (w, h), 0 if owners else "white")
    page.paste(placed, ((w - tw) // 2, (h - th) // 2))
    return page


def _screen():
    # Same 45-degree lattice and tied rank thresholds as manga-print-halftone.js.
    y, x = np.indices((14, 14))
    scores = np.rint(1000 * (np.cos((x+y)*np.pi/7) + np.cos((y-x)*np.pi/7)))
    ordered = np.sort(scores.ravel())
    first = ordered.searchsorted(scores, side="left")
    end = ordered.searchsorted(scores, side="right")
    return np.floor(255 * (first + end) / (2 * scores.size) + .5).astype(np.uint8)


def _halftone(gray, rows=96):
    """Screen a continuous-tone page once, in global coordinates across both pages."""
    w, h = gray.size
    result = Image.new("1", gray.size, 1)
    screen = _screen()
    x = np.arange(w, dtype=np.int32)[None, :]
    for top in range(0, h, rows):
        bottom = min(h, top + rows)
        start = max(0, top - 7)
        band = np.asarray(gray.crop((0, start, w, min(h, bottom + 7))))
        y = np.arange(top, bottom, dtype=np.int32)[:, None]
        u, v = (x+y+7) // 14, (y-x+7) // 14
        cx, cy = ((u-v)*7).clip(0, w-1), ((u+v)*7).clip(0, h-1)
        tone = band[cy-start, cx].astype(np.int16)
        level = np.where(tone >= 235, 255, np.where(tone <= 20, 0, ((tone-2)//24)*24+14))
        raw = band[top-start:bottom-start]
        white = level > screen[y % 14, x % 14]
        # Keep solid linework, white paper and high-contrast narrow strokes.
        white[(raw <= 20) | ((raw < 156) & (raw < tone-28))] = False
        white[raw >= 240] = True
        packed = np.packbits(white, axis=1).tobytes()
        result.paste(Image.frombytes("1", (w, bottom - top), packed), (0, top))
    return result


def _art(source, size, options, texts, clip):
    color = options["color"]
    keep_alpha = clip and color in ("rgb", "gray")
    image = _source(source, keep_alpha)
    if options.get("contentBox") and options["fit"] in ("inner", "match"):
        # Mask before resampling to keep even the faint outer stroke out of
        # all five formats. Do not crop or translate the original coordinates.
        x, y, w, h = (options["contentBox"][key] for key in ("x", "y", "w", "h"))
        rect = options["alignment"]["rect"]
        _check(all(type(v) is int for v in (x, y, w, h))
               and 0 <= x <= rect["x"] < rect["x"]+rect["w"] <= x+w <= image.width
               and 0 <= y <= rect["y"] < rect["y"]+rect["h"] <= y+h <= image.height,
               "invalid-frame")
        image.paste("white", (0, 0, image.width, y))
        image.paste("white", (0, y+h, image.width, image.height))
        image.paste("white", (0, y, x, y+h))
        image.paste("white", (x+w, y, image.width, y+h))
    if color != "rgb":
        image = image.convert("LA" if keep_alpha else "L")
    page = _place(image, *size, options["fit"], options.get("alignment"))
    if options.get("titleFit"):
        spec = options["titleFit"]
        src, old, dest = (spec[k] for k in ("source", "original", "target"))
        tile = image.crop((src["x"], src["y"], src["x"]+src["w"], src["y"]+src["h"]))
        if spec.get("eraseBand"):
            end = spec["eraseBand"]["height"]
            _check(type(end) is int and 0 < end <= options["alignment"]["anchor"]["top"], "invalid-frame")
            page.paste("white", (0, 0, page.width, end))
        page.paste("white", (old["left"], old["top"], old["left"]+old["width"], old["top"]+old["height"]))
        page.paste(tile.resize((dest["width"], dest["height"]), Image.Resampling.LANCZOS),
                   (dest["left"], dest["top"]))
    for spec in texts:
        if spec.get("erase"):
            x, y = spec["left"], spec["top"]
            page.paste("white", (x, y, x + spec["width"], y + spec["height"]))
    if color == "mono":
        return page.convert("1", dither=Image.Dither.NONE)
    if color == "halftone":
        return _halftone(page)
    return page


def _paint(page, texts):
    for spec in texts:
        if not spec["text"] or not spec.get("visible", True):
            continue
        from native_text import render_text
        glyphs = render_text(spec)
        _check(glyphs.mode == "RGBA" and glyphs.size == (spec["width"], spec["height"]),
               "invalid-print-text-render")
        x, y = spec["left"], spec["top"]
        crop = page.crop((x, y, x + glyphs.width, y + glyphs.height)).convert("RGBA")
        crop.alpha_composite(glyphs)
        page.paste(crop.convert(page.mode, dither=Image.Dither.NONE), (x, y))


def _bands(image, height=128):
    for top in range(0, image.height, height):
        yield image.crop((0, top, image.width, min(image.height, top + height)))


def _png(page, path, dpi):
    # Fresh export. Do not copy the source's text, EXIF or working metadata.
    page.save(path, "PNG", dpi=(dpi, dpi), pnginfo=None, exif=b"", icc_profile=None)
    with Image.open(path, formats=("PNG",)) as result:
        _check(result.size == page.size and result.mode == page.mode and result.n_frames == 1
               and all(abs(value - dpi) < 0.013 for value in result.info["dpi"])
               and not result.text and not result.getexif(), "print-png-header")
        for actual, expected in zip(_bands(result), _bands(page), strict=True):
            _check(actual.tobytes() == expected.tobytes(), "print-png-pixels")


def _fitted_ink(page, source):
    from print_ink import editable_ink
    w, h = page.size
    with Image.open(source) as original:
        # Ink fitting at source density avoids tracing an upsampled 600 dpi
        # screen or allocating a 100-MP floating-point distance transform.
        scale = min(1., max(original.width/w, original.height/h),
                    math.sqrt(original.width * original.height / (w * h)))
    sw, sh = max(1, round(w*scale)), max(1, round(h*scale))
    art = page.convert("L") if page.mode == "1" else page
    if art.size != (sw, sh):
        art = art.resize((sw, sh), Image.Resampling.LANCZOS)
    lines, clean = editable_ink(np.asarray(art.convert("RGBA")), None)
    del clean, art
    return lines, sw, sh


def _clip_ink(doc, art, page, source):
    from print_ink import Point, Stroke
    lines, sw, sh = _fitted_ink(page, source)
    if not lines:
        return None, 0
    sx, sy = page.width / sw, page.height / sh
    vector = doc.add_vector_layer("編集用のペン線（ベクター）", above=art)
    doc.set_layer_props(vector, visible=False)
    brush = doc.default_brush_id()
    strokes = []
    for line in lines:
        radius = float(max(line[:, 2]))
        points = [Point(float(x)*sx, float(y)*sy, width=float(r)/radius, opacity=float(a))
                  for x, y, r, a in line]
        strokes.append(Stroke(points, color=(0, 0, 0), radius=radius*math.sqrt(sx*sy), brush_id=brush))
    doc.set_strokes(vector, strokes)
    return vector, len(strokes)


def _svg(page, path, dpi, source, options):
    from print_ink import _path
    from xml.etree import ElementTree
    w, h = page.size
    lines, sw, sh = _fitted_ink(page, source)
    mm_w = options.get("paperWidth", w*25.4/dpi)
    if options.get("spread") and "paperWidth" in options:
        mm_w *= 2
    mm_h = options.get("paperHeight", h*25.4/dpi)
    _check(all(type(n) in (float,int) and 0 < n < 10000 for n in (mm_w,mm_h)))
    png = io.BytesIO()
    page.save(png, format="PNG", dpi=(dpi,dpi))
    start = (f'<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" '
             f'width="{mm_w:.6f}mm" height="{mm_h:.6f}mm" viewBox="0 0 {w} {h}" data-dpi="{dpi}">'
             f'<image id="print" width="{w}" height="{h}" xlink:href="data:image/png;base64,')
    with path.open("xb") as f:
        if options.get("owners") is not None:
            start=start.replace('id="print"','id="print" style="display:none"')
        f.write(start.encode("ascii"))
        f.write(base64.b64encode(png.getbuffer()))
        f.write((f'"/><g id="editable-ink" display="none" fill="black" '
                 f'transform="scale({w/sw:.10f} {h/sh:.10f})">').encode("ascii"))
        for line in lines:
            stroke = _path(line)
            f.write(('<path d="' + stroke["d"] + '" opacity="' + str(stroke["opacity"]) + '"/>').encode("ascii"))
        f.write(b'</g>')
        owners=options.get("owners")
        if owners is not None:
            from panel_folders import _name
            for i in sorted(map(int,np.unique(owners))):
                alpha=Image.fromarray((owners==i).astype("uint8")*255)
                box=alpha.getbbox()
                tile=page.crop(box).convert("RGBA")
                tile.putalpha(alpha.crop(box))
                buf=io.BytesIO()
                tile.save(buf,format="PNG")
                f.write((f'<g xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" inkscape:groupmode="layer" '
                         f'inkscape:label="{_name(i)}" id="panel-{i}"><image x="{box[0]}" y="{box[1]}" '
                         f'width="{tile.width}" height="{tile.height}" xlink:href="data:image/png;base64,').encode("utf8"))
                f.write(base64.b64encode(buf.getbuffer()))
                f.write(b'"/></g>')
        f.write(b'</svg>')
    doc = ElementTree.parse(path).getroot()
    _check(doc.get("viewBox") == f"0 0 {w} {h}" and len(doc[1]) == len(lines), "invalid-print-svg")
    uri = doc[0].get("{http://www.w3.org/1999/xlink}href")
    _check(base64.b64decode(uri.split(",",1)[1],validate=True) == png.getvalue(), "invalid-print-svg")


def _tiff(page, path, dpi):
    compression = "group4" if page.mode == "1" else "tiff_adobe_deflate"
    page.save(path, "TIFF", dpi=(dpi, dpi), compression=compression, tiffinfo={274: 1})
    with Image.open(path, formats=("TIFF",)) as result:
        _check(result.size == page.size and result.mode == page.mode and result.n_frames == 1
               and result.info.get("dpi") == (dpi, dpi) and result.tag_v2.get(274) == 1
               and result.tag_v2[259] == (4 if page.mode == "1" else 8), "print-tiff-header")
        for actual, expected in zip(_bands(result), _bands(page), strict=True):
            _check(actual.tobytes() == expected.tobytes(), "print-tiff-pixels")


def _psd(page, path, dpi):
    """Flattened PSD v1, DPI resource 1005, no layer, history or source records."""
    mode, depth, channels = {"1": (0, 1, 1), "L": (1, 8, 1), "RGB": (3, 8, 3)}[page.mode]
    header = struct.pack(">4sH6xHIIHHI", b"8BPS", 1, channels, page.height, page.width, depth, mode, 0)
    resolution = struct.pack(">IHHIHH", dpi << 16, 1, 1, dpi << 16, 1, 1)
    resource = struct.pack(">4sH2xI", b"8BIM", 1005, len(resolution)) + resolution
    prefix = header + struct.pack(">I", len(resource)) + resource + struct.pack(">IH", 0, 0)
    with path.open("wb") as fp:
        fp.write(prefix)
        for channel in range(channels):
            for band in _bands(page):
                if page.mode == "1":
                    # Photoshop bitmap mode stores a set bit for black ink.
                    fp.write(band.tobytes("raw", "1;I"))
                else:
                    fp.write(band.getchannel(channel).tobytes())
    with path.open("rb") as fp:
        _check(fp.read(len(prefix)) == prefix, "print-psd-header")
        for channel in range(channels):
            for band in _bands(page):
                if page.mode == "1":
                    data = fp.read(((band.width + 7) // 8) * band.height)
                    actual = Image.frombytes("1", band.size, data, "raw", "1;I")
                    _check(actual.tobytes() == band.tobytes(), "print-psd-bitmap")
                else:
                    data = fp.read(band.width * band.height)
                    _check(data == band.getchannel(channel).tobytes(), "print-psd-pixels")
        _check(not fp.read(1), "print-psd-trailing-data")


def _preview(page):
    # EX's book view reads a canvas mip level before any page has opened.
    # An arbitrary thumbnail scale can leave that view blank. A pixel-based
    # 6071 x 8598 canvas resaved by EX uses the 1518 x 2150 level.
    w, h = page.size
    while max(w, h) > 4096:
        w, h = (w + 1) // 2, (h + 1) // 2
    preview = page.convert("L") if page.mode == "1" else page
    if (w, h) != page.size:
        preview = preview.resize((w, h), Image.Resampling.LANCZOS, reducing_gap=2)
    data = io.BytesIO()
    # Only the embedded screen preview is 72 dpi. The Canvas keeps its print dpi.
    preview.convert("RGBA").save(data, format="PNG", dpi=(72, 72))
    return preview.size, data.getvalue()


def _digest(array):
    digest = hashlib.sha256()
    for index in range(0, array.shape[0], 64):
        digest.update(np.ascontiguousarray(array[index:index+64]))
    return digest.digest()


def _clip(page, path, source, options, texts):
    from print_book import canvas_color, set_page_frame
    w, h = page.size
    dpi = options["dpi"]
    doc = ClipDocument.new(w, h, dpi=dpi)
    editable = options.get("editable", False)
    try:
        set_page_frame(doc.con, w, h, dpi, options.get("frame"), options.get("spread", False), options)
        template = doc.vector_layers()[0].layer_id
        letters, lettering, body = [], [], None
        if options.get("balloons"):
            from dialogue_layers import split_balloons
            rgba, body, letters = split_balloons(page, options, manual_texts=texts if editable else None)
            if not letters and not body[:, :, 3].any():
                body = None
        else:
            rgba = np.asarray(page if page.mode == "RGBA" else page.convert("RGBA"))
        expected = _digest(rgba)
        art = doc.add_raster_layer("原稿", rgba, below=template)
        # Trace the separated artwork, keeping lettering out of the drawing layer.
        ink_id, ink_count = _clip_ink(doc, art, Image.fromarray(rgba) if body is not None else page, source)
        owners=options.get("owners")
        if owners is None:
            del rgba
        expression = canvas_color(options)["CanvasDefaultColorTypeIndex"]
        doc.con.execute("UPDATE Layer SET LayerColorTypeIndex=? WHERE MainId=?", (expression, art))
        doc.con.execute("UPDATE LayerThumbnail SET ThumbnailColorTypeIndex=?, "
                        "ThumbnailPrewviewColorTypeIndex=? WHERE LayerId=?", (expression, expression, art))
        native = []
        current = art
        marks = checked_marks(options)
        mark_id = None
        bubble_id = None
        if body is not None:
            bubble_id = doc.add_raster_layer("吹き出し", body, below=template)
            expected_body = _digest(body)
            if owners is None:
                del body
        if letters:
            from dialogue_layers import add_lettering
            lettering = add_lettering(doc, template, letters)
        if editable:
            for spec in texts:
                if spec["text"]:
                    from native_text import add_native_text
                    layer = add_native_text(doc, spec, below=template)
                    visible = spec.get("visible", True)
                    native.append((layer, visible))
                    if visible:
                        current = layer
            if native and options.get("keepGlyphs"):
                from print_glyphs import add_glyphs
                add_glyphs(doc, source, options, texts, above=native[-1][0])
            _paint(page, texts)
        if marks:
            pixels = mark_layer(page.size, marks)
            expected_marks = _digest(pixels)
            mark_id = doc.add_raster_layer("トンボ", pixels, below=template)
            del pixels
            doc.con.execute("UPDATE Layer SET LayerVisibility=0 WHERE MainId=?", (mark_id,))
        doc.remove_layer(template)
        doc.con.execute("UPDATE Canvas SET CanvasCurrentLayer=?", (current,))
        doc.con.execute("UPDATE Layer SET LayerSelect=(MainId=?)", (current,))
        if owners is not None:
            from panel_folders import organize, owner
            assignments={}
            for (vid,tid,_),(spec,pixels) in zip(lettering,letters,strict=True):
                assignments[vid]=assignments[tid]=spec.get("folder") or owner(owners,spec["left"],spec["top"],pixels.shape[1],pixels.shape[0])
            for (lid,_),spec in zip(native,[t for t in texts if t["text"]] if editable else [],strict=True):
                assignments[lid]=spec.get("folder") or owner(owners,spec["left"],spec["top"],spec["width"],spec["height"])
            proof=organize(doc,owners,art,rgba,assignments,body=body,body_id=bubble_id,marks=mark_id,
                           body_map=options.get("bodyOwners") if body is not None else None)
            del rgba,body
        preview_size, preview = _preview(page)
        doc.con.execute("UPDATE CanvasPreview SET ImageWidth=?, ImageHeight=?, ImageData=?",
                        (*preview_size, preview))
        doc.save(str(path))
    finally:
        doc.db.close()
    del doc
    check = ClipDocument.load(str(path))
    try:
        _check(check.con.execute("PRAGMA integrity_check").fetchone()[0] == "ok", "print-clip-database")
        _check(check.canvas == {"width": w, "height": h, "dpi": dpi}, "print-clip-size")
        canvas = dict(check.con.execute("SELECT * FROM Canvas").fetchone())
        _check(all(canvas[k] == v for k, v in canvas_color(options).items()), "print-clip-color")
        _check(check.con.execute("SELECT LayerColorTypeIndex FROM Layer WHERE MainId=?",
                                 (art,)).fetchone()[0] == expression, "print-clip-art-color")
        ids = {art, *(lid for lid, _ in native)}
        layers = [row for _, row, _ in check.layer_tree()]
        order = [(row["MainId"], bool(row["LayerVisibility"])) for row in layers if row["MainId"] in ids]
        if owners is None:
            _check(order == [(art, True), *native], "print-clip-layers")
        else:
            from panel_folders import verify_folders
            verify_folders(check,proof)
            _check(sorted(order)==sorted([(art,False),*native]),"print-clip-panel-layers")
            ids.update(proof[0])
            ids.update(proof[1])
        if bubble_id is not None:
            ids.add(bubble_id)
            visibility = {row["MainId"]: bool(row["LayerVisibility"]) for row in layers}
            _check(visibility[bubble_id]==(owners is None) and _digest(raster.layer_render(check.clip, check.db, bubble_id)) == expected_body,
                   "print-clip-balloons")
            for (vector_id, text_id, count), (spec, _) in zip(lettering, letters, strict=True):
                ids.add(vector_id)
                text, = check.con.execute("SELECT TextLayerString FROM Layer WHERE MainId=?", (text_id,)).fetchone()
                _check(visibility[vector_id] and not visibility[text_id] and text == spec["text"].encode()
                       and len(check.vector_layer(vector_id).strokes) == count, "print-clip-lettering")
        _check(all(not row["LayerVisibility"] for row in layers if row["MainId"] not in ids),
               "print-clip-hidden-layers")
        if ink_id is not None:
            _check(len(check.vector_layer(ink_id).strokes) == ink_count, "print-clip-ink")
        if native:
            actual_text = [row["TextLayerString"] for row in layers if row["TextLayerString"] is not None]
            expected_text = [spec["text"].replace("\r\n", "\n").replace("\r", "\n").encode()
                             for spec in texts if spec["text"]]
            _check(actual_text == expected_text if owners is None else sorted(actual_text)==sorted(expected_text), "print-clip-text")
        actual = check.con.execute("SELECT ImageWidth, ImageHeight, ImageData FROM CanvasPreview").fetchone()
        _check(tuple(actual) == (*preview_size, preview), "print-clip-preview")
        rendered = raster.layer_render(check.clip, check.db, art)
        _check(rendered is not None and rendered.shape == (h, w, 4)
               and _digest(rendered) == expected, "print-clip-pixels")
        del rendered
        if mark_id is not None:
            _check(layers[-1]["MainId"] == mark_id and layers[-1]["LayerName"] == "トンボ"
                   and not layers[-1]["LayerVisibility"], "print-clip-crop-layer")
            _check(_digest(raster.layer_render(check.clip, check.db, mark_id)) == expected_marks,
                   "print-clip-crop-pixels")
    finally:
        check.db.close()
    return len(native) + len(lettering)


def write_page(source: Path, path: Path, options: dict, texts: list) -> dict:
    """Produce a verified new file. A failure never replaces an existing page."""
    source, path = Path(source), Path(path)
    w, h, dpi = _validate(options, texts)
    marks = checked_marks(options)
    suffix = path.suffix.lower()
    _check(suffix in (".clip", ".tif", ".tiff", ".psd", ".png", ".svg"), "invalid-print-format")
    _check(not path.exists() and not path.is_symlink(), "print-output-exists")
    clip = suffix == ".clip"
    # Keep clipvec's own .tmp as well as the verified candidate in a private
    # staging directory. A disk-full or readback error cannot leave a partial page.
    with tempfile.TemporaryDirectory(dir=path.parent) as work:
        staged = Path(work) / ("page" + suffix)
        page = _art(source, (w, h), options, texts, clip)
        if not (clip and options.get("editable")):
            _paint(page, texts)
        if options.get("panelMap"):
            encoded = base64.b64decode(options["panelMap"],validate=True)
            with Image.open(io.BytesIO(encoded),formats=("PNG",)) as mask, Image.open(source) as ref:
                _check(mask.size==ref.size and mask.mode=="L" and mask.width*mask.height<=32000000)
                placed = _place(mask,w,h,options["fit"],options.get("alignment"),owners=True)
                owners = np.array(placed)
                _check(owners.max()<=9 and np.any((owners>0)&(owners<9)), "invalid-frame")
                if options.get("titleFit"):
                    dest=options["titleFit"]["target"]
                    x,y=dest["left"],dest["top"]
                    owners[y:y+dest["height"],x:x+dest["width"]]=0
                options={**options,"owners":owners}
        native = 0
        if clip:
            native = _clip(page, staged, source, options, texts)
        elif suffix == ".psd" and not options.get("flatPsd", not marks):
            layered_psd(page, staged, dpi, marks, _fitted_ink(page, source), options.get("owners"))
        elif suffix == ".psd":
            _psd(page, staged, dpi)
        elif suffix == ".png":
            _png(page, staged, dpi)
        elif suffix == ".svg":
            _svg(page, staged, dpi, source, options)
        else:
            if options.get("tiffMarks"):
                for box in marks:
                    page.paste(0, tuple(box))
            _tiff(page, staged, dpi)
        size = staged.stat().st_size
        if os.name == "nt":
            staged.rename(path)  # Windows refuses an existing destination.
        else:
            os.link(staged, path)
        page.close()
    return {"width": w, "height": h, "dpi": dpi, "color": options["color"],
            "bytes": size, "nativeTexts": native, "format": suffix[1:]}
