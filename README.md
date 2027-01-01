# APR Statistics

Multi-benchmark interactive web portal and verified per-bug empirical statistics for Automated Program Repair (APR) tools. Currently live with **Defects4J v1.2 & v2.0** (835 active bugs, 2016–2026), and designed around a declarative benchmark registry ([data/benchmarks.json](data/benchmarks.json)) so additional benchmarks (e.g., SWE-bench, BugsInPy, GrowingBugs, RWB) can be added seamlessly.

- **Live Dashboard (GitHub Pages)**: `https://hejy47.github.io/apr-statistics/` *(enable GitHub Pages in **Settings → Pages → Source: GitHub Actions** or **Deploy from branch `main` / `(root)`**)*
- **Excel Workbook**: [d4j_results/d4j-fixed-bugs-fl.xlsx](d4j_results/d4j-fixed-bugs-fl.xlsx)
- **Provenance & Audit Log**: [d4j_results/supplemented_works_sources.md](d4j_results/supplemented_works_sources.md)

## Features

1. **Overview & Historical Trends (2016–2026)** — Interactive yearly cumulative curves (PFL / SFL / PFL vs SFL, count vs coverage %), single-hunk (`Type1`) vs multi-hunk (`Type2`: `Independent` vs `Coupled`) breakdown, bug difficulty buckets, and clickable per-project coverage across all 17 Defects4J projects.
2. **Tool Leaderboard** — Sortable rankings by `Correct`, `Total Plausible`, `Type2`, `Coupled`, `Unique Fixes`, or `Year`, with direct links to papers and open-source result repositories.
3. **Interactive Bug × Tool Matrix & Human Patch Viewer** — Filter by project, hunk type, dependency type (`single` / `independent` / `coupled`), repair status (e.g., unsolved bugs `Correct = 0`, unique hard bugs `Correct = 1`, overfitting-prone `Plausible only`), click any Bug ID (or use the topbar Quick Bug Lookup) to inspect the **formatted `git diff` developer patch** alongside PFL/SFL repair status and fixing tools, and export filtered subsets to CSV.
4. **Tool Comparison & Complementarity** — Select 2–4 tools to analyze Union, Intersection, Exclusive fixes, and breakdowns by bug type and project, with one-click Bug ID copying.
5. **Strict Label Fidelity & 835 Aligned Patches** — Every newly supplemented work strictly preserves its open-source artifact labels (`correct` vs `plausible only`); [data/d4j-human-patch/](data/d4j-human-patch/) holds all 835 active Defects4J v2.0 developer patches normalized to clean `git diff` format (`scripts/format_patches.py`).

## Local Preview, Incremental Updates & Weekly Bot

```bash
# 1. Discover newly published Defects4J APR papers, repo updates, and local manual_download archives
python3 scripts/check_new_papers.py --days 21

# 2. Incrementally add verified single-model tool columns (auto-handles formula caches & future years)
uv run --with openpyxl python3 scripts/add_tools_to_workbook.py --spec /tmp/new_tools.json

# 3. Regenerate data/d4j_data.json & data/benchmarks.json after editing the Excel workbook
uv run --with openpyxl python3 scripts/build_data.py

# 4. Run full pre-push verification gate (Excel caches, 100% paper/venue links, gitignore safety)
uv run --with openpyxl python3 scripts/verify_portal.py

# 5. Preview locally
python3 -m http.server 8000
# Open http://localhost:8000
```

For recurring weekly autonomous updates via an **Orca Bot**, see [docs/WEEKLY_UPDATE_BOT.md](docs/WEEKLY_UPDATE_BOT.md).
