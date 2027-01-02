# APR Statistics

自动程序修复（APR）基准评测统计平台。当前已收录 **Defects4J v1.2 & v2.0**（835 个活跃缺陷，2016–2026），后续可扩展更多缺陷数据集。

- **在线页面**：https://hejy47.github.io/apr-statistics/
- **原始数据表**：[d4j_results/d4j-fixed-bugs-fl.xlsx](d4j_results/d4j-fixed-bugs-fl.xlsx)
- **收录来源明细**：[d4j_results/supplemented_works_sources.md](d4j_results/supplemented_works_sources.md)

## 页面功能

- **总览与趋势**：2016–2026 年度 PFL / SFL 累计修复趋势、多点缺陷（Ind/Cpl、SF/MF、2×2）拆解、难度分布与各项目覆盖率。
- **工具排行榜**：展示会议/期刊简称、年份、标签类型、单/多点及独有修复数，附论文与仓库链接。
- **缺陷 × 工具矩阵**：支持多维筛选与 CSV 导出，点击任意 Bug ID 查看对应补丁与修复工具。
- **工具对比分析**：对比 2–4 个工具的并集、交集与独有修复。

## 本地运行与更新

```bash
# 发现近期新论文与仓库更新
python3 scripts/check_new_papers.py --days 21

# 增量写入新工具列到 Excel（自动重算公式缓存）
uv run --with openpyxl python3 scripts/add_tools_to_workbook.py --spec /tmp/new_tools.json

# 从 Excel 重新生成网页数据
uv run --with openpyxl python3 scripts/build_data.py

# 提交前校验
uv run --with openpyxl python3 scripts/verify_portal.py

# 本地预览
python3 -m http.server 8000
```

每周自动巡检与同步流程见 [docs/WEEKLY_UPDATE_BOT.md](docs/WEEKLY_UPDATE_BOT.md)。
