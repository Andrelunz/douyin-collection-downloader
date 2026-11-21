"""文档自己的断言。`python scripts/verify_docs.py`（已挂进 scripts/check.ps1）

守的是「文档结构会静默腐烂」的那几件事：热层膨胀、坑索引与 pits 脱节、链接断掉。
"""
from __future__ import annotations

import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
HOT = ROOT / "AGENTS.md"
RD = ROOT / "docs" / "README.md"
PITS = ROOT / "docs" / "pits"
ADR = ROOT / "docs" / "adr"

fails: list[str] = []
passes = 0


def ok(name: str, cond: bool, hint: str = "") -> None:
    global passes
    if cond:
        passes += 1
        print(f"  ok   {name}")
    else:
        fails.append(name + (f" ({hint})" if hint else ""))
        print(f"  FAIL {name}" + (f"\n       {hint}" if hint else ""))


hot = HOT.read_text(encoding="utf-8").replace("\r\n", "\n") if HOT.exists() else ""
ok("热层 < 200 行", len(hot.split("\n")) < 200, f"实际 {len(hot.split(chr(10)))} 行")
ok("热层有 ## 结构", re.search(r"^## 结构\s*$", hot, re.M) is not None)

m = re.search(r"\n## 坑\n([\s\S]*?)(?=\n## )", hot)
ok("热层有 ## 坑 节", m is not None)
ok("## 坑 节 ≤ 6 行（只留指针）", bool(m) and len(m.group(1).strip().split("\n")) <= 6)

ok("docs/README.md 存在", RD.exists())
rd = RD.read_text(encoding="utf-8").replace("\r\n", "\n") if RD.exists() else ""
# docs/ 下每个子目录都要在冷层地图里出现 —— 新建目录忘写地图会自己红。
doc_dirs = sorted(p.name for p in (ROOT / "docs").iterdir() if p.is_dir())
unmapped_dirs = [n for n in doc_dirs if f"{n}/" not in rd]
ok(f"docs/ 下 {len(doc_dirs)} 个子目录都在冷层地图里", not unmapped_dirs, ", ".join(unmapped_dirs))
ok("没有 pits-index.md", not (ROOT / "docs" / "pits-index.md").exists())
ok("没有 checks-detail.md", not (ROOT / "docs" / "checks-detail.md").exists())

files = sorted(p.name for p in PITS.glob("*.md")) if PITS.exists() else []
ok("docs/pits/ 非空", len(files) > 0, f"实际 {len(files)} 个")

rows = re.findall(r"^\|\s*(\d+)\s*\|.*?\|\s*\[[^\]]+\]\(([^)]+)\)\s*\|$", rd, re.M)
ok("README 有 §七 坑索引表", re.search(r"^## 七、坑索引", rd, re.M) is not None)
ok("索引行数 == pits 文件数", len(rows) == len(files), f"表 {len(rows)} 行 / {len(files)} 个文件")

linked = {link.lstrip("./") for _, link in rows}
missing = [p for p in linked if not (ROOT / "docs" / p).exists()]
ok("表内链接都能落地", not missing, ", ".join(missing[:5]))
ok("每个 pit 文件都在表里", all("pits/" + f in linked for f in files))

if ADR.exists():
    bad = []
    for p in sorted(ADR.glob("*.md")):
        t = p.read_text(encoding="utf-8")
        if not re.search(r"^## 决定", t, re.M) or not re.search(r"^## 取代", t, re.M):
            bad.append(p.name)
    ok("ADR 都有「## 决定」「## 取代」", not bad, ", ".join(bad))

dead = []
for link in re.findall(r"\]\((?!https?:|#)([^)#]+)(?:#[^)]*)?\)", rd):
    if not (RD.parent / link).exists():
        dead.append(link)
ok("README 相对链接都能落地", not dead, ", ".join(dead[:5]))

print(f"\nverify-docs: {passes} ok / {len(fails)} fail")
sys.exit(1 if fails else 0)
