"""ユーザーの指定、MCPのページ設定、保存PNGを見て記録した観察を照合する。"""
import argparse
import hashlib
import json
import re
import subprocess
import unicodedata
from pathlib import Path


def read_json(file):
    with file.open(encoding="utf-8-sig") as stream:
        return json.load(stream)


def require(condition, message):
    if not condition:
        raise ValueError(message)


def present(value):
    return isinstance(value, str) and bool(value.strip())


def printed(text):
    line = " ".join(unicodedata.normalize("NFC", text).split())
    return re.sub(r"(?<=[！？。、…]) +(?=[ぁ-ヿ一-鿿])", "", line)


def saved_file(root, name, extension):
    require(present(name), "MCPの書き出し先が空です")
    path = (root / name).resolve()
    require(path.is_relative_to(root) and path.suffix.lower() == extension,
            "書き出し先が作品内の対象ファイルを指していません")
    return path


def verify(manifest, targets, observed=None):
    source = read_json(manifest)
    pages = source.get("project", source)["pages"]
    count = targets["pageCount"]
    require(type(count) is int and count > 0 and [p["index"] for p in pages] == list(range(1, count + 1)),
            "表紙を含む指定ページ数・保存順が一致しません")
    ending = targets["ending"]
    literal = ending["text"]
    require(present(literal) or (literal is None and present(ending.get("omitReason"))),
            "終了表記が未決定です。印字する文字列、または省略する根拠が必要です")
    final_page = pages[-1]
    planned = final_page.get("presentation", {}).get("endingText") or None
    hands = targets["hands"]
    require(isinstance(hands, list), "確認する手の動作を指定してください")
    indexed = {}
    for hand in hands:
        key, page, panel = hand["id"], hand["page"], hand["panel"]
        require(present(key) and key not in indexed and present(hand["actor"]) and present(hand["action"]),
                "手の動作には固有のID、人物、動作が必要です")
        require(type(page) is int and 1 <= page <= count and type(panel) is int
                and 1 <= panel <= pages[page - 1]["panelCount"], f"{key} の対象ページ・コマが不正です")
        require(hand["side"] in ("left", "right", "either"), f"{key} の本人基準の左右が不正です")
        if "thumbPosition" in hand:
            require(present(hand["thumbPosition"]), f"{key} の親指の向きの指定が空です")
        indexed[key] = hand

    speech = {page["index"]: [] for page in pages}
    require(isinstance(targets["dialogue"], list), "台詞は読順の配列で指定してください")
    for line in targets["dialogue"]:
        n, panel = line["page"], line["panel"]
        require(type(n) is int and n in speech and type(panel) is int
                and 1 <= panel <= pages[n - 1]["panelCount"], "発話の対象ページ・コマが不正です")
        require(present(line["speaker"]) and present(line["text"]), "台詞の話者・原文が空です")
        require(not speech[n] or panel >= speech[n][-1][0], "台詞をコマの読順に並べてください")
        speech[n].append((panel, line["speaker"], printed(line["text"])))

    if observed is None:
        require(planned == literal, "最終ページの presentation.endingText と指定が一致しません")
        return

    readings = observed["pages"]
    require(isinstance(readings, list) and [row["page"] for row in readings] == list(range(1, count + 1)),
            "全ページの保存原稿を読順で照合してください")
    seen = set()
    root = manifest.resolve().parent
    for page, reading in zip(pages, readings):
        n = page["index"]
        export = page["export"]
        png = saved_file(root, export["pngRelativePath"], ".png")
        with png.open("rb") as stream:
            require(stream.read(8) == b"\x89PNG\r\n\x1a\n", f"{n}ページのPNGが不正です")
            stream.seek(0)
            digest = hashlib.sha256()
            for block in iter(lambda: stream.read(1024 * 1024), b""):
                digest.update(block)
        require(digest.hexdigest() == export["imageSha256"] == reading["sha256"],
                f"{n}ページの現行PNGと観察した版が違います")
        panels = reading["panels"]
        require(isinstance(panels, list) and len(panels) == page["panelCount"] and all(present(cue) for cue in panels),
                f"{n}ページに通読していないコマがあります")
        require(isinstance(reading["dialogue"], list) and isinstance(reading["hands"], list),
                f"{n}ページの発話と手の観察は配列で記入してください")
        actual = []
        for bubble in reading["dialogue"]:
            require(present(bubble["tail"]), f"{n}ページの吹き出しが誰に帰属するか原寸で確認してください")
            actual.append((bubble["panel"], bubble["speaker"], printed(bubble["text"])))
        require(actual == speech[n], f"{n}ページの発話数・読順・印字・尾が指す話者と台本が一致しません")
        for item in reading["hands"]:
            key = item["id"]
            target = indexed.get(key)
            require(target and key not in seen and target["page"] == n and item["panel"] == target["panel"],
                    f"{key} のページ・コマが一致しないか、観察が重複しています")
            require(item["side"] in ("left", "right") and target["side"] in ("either", item["side"]),
                    f"{key} の手の左右が違うか未確認です")
            require(all(present(item[field]) for field in ("arm", "thumb", "contact")),
                    f"{key} の腕のつながり、掌・甲と親指、動作の到達点を実画像で確認してください")
            if "thumbPosition" in target:
                require(item.get("thumbPosition") == target["thumbPosition"],
                        f"{key} の親指の向きがそのポーズの指定と一致しません")
            seen.add(key)
        if n < count:
            require(reading.get("ending") is None, f"{n}ページに別の終了表記を記録しています")
    require(seen == set(indexed), "未確認の手の動作があります: " + ", ".join(sorted(set(indexed) - seen)))
    last = readings[-1]["ending"]
    require(last["panel"] == final_page["panelCount"] and last["text"] == literal and present(last["location"]),
            "最終コマで読んだ終了表記・位置と指定が一致しません")
    if literal is not None:
        require(present(last.get("placement")) and present(last.get("contrast")) and last.get("previewText") == literal,
                "縮小したページで終了文字を読み、選んだ位置と背景との対比を記入してください")
        if "placement" in ending:
            require(present(ending["placement"]) and last["placement"] == ending["placement"],
                    "終了文字の実際の位置が指定と一致しません")
        if "outline" in ending:
            require(present(ending["outline"]) and last.get("outline") == ending["outline"],
                    "終了文字の縁取りが指定と一致しません")
    if planned != literal:
        # A later user correction may have been accepted as a native panel edit.
        # Never use this path to pass preflight for a new book.
        amendment = ending.get("amendment")
        require(isinstance(amendment, dict) and present(amendment.get("reason")) and present(amendment.get("attemptId")),
                "旧計画と異なる終了表記には、作画後に受けた明示の訂正が必要です")
        saved = final_page["export"]
        history = source.get("productionHistory", {}).get("pages", [])
        matches = [row for row in history if row.get("pageId") == final_page["id"]
                   and row.get("attemptId") == amendment["attemptId"]]
        sidecar = read_json(saved_file(root, saved["jsonRelativePath"], ".json"))
        require(sidecar.get("pageId") == final_page["id"] and sidecar.get("image", {}).get("sha256") == saved["imageSha256"],
                "最終ページのJSONが現行PNGに対応していません")
        edits = [row.get("metadata", {}).get("settings", {}).get("panel_edit", {}) for row in matches]
        if sidecar.get("attemptId") == amendment["attemptId"]:
            edits.append(sidecar.get("metadata", {}).get("settings", {}).get("panel_edit", {}))
        require(any(edit.get("panel_number") == final_page["panelCount"] and present(edit.get("instruction"))
                    and (literal is None or literal in edit["instruction"])
                    for edit in edits), "訂正した終了表記に対応する最終コマの編集履歴がありません")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("stage", choices=("plan", "final"))
    parser.add_argument("manifest", type=Path, help="作画前のMCPプロジェクトJSON、または保存した作品全体.json")
    parser.add_argument("targets", type=Path, help="読順・終了表記・手の動作を記した対象表")
    parser.add_argument("observations", nargs="?", type=Path, help="保存PNGを実際に見て記録した観察")
    parser.add_argument("--app-root", type=Path, help="使用中の信頼済みMCPアプリ。実パーサーで全発話を照合する")
    args = parser.parse_args()
    if (args.stage == "final") != (args.observations is not None):
        parser.error("final は観察JSONが必要です。plan は対象表までを指定します")
    try:
        observed = read_json(args.observations) if args.observations else None
        if args.stage == "final":
            require(isinstance(observed, dict), "保存PNGを見て記入した観察がありません")
        targets = read_json(args.targets)
        if args.app_root:
            reader = Path(__file__).with_name("read_book_dialogue.mjs")
            result = subprocess.run(["node", str(reader), str(args.app_root), str(args.manifest)],
                                    capture_output=True, encoding="utf-8", check=False)
            require(result.returncode == 0, "使用中のMCPアプリで全ページの発話を解析できません")
            native = json.loads(result.stdout)
            require(targets["dialogue"] == native, "対象表の全発話とアプリが読み取った台本の発話が一致しません")
        verify(args.manifest, targets, observed)
    except (OSError, ValueError, KeyError, IndexError, TypeError, AttributeError) as error:
        parser.exit(1, f"要確認: {error}\n")
    print("作画前の指定が一致しました" if args.stage == "plan" else "保存原稿・版・観察記録が一致しました")


if __name__ == "__main__":
    main()
