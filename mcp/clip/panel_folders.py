"""Use one pixel owner per point. Keep original document coordinates."""
import hashlib
import numpy as np
from PIL import Image
from clipvec.raster import layer_render


def _name(i):
    return {0:"ページ共通",9:"枠をまたぐ演出"}.get(i, f"{i:02d}コマ目")


def owner(mask, x, y, width, height):
    ids=np.unique(mask[y:y+height,x:x+width])
    ids=ids[ids!=0]
    return int(ids[0]) if len(ids)==1 else 9


def _digest(pixels):
    return hashlib.sha256(memoryview(np.ascontiguousarray(pixels))).digest()


def organize(doc, mask, art_id, art, assignments, materials=None, labels=None,
             body=None, body_id=None, marks=None, body_map=None):
    """Link actual sibling chains under layer folders. Preserve editable text IDs."""
    root=doc.con.execute("SELECT CanvasRootFolder FROM Canvas").fetchone()[0]
    original=[r["MainId"] for _,r,_ in doc.layer_tree()]
    groups={}
    pieces={}
    saved=[]
    blank=np.zeros_like(art)
    def add(i,name,pixels,selected):
        if not selected.any():
            return
        blank[selected]=pixels[selected]
        lid=doc.add_raster_layer(name,blank,below=art_id)
        doc.set_layer_props(lid,visible=True)
        groups.setdefault(i,[]).append(lid)
        pieces[lid]=_digest(blank)
        blank[selected]=0

    for i in sorted(map(int,np.unique(mask))):
        take=mask==i
        if materials is None:
            add(i,"原稿",art,take)
        else:
            for index,label in enumerate(labels[:-1]):
                add(i,label,art,take & ((materials&127)==index+1))
            if 1 <= i <= 8 and i not in groups:
                # An empty panel still needs an editable child in CLIP.
                add(i,"原稿",blank,take)
        if body is not None:
            if body_map is None:
                add(i,"吹き出し",body,take & (body[:,:,3]>0))
    if body_map is not None:
        for i in sorted(map(int,np.unique(body_map))):
            add(i,"吹き出し",body,(body_map==i) & (body[:,:,3]>0))
    for lid in original:
        if lid in assignments:
            groups.setdefault(assignments[lid],[]).append(lid)
        elif lid!=marks:
            saved.append(lid)
    doc.set_layer_props(art_id,visible=False)
    if body_id is not None:
        doc.set_layer_props(body_id,visible=False)
    def chain(ids):
        for lid,nxt in zip(ids,ids[1:]+[0]):
            doc.con.execute("UPDATE Layer SET LayerNextIndex=? WHERE MainId=?",(nxt,lid))
    folders={}
    for i,ids in sorted(groups.items()):
        if not ids:
            continue
        lid=doc.add_raster_layer(_name(i),blank,below=art_id)
        folders[lid]=ids
    for lid,ids in folders.items():
        chain(ids)
        doc.con.execute("UPDATE Layer SET LayerFolder=1, LayerType=0, LayerVisibility=1, LayerFirstChildIndex=? WHERE MainId=?",(ids[0],lid))
    top=saved+list(folders)+([marks] if marks else [])
    chain(top)
    doc.con.execute("UPDATE Layer SET LayerFirstChildIndex=? WHERE MainId=?",(top[0],root))
    for fid in [root,*folders]:
        doc._invalidate_render_cache(fid)
    current=next(iter(pieces))
    doc.con.execute("UPDATE Canvas SET CanvasCurrentLayer=?",(current,))
    doc.con.execute("UPDATE Layer SET LayerSelect=(MainId=?)",(current,))
    if len(list(doc.layer_tree()))!=len(top)+sum(map(len,folders.values())):
        raise ValueError("clip-panel-chain")
    return folders,pieces


def verify_folders(doc,proof):
    folders,pieces=proof
    rows=list(doc.layer_tree())
    for lid,ids in folders.items():
        if [r["MainId"] for _,r,parent in rows if parent==lid]!=ids:
            raise ValueError("clip-panel-children")
    for lid,digest in pieces.items():
        pixels=layer_render(doc.clip,doc.db,lid)
        if pixels is None or _digest(pixels)!=digest:
            raise ValueError("clip-panel-pixels")
