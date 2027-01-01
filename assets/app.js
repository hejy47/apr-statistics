/* ==========================================================================
   Defects4J APR Statistics — Interactive Dashboard Application
   ========================================================================== */
(() => {
  "use strict";

  let BENCHMARKS = null;
  let DATA = null;
  const BENCH_DATA_CACHE = new Map();
  const DATA_VERSION = "20260708";
  const CHARTS = {};
  const PATCH_CACHE = new Map();
  const DRAWER_NAV = { list: [], idx: -1, diffMode: "rendered" };
  const COMPARE_COLORS = ["#2563eb", "#059669", "#7c3aed", "#d97706"];

  const STATE = {
    benchmark: null, // null = Portal Home, "defects4j" = Defects4J detail portal
    view: "home",
    theme: localStorage.getItem("apr-theme") || "light",
    // Overview controls
    trendSetting: "pfl",
    trendScope: "all",
    trendMetric: "count",
    multiDim: "dep",
    diffSetting: "pfl",
    projSort: "total",
    // Leaderboard controls
    lbDataset: "pfl-all",
    lbSort: "correct",
    lbFilter: "all",
    lbSearch: "",
    // Matrix controls
    mxSheet: "d4jv1-pfl",
    mxProject: "all",
    mxHunk: "all",
    mxDep: "all",
    mxFunc: "all",
    mxStatus: "all",
    mxToolScope: "recent",
    mxBugSearch: "",
    mxToolSearch: "",
    // Compare controls
    cmpDataset: "pfl-all",
    cmpLabel: "correct",
    cmpTypeDim: "dep",
    cmpSelected: [],
    cmpActiveSet: "union",
  };

  /* -------------------- Utilities -------------------- */
  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => Array.from(document.querySelectorAll(sel));

  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function pct(a, b) {
    return b ? ((a / b) * 100).toFixed(1) + "%" : "0.0%";
  }

  function showToast(msg) {
    const el = $("#toast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => el.classList.remove("show"), 2200);
  }

  function getThemeColors() {
    const dark = STATE.theme === "dark";
    return {
      text: dark ? "#e2e8f0" : "#1e293b",
      muted: dark ? "#94a3b8" : "#64748b",
      grid: dark ? "#1f2937" : "#e2e8f0",
      tooltipBg: dark ? "#0f172a" : "#ffffff",
      tooltipBorder: dark ? "#334155" : "#cbd5e1",
      primary: dark ? "#60a5fa" : "#2563eb",
      emerald: dark ? "#34d399" : "#059669",
      amber: dark ? "#fbbf24" : "#d97706",
      violet: dark ? "#a78bfa" : "#7c3aed",
      rose: dark ? "#fb7185" : "#e11d48",
      slate: dark ? "#475569" : "#cbd5e1",
      slateLight: dark ? "#334155" : "#e2e8f0",
    };
  }

  function getChart(id) {
    const dom = document.getElementById(id);
    if (!dom) return null;
    if (!CHARTS[id]) {
      CHARTS[id] = echarts.init(dom);
    }
    return CHARTS[id];
  }

  function resizeAllCharts() {
    Object.values(CHARTS).forEach((ch) => {
      if (ch && !ch.isDisposed()) ch.resize();
    });
  }

  function canonicalToolKey(t) {
    let n = t.name
      .replace(/（/g, "(")
      .replace(/）/g, ")")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();
    // Align known spelling/suffix variants between v1 and v2 in the original workbook
    if (n === "recorder (perfect fl)") n = "recoder (perfect fl)";
    if (n === "transplantfix (standard fl)" && t.bib === "yang2022transplantfix") n = "transplantfix";
    return `${n}||${(t.bib || "").toLowerCase()}`;
  }

  function labelModeBadge(mode) {
    if (mode === "plausible-only") return '<span class="badge badge-po">plausible only</span>';
    if (mode === "correct-only") return '<span class="badge badge-co">correct only</span>';
    return '<span class="badge badge-cp">correct + plausible</span>';
  }

  function bugTypeBadge(b) {
    if (b.dep) return '<span class="badge badge-depr">deprecated</span>';
    if (b.t === "Type1") return '<span class="badge badge-t1">Type1 单点</span>';
    if (b.d === "independent") return '<span class="badge badge-ind">Independent</span>';
    return '<span class="badge badge-cpl">Coupled</span>';
  }

  function funcScopeBadge(b, shortLabel = false) {
    if (b.dep) return "";
    if (b.f === "sf") return `<span class="badge badge-sf">${shortLabel ? "SF" : "Single-Function"}</span>`;
    return `<span class="badge badge-mf">${shortLabel ? "MF" : "Multi-Function"}</span>`;
  }

  /* -------------------- Merged Dataset Helpers -------------------- */
  function buildCombinedSetting(setting) {
    const k1 = setting === "pfl" ? "d4jv1-pfl" : "d4jv1-sfl";
    const k2 = setting === "pfl" ? "d4jv2-pfl" : "d4jv2-sfl";
    const s1 = DATA.sheets[k1];
    const s2 = DATA.sheets[k2];

    // Combined active bug list (v1 active 391 + v2 444 = 835)
    const bugs = [];
    const v1Map = new Map(); // orig idx -> combined idx
    const v2Map = new Map();
    s1.bugs.forEach((b, idx) => {
      if (!b.dep) {
        v1Map.set(idx, bugs.length);
        bugs.push({ ...b, ver: "v1.2", sheet: k1, origIdx: idx });
      }
    });
    s2.bugs.forEach((b, idx) => {
      v2Map.set(idx, bugs.length);
      bugs.push({ ...b, ver: "v2.0", sheet: k2, origIdx: idx });
    });

    const toolMap = new Map();
    const order = [];

    function upsert(t, ver, idxMap) {
      const key = canonicalToolKey(t);
      if (!toolMap.has(key)) {
        const entry = {
          key,
          name: t.name.replace(/（/g, "(").replace(/）/g, ")"),
          bib: t.bib,
          year: t.year,
          isNew: t.isNew,
          labelMode: t.labelMode,
          meta: t.meta,
          v1: null,
          v2: null,
          cSet: new Set(),
          pSet: new Set(),
        };
        toolMap.set(key, entry);
        order.push(entry);
      }
      const e = toolMap.get(key);
      if (t.isNew) e.isNew = true;
      if (t.meta && !e.meta) e.meta = t.meta;
      if (ver === "v1") {
        e.v1 = { c: t.c.length, p: t.p.length };
      } else {
        e.v2 = { c: t.c.length, p: t.p.length };
      }
      t.c.forEach((i) => {
        if (idxMap.has(i)) e.cSet.add(idxMap.get(i));
      });
      t.p.forEach((i) => {
        if (idxMap.has(i)) e.pSet.add(idxMap.get(i));
      });
    }

    s1.tools.forEach((t) => upsert(t, "v1", v1Map));
    s2.tools.forEach((t) => upsert(t, "v2", v2Map));

    // Compute counts + unique fixes over combined 835 active bugs
    const bugCorrCnt = new Array(bugs.length).fill(0);
    order.forEach((e) => {
      e.cSet.forEach((bi) => { bugCorrCnt[bi] += 1; });
    });

    const tools = order.map((e) => {
      const cArr = Array.from(e.cSet);
      const pArr = Array.from(e.pSet).filter((i) => !e.cSet.has(i));
      let t1 = 0, t2 = 0, ind = 0, cpl = 0, t2sf = 0, t2mf = 0;
      const uniq = [];
      cArr.forEach((bi) => {
        const b = bugs[bi];
        if (b.t === "Type1") t1++;
        else {
          t2++;
          if (b.d === "independent") ind++;
          else cpl++;
          if (b.f === "sf") t2sf++;
          else t2mf++;
        }
        if (bugCorrCnt[bi] === 1) uniq.push(bi);
      });
      return {
        ...e,
        c: cArr,
        p: pArr,
        totalPlausible: cArr.length + pArr.length,
        t1, t2, ind, cpl, t2sf, t2mf, uniq,
      };
    });

    return { bugs, tools, setting };
  }

  function getDatasetBundle(dsKey) {
    if (dsKey === "pfl-all") return buildCombinedSetting("pfl");
    if (dsKey === "sfl-all") return buildCombinedSetting("sfl");
    const s = DATA.sheets[dsKey];
    const isV1 = dsKey.includes("v1");
    const setting = dsKey.includes("pfl") ? "pfl" : "sfl";
    // Keep active bugs only for consistent totals in leaderboard/compare
    const bugs = [];
    const idxMap = new Map();
    s.bugs.forEach((b, i) => {
      if (!b.dep) {
        idxMap.set(i, bugs.length);
        bugs.push({ ...b, ver: isV1 ? "v1.2" : "v2.0", sheet: dsKey, origIdx: i });
      }
    });
    const bugCorrCnt = new Array(bugs.length).fill(0);
    s.tools.forEach((t) => t.c.forEach((i) => { if (idxMap.has(i)) bugCorrCnt[idxMap.get(i)]++; }));

    const tools = s.tools.map((t) => {
      const cArr = t.c.filter((i) => idxMap.has(i)).map((i) => idxMap.get(i));
      const pArr = t.p.filter((i) => idxMap.has(i)).map((i) => idxMap.get(i));
      const uniq = cArr.filter((bi) => bugCorrCnt[bi] === 1);
      return {
        key: canonicalToolKey(t),
        name: t.name,
        bib: t.bib,
        year: t.year,
        isNew: t.isNew,
        labelMode: t.labelMode,
        meta: t.meta,
        v1: isV1 ? { c: t.c.length, p: t.p.length } : null,
        v2: !isV1 ? { c: t.c.length, p: t.p.length } : null,
        c: cArr,
        p: pArr,
        totalPlausible: cArr.length + pArr.length,
        t1: t.t1,
        t2: t.t2,
        ind: t.ind,
        cpl: t.cpl,
        t2sf: t.t2sf || 0,
        t2mf: t.t2mf || 0,
        uniq,
      };
    });
    return { bugs, tools, setting };
  }

  /* ========================================================================
     PORTAL HOME: MULTI-BENCHMARK OVERVIEW
     ======================================================================== */
  function renderPortalHome() {
    if (!BENCHMARKS) return;
    const list = BENCHMARKS.benchmarks || [];
    const active = list.filter((b) => b.status === "active");

    const sumBugs = active.reduce((s, b) => s + (b.metrics?.activeBugs || 0), 0);
    const sumCols = active.reduce((s, b) => s + (b.metrics?.toolCols || 0), 0);
    const sumPatches = active.reduce((s, b) => s + (b.metrics?.patches || 0), 0);

    $("#portal-updated-pill").textContent = `最近更新：${BENCHMARKS.generatedAt} · 已上线 ${active.length} 个基准`;

    $("#portal-kpi-grid").innerHTML = `
      <div class="kpi-card">
        <div class="kpi-label"><span>已接入缺陷基准</span><span class="kpi-pct primary">可扩展架构</span></div>
        <div class="kpi-value">${active.length}</div>
        <div class="kpi-sub">当前上线：${active.map((b) => esc(b.name)).join("、")}<br>支持在 <code>data/benchmarks.json</code> 持续接入新基准</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label"><span>累计活跃缺陷数</span><span class="kpi-pct emerald">逐缺陷追踪</span></div>
        <div class="kpi-value">${sumBugs}</div>
        <div class="kpi-sub">全部按单点 / 多点、依赖关系与函数范围细粒度标注</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label"><span>收录 APR 评测列数</span><span class="kpi-pct violet">开源可溯源</span></div>
        <div class="kpi-value">${sumCols}</div>
        <div class="kpi-sub">严格区分 <code>correct</code> 与 <code>plausible only</code>，全部附论文链接</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label"><span>标准开发者补丁</span><span class="kpi-pct amber">Git Diff</span></div>
        <div class="kpi-value">${sumPatches}</div>
        <div class="kpi-sub">支持点击任意缺陷 Case 实时查看代码级 Diff 与修复工具</div>
      </div>
    `;

    const cardsHtml = active
      .map((b) => {
        const m = b.metrics;
        const pflPct = pct(m.pflFixed, m.activeBugs);
        const sflPct = pct(m.sflFixed, m.activeBugs);
        return `<article class="bench-card" data-open-bench="${esc(b.id)}">
          <div>
            <div class="bench-card-top">
              <div>
                <div class="bench-title-row">
                  <h3>${esc(b.name)}</h3>
                  <span class="badge badge-t1">${esc(b.language)}</span>
                  <span class="badge badge-cp">已上线</span>
                </div>
                <div class="bench-subtitle">${esc(b.subtitle)} · ${esc(b.yearRange)}</div>
              </div>
              <span class="btn btn-primary btn-sm">进入统计 →</span>
            </div>
            <p class="bench-desc">${esc(b.description)}</p>
          </div>

          <div class="bench-stats-mini">
            <div class="bench-stat-pill"><div class="k">活跃缺陷</div><div class="v">${m.activeBugs}</div></div>
            <div class="bench-stat-pill"><div class="k">单点 / 多点</div><div class="v">${m.type1} / ${m.type2}</div></div>
            <div class="bench-stat-pill"><div class="k">评测工具列</div><div class="v">${m.toolCols}</div></div>
            <div class="bench-stat-pill"><div class="k">开发者补丁</div><div class="v">${m.patches}</div></div>
          </div>

          <div class="bench-progress-list">
            <div class="bench-progress-item">
              <div class="bench-progress-meta">
                <span>PFL 累计正确修复（单点 ${pct(m.pflType1Fixed, m.type1)} · 多点 ${pct(m.pflType2Fixed, m.type2)}）</span>
                <strong style="color:var(--emerald)">${m.pflFixed} / ${m.activeBugs} (${pflPct})</strong>
              </div>
              <div class="bench-progress-bar"><div class="bench-progress-fill pfl" style="width:${pflPct}"></div></div>
            </div>
            <div class="bench-progress-item">
              <div class="bench-progress-meta">
                <span>SFL 累计正确修复（单点 ${pct(m.sflType1Fixed, m.type1)} · 多点 ${pct(m.sflType2Fixed, m.type2)}）</span>
                <strong style="color:var(--violet)">${m.sflFixed} / ${m.activeBugs} (${sflPct})</strong>
              </div>
              <div class="bench-progress-bar"><div class="bench-progress-fill sfl" style="width:${sflPct}"></div></div>
            </div>
          </div>

          <div class="bench-card-footer">
            <div class="bench-quick-links">
              <button class="bench-quick-btn" data-bench="${esc(b.id)}" data-subview="leaderboard">工具排行榜</button>
              <button class="bench-quick-btn" data-bench="${esc(b.id)}" data-subview="matrix">缺陷×工具矩阵</button>
              <button class="bench-quick-btn" data-bench="${esc(b.id)}" data-subview="compare">工具对比</button>
              <button class="bench-quick-btn" data-bench="${esc(b.id)}" data-subview="changelog">收集日志</button>
            </div>
            <span class="muted">点击卡片进入详细分析</span>
          </div>
        </article>`;
      })
      .join("");

    const placeholderCard = `
      <div class="bench-card-placeholder">
        <h3>+ 更多缺陷数据集持续扩展中</h3>
        <p>本平台采用数据驱动的多基准注册架构。后续新增其他 APR 基准时，只需在 <code>data/benchmarks.json</code> 中登记基准概览并放入对应的统计 JSON 与补丁目录，即可在首页自动呈现并独立进入分析视图。</p>
        <div class="placeholder-tags">
          <span class="badge badge-depr">SWE-bench / Lite</span>
          <span class="badge badge-depr">BugsInPy</span>
          <span class="badge badge-depr">GrowingBugs</span>
          <span class="badge badge-depr">RWB / ConDefects</span>
          <span class="badge badge-depr">QuixBugs</span>
        </div>
      </div>
    `;

    $("#benchmark-cards-grid").innerHTML = cardsHtml + placeholderCard;

    // Bind card click & quick sub-view links
    $$("#benchmark-cards-grid .bench-card").forEach((card) => {
      card.addEventListener("click", () => navigate(card.dataset.openBench, "overview"));
    });
    $$("#benchmark-cards-grid .bench-quick-btn").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        navigate(btn.dataset.bench, btn.dataset.subview);
      });
    });

    // Cross-benchmark overview table
    $("#portal-bench-tbody").innerHTML = active
      .map((b) => {
        const m = b.metrics;
        return `<tr class="clickable-row" data-open-bench="${esc(b.id)}">
          <td><strong>${esc(b.name)}</strong><div class="muted">${esc(b.subtitle)}</div></td>
          <td><span class="badge badge-t1">${esc(b.language)}</span></td>
          <td class="num">${esc(b.yearRange)}</td>
          <td class="num"><strong>${m.activeBugs}</strong> <span class="muted">(${m.type1}/${m.type2})</span></td>
          <td class="num">${m.toolCols}</td>
          <td class="num"><strong style="color:var(--emerald)">${m.pflFixed}/${m.activeBugs}</strong> <span class="muted">(${pct(m.pflFixed, m.activeBugs)})</span></td>
          <td class="num"><strong style="color:var(--violet)">${m.sflFixed}/${m.activeBugs}</strong> <span class="muted">(${pct(m.sflFixed, m.activeBugs)})</span></td>
          <td class="num">${m.patches}</td>
          <td><span class="badge badge-cp">已上线 →</span></td>
        </tr>`;
      })
      .join("");

    $$("#portal-bench-tbody tr").forEach((tr) => {
      tr.addEventListener("click", () => navigate(tr.dataset.openBench, "overview"));
    });
  }

  /* ========================================================================
     VIEW 1: OVERVIEW & HISTORICAL TRENDS
     ======================================================================== */
  function renderOverview() {
    const st = DATA.stats;
    const tot = st.totals;
    const lastIdx = st.years.length - 1;
    const pflTotal26 = st.pfl.type1[lastIdx] + st.pfl.type2[lastIdx];
    const sflTotal26 = st.sfl.type1[lastIdx] + st.sfl.type2[lastIdx];
    const totalCols = Object.values(DATA.sheets).reduce((acc, s) => acc + s.tools.length, 0);
    const newCols = Object.values(DATA.sheets).reduce((acc, s) => acc + s.tools.filter((t) => t.isNew).length, 0);

    $("#data-updated-pill").textContent = `最新数据：2016–2026 · 生成于 ${DATA.generatedAt}`;

    $("#kpi-grid").innerHTML = `
      <div class="kpi-card clickable" data-jump="matrix:d4jv1-pfl:all">
        <div class="kpi-label"><span>Defects4J 活跃缺陷总数</span><span class="kpi-pct primary">v1.2 + v2.0</span></div>
        <div class="kpi-value">${tot.activeTotal}</div>
        <div class="kpi-sub">单点 Type1: <strong>${tot.type1}</strong>（v1 ${tot.v1Type1} + v2 ${tot.v2Type1}）<br>多点 Type2: <strong>${tot.type2}</strong>（Ind ${tot.independent.total}/Cpl ${tot.coupled.total} · SF ${tot.type2SF.total}/MF ${tot.type2MF.total}）</div>
      </div>
      <div class="kpi-card clickable" data-jump="leaderboard:pfl-all">
        <div class="kpi-label"><span>PFL 累计正确修复（2026）</span><span class="kpi-pct emerald">${pct(pflTotal26, tot.activeTotal)}</span></div>
        <div class="kpi-value">${pflTotal26}<span style="font-size:15px;font-weight:500;color:var(--text-muted)">/ ${tot.activeTotal}</span></div>
        <div class="kpi-sub">单点: <strong>${st.pfl.type1[lastIdx]}/${tot.type1}</strong> (${pct(st.pfl.type1[lastIdx], tot.type1)})<br>多点: <strong>${st.pfl.type2[lastIdx]}/${tot.type2}</strong> (${pct(st.pfl.type2[lastIdx], tot.type2)})</div>
      </div>
      <div class="kpi-card clickable" data-jump="leaderboard:sfl-all">
        <div class="kpi-label"><span>SFL 累计正确修复（2026）</span><span class="kpi-pct violet">${pct(sflTotal26, tot.activeTotal)}</span></div>
        <div class="kpi-value">${sflTotal26}<span style="font-size:15px;font-weight:500;color:var(--text-muted)">/ ${tot.activeTotal}</span></div>
        <div class="kpi-sub">单点: <strong>${st.sfl.type1[lastIdx]}/${tot.type1}</strong> (${pct(st.sfl.type1[lastIdx], tot.type1)})<br>多点: <strong>${st.sfl.type2[lastIdx]}/${tot.type2}</strong> (${pct(st.sfl.type2[lastIdx], tot.type2)})</div>
      </div>
      <div class="kpi-card clickable" data-jump="changelog">
        <div class="kpi-label"><span>收录 APR 评测列数</span><span class="kpi-pct amber">+${newCols} 新增列</span></div>
        <div class="kpi-value">${totalCols}</div>
        <div class="kpi-sub">PFL: ${DATA.sheets["d4jv1-pfl"].tools.length} (v1) / ${DATA.sheets["d4jv2-pfl"].tools.length} (v2)<br>SFL: ${DATA.sheets["d4jv1-sfl"].tools.length} (v1) / ${DATA.sheets["d4jv2-sfl"].tools.length} (v2) · 含 13 篇 2024–2026 开源新作</div>
      </div>
    `;

    $$("#kpi-grid .kpi-card").forEach((card) => {
      card.addEventListener("click", () => {
        const j = card.dataset.jump;
        if (j === "changelog") switchView("changelog");
        else if (j.startsWith("leaderboard:")) {
          STATE.lbDataset = j.split(":")[1];
          $("#lb-dataset").value = STATE.lbDataset;
          switchView("leaderboard");
        } else if (j.startsWith("matrix:")) {
          switchView("matrix");
        }
      });
    });

    renderYearlyTrendChart();
    renderMultiHunkChart();
    renderDifficultyChart();
    renderProjectsChart();
  }

  function renderYearlyTrendChart() {
    const ch = getChart("chart-yearly-trend");
    if (!ch) return;
    const tc = getThemeColors();
    const st = DATA.stats;
    const tot = st.totals;
    const yrs = st.years;

    function getSeriesArr(setting) {
      const src = st[setting];
      if (STATE.trendScope === "v1") {
        return { t1: src.v1Type1, t2: src.v1Type2, max1: tot.v1Type1, max2: tot.v1Type2 };
      }
      if (STATE.trendScope === "v2") {
        return { t1: src.v2Type1, t2: src.v2Type2, max1: tot.v2Type1, max2: tot.v2Type2 };
      }
      return { t1: src.type1, t2: src.type2, max1: tot.type1, max2: tot.type2 };
    }

    const isPct = STATE.trendMetric === "pct";
    let series = [];
    let yAxisName = isPct ? "覆盖率 (%)" : "累计正确修复缺陷数";

    if (STATE.trendSetting === "both") {
      const p = getSeriesArr("pfl");
      const s = getSeriesArr("sfl");
      const maxAll = p.max1 + p.max2;
      const fmt = (v, m) => (isPct ? +((v / m) * 100).toFixed(1) : v);
      series = [
        {
          name: "PFL 单点 (Type1)",
          type: "line",
          smooth: 0.2,
          symbolSize: 8,
          itemStyle: { color: tc.primary },
          lineStyle: { width: 3 },
          data: p.t1.map((v) => fmt(v, p.max1)),
        },
        {
          name: "PFL 多点 (Type2)",
          type: "line",
          smooth: 0.2,
          symbolSize: 8,
          itemStyle: { color: tc.emerald },
          lineStyle: { width: 3 },
          data: p.t2.map((v) => fmt(v, p.max2)),
        },
        {
          name: "SFL 单点 (Type1)",
          type: "line",
          smooth: 0.2,
          symbolSize: 7,
          itemStyle: { color: tc.violet },
          lineStyle: { width: 2.5, type: "dashed" },
          data: s.t1.map((v) => fmt(v, s.max1)),
        },
        {
          name: "SFL 多点 (Type2)",
          type: "line",
          smooth: 0.2,
          symbolSize: 7,
          itemStyle: { color: tc.amber },
          lineStyle: { width: 2.5, type: "dashed" },
          data: s.t2.map((v) => fmt(v, s.max2)),
        },
      ];
      if (!isPct) {
        series.unshift({
          name: `PFL 合计 (/${maxAll})`,
          type: "bar",
          barMaxWidth: 28,
          itemStyle: { color: tc.primary, opacity: 0.14, borderRadius: [5, 5, 0, 0] },
          data: p.t1.map((v, i) => v + p.t2[i]),
        });
      }
    } else {
      const d = getSeriesArr(STATE.trendSetting);
      const maxAll = d.max1 + d.max2;
      const prefix = STATE.trendSetting.toUpperCase();
      if (!isPct) {
        series = [
          {
            name: `${prefix} 已修复单点 (/${d.max1})`,
            type: "bar",
            stack: "fixed",
            barMaxWidth: 34,
            itemStyle: { color: tc.primary, borderRadius: [0, 0, 0, 0] },
            label: { show: true, position: "inside", color: "#fff", fontSize: 11, formatter: (p) => (p.value > 18 ? p.value : "") },
            data: d.t1,
          },
          {
            name: `${prefix} 已修复多点 (/${d.max2})`,
            type: "bar",
            stack: "fixed",
            barMaxWidth: 34,
            itemStyle: { color: tc.emerald, borderRadius: [5, 5, 0, 0] },
            label: { show: true, position: "inside", color: "#fff", fontSize: 11, formatter: (p) => (p.value > 18 ? p.value : "") },
            data: d.t2,
          },
          {
            name: `${prefix} 累计总修复 (/${maxAll})`,
            type: "line",
            smooth: 0.2,
            symbolSize: 8,
            itemStyle: { color: tc.violet },
            lineStyle: { width: 2.5 },
            label: { show: true, position: "top", color: tc.text, fontWeight: 600, fontSize: 11 },
            data: d.t1.map((v, i) => v + d.t2[i]),
          },
        ];
      } else {
        series = [
          {
            name: `${prefix} 单点覆盖率 (%)`,
            type: "line",
            smooth: 0.2,
            symbolSize: 8,
            itemStyle: { color: tc.primary },
            lineStyle: { width: 3 },
            label: { show: true, position: "top", fontSize: 10.5, formatter: "{c}%" },
            data: d.t1.map((v) => +((v / d.max1) * 100).toFixed(1)),
          },
          {
            name: `${prefix} 总覆盖率 (%)`,
            type: "line",
            smooth: 0.2,
            symbolSize: 8,
            itemStyle: { color: tc.violet },
            lineStyle: { width: 2.5 },
            data: d.t1.map((v, i) => +(((v + d.t2[i]) / maxAll) * 100).toFixed(1)),
          },
          {
            name: `${prefix} 多点覆盖率 (%)`,
            type: "line",
            smooth: 0.2,
            symbolSize: 8,
            itemStyle: { color: tc.emerald },
            lineStyle: { width: 3 },
            label: { show: true, position: "bottom", fontSize: 10.5, formatter: "{c}%" },
            data: d.t2.map((v) => +((v / d.max2) * 100).toFixed(1)),
          },
        ];
      }
    }

    ch.setOption(
      {
        tooltip: {
          trigger: "axis",
          backgroundColor: tc.tooltipBg,
          borderColor: tc.tooltipBorder,
          textStyle: { color: tc.text, fontSize: 12.5 },
        },
        legend: {
          top: 0,
          textStyle: { color: tc.muted, fontSize: 12 },
        },
        grid: { left: 54, right: 24, top: 48, bottom: 32 },
        xAxis: {
          type: "category",
          data: yrs,
          axisLine: { lineStyle: { color: tc.grid } },
          axisLabel: { color: tc.text, fontWeight: 600 },
        },
        yAxis: {
          type: "value",
          name: yAxisName,
          nameTextStyle: { color: tc.muted, fontSize: 11.5 },
          max: isPct ? 100 : undefined,
          splitLine: { lineStyle: { color: tc.grid, type: "dashed" } },
          axisLabel: { color: tc.muted, formatter: isPct ? "{value}%" : "{value}" },
        },
        series,
      },
      true
    );
  }

  function renderMultiHunkChart() {
    const ch = getChart("chart-multi-hunk");
    if (!ch) return;
    const tc = getThemeColors();
    const t = DATA.stats.totals;
    const pfl = DATA.stats.pfl;
    const sfl = DATA.stats.sfl;
    const tb = DATA.stats.type2Breakdown;

    let items = [];
    if (STATE.multiDim === "dep") {
      items = [
        { label: "Independent\n(独立多点)", total: t.independent.total, pfl: pfl.independentFixed.total, sfl: sfl.independentFixed.total, dep: "independent", func: "all" },
        { label: "Coupled\n(耦合多点)", total: t.coupled.total, pfl: pfl.coupledFixed.total, sfl: sfl.coupledFixed.total, dep: "coupled", func: "all" },
      ];
    } else if (STATE.multiDim === "func") {
      items = [
        { label: "Single-Function\n(单函数多点)", total: tb.sf.total, pfl: tb.sf.pfl, sfl: tb.sf.sfl, dep: "all", func: "sf" },
        { label: "Multi-Function\n(跨/非单函数多点)", total: tb.mf.total, pfl: tb.mf.pfl, sfl: tb.mf.sfl, dep: "all", func: "mf" },
      ];
    } else {
      items = [
        { label: "Ind · SF\n(独立+单函数)", total: tb.indSf.total, pfl: tb.indSf.pfl, sfl: tb.indSf.sfl, dep: "independent", func: "sf" },
        { label: "Ind · MF\n(独立+跨函数)", total: tb.indMf.total, pfl: tb.indMf.pfl, sfl: tb.indMf.sfl, dep: "independent", func: "mf" },
        { label: "Cpl · SF\n(耦合+单函数)", total: tb.cplSf.total, pfl: tb.cplSf.pfl, sfl: tb.cplSf.sfl, dep: "coupled", func: "sf" },
        { label: "Cpl · MF\n(耦合+跨函数)", total: tb.cplMf.total, pfl: tb.cplMf.pfl, sfl: tb.cplMf.sfl, dep: "coupled", func: "mf" },
      ];
    }

    const cats = items.map((x) => x.label);
    const totals = items.map((x) => x.total);
    const pflFixed = items.map((x) => x.pfl);
    const sflFixed = items.map((x) => x.sfl);
    const isCross = STATE.multiDim === "cross";

    ch.setOption(
      {
        tooltip: {
          trigger: "axis",
          axisPointer: { type: "shadow" },
          backgroundColor: tc.tooltipBg,
          borderColor: tc.tooltipBorder,
          textStyle: { color: tc.text },
          formatter: (params) => {
            const it = items[params[0].dataIndex];
            return `<strong>${it.label.replace("\n", " ")}</strong><br/>
              缺陷总数：<b>${it.total}</b><br/>
              PFL 已修复：<b>${it.pfl}</b> (${pct(it.pfl, it.total)}) · 未修复 ${it.total - it.pfl}<br/>
              SFL 已修复：<b>${it.sfl}</b> (${pct(it.sfl, it.total)})<br/>
              <span style="opacity:.7">点击柱条跳转到矩阵筛选该类多点缺陷</span>`;
          },
        },
        legend: { top: 0, textStyle: { color: tc.muted, fontSize: 12 } },
        grid: { left: 46, right: 16, top: 40, bottom: 42 },
        xAxis: {
          type: "category",
          data: cats,
          axisLine: { lineStyle: { color: tc.grid } },
          axisLabel: { color: tc.text, fontWeight: 600, fontSize: isCross ? 11 : 12, lineHeight: 15 },
        },
        yAxis: {
          type: "value",
          splitLine: { lineStyle: { color: tc.grid, type: "dashed" } },
          axisLabel: { color: tc.muted },
        },
        series: [
          {
            name: "缺陷总数",
            type: "bar",
            barMaxWidth: isCross ? 22 : 36,
            itemStyle: { color: tc.slate, borderRadius: [5, 5, 0, 0] },
            label: { show: true, position: "top", color: tc.muted, fontSize: 10.5 },
            data: totals,
          },
          {
            name: "PFL 已修复",
            type: "bar",
            barMaxWidth: isCross ? 22 : 36,
            itemStyle: { color: tc.emerald, borderRadius: [5, 5, 0, 0] },
            label: {
              show: true,
              position: "top",
              color: tc.emerald,
              fontWeight: 600,
              fontSize: 10.5,
              formatter: (p) => (isCross ? `${p.value}` : `${p.value} (${pct(p.value, totals[p.dataIndex])})`),
            },
            data: pflFixed,
          },
          {
            name: "SFL 已修复",
            type: "bar",
            barMaxWidth: isCross ? 22 : 36,
            itemStyle: { color: tc.violet, borderRadius: [5, 5, 0, 0] },
            label: {
              show: true,
              position: "top",
              color: tc.violet,
              fontWeight: 600,
              fontSize: 10.5,
              formatter: (p) => (isCross ? `${p.value}` : `${p.value} (${pct(p.value, totals[p.dataIndex])})`),
            },
            data: sflFixed,
          },
        ],
      },
      true
    );

    ch.off("click");
    ch.on("click", (params) => {
      const it = items[params.dataIndex];
      STATE.mxSheet = "d4jv1-pfl";
      STATE.mxProject = "all";
      STATE.mxHunk = "Type2";
      STATE.mxDep = it.dep;
      STATE.mxFunc = it.func;
      STATE.mxStatus = "all";
      syncMatrixInputs();
      switchView("matrix");
    });

    if (STATE.multiDim === "dep") {
      $("#multi-hunk-summary").innerHTML = `
        <div class="mini-stat">
          <div>PFL 未修复耦合多点 (Coupled)</div>
          <strong>${t.coupled.total - pfl.coupledFixed.total} / ${t.coupled.total}</strong>
          <span class="muted">(${pct(t.coupled.total - pfl.coupledFixed.total, t.coupled.total)})</span>
        </div>
        <div class="mini-stat">
          <div>SFL 未修复耦合多点 (Coupled)</div>
          <strong>${t.coupled.total - sfl.coupledFixed.total} / ${t.coupled.total}</strong>
          <span class="muted">(${pct(t.coupled.total - sfl.coupledFixed.total, t.coupled.total)})</span>
        </div>
      `;
    } else if (STATE.multiDim === "func") {
      $("#multi-hunk-summary").innerHTML = `
        <div class="mini-stat">
          <div>PFL 未修复跨函数多点 (MF)</div>
          <strong>${tb.mf.total - tb.mf.pfl} / ${tb.mf.total}</strong>
          <span class="muted">(${pct(tb.mf.total - tb.mf.pfl, tb.mf.total)})</span>
        </div>
        <div class="mini-stat">
          <div>SFL 未修复跨函数多点 (MF)</div>
          <strong>${tb.mf.total - tb.mf.sfl} / ${tb.mf.total}</strong>
          <span class="muted">(${pct(tb.mf.total - tb.mf.sfl, tb.mf.total)})</span>
        </div>
      `;
    } else {
      $("#multi-hunk-summary").innerHTML = `
        <div class="mini-stat">
          <div>最难象限：耦合+跨函数 (Cpl · MF)</div>
          <strong>PFL ${tb.cplMf.pfl}/${tb.cplMf.total}</strong>
          <span class="muted">(${pct(tb.cplMf.pfl, tb.cplMf.total)}) · SFL ${tb.cplMf.sfl}/${tb.cplMf.total} (${pct(tb.cplMf.sfl, tb.cplMf.total)})</span>
        </div>
        <div class="mini-stat">
          <div>最易多点：独立+单函数 (Ind · SF)</div>
          <strong>PFL ${tb.indSf.pfl}/${tb.indSf.total}</strong>
          <span class="muted">(${pct(tb.indSf.pfl, tb.indSf.total)}) · SFL ${tb.indSf.sfl}/${tb.indSf.total} (${pct(tb.indSf.sfl, tb.indSf.total)})</span>
        </div>
      `;
    }
  }

  function renderDifficultyChart() {
    const ch = getChart("chart-difficulty");
    if (!ch) return;
    const tc = getThemeColors();
    const bundle = buildCombinedSetting(STATE.diffSetting);

    const cnts = new Array(bundle.bugs.length).fill(0);
    bundle.tools.forEach((t) => t.c.forEach((bi) => { cnts[bi]++; }));

    const buckets = [
      { label: "0 个工具\n(尚未解决)", status: "unsolved", count: 0, color: tc.rose },
      { label: "仅 1 个\n(独有高难)", status: "hard1", count: 0, color: tc.amber },
      { label: "2–5 个\n(较难)", status: "solved", count: 0, color: tc.violet },
      { label: "6–15 个\n(中等)", status: "solved", count: 0, color: tc.primary },
      { label: "16+ 个\n(高频修复)", status: "solved", count: 0, color: tc.emerald },
    ];
    cnts.forEach((n) => {
      if (n === 0) buckets[0].count++;
      else if (n === 1) buckets[1].count++;
      else if (n <= 5) buckets[2].count++;
      else if (n <= 15) buckets[3].count++;
      else buckets[4].count++;
    });

    ch.setOption(
      {
        tooltip: {
          trigger: "axis",
          axisPointer: { type: "shadow" },
          backgroundColor: tc.tooltipBg,
          borderColor: tc.tooltipBorder,
          textStyle: { color: tc.text },
          formatter: (p) => {
            const b = buckets[p[0].dataIndex];
            return `<strong>${b.label.replace("\n", " ")}</strong><br/>缺陷数：<b>${b.count}</b> (${pct(b.count, bundle.bugs.length)})<br/><span style="opacity:.7">点击跳转到矩阵查看</span>`;
          },
        },
        grid: { left: 48, right: 18, top: 28, bottom: 44 },
        xAxis: {
          type: "category",
          data: buckets.map((b) => b.label),
          axisLine: { lineStyle: { color: tc.grid } },
          axisLabel: { color: tc.text, fontSize: 11.5, lineHeight: 15 },
        },
        yAxis: {
          type: "value",
          splitLine: { lineStyle: { color: tc.grid, type: "dashed" } },
          axisLabel: { color: tc.muted },
        },
        series: [
          {
            type: "bar",
            barMaxWidth: 42,
            data: buckets.map((b) => ({
              value: b.count,
              itemStyle: { color: b.color, borderRadius: [6, 6, 0, 0] },
            })),
            label: { show: true, position: "top", color: tc.text, fontWeight: 600, fontSize: 12 },
          },
        ],
      },
      true
    );

    ch.off("click");
    ch.on("click", (params) => {
      const b = buckets[params.dataIndex];
      STATE.mxSheet = STATE.diffSetting === "pfl" ? "d4jv1-pfl" : "d4jv1-sfl";
      STATE.mxStatus = b.status;
      STATE.mxProject = "all";
      STATE.mxHunk = "all";
      STATE.mxDep = "all";
      syncMatrixInputs();
      switchView("matrix");
    });

    $("#difficulty-summary").innerHTML = `
      <div class="mini-stat">
        <div>${STATE.diffSetting.toUpperCase()} 尚未攻克缺陷</div>
        <strong>${buckets[0].count}</strong> <span class="muted">(${pct(buckets[0].count, bundle.bugs.length)})</span>
      </div>
      <div class="mini-stat">
        <div>仅被单个工具独有攻克</div>
        <strong>${buckets[1].count}</strong> <span class="muted">(${pct(buckets[1].count, bundle.bugs.length)})</span>
      </div>
    `;
  }

  function renderProjectsChart() {
    const ch = getChart("chart-projects");
    if (!ch) return;
    const tc = getThemeColors();
    const list = [...DATA.projects];

    if (STATE.projSort === "total") list.sort((a, b) => a.total - b.total);
    else if (STATE.projSort === "pflRate") list.sort((a, b) => a.pflFixed / a.total - b.pflFixed / b.total);
    else list.sort((a, b) => (a.total - a.pflFixed) - (b.total - b.pflFixed));

    ch.setOption(
      {
        tooltip: {
          trigger: "axis",
          axisPointer: { type: "shadow" },
          backgroundColor: tc.tooltipBg,
          borderColor: tc.tooltipBorder,
          textStyle: { color: tc.text },
          formatter: (params) => {
            const p = list[params[0].dataIndex];
            return `<strong>${p.label}</strong> (${p.version})<br/>
              活跃缺陷总数：<b>${p.total}</b>（单点 ${p.type1} / 多点 ${p.type2}）<br/>
              PFL 已修复：<b>${p.pflFixed}</b> (${pct(p.pflFixed, p.total)}) · 未修复 ${p.total - p.pflFixed}<br/>
              SFL 已修复：<b>${p.sflFixed}</b> (${pct(p.sflFixed, p.total)})<br/>
              <span style="opacity:.7">点击柱条在矩阵中查看该项目缺陷</span>`;
          },
        },
        legend: { top: 0, textStyle: { color: tc.muted, fontSize: 12 } },
        grid: { left: 132, right: 48, top: 36, bottom: 26 },
        xAxis: {
          type: "value",
          splitLine: { lineStyle: { color: tc.grid, type: "dashed" } },
          axisLabel: { color: tc.muted },
        },
        yAxis: {
          type: "category",
          data: list.map((p) => p.label),
          axisLine: { lineStyle: { color: tc.grid } },
          axisLabel: { color: tc.text, fontWeight: 500, fontSize: 12 },
        },
        series: [
          {
            name: "缺陷总数",
            type: "bar",
            barGap: "-100%",
            barMaxWidth: 16,
            z: 1,
            itemStyle: { color: tc.slateLight, borderRadius: [0, 4, 4, 0] },
            label: {
              show: true,
              position: "right",
              color: tc.muted,
              fontSize: 11,
              formatter: (p) => {
                const it = list[p.dataIndex];
                return `${it.pflFixed}/${it.total} (${pct(it.pflFixed, it.total)})`;
              },
            },
            data: list.map((p) => p.total),
          },
          {
            name: "PFL 已修复",
            type: "bar",
            barGap: "-100%",
            barMaxWidth: 16,
            z: 2,
            itemStyle: { color: tc.primary, opacity: 0.85, borderRadius: [0, 4, 4, 0] },
            data: list.map((p) => p.pflFixed),
          },
          {
            name: "SFL 已修复",
            type: "bar",
            barGap: "-100%",
            barMaxWidth: 16,
            z: 3,
            itemStyle: { color: tc.emerald, borderRadius: [0, 4, 4, 0] },
            data: list.map((p) => p.sflFixed),
          },
        ],
      },
      true
    );

    ch.off("click");
    ch.on("click", (params) => {
      const p = list[params.dataIndex];
      STATE.mxSheet = p.version === "v1.2" ? "d4jv1-pfl" : "d4jv2-pfl";
      STATE.mxProject = p.project;
      STATE.mxStatus = "all";
      STATE.mxHunk = "all";
      STATE.mxDep = "all";
      syncMatrixInputs();
      switchView("matrix");
    });
  }

  function venueShort(venue) {
    if (!venue) return "—";
    let s = String(venue).trim();
    if (/^arXiv\b/i.test(s)) return "arXiv";
    s = s.replace(/^(?:ACM|IEEE)\s+/i, "");
    s = s.replace(/\s+(?:(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+)?\d{4}.*$/i, "");
    return s.trim() || "—";
  }

  function venueBadge(meta) {
    const raw = meta && meta.venue ? meta.venue : "";
    const abbr = venueShort(raw);
    if (abbr === "—") return '<span class="muted">—</span>';
    const isPreprint = abbr === "arXiv";
    const isJournal = /^(TOSEM|TSE|EMSE|JSS|ASEJ)$/i.test(abbr);
    const cls = isPreprint ? "badge-venue-preprint" : isJournal ? "badge-venue-journal" : "";
    const tip = meta && meta.paperTitle ? `${raw} · ${meta.paperTitle}` : raw;
    return `<span class="badge badge-venue ${cls}" title="${esc(tip)}">${esc(abbr)}</span>`;
  }

  /* ========================================================================
     VIEW 2: TOOL LEADERBOARD
     ======================================================================== */
  function renderLeaderboard() {
    const bundle = getDatasetBundle(STATE.lbDataset);
    const q = STATE.lbSearch.trim().toLowerCase();

    let rows = bundle.tools.filter((t) => {
      if (STATE.lbFilter === "new" && !t.isNew) return false;
      if (STATE.lbFilter === "has-correct" && t.c.length === 0) return false;
      if (STATE.lbFilter === "plausible-only" && t.labelMode !== "plausible-only") return false;
      if (q) {
        const vFull = ((t.meta && t.meta.venue) || "").toLowerCase();
        const vAbbr = venueShort(vFull).toLowerCase();
        if (
          !t.name.toLowerCase().includes(q) &&
          !(t.bib || "").toLowerCase().includes(q) &&
          !vFull.includes(q) &&
          !vAbbr.includes(q)
        ) return false;
      }
      return true;
    });

    const sortFns = {
      correct: (a, b) => b.c.length - a.c.length || b.totalPlausible - a.totalPlausible,
      totalPlausible: (a, b) => b.totalPlausible - a.totalPlausible || b.c.length - a.c.length,
      type2: (a, b) => b.t2 - a.t2 || b.c.length - a.c.length,
      coupled: (a, b) => b.cpl - a.cpl || b.c.length - a.c.length,
      t2sf: (a, b) => b.t2sf - a.t2sf || b.c.length - a.c.length,
      t2mf: (a, b) => b.t2mf - a.t2mf || b.c.length - a.c.length,
      unique: (a, b) => b.uniq.length - a.uniq.length || b.c.length - a.c.length,
      year: (a, b) => b.year - a.year || b.c.length - a.c.length,
    };
    rows.sort(sortFns[STATE.lbSort] || sortFns.correct);

    // Chart Top 20
    const top = rows.slice(0, 20).reverse();
    $("#lb-chart-title").textContent = `Top ${top.length} 工具对比（共筛选出 ${rows.length} 个工具）`;
    const ch = getChart("chart-leaderboard");
    const tc = getThemeColors();

    ch.setOption(
      {
        tooltip: {
          trigger: "axis",
          axisPointer: { type: "shadow" },
          backgroundColor: tc.tooltipBg,
          borderColor: tc.tooltipBorder,
          textStyle: { color: tc.text },
          formatter: (params) => {
            const t = top[params[0].dataIndex];
            const v = venueShort(t.meta && t.meta.venue);
            return `<strong>${esc(t.name)}</strong> (${v !== "—" ? `${esc(v)}, ` : ""}${t.year})<br/>
              Correct：<b>${t.c.length}</b>（单点 ${t.t1} / 多点 ${t.t2} / 独有 ${t.uniq.length}）<br/>
              仅 Plausible：<b>${t.p.length}</b> · 总通过：<b>${t.totalPlausible}</b>`;
          },
        },
        grid: { left: 195, right: 44, top: 14, bottom: 26 },
        xAxis: {
          type: "value",
          splitLine: { lineStyle: { color: tc.grid, type: "dashed" } },
          axisLabel: { color: tc.muted },
        },
        yAxis: {
          type: "category",
          data: top.map((t) => (t.isNew ? "★ " : "") + (t.name.length > 26 ? t.name.slice(0, 25) + "…" : t.name)),
          axisLine: { lineStyle: { color: tc.grid } },
          axisLabel: { color: tc.text, fontSize: 12 },
        },
        series: [
          {
            name: "Correct",
            type: "bar",
            stack: "total",
            barMaxWidth: 16,
            itemStyle: { color: tc.emerald },
            data: top.map((t) => t.c.length),
          },
          {
            name: "Plausible (仅通过)",
            type: "bar",
            stack: "total",
            barMaxWidth: 16,
            itemStyle: { color: tc.amber, borderRadius: [0, 4, 4, 0] },
            label: {
              show: true,
              position: "right",
              color: tc.muted,
              fontSize: 11,
              formatter: (p) => {
                const t = top[p.dataIndex];
                return t.c.length > 0 ? `${t.c.length}${t.p.length ? ` (+${t.p.length})` : ""}` : `${t.p.length}p`;
              },
            },
            data: top.map((t) => t.p.length),
          },
        ],
      },
      true
    );

    ch.off("click");
    ch.on("click", (params) => openToolDrawer(top[params.dataIndex], bundle));

    // Table body
    $("#lb-count").textContent = `显示 ${rows.length} / ${bundle.tools.length} 个工具`;
    const tbody = $("#lb-tbody");
    tbody.innerHTML = rows
      .map((t, idx) => {
        const v1Str = t.v1 ? `${t.v1.c} / ${t.v1.p}` : "—";
        const v2Str = t.v2 ? `${t.v2.c} / ${t.v2.p}` : "—";
        const paperLink = t.meta && t.meta.paperUrl
          ? `<a href="${esc(t.meta.paperUrl)}" target="_blank" rel="noopener" onclick="event.stopPropagation()" title="${esc(t.meta.paperTitle || "查看论文")}">论文 ↗</a>`
          : '<span class="muted">-</span>';
        const repoLink = t.meta && t.meta.repoUrl
          ? `<a href="${esc(t.meta.repoUrl)}" target="_blank" rel="noopener" onclick="event.stopPropagation()" title="${esc(t.meta.repoUrl)}">仓库 ↗</a>`
          : '<span class="muted">-</span>';
        const links = `<span class="link-pair">${paperLink}<span class="link-sep">/</span>${repoLink}</span>`;
        return `<tr class="clickable-row" data-tidx="${idx}">
          <td class="num">${idx + 1}</td>
          <td>
            <span class="tool-name-cell">${esc(t.name)}</span>${t.isNew ? '<span class="badge-new">NEW</span>' : ""}
            <span class="tool-bib">${esc(t.bib || "—")}</span>
          </td>
          <td>${venueBadge(t.meta)}</td>
          <td class="num">${t.year}</td>
          <td>${labelModeBadge(t.labelMode)}</td>
          <td class="num">${v1Str}</td>
          <td class="num">${v2Str}</td>
          <td class="num"><strong style="color:var(--emerald)">${t.c.length}</strong></td>
          <td class="num">${t.totalPlausible}</td>
          <td class="num">${t.t1}</td>
          <td class="num">${t.t2}</td>
          <td class="num"><span class="muted">${t.t2sf} / ${t.t2mf}</span></td>
          <td class="num"><span class="uniq-pill ${t.uniq.length ? "" : "zero"}">${t.uniq.length}</span></td>
          <td>${links}</td>
        </tr>`;
      })
      .join("");

    $$("#lb-tbody tr").forEach((tr) => {
      tr.addEventListener("click", () => {
        const t = rows[Number(tr.dataset.tidx)];
        if (t) openToolDrawer(t, bundle);
      });
    });
  }

  /* ========================================================================
     VIEW 3: INTERACTIVE BUG × TOOL MATRIX
     ======================================================================== */
  function populateMatrixProjects() {
    const sheet = DATA.sheets[STATE.mxSheet];
    const projs = Array.from(new Set(sheet.bugs.map((b) => b.p)));
    const sel = $("#mx-project");
    const prev = STATE.mxProject;
    sel.innerHTML = `<option value="all">全部项目 (${projs.length})</option>` + projs.map((p) => `<option value="${esc(p)}">${esc(p)}</option>`).join("");
    if (projs.includes(prev)) sel.value = prev;
    else {
      STATE.mxProject = "all";
      sel.value = "all";
    }
  }

  function syncMatrixInputs() {
    $("#mx-sheet").value = STATE.mxSheet;
    populateMatrixProjects();
    $("#mx-hunk").value = STATE.mxHunk;
    $("#mx-dep").value = STATE.mxDep;
    $("#mx-func").value = STATE.mxFunc;
    $("#mx-status").value = STATE.mxStatus;
    $("#mx-tool-scope").value = STATE.mxToolScope;
    $("#mx-bug-search").value = STATE.mxBugSearch;
    $("#mx-tool-search").value = STATE.mxToolSearch;
  }

  function getMatrixFiltered() {
    const sheet = DATA.sheets[STATE.mxSheet];
    // Precompute per-bug counts across ALL tools in this sheet
    const bugC = new Array(sheet.bugs.length).fill(0);
    const bugP = new Array(sheet.bugs.length).fill(0);
    const toolLookups = sheet.tools.map((t) => {
      const m = new Map();
      t.c.forEach((i) => { m.set(i, "c"); bugC[i]++; });
      t.p.forEach((i) => { if (!m.has(i)) { m.set(i, "p"); bugP[i]++; } });
      return m;
    });

    const tq = STATE.mxToolSearch.trim().toLowerCase();
    const visibleTools = [];
    sheet.tools.forEach((t, ti) => {
      if (STATE.mxToolScope === "recent" && t.year < 2024) return;
      if (STATE.mxToolScope === "new" && !t.isNew) return;
      if (tq && !t.name.toLowerCase().includes(tq) && !(t.bib || "").toLowerCase().includes(tq)) return;
      visibleTools.push({ tool: t, lookup: toolLookups[ti] });
    });

    const bq = STATE.mxBugSearch.trim().toLowerCase();
    const visibleBugs = [];
    sheet.bugs.forEach((b, bi) => {
      if (STATE.mxProject !== "all" && b.p !== STATE.mxProject) return;
      if (STATE.mxHunk !== "all" && b.t !== STATE.mxHunk) return;
      if (STATE.mxDep !== "all" && b.d !== STATE.mxDep) return;
      if (STATE.mxFunc !== "all" && (b.dep || b.f !== STATE.mxFunc)) return;
      if (bq && !b.id.toLowerCase().includes(bq)) return;
      const c = bugC[bi];
      const p = bugP[bi];
      if (STATE.mxStatus === "unsolved" && (c > 0 || b.dep)) return;
      if (STATE.mxStatus === "hard1" && (c !== 1 || b.dep)) return;
      if (STATE.mxStatus === "plau-only" && !(c === 0 && p > 0)) return;
      if (STATE.mxStatus === "solved" && c === 0) return;
      visibleBugs.push({ bug: b, idx: bi, c, p });
    });

    return { sheet, visibleBugs, visibleTools };
  }

  function renderMatrix() {
    populateMatrixProjects();
    const { sheet, visibleBugs, visibleTools } = getMatrixFiltered();
    $("#mx-count").textContent = `显示 ${visibleBugs.length} / ${sheet.bugs.length} 个缺陷 · ${visibleTools.length} / ${sheet.tools.length} 列工具`;

    // Table Header
    const thead = $("#mx-thead");
    thead.innerHTML = `<tr>
      <th class="sticky-1">Bug ID</th>
      <th class="sticky-2">缺陷类型</th>
      <th class="sticky-3" title="该工作表所有工具中标注为 correct 的总数">#Corr</th>
      <th class="sticky-4" title="该工作表所有工具中仅标注为 plausible 的总数">#Plau</th>
      ${visibleTools
        .map(
          ({ tool }, i) => `<th class="th-tool ${tool.isNew ? "new-col" : ""}" data-vti="${i}" title="${esc(tool.name)} (${tool.year}) · 点击查看详情">
            <span class="th-tool-yr">${tool.year}${tool.isNew ? " ★" : ""}</span>
            <span>${esc(tool.name)}</span>
            <span class="th-tool-cnt">${tool.c.length}c${tool.p.length ? `/${tool.p.length}p` : ""}</span>
          </th>`
        )
        .join("")}
    </tr>`;

    // Table Body
    const tbody = $("#mx-tbody");
    if (visibleBugs.length === 0) {
      tbody.innerHTML = `<tr><td colspan="${4 + visibleTools.length}" style="padding:36px;color:var(--text-muted)">没有匹配当前筛选条件的缺陷，请尝试调整筛选条件。</td></tr>`;
      return;
    }

    const htmlRows = visibleBugs.map(({ bug, idx, c, p }) => {
      const cells = visibleTools
        .map(({ lookup }) => {
          const st = lookup.get(idx);
          if (st === "c") return '<td><span class="cell-pill c">C</span></td>';
          if (st === "p") return '<td><span class="cell-pill p">P</span></td>';
          return "<td></td>";
        })
        .join("");
      const pm = DATA.patchMeta && DATA.patchMeta[bug.id];
      const pmTip = pm ? `点击查看开发者补丁 (${pm[0]} 文件, +${pm[2]}/-${pm[3]}) 与修复详情` : "点击查看修复详情";
      return `<tr>
        <td class="sticky-1"><button class="matrix-bug-btn" data-bid="${esc(bug.id)}" title="${esc(pmTip)}">${esc(bug.id)}</button></td>
        <td class="sticky-2">${bugTypeBadge(bug)} ${funcScopeBadge(bug, true)}</td>
        <td class="sticky-3" style="color:${c > 0 ? "var(--emerald)" : "var(--rose)"};font-weight:700">${c}</td>
        <td class="sticky-4" style="color:var(--amber)">${p}</td>
        ${cells}
      </tr>`;
    });
    tbody.innerHTML = htmlRows.join("");

    // Bind bug click -> drawer with filtered list navigation
    const visibleBugIds = visibleBugs.map((x) => x.bug.id);
    $$("#mx-tbody .matrix-bug-btn").forEach((btn) => {
      btn.addEventListener("click", () => openBugDrawer(btn.dataset.bid, visibleBugIds));
    });
    // Bind tool header click -> drawer
    const sheetBundle = getDatasetBundle(STATE.mxSheet);
    $$("#mx-thead .th-tool").forEach((th) => {
      th.addEventListener("click", () => {
        const t = visibleTools[Number(th.dataset.vti)].tool;
        const match = sheetBundle.tools.find((x) => x.name === t.name && x.bib === t.bib);
        if (match) openToolDrawer(match, sheetBundle);
      });
    });
  }

  function exportMatrixCSV() {
    const { visibleBugs, visibleTools } = getMatrixFiltered();
    const header = ["Bug_ID", "Project", "Bug_Type", "Dependency", "Func_Scope", "All_Correct_Count", "All_Plausible_Count", ...visibleTools.map((x) => x.tool.name)];
    const csvEsc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const lines = [header.map(csvEsc).join(",")];
    visibleBugs.forEach(({ bug, idx, c, p }) => {
      const row = [
        bug.id, bug.p, bug.t, bug.d, bug.dep ? "deprecated" : (bug.f === "sf" ? "single-function" : "multi-function"), c, p,
        ...visibleTools.map(({ lookup }) => {
          const st = lookup.get(idx);
          return st === "c" ? "correct" : st === "p" ? "plausible" : "";
        }),
      ];
      lines.push(row.map(csvEsc).join(","));
    });
    const blob = new Blob(["\uFEFF" + lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${STATE.mxSheet}_filtered_${visibleBugs.length}bugs.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`已导出 ${visibleBugs.length} 个缺陷 × ${visibleTools.length} 个工具`);
  }

  /* ========================================================================
     VIEW 4: TOOL COMPARISON & COMPLEMENTARITY
     ======================================================================== */
  function initCompareDefaults() {
    const bundle = getDatasetBundle(STATE.cmpDataset);
    // Keep only keys still present in current bundle
    const valid = new Set(bundle.tools.map((t) => t.key));
    STATE.cmpSelected = STATE.cmpSelected.filter((k) => valid.has(k));

    if (STATE.cmpSelected.length < 2) {
      const sorted = [...bundle.tools].sort((a, b) => b.c.length - a.c.length || b.totalPlausible - a.totalPlausible);
      STATE.cmpSelected = sorted.slice(0, Math.min(4, sorted.length)).map((t) => t.key);
    }
  }

  function renderCompare() {
    initCompareDefaults();
    const bundle = getDatasetBundle(STATE.cmpDataset);
    const byKey = new Map(bundle.tools.map((t) => [t.key, t]));

    // Dropdown for adding tools
    const sel = $("#cmp-add-tool");
    const sortedOpts = [...bundle.tools].sort((a, b) => b.year - a.year || b.c.length - a.c.length);
    sel.innerHTML =
      `<option value="">+ 选择要加入对比的工具…</option>` +
      sortedOpts
        .filter((t) => !STATE.cmpSelected.includes(t.key))
        .map((t) => `<option value="${esc(t.key)}">[${t.year}] ${esc(t.name)} (${t.c.length}c / ${t.p.length}p)</option>`)
        .join("");
    sel.disabled = STATE.cmpSelected.length >= 4;

    const selectedTools = STATE.cmpSelected.map((k) => byKey.get(k)).filter(Boolean);

    // Chips
    $("#cmp-selected-chips").innerHTML = selectedTools
      .map(
        (t, idx) => `<span class="tool-chip">
          <i class="tool-chip-dot" style="background:${COMPARE_COLORS[idx % COMPARE_COLORS.length]}"></i>
          <span>${esc(t.name)}</span>
          <span class="muted">(${t.year})</span>
          <button data-rm="${esc(t.key)}" title="移除">✕</button>
        </span>`
      )
      .join("");

    $$("#cmp-selected-chips button").forEach((btn) => {
      btn.addEventListener("click", () => {
        STATE.cmpSelected = STATE.cmpSelected.filter((k) => k !== btn.dataset.rm);
        renderCompare();
      });
    });

    if (selectedTools.length === 0) {
      $("#cmp-kpi-grid").innerHTML = `<div class="card">请至少选择 1 个工具开始对比。</div>`;
      return;
    }

    // Compute sets per tool
    const getBugSet = (t) => new Set(STATE.cmpLabel === "correct" ? t.c : [...t.c, ...t.p]);
    const toolSets = selectedTools.map((t) => getBugSet(t));
    const unionSet = new Set();
    toolSets.forEach((s) => s.forEach((i) => unionSet.add(i)));

    const interSet = new Set(Array.from(toolSets[0]).filter((i) => toolSets.every((s) => s.has(i))));
    const exclusives = toolSets.map((s, idx) => {
      const ex = new Set();
      s.forEach((i) => {
        if (toolSets.every((other, oi) => oi === idx || !other.has(i))) ex.add(i);
      });
      return ex;
    });

    // KPI Cards
    const kpiItems = [
      {
        title: "并集总修复（Union）",
        val: unionSet.size,
        sub: `占当前基准 ${pct(unionSet.size, bundle.bugs.length)}（${bundle.bugs.length} 缺陷）`,
        badge: `${selectedTools.length} 工具协同`,
        cls: "primary",
      },
      {
        title: "共同修复（Intersection）",
        val: interSet.size,
        sub: `占并集 ${pct(interSet.size, unionSet.size)}`,
        badge: "全部重叠",
        cls: "emerald",
      },
      ...selectedTools.slice(0, 2).map((t, i) => ({
        title: `仅 ${t.name} 独有`,
        val: exclusives[i].size,
        sub: `工具总数 ${toolSets[i].size} · 独有占比 ${pct(exclusives[i].size, toolSets[i].size)}`,
        badge: "Exclusive",
        cls: i === 0 ? "violet" : "amber",
      })),
    ];

    $("#cmp-kpi-grid").innerHTML = kpiItems
      .map(
        (k) => `<div class="kpi-card">
          <div class="kpi-label"><span>${esc(k.title)}</span><span class="kpi-pct ${k.cls}">${esc(k.badge)}</span></div>
          <div class="kpi-value">${k.val}</div>
          <div class="kpi-sub">${esc(k.sub)}</div>
        </div>`
      )
      .join("");

    // Chart 1: By Type (switchable: Dependency vs Function Scope)
    const tc = getThemeColors();
    const chType = getChart("chart-cmp-type");
    const isFuncDim = STATE.cmpTypeDim === "func";
    const typeCats = isFuncDim
      ? ["Type1 单点", "Type2 Single-Func", "Type2 Multi-Func"]
      : ["Type1 单点", "Type2 Independent", "Type2 Coupled"];
    const countByType = (set) => {
      let a = 0, b = 0, c = 0;
      set.forEach((bi) => {
        const bug = bundle.bugs[bi];
        if (bug.t === "Type1") a++;
        else if (isFuncDim) {
          if (bug.f === "sf") b++;
          else c++;
        } else {
          if (bug.d === "independent") b++;
          else c++;
        }
      });
      return [a, b, c];
    };

    chType.setOption(
      {
        tooltip: { trigger: "axis", axisPointer: { type: "shadow" }, backgroundColor: tc.tooltipBg, borderColor: tc.tooltipBorder, textStyle: { color: tc.text } },
        legend: { top: 0, textStyle: { color: tc.muted, fontSize: 11.5 } },
        grid: { left: 46, right: 16, top: 44, bottom: 28 },
        xAxis: { type: "category", data: typeCats, axisLine: { lineStyle: { color: tc.grid } }, axisLabel: { color: tc.text, fontWeight: 600 } },
        yAxis: { type: "value", splitLine: { lineStyle: { color: tc.grid, type: "dashed" } }, axisLabel: { color: tc.muted } },
        series: [
          ...selectedTools.map((t, i) => ({
            name: t.name,
            type: "bar",
            barMaxWidth: 26,
            itemStyle: { color: COMPARE_COLORS[i], borderRadius: [4, 4, 0, 0] },
            label: { show: true, position: "top", fontSize: 10.5, color: tc.muted },
            data: countByType(toolSets[i]),
          })),
          {
            name: "Union 并集",
            type: "bar",
            barMaxWidth: 26,
            itemStyle: { color: tc.slate, borderRadius: [4, 4, 0, 0] },
            label: { show: true, position: "top", fontSize: 10.5, color: tc.text, fontWeight: 600 },
            data: countByType(unionSet),
          },
        ],
      },
      true
    );

    // Chart 2: By Project (top 10 projects by union size)
    const projUnion = new Map();
    unionSet.forEach((bi) => {
      const p = bundle.bugs[bi].p;
      projUnion.set(p, (projUnion.get(p) || 0) + 1);
    });
    const topProjs = Array.from(projUnion.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map((x) => x[0]);

    const chProj = getChart("chart-cmp-proj");
    chProj.setOption(
      {
        tooltip: { trigger: "axis", axisPointer: { type: "shadow" }, backgroundColor: tc.tooltipBg, borderColor: tc.tooltipBorder, textStyle: { color: tc.text } },
        legend: { top: 0, textStyle: { color: tc.muted, fontSize: 11.5 } },
        grid: { left: 46, right: 16, top: 44, bottom: 52 },
        xAxis: {
          type: "category",
          data: topProjs,
          axisLine: { lineStyle: { color: tc.grid } },
          axisLabel: { color: tc.text, fontSize: 11, rotate: 28 },
        },
        yAxis: { type: "value", splitLine: { lineStyle: { color: tc.grid, type: "dashed" } }, axisLabel: { color: tc.muted } },
        series: selectedTools.map((t, i) => ({
          name: t.name,
          type: "bar",
          barMaxWidth: 20,
          itemStyle: { color: COMPARE_COLORS[i], borderRadius: [4, 4, 0, 0] },
          data: topProjs.map((pr) => Array.from(toolSets[i]).filter((bi) => bundle.bugs[bi].p === pr).length),
        })),
      },
      true
    );

    // Set Explorer Tabs
    const sets = [
      { id: "union", label: `并集 Union (${unionSet.size})`, indices: Array.from(unionSet) },
      { id: "inter", label: `共同修复 Intersection (${interSet.size})`, indices: Array.from(interSet) },
      ...selectedTools.map((t, i) => ({
        id: `ex-${i}`,
        label: `仅 ${t.name} 独有 (${exclusives[i].size})`,
        indices: Array.from(exclusives[i]),
      })),
    ];
    if (!sets.some((s) => s.id === STATE.cmpActiveSet)) STATE.cmpActiveSet = "union";

    $("#cmp-set-tabs").innerHTML = sets
      .map((s) => `<button class="set-tab ${s.id === STATE.cmpActiveSet ? "active" : ""}" data-sid="${s.id}">${esc(s.label)}</button>`)
      .join("");

    $$("#cmp-set-tabs .set-tab").forEach((btn) => {
      btn.addEventListener("click", () => {
        STATE.cmpActiveSet = btn.dataset.sid;
        renderCompare();
      });
    });

    const curSet = sets.find((s) => s.id === STATE.cmpActiveSet) || sets[0];
    const sortedBugObjs = curSet.indices
      .map((bi) => bundle.bugs[bi])
      .sort((a, b) => a.p.localeCompare(b.p) || Number(a.id.split("_")[1]) - Number(b.id.split("_")[1]));

    const cloud = $("#cmp-bug-cloud");
    if (sortedBugObjs.length === 0) {
      cloud.innerHTML = `<span class="muted">该集合暂无缺陷。</span>`;
    } else {
      cloud.innerHTML = sortedBugObjs
        .map((b) => {
          const cls = b.t === "Type1" ? "t1" : b.d === "independent" ? "ind" : "cpl";
          return `<button class="bug-chip ${cls}" data-bid="${esc(b.id)}" title="${b.t} · ${b.d}">${esc(b.id)}</button>`;
        })
        .join("");
      const cmpBugIds = sortedBugObjs.map((b) => b.id);
      $$("#cmp-bug-cloud .bug-chip").forEach((btn) => {
        btn.addEventListener("click", () => openBugDrawer(btn.dataset.bid, cmpBugIds));
      });
    }

    $("#cmp-copy-bugs").onclick = () => {
      const txt = sortedBugObjs.map((b) => b.id).join("\n");
      navigator.clipboard.writeText(txt).then(() => showToast(`已复制 ${sortedBugObjs.length} 个 Bug ID`));
    };
  }

  /* ========================================================================
     VIEW 5: COLLECTION LOG (CHANGELOG)
     ======================================================================== */
  function renderChangelog() {
    const dateEl = $("#log-latest-date");
    if (dateEl && DATA.generatedAt) dateEl.textContent = `最近更新：${DATA.generatedAt}`;
    const fmtCnt = (obj) => {
      if (!obj) return '<span class="muted">—</span>';
      return `<strong style="color:var(--emerald)">${obj.c}</strong> + ${obj.p} = ${obj.c + obj.p}`;
    };

    $("#src-added-tbody").innerHTML = DATA.supplementedWorks
      .map((w) => {
        const v1 = w.v1Pfl || w.v1Sfl;
        const v2 = w.v2Pfl || w.v2Sfl;
        const flTag = w.v1Sfl || w.v2Sfl ? '<span class="badge badge-ind">SFL/AutoFL</span>' : '<span class="badge badge-t1">PFL</span>';
        return `<tr>
          <td class="num">${w.year || "—"}</td>
          <td><span class="tool-name-cell">${esc(w.name)}</span><span class="tool-bib">${esc(w.bib || "")}</span></td>
          <td>
            <a href="${esc(w.paperUrl)}" target="_blank" rel="noopener"><strong>${esc(w.venue)}</strong></a>
            <div class="muted" style="max-width:300px">${esc(w.paperTitle)}</div>
          </td>
          <td>${flTag} ${labelModeBadge(w.labelMode)}<div class="muted" style="margin-top:3px">${esc(w.flDetail)}</div></td>
          <td class="num">${fmtCnt(v1)}</td>
          <td class="num">${fmtCnt(v2)}</td>
          <td>
            <a href="${esc(w.repoUrl)}" target="_blank" rel="noopener">${esc(w.repoUrl.replace(/^https?:\/\//, ""))}</a>
            <div class="muted" style="font-family:var(--font-mono);font-size:11px;max-width:290px;word-break:break-all">${esc(w.sourcePath)}</div>
          </td>
        </tr>`;
      })
      .join("");

    $("#src-excluded-tbody").innerHTML = DATA.auditedNotAdded
      .map(
        (x) => `<tr>
          <td><strong>${esc(x.name)}</strong></td>
          <td><a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.venue)} ↗</a></td>
          <td>${esc(x.reason)}</td>
        </tr>`
      )
      .join("");
  }

  /* ========================================================================
     UNIFIED GIT DIFF PARSER & RENDERER
     ======================================================================== */
  function parseUnifiedDiff(diffText) {
    const lines = diffText.replace(/\r\n/g, "\n").split("\n");
    const files = [];
    let curFile = null;
    let curHunk = null;
    let oldLn = 0;
    let newLn = 0;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (line.startsWith("diff --git ")) {
        const m = line.match(/^diff --git a\/(.+?) b\/(.+)$/);
        curFile = {
          path: m ? m[2] : line.slice(11),
          isNew: false,
          isDel: false,
          adds: 0,
          dels: 0,
          hunks: [],
        };
        files.push(curFile);
        curHunk = null;
        continue;
      }
      if (!curFile) continue;
      if (line.startsWith("new file mode")) {
        curFile.isNew = true;
        continue;
      }
      if (line.startsWith("deleted file mode")) {
        curFile.isDel = true;
        continue;
      }
      if (line.startsWith("--- ") || line.startsWith("+++ ")) {
        if (line === "--- /dev/null") curFile.isNew = true;
        if (line === "+++ /dev/null") curFile.isDel = true;
        continue;
      }
      if (line.startsWith("@@ ")) {
        const hm = line.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
        oldLn = hm ? Number(hm[1]) : 1;
        newLn = hm ? Number(hm[2]) : 1;
        curHunk = { header: line, lines: [] };
        curFile.hunks.push(curHunk);
        continue;
      }
      if (!curHunk) continue;
      if (line.startsWith("+")) {
        curFile.adds++;
        curHunk.lines.push({ type: "add", oldLn: "", newLn: newLn++, sign: "+", text: line.slice(1) });
      } else if (line.startsWith("-")) {
        curFile.dels++;
        curHunk.lines.push({ type: "del", oldLn: oldLn++, newLn: "", sign: "-", text: line.slice(1) });
      } else if (line.startsWith("\\")) {
        curHunk.lines.push({ type: "meta", oldLn: "", newLn: "", sign: "", text: line });
      } else if (line.startsWith(" ") || (line === "" && i < lines.length - 1)) {
        curHunk.lines.push({ type: "ctx", oldLn: oldLn++, newLn: newLn++, sign: " ", text: line.startsWith(" ") ? line.slice(1) : "" });
      }
    }
    return files;
  }

  function renderDiffHtml(diffText, mode) {
    if (mode === "raw") {
      return `<pre class="diff-raw">${esc(diffText)}</pre>`;
    }
    const files = parseUnifiedDiff(diffText);
    if (!files.length) {
      return `<pre class="diff-raw">${esc(diffText)}</pre>`;
    }
    return files
      .map((f) => {
        const badge = f.isNew
          ? '<span class="badge badge-cp">new file</span>'
          : f.isDel
          ? '<span class="badge badge-cpl">deleted</span>'
          : "";
        const rows = f.hunks
          .map((h) => {
            const hunkRow = `<tr class="diff-row-hunk"><td class="diff-ln">…</td><td class="diff-ln">…</td><td class="diff-sign"></td><td class="diff-code">${esc(h.header)}</td></tr>`;
            const codeRows = h.lines
              .map(
                (l) => `<tr class="diff-row-${l.type}"><td class="diff-ln">${l.oldLn}</td><td class="diff-ln">${l.newLn}</td><td class="diff-sign">${esc(l.sign)}</td><td class="diff-code">${esc(l.text)}</td></tr>`
              )
              .join("");
            return hunkRow + codeRows;
          })
          .join("");
        return `<div class="diff-file-card">
          <div class="diff-file-header">
            <span class="diff-file-path">
              <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>
              <span>${esc(f.path)}</span>
              ${badge}
            </span>
            <span><span class="diff-stat-add">+${f.adds}</span> <span class="diff-stat-del">-${f.dels}</span></span>
          </div>
          <div class="diff-table-wrap">
            <table class="diff-table"><tbody>${rows}</tbody></table>
          </div>
        </div>`;
      })
      .join("");
  }

  async function fetchHumanPatch(bugId) {
    if (PATCH_CACHE.has(bugId)) return PATCH_CACHE.get(bugId);
    const resp = await fetch(`data/d4j-human-patch/${encodeURIComponent(bugId)}.diff`);
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const text = await resp.text();
    PATCH_CACHE.set(bugId, text);
    return text;
  }

  function getAllBugIds() {
    return [
      ...DATA.sheets["d4jv1-pfl"].bugs.map((b) => b.id),
      ...DATA.sheets["d4jv2-pfl"].bugs.map((b) => b.id),
    ];
  }

  function populateQuickBugList() {
    const dl = $("#bug-id-list");
    if (!dl || !DATA) return;
    dl.innerHTML = getAllBugIds()
      .map((id) => `<option value="${esc(id)}"></option>`)
      .join("");
  }

  function resolveBugIdInput(raw) {
    const clean = String(raw || "").trim().replace(/-/g, "_").toLowerCase();
    if (!clean) return null;
    const all = getAllBugIds();
    return all.find((id) => id.toLowerCase() === clean) || null;
  }

  /* ========================================================================
     DETAIL DRAWER (BUG DETAIL + PATCH VIEWER & TOOL DETAIL)
     ======================================================================== */
  function openDrawer(kicker, title, html, opts = {}) {
    $("#drawer-kicker").textContent = kicker;
    $("#drawer-title").textContent = title;
    $("#drawer-body").innerHTML = html;
    $("#detail-drawer").classList.toggle("drawer-wide", Boolean(opts.wide));
    const showNav = Boolean(opts.showNav && DRAWER_NAV.list.length > 1);
    $("#drawer-prev").style.display = showNav ? "inline-flex" : "none";
    $("#drawer-next").style.display = showNav ? "inline-flex" : "none";
    if (showNav) {
      $("#drawer-prev").disabled = DRAWER_NAV.idx <= 0;
      $("#drawer-next").disabled = DRAWER_NAV.idx >= DRAWER_NAV.list.length - 1;
    }
    $("#drawer-backdrop").classList.add("open");
    $("#detail-drawer").classList.add("open");
    $("#detail-drawer").setAttribute("aria-hidden", "false");
    $("#drawer-body").scrollTop = 0;
  }

  function closeDrawer() {
    $("#drawer-backdrop").classList.remove("open");
    $("#detail-drawer").classList.remove("open");
    $("#detail-drawer").setAttribute("aria-hidden", "true");
  }

  function openBugDrawer(bugId, navList = null) {
    let version = "v1.2";
    let pflKey = "d4jv1-pfl";
    let sflKey = "d4jv1-sfl";
    let idx = DATA.sheets["d4jv1-pfl"].bugs.findIndex((b) => b.id === bugId);
    if (idx === -1) {
      version = "v2.0";
      pflKey = "d4jv2-pfl";
      sflKey = "d4jv2-sfl";
      idx = DATA.sheets["d4jv2-pfl"].bugs.findIndex((b) => b.id === bugId);
    }
    if (idx === -1) return;

    // Update sequential navigation list
    if (Array.isArray(navList) && navList.length > 0) {
      DRAWER_NAV.list = navList;
      DRAWER_NAV.idx = navList.indexOf(bugId);
    } else if (!DRAWER_NAV.list.includes(bugId)) {
      DRAWER_NAV.list = getAllBugIds();
      DRAWER_NAV.idx = DRAWER_NAV.list.indexOf(bugId);
    } else {
      DRAWER_NAV.idx = DRAWER_NAV.list.indexOf(bugId);
    }

    const bug = DATA.sheets[pflKey].bugs[idx];
    const collect = (sk) => {
      const corr = [];
      const plau = [];
      DATA.sheets[sk].tools.forEach((t) => {
        if (t.c.includes(idx)) corr.push(t);
        else if (t.p.includes(idx)) plau.push(t);
      });
      corr.sort((a, b) => b.year - a.year || a.name.localeCompare(b.name));
      plau.sort((a, b) => b.year - a.year || a.name.localeCompare(b.name));
      return { corr, plau };
    };

    const pfl = collect(pflKey);
    const sfl = collect(sflKey);
    const firstPflYr = pfl.corr.length ? Math.min(...pfl.corr.map((t) => t.year)) : null;
    const firstSflYr = sfl.corr.length ? Math.min(...sfl.corr.map((t) => t.year)) : null;
    const pm = DATA.patchMeta && DATA.patchMeta[bug.id];

    const renderStatusCard = (title, sk, res, firstYr) => {
      const pill = res.corr.length
        ? `<span class="status-pill fixed">✓ 已正确修复 (${res.corr.length} 工具 · 首次 ${firstYr})</span>`
        : res.plau.length
        ? `<span class="status-pill plau">△ 仅 Plausible (${res.plau.length} 工具)</span>`
        : `<span class="status-pill unsolved">✕ 尚无工具修复</span>`;
      const corrHtml = res.corr.length
        ? `<div class="tag-list">${res.corr
            .map((t) => `<span class="tool-tag c clickable" data-sk="${sk}" data-tname="${esc(t.name)}" data-tbib="${esc(t.bib)}" title="点击查看工具详情">${esc(t.name)} (${t.year})${t.isNew ? " ★" : ""}</span>`)
            .join("")}</div>`
        : `<p class="muted" style="margin:0">无 Correct 标注修复工具</p>`;
      const plauHtml = res.plau.length
        ? `<div class="status-subhead">仅 Plausible（${res.plau.length}）</div><div class="tag-list">${res.plau
            .map((t) => `<span class="tool-tag p clickable" data-sk="${sk}" data-tname="${esc(t.name)}" data-tbib="${esc(t.bib)}" title="点击查看工具详情">${esc(t.name)} (${t.year})</span>`)
            .join("")}</div>`
        : "";
      return `<div class="status-card">
        <div class="status-card-head">
          <span class="status-card-title">${title}</span>
          ${pill}
        </div>
        <div class="status-subhead">Correct 修复（${res.corr.length}）</div>
        ${corrHtml}
        ${plauHtml}
      </div>`;
    };

    const pmBadges = pm
      ? `<span class="badge badge-depr">${pm[0]} 文件 · ${pm[1]} Hunk</span>
         <span class="badge badge-cp">+${pm[2]}</span>
         <span class="badge badge-cpl">-${pm[3]}</span>`
      : "";

    const patchSectionHtml = bug.dep
      ? `<div class="drawer-section">
          <h3>开发者标准补丁 (Human Patch)</h3>
          <div class="patch-empty-note">该缺陷（<code>${esc(bug.id)}</code>）在 Defects4J v2.0 中已被官方废弃（Deprecated），不计入 835 个活跃基准缺陷，无对应活跃开发者补丁。</div>
        </div>`
      : `<div class="drawer-section">
          <div class="diff-section-header">
            <h3 style="margin:0">开发者标准补丁 (Human Patch · Git Diff)</h3>
            <div class="diff-toolbar-right">
              <div class="segmented" id="diff-mode-seg">
                <button class="seg-btn ${DRAWER_NAV.diffMode === "rendered" ? "active" : ""}" data-val="rendered">渲染视图</button>
                <button class="seg-btn ${DRAWER_NAV.diffMode === "raw" ? "active" : ""}" data-val="raw">原始 Diff</button>
              </div>
              <button class="btn btn-outline btn-sm" id="drawer-copy-diff" disabled>复制 Diff</button>
              <a class="btn btn-outline btn-sm" href="data/d4j-human-patch/${encodeURIComponent(bug.id)}.diff" download="${esc(bug.id)}.diff">下载 .diff</a>
            </div>
          </div>
          <div id="drawer-diff-container">
            <div class="patch-empty-note">正在加载 <code>data/d4j-human-patch/${esc(bug.id)}.diff</code>…</div>
          </div>
        </div>`;

    openDrawer(
      `Defects4J ${version} · ${bug.p}`,
      bug.id,
      `
      <div class="drawer-section" style="margin-bottom:14px">
        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
          ${bugTypeBadge(bug)}
          ${funcScopeBadge(bug)}
          ${pmBadges}
        </div>
      </div>
      <div class="repair-status-grid">
        ${renderStatusCard("PFL（完美定位）", pflKey, pfl, firstPflYr)}
        ${renderStatusCard("SFL / AutoFL（自动定位）", sflKey, sfl, firstSflYr)}
      </div>
      ${patchSectionHtml}
      `,
      { wide: true, showNav: true }
    );

    // Click any tool tag inside Bug Drawer -> jump to Tool Detail Drawer
    $$("#drawer-body .tool-tag.clickable").forEach((el) => {
      el.addEventListener("click", () => {
        const bundle = getDatasetBundle(el.dataset.sk);
        const match = bundle.tools.find((x) => x.name === el.dataset.tname && x.bib === el.dataset.tbib);
        if (match) openToolDrawer(match, bundle);
      });
    });

    if (!bug.dep) {
      const targetId = bug.id;
      fetchHumanPatch(targetId)
        .then((diffText) => {
          // Guard against user quickly switching to another bug while fetching
          if ($("#drawer-title").textContent !== targetId) return;
          const container = $("#drawer-diff-container");
          const copyBtn = $("#drawer-copy-diff");
          if (!container) return;
          container.innerHTML = renderDiffHtml(diffText, DRAWER_NAV.diffMode);
          if (copyBtn) {
            copyBtn.disabled = false;
            copyBtn.onclick = () => {
              navigator.clipboard.writeText(diffText).then(() => showToast(`已复制 ${targetId}.diff`));
            };
          }
          const seg = $("#diff-mode-seg");
          if (seg) {
            seg.querySelectorAll(".seg-btn").forEach((btn) => {
              btn.addEventListener("click", () => {
                seg.querySelectorAll(".seg-btn").forEach((b) => b.classList.remove("active"));
                btn.classList.add("active");
                DRAWER_NAV.diffMode = btn.dataset.val;
                container.innerHTML = renderDiffHtml(diffText, DRAWER_NAV.diffMode);
              });
            });
          }
        })
        .catch((err) => {
          const container = $("#drawer-diff-container");
          if (container) {
            container.innerHTML = `<div class="patch-empty-note" style="color:var(--rose)">未能加载补丁文件：${esc(err.message)}</div>`;
          }
        });
    }
  }

  function openToolDrawer(tool, bundle) {
    // Per-project breakdown
    const projCounts = new Map();
    tool.c.forEach((bi) => {
      const p = bundle.bugs[bi].p;
      projCounts.set(p, (projCounts.get(p) || 0) + 1);
    });
    const projRows = Array.from(projCounts.entries()).sort((a, b) => b[1] - a[1]);
    const uniqBugs = tool.uniq.map((bi) => bundle.bugs[bi]);

    const metaHtml = tool.meta
      ? `<div class="drawer-section">
          <h3>论文与开源仓库</h3>
          <p style="margin:0 0 6px"><strong>${esc(tool.meta.paperTitle || tool.name)}</strong>${tool.meta.venue ? ` <span class="muted">(${esc(tool.meta.venue)})</span>` : ""}</p>
          ${tool.meta.flDetail || tool.meta.sourcePath ? `<p class="muted" style="margin:0 0 8px">${tool.meta.flDetail ? `FL 设定：${esc(tool.meta.flDetail)}<br>` : ""}${tool.meta.sourcePath ? `数据路径：<code>${esc(tool.meta.sourcePath)}</code>` : ""}</p>` : ""}
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
            ${tool.meta.paperUrl ? `<a class="btn btn-outline btn-sm" href="${esc(tool.meta.paperUrl)}" target="_blank" rel="noopener">查看论文 ↗</a>` : ""}
            ${tool.meta.repoUrl ? `<a class="btn btn-outline btn-sm" href="${esc(tool.meta.repoUrl)}" target="_blank" rel="noopener">开源仓库 ↗</a>` : `<span class="muted">仓库：-</span>`}
          </div>
        </div>`
      : "";

    openDrawer(
      `${bundle.setting.toUpperCase()} · ${tool.year} · ${tool.bib || "N/A"}`,
      tool.name,
      `
      <div class="drawer-section">
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px">
          ${labelModeBadge(tool.labelMode)}
          ${tool.isNew ? '<span class="badge-new">2024–2026 新增</span>' : ""}
        </div>
        <div class="mini-stats-row" style="margin-top:6px;border-top:none;padding-top:0">
          <div class="mini-stat"><div>Correct 修复</div><strong>${tool.c.length}</strong> <span class="muted">(T1: ${tool.t1} / T2: ${tool.t2})</span></div>
          <div class="mini-stat"><div>总 Plausible</div><strong>${tool.totalPlausible}</strong> <span class="muted">(仅 Plau: ${tool.p.length})</span></div>
          <div class="mini-stat"><div>多点 Ind / Cpl</div><strong>${tool.ind} / ${tool.cpl}</strong> <span class="muted">· SF/MF: ${tool.t2sf}/${tool.t2mf}</span></div>
          <div class="mini-stat"><div>独有正确修复 (Unique)</div><strong>${tool.uniq.length}</strong></div>
        </div>
      </div>
      ${metaHtml}
      <div class="drawer-section">
        <h3>独有正确修复列表 (${uniqBugs.length}) ${uniqBugs.length ? '<button class="btn btn-ghost btn-sm" id="drawer-copy-uniq">复制</button>' : ""}</h3>
        ${
          uniqBugs.length
            ? `<div class="bug-chip-cloud">${uniqBugs
                .map((b) => `<button class="bug-chip ${b.t === "Type1" ? "t1" : b.d === "independent" ? "ind" : "cpl"}" data-bid="${esc(b.id)}">${esc(b.id)}</button>`)
                .join("")}</div>`
            : '<p class="muted">当前数据集范围内无该工具独有修复的缺陷。</p>'
        }
      </div>
      <div class="drawer-section">
        <h3>各项目 Correct 分布</h3>
        ${
          projRows.length
            ? `<div class="tag-list">${projRows.map(([p, n]) => `<span class="tool-tag c">${esc(p)}: ${n}</span>`).join("")}</div>`
            : '<p class="muted">无 Correct 标注缺陷（可能为 plausible only）。</p>'
        }
      </div>
      `
    );

    const copyBtn = $("#drawer-copy-uniq");
    if (copyBtn) {
      copyBtn.addEventListener("click", () => {
        navigator.clipboard.writeText(uniqBugs.map((b) => b.id).join("\n")).then(() => showToast(`已复制 ${uniqBugs.length} 个独有 Bug ID`));
      });
    }
    const uniqBugIds = uniqBugs.map((b) => b.id);
    $$("#drawer-body .bug-chip").forEach((btn) => {
      btn.addEventListener("click", () => openBugDrawer(btn.dataset.bid, uniqBugIds));
    });
  }

  /* ========================================================================
     NAVIGATION, ROUTING, THEME & EVENT WIRING
     ======================================================================== */
  async function ensureBenchmarkData(benchId) {
    if (BENCH_DATA_CACHE.has(benchId)) {
      DATA = BENCH_DATA_CACHE.get(benchId);
      return DATA;
    }
    const bench = (BENCHMARKS?.benchmarks || []).find((b) => b.id === benchId);
    if (!bench) throw new Error(`Unknown benchmark: ${benchId}`);
    $("#loading-state").style.display = "flex";
    const resp = await fetch(`${bench.dataUrl}?v=${DATA_VERSION}`, { cache: "no-cache" });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const json = await resp.json();
    BENCH_DATA_CACHE.set(benchId, json);
    DATA = json;
    populateQuickBugList();
    $("#loading-state").style.display = "none";
    return DATA;
  }

  function syncTopbarContext() {
    const inBench = Boolean(STATE.benchmark);
    $("#bench-breadcrumb").style.display = inBench ? "inline-flex" : "none";
    $("#nav-home").style.display = inBench ? "none" : "flex";
    $("#nav-benchmark").style.display = inBench ? "flex" : "none";
    $("#bench-actions").style.display = inBench ? "inline-flex" : "none";
    if (inBench) {
      const bench = (BENCHMARKS?.benchmarks || []).find((b) => b.id === STATE.benchmark);
      $("#crumb-bench-name").textContent = bench ? bench.name : STATE.benchmark;
      if (bench && bench.excelUrl) $("#bench-excel-link").setAttribute("href", bench.excelUrl);
      document.title = `${bench ? bench.name : STATE.benchmark} · APR Statistics`;
    } else {
      document.title = "APR Statistics · 自动程序修复基准评测统计平台";
    }
  }

  async function navigate(benchId, view, pushHash = true) {
    closeDrawer();
    if (!benchId || view === "home") {
      STATE.benchmark = null;
      STATE.view = "home";
      if (pushHash && location.hash !== "#home" && location.hash !== "") {
        location.hash = "#home";
      }
      syncTopbarContext();
      $$(".view-section").forEach((sec) => {
        const show = sec.id === "view-home";
        sec.style.display = show ? "block" : "none";
        sec.classList.toggle("active", show);
      });
      renderPortalHome();
      window.scrollTo({ top: 0, behavior: "instant" });
      return;
    }

    const validViews = ["overview", "leaderboard", "matrix", "compare", "changelog"];
    const targetView = validViews.includes(view) ? view : "overview";
    STATE.benchmark = benchId;
    STATE.view = targetView;

    const desiredHash = `#${benchId}/${targetView}`;
    if (pushHash && location.hash !== desiredHash) {
      location.hash = desiredHash;
    }
    syncTopbarContext();

    try {
      await ensureBenchmarkData(benchId);
    } catch (err) {
      $("#loading-state").style.display = "flex";
      $("#loading-state").innerHTML = `<p style="color:var(--rose)">数据加载失败：${esc(err.message)}</p>`;
      return;
    }

    $$("#nav-benchmark .nav-tab").forEach((b) => {
      const active = b.dataset.view === targetView;
      b.classList.toggle("active", active);
      b.setAttribute("aria-selected", String(active));
    });
    $$(".view-section").forEach((sec) => {
      const show = sec.id === `view-${targetView}`;
      sec.style.display = show ? "block" : "none";
      sec.classList.toggle("active", show);
    });

    if (targetView === "overview") renderOverview();
    else if (targetView === "leaderboard") renderLeaderboard();
    else if (targetView === "matrix") renderMatrix();
    else if (targetView === "compare") renderCompare();
    else if (targetView === "changelog") renderChangelog();

    setTimeout(resizeAllCharts, 20);
  }

  function switchView(view) {
    navigate(STATE.benchmark || "defects4j", view, true);
  }

  function parseRouteFromHash() {
    const raw = (location.hash || "").replace(/^#/, "").trim();
    if (!raw || raw === "home") return { bench: null, view: "home" };
    if (raw.includes("/")) {
      const [bench, sub] = raw.split("/");
      const mapped = sub === "sources" ? "changelog" : sub;
      return { bench, view: mapped || "overview" };
    }
    // Check if hash matches a registered benchmark ID directly (e.g. #defects4j)
    if ((BENCHMARKS?.benchmarks || []).some((b) => b.id === raw)) {
      return { bench: raw, view: "overview" };
    }
    // Backwards compatibility for legacy hashes (#overview, #matrix, #leaderboard, #compare, #changelog, #sources)
    const legacy = raw === "sources" ? "changelog" : raw;
    if (["overview", "leaderboard", "matrix", "compare", "changelog"].includes(legacy)) {
      return { bench: "defects4j", view: legacy };
    }
    return { bench: null, view: "home" };
  }

  function applyTheme(theme) {
    STATE.theme = theme;
    document.documentElement.setAttribute("data-theme", theme);
    localStorage.setItem("apr-theme", theme);
    $("#theme-icon-sun").style.display = theme === "light" ? "block" : "none";
    $("#theme-icon-moon").style.display = theme === "dark" ? "block" : "none";
    if (STATE.benchmark && DATA) navigate(STATE.benchmark, STATE.view, false);
  }

  function bindSegmented(containerId, stateKey, onChange) {
    const el = document.getElementById(containerId);
    if (!el) return;
    el.querySelectorAll(".seg-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        el.querySelectorAll(".seg-btn").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        STATE[stateKey] = btn.dataset.val;
        onChange();
      });
    });
  }

  function wireEvents() {
    $$("#nav-benchmark .nav-tab").forEach((b) => b.addEventListener("click", () => switchView(b.dataset.view)));
    $("#brand-home").addEventListener("click", () => navigate(null, "home"));
    $("#crumb-back-home").addEventListener("click", () => navigate(null, "home"));
    $("#theme-toggle").addEventListener("click", () => applyTheme(STATE.theme === "light" ? "dark" : "light"));
    window.addEventListener("hashchange", () => {
      if (!BENCHMARKS) return;
      const r = parseRouteFromHash();
      navigate(r.bench, r.view, false);
    });

    // Overview segmented controls
    bindSegmented("trend-setting-seg", "trendSetting", renderYearlyTrendChart);
    bindSegmented("trend-scope-seg", "trendScope", renderYearlyTrendChart);
    bindSegmented("trend-metric-seg", "trendMetric", renderYearlyTrendChart);
    bindSegmented("multi-dim-seg", "multiDim", renderMultiHunkChart);
    bindSegmented("diff-setting-seg", "diffSetting", renderDifficultyChart);
    bindSegmented("proj-sort-seg", "projSort", renderProjectsChart);
    bindSegmented("cmp-type-dim-seg", "cmpTypeDim", renderCompare);

    // Leaderboard controls
    $("#lb-dataset").addEventListener("change", (e) => { STATE.lbDataset = e.target.value; renderLeaderboard(); });
    $("#lb-sort").addEventListener("change", (e) => { STATE.lbSort = e.target.value; renderLeaderboard(); });
    $("#lb-filter").addEventListener("change", (e) => { STATE.lbFilter = e.target.value; renderLeaderboard(); });
    $("#lb-search").addEventListener("input", (e) => { STATE.lbSearch = e.target.value; renderLeaderboard(); });

    // Matrix controls
    $("#mx-sheet").addEventListener("change", (e) => { STATE.mxSheet = e.target.value; STATE.mxProject = "all"; renderMatrix(); });
    $("#mx-project").addEventListener("change", (e) => { STATE.mxProject = e.target.value; renderMatrix(); });
    $("#mx-hunk").addEventListener("change", (e) => { STATE.mxHunk = e.target.value; renderMatrix(); });
    $("#mx-dep").addEventListener("change", (e) => { STATE.mxDep = e.target.value; renderMatrix(); });
    $("#mx-func").addEventListener("change", (e) => { STATE.mxFunc = e.target.value; renderMatrix(); });
    $("#mx-status").addEventListener("change", (e) => { STATE.mxStatus = e.target.value; renderMatrix(); });
    $("#mx-tool-scope").addEventListener("change", (e) => { STATE.mxToolScope = e.target.value; renderMatrix(); });
    $("#mx-bug-search").addEventListener("input", (e) => { STATE.mxBugSearch = e.target.value; renderMatrix(); });
    $("#mx-tool-search").addEventListener("input", (e) => { STATE.mxToolSearch = e.target.value; renderMatrix(); });
    $("#mx-reset-btn").addEventListener("click", () => {
      STATE.mxProject = "all";
      STATE.mxHunk = "all";
      STATE.mxDep = "all";
      STATE.mxFunc = "all";
      STATE.mxStatus = "all";
      STATE.mxToolScope = "recent";
      STATE.mxBugSearch = "";
      STATE.mxToolSearch = "";
      syncMatrixInputs();
      renderMatrix();
    });
    $("#mx-export-csv").addEventListener("click", exportMatrixCSV);

    // Compare controls
    $("#cmp-dataset").addEventListener("change", (e) => {
      STATE.cmpDataset = e.target.value;
      STATE.cmpSelected = [];
      renderCompare();
    });
    $("#cmp-label").addEventListener("change", (e) => { STATE.cmpLabel = e.target.value; renderCompare(); });
    $("#cmp-add-tool").addEventListener("change", (e) => {
      const k = e.target.value;
      if (k && !STATE.cmpSelected.includes(k) && STATE.cmpSelected.length < 4) {
        STATE.cmpSelected.push(k);
        renderCompare();
      }
      e.target.value = "";
    });

    // Quick Bug Lookup in topbar
    const qbi = $("#quick-bug-input");
    if (qbi) {
      const tryJump = () => {
        const bid = resolveBugIdInput(qbi.value);
        if (bid) {
          openBugDrawer(bid, getAllBugIds());
          qbi.value = "";
          qbi.blur();
          return true;
        }
        return false;
      };
      qbi.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          if (!tryJump() && qbi.value.trim()) {
            showToast(`未找到缺陷 "${qbi.value.trim()}"（示例：Chart_1、Closure_14）`);
          }
        }
      });
      qbi.addEventListener("change", tryJump);
    }

    // Drawer close & sequential navigation
    $("#drawer-prev").addEventListener("click", () => {
      if (DRAWER_NAV.idx > 0) openBugDrawer(DRAWER_NAV.list[DRAWER_NAV.idx - 1], DRAWER_NAV.list);
    });
    $("#drawer-next").addEventListener("click", () => {
      if (DRAWER_NAV.idx >= 0 && DRAWER_NAV.idx < DRAWER_NAV.list.length - 1) {
        openBugDrawer(DRAWER_NAV.list[DRAWER_NAV.idx + 1], DRAWER_NAV.list);
      }
    });
    $("#drawer-close").addEventListener("click", closeDrawer);
    $("#drawer-backdrop").addEventListener("click", closeDrawer);
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") closeDrawer();
      const drawerOpen = $("#detail-drawer").classList.contains("open") && $("#detail-drawer").classList.contains("drawer-wide");
      const inInput = ["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName);
      if (drawerOpen && !inInput) {
        if (e.key === "ArrowLeft" && DRAWER_NAV.idx > 0) {
          openBugDrawer(DRAWER_NAV.list[DRAWER_NAV.idx - 1], DRAWER_NAV.list);
        } else if (e.key === "ArrowRight" && DRAWER_NAV.idx >= 0 && DRAWER_NAV.idx < DRAWER_NAV.list.length - 1) {
          openBugDrawer(DRAWER_NAV.list[DRAWER_NAV.idx + 1], DRAWER_NAV.list);
        }
      }
    });

    window.addEventListener("resize", () => {
      clearTimeout(resizeAllCharts._t);
      resizeAllCharts._t = setTimeout(resizeAllCharts, 120);
    });
  }

  /* -------------------- Bootstrap -------------------- */
  let BOOTED = false;
  async function boot() {
    if (BOOTED) return;
    BOOTED = true;
    applyTheme(STATE.theme);
    wireEvents();
    try {
      const resp = await fetch(`data/benchmarks.json?v=${DATA_VERSION}`, { cache: "no-cache" });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      BENCHMARKS = await resp.json();
      $("#loading-state").style.display = "none";
      const route = parseRouteFromHash();
      await navigate(route.bench, route.view, false);
    } catch (err) {
      $("#loading-state").innerHTML = `<p style="color:var(--rose)">数据加载失败：${esc(err.message)}<br><small>若在本地直接双击打开，请通过本地 HTTP 服务访问（如 <code>python3 -m http.server</code>）。</small></p>`;
    }
  }

  document.addEventListener("DOMContentLoaded", boot);
})();
