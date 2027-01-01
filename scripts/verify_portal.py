#!/usr/bin/env python3
"""
End-to-end verification gate for APR Statistics before committing/pushing.

Checks:
  1. Excel workbook integrity (0 formula errors, 0 missing <v> cached values)
  2. Web JSON integrity (data/d4j_data.json + data/benchmarks.json, 100% paperUrl & venue coverage,
     zero legacy "原表收录", 835 active bugs & 835 formatted patches)
  3. Cache-busting version alignment between index.html (?v=...) and assets/app.js (DATA_VERSION)
  4. JavaScript syntax check via `node --check assets/app.js` (if node is installed)
  5. Strict gitignore safety check ensuring `manual_download/` is NEVER tracked or staged

Usage:
  uv run --with openpyxl python3 scripts/verify_portal.py
"""
import json
import os
import re
import shutil
import subprocess
import sys
import openpyxl

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
XLSX = os.path.join(ROOT, "d4j_results", "d4j-fixed-bugs-fl.xlsx")
DATA_JSON = os.path.join(ROOT, "data", "d4j_data.json")
BENCH_JSON = os.path.join(ROOT, "data", "benchmarks.json")
INDEX_HTML = os.path.join(ROOT, "index.html")
APP_JS = os.path.join(ROOT, "assets", "app.js")


def check_excel():
    wb_v = openpyxl.load_workbook(XLSX, data_only=True)
    wb_f = openpyxl.load_workbook(XLSX, data_only=False)
    errs = ("#REF!", "#DIV/0!", "#VALUE!", "#NAME?", "#N/A", "#NUM!")
    formula_cnt = 0
    missing_cache = []
    err_cells = []
    for sn in wb_f.sheetnames:
        wsf, wsv = wb_f[sn], wb_v[sn]
        for r in range(1, wsf.max_row + 1):
            for c in range(1, wsf.max_column + 1):
                fv, vv = wsf.cell(r, c).value, wsv.cell(r, c).value
                if isinstance(fv, str) and fv.startswith("="):
                    formula_cnt += 1
                    if vv is None:
                        missing_cache.append((sn, r, c))
                if isinstance(vv, str) and any(e in vv for e in errs):
                    err_cells.append((sn, r, c, vv))
    assert not missing_cache, f"Excel missing cached values: {missing_cache[:10]}"
    assert not err_cells, f"Excel formula errors: {err_cells[:10]}"
    print(f"[OK] Excel workbook: {formula_cnt} formulas verified (0 errors, 0 missing caches)")


def check_json():
    d = json.load(open(DATA_JSON, "r", encoding="utf-8"))
    b = json.load(open(BENCH_JSON, "r", encoding="utf-8"))
    assert d["stats"]["totals"]["activeTotal"] == 835, "Expected 835 active bugs"
    assert len(d["patchMeta"]) == 835, f"Expected 835 patches, got {len(d['patchMeta'])}"
    missing_paper, missing_venue, total_cols = [], [], 0
    for sk, sd in d["sheets"].items():
        for t in sd["tools"]:
            total_cols += 1
            meta = t.get("meta") or {}
            if not meta.get("paperUrl"):
                missing_paper.append((sk, t["name"]))
            if not meta.get("venue"):
                missing_venue.append((sk, t["name"]))
    assert not missing_paper, f"Missing paperUrl: {missing_paper}"
    assert not missing_venue, f"Missing venue: {missing_venue}"
    raw_txt = open(DATA_JSON, "r", encoding="utf-8").read()
    assert "原表收录" not in raw_txt, "Found legacy '原表收录' string in d4j_data.json"
    m = b["benchmarks"][0]["metrics"]
    assert m["toolCols"] == total_cols, f"benchmarks.json toolCols {m['toolCols']} != {total_cols}"
    print(f"[OK] Web JSON: {total_cols} tool cols (100% paperUrl & venue), 835 bugs & patches, PFL={m['pflFixed']}/835, SFL={m['sflFixed']}/835")


def check_cache_versions():
    html = open(INDEX_HTML, "r", encoding="utf-8").read()
    js = open(APP_JS, "r", encoding="utf-8").read()
    m_css = re.search(r'assets/style\.css\?v=([0-9A-Za-z._-]+)', html)
    m_js = re.search(r'assets/app\.js\?v=([0-9A-Za-z._-]+)', html)
    m_dv = re.search(r'const\s+DATA_VERSION\s*=\s*"([^"]+)"', js)
    assert m_css and m_js and m_dv, "Missing cache-busting version tokens in index.html or assets/app.js"
    assert m_css.group(1) == m_js.group(1) == m_dv.group(1), (
        f"Cache version mismatch: style.css?v={m_css.group(1)}, app.js?v={m_js.group(1)}, DATA_VERSION={m_dv.group(1)}"
    )
    print(f"[OK] Cache-busting version aligned: v={m_dv.group(1)}")


def check_js_syntax():
    if shutil.which("node"):
        subprocess.check_call(["node", "--check", APP_JS])
        print("[OK] JS syntax check passed (`node --check assets/app.js`)")
    else:
        print("[SKIP] node not installed; skipped JS syntax check")


def check_git_safety():
    # Ensure manual_download is ignored and never tracked/staged
    tracked = subprocess.check_output(["git", "-C", ROOT, "ls-files", "manual_download"]).decode().strip()
    assert tracked == "", f"CRITICAL: manual_download files are tracked in git:\n{tracked}"
    staged = subprocess.check_output(["git", "-C", ROOT, "diff", "--cached", "--name-only"]).decode().splitlines()
    bad_staged = [p for p in staged if p.startswith("manual_download")]
    assert not bad_staged, f"CRITICAL: manual_download files are staged:\n{bad_staged}"
    rc = subprocess.call(["git", "-C", ROOT, "check-ignore", "-q", "manual_download"])
    assert rc == 0, "CRITICAL: manual_download/ is NOT ignored by .gitignore!"
    print("[OK] Git safety: manual_download/ is ignored, 0 tracked, 0 staged")


def main():
    check_excel()
    check_json()
    check_cache_versions()
    check_js_syntax()
    check_git_safety()
    print("\nALL PORTAL VERIFICATION CHECKS PASSED!")


if __name__ == "__main__":
    main()
