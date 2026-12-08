/**
 * charts.js — D3.js v7 charts for the IKEA Saudi Arabia furniture catalog.
 *
 *  Chart 1 (bar):
 *    • "All Categories" -> average price (SAR) or item count per category,
 *      sorted, with "Chairs" in the accent color.
 *    • Single category  -> top 12 items in that category by price (SAR).
 *  Chart 2 (scatter): height (cm) vs. price (SAR), colored by other_colors.
 *
 * Filters (category, other_colors) drive both charts and the table view.
 * Colors are CSS custom properties, so light/dark themes swap automatically.
 */
(function () {
  "use strict";

  /* ---------------- State ---------------- */
  const ALL = "All Categories";
  const state = {
    records: [],
    category: "Chairs",   // default: matches the 3D chair viewer
    colors: "All",        // other_colors filter: All | Yes | No
    metric: "avg",        // bar metric in All-categories mode
    logPrice: false,
    hiddenSeries: new Set(), // legend toggles in the scatter
  };

  // Series identity for other_colors — fixed order, never re-assigned by rank.
  const SERIES = [
    { key: "Yes", label: "Other colors available", color: "var(--series-1)" },
    { key: "No", label: "Single color only", color: "var(--series-2)" },
  ];
  const seriesColor = (k) => SERIES.find((s) => s.key === k).color;

  const fmtSAR = (v) => `${d3.format(",.0f")(v)} SAR`;
  const fmtInt = d3.format(",");
  const DURATION = 650;

  /* ---------------- DOM ---------------- */
  const el = {
    category: document.getElementById("filter-category"),
    colors: document.getElementById("filter-colors"),
    metric: document.getElementById("bar-metric"),
    metricField: document.getElementById("metric-field"),
    log: document.getElementById("log-price"),
    summary: document.getElementById("filter-summary"),
    barTitle: document.getElementById("bar-title"),
    barSub: document.getElementById("bar-sub"),
    bar: document.getElementById("bar-chart"),
    scatterSub: document.getElementById("scatter-sub"),
    scatter: document.getElementById("scatter-chart"),
    legend: document.getElementById("scatter-legend"),
    tooltip: document.getElementById("tooltip"),
    tableBody: document.querySelector("#data-table tbody"),
    ikeaMeta: document.getElementById("ikea-meta"),
    ikeaTitle: document.getElementById("ikea-title"),
  };

  /* ---------------- Helpers ---------------- */

  /** Short product description derived from the IKEA URL slug,
   *  e.g. ".../stig-bar-stool-with-backrest-black-80155205/" -> "bar stool with backrest black". */
  function describe(d) {
    const slug = (d.link || "").split("/").filter(Boolean).pop() || "";
    const words = slug.split("-").filter((w) => w && !/^s?\d+$/.test(w));
    const nameParts = d.name.toLowerCase().split(/\s+/);
    while (words.length && nameParts.includes(words[0])) words.shift();
    return words.join(" ");
  }

  function truncate(s, n) { return s.length > n ? s.slice(0, n - 1) + "…" : s; }

  function filtered() {
    return state.records.filter((d) =>
      (state.category === ALL || d.category === state.category) &&
      (state.colors === "All" || d.other_colors === state.colors));
  }

  function escapeHTML(s) {
    return String(s).replace(/[&<>"']/g, (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  /** Horizontal bar path with 4px rounded data-end, square at the baseline. */
  function hBarPath(x0, y, w, h, r = 4) {
    r = Math.max(0, Math.min(r, w, h / 2));
    return `M${x0},${y}H${x0 + w - r}Q${x0 + w},${y} ${x0 + w},${y + r}` +
      `V${y + h - r}Q${x0 + w},${y + h} ${x0 + w - r},${y + h}H${x0}Z`;
  }

  /* ---------------- Tooltip ---------------- */
  function showTip(html, event) {
    const t = el.tooltip;
    t.innerHTML = html;
    t.hidden = false;
    const pad = 14, { innerWidth: W, innerHeight: H } = window;
    const r = t.getBoundingClientRect();
    let x = event.clientX + pad, y = event.clientY + pad;
    if (x + r.width > W - 8) x = event.clientX - r.width - pad;
    if (y + r.height > H - 8) y = event.clientY - r.height - pad;
    t.style.left = `${Math.max(8, x)}px`;
    t.style.top = `${Math.max(8, y)}px`;
  }
  function hideTip() { el.tooltip.hidden = true; }

  function itemTooltip(d) {
    return `
      <div class="tt-title"><span class="swatch" style="background:${seriesColor(d.other_colors)}"></span>${escapeHTML(d.name)}</div>
      <div class="muted" style="margin-bottom:6px">${escapeHTML(describe(d))}</div>
      <div class="tt-row">Category <b>${escapeHTML(d.category)}</b></div>
      <div class="tt-row">Price <b>${fmtSAR(d.price)}</b></div>
      <div class="tt-row">W × D × H <b>${d.width} × ${d.depth} × ${d.height} cm</b></div>
      <div class="tt-row">Other colors <b>${d.other_colors}</b></div>
      <div class="tt-row">Discounted <b>${d.has_discount}</b></div>
      <div class="tt-row">Designer <b>${escapeHTML(truncate(d.designer, 28))}</b></div>`;
  }

  /* ======================================================================
     Chart 1 — Bar chart
     ====================================================================== */
  const bar = (function () {
    const svg = d3.select(el.bar).append("svg");
    const g = svg.append("g");
    const gridG = g.append("g").attr("class", "grid");
    const barsG = g.append("g");
    const namesG = g.append("g");
    const xAxisG = g.append("g").attr("class", "axis");
    const xLabel = g.append("text").attr("class", "axis-label").attr("text-anchor", "middle");
    const yLabel = g.append("text").attr("class", "axis-label").attr("text-anchor", "middle");
    const empty = g.append("text").attr("class", "empty").attr("text-anchor", "middle");

    function render(rows) {
      const width = el.bar.clientWidth || 600;
      const isAll = state.category === ALL;

      // Build the bar data for the current mode.
      let data, valueOf, xTitle, labelFmt;
      if (isAll) {
        data = d3.rollups(rows, (v) => ({ avg: d3.mean(v, (d) => d.price), count: v.length }), (d) => d.category)
          .map(([category, s]) => ({ key: category, label: category, ...s, accent: category === "Chairs" }));
        valueOf = state.metric === "avg" ? (d) => d.avg : (d) => d.count;
        xTitle = state.metric === "avg" ? "Average price (SAR)" : "Number of items";
        labelFmt = state.metric === "avg" ? (v) => d3.format(",.0f")(v) : fmtInt;
        data.sort((a, b) => d3.descending(valueOf(a), valueOf(b)));
        el.barTitle.textContent = state.metric === "avg"
          ? "Average price by furniture category" : "Item count by furniture category";
        el.barSub.textContent = "Chairs highlighted in orange · hover a bar for details";
      } else {
        data = rows.slice().sort((a, b) => d3.descending(a.price, b.price)).slice(0, 12)
          .map((d) => ({ key: d.item_id, label: `${d.name} · ${describe(d)}`, item: d, accent: false }));
        valueOf = (d) => d.item.price;
        xTitle = "Price (SAR)";
        labelFmt = (v) => d3.format(",.0f")(v);
        el.barTitle.textContent = `Top ${data.length} ${state.category.toLowerCase()} by price`;
        el.barSub.textContent = "Most expensive items in the filtered set · hover for dimensions";
      }

      const rowH = isAll ? 24 : 28;
      const nameW = Math.min(width < 520 ? 130 : 210, width * 0.42);
      const m = { top: 28, right: 56, bottom: 48, left: nameW + 8 };
      const innerW = Math.max(120, width - m.left - m.right);
      const innerH = Math.max(rowH * Math.max(data.length, 4), 120);
      const height = innerH + m.top + m.bottom;
      svg.attr("viewBox", `0 0 ${width} ${height}`).attr("height", height);
      g.attr("transform", `translate(${m.left},${m.top})`);

      const x = d3.scaleLinear().domain([0, d3.max(data, valueOf) || 1]).nice().range([0, innerW]);
      const y = d3.scaleBand().domain(data.map((d) => d.key)).range([0, innerH]).paddingInner(0.25);
      const t = svg.transition().duration(DURATION).ease(d3.easeCubicOut);

      // Recessive vertical gridlines + x axis
      gridG.transition(t).call(d3.axisBottom(x).ticks(width < 520 ? 4 : 6).tickSize(innerH).tickFormat(""));
      xAxisG.attr("transform", `translate(0,${innerH})`).transition(t)
        .call(d3.axisBottom(x).ticks(width < 520 ? 4 : 6).tickFormat(d3.format("~s")).tickSizeOuter(0));
      xLabel.attr("x", innerW / 2).attr("y", innerH + 38).text(xTitle);
      // Y-axis title sits above the name column (horizontal, so it never collides).
      yLabel.attr("text-anchor", "start").attr("x", -nameW).attr("y", -12)
        .text(isAll ? "Furniture category" : "Item (name · description)");
      empty.attr("x", innerW / 2).attr("y", innerH / 2).text(data.length ? "" : "No items match these filters");

      // One group per bar: shape, value label, and an oversized hit target.
      const fill = (d) => (d.accent ? "var(--series-2)" : isAll ? "var(--bar-muted)" : "var(--series-1)");
      const groups = barsG.selectAll("g.bar").data(data, (d) => d.key).join(
        (enter) => {
          const ge = enter.append("g").attr("class", "bar")
            .attr("transform", (d) => `translate(0,${y(d.key)})`).style("opacity", 0);
          ge.append("path").attr("class", "shape").attr("d", hBarPath(0, 0, 0, y.bandwidth()));
          ge.append("text").attr("class", "bar-label").attr("dy", "0.35em");
          ge.append("rect").attr("class", "hit");
          return ge;
        },
        (update) => update,
        (exit) => exit.transition(t).style("opacity", 0).remove()
      );
      groups.transition(t).style("opacity", 1).attr("transform", (d) => `translate(0,${y(d.key)})`);
      groups.select("path.shape").style("fill", fill)
        .transition(t).attr("d", (d) => hBarPath(0, 0, x(valueOf(d)), y.bandwidth()));
      groups.select("text.bar-label").transition(t)
        .attr("x", (d) => x(valueOf(d)) + 6).attr("y", y.bandwidth() / 2)
        .text((d) => labelFmt(valueOf(d)));
      groups.select("rect.hit")
        .attr("x", -nameW).attr("y", -y.step() * y.paddingInner() / 2)
        .attr("width", innerW + nameW + m.right).attr("height", y.step())
        .on("mousemove", (event, d) => showTip(isAll ? categoryTooltip(d) : itemTooltip(d.item), event))
        .on("mouseleave", hideTip);

      // Category / item names on the left (text ink, never series color).
      const maxChars = Math.floor(nameW / 6.3);
      namesG.selectAll("text").data(data, (d) => d.key).join(
        (enter) => enter.append("text").attr("class", "bar-name").attr("text-anchor", "end").attr("dy", "0.35em")
          .attr("x", -8).attr("y", (d) => y(d.key) + y.bandwidth() / 2).style("opacity", 0),
        (update) => update,
        (exit) => exit.transition(t).style("opacity", 0).remove()
      )
        .classed("accent", (d) => d.accent)
        .text((d) => truncate(d.label, maxChars))
        .transition(t).style("opacity", 1).attr("y", (d) => y(d.key) + y.bandwidth() / 2);
    }

    function categoryTooltip(d) {
      return `
        <div class="tt-title">${d.accent ? '<span class="swatch" style="background:var(--series-2)"></span>' : ""}${escapeHTML(d.label)}</div>
        <div class="tt-row">Average price <b>${fmtSAR(d.avg)}</b></div>
        <div class="tt-row">Items <b>${fmtInt(d.count)}</b></div>`;
    }

    return { render };
  })();

  /* ======================================================================
     Chart 2 — Scatter plot: height (cm) vs. price (SAR)
     ====================================================================== */
  const scatter = (function () {
    const svg = d3.select(el.scatter).append("svg");
    const g = svg.append("g");
    const gridX = g.append("g").attr("class", "grid");
    const gridY = g.append("g").attr("class", "grid");
    const xAxisG = g.append("g").attr("class", "axis");
    const yAxisG = g.append("g").attr("class", "axis");
    const dotsG = g.append("g");
    const focus = g.append("circle").attr("r", 8).attr("fill", "none")
      .style("stroke", "var(--text-primary)").attr("stroke-width", 2).style("display", "none");
    const overlay = g.append("rect").attr("class", "hit");
    const xLabel = g.append("text").attr("class", "axis-label").attr("text-anchor", "middle")
      .text("Height (cm)");
    const yLabel = g.append("text").attr("class", "axis-label").attr("text-anchor", "middle");
    const empty = g.append("text").attr("class", "empty").attr("text-anchor", "middle");

    function render(rows) {
      const width = el.scatter.clientWidth || 600;
      const height = Math.max(380, Math.min(480, width * 0.75));
      const m = { top: 12, right: 16, bottom: 48, left: 64 };
      const innerW = width - m.left - m.right;
      const innerH = height - m.top - m.bottom;
      svg.attr("viewBox", `0 0 ${width} ${height}`).attr("height", height);
      g.attr("transform", `translate(${m.left},${m.top})`);

      const visible = rows.filter((d) => !state.hiddenSeries.has(d.other_colors));
      const domainRows = rows.length ? rows : state.records;

      const x = d3.scaleLinear().domain(d3.extent(domainRows, (d) => d.height)).nice().range([0, innerW]);
      const yExt = d3.extent(domainRows, (d) => d.price);
      const y = state.logPrice
        ? d3.scaleLog().domain([Math.max(1, yExt[0] * 0.9), yExt[1] * 1.1]).range([innerH, 0])
        : d3.scaleLinear().domain([0, yExt[1]]).nice().range([innerH, 0]);
      const t = svg.transition().duration(DURATION).ease(d3.easeCubicOut);
      const ticksX = width < 520 ? 4 : 7;

      gridX.transition(t).call(d3.axisBottom(x).ticks(ticksX).tickSize(innerH).tickFormat(""));
      // Log mode: only 1-2-5 ticks per decade, so grid and labels stay sparse.
      const logTicks = state.logPrice
        ? y.ticks().filter((v) => [1, 2, 5].includes(Math.round(v / 10 ** Math.floor(Math.log10(v) + 1e-9))))
        : null;
      const gridAxis = d3.axisLeft(y).tickSize(-innerW).tickFormat("");
      if (logTicks) gridAxis.tickValues(logTicks); else gridAxis.ticks(6);
      gridY.transition(t).call(gridAxis);
      xAxisG.attr("transform", `translate(0,${innerH})`).transition(t)
        .call(d3.axisBottom(x).ticks(ticksX).tickSizeOuter(0));
      const yAxis = d3.axisLeft(y).tickSizeOuter(0);
      if (logTicks) yAxis.tickValues(logTicks).tickFormat(d3.format("~s"));
      else yAxis.ticks(6).tickFormat(d3.format("~s"));
      yAxisG.transition(t).call(yAxis);
      xLabel.attr("x", innerW / 2).attr("y", innerH + 40);
      yLabel.attr("transform", `translate(${-50},${innerH / 2}) rotate(-90)`)
        .text(`Price (SAR${state.logPrice ? ", log scale" : ""})`);
      empty.attr("x", innerW / 2).attr("y", innerH / 2).text(visible.length ? "" : "No items match these filters");

      // Dots: 4.5px radius (9px marker) with a 1.5px surface ring for overlaps.
      dotsG.selectAll("circle.dot").data(visible, (d) => d.item_id).join(
        (enter) => enter.append("circle").attr("class", "dot").attr("r", 0)
          .attr("cx", (d) => x(d.height)).attr("cy", (d) => y(d.price)),
        (update) => update,
        (exit) => exit.transition(t).attr("r", 0).remove()
      )
        .style("fill", (d) => seriesColor(d.other_colors))
        .transition(t)
        .attr("r", 4.5).attr("cx", (d) => x(d.height)).attr("cy", (d) => y(d.price));

      // Nearest-point hover via Delaunay: hit target is far larger than a dot.
      const delaunay = d3.Delaunay.from(visible, (d) => x(d.height), (d) => y(d.price));
      overlay.attr("width", innerW).attr("height", innerH)
        .on("mousemove", (event) => {
          if (!visible.length) return;
          const [mx, my] = d3.pointer(event);
          const i = delaunay.find(mx, my);
          const d = visible[i];
          const px = x(d.height), py = y(d.price);
          if (Math.hypot(px - mx, py - my) > 28) { focus.style("display", "none"); hideTip(); return; }
          focus.style("display", null).attr("cx", px).attr("cy", py);
          showTip(itemTooltip(d), event);
        })
        .on("mouseleave", () => { focus.style("display", "none"); hideTip(); });

      const corr = visible.length > 2 ? pearson(visible.map((d) => d.height), visible.map((d) => d.price)) : null;
      el.scatterSub.textContent =
        `${fmtInt(visible.length)} items · each dot is one product` +
        (corr !== null ? ` · Pearson r (height, price) = ${corr.toFixed(2)}` : "");

      renderLegend(rows);
    }

    function pearson(a, b) {
      const ma = d3.mean(a), mb = d3.mean(b);
      let num = 0, da = 0, db = 0;
      for (let i = 0; i < a.length; i++) {
        num += (a[i] - ma) * (b[i] - mb); da += (a[i] - ma) ** 2; db += (b[i] - mb) ** 2;
      }
      return da && db ? num / Math.sqrt(da * db) : 0;
    }

    // Legend doubles as a series toggle (click to hide/show a group).
    function renderLegend(rows) {
      const counts = d3.rollup(rows, (v) => v.length, (d) => d.other_colors);
      d3.select(el.legend).selectAll("button").data(SERIES, (s) => s.key).join((enter) => {
        const b = enter.append("button").attr("type", "button");
        b.append("span").attr("class", "swatch");
        b.append("span").attr("class", "lbl");
        b.on("click", (event, s) => {
          state.hiddenSeries.has(s.key) ? state.hiddenSeries.delete(s.key) : state.hiddenSeries.add(s.key);
          update();
        });
        return b;
      })
        .attr("aria-pressed", (s) => !state.hiddenSeries.has(s.key))
        .call((b) => b.select(".swatch").style("background", (s) => s.color))
        .call((b) => b.select(".lbl").text((s) => `${s.label} (${fmtInt(counts.get(s.key) || 0)})`));
    }

    return { render };
  })();

  /* ---------------- Table view ---------------- */
  function renderTable(rows) {
    const sorted = rows.slice().sort((a, b) => d3.descending(a.price, b.price));
    el.tableBody.innerHTML = sorted.map((d) => `
      <tr>
        <td><a href="${escapeHTML(d.link)}" target="_blank" rel="noopener">${escapeHTML(d.name)}</a>
            <span class="muted">${escapeHTML(truncate(describe(d), 40))}</span></td>
        <td>${escapeHTML(d.category)}</td>
        <td class="num">${d3.format(",.0f")(d.price)}</td>
        <td class="num">${d.width} × ${d.depth} × ${d.height}</td>
        <td>${d.other_colors}</td>
        <td>${d.has_discount}</td>
        <td>${escapeHTML(d.designer)}</td>
      </tr>`).join("");
  }

  /* ---------------- Update cycle ---------------- */
  function update() {
    const rows = filtered();
    const isAll = state.category === ALL;
    el.metric.disabled = !isAll;
    el.metricField.style.opacity = isAll ? 1 : 0.5;
    el.summary.textContent =
      `Showing ${fmtInt(rows.length)} of ${fmtInt(state.records.length)} items · ` +
      `category: ${state.category} · other colors: ${state.colors}` +
      (rows.length ? ` · median price ${fmtSAR(d3.median(rows, (d) => d.price))}` +
        ` · median height ${d3.median(rows, (d) => d.height)} cm` : "");
    bar.render(rows);
    scatter.render(rows);
    renderTable(rows);
  }

  function renderMeta(meta) {
    el.ikeaTitle.textContent = meta.title;
    const items = [
      ["Source", `<a href="${meta.kaggle_url}" target="_blank" rel="noopener">Kaggle dataset</a>`],
      ["License", escapeHTML(meta.license)],
      ["Downloaded", escapeHTML(meta.download_date)],
      ["Rows", `${escapeHTML(meta.row_count)} <span class="muted">(loaded: ${fmtInt(meta.actual_rows)} / ${fmtInt(meta.actual_chairs)} chairs)</span>`],
      ["Units", escapeHTML(meta.column_units)],
      ["Cleaning", escapeHTML(meta.cleaning_steps)],
    ];
    el.ikeaMeta.innerHTML = items.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("");
  }

  /* ---------------- Boot ---------------- */
  async function init() {
    try {
      const res = await fetch("/api/data");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const payload = await res.json();
      state.records = payload.records;
      renderMeta(payload.metadata);

      const cats = payload.metadata.categories;
      el.category.innerHTML = [ALL, ...cats]
        .map((c) => `<option value="${escapeHTML(c)}">${escapeHTML(c)}</option>`).join("");
      el.category.value = cats.includes("Chairs") ? "Chairs" : ALL;
      state.category = el.category.value;

      el.category.addEventListener("change", () => { state.category = el.category.value; update(); });
      el.colors.addEventListener("change", () => { state.colors = el.colors.value; update(); });
      el.metric.addEventListener("change", () => { state.metric = el.metric.value; update(); });
      el.log.addEventListener("change", () => { state.logPrice = el.log.checked; update(); });

      // Re-layout on resize (debounced).
      let raf;
      new ResizeObserver(() => { cancelAnimationFrame(raf); raf = requestAnimationFrame(update); })
        .observe(el.bar);

      update();
    } catch (err) {
      console.error(err);
      el.summary.textContent = `Could not load IKEA data: ${err.message}`;
    }
  }

  init();
})();
