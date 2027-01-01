"""Build a CLIP STUDIO document from the manga app's separated page."""
import hashlib
import io
import json
import struct
import sys
import zlib
from contextlib import ExitStack
from pathlib import Path

import numpy as np
from PIL import Image, __version__ as pillow_version
from packaging.version import Version
from scipy import ndimage

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE), str(HERE / "clipvec")]

from clip_brush import brush_opacity, brush_radii, prepare_brush_lines
from clip_strokes import split_ink
from clipvec.document import ClipDocument
from clipvec.raster import layer_render
from clipvec.vector import Point, Stroke


def read_page(stream, lettering=None, panels=None):
    size, = struct.unpack("<I", stream.read(4))
    if not 0 < size <= 32_768:
        raise ValueError("invalid-image")
    manifest = json.loads(stream.read(size))
    width, height = manifest["width"], manifest["height"]
    if (not all(type(n) is int and 0 < n <= 8192 for n in (width, height))
            or width * height > 16_000_000):
        raise ValueError("invalid-image")
    records = manifest["records"]
    if not 1 <= len(records) <= 65:
        raise ValueError("invalid-image")
    pixels = 0
    for i, record in enumerate(records):
        name, left, top, length = (record[k] for k in ("name", "left", "top", "bytes"))
        if (not isinstance(name, str) or not 0 < len(name) <= 80 or any(ord(c) < 32 for c in name)
                or not all(type(n) is int for n in (left, top, length))
                or min(left, top) < 0 or not 0 < length <= 64 * 1024 * 1024):
            raise ValueError("invalid-image")
        data = stream.read(length)
        if len(data) != length:
            raise ValueError("invalid-image")
        with Image.open(io.BytesIO(data), formats=("PNG",)) as image:
            w, h = image.size
            pixels += w * h
            if (left + w > width or top + h > height or pixels > 24_000_000
                    or (i == 0 and (left, top, w, h) != (0, 0, width, height))):
                raise ValueError("invalid-image")
            rgba = np.asarray(image.convert("RGBA"))
        if lettering is not None and i and "dialogue" in record:
            item = record["dialogue"]
            if not isinstance(item, dict) or not isinstance(item.get("text"), str) or type(item.get("vertical")) is not bool:
                raise ValueError("invalid-image")
            lettering.append(item)
        if panels is not None and i and "panel" in record:
            folder=record["panel"]
            if type(folder) is not int or not 1<=folder<=9:
                raise ValueError("invalid-panel-map")
            panels.setdefault("labels",{})[name.split("｜")[0]]=folder
            if "dialogue" in record:
                item["folder"]=folder
        yield width, height, name, left, top, rgba
    material_size = manifest.get("materialBytes", 0)
    if type(material_size) is not int or not 0 <= material_size <= width*height*2 + 65536:
        raise ValueError("invalid-image")
    materials = None
    if material_size:
        encoded = stream.read(material_size)
        if len(encoded) != material_size:
            raise ValueError("invalid-image")
        with Image.open(io.BytesIO(encoded), formats=("PNG",)) as image:
            if image.size != (width, height) or image.mode != "L":
                raise ValueError("invalid-image")
            materials = np.asarray(image)
            if np.any((materials & 127) > 12):
                raise ValueError("invalid-image")
    mask_size = manifest.get("panelBytes", 0)
    if type(mask_size) is not int or not 0 <= mask_size <= width*height*2 + 65536:
        raise ValueError("invalid-panel-map")
    if mask_size:
        with Image.open(io.BytesIO(stream.read(mask_size)), formats=("PNG",)) as image:
            if image.size != (width,height) or image.mode != "L":
                raise ValueError("invalid-panel-map")
            owners = np.asarray(image)
            if owners.max()>9 or not ((owners>0)&(owners<9)).any():
                raise ValueError("invalid-panel-map")
            if panels is not None:
                panels.update(mask=owners,hide=manifest.get("hideDialogue") is True)
    size = manifest["productionBytes"]
    if type(size) is not int or not 0 <= size <= 2_000_000:
        raise ValueError("invalid-image")
    production = stream.read(size)
    if len(production) != size or stream.read(1):
        raise ValueError("invalid-image")
    if production:
        json.loads(production)
    return production, materials


METADATA_NAME = "制作情報（FURU・非表示）"
METADATA_MAGIC = b"FURUMANGA1"


def embed_production(document, payload, shape, below):
    compressed = zlib.compress(payload)
    raw = METADATA_MAGIC + struct.pack("<I", len(compressed)) + hashlib.sha256(payload).digest() + compressed
    height, width = shape[:2]
    rows = (len(raw) + width * 3 - 1) // (width * 3)
    if rows > height:
        raise ValueError("metadata-too-large")
    rgb = np.zeros((rows, width, 3), dtype=np.uint8)
    rgb.reshape(-1)[:len(raw)] = np.frombuffer(raw, dtype=np.uint8)
    rgba = np.zeros(shape, dtype=np.uint8)
    rgba[:rows, :, :3] = rgb
    rgba[:rows, :, 3] = 255
    layer = document.add_raster_layer(METADATA_NAME, rgba, below=below)
    document.set_layer_props(layer, visible=False)


def read_production(document):
    for _, layer, _ in document.layer_tree():
        if layer["LayerName"] != METADATA_NAME:
            continue
        pixels = layer_render(document.clip, document.db, layer["MainId"])
        rgb = np.ascontiguousarray(pixels[:, :, :3]).reshape(-1)
        header = len(METADATA_MAGIC) + 4 + 32
        if rgb[:len(METADATA_MAGIC)].tobytes() != METADATA_MAGIC:
            raise ValueError("readback-failed")
        length, = struct.unpack("<I", rgb[len(METADATA_MAGIC):len(METADATA_MAGIC) + 4].tobytes())
        if not 0 < length <= min(2_010_000, len(rgb) - header):
            raise ValueError("readback-failed")
        decoder = zlib.decompressobj()
        payload = decoder.decompress(rgb[header:header + length].tobytes(), 2_000_001)
        if (len(payload) > 2_000_000 or not decoder.eof
                or hashlib.sha256(payload).digest() != rgb[header - 32:header].tobytes()):
            raise ValueError("readback-failed")
        return payload
    return b""


def _restore_ink_colour(art, owners, clean):
    """Fill fully lifted dark strokes from nearby colour in the editing copy only."""
    # Bound scratch space on large pages. A halo keeps strip edges seamless.
    radius = 5
    for top in range(0, len(art), 256):
        end = min(len(art), top + 256)
        start = max(0, top - radius)
        band = slice(start, end + radius)
        core = slice(top - start, end - start)
        rgb = art[band, :, :3]
        roles = owners[band]
        colour = (roles >= 8) & (np.ptp(rgb, axis=2) >= 18)
        if not colour.any():
            continue
        target = clean[top:end, :, :3]
        # Keep paper, retained ink, pale strokes and the original material stack intact.
        lifted = ((roles[core] == 2) & (rgb[core].max(axis=2) <= 64)
                  & (target.min(axis=2) == 255))
        if not lifted.any():
            continue
        size = 2 * radius + 1
        def mean(values):
            return ndimage.uniform_filter(values, size=size, mode="constant", output=np.float32)[core]
        support = mean(colour)
        # Avoid bleeding isolated specks over the paper or across a panel gutter.
        fill = lifted & (support >= 0.10) & (support > mean(roles == 1))
        if fill.any():
            for c in range(3):
                channel = mean(rgb[:, :, c] * colour)
                target[:, :, c][fill] = np.rint(channel[fill] / support[fill]).clip(0, 255)


def editable_ink(art, materials):
    """Build a separate editing pair. Never modify source or archived material layers."""
    if materials is None or not np.all(art[:, :, 3] == 255):
        # Legacy pages lack ownership. For transparent art, never insert white paper.
        gray = np.asarray(Image.fromarray(art).convert("L"), dtype=np.int16)
        alpha = np.minimum(np.clip((192 - gray) * 3, 0, 255).astype(np.uint8), art[:, :, 3])
        lines, residual = split_ink(alpha)
        represented = (alpha >= 64) & (residual == 0)
        clean = art.copy()
        if represented.any() and not represented.all():
            y, x = ndimage.distance_transform_edt(represented, return_distances=False, return_indices=True)
            clean[represented] = art[y[represented], x[represented]]
        for line in lines:
            radii = brush_radii(line)
            line[:, 3] = brush_opacity(line, radii)
            line[:, 2] = radii
        return lines, clean

    # Low seven bits encode material ID + 1. The guide bit never owns ink.
    owners = materials & 127
    roles = ("Paper", "Ink", "Solid", "Dots", "Hatching", "Wash", "Detail",
             "Base", "Shadow 1", "Shadow 2", "Light", "Color line")
    ink = np.zeros_like(art)
    # Match Nazori's luma and colour-loss check, using bounded scratch space.
    chromatic = 0
    lost = np.zeros_like(owners, dtype=bool)
    for top in range(0, len(art), 128):
        rows = slice(top, top + 128)
        rgb = art[rows, :, :3]
        chromatic += np.count_nonzero(np.ptp(rgb, axis=2) >= 18)
        r, g, b = rgb.astype(np.uint16).transpose(2, 0, 1)
        luma = ((54*r + 183*g + 19*b + 128) >> 8).astype(np.uint8)
        pen = owners[rows] == 2
        lost[rows] = pen & (np.abs(rgb.astype(np.int16) - luma[:, :, None]).max(axis=2) > 8)
        ink[rows, :, 3] = np.where(pen & ~lost[rows], 255 - luma, 0)
    owners[lost] = 12 if chromatic > max(3, .004 * owners.size) else 7

    def record(role, pixels, *, hidden=False, x=0, y=0):
        return (dict(separation=role, hidden=hidden, left=x, top=y,
                     width=pixels.shape[1], height=pixels.shape[0]), pixels)

    records = [record("Ink", ink)]
    bounds = ndimage.find_objects(owners, max_label=len(roles))
    for index in range(2, len(roles)):
        box = bounds[index]
        if box is None:
            continue
        take = owners[box] == index + 1
        pixels = np.zeros_like(art[box])
        pixels[take] = art[box][take]
        records.append(record(roles[index], pixels, x=box[1].start, y=box[0].start))
    records.extend([record("source", art, hidden=True), record("Paper", np.full_like(art, 255))])
    lines, residual = prepare_brush_lines(records)

    # The source materials do not overlap. Bake only their retained opacity
    # into the editing underlay, leaving the original paper texture intact.
    clean = records[-1][1]
    paper = owners == 1
    clean[paper] = art[paper]
    for layer, pixels in records[1:-2]:
        y, x = layer["top"], layer["left"]
        target = clean[y:y+len(pixels), x:x+pixels.shape[1], :3]
        for top in range(0, len(pixels), 128):
            rows = slice(top, top + 128)
            part = pixels[rows]
            alpha = part[:, :, 3:4].astype(np.uint16)
            take = owners[y+top:y+top+len(part), x:x+pixels.shape[1]] == roles.index(layer["separation"]) + 1
            composite = 255 - ((255 - part[:, :, :3]) * alpha + 127) // 255
            target[rows][take] = composite[take]
    pen = owners == 2
    clean[pen, :3] = 255 - residual[pen, None]
    _restore_ink_colour(art, owners, clean)
    return lines, clean


def export_page(source, destination):
    with source.open("rb") as stream, ExitStack() as connections:
        pending, letters = [], []
        panels, objects = {}, []
        records = read_page(stream, pending, panels)
        width, height, name, _, _, art = next(records)
        document = ClipDocument.new(width, height)
        connections.callback(document.db.close)
        # Stack the visible balloons above the original and the hidden editing pair.
        empty = document.vector_layers()[0].layer_id
        below = empty
        expected_layers = []
        overlays = []
        while True:
            try:
                _, _, layer_name, x, y, pixels = next(records)
            except StopIteration as end:
                production, materials = end.value
                break
            h, w = pixels.shape[:2]
            if pending:
                from dialogue_layers import editable_spec
                item = pending.pop()
                spec = editable_spec(item["text"], item["vertical"], x, y, w, h)
                if spec and (pixels[:, :, 3] >= 100).any() and np.ptp(pixels[:, :, :3], axis=2).max() <= 22:
                    if "folder" in item:
                        spec["folder"]=item["folder"]
                    letters.append((spec, pixels))
                    continue
            canvas = np.zeros_like(art)
            canvas[y:y+h, x:x+w] = pixels
            below = document.add_raster_layer(layer_name, canvas, below=below)
            objects.append((below,layer_name,x,y,w,h))
            overlays.append((x, y, pixels))
            expected_layers.append(layer_name)
        original = document.add_raster_layer(name, art, below=below)
        labels = None
        if materials is not None:
            owners = materials & 127
            if not np.array_equal(owners > 0, art[:, :, 3] > 0):
                raise ValueError("invalid-image")
            labels = ("用紙", "主線", "黒ベタ", "網点トーン", "ハッチング", "濃淡トーン",
                      "保留・細部", "基本色", "1影", "2影", "ハイライト", "色トレス線", "影の境界線")
            parent = original
            for index in range(len(labels)-1, -1, -1):
                selection = materials >= 128 if index == 12 else owners == index + 1
                if not selection.any():
                    continue
                canvas = np.zeros_like(art)
                canvas[selection] = (62, 110, 245, 255) if index == 12 else art[selection]
                label = "分解｜" + labels[index]
                parent = document.add_raster_layer(label, canvas, below=parent)
                document.set_layer_props(parent, visible=False)
                expected_layers.append(label)
            del owners, canvas, selection
        lines, clean = editable_ink(art, materials)
        raster = document.add_raster_layer("編集用の下絵（抽出した線を除去）", clean, below=original)
        document.set_layer_props(raster, visible=False)
        vector = document.add_vector_layer("編集用のペン線（ベクター）", above=raster)
        document.set_layer_props(vector, visible=False)
        brush = document.default_brush_id()
        strokes = []
        for line in lines:
            radii = line[:, 2]
            radius = float(max(radii))
            points = [Point(float(x), float(y), width=float(r / radius), opacity=float(opacity))
                      for (x, y, _, opacity), r in zip(line, radii)]
            strokes.append(Stroke(points, color=(0, 0, 0), radius=radius, brush_id=brush))
        document.set_strokes(vector, strokes)
        document.con.execute("update BrushStyle set AntiAlias=?", (1,))
        if production:
            embed_production(document, production, art.shape, below=raster)
        lettering = []
        if letters:
            from dialogue_layers import add_lettering
            lettering = add_lettering(document, empty, letters)
        document.remove_layer(empty)
        if panels:
            from panel_folders import organize, owner
            assignments = {}
            owners = panels["mask"]
            by_name = panels.get("labels",{})
            for lid,label,x,y,w,h in reversed(objects):
                key = label.split("｜")[0]
                assignments[lid] = by_name.setdefault(key,owner(owners,x,y,w,h))
                if panels["hide"] and label.endswith("｜セリフ"):
                    document.set_layer_props(lid,visible=False)
            for (vid,tid,_),(spec,pixels) in zip(lettering,letters,strict=True):
                assignments[vid]=assignments[tid]=spec.get("folder") or owner(owners,spec["left"],spec["top"],pixels.shape[1],pixels.shape[0])
                if panels["hide"]:
                    document.set_layer_props(vid,visible=False)
            proof=organize(document,owners,original,art,assignments,materials,labels)
        # The blank template thumbnail is independent of the editable layers.
        # Raster records arrive top first. Original glyphs sit above balloons.
        preview = Image.fromarray(art).copy()
        for (_, label, *_), (x, y, pixels) in zip(reversed(objects),reversed(overlays),strict=True):
            if panels.get("hide") and label.endswith("｜セリフ"):
                continue
            preview.alpha_composite(Image.fromarray(pixels), (x, y))
        for spec, pixels in ([] if panels.get("hide") else letters):
            preview.alpha_composite(Image.fromarray(pixels), (spec["left"], spec["top"]))
        preview.thumbnail((1024, 1024), Image.Resampling.LANCZOS)
        data = io.BytesIO()
        preview.save(data, format="PNG", dpi=(72, 72))
        thumbnail = (*preview.size, data.getvalue())
        document.con.execute("UPDATE CanvasPreview SET ImageWidth=?, ImageHeight=?, ImageData=?", thumbnail)
        document.save(str(destination))
        with_readback = ClipDocument.load(str(destination))
        connections.callback(with_readback.db.close)
        saved = with_readback.con.execute("SELECT ImageWidth, ImageHeight, ImageData FROM CanvasPreview").fetchone()
        if saved is None or tuple(saved) != thumbnail:
            raise ValueError("readback-failed")
        if panels:
            from panel_folders import verify_folders
            verify_folders(with_readback,proof)
        actual_names = {layer["LayerName"] for _, layer, _ in with_readback.layer_tree()}
        if (with_readback.canvas["width"], with_readback.canvas["height"]) != (width, height):
            raise ValueError("readback-failed")
        if not set(expected_layers).issubset(actual_names) or len(with_readback.vector_layer(vector).strokes) != len(strokes):
            raise ValueError("readback-failed")
        for (vector_id, text_id, count), (spec, _) in zip(lettering, letters, strict=True):
            text, visible = with_readback.con.execute("SELECT TextLayerString,LayerVisibility FROM Layer WHERE MainId=?", (text_id,)).fetchone()
            if visible or text != spec["text"].encode() or len(with_readback.vector_layer(vector_id).strokes) != count:
                raise ValueError("readback-failed")
        if read_production(with_readback) != production:
            raise ValueError("readback-failed")
        print(len(strokes))


if __name__ == "__main__":
    if sys.argv[1:] == ["--probe"]:
        if Version(pillow_version) < Version("12.3.0"):
            raise SystemExit("CLIP export requires Pillow 12.3.0 or newer.")
        print("ready")
    else:
        try:
            export_page(Path(sys.argv[1]), Path(sys.argv[2]))
        except (ValueError, KeyError, TypeError, OSError, struct.error, Image.DecompressionBombError) as error:
            allowed = {"ink-too-complex", "invalid-image", "readback-failed"}
            print(str(error) if str(error) in allowed else "invalid-image", file=sys.stderr)
            sys.exit(2)
