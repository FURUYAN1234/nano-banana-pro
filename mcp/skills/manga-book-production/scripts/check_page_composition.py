"""Check a page at handoff and again before drawing. No network or image inference."""
import argparse
import json
import re
import sys
import unicodedata
from pathlib import Path


def require(condition, message):
    if not condition:
        raise ValueError(message)


def free_shape(frames):
    # A full-width row above narrower panels still forms horizontal bands.
    spans = []
    for f in frames:
        if f.get("insetOf") or f.get("borders"):
            return True
        if f.get("corners"):
            a, b, c, d = f["corners"]
            if any(abs(x-y) > 1e-6 for x, y in
                   [(a[1], b[1]), (b[0], c[0]), (c[1], d[1]), (d[0], a[0])]):
                return True
        spans.append((f["y"], f["y"] + f["h"]))
    return any(min(b, d) - max(a, c) > .015 and max(abs(a-c), abs(b-d)) > .015
               for a, b in spans for c, d in spans)


# Keep the user's script immutable. This drafts one option; the artist may
# replace it with another layout before approval and application validation.
def directions(script):
    hits = set()
    panel = 0
    for line in unicodedata.normalize("NFKC", script).splitlines():
        m = re.match(r"^\s*\[\s*([1-8一二三四五六七八])\s*コマ目", line)
        if m:
            panel = int(unicodedata.numeric(m[1]))
        if not panel or not re.match(r"^\s*(?:\[Camera|状況|演出)\s*:", line, re.I):
            continue
        for clause in re.split(r"[。！？!?\]]", line):
            if re.search(r"(?:枠越え|コマ枠を(?:突き破|越え|超え)|隣のコマに(?:張り出|はみ出)|cross-panel breakout)", clause, re.I):
                if not re.search(r"(?:枠越え|枠を越え)(?:は|を|させ|し|さ)?(?:しない|させない|ない|禁止|不要|なし|無し|避け)|no breakout|枠越えしません", clause, re.I):
                    # A receiving panel can describe an incoming figure from an earlier cut.
                    incoming = re.search(r"([1-8一二三四五六七八])コマ目から(?:続く|の|飛び出)", clause)
                    hits.add(int(unicodedata.numeric(incoming[1])) if incoming else panel)
    return hits


def draft(script, count, hero, part, slope, character="", placement=""):
    require(3 <= count <= 8 and 1 <= hero <= count, "自由配置の本文3〜8コマで見せ場を選びます。")
    require(not re.search(r"(?im)^\s*PageComposition\s*[:：]", script), "元の配置を保持し、既存の指定を点検してください。")
    require(not (part and character) and bool(character) == bool(placement), "部位の枠越えか、前景人物と配置の組のいずれかを選びます。")
    require(not (part or character) or hero < count, "末尾から前のコマへ越える場合は元と先を手動で設計してください。")
    require(directions(script) <= ({hero} if part or character else set()), "枠越えの指定をすべて配置してください。複数の見せ場には個別設計が必要です。")
    # Group the setup and reaction independently. The hero gets a full
    # sloping edge; every receiving frame shares the very same line.
    def groups(n):
        return [2] * (n // 2) + [1] * (n % 2)
    # For a descending line the left frame would begin above the right.
    # Keep a single receiver under that slope to preserve right-to-left order.
    after = count - hero
    receivers = [1] + groups(after-1) if slope < 0 and after else groups(after)
    widths = groups(hero-1) + [1] + receivers
    focus = len(groups(hero-1))
    seam = min(focus+1, len(widths)-1)
    scale = 1 / (len(widths) + .85)
    frames = []
    def boundary(index, x):
        y = (index + (.85 if index > focus else 0)) * scale
        return y + ((.5-x) * scale * slope if index == seam else 0)
    for i, size in enumerate(widths):
        for left, right in ([(.42, 1), (0, .42)] if size == 2 else [(0, 1)]):
            top = [boundary(i, x) for x in (left, right)]
            bottom = [boundary(i+1, x) for x in (right, left)]
            y = min(top)
            height = max(bottom)-y
            frame = dict(x=left, y=y, w=right-left, h=height)
            if i in (seam-1, seam):
                frame["corners"] = [[x, (v-y)/height] for x, v in zip([0,1,1,0],top+bottom)]
            frames.append(frame)
    links = [dict(panel=hero, into=hero+1, part=part, timing="separate_moment")] if part else []
    casts = [dict(panel=hero, character=character, over=[hero+1], placement=placement)] if character else []
    data = dict(layout="free", frames=frames, heroPanels=[hero], breakouts=links,
                foregrounds=casts, bleed=[], reason=f"{hero}コマ目を大きく、斜辺で次の視線を導く。")
    first = re.search(r"(?m)^[ \t]*\[\s*[1１一]\s*コマ目", script)
    require(first, "1コマ目が見つかりません。")
    return script[:first.start()] + "PageComposition: " + json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n" + script[first.start():]


def check(script, count, fixed=None, crossing=None, prompt=None):
    headers = re.findall(r"(?m)^\s*\[\s*([1-8一二三四五六七八])\s*コマ目", unicodedata.normalize("NFKC", script))
    require([int(unicodedata.numeric(h)) for h in headers] == list(range(1, count+1)),
            "コマ数と読順を確認してください。")
    rows = re.findall(r"(?im)^[ \t]*PageComposition\s*[:：][ \t]*(.+)$", script)
    intent = directions(script) if count > 1 else set()
    if not rows and not intent and not crossing and (count <= 2 or fixed):
        return
    require(len(rows) == 1, "PageCompositionを1行だけ指定してください。")
    plan = json.loads(rows[0])
    frames = plan.get("frames", [])
    if count >= 3 and not fixed:
        require(plan.get("layout") == "free" and len(frames) == count,
                "各コマの自由配置を設計してください。固定指定がある場合は原文を記録します。")
        require(free_shape(frames), "水平段が残っています。見せ場に沿う斜辺、段をまたぐ枠、差し込みを検討してください。")
    links = set()
    for b in plan.get("breakouts", []):
        src, dst, part = b["panel"], b["into"], b["part"].strip()
        require(1 <= src <= count and 1 <= dst <= count and src != dst and part, "枠越え元・先・部位を確認してください。")
        links.add((src, dst))
        if prompt is not None:
            # STEP3 has compact, full Web and overflow variants. Pair the exact
            # part with its source and destination, then check the receiving edge.
            variants = (f"{part} of P{src} crosses into P{dst}.",
                        f"Intentional border breakout: {part} of a character in P{src} crosses into adjacent P{dst}.",
                        f"{part}はP{src}の身体/描法のままP{dst}へ。")
            require(any(line.removeprefix("REQUIRED BREAKOUT: ").startswith(variants)
                        for line in prompt.splitlines()) and
                    f"INCOMING FROM P{src}: P{dst}." in prompt, f"P{src}→P{dst}の部位・送り側・受け側を再確認してください。")
    for f in plan.get("foregrounds", []):
        src, over, name = f["panel"], f["over"], f["character"].strip()
        require(len(f["placement"].strip()) >= 12 and isinstance(over, list), "前景人物と受け側の余白の配置を具体的に記してください。")
        require(name and over and 1 <= src <= count and all(1 <= n <= count and n != src for n in over),
                "前景人物と重なり先を確認してください。")
        links.update((src, n) for n in over)
        if prompt is not None:
            targets = ", ".join(f"P{n}" for n in over)
            placement = f["placement"].strip()
            placement = re.sub(r"((?:胴体?|上半身|肩)[^。！？、]{0,15}の輪郭を)([上下左右]{1,2}へ)(?:大きく)?伸ばし(?=、)",
                               r"\1保ち、人物全体の位置を\2寄せ", placement)
            chunks = re.split(r"(?m)^\s*\[\s*[1-8一二三四五六七八]\s*コマ目", unicodedata.normalize("NFKC", script))
            camera = re.search(r"(?im)^\s*\[Camera:\s*([^\]]+)", chunks[src])
            if camera and re.search(r"全身(?:ショット|寄り|像|を|の|。|$)|full[- ]body", camera[1], re.I):
                placement = re.sub(r"(?<![上下])半身(?=[。、「がをの])", "全身のうち枠をまたぐ部分", placement)
            require(f"{name}, source=P{src}, overlapping {targets}." in prompt and placement in prompt, "前景の人物と重なり先が一致しません。")
    require(intent <= {a for a, _ in links}, "本文の枠越えに対応する送り元・受け先がありません。")
    for edge in crossing or []:
        require(tuple(map(int, edge.split(">"))) in links, f"指定した枠越え {edge} がありません。")
    if prompt is not None and count >= 3 and not fixed:
        require(re.findall(r"\[PAGE FRAME P(\d+)\b", prompt) == [str(i) for i in range(1, count+1)],
                "最終プロンプトの枠数・順序が一致しません。")
        for i, frame in enumerate(frames, 1):
            if frame.get("corners") and free_shape([frame]) and not (frame.get("insetOf") or frame.get("borders")):
                # The compact API request retains rect.corners inside the matching cut.
                header = re.search(rf"(?m)^\[PAGE FRAME P{i}\b.*$", prompt)
                rect = None
                if header:
                    section = re.split(r"(?m)^\[(?:END )?PAGE FRAME P", prompt[header.end():], maxsplit=1)[0]
                    row = re.search(r"(?m)^rect=(\{.*?\});", section)
                    if row:
                        rect = json.loads(row[1])
                if rect is not None:
                    require(all(rect.get(k) == frame[k] for k in ("x", "y", "w", "h", "corners")),
                            f"P{i}の斜辺の座標が一致しません。")
                else:
                    require(f"SLANTED FRAME P{i}:" in prompt, f"P{i}の斜辺がありません。")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("scenario", type=Path)
    parser.add_argument("--panels", type=int, required=True, choices=range(1, 9))
    parser.add_argument("--fixed", help="利用者が指定したコマ配置の原文")
    parser.add_argument("--cross", action="append", help="送り先を含む指定。例 3>4")
    parser.add_argument("--prompt", type=Path, help="STEP3 finalPrompt")
    parser.add_argument("--draft", type=Path, help="新しいファイルに自由配置案を出力")
    parser.add_argument("--hero", type=int, help="見せ場のコマ番号")
    parser.add_argument("--part", help="次のコマに出る人物と部位")
    parser.add_argument("--character", default="", help="大きな前景人物の名前")
    parser.add_argument("--placement", default="", help="前景の姿勢、境界を通る部位、受け側の空き")
    parser.add_argument("--slope", choices=["rise","fall"], default="rise")
    args = parser.parse_args()
    try:
        script = args.scenario.read_text(encoding="utf-8-sig")
        if args.draft:
            require(args.hero and not args.fixed and not args.prompt, "配置案には --hero を指定し、固定枠と最終指示の点検は別にします。")
            script = draft(script, args.panels, args.hero, (args.part or "").strip(), .46 if args.slope == "rise" else -.46, args.character.strip(), args.placement.strip())
        else:
            require(not args.hero and not args.part and not args.character and not args.placement, "--hero と --part は配置案の作成時に使用します。")
        check(script, args.panels,
              (args.fixed or "").strip(), args.cross,
              args.prompt.read_text(encoding="utf-8-sig") if args.prompt else None)
        if args.draft:
            with args.draft.open("x", encoding="utf-8") as out:
                out.write(script)
    except (ValueError, KeyError, IndexError, TypeError, AttributeError, OSError) as error:
        print(f"要確認: {error}", file=sys.stderr)
        return 1
    print("台本と指定範囲の構図を照合しました。作画結果は保存PNGで別に確認してください。")
    return 0


if __name__ == "__main__":
    sys.exit(main())
