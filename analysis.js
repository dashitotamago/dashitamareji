// =====================================================================
//  分析(売上・商品・時間帯・提供時間) と 日ごとの集計(daily)の自動保存
//  会計が入るたびに、その日の集計を「daily/日付」として保存 → 分析は日ごとの集計を読むだけなので、
//  何年分でも軽く見られます(もとの会計データも消えずに残ります)。
// =====================================================================
(function () {
  const WD = ["日", "月", "火", "水", "木", "金", "土"];
  const $a = (id) => document.getElementById(id);
  const num = (v) => Number(v) || 0;
  const fmt = (n) => Math.round(n).toLocaleString("ja-JP");
  const pad = (n) => String(n).padStart(2, "0");
  const dim = (y, m) => new Date(y, m, 0).getDate();
  const dstr = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;
  const dow = (s) => new Date(s + "T00:00:00").getDay();
  const isHol = (s) => { const w = dow(s); if (w === 0 || w === 6) return true; try { return !!(window.RegBudget && RegBudget.isHolidayStr(s)); } catch (e) { return false; } };

  // ---------- 日ごとの集計を作る ----------
  function buildDaily(date, orders) {
    const live = (orders || []).filter((o) => !o.voided);
    const d = { date, sales: 0, excl: 0, profit: 0, count: live.length, guests: 0, qty: 0, by: { cash: 0, card: 0, paypay: 0 },
      hours: {}, hourServe: {}, serve: { sum: 0, cnt: 0, max: 0, over20: 0, buckets: [0, 0, 0, 0, 0], list: [] } };
    const items = {};
    live.forEach((o) => {
      const t = orderTotals(o);
      d.sales += t.incl; d.excl += t.excl; d.profit += t.excl - t.cost; d.guests += num(o.guests); d.qty += t.qty;
      { const pb = payBy(o); Object.keys(pb).forEach((k) => { d.by[k] = (d.by[k] || 0) + pb[k]; }); }
      (o.items || []).forEach((i) => { const it = items[i.name] || (items[i.name] = { n: i.name, q: 0, s: 0 }); it.q += i.qty; it.s += i.unitIncl * i.qty; });
      const h = String(new Date(o.paidAt).getHours());
      const hh = d.hours[h] || (d.hours[h] = { s: 0, c: 0, g: 0, sd: 0 }); hh.s += t.incl; hh.c += 1; hh.g += num(o.guests);
      const kd = window.regKind || ((n) => { const p = state.products.find((x) => x.name === n); return p && p.category === "サンド" ? "sand" : ""; });
      (o.items || []).forEach((i) => { if (kd(i.name) === "sand") hh.sd += num(i.qty); }); // 時間帯ごとのサンド個数
      if (o.servedAt && !o.pre) { // 予約を先に提供した注文は、提供時間の集計に入れない
        const m = Math.max(0, (o.servedAt - o.paidAt) / 60000);
        d.serve.sum += m; d.serve.cnt++; d.serve.list.push(Math.round(m * 10) / 10); if (m > d.serve.max) d.serve.max = m; if (m >= 20) d.serve.over20++;
        d.serve.buckets[m < 5 ? 0 : m < 10 ? 1 : m < 15 ? 2 : m < 20 ? 3 : 4]++;
        const hs = d.hourServe[h] || (d.hourServe[h] = { sum: 0, cnt: 0 }); hs.sum += m; hs.cnt++;
      }
    });
    d.profit = Math.round(d.profit);
    d.serve.sum = Math.round(d.serve.sum * 10) / 10; d.serve.max = Math.round(d.serve.max * 10) / 10;
    Object.keys(d.hourServe).forEach((h) => { d.hourServe[h].sum = Math.round(d.hourServe[h].sum * 10) / 10; });
    d.items = Object.keys(items).map((k) => items[k]).sort((a, b) => b.q - a.q);
    return d;
  }
  window.buildDaily = buildDaily;

  // 会計が入る/取り消されるたびに、その日の集計を保存
  const lastSig = {};
  function syncDay(date, orders) {
    if (!orders) return;
    const doc = buildDaily(date, orders);
    if (!doc.count && lastSig[date] === undefined) return;
    const sig = JSON.stringify(doc);
    if (lastSig[date] === sig) return;
    lastSig[date] = sig;
    Store.set("daily", date, { ...doc, updatedAt: Date.now() });
  }
  setInterval(() => {
    try {
      syncDay(state.today, state.orders);
      if (state.histDate !== state.today && state.histOrders.length && state.histOrders.every((o) => o.bd === state.histDate)) syncDay(state.histDate, state.histOrders);
    } catch (e) {}
  }, 6000);

  // ---------- 状態 ----------
  const now = new Date();
  const A = { tab: "sales", loading: false, docs: [], range: null, msg: "",
    sales: { unit: "day", year: now.getFullYear(), month: now.getMonth() + 1 },
    items: { unit: "month", year: now.getFullYear(), month: now.getMonth() + 1, date: ymd(), fy: now.getMonth() + 1 >= fyStart() ? now.getFullYear() : now.getFullYear() - 1, product: "" },
    hours: { mode: "day", date: ymd(), year: now.getFullYear(), month: now.getMonth() + 1, split: "all" },
    serve: { year: now.getFullYear(), month: now.getMonth() + 1 } };
  function fyStart() { return Number(lsGet("reg_fy", "4")) || 4; }
  function fyOf(s) { const y = Number(s.slice(0, 4)), m = Number(s.slice(5, 7)); return m >= fyStart() ? y : y - 1; }
  function fyRange(fy) { const sm = fyStart(); const from = dstr(fy, sm, 1); const ey = sm === 1 ? fy : fy + 1, em = sm === 1 ? 12 : sm - 1; return [from, dstr(ey, em, dim(ey, em))]; }

  function rangeFor() {
    if (A.tab === "sales") {
      const s = A.sales;
      if (s.unit === "day") return [dstr(s.year, s.month, 1), dstr(s.year, s.month, dim(s.year, s.month))];
      if (s.unit === "month") return [dstr(s.year, 1, 1), dstr(s.year, 12, 31)];
      const cur = fyOf(ymd()); return [fyRange(cur - 4)[0], fyRange(cur)[1]];
    }
    if (A.tab === "items") {
      const t = A.items;
      if (t.unit === "day") return [t.date, t.date];
      if (t.unit === "month") return [dstr(t.year, t.month, 1), dstr(t.year, t.month, dim(t.year, t.month))];
      return fyRange(t.fy);
    }
    if (A.tab === "hours") {
      const t = A.hours;
      return t.mode === "day" ? [t.date, t.date] : [dstr(t.year, t.month, 1), dstr(t.year, t.month, dim(t.year, t.month))];
    }
    const t = A.serve; return [dstr(t.year, t.month, 1), dstr(t.year, t.month, dim(t.year, t.month))];
  }
  async function load() {
    A.loading = true; A.msg = ""; A.range = rangeFor(); render();
    const token = (A.token = (A.token || 0) + 1);
    const docs = await Store.listRange("daily", "date", A.range[0], A.range[1]);
    if (token !== A.token) return;
    A.docs = docs.sort((a, b) => (a.date < b.date ? -1 : 1)); A.loading = false; render();
  }
  window.anTab = (t) => { A.tab = t; load(); };
  window.anSet = (grp, k, v) => { A[grp][k] = (k === "year" || k === "month" || k === "fy") ? Number(v) : v; if (grp === "sales" && k === "unit") { /* keep */ } load(); };
  window.anFy = (v) => { lsSet("reg_fy", String(v)); load(); };
  window.anRebuild = async () => {
    if (!A.range) return;
    A.msg = "再集計中…"; render();
    const [from, to] = A.range;
    const orders = await Store.fetchOrders(from, to);
    const by = {}; orders.forEach((o) => { (by[o.bd] || (by[o.bd] = [])).push(o); });
    const days = Object.keys(by).sort();
    days.forEach((d) => { const doc = buildDaily(d, by[d]); lastSig[d] = JSON.stringify(doc); Store.set("daily", d, { ...doc, updatedAt: Date.now() }); });
    A.msg = `${days.length}日分を、会計データから再集計しました`;
    setTimeout(load, 600);
  };
  window.go = (function (_go) { return function (v) { if (v === "analysis") { state.view = "analysis"; load(); return; } _go(v); }; })(window.go);

  // ---------- 集計の部品 ----------
  function sumDocs(docs) {
    const t = { sales: 0, excl: 0, profit: 0, count: 0, guests: 0, qty: 0, cash: 0, card: 0, paypay: 0 };
    docs.forEach((d) => { t.sales += num(d.sales); t.excl += num(d.excl); t.profit += num(d.profit); t.count += num(d.count); t.guests += num(d.guests); t.qty += num(d.qty);
      t.cash += num(d.by && d.by.cash); t.card += num(d.by && d.by.card); t.paypay += num(d.by && d.by.paypay); });
    return t;
  }
  const div = (a, b) => (b > 0 ? a / b : 0);

  // ---------- グラフ(SVG) ----------
  function niceMax(v) { if (v <= 0) return 1; const p = Math.pow(10, Math.floor(Math.log10(v))), m = v / p; return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * p; }
  function chart(o) {
    const W = 900, H = o.h || 300, pl = 64, pr = o.line ? 46 : 14, pt = 16, pb = 40, n = Math.max(1, o.labels.length);
    const iw = W - pl - pr, ih = H - pt - pb;
    const bm = niceMax(Math.max(0, ...o.bars)), lm = o.line ? niceMax(Math.max(0, ...o.line)) : 1;
    let s = `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;display:block">`;
    for (let i = 0; i <= 4; i++) {
      const y = pt + ih - ih * i / 4;
      s += `<line x1="${pl}" x2="${W - pr}" y1="${y}" y2="${y}" stroke="#eee"/><text x="${pl - 6}" y="${y + 4}" font-size="12" text-anchor="end" fill="#888">${o.yFmt ? o.yFmt(bm * i / 4) : Math.round(bm * i / 4 * 10) / 10}</text>`;
      if (o.line) s += `<text x="${W - pr + 6}" y="${y + 4}" font-size="12" fill="#888">${Math.round(lm * i / 4 * 10) / 10}</text>`;
    }
    const bw = iw / n, step = Math.max(1, Math.ceil(n / Math.max(1, Math.floor(iw / 38))));
    o.bars.forEach((v, i) => {
      const h = ih * v / bm, x = pl + bw * i + bw * 0.19, y = pt + ih - h;
      s += `<rect x="${x}" y="${y}" width="${bw * 0.62}" height="${Math.max(0, h)}" rx="2" fill="${o.color || "#1ea4e0"}"><title>${esc(o.labels[i])}：${o.tip ? o.tip(v) : v}</title></rect>`;
    });
    o.labels.forEach((l, i) => { if (i % step === 0) s += `<text x="${pl + bw * i + bw / 2}" y="${H - pb + 17}" font-size="12" text-anchor="middle" fill="#666">${esc(l)}</text>`; });
    if (o.line) {
      const pts = o.line.map((v, i) => [pl + bw * i + bw / 2, pt + ih - ih * v / lm]);
      s += `<polyline points="${pts.map((p) => p.join(",")).join(" ")}" fill="none" stroke="#b0b0b0" stroke-width="2"/>`;
      pts.forEach((p, i) => { s += `<circle cx="${p[0]}" cy="${p[1]}" r="3.5" fill="#b0b0b0"><title>${esc(o.labels[i])}：${o.lineTip ? o.lineTip(o.line[i]) : o.line[i]}</title></circle>`; });
    }
    s += "</svg>";
    const lg = `<div class="an-lg"><span><i style="background:${o.color || "#1ea4e0"}"></i>${esc(o.barName || "")}</span>${o.line ? `<span><i style="background:#b0b0b0"></i>${esc(o.lineName || "")}</span>` : ""}</div>`;
    return s + lg;
  }
  const cards = (arr) => `<div class="an-cards">${arr.map((c) => `<div class="an-card"><div>${c[0]}</div><b>${c[1]}</b></div>`).join("")}</div>`;
  const sel = (grp, k, opts, cur) => `<select class="an-sel" onchange="anSet('${grp}','${k}',this.value)">${opts.map((o) => `<option value="${o[0]}" ${String(o[0]) === String(cur) ? "selected" : ""}>${o[1]}</option>`).join("")}</select>`;
  const yearOpts = () => { const y = now.getFullYear(), a = []; for (let i = y; i >= y - 5; i--) a.push([i, i + "年"]); return a; };
  const monthOpts = () => Array.from({ length: 12 }, (_, i) => [i + 1, i + 1 + "月"]);
  const fyOpts = () => { const c = fyOf(ymd()), a = []; for (let i = c; i >= c - 5; i--) a.push([i, i + "年度"]); return a; };
  const hdr = (inner) => `<div class="an-bar">${inner}<span style="flex:1"></span><button class="an-lk" onclick="anRebuild()">データを再集計</button></div>${A.msg ? `<div class="an-msg">${esc(A.msg)}</div>` : ""}`;

  // ---------- 売上 ----------
  // キャッシュレス比率 = (カード＋PayPay) ÷ (現金＋カード＋PayPay)
  const cl = (t) => { const a = num(t.cash) + num(t.card) + num(t.paypay); return a > 0 ? (num(t.card) + num(t.paypay)) / a * 100 : null; };
  const clTxt = (t) => { const v = cl(t); return v == null ? "-" : v.toFixed(1) + "%"; };
  function tabSales() {
    const s = A.sales;
    let labels = [], rows = [];
    const map = {}; A.docs.forEach((d) => { map[d.date] = d; });
    if (s.unit === "day") {
      for (let d = 1; d <= dim(s.year, s.month); d++) { const k = dstr(s.year, s.month, d); labels.push(`${d}`); rows.push({ label: `${s.month}/${d}(${WD[dow(k)]})`, t: sumDocs(map[k] ? [map[k]] : []) }); }
    } else if (s.unit === "month") {
      for (let m = 1; m <= 12; m++) { const ds = A.docs.filter((d) => Number(d.date.slice(5, 7)) === m); labels.push(m + "月"); rows.push({ label: `${s.year}年${m}月`, t: sumDocs(ds) }); }
    } else {
      const cur = fyOf(ymd());
      for (let fy = cur - 4; fy <= cur; fy++) { const [a, b] = fyRange(fy); const ds = A.docs.filter((d) => d.date >= a && d.date <= b); labels.push(fy + "年度"); rows.push({ label: `${fy}年度`, t: sumDocs(ds) }); }
    }
    const tot = sumDocs(A.docs.filter((d) => rows.length));
    const ctl = `${sel("sales", "unit", [["day", "日別"], ["month", "月別"], ["fy", "年度別"]], s.unit)}${s.unit !== "fy" ? sel("sales", "year", yearOpts(), s.year) : `<select class="an-sel" onchange="anFy(this.value)">${[4, 1, 7, 10].map((m) => `<option value="${m}" ${fyStart() === m ? "selected" : ""}>${m}月始まり</option>`).join("")}</select>`}${s.unit === "day" ? sel("sales", "month", monthOpts(), s.month) : ""}`;
    return hdr(ctl) + cards([["売上合計（税込）", yen(tot.sales)], ["会計数", fmt(tot.count) + "件"], ["客数", fmt(tot.guests) + "名"], ["客単価", yen(div(tot.sales, tot.guests))], ["キャッシュレス比率", clTxt(tot)], ["粗利総額", yen(tot.profit)], ["粗利率", div(tot.profit, tot.excl) ? (div(tot.profit, tot.excl) * 100).toFixed(1) + "%" : "-"]])
      + `<div class="an-box"><div class="an-ttl">売上推移</div>${chart({ labels, bars: rows.map((r) => r.t.sales), line: rows.map((r) => r.t.guests), barName: "売上", lineName: "客数", yFmt: (v) => (v >= 10000 ? Math.round(v / 1000) / 10 + "万" : fmt(v)), tip: (v) => yen(v), lineTip: (v) => v + "名" })}</div>`
      + `<div class="an-box"><div class="an-ttl">キャッシュレス比率の推移（カード＋PayPay の割合）</div>${chart({ labels, bars: rows.map((r) => Math.round((cl(r.t) || 0) * 10) / 10), barName: "キャッシュレス比率(%)", color: "#7b4bb3", yFmt: (v) => Math.round(v) + "%", tip: (v) => v + "%" })}</div>`
      + `<div class="an-box"><div class="an-ttl">売上集計</div><div class="an-sc"><table class="an-t"><tr><th>期間</th><th>売上</th><th>会計数</th><th>会計単価</th><th>客数</th><th>客単価</th><th>現金</th><th>カード</th><th>PayPay</th><th>キャッシュレス比率</th><th>粗利</th></tr>
      ${rows.map((r) => `<tr><td>${r.label}</td><td>${yen(r.t.sales)}</td><td>${r.t.count}</td><td>${yen(div(r.t.sales, r.t.count))}</td><td>${r.t.guests}</td><td>${yen(div(r.t.sales, r.t.guests))}</td><td>${yen(r.t.cash)}</td><td>${yen(r.t.card)}</td><td>${yen(r.t.paypay)}</td><td>${clTxt(r.t)}</td><td>${yen(r.t.profit)}</td></tr>`).join("")}</table></div></div>`;
  }

  // ---------- 商品 ----------
  function tabItems() {
    const t = A.items;
    const agg = {}; A.docs.forEach((d) => (d.items || []).forEach((i) => { const a = agg[i.n] || (agg[i.n] = { n: i.n, q: 0, s: 0 }); a.q += i.q; a.s += i.s; }));
    const list = Object.keys(agg).map((k) => agg[k]).sort((a, b) => b.q - a.q);
    const totQ = list.reduce((a, x) => a + x.q, 0), totS = list.reduce((a, x) => a + x.s, 0);
    const ctl = `${sel("items", "unit", [["day", "日別"], ["month", "月別"], ["fy", "年度別"]], t.unit)}`
      + (t.unit === "day" ? `<input type="date" class="an-sel" value="${t.date}" onchange="anSet('items','date',this.value)" />`
        : t.unit === "month" ? sel("items", "year", yearOpts(), t.year) + sel("items", "month", monthOpts(), t.month) : sel("items", "fy", fyOpts(), t.fy));
    let trend = "";
    if (t.unit !== "day") {
      const p = t.product || (list[0] && list[0].n) || "";
      const labels = [], vals = [];
      if (t.unit === "month") { for (let d = 1; d <= dim(t.year, t.month); d++) { const k = dstr(t.year, t.month, d); const doc = A.docs.find((x) => x.date === k); labels.push(String(d)); vals.push(doc ? ((doc.items || []).find((i) => i.n === p) || { q: 0 }).q : 0); } }
      else { const [a] = fyRange(t.fy); let y = Number(a.slice(0, 4)), m = Number(a.slice(5, 7)); for (let i = 0; i < 12; i++) { const ds = A.docs.filter((x) => Number(x.date.slice(0, 4)) === y && Number(x.date.slice(5, 7)) === m); labels.push(m + "月"); vals.push(ds.reduce((acc, doc) => acc + ((doc.items || []).find((i) => i.n === p) || { q: 0 }).q, 0)); m++; if (m > 12) { m = 1; y++; } } }
      trend = `<div class="an-box"><div class="an-ttl">商品数の推移 ${sel("items", "product", list.map((x) => [x.n, x.n]), p)}</div>${chart({ labels, bars: vals, barName: p + "の数量", color: "#1ea4e0", tip: (v) => v + "個" })}</div>`;
    }
    const top = list.slice(0, 12);
    return hdr(ctl) + cards([["商品数（点数）", fmt(totQ) + "点"], ["商品の種類", list.length + "種類"], ["売上（商品合計）", yen(totS)]])
      + (top.length ? `<div class="an-box"><div class="an-ttl">商品別の数量（上位12）</div>${chart({ labels: top.map((x) => x.n.length > 6 ? x.n.slice(0, 6) + "…" : x.n), bars: top.map((x) => x.q), barName: "数量", tip: (v) => v + "個", h: 280 })}</div>` : "")
      + trend
      + `<div class="an-box"><div class="an-ttl">商品別売上</div><div class="an-sc"><table class="an-t"><tr><th>順位</th><th>商品</th><th>数量</th><th>数量の割合</th><th>売上</th><th>売上の割合</th></tr>
      ${list.map((x, i) => `<tr><td>${i + 1}</td><td style="text-align:left">${esc(x.n)}</td><td>${x.q}</td><td>${(div(x.q, totQ) * 100).toFixed(1)}%</td><td>${yen(x.s)}</td><td>${(div(x.s, totS) * 100).toFixed(1)}%</td></tr>`).join("") || `<tr><td colspan="6">データがありません</td></tr>`}</table></div></div>`;
  }

  // ---------- 時間帯 ----------
  function hourRange(sets) {
    let lo = 24, hi = -1; sets.forEach((m) => Object.keys(m || {}).forEach((h) => { const n = Number(h); if (n < lo) lo = n; if (n > hi) hi = n; }));
    if (hi < 0) { lo = 9; hi = 18; } return [Math.min(lo, 9), Math.max(hi, 17)];
  }
  function tabHours() {
    const t = A.hours;
    const ctl = `${sel("hours", "mode", [["day", "1日の時間帯別"], ["avg", "月の平均（時間帯別）"]], t.mode)}`
      + (t.mode === "day" ? `<input type="date" class="an-sel" value="${t.date}" onchange="anSet('hours','date',this.value)" />`
        : `${sel("hours", "year", yearOpts(), t.year)}${sel("hours", "month", monthOpts(), t.month)}${sel("hours", "split", [["all", "全日"], ["weekday", "平日のみ"], ["holiday", "土日祝のみ"]], t.split)}`);
    if (t.mode === "day") {
      const d = A.docs[0];
      if (!d || !d.count) return hdr(ctl) + `<div class="an-box">この日の集計データがありません。</div>`;
      const [lo, hi] = hourRange([d.hours]);
      const hs = []; for (let h = lo; h <= hi; h++) hs.push(h);
      const g = (h) => (d.hours && d.hours[h]) || { s: 0, c: 0, g: 0 };
      const sv = (h) => { const x = d.hourServe && d.hourServe[h]; return x && x.cnt ? (x.sum / x.cnt).toFixed(1) + "分" : "-"; };
      return hdr(ctl) + cards([["売上合計", yen(d.sales)], ["会計数", d.count + "件"], ["客数", d.guests + "名"], ["サンド", hs.some((h) => g(h).sd == null) ? "-" : hs.reduce((a, h) => a + g(h).sd, 0) + "個"], ["いちばん売れた時間帯", (() => { let b = lo; hs.forEach((h) => { if (g(h).s > g(b).s) b = h; }); return `${b}時台`; })()]])
        + `<div class="an-box"><div class="an-ttl">1時間ごとの売上（${d.date}）</div>${chart({ labels: hs.map((h) => h + "時"), bars: hs.map((h) => g(h).s), line: hs.map((h) => g(h).c), barName: "売上", lineName: "会計数", yFmt: fmt, tip: (v) => yen(v), lineTip: (v) => v + "件" })}</div>`
        + `<div class="an-box"><div class="an-sc"><table class="an-t"><tr><th>時間帯</th><th>売上</th><th>割合</th><th>会計数</th><th>客数</th><th>サンド</th><th>平均提供時間</th></tr>${hs.map((h) => `<tr><td>${h}:00〜${h}:59</td><td>${yen(g(h).s)}</td><td>${(div(g(h).s, d.sales) * 100).toFixed(1)}%</td><td>${g(h).c}</td><td>${g(h).g}</td><td>${g(h).sd == null ? "-" : g(h).sd + "個"}</td><td>${sv(h)}</td></tr>`).join("")}</table></div></div>`;
    }
    let ds = A.docs.filter((d) => d.count > 0);
    if (t.split === "weekday") ds = ds.filter((d) => !isHol(d.date)); else if (t.split === "holiday") ds = ds.filter((d) => isHol(d.date));
    if (!ds.length) return hdr(ctl) + `<div class="an-box">この条件の集計データがありません。</div>`;
    const [lo, hi] = hourRange(ds.map((d) => d.hours));
    const hs = []; for (let h = lo; h <= hi; h++) hs.push(h);
    const avg = (h, k) => ds.reduce((a, d) => a + num(d.hours && d.hours[h] && d.hours[h][k]), 0) / ds.length;
    const totAvg = hs.reduce((a, h) => a + avg(h, "s"), 0);
    return hdr(ctl) + cards([["営業日数", ds.length + "日"], ["1日あたり平均売上", yen(div(ds.reduce((a, d) => a + d.sales, 0), ds.length))], ["1日あたり平均会計数", (ds.reduce((a, d) => a + d.count, 0) / ds.length).toFixed(1) + "件"]])
      + `<div class="an-box"><div class="an-ttl">時間帯別の平均売上（1日あたり）</div>${chart({ labels: hs.map((h) => h + "時"), bars: hs.map((h) => avg(h, "s")), line: hs.map((h) => avg(h, "c")), barName: "平均売上", lineName: "平均会計数", yFmt: fmt, tip: (v) => yen(v), lineTip: (v) => v.toFixed(1) + "件" })}</div>`
      + `<div class="an-box"><div class="an-sc"><table class="an-t"><tr><th>時間帯</th><th>平均売上</th><th>割合</th><th>平均会計数</th><th>平均客数</th><th>平均サンド</th></tr>${hs.map((h) => `<tr><td>${h}:00〜${h}:59</td><td>${yen(avg(h, "s"))}</td><td>${(div(avg(h, "s"), totAvg) * 100).toFixed(1)}%</td><td>${avg(h, "c").toFixed(1)}</td><td>${avg(h, "g").toFixed(1)}</td><td>${avg(h, "sd").toFixed(1)}個</td></tr>`).join("")}</table></div></div>`;
  }

  // ---------- 提供時間 ----------
  const median = (a) => { if (!a.length) return null; const x = a.slice().sort((p, q) => p - q), n = x.length; return n % 2 ? x[(n - 1) / 2] : (x[n / 2 - 1] + x[n / 2]) / 2; };
  function tabServe() {
    const t = A.serve;
    const ctl = `${sel("serve", "year", yearOpts(), t.year)}${sel("serve", "month", monthOpts(), t.month)}`;
    const map = {}; A.docs.forEach((d) => { map[d.date] = d; });
    const labels = [], avgs = [], over = [], rows = [];
    for (let d = 1; d <= dim(t.year, t.month); d++) {
      const k = dstr(t.year, t.month, d), doc = map[k], sv = doc && doc.serve;
      const a = sv && sv.cnt ? sv.sum / sv.cnt : 0;
      labels.push(String(d)); avgs.push(Math.round(a * 10) / 10); over.push(sv ? sv.over20 : 0);
      if (sv && sv.cnt) rows.push({ k, d, sv, a });
    }
    const all = A.docs.map((d) => d.serve).filter((s) => s && s.cnt);
    const tc = all.reduce((a, s) => a + s.cnt, 0), ts = all.reduce((a, s) => a + s.sum, 0), tmax = all.reduce((a, s) => Math.max(a, s.max), 0), tov = all.reduce((a, s) => a + s.over20, 0);
    const medAll = median([].concat(...all.map((s) => s.list || [])));
    const noList = all.filter((s) => !s.list || s.list.length < s.cnt).length; // 中央値の元データが無い日(以前に保存した日)
    const bk = [0, 0, 0, 0, 0]; all.forEach((s) => s.buckets.forEach((v, i) => { bk[i] += v; }));
    const hAgg = {}; A.docs.forEach((d) => Object.keys(d.hourServe || {}).forEach((h) => { const x = hAgg[h] || (hAgg[h] = { sum: 0, cnt: 0 }); x.sum += d.hourServe[h].sum; x.cnt += d.hourServe[h].cnt; }));
    const hl = []; { const [lo, hi] = hourRange([hAgg]); for (let h = lo; h <= hi; h++) hl.push(h); }
    const BL = ["5分未満", "5〜10分", "10〜15分", "15〜20分", "20分以上"];
    return hdr(ctl) + cards([["平均提供時間", tc ? (ts / tc).toFixed(1) + "分" : "-"], ["中央値", medAll == null ? "-" : medAll.toFixed(1) + "分"], ["最長", tc ? tmax.toFixed(1) + "分" : "-"], ["20分以上", tov + "件"], ["提供済の件数", tc + "件"]])
      + `<div class="an-box"><div class="an-ttl">日ごとの平均提供時間（会計から提供済まで）</div>${chart({ labels, bars: avgs, line: over, barName: "平均提供時間(分)", lineName: "20分以上の件数", yFmt: (v) => Math.round(v * 10) / 10, tip: (v) => v + "分", lineTip: (v) => v + "件" })}</div>`
      + `<div class="an-box"><div class="an-ttl">時間帯別の平均提供時間（この月）</div>${chart({ labels: hl.map((h) => h + "時"), bars: hl.map((h) => (hAgg[h] && hAgg[h].cnt ? hAgg[h].sum / hAgg[h].cnt : 0)), barName: "平均提供時間(分)", color: "#f08c1a", yFmt: (v) => Math.round(v * 10) / 10, tip: (v) => v.toFixed(1) + "分", h: 240 })}</div>`
      + `<div class="an-box"><div class="an-ttl">提供時間の内訳（この月）</div><div class="an-sc"><table class="an-t"><tr><th>提供時間</th><th>件数</th><th>割合</th></tr>${BL.map((l, i) => `<tr><td>${l}</td><td>${bk[i]}</td><td>${(div(bk[i], tc) * 100).toFixed(1)}%</td></tr>`).join("")}</table></div></div>`
      + (noList ? `<div class="an-box" style="font-size:12px;color:#8a7a68">※中央値は、この更新より前に集計した日(${noList}日)を含みません。会計を開いた日から順に、記録されます。</div>` : "")
      + `<div class="an-box"><div class="an-ttl">日別</div><div class="an-sc"><table class="an-t"><tr><th>日付</th><th>提供済</th><th>平均</th><th>中央値</th><th>最長</th><th>20分以上</th></tr>${rows.map((r) => `<tr><td>${t.month}/${r.d}(${WD[dow(r.k)]})</td><td>${r.sv.cnt}</td><td>${r.a.toFixed(1)}分</td><td>${(() => { const m = median(r.sv.list || []); return m == null ? "-" : m.toFixed(1) + "分"; })()}</td><td>${r.sv.max.toFixed(1)}分</td><td>${r.sv.over20}</td></tr>`).join("") || `<tr><td colspan="6">データがありません</td></tr>`}</table></div></div>`;
  }

  // ---------- スタイル・画面 ----------
  const st = document.createElement("style");
  st.textContent = `
  .an{flex:1;overflow-y:auto;background:#f4f4f4;-webkit-user-select:text;user-select:text}
  .an-top{background:#1ea4e0;color:#fff;display:flex;align-items:center;gap:8px;padding:8px 10px;flex-shrink:0}
  .an-top .bk{border:none;background:rgba(255,255,255,.2);color:#fff;border-radius:18px;padding:8px 14px;font-weight:700;font-size:14px}
  .an-tabs{display:flex;flex:1;max-width:620px;margin:0 auto;border:1px solid #fff;border-radius:6px;overflow:hidden}
  .an-tabs button{flex:1;border:none;background:#1ea4e0;color:#fff;padding:10px 4px;font-size:15px;font-weight:700;border-right:1px solid rgba(255,255,255,.6)}
  .an-tabs button:last-child{border-right:none}
  .an-tabs button.on{background:#fff;color:#1ea4e0}
  .an-in{max-width:1000px;margin:0 auto;padding:12px 14px 50px}
  .an-bar{display:flex;gap:8px;align-items:center;flex-wrap:wrap;background:#e9e9e9;border-radius:8px;padding:10px 12px;margin-bottom:12px}
  .an-sel{border:1px solid #ccc;border-radius:6px;padding:9px 10px;font-size:15px;background:#fff;font-family:inherit}
  .an-lk{border:none;background:none;color:#1587bd;font-weight:700;font-size:14px;text-decoration:underline}
  .an-msg{background:#e6f6ec;color:#2e9e5b;padding:8px 12px;border-radius:8px;margin-bottom:10px;font-weight:700;font-size:14px}
  .an-cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin-bottom:12px}
  .an-card{background:#fff;border-radius:10px;padding:12px 14px;border:1px solid #e2e2e2}
  .an-card div{font-size:12.5px;color:#777}.an-card b{font-size:21px}
  .an-box{background:#fff;border-radius:10px;border:1px solid #e2e2e2;padding:14px;margin-bottom:12px}
  .an-ttl{font-weight:800;font-size:16px;margin-bottom:8px;display:flex;gap:10px;align-items:center;flex-wrap:wrap}
  .an-lg{display:flex;gap:16px;justify-content:center;font-size:13px;color:#555;margin-top:2px}
  .an-lg i{display:inline-block;width:11px;height:11px;margin-right:5px;border-radius:2px}
  .an-sc{overflow-x:auto}
  .an-t{border-collapse:collapse;width:100%;font-size:14px;white-space:nowrap}
  .an-t th{background:#f0f0f0;padding:8px 10px;text-align:right;font-weight:700;border:1px solid #e0e0e0}
  .an-t td{padding:8px 10px;text-align:right;border:1px solid #eee}
  .an-t th:first-child,.an-t td:first-child{text-align:left}
  `;
  document.head.appendChild(st);

  window.viewAnalysis = function () {
    const tabs = [["sales", "売上"], ["items", "商品"], ["hours", "時間帯"], ["serve", "提供時間"]];
    let body = "";
    if (A.loading) body = `<div class="an-box" style="text-align:center;color:#777;padding:40px">読み込み中…</div>`;
    else body = A.tab === "sales" ? tabSales() : A.tab === "items" ? tabItems() : A.tab === "hours" ? tabHours() : tabServe();
    return `<div class="an-top"><button class="bk" onclick="go('board')">‹ レジ</button>
      <div class="an-tabs">${tabs.map((t) => `<button class="${A.tab === t[0] ? "on" : ""}" onclick="anTab('${t[0]}')">${t[1]}</button>`).join("")}</div><span style="width:60px"></span></div>
      <div class="an"><div class="an-in">${body}</div></div>`;
  };
})();
