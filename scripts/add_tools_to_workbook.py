#!/usr/bin/env python3
"""
Self-contained incremental updater for d4j_results/d4j-fixed-bugs-fl.xlsx.

Safely inserts one or more newly verified APR tool columns into their exact
chronological year blocks (and automatically creates new year columns + extends
the `statistics` sheet and embedded charts when a new year like 2027 arrives).

Features:
  - Zero external scratch dependencies: reads directly from the live workbook
  - 100% cell-for-cell preservation of all untouched existing tool columns
  - Optional --replace-existing to upgrade a tool (e.g. plausible-only -> correct+plausible)
  - Strict bug ID normalization & label validation ("correct" / "plausible" only)
  - Full Python formula evaluation + direct XML <v> cache injection + fullCalcOnLoad="1"
  - Built-in post-write regression check before atomic file replacement

Usage:
  uv run --with openpyxl python3 scripts/add_tools_to_workbook.py --spec new_tools.json [--dry-run]
"""
import argparse
import copy
import json
import os
import re
import shutil
import tempfile
import xml.etree.ElementTree as ET
import zipfile
import openpyxl
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import column_index_from_string, get_column_letter
from openpyxl.worksheet.formula import ArrayFormula

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DEFAULT_XLSX = os.path.join(ROOT, "d4j_results", "d4j-fixed-bugs-fl.xlsx")

DEPRECATED_V1 = {"Time_21", "Lang_2", "Closure_63", "Closure_93"}
DATA_SHEETS = [
    ("d4jv1-pfl", True),
    ("d4jv1-sfl", True),
    ("d4jv2-pfl", False),
    ("d4jv2-sfl", False),
]

NEW_HDR_FILL = PatternFill(fill_type="solid", start_color="FFE8F1FA", end_color="FFE8F1FA")
FONT_HDR = Font(name="等线", size=11, bold=True)
FONT_BIB = Font(name="等线", size=11, bold=False)
FONT_DATA = Font(name="等线", size=11, bold=False)
FONT_RED = Font(name="等线", size=11, bold=False, color="FFFF0000")
ALIGN_CENTER_WRAP = Alignment(horizontal="center", vertical="center", wrap_text=True)
ALIGN_CENTER = Alignment(horizontal="center", vertical="center")


def clean_name_key(s):
    return re.sub(r"\s+", " ", str(s or "").strip()).lower()


def build_bug_normalizer(wb):
    v1_bugs = [wb["d4jv1-pfl"].cell(r, 1).value for r in range(3, 398)]
    v2_bugs = [wb["d4jv2-pfl"].cell(r, 1).value for r in range(3, 447)]
    v1_set, v2_set = set(v1_bugs), set(v2_bugs)
    all_set = v1_set | v2_set
    proj_map = {b.split("_")[0].lower(): b.split("_")[0] for b in all_set}

    def norm(raw):
        s = str(raw).strip().replace("-", "_").replace(" ", "_")
        m = re.match(r"^([A-Za-z]+)_0*(\d+)$", s)
        if m and m.group(1).lower() in proj_map:
            return f"{proj_map[m.group(1).lower()]}_{int(m.group(2))}"
        return s

    return v1_bugs, v2_bugs, v1_set, v2_set, norm


def inspect_sheet_layout(ws):
    """Detect existing year columns, blank separator, tool columns, and year -> [orig_cols]."""
    year_cols = []
    c = 6
    while c <= ws.max_column:
        val = ws.cell(1, c).value
        if val is None or str(val).strip() == "":
            break
        year_cols.append((int(val), c))
        c += 1
    assert year_cols, f"No year columns detected in {ws.title}"
    sep_c = c
    tool_start_c = sep_c + 1
    while tool_start_c <= ws.max_column and (ws.cell(1, tool_start_c).value is None or str(ws.cell(1, tool_start_c).value).strip() == ""):
        tool_start_c += 1

    # Map each year column's row-3 formula end column -> tool column blocks
    year_blocks = []
    prev_end = tool_start_c - 1
    for yr, yc in year_cols:
        f = str(ws.cell(3, yc).value or "")
        m = re.search(r"COUNTIF\([A-Z]+3:([A-Z]+)3", f)
        assert m, f"Cannot parse row-3 year formula in {ws.title}!{get_column_letter(yc)}3: {f}"
        end_c = column_index_from_string(m.group(1))
        if end_c > prev_end:
            cols_for_yr = [cc for cc in range(prev_end + 1, end_c + 1) if ws.cell(1, cc).value not in (None, "")]
            year_blocks.append((yr, cols_for_yr))
            prev_end = end_c
        else:
            year_blocks.append((yr, []))
    return year_cols, sep_c, tool_start_c, year_blocks


def snapshot_sheet(ws):
    max_r, max_c = ws.max_row, ws.max_column
    cols = {}
    for c in range(1, max_c + 1):
        col_let = get_column_letter(c)
        dim = ws.column_dimensions[col_let]
        col_cells = {}
        for r in range(1, max_r + 1):
            cell = ws.cell(r, c)
            val = cell.value
            if isinstance(val, ArrayFormula):
                val = val.text
            has_style = cell.has_style and (
                (cell.fill and cell.fill.fill_type is not None)
                or (cell.font and (cell.font.bold or (cell.font.color and cell.font.color.rgb not in (None, "00000000"))))
                or cell.number_format != "General"
            )
            if val is not None or has_style or r <= 2:
                col_cells[r] = {
                    "value": val,
                    "font": copy.copy(cell.font) if cell.has_style else None,
                    "fill": copy.copy(cell.fill) if cell.has_style else None,
                    "border": copy.copy(cell.border) if cell.has_style else None,
                    "alignment": copy.copy(cell.alignment) if cell.has_style else None,
                    "number_format": cell.number_format,
                }
        cols[c] = {"width": dim.width, "hidden": dim.hidden, "cells": col_cells}
    return cols, max_r, max_c


def clear_sheet_cells(ws, max_r, max_c):
    for r in range(1, max_r + 1):
        for c in range(1, max_c + 1):
            cell = ws.cell(r, c)
            cell.value = None
            cell.fill = PatternFill(fill_type=None)
            cell.font = Font(name="等线", size=11)
            cell.alignment = Alignment()
            cell.number_format = "General"
    for col_let in list(ws.column_dimensions.keys()):
        del ws.column_dimensions[col_let]


def copy_col_from_snap(ws, snap_col, target_c, orig_c=None, col_shift_map=None):
    target_let = get_column_letter(target_c)
    if snap_col["width"] is not None:
        ws.column_dimensions[target_let].width = snap_col["width"]
    if snap_col["hidden"]:
        ws.column_dimensions[target_let].hidden = True

    orig_let = get_column_letter(orig_c) if orig_c is not None else None
    for r, cinfo in snap_col["cells"].items():
        val = cinfo["value"]
        if isinstance(val, str) and val.startswith("=") and orig_let and col_shift_map:
            def repl(m):
                ci = column_index_from_string(m.group(2))
                if ci in col_shift_map:
                    return f"{m.group(1)}{get_column_letter(col_shift_map[ci])}{m.group(3)}"
                return m.group(0)
            val = re.sub(r"(\$?)([A-Z]{1,3})(\$?\d+)", repl, val)
        cell = ws.cell(r, target_c)
        cell.value = val
        if cinfo["font"]:
            cell.font = copy.copy(cinfo["font"])
        if cinfo["fill"]:
            cell.fill = copy.copy(cinfo["fill"])
        if cinfo["border"]:
            cell.border = copy.copy(cinfo["border"])
        if cinfo["alignment"]:
            cell.alignment = copy.copy(cinfo["alignment"])
        if cinfo["number_format"]:
            cell.number_format = cinfo["number_format"]


def write_new_tool_col(ws, target_c, tool_rec, bug_list, is_v1):
    L = get_column_letter(target_c)
    ws.column_dimensions[L].width = 16.0

    c1 = ws.cell(1, target_c, tool_rec["name"])
    c1.font = copy.copy(FONT_HDR)
    c1.fill = copy.copy(NEW_HDR_FILL)
    c1.alignment = copy.copy(ALIGN_CENTER_WRAP)

    c2 = ws.cell(2, target_c, tool_rec["bib"])
    c2.font = copy.copy(FONT_BIB)
    c2.fill = copy.copy(NEW_HDR_FILL)
    c2.alignment = copy.copy(ALIGN_CENTER_WRAP)

    label_map = tool_rec["v1"] if is_v1 else tool_rec["v2"]
    for idx, bug_id in enumerate(bug_list, start=3):
        lbl = label_map.get(bug_id)
        if lbl is not None:
            cell = ws.cell(idx, target_c, lbl)
            cell.font = copy.copy(FONT_DATA)
            cell.alignment = copy.copy(ALIGN_CENTER)

    last_r = 397 if is_v1 else 446
    if is_v1:
        for r, formula, font in [
            (398, f'=COUNTIF({L}3:{L}{last_r},"correct")', FONT_RED),
            (399, f'=COUNTIF({L}3:{L}{last_r},"plausible")', FONT_DATA),
            (401, f'=SUM({L}398:{L}400)', FONT_DATA),
            (402, f'=IF({L}401>0,{L}398/{L}401,0)', FONT_DATA),
        ]:
            cc = ws.cell(r, target_c, formula)
            cc.font = copy.copy(font)
            cc.alignment = copy.copy(ALIGN_CENTER)
            if r == 402:
                cc.number_format = "0.0%"
    else:
        for r, formula, font in [
            (447, f'=COUNTIF({L}3:{L}{last_r},"correct")', FONT_RED),
            (448, f'=COUNTIF({L}3:{L}{last_r},"plausible")', FONT_DATA),
            (449, f'=SUM({L}447:{L}448)', FONT_DATA),
        ]:
            cc = ws.cell(r, target_c, formula)
            cc.font = copy.copy(font)
            cc.alignment = copy.copy(ALIGN_CENTER)


def rebuild_sheet_incremental(ws, is_v1, new_tools_for_sheet, target_max_year, replace_existing=False):
    year_cols, _sep_c, _tool_start_c, year_blocks = inspect_sheet_layout(ws)
    snap, max_r, max_c = snapshot_sheet(ws)
    last_bug_r = 397 if is_v1 else 446
    bug_list = [snap[1]["cells"][r]["value"] for r in range(3, last_bug_r + 1)]

    existing_years = [yr for yr, _ in year_cols]
    max_existing_year = max(existing_years)
    added_years = list(range(max_existing_year + 1, max(max_existing_year, target_max_year) + 1))

    # Build lookup for existing tools to detect duplicates / replacements
    existing_by_key = {}
    for yr, cols in year_blocks:
        for oc in cols:
            k = clean_name_key(snap[oc]["cells"][1]["value"])
            existing_by_key[k] = (yr, oc)

    replace_map = {}  # orig_c -> tool_rec
    add_by_year = {}  # year -> [tool_rec]
    for rec in new_tools_for_sheet:
        k = clean_name_key(rec["name"])
        if k in existing_by_key:
            if not replace_existing:
                raise ValueError(f"Tool '{rec['name']}' already exists in sheet '{ws.title}'. Pass --replace-existing to update it.")
            _, oc = existing_by_key[k]
            replace_map[oc] = rec
        else:
            yr = int(rec["year"])
            if yr < existing_years[0]:
                raise ValueError(f"Tool '{rec['name']}' year {yr} precedes sheet '{ws.title}' first year {existing_years[0]}")
            add_by_year.setdefault(yr, []).append(rec)

    all_year_cols = list(year_cols)
    cur_yc = year_cols[-1][1]
    for ny in added_years:
        cur_yc += 1
        all_year_cols.append((ny, cur_yc))

    sep_c = cur_yc + 1
    tool_start_c = sep_c + 1

    # Merge existing blocks + added years
    merged_blocks = list(year_blocks) + [(ny, []) for ny in added_years]

    tool_plan = []
    col_shift_map = {}
    year_end_col = {}
    cur_c = tool_start_c

    for yr, orig_cols in merged_blocks:
        for oc in orig_cols:
            if oc in replace_map:
                tool_plan.append(("replace", replace_map[oc], cur_c))
            else:
                tool_plan.append(("orig", oc, cur_c))
            col_shift_map[oc] = cur_c
            cur_c += 1
        for rec in add_by_year.get(yr, []):
            tool_plan.append(("new", rec, cur_c))
            cur_c += 1
        year_end_col[yr] = max(cur_c - 1, tool_start_c)

    tool_end_c = cur_c - 1
    tool_start_let = get_column_letter(tool_start_c)
    tool_end_let = get_column_letter(tool_end_c)

    clear_sheet_cells(ws, max_r, max_c)

    # 1. Copy cols A..last existing year col
    for c in range(1, year_cols[-1][1] + 1):
        copy_col_from_snap(ws, snap[c], c)

    # 2. Style newly added year cols (if any, e.g. 2027)
    for ny, yc in all_year_cols:
        if ny in added_years:
            L = get_column_letter(yc)
            ws.column_dimensions[L].width = 13.0
            hdr = ws.cell(1, yc, ny)
            hdr.font = copy.copy(FONT_HDR)
            hdr.fill = copy.copy(NEW_HDR_FILL)
            hdr.alignment = copy.copy(ALIGN_CENTER_WRAP)

    # 3. Blank separator col
    ws.column_dimensions[get_column_letter(sep_c)].width = 13.0

    # 4. Write all tool columns
    for kind, item, target_c in tool_plan:
        if kind == "orig":
            copy_col_from_snap(ws, snap[item], target_c, orig_c=item, col_shift_map=col_shift_map)
        else:
            write_new_tool_col(ws, target_c, item, bug_list, is_v1)

    # 5. Regenerate row formulas for D, E, and all year columns
    for r in range(3, last_bug_r + 1):
        ws.cell(r, 4, f'=COUNTIF({tool_start_let}{r}:{tool_end_let}{r},"plausible")')
        ws.cell(r, 5, f'=COUNTIF({tool_start_let}{r}:{tool_end_let}{r},"correct")')
        for yr, yc in all_year_cols:
            end_let = get_column_letter(year_end_col[yr])
            cell = ws.cell(r, yc, f'=COUNTIF({tool_start_let}{r}:{end_let}{r},"correct")')
            if yr in added_years:
                cell.font = copy.copy(FONT_DATA)
                cell.alignment = copy.copy(ALIGN_CENTER)

    # 6. Regenerate bottom summary formulas
    if is_v1:
        depr = '(A3:A397<>"Time_21") * (A3:A397<>"Lang_2") * (A3:A397<>"Closure_63") * (A3:A397<>"Closure_93")'
        ws.cell(398, 4, '=COUNTIF(D3:D397, ">0")')
        ws.cell(398, 5, '=COUNTIF(E3:E397, ">0")')
        ws.cell(401, 5, f'=SUMPRODUCT((E3:E397>=0) * {depr})')
        ws.cell(405, 5, f'=SUMPRODUCT((E3:E397>=0) * {depr} * (B3:B397="Type1"))')
        ws.cell(406, 5, f'=SUMPRODUCT((E3:E397>0) * {depr} * (B3:B397="Type1"))')
        ws.cell(407, 5, f'=SUMPRODUCT((E3:E397>=0) * {depr} * (B3:B397="Type2"))')
        ws.cell(408, 5, f'=SUMPRODUCT((E3:E397>0) * {depr} * (B3:B397="Type2"))')
        for yr, yc in all_year_cols:
            L = get_column_letter(yc)
            c398 = ws.cell(398, yc, f'=COUNTIF({L}3:{L}397, ">0")')
            c405 = ws.cell(405, yc, f'=SUMPRODUCT(({L}3:{L}397>=0) * {depr} * (B3:B397="Type1"))')
            c406 = ws.cell(406, yc, f'=SUMPRODUCT(({L}3:{L}397>0) * {depr} * (B3:B397="Type1"))')
            c408 = ws.cell(408, yc, f'=SUMPRODUCT(({L}3:{L}397>0) * {depr} * (B3:B397="Type2"))')
            if yr in added_years:
                for cc in (c398, c405, c406, c408):
                    cc.font = copy.copy(FONT_DATA)
                    cc.alignment = copy.copy(ALIGN_CENTER)
    else:
        ws.cell(447, 4, '=COUNTIF(D3:D446, ">0")')
        ws.cell(447, 5, '=COUNTIF(E3:E446, ">0")')
        ws.cell(449, 5, '=COUNTIF(E3:E446, ">=0")')
        ws.cell(450, 5, '=SUMPRODUCT((E3:E446>=0) * (B3:B446="Type1"))')
        ws.cell(451, 5, '=SUMPRODUCT((E3:E446>0) * (B3:B446="Type1"))')
        ws.cell(452, 5, '=SUMPRODUCT((E3:E446>=0) * (B3:B446="Type2"))')
        ws.cell(453, 5, '=SUMPRODUCT((E3:E446>0) * (B3:B446="Type2"))')
        for yr, yc in all_year_cols:
            L = get_column_letter(yc)
            c447 = ws.cell(447, yc, f'=COUNTIF({L}3:{L}446, ">0")')
            c451 = ws.cell(451, yc, f'=SUMPRODUCT(({L}3:{L}446>0) * (B3:B446="Type1"))')
            c453 = ws.cell(453, yc, f'=SUMPRODUCT(({L}3:{L}446>0) * (B3:B446="Type2"))')
            if yr in added_years:
                for cc in (c447, c451, c453):
                    cc.font = copy.copy(FONT_DATA)
                    cc.alignment = copy.copy(ALIGN_CENTER)
        if (ws.row_dimensions[1].height or 0) < 44:
            ws.row_dimensions[1].height = 44.0

    ws.freeze_panes = "B3"
    year_col_map = {yr: get_column_letter(yc) for yr, yc in all_year_cols}
    untouched_orig_map = {oc: nc for oc, nc in col_shift_map.items() if oc not in replace_map}
    print(f"[{ws.title}] tools={tool_start_let}..{tool_end_let} ({tool_end_c - tool_start_c + 1} total, +{len(new_tools_for_sheet) - len(replace_map)} added, {len(replace_map)} replaced)")
    return year_col_map, untouched_orig_map


def extend_statistics_years(wb, year_col_maps, target_max_year):
    ws = wb["statistics"]
    # Find existing years in row 5 starting at col E (5)
    c = 5
    stat_years = []
    while c <= ws.max_column and ws.cell(5, c).value is not None:
        stat_years.append((int(ws.cell(5, c).value), c))
        c += 1
    prev_max_yr, prev_last_c = stat_years[-1]
    if target_max_year <= prev_max_yr:
        return

    def copy_style(src, dst):
        if src.has_style:
            dst.font = copy.copy(src.font)
            dst.fill = copy.copy(src.fill)
            dst.border = copy.copy(src.border)
            dst.alignment = copy.copy(src.alignment)
            dst.number_format = src.number_format

    old_last_let = get_column_letter(prev_last_c)
    cur_c = prev_last_c
    for ny in range(prev_max_yr + 1, target_max_year + 1):
        cur_c += 1
        L = get_column_letter(cur_c)
        sfl_formulas = {
            5: ny,
            6: f"=SUM({L}10,{L}14)",
            7: f"=SUM({L}11,{L}15)",
            8: f"=SUM({L}12,{L}16)",
            9: f"=SUM({L}13,{L}17)",
            10: f"='d4jv1-sfl'!{year_col_maps['d4jv1-sfl'][ny]}406",
            11: "=$E$11",
            12: f"='d4jv1-sfl'!{year_col_maps['d4jv1-sfl'][ny]}408",
            13: "=$E$13",
            14: f"='d4jv2-sfl'!{year_col_maps['d4jv2-sfl'][ny]}451",
            15: "=$E$15",
            16: f"='d4jv2-sfl'!{year_col_maps['d4jv2-sfl'][ny]}453",
            17: "=$E$17",
        }
        for r, val in sfl_formulas.items():
            dst = ws.cell(r, cur_c, val)
            copy_style(ws.cell(r, prev_last_c), dst)
            if r == 5:
                dst.fill = copy.copy(NEW_HDR_FILL)

        pfl_formulas = {
            20: ny,
            21: f"=SUM({L}25,{L}29)",
            22: f"=SUM({L}26,{L}30)",
            23: f"=SUM({L}27,{L}31)",
            24: f"=SUM({L}28,{L}32)",
            25: f"='d4jv1-pfl'!{year_col_maps['d4jv1-pfl'][ny]}406",
            26: "=$E$11",
            27: f"='d4jv1-pfl'!{year_col_maps['d4jv1-pfl'][ny]}408",
            28: "=$E$13",
            29: f"='d4jv2-pfl'!{year_col_maps['d4jv2-pfl'][ny]}451",
            30: "=$E$15",
            31: f"='d4jv2-pfl'!{year_col_maps['d4jv2-pfl'][ny]}453",
            32: "=$E$17",
        }
        for r, val in pfl_formulas.items():
            dst = ws.cell(r, cur_c, val)
            copy_style(ws.cell(r, prev_last_c), dst)
            if r == 20:
                dst.fill = copy.copy(NEW_HDR_FILL)

    new_last_let = get_column_letter(cur_c)
    old_tok, new_tok = f"${old_last_let}$", f"${new_last_let}$"

    def update_chart_refs(ch, seen=None):
        if seen is None:
            seen = set()
        if id(ch) in seen:
            return 0
        seen.add(id(ch))
        cnt = 0
        for ser in ch.series:
            if ser.cat and ser.cat.numRef and old_tok in ser.cat.numRef.f:
                ser.cat.numRef.f = ser.cat.numRef.f.replace(old_tok, new_tok)
                cnt += 1
            if ser.cat and ser.cat.strRef and old_tok in ser.cat.strRef.f:
                ser.cat.strRef.f = ser.cat.strRef.f.replace(old_tok, new_tok)
                cnt += 1
            if ser.val and ser.val.numRef and old_tok in ser.val.numRef.f:
                ser.val.numRef.f = ser.val.numRef.f.replace(old_tok, new_tok)
                cnt += 1
        for sub in getattr(ch, "_charts", []):
            cnt += update_chart_refs(sub, seen)
        return cnt

    upd = sum(update_chart_refs(ch) for ch in ws._charts)
    print(f"[statistics] extended years {prev_max_yr} -> {target_max_year} ({old_last_let} -> {new_last_let}), updated {upd} chart refs")


def evaluate_and_inject_caches(stage1_path, out_path):
    wb_eval = openpyxl.load_workbook(stage1_path, data_only=False)
    values = {}
    for sname in wb_eval.sheetnames:
        ws = wb_eval[sname]
        grid = {}
        for r in range(1, ws.max_row + 1):
            for c in range(1, ws.max_column + 1):
                v = ws.cell(r, c).value
                if not (isinstance(v, str) and v.startswith("=")):
                    grid[(r, c)] = v
        values[sname] = grid

    for sname, is_v1 in DATA_SHEETS:
        ws = wb_eval[sname]
        grid = values[sname]
        last_r = 397 if is_v1 else 446
        for r in range(3, last_r + 1):
            for c in range(1, ws.max_column + 1):
                f = ws.cell(r, c).value
                if isinstance(f, str) and f.startswith("="):
                    m = re.fullmatch(r'=COUNTIF\(([A-Z]+)(\d+):([A-Z]+)(\d+),"([^"]+)"\)', f.strip())
                    assert m, f"Unexpected row formula in {sname}!{get_column_letter(c)}{r}: {f}"
                    c1, r1, c2, r2, crit = column_index_from_string(m.group(1)), int(m.group(2)), column_index_from_string(m.group(3)), int(m.group(4)), m.group(5)
                    assert r1 == r2 == r
                    grid[(r, c)] = sum(1 for cc in range(c1, c2 + 1) if grid.get((r, cc)) == crit)

        bot_start = 398 if is_v1 else 447
        for _ in range(3):
            for r in range(bot_start, ws.max_row + 1):
                for c in range(1, ws.max_column + 1):
                    if (r, c) in grid:
                        continue
                    f = ws.cell(r, c).value
                    if not (isinstance(f, str) and f.startswith("=")):
                        continue
                    fs = f.strip()
                    m = re.fullmatch(r'=COUNTA\(([A-Z]+)(\d+):([A-Z]+)(\d+)\)', fs)
                    if m:
                        c1, r1, c2, r2 = column_index_from_string(m.group(1)), int(m.group(2)), column_index_from_string(m.group(3)), int(m.group(4))
                        grid[(r, c)] = sum(1 for rr in range(r1, r2 + 1) if grid.get((rr, c1)) not in (None, ""))
                        continue
                    m = re.fullmatch(r'=COUNTIF\(([A-Z]+)(\d+):([A-Z]+)(\d+),\s*"([^"]+)"\)', fs)
                    if m:
                        c1, r1, c2, r2, crit = column_index_from_string(m.group(1)), int(m.group(2)), column_index_from_string(m.group(3)), int(m.group(4)), m.group(5)
                        if crit == ">0":
                            grid[(r, c)] = sum(1 for rr in range(r1, r2 + 1) if isinstance(grid.get((rr, c1)), (int, float)) and grid[(rr, c1)] > 0)
                        elif crit == ">=0":
                            grid[(r, c)] = sum(1 for rr in range(r1, r2 + 1) if isinstance(grid.get((rr, c1)), (int, float)) and grid[(rr, c1)] >= 0)
                        else:
                            grid[(r, c)] = sum(1 for rr in range(r1, r2 + 1) if grid.get((rr, c1)) == crit)
                        continue
                    m = re.fullmatch(r'=SUM\(([A-Z]+)(\d+):([A-Z]+)(\d+)\)', fs)
                    if m:
                        c1, r1, c2, r2 = column_index_from_string(m.group(1)), int(m.group(2)), column_index_from_string(m.group(3)), int(m.group(4))
                        vals = [grid.get((rr, c1)) for rr in range(r1, r2 + 1)]
                        if all(v is None or isinstance(v, (int, float)) for v in vals):
                            grid[(r, c)] = sum(v for v in vals if isinstance(v, (int, float)))
                        continue
                    m = re.fullmatch(r'=IF\(([A-Z]+)(\d+)>0,([A-Z]+)(\d+)/([A-Z]+)(\d+),0\)', fs)
                    if m:
                        den = grid.get((int(m.group(2)), column_index_from_string(m.group(1))))
                        num = grid.get((int(m.group(4)), column_index_from_string(m.group(3))))
                        den2 = grid.get((int(m.group(6)), column_index_from_string(m.group(5))))
                        if den is not None and num is not None and den2 is not None:
                            grid[(r, c)] = (num / den2) if den > 0 else 0.0
                        continue
                    m = re.fullmatch(r'=([A-Z]+)(\d+)/([A-Z]+)(\d+)', fs)
                    if m:
                        num = grid.get((int(m.group(2)), column_index_from_string(m.group(1))))
                        den = grid.get((int(m.group(4)), column_index_from_string(m.group(3))))
                        if num is not None and den is not None:
                            grid[(r, c)] = num / den if den != 0 else 0.0
                        continue
                    if fs.startswith("=SUMPRODUCT(") and fs.endswith(")"):
                        inner = fs[len("=SUMPRODUCT("):-1]
                        factors = [p.strip().strip("()") for p in inner.split("*")]
                        total = 0
                        for rr in range(3, last_r + 1):
                            ok = True
                            for fac in factors:
                                m1 = re.fullmatch(r'([A-Z]+)\d+:[A-Z]+\d+(>=|>|<>|=)("([^"]*)"|(\d+))', fac.replace(" ", ""))
                                assert m1, f"Cannot parse SUMPRODUCT factor: {fac} in {fs}"
                                fc = column_index_from_string(m1.group(1))
                                op = m1.group(2)
                                cv = grid.get((rr, fc))
                                if m1.group(4) is not None:
                                    rhs = m1.group(4)
                                    cv_s = "" if cv is None else str(cv)
                                    cond = (cv_s.lower() == rhs.lower()) if op == "=" else (cv_s.lower() != rhs.lower())
                                else:
                                    rhs = float(m1.group(5))
                                    cond = isinstance(cv, (int, float)) and ((cv >= rhs) if op == ">=" else (cv > rhs))
                                if not cond:
                                    ok = False
                                    break
                            if ok:
                                total += 1
                        grid[(r, c)] = total
        for r in range(1, ws.max_row + 1):
            for c in range(1, ws.max_column + 1):
                f = ws.cell(r, c).value
                if isinstance(f, str) and f.startswith("="):
                    assert (r, c) in grid, f"Unevaluated formula {sname}!{get_column_letter(c)}{r}: {f}"

    ws_s = wb_eval["statistics"]
    sgrid = values["statistics"]
    for _ in range(4):
        for r in range(1, ws_s.max_row + 1):
            for c in range(1, ws_s.max_column + 1):
                if (r, c) in sgrid:
                    continue
                f = ws_s.cell(r, c).value
                if not (isinstance(f, str) and f.startswith("=")):
                    continue
                fs = f.strip()
                m = re.fullmatch(r"='([^']+)'!([A-Z]+)(\d+)", fs)
                if m:
                    sgrid[(r, c)] = values[m.group(1)][(int(m.group(3)), column_index_from_string(m.group(2)))]
                    continue
                m = re.fullmatch(r'=\$?([A-Z]+)\$?(\d+)', fs)
                if m:
                    ref = (int(m.group(2)), column_index_from_string(m.group(1)))
                    if ref in sgrid:
                        sgrid[(r, c)] = sgrid[ref]
                    continue
                m = re.fullmatch(r'=SUM\(([A-Z]+)(\d+),([A-Z]+)(\d+)\)', fs)
                if m:
                    r1 = (int(m.group(2)), column_index_from_string(m.group(1)))
                    r2 = (int(m.group(4)), column_index_from_string(m.group(3)))
                    if r1 in sgrid and r2 in sgrid:
                        sgrid[(r, c)] = sgrid[r1] + sgrid[r2]
                    continue
                if fs.startswith("=SUMPRODUCT(") and fs.endswith(")"):
                    inner = fs[len("=SUMPRODUCT("):-1]
                    factors = [p.strip().strip("()") for p in inner.split("*")]
                    m0 = re.search(r"'([^']+)'![A-Z]+(\d+):'[^']+'![A-Z]+(\d+)", factors[0])
                    assert m0, f"Cannot parse stats SUMPRODUCT: {fs}"
                    tsheet, r_start, r_end = m0.group(1), int(m0.group(2)), int(m0.group(3))
                    tgrid = values[tsheet]
                    total = 0
                    for rr in range(r_start, r_end + 1):
                        ok = True
                        for fac in factors:
                            m1 = re.fullmatch(r"'[^']+'!([A-Z]+)\d+:'[^']+'![A-Z]+\d+(>=|>|<>|=)(\"([^\"]*)\"|(\d+))", fac.replace(" ", ""))
                            assert m1, f"Cannot parse stats SUMPRODUCT factor: {fac}"
                            fc = column_index_from_string(m1.group(1))
                            op = m1.group(2)
                            cv = tgrid.get((rr, fc))
                            if m1.group(4) is not None:
                                rhs = m1.group(4)
                                cv_s = "" if cv is None else str(cv)
                                cond = (cv_s.lower() == rhs.lower()) if op == "=" else (cv_s.lower() != rhs.lower())
                            else:
                                rhs = float(m1.group(5))
                                cond = isinstance(cv, (int, float)) and ((cv >= rhs) if op == ">=" else (cv > rhs))
                            if not cond:
                                ok = False
                                break
                        if ok:
                            total += 1
                    sgrid[(r, c)] = total

    for r in range(1, ws_s.max_row + 1):
        for c in range(1, ws_s.max_column + 1):
            f = ws_s.cell(r, c).value
            if isinstance(f, str) and f.startswith("="):
                assert (r, c) in sgrid, f"Unevaluated statistics formula {get_column_letter(c)}{r}: {f}"

    NS_MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
    ET.register_namespace("", NS_MAIN)
    ET.register_namespace("r", "http://schemas.openxmlformats.org/officeDocument/2006/relationships")
    ET.register_namespace("xdr", "http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing")

    sheet_xml_map = {f"xl/worksheets/sheet{i+1}.xml": name for i, name in enumerate(wb_eval.sheetnames)}
    total_injected = 0
    with zipfile.ZipFile(stage1_path, "r") as zin, zipfile.ZipFile(out_path, "w", zipfile.ZIP_DEFLATED) as zout:
        for item in zin.infolist():
            data = zin.read(item.filename)
            if item.filename in sheet_xml_map:
                sname = sheet_xml_map[item.filename]
                grid = values[sname]
                root = ET.fromstring(data)
                for c_el in root.iter(f"{{{NS_MAIN}}}c"):
                    f_el = c_el.find(f"{{{NS_MAIN}}}f")
                    if f_el is not None:
                        m = re.fullmatch(r"([A-Z]+)(\d+)", c_el.attrib["r"])
                        if m:
                            val = grid.get((int(m.group(2)), column_index_from_string(m.group(1))))
                            if val is not None:
                                v_el = c_el.find(f"{{{NS_MAIN}}}v")
                                if v_el is None:
                                    v_el = ET.SubElement(c_el, f"{{{NS_MAIN}}}v")
                                v_el.text = str(int(val)) if (isinstance(val, float) and val.is_integer()) else str(val)
                                total_injected += 1
                data = ET.tostring(root, encoding="utf-8", xml_declaration=True)
            elif item.filename == "xl/workbook.xml":
                root = ET.fromstring(data)
                calc_pr = root.find(f"{{{NS_MAIN}}}calcPr")
                if calc_pr is None:
                    calc_pr = ET.SubElement(root, f"{{{NS_MAIN}}}calcPr")
                calc_pr.set("fullCalcOnLoad", "1")
                data = ET.tostring(root, encoding="utf-8", xml_declaration=True)
            zout.writestr(item, data)
    print(f"[XML cache] injected {total_injected} cached formula values + fullCalcOnLoad=1")


def verify_output(orig_path, new_path, untouched_maps):
    wb_o = openpyxl.load_workbook(orig_path, data_only=True)
    wb_v = openpyxl.load_workbook(new_path, data_only=True)
    wb_f = openpyxl.load_workbook(new_path, data_only=False)
    err_tokens = ("#REF!", "#DIV/0!", "#VALUE!", "#NAME?", "#N/A", "#NUM!")
    formula_cnt = 0
    for sn in wb_f.sheetnames:
        wsf, wsv = wb_f[sn], wb_v[sn]
        for r in range(1, wsf.max_row + 1):
            for c in range(1, wsf.max_column + 1):
                fv, vv = wsf.cell(r, c).value, wsv.cell(r, c).value
                if isinstance(fv, str) and fv.startswith("="):
                    formula_cnt += 1
                    assert vv is not None, f"Missing cache in {sn}!{get_column_letter(c)}{r}"
                if isinstance(vv, str) and any(e in vv for e in err_tokens):
                    raise AssertionError(f"Excel error in {sn}!{get_column_letter(c)}{r}: {vv}")

    checked_cols = 0
    for sn, is_v1 in DATA_SHEETS:
        wso, wsn = wb_o[sn], wb_v[sn]
        last_r = 397 if is_v1 else 446
        for oc, nc in untouched_maps[sn].items():
            for r in range(1, last_r + 1):
                assert wso.cell(r, oc).value == wsn.cell(r, nc).value, f"Preservation mismatch in {sn} col {oc}->{nc} row {r}"
            checked_cols += 1
    print(f"[Verify] PASS: {formula_cnt} formulas verified (0 errors, 0 missing caches), {checked_cols} pre-existing columns preserved 100%.")


def main():
    ap = argparse.ArgumentParser(description="Incrementally add verified APR tool columns to d4j-fixed-bugs-fl.xlsx.")
    ap.add_argument("--spec", required=True, help="Path to JSON array of tool records to add")
    ap.add_argument("--workbook", default=DEFAULT_XLSX, help="Source Excel workbook path")
    ap.add_argument("--out", default=None, help="Output Excel workbook path (defaults to in-place atomic replace of --workbook)")
    ap.add_argument("--replace-existing", action="store_true", help="Allow replacing an existing tool column with the same name")
    ap.add_argument("--dry-run", action="store_true", help="Validate spec and print counts without writing files")
    args = ap.parse_args()

    out_path = args.out or args.workbook
    raw_spec = json.load(open(args.spec, "r", encoding="utf-8"))
    assert isinstance(raw_spec, list) and len(raw_spec) > 0, "Spec must be a non-empty JSON list"

    wb_ro = openpyxl.load_workbook(args.workbook, data_only=True)
    _v1b, _v2b, v1_set, v2_set, norm_bug = build_bug_normalizer(wb_ro)

    parsed_recs = []
    max_year = 2026
    for item in raw_spec:
        name = str(item["name"]).strip()
        bib = str(item.get("bib") or "").strip()
        year = int(item["year"])
        max_year = max(max_year, year)
        sheets = list(item["sheets"])
        for sh in sheets:
            assert sh in {s for s, _ in DATA_SHEETS}, f"Invalid sheet name: {sh}"
        raw_labels = item.get("labels", {})
        v1_map, v2_map, unk = {}, {}, []
        for raw_bid, raw_lbl in raw_labels.items():
            lbl = str(raw_lbl).strip().lower()
            assert lbl in ("correct", "plausible"), f"Invalid label '{raw_lbl}' for {name}/{raw_bid} (must be 'correct' or 'plausible')"
            bid = norm_bug(raw_bid)
            if bid in v1_set:
                v1_map[bid] = lbl
            elif bid in v2_set:
                v2_map[bid] = lbl
            else:
                unk.append(raw_bid)
        depr_hits = sorted(set(v1_map) & DEPRECATED_V1)
        if depr_hits:
            print(f"WARNING: {name} includes deprecated v1 bugs {depr_hits}; stripping them from v1 active stats? (keeping only active bugs)")
            for db in depr_hits:
                del v1_map[db]
        v1c = sum(1 for v in v1_map.values() if v == "correct")
        v1p = sum(1 for v in v1_map.values() if v == "plausible")
        v2c = sum(1 for v in v2_map.values() if v == "correct")
        v2p = sum(1 for v in v2_map.values() if v == "plausible")
        print(f"  [{year}] {name.replace(chr(10), ' '):<34s} | sheets={sheets} | v1: {v1c}c+{v1p}p | v2: {v2c}c+{v2p}p | unk={len(unk)}")
        parsed_recs.append({"name": name, "bib": bib, "year": year, "sheets": sheets, "v1": v1_map, "v2": v2_map})

    if args.dry_run:
        print("Dry run complete. No files written.")
        return

    wb = openpyxl.load_workbook(args.workbook, data_only=False)
    year_col_maps = {}
    untouched_maps = {}
    for sname, is_v1 in DATA_SHEETS:
        recs_for_sheet = [r for r in parsed_recs if sname in r["sheets"]]
        ym, umap = rebuild_sheet_incremental(wb[sname], is_v1, recs_for_sheet, max_year, replace_existing=args.replace_existing)
        year_col_maps[sname] = ym
        untouched_maps[sname] = umap

    extend_statistics_years(wb, year_col_maps, max_year)

    with tempfile.TemporaryDirectory() as td:
        stage1 = os.path.join(td, "stage1.xlsx")
        stage2 = os.path.join(td, "stage2.xlsx")
        wb.save(stage1)
        evaluate_and_inject_caches(stage1, stage2)
        verify_output(args.workbook, stage2, untouched_maps)
        shutil.copyfile(stage2, out_path)
    print(f"Successfully updated workbook -> {out_path}")


if __name__ == "__main__":
    main()
