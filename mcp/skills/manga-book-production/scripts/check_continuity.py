"""Check production evidence. Visual judgment and approval belong to the reviewer and creator."""
import argparse
import hashlib
import json
import re
import shutil
from pathlib import Path


def need(ok, reason):
    if not ok:
        raise ValueError(reason)


def digest(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def nonempty(s):
    return isinstance(s, str) and bool(s.strip())


def media(path, expected, folder, index):
    from PIL import Image
    source = Path(path).resolve(strict=True)
    need(digest(source) == expected, "画像の版が異なります")
    with Image.open(source) as im:
        need(im.format == "PNG", "PNG原稿が必要です")
        im.load()
    dest = Path(folder).resolve()
    need(not dest.as_posix().startswith("//") and re.fullmatch(r"[A-Za-z0-9_:/.-]+", dest.as_posix()),
         "本文表示用に短い英数字のローカルフォルダーを指定してください")
    dest.mkdir(parents=True, exist_ok=True)
    copy = dest / f"art-{index:02d}-{expected[:16]}.png"
    if not copy.exists():
        shutil.copyfile(source, copy)
    need(digest(copy) == expected, "本文表示用の複製と原稿が異なります")
    return f"![{index}]({copy.as_posix()})"


def approved(record, version):
    need(record.get("version") == version and record.get("decision") == "approved"
         and nonempty(record.get("reply")) and nonempty(record.get("shownAt")),
         "提示箇所、対象版、承認回答を照合してください")


def check_composition(page, stage):
    if page.get("cover") or page["count"] == 1:
        return
    from check_page_composition import check as verify
    spec = page.get("composition")
    need(isinstance(spec, dict), "本文の構成記録がありません。承認したページ台本と枠越えの指定を照合してください")
    source = Path(spec["scenario"])
    need(digest(source) == spec["sha256"], "ページ台本が承認時から変わっています")
    script = source.read_text(encoding="utf-8-sig")
    links = spec["cross"]
    need(isinstance(links, list) and all(nonempty(e) for e in links), "枠越えは元と先の配列で記録してください")
    fixed = (spec.get("fixed") or "").strip()
    verify(script, page["count"], fixed, links)
    if stage in ("render", "delivery"):
        applied = Path(spec["applied"]).read_text(encoding="utf-8-sig")
        need(script.strip() == applied.strip(), "適用された台本と承認済みページが異なります")
        prompt = Path(spec["prompt"]).read_text(encoding="utf-8-sig")
        need(nonempty(prompt), "最終作画指示が空です")
        verify(applied, page["count"], fixed, links, prompt)


def check(a, stage, folder=None):
    script = Path(a["script"])
    approved(a["scriptApproval"], digest(script))
    periods = a.get("periods", True)
    need(type(periods) is bool and a["periodSource"] in ("explicit", "asked")
         and a["scriptApproval"].get("periods") is periods and a["projectPeriods"] is periods,
         "句点の明示指定または台本と一緒に確認した設定が必要です")
    pages = a["pages"]
    need(isinstance(pages, list) and pages, "対象ページがありません")
    for p in pages:
        need(type(p["count"]) is int and 1 <= p["count"] <= 8 and nonempty(p["reason"])
             and p["periods"] is periods and type(p["people"]) is bool, "ページ構成・人物・句点を確認してください")
        check_composition(p, stage)
    if stage == "script":
        return []
    sheets = a["sheets"]
    if stage == "cover":
        need(pages[0].get("cover") is True and pages[0]["people"] is False
             and nonempty(pages[0].get("absenceEvidence")), "人物のいない表紙だけが先行できます")
        return []
    if any(p["people"] for p in pages):
        need(sheets and len(set(a["cast"])) == len(a["cast"]) == len(sheets)
             and {s["id"] for s in sheets} == set(a["cast"]), "人物資料が不足または重複しています")
    if stage == "show":
        return [media(s["path"], s["sha256"], folder, i) for i,s in enumerate(sheets,1)]
    for s in sheets:
        approved(s["approval"], s["sha256"])
        need(s["shown"] == "inline" and digest(s["path"]) == s["sha256"]
             and s["bound"] == s["sha256"] and s["recognized"] is True, "シートの表示・割当・認識を確認してください")
    for p in pages:
        need(p["appliedPeriods"] is periods, "適用後の句点設定が異なります")
        if p["people"]:
            need(p["cast"] and set(p["cast"]) <= set(a["cast"]), "登場人物が未登録です")
            need(all(s["sha256"] in p["inputs"] for s in sheets if s["id"] in p["cast"]), "実入力に承認画像がありません")
    if stage == "render":
        return []
    lines = []
    for i,p in enumerate(pages,1):
        need(len(p["panels"]) == p["count"] and all(nonempty(v) for v in p["panels"]),
             f"{i}ページの全コマを読順で確認してください")
        out = p.get("output", {})
        need(isinstance(out, dict) and all(nonempty(out.get(k)) for k in ("format", "evidence", "automatic", "decision")),
             f"{i}ページの出力条件、観察、自動判定、採否の理由が必要です")
        selected = out.get("selectedHash")
        need(isinstance(selected, str) and len(selected) == 64 and all(c in "0123456789abcdef" for c in selected)
             and (selected == p["sha256"] or nonempty(out.get("changes"))),
             f"{i}ページの採用画像のハッシュと変更後の確認範囲を記録してください")
        need(p["reviewHash"] == p["sha256"] and p["result"] == "pass"
             and all(nonempty(p[k]) for k in ("space", "sequence", "lettering")),
             f"{i}ページの空間・行為の順番・文字の観察が不足または未解決です")
        need(isinstance(p["cuts"], list) and isinstance(p["actions"], list)
             and (p["cuts"] or nonempty(p.get("noCuts"))) and (p["actions"] or nonempty(p.get("noActions"))),
             "切り返し、行為の記録または該当しない理由が必要です")
        for t in p["cuts"]:
            need(t["type"] in ("opposite-static", "other") and t["expected"] and t["observed"] == t["expected"] and nonempty(t["basis"]),
                 "切り返しの配列と根拠を確認してください")
            if t["type"] == "opposite-static":
                need(len(t["prior"]) >= 2 and t["prior"][::-1] == t["observed"],
                     "正面と背面で静止した並びが逆になっていません")
        for t in p["actions"]:
            need(all(nonempty(t[k]) for k in ("before", "actor", "action", "after", "evidence"))
                 and t["expectedAfter"] == t["after"], "行為者と動作前後の状態が一致しません")
        lines.append(media(p["path"], p["sha256"], folder, i))
    return lines


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("stage", choices=("script", "cover", "show", "render", "delivery"))
    cli.add_argument("record", type=Path)
    cli.add_argument("--inline-dir", type=Path)
    args = cli.parse_args()
    try:
        if args.stage in ("show", "delivery"):
            need(args.inline_dir is not None, "表示用フォルダーを指定してください")
        record = json.loads(args.record.read_text(encoding="utf-8-sig"))
        print("\n\n".join(check(record, args.stage, args.inline_dir)) or "OK")
    except (ValueError, OSError, KeyError, TypeError, ImportError, AttributeError, IndexError) as exc:
        cli.exit(1, f"要確認 {exc}\n")


if __name__ == "__main__":
    main()
