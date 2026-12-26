"""Optional, hidden editing references from confirmed black lettering regions."""
import numpy as np
from PIL import Image
from clipvec.vector import Point, Stroke
from export_page import editable_ink


def add_glyphs(doc, source, options, texts, *, above):
    """Keep the backups above the text but below the temporary top layer."""
    placement = options['placement']
    with Image.open(source) as original:
        sx = placement['width'] / original.width
        sy = placement['height'] / original.height
        for i, row in enumerate(texts, 1):
            if not row.get('captureGlyphs') or not row.get('text') or not row.get('erase'):
                continue
            x, y = row['left'], row['top']
            start_x = round((x - placement['left']) / sx)
            start_y = round((y - placement['top']) / sy)
            end_x = round((x + row['width'] - placement['left']) / sx)
            end_y = round((y + row['height'] - placement['top']) / sy)
            if not 0 < (end_x - start_x) * (end_y - start_y) <= 2_000_000:
                raise ValueError('invalid-size')
            crop = original.crop((start_x, start_y, end_x, end_y))
            lines, _ = editable_ink(np.asarray(crop.convert('RGBA')), None)
            if not lines:
                continue
            strokes = []
            brush = doc.default_brush_id()
            for line in lines:
                radius = float(max(line[:, 2]))
                points = [Point(float((start_x + px) * sx + placement['left']),
                                float((start_y + py) * sy + placement['top']),
                                width=float(r / radius), opacity=float(opacity))
                          for px, py, r, opacity in line]
                strokes.append(Stroke(points, color=(0, 0, 0), radius=radius * min(sx, sy), brush_id=brush))
            layer = doc.add_vector_layer(f'元の字形 {i}（ベクター控え）', above=above)
            above = layer
            doc.set_strokes(layer, strokes)
            doc.set_layer_props(layer, visible=False)
