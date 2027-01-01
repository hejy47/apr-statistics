# Defects4J APR 补充工作来源与统计说明

本文档记录对 [d4j-fixed-bugs-fl.xlsx](./d4j-fixed-bugs-fl.xlsx) 的补充更新依据。所有新增数据均严格来源于各工作公开发布的实验结果仓库或压缩包，并**严格遵循开源结果自带的标签**（仅对显式提供人工/语义正确性评估的条目计入 `correct`，仅提供测试通过结果的条目严格标为 `plausible` 并注明 `plausible only`）。

> **表格视觉标识说明**：本次新增的 `2026` 年度列及所有新增工具列，表头（第 1–2 行）统一使用浅蓝色底纹（`#E8F1FA`）以便与原有数据区分；原有工作簿中全部 112 个已有工具列（含 `T5APR（待确认）`、`RepairLLaMA (待确认)` 等）的逐缺陷标注均 **100% 原样保留**。

---

## 一、新增开源 APR 工作明细（17 篇论文 / 22 组实验配置 / 42 个工作表列）

> 计数字段格式为 **`correct + plausible(仅通过测试未标correct) = total`**；均严格对齐工作簿现有 Defects4J v1.2（395 行，391 个活跃缺陷，已剔除 4 个废弃缺陷的命中校验）与 v2.0（444 行）缺陷列表。

### 1. PFL（Perfect Fault Localization）新增列

| 年份 | 工作表列名 | BibTeX Key | 论文与发表信息 | 开源结果来源与文件位置 | 标签类型 | v1.2 (`d4jv1-pfl`) | v2.0 (`d4jv2-pfl`) |
|---|---|---|---|---|---|---|---|
| 2024 | `CigaR` | `hidvegi2024cigar` | *CigaR: Cost-efficient Program Repair with LLMs* ([arXiv:2402.06598](https://arxiv.org/abs/2402.06598)) | [ASSERT-KTH/cigar](https://github.com/ASSERT-KTH/cigar) (`output/output.tar.gz.aa` → `defects4j_RapidCapr/{fixed_patch_summary,summary}.csv`) | correct + plausible | `129 + 50 = 179` | *未计入*（仅测 6 个 Closure v2 缺陷） |
| 2025 | `RepairLLaMA (TSE25, pfl)` | `silva2025repairllama` | *RepairLLaMA: Efficient Representations and Fine-Tuned Adapters for Program Repair*, IEEE TSE 2025 ([arXiv:2312.15698](https://arxiv.org/abs/2312.15698)) | [ASSERT-KTH/repairllama](https://github.com/ASSERT-KTH/repairllama) (`results/3_martin/evaluation_defects4j_repairllama_ir4_or2_martin.jsonl`, IR4×OR2) | correct + plausible | `73 + 24 = 97` | `71 + 28 = 99` |
| 2025 | `D4C` | `xu2025aligning` | *Aligning the Objective of LLM-based Program Repair*, ICSE 2025 ([arXiv:2404.08877](https://arxiv.org/abs/2404.08877)) | [CUHK-Shenzhen-SE/D4C](https://github.com/CUHK-Shenzhen-SE/D4C) (`archive/defects4j/{correct_id.txt, eval_d4c_gpt_archived.csv}`) | correct + plausible | `84 + 12 = 96` | `96 + 18 = 114` |
| 2025 | `DEVLoRe (pfl, plausible only)` | `feng2025integrating` | *Integrating Various Software Artifacts for Better LLM-based Bug Localization and Program Repair*, ACM TOSEM 2025 ([arXiv:2412.03905](https://arxiv.org/abs/2412.03905)) | [XYZboom/DEVLoRe](https://github.com/XYZboom/DEVLoRe) (`DEVLoRe-Data.zip` → `RQ2/.../PatchBaselineIssueStackDebug`) | plausible only | `0 + 115 = 115` | `0 + 112 = 112` |
| 2025 | `MORepair (plausible only)` | `yang2025morepair` | *MORepair: Teaching LLMs to Repair Code via Multi-Objective Fine-tuning*, ACM TOSEM 2025 ([arXiv:2404.12636](https://arxiv.org/abs/2404.12636)) | [GLEAM-Lab/morepair](https://github.com/GLEAM-Lab/morepair) (`defects4j.tar.zst` → `defects4j/results/morepair/*-validated.jsonl`, 371 SF bugs) | plausible only | `0 + 69 = 69` | `0 + 85 = 85` |
| 2025 | `REPATT (pfl, plausible only)` | `jiang2025repatt` | *Boosting Redundancy-based Automated Program Repair by Fine-grained Pattern Mining*, ICSME 2025 ([arXiv:2312.15955](https://arxiv.org/abs/2312.15955)) | [Zenodo 14997209](https://zenodo.org/records/14997209) (`Repatt.zip` → `Repatt/Patches/Repatt/`；包内仅提供 132 个未标正误的 plausible 补丁，`RankResultPerfectFL.txt` 仅标注 4 工具组合 COMBINE 的 Top-1；论文表 I 报告 75c/138p) | plausible only | `0 + 58 = 58` | `0 + 74 = 74` |
| 2026 | `MultiMend` | `gharibi2026multimend` | *MultiMend: Multilingual Program Repair with Context Augmentation and Multi-Hunk Patch Generation*, Automated Software Engineering 2026 ([arXiv:2501.16044](https://arxiv.org/abs/2501.16044), [DOI](https://doi.org/10.1007/s10515-026-00611-2)) | [h4iku/MultiMend](https://github.com/h4iku/MultiMend) (`results/Defects4J-v{1.2,2.0}/outputs-multimend/plausible_patches_100`) | correct + plausible | `79 + 48 = 127` | `70 + 62 = 132` |
| 2026 | `DynaFix (GPT-4, SF)` | `huang2026dynafix` | *DynaFix: Iterative Automated Program Repair Driven by Execution-Level Dynamic Information*, JSS 2026 ([arXiv:2512.24635](https://arxiv.org/abs/2512.24635)) | [gujiprogram/DynaFix](https://github.com/gujiprogram/DynaFix) (`Result/RQ1/DynaFix_GPT4/eval_*.csv` & `Result/Baseline/DynaFix_GPT4_*.json`) | correct + plausible | `114 + 13 = 127` | `122 + 16 = 138` |
| 2026 | `DynaFix (GPT-4o, SF+MF)` | `huang2026dynafix` | 同上（GPT-4o 单函数+多函数联合实验；另有 9 个 v3.0 `Collections` 缺陷未计入 v1/v2 表） | [gujiprogram/DynaFix](https://github.com/gujiprogram/DynaFix) (`Result/RQ1/DynaFix_GPT4o` + `Result/RQ4/Defects4J_Multi_Function` + `rq4_correct repair_bugs.json`) | correct + plausible | `113 + 23 = 136` | `91 + 9 = 100` |
| 2026 | `VibeRepair` | `zhu2026viberepair` | *Specification Vibing for Automated Program Repair* ([arXiv:2602.08263](https://arxiv.org/abs/2602.08263)) | [anonymous.4open.science/r/VibeRepair-9D73](https://anonymous.4open.science/r/VibeRepair-9D73/) (`correct_patches/Defects4J/v{1.2,2.0}/{single,multi}-function/*.json`) | correct only（仓库仅发布正确补丁） | `174 + 0 = 174` | `178 + 0 = 178` |
| 2026 | `PAFT (DS-Coder-6.7B)` | `yang2026paft` | *PAFT: Preservation Aware Fine-Tuning for Minimal-Edit Program Repair* ([arXiv:2604.03113](https://arxiv.org/abs/2604.03113)) | [GLEAM-Lab/PAFT](https://github.com/GLEAM-Lab/PAFT) (`scripts/correctness_annotation_labels_20260710.json`，双盲标注一致为 correct) | correct + plausible | `29 + 12 = 41` | `27 + 30 = 57` |
| 2026 | `PSearch` | `hu2026psearch` | *PSearch: Search-based Patch Generation in the Era of LLM-based Automated Program Repair*, ASE 2026 ([arXiv:2507.01827](https://arxiv.org/abs/2507.01827)) | [Tomsawyerhu/Psearch](https://github.com/Tomsawyerhu/Psearch) (`data/manual_mcts_gpt_3.5_turbo_500patch.txt`，500-patch 预算) | correct + plausible | `110 + 40 = 150` | `103 + 44 = 147` |
| 2026 | `CT-Repair (GPT-5.4-mini)` | `huang2026ctrepair` | *Multi-Perspective Agentic Program Repair via Code Property Graphs and Temporal Execution Graphs* ([arXiv:2607.12605](https://arxiv.org/abs/2607.12605)) | [anonymous.4open.science/r/CT-Repair-6D29](https://anonymous.4open.science/r/CT-Repair-6D29/) (`RQ/RQ1/CT-Repair_gpt-5.4-mini_3_patch_{sf,mf}/patch_correctness_labels.csv`；单模型 GPT-5.4-mini，另有 13 个正确 / 14 个总计 v3.0 `Collections` 缺陷未计入 v1/v2 表，合集总计 `388c / 461p`) | correct + plausible | `183 + 37 = 220` | `192 + 35 = 227` |
| 2026 | `HAFixAgent (pfl, plausible only)` | `shi2026hafixagent` | *HAFixAgent: History-Aware Agentic Program Repair* ([arXiv:2511.01047](https://arxiv.org/abs/2511.01047) v4, DeepSeek-V3.2-Exp `fl_diff`) | [SAILResearch/HAFixAgent](https://github.com/SAILResearch/HAFixAgent) (`results/defects4j/llm_judge_1line/*/*/*_8_result.json`；另有 21 个 v3.0 `Collections` 缺陷未计入 v1/v2 表) | plausible only | `0 + 254 = 254` | `0 + 270 = 270` |
| 2026 | `PracRepair (GPT-4o)` | `cheng2026pracrepair` | *PracRepair: LLM-Empowered Automated Program Repair Inspired by Human-Like Debugging Practices* ([arXiv:2606.17612](https://arxiv.org/abs/2606.17612)) | [Zenodo 19336422](https://doi.org/10.5281/zenodo.19336422) (`PracRepair.zip` → `results/D4J/{correct_patch,plausible_patch}/*.java`；单模型 GPT-4o，`333c` 与论文表 III 完全一致，压缩包内 `plausible_patch/` 共收录 368 个缺陷，论文表 III 为 413) | correct + plausible | `162 + 20 = 182` | `171 + 15 = 186` |
| 2026 | `MultiFixer (GPT-3.5-Turbo)` | `hu2026multifixer` | *MultiFixer: A Coordinator-Proposer Based Multi-Agent Framework For Fixing Multi-Hunk Bugs*, ASE 2026 ([arXiv:2607.26591](https://arxiv.org/abs/2607.26591)) | [Zenodo 21223018](https://zenodo.org/records/21223018) (`Multi-Hunk-APR.zip` → `result/d4j_patch/multifix_humancheck.xlsx` & `baseline/MultiFixer/plausible.txt`；单模型 GPT-3.5-Turbo，`Exactly Match` 100 + `Equivalent` 226 = 326c，`Different` 86 = 412p，与论文主表 100% 一致) | correct + plausible | `148 + 34 = 182` | `178 + 52 = 230` |
| 2026 | `CausalRepair (DeepSeek-V3)` | `wu2026causalrepair` | *CausalRepair: Bridging the Causality Gap in Large Language Model-Based Automated Program Repair via Dual-Slicing*, ISSTA 2026 ([arXiv:2608.10613](https://arxiv.org/abs/2608.10613)) | [wLinHoo/CausalRepair](https://github.com/wLinHoo/CausalRepair) (`Results/correct_patches/*.java`；单模型 DeepSeek-V3，与论文 313 正确修复完全一致，论文另报告 plausible 191/174 未单独发布) | correct only（仓库仅发布正确补丁） | `162 + 0 = 162` | `151 + 0 = 151` |

### 2. SFL / 非 PFL（SBFL / AutoFL）新增列

| 年份 | 工作表列名 | BibTeX Key | 论文与发表信息 | 开源结果来源与文件位置 | 标签类型 | v1.2 (`d4jv1-sfl`) | v2.0 (`d4jv2-sfl`) |
|---|---|---|---|---|---|---|---|
| 2025 | `DEVLoRe (AutoFL, Union)` | `feng2025integrating` | *Integrating Various Software Artifacts for Better LLM-based Bug Localization and Program Repair*, ACM TOSEM 2025 ([arXiv:2412.03905](https://arxiv.org/abs/2412.03905)) | [XYZboom/DEVLoRe](https://github.com/XYZboom/DEVLoRe) (`DEVLoRe-Data.zip` → `Discussion/patch_evaluated_as_correct/Union` & `RQ3/2_plausible_patch_from_localized_buggy_line`) | correct + plausible | `73 + 53 = 126` | `66 + 61 = 127` |
| 2025 | `REPATT (SBFL, plausible only)` | `jiang2025repatt` | *Boosting Redundancy-based Automated Program Repair by Fine-grained Pattern Mining*, ICSME 2025 ([arXiv:2312.15955](https://arxiv.org/abs/2312.15955)) | [Zenodo 14997209](https://zenodo.org/records/14997209) (`Repatt.zip` → `Repatt/SBFLPatches/Repatt/`；Ochiai/GZoltar SBFL，包内仅提供 38 个未标正误的 plausible 补丁；论文表 II 报告 31c/37p，精度 83.8%) | plausible only | `0 + 20 = 20` | `0 + 18 = 18` |
| 2026 | `ARJA-CLM (SBFL, ext.)` | `wang2024arjaclm` | *Revisiting Evolutionary Program Repair via Code Language Model* ([arXiv:2408.10486](https://arxiv.org/abs/2408.10486)) 的 2026 扩展 Defects4J v2.0.1 SBFL 评估（773 缺陷，Ochiai 方法级 FL + 人工正确性标注） | [chengkangda2/ARJACLM](https://github.com/chengkangda2/ARJACLM) (`correct_patches/FL_correct_patches`, `plausible_patches/FL_plausible_patches`) | correct + plausible | `21 + 39 = 60` | `16 + 56 = 72` |
| 2026 | `DynaFix (SBFL, plausible only)` | `huang2026dynafix` | *DynaFix*, JSS 2026 ([arXiv:2512.24635](https://arxiv.org/abs/2512.24635))，GZoltar+Ochiai Top-5 SBFL（仅测 v1.2 单函数 255 缺陷） | [gujiprogram/DynaFix](https://github.com/gujiprogram/DynaFix) (`Result/RQ1/SBFL/.../eval_*.csv`) | plausible only | `0 + 123 = 123` | *未测试* |
| 2026 | `HAFixAgent (SBFL, plausible only)` | `shi2026hafixagent` | *HAFixAgent* ([arXiv:2511.01047](https://arxiv.org/abs/2511.01047) v4)，GZoltar SBFL (`fn_pair`, DeepSeek-V3.2-Exp；另有 21 个 v3.0 `Collections` 缺陷未计入) | [SAILResearch/HAFixAgent](https://github.com/SAILResearch/HAFixAgent) (`results/sbfl/defects4j/llm_judge_1line/*/*/*_7_result.json`) | plausible only | `0 + 218 = 218` | `0 + 244 = 244` |

---

## 二、统计更新与原表公式修正说明

1. **累计覆盖率更新（截至 2026 年，仅统计标注为 `correct` 的修复结果）**：
   - **PFL 单点缺陷（Type1, 总计 386）**：`328`（原 2025）→ `332`（补全 2025）→ **`357 / 386`（92.5%，2026）**（v1.2: 172/194；v2.0: 185/192）。
   - **PFL 多点缺陷（Type2, 总计 449）**：`183`（原 2025）→ `190`（补全 2025）→ **`263 / 449`（58.6%，2026）**（v1.2: 133/197；v2.0: 130/252）；其中 Independent 多点 `92 / 115`（80.0%），Coupled 多点 `171 / 334`（51.2%）；按函数边界拆分为单函数多点（SF）`104 / 126`（82.5%）、跨函数多点（MF）`159 / 323`（49.2%）。
   - **PFL 合计活跃缺陷（835）**：**`620 / 835`（74.3%）**。
   - **SFL 单点缺陷（Type1, 总计 386）**：`203`（原 2025）→ `226`（补全 2025，含 DEVLoRe AutoFL）→ **`229 / 386`（59.3%，2026）**（v1.2: 132/194；v2.0: 97/192）。
   - **SFL 多点缺陷（Type2, 总计 449）**：`95`（原 2025）→ `111`（补全 2025）→ **`113 / 449`（25.2%，2026）**（v1.2: 78/197；v2.0: 35/252）；其中 Independent 多点 `58 / 115`（50.4%），Coupled 多点 `55 / 334`（16.5%）；单函数多点（SF）`50 / 126`（39.7%）、跨函数多点（MF）`63 / 323`（19.5%）。
   - **SFL 合计活跃缺陷（835）**：**`342 / 835`（41.0%）**。
2. **`RepairLLaMA (待确认)` 核实**：原表 `d4jv1-sfl` / `d4jv2-sfl` 中标黄的 `RepairLLaMA (待确认)` 保留未动；官方 TSE 2025 仓库明确采用 PFL 设置（IR4×OR2，共 144 个人工验证正确补丁：v1.2 73 + v2.0 71），现已以 `RepairLLaMA (TSE25, pfl)` 准确补录至 `d4jv1-pfl` 与 `d4jv2-pfl`。
3. **顺带修复的原表公式小瑕疵**：
   - `d4jv1-pfl` / `d4jv2-pfl` 的 `D` 列（`plausible` 计数）原公式截止在 2024 年 `ChatRepair`，现扩展至全部工具列。
   - `d4jv1-sfl` / `d4jv2-sfl` 的 `D`、`E` 列（`plausible` / `correct` 总计数）原公式截止在 2024 年 `ITER`、漏计了原有的 `Mulpor` 和 `GiantRepair`，现已覆盖至全部工具列（`statistics` 中 SFL 的 Independent / Coupled 统计随之自动修正）。
   - `d4jv1-sfl` 中 `PraPR` 原 `Precision` 单元格为 `=#REF!/AS401`、`TBar(sfl)` 原 `Precision` 错位引用了相邻的 `kPAR` 列，均已修复为各自本列的正确公式。
   - 将原表中的 CSE 数组形式 `SUMPRODUCT` 统一转换为标准 `SUMPRODUCT` 公式，并将 `statistics` 中的 4 张年度趋势图（含双子图柱状图与折线图）引用范围全部由 `$N$`（2025）扩展至 `$O$`（2026）。

---

## 三、已调研但未纳入的近期 Defects4J APR 工作（备查）

以下 2025–2026 年代表性工作在检索和仓库审计中均已排查，但因开源产物受限或尚未发布逐缺陷结果，**未纳入表格**（若后续作者在 GitHub 公开逐缺陷标签，可直接按相同格式追加）：

| 工作名称 | 论文 / 发表 | 未纳入原因 |
|---|---|---|
| **AdverIntent-Agent** | ISSTA 2025 ([arXiv:2505.13008](https://arxiv.org/abs/2505.13008)) | 实验数据托管于 Zenodo (`zenodo.15367930`)，访问返回 HTTP 403 反爬拦截 |
| **BRIEF** | arXiv 2026 ([arXiv:2611.38455](https://arxiv.org/abs/2611.38455)) | Anonymous 4open 链接已过期 |
| **BoostAPR** | ICML 2026 ([arXiv:2605.09134](https://arxiv.org/abs/2605.09134)) | GitHub 仓库仅公开代码，无逐缺陷修复结果文件 |
| **HAFix** | EMSE 2026 ([arXiv:2501.09135](https://arxiv.org/abs/2501.09135)) | GitHub 仓库仅公开代码与历史特征元数据，无逐缺陷补丁结果 |
| **TraceRepair / DebugRepair / TokenRepair / RelRepair / SiblingRepair / FLAMES** | 2025–2026 ([2604.02647](https://arxiv.org/abs/2604.02647), [2604.19305](https://arxiv.org/abs/2604.19305), [2511.18001](https://arxiv.org/abs/2511.18001), [2509.16701](https://arxiv.org/abs/2509.16701), [2605.06209](https://arxiv.org/abs/2605.06209), [2410.16655](https://arxiv.org/abs/2410.16655)) | 尚未公开逐缺陷评估结果或仓库暂不可用 |
| **ReInFix / PReMM / ContrastRepair / GiantRepair / RepairAgent** | 2025–2026 | 原工作簿中已包含，无需重复添加（注：`APRMCTS` 为 `PSearch` 前身，已按 ASE 2026 `PSearch` 统一统计，未重复计数） |
