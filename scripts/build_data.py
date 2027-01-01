#!/usr/bin/env python3
"""
Convert d4j_results/d4j-fixed-bugs-fl.xlsx into compact, structured JSON
for the interactive APR Statistics web dashboard (data/d4j_data.json).
"""
import json
import os
import re
from datetime import datetime, timezone
import openpyxl

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
XLSX_PATH = os.path.join(ROOT, "d4j_results", "d4j-fixed-bugs-fl.xlsx")
OUT_JSON = os.path.join(ROOT, "data", "d4j_data.json")
BENCHMARKS_JSON = os.path.join(ROOT, "data", "benchmarks.json")
TOOL_LINKS_JSON = os.path.join(ROOT, "scripts", "tool_links.json")
BASE_TOOL_LINKS = json.load(open(TOOL_LINKS_JSON, "r", encoding="utf-8")) if os.path.exists(TOOL_LINKS_JSON) else {}
SF_BUGS_JSON = os.path.join(ROOT, "scripts", "sf_bugs.json")
SF_BUG_SET = set(json.load(open(SF_BUGS_JSON, "r", encoding="utf-8"))) if os.path.exists(SF_BUGS_JSON) else set()

DEPRECATED_V1 = {"Time_21", "Lang_2", "Closure_63", "Closure_93"}

# Rich provenance metadata for newly supplemented works (2024–2026)
NEW_WORK_META = {
    "CigaR": {
        "venue": "arXiv 2024",
        "paperTitle": "CigaR: Cost-efficient Program Repair with LLMs",
        "paperUrl": "https://arxiv.org/abs/2402.06598",
        "repoUrl": "https://github.com/ASSERT-KTH/cigar",
        "flDetail": "PFL (SL/SH/SF)",
        "labelMode": "correct+plausible",
        "sourcePath": "output/output.tar.gz.aa -> defects4j_RapidCapr/{fixed_patch_summary,summary}.csv",
    },
    "RepairLLaMA (TSE25, pfl)": {
        "venue": "IEEE TSE 2025",
        "paperTitle": "RepairLLaMA: Efficient Representations and Fine-Tuned Adapters for Program Repair",
        "paperUrl": "https://arxiv.org/abs/2312.15698",
        "repoUrl": "https://github.com/ASSERT-KTH/repairllama",
        "flDetail": "PFL (IR4×OR2)",
        "labelMode": "correct+plausible",
        "sourcePath": "results/3_martin/evaluation_defects4j_repairllama_ir4_or2_martin.jsonl",
    },
    "D4C": {
        "venue": "ICSE 2025",
        "paperTitle": "Aligning the Objective of LLM-based Program Repair",
        "paperUrl": "https://arxiv.org/abs/2404.08877",
        "repoUrl": "https://github.com/CUHK-Shenzhen-SE/D4C",
        "flDetail": "PFL (function-level)",
        "labelMode": "correct+plausible",
        "sourcePath": "archive/defects4j/{correct_id.txt, eval_d4c_gpt_archived.csv}",
    },
    "DEVLoRe (AutoFL, Union)": {
        "venue": "ACM TOSEM 2025",
        "paperTitle": "Integrating Various Software Artifacts for Better LLM-based Bug Localization and Program Repair",
        "paperUrl": "https://arxiv.org/abs/2412.03905",
        "repoUrl": "https://github.com/XYZboom/DEVLoRe",
        "flDetail": "Automated FL (RQ3, Issue+Stack+Debug)",
        "labelMode": "correct+plausible",
        "sourcePath": "DEVLoRe-Data.zip -> Discussion/patch_evaluated_as_correct/Union & RQ3/2_plausible_patch_from_localized_buggy_line",
    },
    "DEVLoRe (pfl, plausible only)": {
        "venue": "ACM TOSEM 2025",
        "paperTitle": "Integrating Various Software Artifacts for Better LLM-based Bug Localization and Program Repair",
        "paperUrl": "https://arxiv.org/abs/2412.03905",
        "repoUrl": "https://github.com/XYZboom/DEVLoRe",
        "flDetail": "PFL (RQ2 PatchBaselineIssueStackDebug)",
        "labelMode": "plausible-only",
        "sourcePath": "DEVLoRe-Data.zip -> RQ2/.../PatchBaselineIssueStackDebug",
    },
    "MORepair (plausible only)": {
        "venue": "ACM TOSEM 2025",
        "paperTitle": "MORepair: Teaching LLMs to Repair Code via Multi-Objective Fine-tuning",
        "paperUrl": "https://arxiv.org/abs/2404.12636",
        "repoUrl": "https://github.com/GLEAM-Lab/morepair",
        "flDetail": "PFL (371 SF bugs)",
        "labelMode": "plausible-only",
        "sourcePath": "defects4j.tar.zst -> defects4j/results/morepair/*-validated.jsonl",
    },
    "ARJA-CLM (SBFL, ext.)": {
        "venue": "arXiv 2024 / 2026 Ext. Eval",
        "paperTitle": "Revisiting Evolutionary Program Repair via Code Language Model (Extended D4J v2.0.1 SBFL Eval)",
        "paperUrl": "https://arxiv.org/abs/2408.10486",
        "repoUrl": "https://github.com/chengkangda2/ARJACLM",
        "flDetail": "SBFL (Ochiai method-level, 773 bugs)",
        "labelMode": "correct+plausible",
        "sourcePath": "{correct_patches/FL_correct_patches, plausible_patches/FL_plausible_patches}",
    },
    "MultiMend": {
        "venue": "ASEJ 2026",
        "paperTitle": "MultiMend: Multilingual Program Repair with Context Augmentation and Multi-Hunk Patch Generation",
        "paperUrl": "https://arxiv.org/abs/2501.16044",
        "repoUrl": "https://github.com/h4iku/MultiMend",
        "flDetail": "PFL (single- & multi-hunk)",
        "labelMode": "correct+plausible",
        "sourcePath": "results/Defects4J-v{1.2,2.0}/outputs-multimend/plausible_patches_100",
    },
    "DynaFix (GPT-4, SF)": {
        "venue": "JSS 2026",
        "paperTitle": "DynaFix: Iterative Automated Program Repair Driven by Execution-Level Dynamic Information",
        "paperUrl": "https://arxiv.org/abs/2512.24635",
        "repoUrl": "https://github.com/gujiprogram/DynaFix",
        "flDetail": "PFL (GPT-4, single-function)",
        "labelMode": "correct+plausible",
        "sourcePath": "Result/RQ1/DynaFix_GPT4/eval_*.csv & Result/Baseline/DynaFix_GPT4_*.json",
    },
    "DynaFix (GPT-4o, SF+MF)": {
        "venue": "JSS 2026",
        "paperTitle": "DynaFix: Iterative Automated Program Repair Driven by Execution-Level Dynamic Information",
        "paperUrl": "https://arxiv.org/abs/2512.24635",
        "repoUrl": "https://github.com/gujiprogram/DynaFix",
        "flDetail": "PFL (GPT-4o, SF+MF; +9 v3.0 Collections excluded)",
        "labelMode": "correct+plausible",
        "sourcePath": "Result/RQ1/DynaFix_GPT4o & Result/RQ4/Defects4J_Multi_Function",
    },
    "DynaFix (SBFL, plausible only)": {
        "venue": "JSS 2026",
        "paperTitle": "DynaFix: Iterative Automated Program Repair Driven by Execution-Level Dynamic Information",
        "paperUrl": "https://arxiv.org/abs/2512.24635",
        "repoUrl": "https://github.com/gujiprogram/DynaFix",
        "flDetail": "SBFL (GZoltar+Ochiai Top-5, v1.2 SF)",
        "labelMode": "plausible-only",
        "sourcePath": "Result/RQ1/SBFL/.../eval_*.csv",
    },
    "VibeRepair": {
        "venue": "arXiv Feb 2026",
        "paperTitle": "Specification Vibing for Automated Program Repair",
        "paperUrl": "https://arxiv.org/abs/2602.08263",
        "repoUrl": "https://anonymous.4open.science/r/VibeRepair-9D73/",
        "flDetail": "PFL (SF+MF, correct patches released)",
        "labelMode": "correct-only",
        "sourcePath": "correct_patches/Defects4J/v{1.2,2.0}/{single,multi}-function/*.json",
    },
    "PAFT (DS-Coder-6.7B)": {
        "venue": "arXiv Apr 2026",
        "paperTitle": "PAFT: Preservation Aware Fine-Tuning for Minimal-Edit Program Repair",
        "paperUrl": "https://arxiv.org/abs/2604.03113",
        "repoUrl": "https://github.com/GLEAM-Lab/PAFT",
        "flDetail": "PFL (371 SF bugs, 2-annotator consensus)",
        "labelMode": "correct+plausible",
        "sourcePath": "scripts/correctness_annotation_labels_20260710.json",
    },
    "PSearch": {
        "venue": "ASE 2026",
        "paperTitle": "PSearch: Search-based Patch Generation in the Era of LLM-based Automated Program Repair",
        "paperUrl": "https://arxiv.org/abs/2507.01827",
        "repoUrl": "https://github.com/Tomsawyerhu/Psearch",
        "flDetail": "PFL (SL/SH/SF, GPT-3.5-turbo 500-patch budget)",
        "labelMode": "correct+plausible",
        "sourcePath": "data/manual_mcts_gpt_3.5_turbo_500patch.txt",
    },
    "CT-Repair (GPT-5.4-mini)": {
        "venue": "arXiv Jul 2026",
        "paperTitle": "Multi-Perspective Agentic Program Repair via Code Property Graphs and Temporal Execution Graphs",
        "paperUrl": "https://arxiv.org/abs/2607.12605",
        "repoUrl": "https://anonymous.4open.science/r/CT-Repair-6D29/",
        "flDetail": "PFL (SF+MF, single-model GPT-5.4-mini; +13c/14p v3.0 Collections excluded -> 388c/461p total)",
        "labelMode": "correct+plausible",
        "sourcePath": "RQ/RQ1/CT-Repair_gpt-5.4-mini_3_patch_{sf,mf}/patch_correctness_labels.csv",
    },
    "HAFixAgent (pfl, plausible only)": {
        "venue": "arXiv 2025/2026 v4",
        "paperTitle": "HAFixAgent: History-Aware Agentic Program Repair",
        "paperUrl": "https://arxiv.org/abs/2511.01047",
        "repoUrl": "https://github.com/SAILResearch/HAFixAgent",
        "flDetail": "PFL (DeepSeek-V3.2-Exp fl_diff; +21 v3.0 Collections excluded)",
        "labelMode": "plausible-only",
        "sourcePath": "results/defects4j/llm_judge_1line/*/*/*_8_result.json",
    },
    "HAFixAgent (SBFL, plausible only)": {
        "venue": "arXiv 2025/2026 v4",
        "paperTitle": "HAFixAgent: History-Aware Agentic Program Repair",
        "paperUrl": "https://arxiv.org/abs/2511.01047",
        "repoUrl": "https://github.com/SAILResearch/HAFixAgent",
        "flDetail": "SBFL GZoltar (DeepSeek-V3.2-Exp fn_pair; +21 v3.0 Collections excluded)",
        "labelMode": "plausible-only",
        "sourcePath": "results/sbfl/defects4j/llm_judge_1line/*/*/*_7_result.json",
    },
    "REPATT (pfl, plausible only)": {
        "venue": "ICSME 2025",
        "paperTitle": "Boosting Redundancy-based Automated Program Repair by Fine-grained Pattern Mining",
        "paperUrl": "https://arxiv.org/abs/2312.15955",
        "repoUrl": "https://zenodo.org/records/14997209",
        "flDetail": "PFL (two-level pattern mining; artifact releases 132 plausible patches without standalone correctness list, paper reports 75c/138p)",
        "labelMode": "plausible-only",
        "sourcePath": "Repatt.zip -> Repatt/Patches/Repatt/<Project>/<BugId>/*.patch",
    },
    "REPATT (SBFL, plausible only)": {
        "venue": "ICSME 2025",
        "paperTitle": "Boosting Redundancy-based Automated Program Repair by Fine-grained Pattern Mining",
        "paperUrl": "https://arxiv.org/abs/2312.15955",
        "repoUrl": "https://zenodo.org/records/14997209",
        "flDetail": "SBFL (Ochiai/GZoltar; artifact releases 38 plausible patches without standalone correctness list, paper reports 31c/37p)",
        "labelMode": "plausible-only",
        "sourcePath": "Repatt.zip -> Repatt/SBFLPatches/Repatt/<Project>/<BugId>/*.patch",
    },
    "PracRepair (GPT-4o)": {
        "venue": "arXiv Jun 2026",
        "paperTitle": "PracRepair: LLM-Empowered Automated Program Repair Inspired by Human-Like Debugging Practices",
        "paperUrl": "https://arxiv.org/abs/2606.17612",
        "repoUrl": "https://doi.org/10.5281/zenodo.19336422",
        "flDetail": "PFL (SF+MF, single-model GPT-4o; 333c matches Table III, artifact plausible_patch has 368 vs 413 in Table III)",
        "labelMode": "correct+plausible",
        "sourcePath": "PracRepair.zip -> results/D4J/{correct_patch,plausible_patch}/*.java",
    },
    "MultiFixer (GPT-3.5-Turbo)": {
        "venue": "ASE 2026",
        "paperTitle": "MultiFixer: A Coordinator-Proposer Based Multi-Agent Framework For Fixing Multi-Hunk Bugs",
        "paperUrl": "https://arxiv.org/abs/2607.26591",
        "repoUrl": "https://zenodo.org/records/21223018",
        "flDetail": "PFL (all 835 SH+MH bugs, single-model GPT-3.5-Turbo; 100 Exact + 226 Equivalent = 326c / 412p)",
        "labelMode": "correct+plausible",
        "sourcePath": "Multi-Hunk-APR.zip -> result/d4j_patch/multifix_humancheck.xlsx & baseline/MultiFixer/plausible.txt",
    },
    "CausalRepair (DeepSeek-V3)": {
        "venue": "ISSTA 2026",
        "paperTitle": "CausalRepair: Bridging the Causality Gap in Large Language Model-Based Automated Program Repair via Dual-Slicing",
        "paperUrl": "https://arxiv.org/abs/2608.10613",
        "repoUrl": "https://github.com/wLinHoo/CausalRepair",
        "flDetail": "PFL (SF, single-model DeepSeek-V3, correct patches released; paper reports 162/191 v1 + 151/174 v2)",
        "labelMode": "correct-only",
        "sourcePath": "Results/correct_patches/*.java",
    },
}

AUDITED_NOT_ADDED = [
    {"name": "AdverIntent-Agent", "venue": "ISSTA 2025", "url": "https://arxiv.org/abs/2505.13008", "reason": "Zenodo 托管 (zenodo.15367930)，返回 HTTP 403 反爬拦截"},
    {"name": "BRIEF", "venue": "arXiv 2026", "url": "https://arxiv.org/abs/2611.38455", "reason": "Anonymous 4open 链接已过期"},
    {"name": "BoostAPR", "venue": "ICML 2026", "url": "https://arxiv.org/abs/2605.09134", "reason": "GitHub 仓库仅公开代码，未包含逐缺陷结果"},
    {"name": "HAFix", "venue": "EMSE 2026", "url": "https://arxiv.org/abs/2501.09135", "reason": "GitHub 仓库仅公开代码与历史特征元数据，无逐缺陷补丁结果"},
    {"name": "TraceRepair / DebugRepair / TokenRepair / RelRepair / SiblingRepair / FLAMES", "venue": "2025–2026", "url": "https://arxiv.org/abs/2604.02647", "reason": "尚未公开逐缺陷评估结果或仓库暂不可用"},
]


def clean_name(raw):
    s = str(raw or "").strip()
    s = re.sub(r"\s+", " ", s)
    return s


def infer_year_from_formulas(ws_f, tool_start_col, year_cols):
    """Map each tool column index to its exact timeline year based on row-3 cumulative COUNTIF ranges."""
    from openpyxl.utils import column_index_from_string

    col_to_year = {}
    prev_end = tool_start_col - 1
    for yr, yc in year_cols:
        f = str(ws_f.cell(3, yc).value or "")
        m = re.search(r"COUNTIF\([A-Z]+3:([A-Z]+)3", f)
        if not m:
            continue
        end_c = column_index_from_string(m.group(1))
        for c in range(prev_end + 1, end_c + 1):
            col_to_year[c] = yr
        prev_end = max(prev_end, end_c)
    return col_to_year


def parse_sheet(wb_v, wb_f, sheet_name, is_v1, tool_start_col, year_cols):
    ws_v = wb_v[sheet_name]
    ws_f = wb_f[sheet_name]
    last_r = 397 if is_v1 else 446

    bugs = []
    for r in range(3, last_r + 1):
        bid = str(ws_v.cell(r, 1).value).strip()
        proj = bid.split("_")[0]
        hunk = str(ws_v.cell(r, 2).value or "").strip()  # Type1 or Type2
        dep = str(ws_v.cell(r, 3).value or "").strip().lower()  # single / independent / coupled
        is_depr = is_v1 and (bid in DEPRECATED_V1)
        bugs.append({
            "id": bid,
            "p": proj,
            "t": hunk,
            "d": dep,
            "f": "sf" if bid in SF_BUG_SET else "mf",
            "dep": is_depr,
        })

    col_to_year = infer_year_from_formulas(ws_f, tool_start_col, year_cols)
    tools = []
    for c in range(tool_start_col, ws_v.max_column + 1):
        raw_name = ws_v.cell(1, c).value
        if raw_name is None or str(raw_name).strip() == "":
            continue
        name = clean_name(raw_name)
        bib = str(ws_v.cell(2, c).value or "").strip()
        yr = col_to_year.get(c, 2026)

        # Check if newly supplemented (light-blue header fill FFE8F1FA or in NEW_WORK_META)
        fill_rgb = ws_v.cell(1, c).fill.start_color.rgb if ws_v.cell(1, c).fill and ws_v.cell(1, c).fill.start_color else None
        is_new = (fill_rgb == "FFE8F1FA") or (name in NEW_WORK_META)

        corr_idx = []
        plau_idx = []
        other_idx = []
        for i, r in enumerate(range(3, last_r + 1)):
            v = ws_v.cell(r, c).value
            if v is None:
                continue
            vs = str(v).strip().lower()
            if vs == "correct":
                corr_idx.append(i)
            elif vs == "plausible":
                plau_idx.append(i)
            elif vs:
                other_idx.append((i, vs))

        # Determine label mode & resolve paper/repo metadata for ALL tools (new & existing)
        meta = NEW_WORK_META.get(name)
        if meta:
            label_mode = meta["labelMode"]
        else:
            if len(corr_idx) == 0 and len(plau_idx) > 0:
                label_mode = "plausible-only"
            elif len(corr_idx) > 0 and len(plau_idx) == 0:
                label_mode = "correct-only"
            else:
                label_mode = "correct+plausible"
            lookup_key = bib.lower().strip() or name.lower().strip()
            base_info = BASE_TOOL_LINKS.get(lookup_key)
            if base_info:
                meta = {
                    "venue": base_info.get("venue"),
                    "paperTitle": base_info.get("paperTitle"),
                    "paperUrl": base_info.get("paperUrl"),
                    "repoUrl": base_info.get("repoUrl"),
                }

        # Active-bug breakdown (excluding the 4 deprecated v1 bugs)
        t1_c = sum(1 for idx in corr_idx if not bugs[idx]["dep"] and bugs[idx]["t"] == "Type1")
        t2_c = sum(1 for idx in corr_idx if not bugs[idx]["dep"] and bugs[idx]["t"] == "Type2")
        ind_c = sum(1 for idx in corr_idx if not bugs[idx]["dep"] and bugs[idx]["d"] == "independent")
        cpl_c = sum(1 for idx in corr_idx if not bugs[idx]["dep"] and bugs[idx]["d"] == "coupled")
        t2_sf_c = sum(1 for idx in corr_idx if not bugs[idx]["dep"] and bugs[idx]["t"] == "Type2" and bugs[idx]["f"] == "sf")
        t2_mf_c = sum(1 for idx in corr_idx if not bugs[idx]["dep"] and bugs[idx]["t"] == "Type2" and bugs[idx]["f"] == "mf")

        tools.append({
            "name": name,
            "bib": bib,
            "year": yr,
            "isNew": is_new,
            "labelMode": label_mode,
            "c": corr_idx,
            "p": plau_idx,
            "t1": t1_c,
            "t2": t2_c,
            "ind": ind_c,
            "cpl": cpl_c,
            "t2sf": t2_sf_c,
            "t2mf": t2_mf_c,
            "meta": meta,
        })

    # Compute unique fixes per tool (active bugs where ONLY this tool has 'correct')
    bug_corr_cnt = [0] * len(bugs)
    for t in tools:
        for idx in t["c"]:
            bug_corr_cnt[idx] += 1
    for t in tools:
        t["uniq"] = [idx for idx in t["c"] if bug_corr_cnt[idx] == 1 and not bugs[idx]["dep"]]

    return {"bugs": bugs, "tools": tools}


def detect_sheet_columns(ws_v):
    """Auto-detect year columns (starting at col 6/F) and first tool column after blank separator."""
    year_cols = []
    c = 6
    while c <= ws_v.max_column:
        val = ws_v.cell(1, c).value
        if val is None or str(val).strip() == "":
            break
        year_cols.append((int(val), c))
        c += 1
    tool_start_col = c + 1
    while tool_start_col <= ws_v.max_column and ws_v.cell(1, tool_start_col).value in (None, ""):
        tool_start_col += 1
    return tool_start_col, year_cols


def main():
    wb_v = openpyxl.load_workbook(XLSX_PATH, data_only=True)
    wb_f = openpyxl.load_workbook(XLSX_PATH, data_only=False)

    sheets = {}
    for sname, is_v1 in [("d4jv1-pfl", True), ("d4jv2-pfl", False), ("d4jv1-sfl", True), ("d4jv2-sfl", False)]:
        t_start, y_cols = detect_sheet_columns(wb_v[sname])
        sheets[sname] = parse_sheet(wb_v, wb_f, sname, is_v1, t_start, y_cols)

    # Read verified statistics table directly from statistics sheet (auto-detects end year col, e.g. 2026/2027+)
    ws_s = wb_v["statistics"]
    stat_end_c = 5
    while stat_end_c <= ws_s.max_column and ws_s.cell(5, stat_end_c).value is not None:
        stat_end_c += 1
    years = [int(ws_s.cell(5, c).value) for c in range(5, stat_end_c)]

    def read_row(row_idx):
        return [int(ws_s.cell(row_idx, c).value) for c in range(5, stat_end_c)]

    # Compute multi-hunk (Type2) breakdown by Single-Function vs Multi-Function and 2x2 cross-tab
    def compute_t2_func_stats():
        v1_bugs = [b for b in sheets["d4jv1-pfl"]["bugs"] if not b["dep"] and b["t"] == "Type2"]
        v2_bugs = [b for b in sheets["d4jv2-pfl"]["bugs"] if b["t"] == "Type2"]

        def fixed_ids(sheet_key):
            s = sheets[sheet_key]
            ids = set()
            for t in s["tools"]:
                for i in t["c"]:
                    ids.add(s["bugs"][i]["id"])
            return ids

        pfl_v1_f, pfl_v2_f = fixed_ids("d4jv1-pfl"), fixed_ids("d4jv2-pfl")
        sfl_v1_f, sfl_v2_f = fixed_ids("d4jv1-sfl"), fixed_ids("d4jv2-sfl")

        def cnt(pred):
            v1_t = [b for b in v1_bugs if pred(b)]
            v2_t = [b for b in v2_bugs if pred(b)]
            return {
                "total": len(v1_t) + len(v2_t),
                "v1": len(v1_t),
                "v2": len(v2_t),
                "pfl": sum(1 for b in v1_t if b["id"] in pfl_v1_f) + sum(1 for b in v2_t if b["id"] in pfl_v2_f),
                "pflV1": sum(1 for b in v1_t if b["id"] in pfl_v1_f),
                "pflV2": sum(1 for b in v2_t if b["id"] in pfl_v2_f),
                "sfl": sum(1 for b in v1_t if b["id"] in sfl_v1_f) + sum(1 for b in v2_t if b["id"] in sfl_v2_f),
                "sflV1": sum(1 for b in v1_t if b["id"] in sfl_v1_f),
                "sflV2": sum(1 for b in v2_t if b["id"] in sfl_v2_f),
            }

        return {
            "sf": cnt(lambda b: b["f"] == "sf"),
            "mf": cnt(lambda b: b["f"] == "mf"),
            "indSf": cnt(lambda b: b["d"] == "independent" and b["f"] == "sf"),
            "indMf": cnt(lambda b: b["d"] == "independent" and b["f"] == "mf"),
            "cplSf": cnt(lambda b: b["d"] == "coupled" and b["f"] == "sf"),
            "cplMf": cnt(lambda b: b["d"] == "coupled" and b["f"] == "mf"),
        }

    t2_func = compute_t2_func_stats()

    stats = {
        "years": years,
        "totals": {
            "v1Type1": int(ws_s.cell(11, 5).value),
            "v1Type2": int(ws_s.cell(13, 5).value),
            "v2Type1": int(ws_s.cell(15, 5).value),
            "v2Type2": int(ws_s.cell(17, 5).value),
            "type1": int(ws_s.cell(7, 5).value),
            "type2": int(ws_s.cell(9, 5).value),
            "activeTotal": int(ws_s.cell(7, 5).value) + int(ws_s.cell(9, 5).value),
            "independent": {"total": int(ws_s.cell(38, 5).value), "v1": int(ws_s.cell(38, 6).value), "v2": int(ws_s.cell(38, 7).value)},
            "coupled": {"total": int(ws_s.cell(40, 5).value), "v1": int(ws_s.cell(40, 6).value), "v2": int(ws_s.cell(40, 7).value)},
            "type2SF": {"total": t2_func["sf"]["total"], "v1": t2_func["sf"]["v1"], "v2": t2_func["sf"]["v2"]},
            "type2MF": {"total": t2_func["mf"]["total"], "v1": t2_func["mf"]["v1"], "v2": t2_func["mf"]["v2"]},
        },
        "type2Breakdown": t2_func,
        "sfl": {
            "type1": read_row(6),
            "type2": read_row(8),
            "v1Type1": read_row(10),
            "v1Type2": read_row(12),
            "v2Type1": read_row(14),
            "v2Type2": read_row(16),
            "independentFixed": {"total": int(ws_s.cell(56, 5).value), "v1": int(ws_s.cell(56, 6).value), "v2": int(ws_s.cell(56, 7).value)},
            "coupledFixed": {"total": int(ws_s.cell(58, 5).value), "v1": int(ws_s.cell(58, 6).value), "v2": int(ws_s.cell(58, 7).value)},
            "type2SFFixed": {"total": t2_func["sf"]["sfl"], "v1": t2_func["sf"]["sflV1"], "v2": t2_func["sf"]["sflV2"]},
            "type2MFFixed": {"total": t2_func["mf"]["sfl"], "v1": t2_func["mf"]["sflV1"], "v2": t2_func["mf"]["sflV2"]},
        },
        "pfl": {
            "type1": read_row(21),
            "type2": read_row(23),
            "v1Type1": read_row(25),
            "v1Type2": read_row(27),
            "v2Type1": read_row(29),
            "v2Type2": read_row(31),
            "independentFixed": {"total": int(ws_s.cell(39, 5).value), "v1": int(ws_s.cell(39, 6).value), "v2": int(ws_s.cell(39, 7).value)},
            "coupledFixed": {"total": int(ws_s.cell(41, 5).value), "v1": int(ws_s.cell(41, 6).value), "v2": int(ws_s.cell(41, 7).value)},
            "type2SFFixed": {"total": t2_func["sf"]["pfl"], "v1": t2_func["sf"]["pflV1"], "v2": t2_func["sf"]["pflV2"]},
            "type2MFFixed": {"total": t2_func["mf"]["pfl"], "v1": t2_func["mf"]["pflV1"], "v2": t2_func["mf"]["pflV2"]},
        },
    }

    # Build clean per-project summary across PFL & SFL (active bugs only)
    proj_stats = {}
    for ver, pfl_key, sfl_key in [("v1.2", "d4jv1-pfl", "d4jv1-sfl"), ("v2.0", "d4jv2-pfl", "d4jv2-sfl")]:
        bugs = sheets[pfl_key]["bugs"]
        pfl_fixed = set()
        for t in sheets[pfl_key]["tools"]:
            pfl_fixed.update(t["c"])
        sfl_fixed = set()
        for t in sheets[sfl_key]["tools"]:
            sfl_fixed.update(t["c"])
        for idx, b in enumerate(bugs):
            if b["dep"]:
                continue
            key = f"{b['p']} ({ver})" if b["p"] == "Closure" else b["p"]
            entry = proj_stats.setdefault(key, {
                "project": b["p"],
                "label": key,
                "version": ver,
                "total": 0,
                "type1": 0,
                "type2": 0,
                "pflFixed": 0,
                "sflFixed": 0,
            })
            entry["total"] += 1
            if b["t"] == "Type1":
                entry["type1"] += 1
            else:
                entry["type2"] += 1
            if idx in pfl_fixed:
                entry["pflFixed"] += 1
            if idx in sfl_fixed:
                entry["sflFixed"] += 1

    # Also compile deduplicated list of supplemented works for the Sources tab
    sources_list = []
    for name, meta in NEW_WORK_META.items():
        row = {"name": name, **meta, "v1Pfl": None, "v2Pfl": None, "v1Sfl": None, "v2Sfl": None, "year": None, "bib": None}
        for sk, field in [("d4jv1-pfl", "v1Pfl"), ("d4jv2-pfl", "v2Pfl"), ("d4jv1-sfl", "v1Sfl"), ("d4jv2-sfl", "v2Sfl")]:
            for t in sheets[sk]["tools"]:
                if t["name"] == name:
                    row[field] = {"c": len(t["c"]), "p": len(t["p"])}
                    row["year"] = t["year"]
                    row["bib"] = t["bib"]
        sources_list.append(row)

    # Compile per-bug patch metadata from formatted data/d4j-human-patch/*.diff
    patch_dir = os.path.join(ROOT, "data", "d4j-human-patch")
    patch_meta = {}
    if os.path.isdir(patch_dir):
        for fn in sorted(os.listdir(patch_dir)):
            if not fn.endswith(".diff"):
                continue
            bid = os.path.splitext(fn)[0]
            txt = open(os.path.join(patch_dir, fn), "r", encoding="utf-8", errors="replace").read()
            if not txt.strip():
                continue
            files = hunks = adds = dels = 0
            in_hunk = False
            for line in txt.splitlines():
                if line.startswith("diff --git "):
                    files += 1
                    in_hunk = False
                elif line.startswith("@@ "):
                    hunks += 1
                    in_hunk = True
                elif in_hunk:
                    if line.startswith("+"):
                        adds += 1
                    elif line.startswith("-"):
                        dels += 1
            patch_meta[bid] = [files, hunks, adds, dels]

    payload = {
        "generatedAt": datetime.now(timezone.utc).strftime("%Y-%m-%d"),
        "stats": stats,
        "projects": list(proj_stats.values()),
        "sheets": sheets,
        "patchMeta": patch_meta,
        "supplementedWorks": sources_list,
        "auditedNotAdded": AUDITED_NOT_ADDED,
    }

    os.makedirs(os.path.dirname(OUT_JSON), exist_ok=True)
    with open(OUT_JSON, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, separators=(",", ":"))

    sz_kb = os.path.getsize(OUT_JSON) / 1024.0
    print(f"Generated {OUT_JSON} ({sz_kb:.1f} KB) | patchMeta={len(patch_meta)} patches")
    for sk, sd in sheets.items():
        print(f"  {sk:10s}: {len(sd['bugs']):3d} bugs, {len(sd['tools']):2d} tools ({sum(1 for t in sd['tools'] if t['isNew'])} new)")

    # Generate multi-benchmark portal registry (data/benchmarks.json)
    last_i = len(years) - 1
    pfl_fixed_total = stats["pfl"]["type1"][last_i] + stats["pfl"]["type2"][last_i]
    sfl_fixed_total = stats["sfl"]["type1"][last_i] + stats["sfl"]["type2"][last_i]
    total_tool_cols = sum(len(sd["tools"]) for sd in sheets.values())
    pfl_tool_cols = len(sheets["d4jv1-pfl"]["tools"]) + len(sheets["d4jv2-pfl"]["tools"])
    sfl_tool_cols = len(sheets["d4jv1-sfl"]["tools"]) + len(sheets["d4jv2-sfl"]["tools"])

    benchmarks_payload = {
        "generatedAt": payload["generatedAt"],
        "benchmarks": [
            {
                "id": "defects4j",
                "name": "Defects4J",
                "subtitle": "v1.2 & v2.0 · Java 真实开源项目缺陷基准",
                "language": "Java",
                "status": "active",
                "yearRange": f"{years[0]}–{years[-1]}",
                "dataUrl": "data/d4j_data.json",
                "excelUrl": "d4j_results/d4j-fixed-bugs-fl.xlsx",
                "description": "覆盖 17 个 Java 开源项目共 835 个活跃缺陷（v1.2 391 + v2.0 444），包含单点/多点、独立/耦合与单函数/跨函数多维度拆分，附全部 835 份标准 git diff 开发者补丁。",
                "metrics": {
                    "activeBugs": stats["totals"]["activeTotal"],
                    "v1Bugs": stats["totals"]["v1Type1"] + stats["totals"]["v1Type2"],
                    "v2Bugs": stats["totals"]["v2Type1"] + stats["totals"]["v2Type2"],
                    "type1": stats["totals"]["type1"],
                    "type2": stats["totals"]["type2"],
                    "type2SF": stats["totals"]["type2SF"]["total"],
                    "type2MF": stats["totals"]["type2MF"]["total"],
                    "patches": len(patch_meta),
                    "toolCols": total_tool_cols,
                    "pflToolCols": pfl_tool_cols,
                    "sflToolCols": sfl_tool_cols,
                    "pflFixed": pfl_fixed_total,
                    "pflType1Fixed": stats["pfl"]["type1"][last_i],
                    "pflType2Fixed": stats["pfl"]["type2"][last_i],
                    "sflFixed": sfl_fixed_total,
                    "sflType1Fixed": stats["sfl"]["type1"][last_i],
                    "sflType2Fixed": stats["sfl"]["type2"][last_i],
                },
                "tags": ["PFL & SFL", "Single/Multi-Hunk", "SF/MF", "835 Human Patches"],
            }
        ],
    }
    with open(BENCHMARKS_JSON, "w", encoding="utf-8") as f:
        json.dump(benchmarks_payload, f, ensure_ascii=False, indent=2)
    print(f"Generated {BENCHMARKS_JSON} ({len(benchmarks_payload['benchmarks'])} active benchmark)")


if __name__ == "__main__":
    main()
