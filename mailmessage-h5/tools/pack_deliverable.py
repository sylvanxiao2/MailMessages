"""交付包打包：mailmessage-h5.zip（仅纯英文路径，排除运行时/缓存目录）。
用法：python mailmessage-h5/tools/pack_deliverable.py [--fix-entries]
package.entries 属文档字段：必须在所有文档笔落定后再打包（不一致时脚本直接拒绝，除非 --fix-entries）。"""
import hashlib
import json
import os
import sys
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))).replace(chr(92), "/")
EXCL_DIRS = {".shot-tmp", ".tmp-tests", "node_modules", ".git", "data", "tools"}
OUT = ROOT + "/../mailmessage-h5.zip"

FILES = []
for dp, dns, fns in os.walk(ROOT):
    dns[:] = [d for d in dns if d not in EXCL_DIRS]
    dp = dp.replace(chr(92), "/")
    for f in fns:
        rel = (dp + "/" + f).replace(ROOT + "/", "")
        if any(k in rel for k in ("screenshots", ".probe-")) or rel.endswith((".zip", ".qoder.site")):
            continue
        FILES.append(rel)

VER = json.load(open(ROOT + "/verification.json", encoding="utf-8"))
if VER["package"]["entries"] != len(FILES):
    if "--fix-entries" not in sys.argv:
        raise SystemExit(f"package.entries={VER['package']['entries']} 与实际 {len(FILES)} 不符：文档笔定后再打包")
    VER["package"]["entries"] = len(FILES)
    with open(ROOT + "/verification.json", "w", newline="\n", encoding="utf-8") as fh:
        json.dump(VER, fh, ensure_ascii=False, indent=2)
    print("package.entries 已同步为", len(FILES))

with zipfile.ZipFile(OUT, "w", zipfile.ZIP_DEFLATED) as z:
    for f in sorted(FILES):
        z.write(ROOT + "/" + f, "mailmessage-h5/" + f)
blob = open(OUT, "rb").read()
print("entries", len(FILES), "| bytes", len(blob), "| sha256", hashlib.sha256(blob).hexdigest())
