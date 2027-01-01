// =====================================================================
//  レジ締め(売上報告) — 以前の「売上報告(dashi-close)」アプリの画面・計算ルールをそのまま引き継ぎ、
//  レジの会計データで分かる所は自動入力にしたもの。index.html から読み込まれます。
// =====================================================================
(function () {
  const WD = ["日", "月", "火", "水", "木", "金", "土"];
  const DENOMS = [10000, 5000, 1000, 500, 100, 50, 10, 5, 1];
  const DNAME = { 10000: "1万円札", 5000: "5千円札", 1000: "千円札", 500: "500円玉", 100: "100円玉", 50: "50円玉", 10: "10円玉", 5: "5円玉", 1: "1円玉" };
  // レジ金として残す枚数: 5千円札10枚、千円札25枚(5千円札が2枚以下なら35枚)、500円玉20枚、100円玉・50円玉は全部。残りは銀行入金(売上封筒金)
  const keepOf = (d, c5000) => (d === 5000 ? 10 : d === 1000 ? (c5000 <= 2 ? 35 : 25) : d === 500 ? 20 : (d === 100 || d === 50) ? Infinity : 0);
  const SAND_KW = ["卵サンド", "サーモン", "牛しぐれ", "うなぎ", "明太子"], DRINK_KW = ["コーヒー", "牛乳", "コヒ", "ホトコヒ", "ジンジャ", "オレンジ", "ラムネ", "サイダー", "ドリンク", "ビール"];
  function kindOf(name) {
    const p = state.products.find((x) => x.name === name), c = p ? p.category : "";
    if (c === "サンド") return "sand"; if (c === "ドリンク") return "drink"; if (c === "トッピング") return "";
    if (/増し|トッピング/.test(name)) return "";
    if (SAND_KW.some((k) => name.includes(k))) return "sand"; if (DRINK_KW.some((k) => name.includes(k))) return "drink"; return "";
  }
  window.regKind = kindOf;
  const RESET_CHECKS = ["入金をして通帳に丸を打ち、写真を撮影した", "丸を打った入金額とリセットする金額が一致している", "リセットする前の画面を撮影した", "2枚の写真と入金完了の報告をグループLINEに送った"];
  const DIFF_CHECKS = ["全てのお金を再チェックした", "100円棒銀の本数を確認した", "金庫の中のお金を確認した", "レジは全て会計済みになっている", "売上は全て反映されている"];
  const C = { date: null, loaded: false, f: {}, prev: { rest: 0, cum: 0, cumDet: {}, bar: null }, bud: { ok: false }, saved: false };

  const n0 = (v) => Math.max(0, Math.floor(Number(v) || 0));
  const n2 = (v) => Math.round(v).toLocaleString("ja-JP");
  const r2 = (v) => Math.round((Number(v) || 0) * 100) / 100;
  const $c = (id) => document.getElementById(id);
  function dinfo(d) { const x = new Date(d + "T00:00:00"); return { m: x.getMonth() + 1, d: x.getDate(), w: WD[x.getDay()], dow: x.getDay() }; }
  function shiftDate(d, k) { const x = new Date(d + "T00:00:00"); x.setDate(x.getDate() + k); return ymd(x); }
  function soldText() { return C.date === state.today ? soldNames() : (C.f.soldout || ""); }
  function soldNames() { return state.products.filter((p) => !p.archived && p.soldOutDate === state.today).map((p) => p.name).join("\n"); }

  // ---------- スタイル(以前の売上報告アプリの配色) ----------
  const st = document.createElement("style");
  st.textContent = `
  .cl{flex:1;overflow-y:auto;background:#F4F2EC;color:#1f1d1a;-webkit-user-select:text;user-select:text}
  .cl-in{max-width:720px;margin:0 auto;padding:14px 16px 60px}
  .cl .back{border:none;background:none;color:#8B6F4E;font-weight:700;font-size:15px;padding:6px 0}
  .cl .hd{display:flex;justify-content:space-between;align-items:center;margin-top:6px}
  .cl .hd small{letter-spacing:.14em;color:#8B6F4E;font-weight:700;font-size:13px}
  .cl .badge{background:#1f1d1a;color:#fff;border-radius:6px;padding:7px 14px;font-weight:700;font-size:15px;border:none;position:relative}
  .cl h1{margin:8px 0 10px;font-size:34px;font-weight:900;border-bottom:3px solid #1f1d1a;padding-bottom:12px}
  .cl .card{background:#FDFCF8;border:1px solid #DDD6C4;border-radius:14px;padding:16px;margin-bottom:12px}
  .cl .card h2{margin:0 0 10px;font-size:18px;font-weight:800;display:flex;justify-content:space-between;align-items:baseline;gap:8px}
  .cl .card h2 span{font-size:12px;font-weight:700;color:#8B6F4E;text-align:right}
  .cl .row{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:9px 0}
  .cl .row.sep{border-top:2px solid #1f1d1a;margin-top:6px;padding-top:12px}
  .cl .row.dash{border-top:1px dashed #DDD6C4}
  .cl .big{font-size:24px;font-weight:900}
  .cl .lab{color:#555;font-size:15px}
  .cl .in{border:1px solid #CFC7B2;border-radius:8px;padding:12px;font-size:18px;text-align:right;background:#fff;width:100%;font-family:inherit}
  .cl .in.l{text-align:left}
  .cl .cnt{display:flex;align-items:center;gap:8px;margin:8px 0}
  .cl .cnt .nm{width:92px;font-size:15px;color:#444}
  .cl .cnt .in{flex:1}
  .cl .cnt .u{width:22px;color:#777;font-size:14px}
  .cl .sub{font-size:12.5px;color:#8a8579;line-height:1.6}
  .cl .box{border:1px solid #DDD6C4;border-radius:12px;padding:12px 14px;margin:10px 0;background:#fff}
  .cl .box .t{display:flex;justify-content:space-between;font-weight:800;font-size:16px;border-bottom:1px solid #DDD6C4;padding-bottom:6px;margin-bottom:6px}
  .cl .chk{display:flex;align-items:center;gap:12px;padding:12px 4px;border-top:1px dashed #DDD6C4;font-size:16px;cursor:pointer}
  .cl .chk i{width:26px;height:26px;border:2px solid #9a948a;border-radius:7px;flex-shrink:0;display:flex;align-items:center;justify-content:center;font-style:normal;font-weight:900;color:#fff}
  .cl .chk.on i{background:#2F6F4E;border-color:#2F6F4E}
  .cl .warn{color:#B5541E;font-weight:700;font-size:14px;line-height:1.6;margin:8px 0}
  .cl .ok{color:#2F6F4E} .cl .ng{color:#B5541E}
  .cl .btn1{display:block;width:100%;border:none;border-radius:12px;padding:15px;font-size:16px;font-weight:800;background:#86694A;color:#fff;margin-top:8px;font-family:inherit}
  .cl .btn2{display:block;width:100%;border:1px solid #B5541E;border-radius:12px;padding:14px;font-size:15px;font-weight:800;background:#fff;color:#B5541E;margin-top:8px;font-family:inherit}
  .cl .btn3{display:block;width:100%;border:1.5px dashed #CFC7B2;border-radius:12px;padding:13px;font-size:15px;font-weight:700;background:#fff;color:#86694A;margin-top:8px;font-family:inherit}
  .cl .btn4{display:block;border:1px solid #86694A;border-radius:12px;padding:13px;font-size:15px;font-weight:800;background:#fff;color:#86694A;width:100%;font-family:inherit}
  .cl .prow{display:flex;gap:8px;align-items:center;margin:8px 0}
  .cl .prow .in{width:auto}
  .cl .x{border:none;background:none;color:#B5541E;font-size:20px;font-weight:800;padding:6px}
  .cl select.in{text-align:left}
  .cl a{color:#86694A;font-weight:700}
  `;
  document.head.appendChild(st);

  // ---------- 読み込み ----------
  async function loadDay(d) {
    const seq = (C.seq = (C.seq || 0) + 1);
    C.date = d; C.loaded = false; C.f = {}; C.saved = false; C.bud = { ok: false, loading: true }; C.callLog = null; C.callState = window.Callout ? "loading" : "none"; C.callAt = 0;
    render();
    // 画面に必要な「その日の締め」と「直近の締め(昨日レジ残り金・累計の引き継ぎ。休みがあっても最大10日さかのぼる)」だけを、並列で先に読む。
    // 人件費・予算(シフトのデータ)と声出し記録は裏で読み込み、揃った所から表示する(これらを待たずに画面を開く)
    const prevDays = Array.from({ length: 10 }, (_, i) => shiftDate(d, -(i + 1)));
    const [cl, ...prevDocs] = await Promise.all([Store.getDoc("closings", d), ...prevDays.map((x) => Promise.resolve(Store.getDoc("closings", x)).catch(() => null))]);
    if (seq !== C.seq) return;
    if (cl) { C.f = cl.form || {}; C.saved = true; }
    C.needStaff = !Array.isArray(C.f.staffHours);
    C.prev = { rest: Number(lsGet("reg_lastRest", "0")) || 0, cum: 0, cumDet: {}, bar: null, found: false };
    const p = prevDocs.find(Boolean);
    if (p) C.prev = { rest: (p.restTotal || 0) + ((p.post && p.post.cash) || 0), postCash: (p.post && p.post.cash) || 0, cum: p.cumAfter || 0, cumDet: p.cumAfterDetail || {}, bar: p.bar == null ? null : Number(p.bar), found: true, date: p.date };
    if (!Array.isArray(C.f.staffHours)) C.f.staffHours = [];
    if (C.f.soldout == null) C.f.soldout = (d === state.today ? "" : soldNames());
    C.loaded = true;
    render();
    loadBg(d, seq);
  }
  async function loadBg(d, seq) {
    const tasks = [];
    if (window.RegBudget) tasks.push((async () => {
      try {
        const r = await RegBudget.load(d);
        if (seq !== C.seq) return;
        C.bud = { ok: true, existing: r.existingClose };
        const ex = r.existingClose && Array.isArray(r.existingClose.staffHours) && r.existingClose.staffHours.length ? r.existingClose.staffHours : null;
        if (C.needStaff && ex && !(C.f.staffHours || []).length) C.f.staffHours = ex.map((x) => ({ name: x.name, hours: x.hours })); // 保存済みの報告があれば、その人・時間を表示(シフトからの自動入力はしない)
      } catch (e) { if (seq === C.seq) C.bud = { ok: false }; }
      bgPaint(seq);
    })());
    if (window.Callout) tasks.push((async () => {
      try { const n = await Callout.countUntil(d, ""); if (seq !== C.seq) return; C.callLog = n; C.callAt = Date.now(); C.callState = "ok"; }
      catch (e) { if (seq === C.seq) { C.callLog = null; C.callState = "err"; } }
      bgPaint(seq);
    })());
    await Promise.all(tasks);
  }
  function bgPaint(seq) {
    if (seq !== C.seq || state.view !== "close" || !C.loaded) return;
    const set = (id, h) => { const e = $c(id); if (e) e.innerHTML = h; };
    set("s-staff", sStaff()); set("s-wage", sWage()); set("s-call", sCall());
    refresh();
  }
  // 累計呼び込み回数: 声出し記録からの自動入力のみ(手で変更はできない)。記録を読めないときだけ、保存済みの値を表示
  function callN() {
    if (C.callLog != null) return C.callLog;
    if (C.f.callOut != null && C.f.callOut !== "") return n0(C.f.callOut);
    const ex = C.bud && C.bud.existing;
    return ex && ex.callOutCount != null ? n0(ex.callOutCount) : 0;
  }
  function sCall() {
    if (C.callState === "loading") return `<b style="font-size:16px;color:#9a948a">読み込み中…</b>`;
    if (C.callState === "err") return `<b class="big" style="font-size:20px">${callN()}回</b><div class="sub" style="text-align:right;color:#B5541E">声出し記録を読み込めませんでした</div>`;
    return `<b class="big" style="font-size:20px">${callN()}回</b>`;
  }
  function sWage() {
    if (!(C.bud && C.bud.ok)) return C.bud && C.bud.loading ? `<b style="font-size:16px;color:#9a948a">読み込み中…</b>` : `<b>—</b>`;
    return `<input class="in" type="number" inputmode="numeric" style="width:110px;text-align:right" value="${RegBudget.state.avgWage}" oninput="clWage(this.value)" onchange="clWageSave()" /> 円`;
  }
  function hSum() { return (C.f.staffHours || []).reduce((a, x) => a + (Number(x.hours) || 0), 0); }
  function sHsum() { return `${r2(hSum())}時間`; }

  function dayOrders(d) {
    const src = d === state.today ? state.orders : (d === state.histDate ? state.histOrders : []);
    return src.filter((o) => !o.voided);
  }
  
  // ---------- 計算 ----------
  function calc() {
    const f = C.f, orders = dayOrders(C.date);
    let sales = 0, excl = 0, profit = 0, servSum = 0, servCnt = 0, over20 = 0, over15 = 0;
    const late25 = [], nowMs = Date.now();
    const by = { cash: 0, card: 0, paypay: 0 };
    const prod = {};
    orders.forEach((o) => {
      const t = orderTotals(o);
      sales += t.incl; excl += t.excl; profit += t.excl - t.cost;
      const pb = payBy(o); Object.keys(pb).forEach((k) => { by[k] = (by[k] || 0) + pb[k]; });
      (o.items || []).forEach((i) => { prod[i.name] = (prod[i.name] || 0) + i.qty; });
      if (o.servedAt && !o.pre) { servSum += (o.servedAt - o.paidAt) / 60000; servCnt++; }
      const w = waitMin(o, nowMs); // 会計から提供まで(未提供の注文は、いま待っている時間)
      if (w != null) {
        if (w >= 15) over15++;
        if (w >= 20) over20++;
        if (w >= 25) late25.push({ id: o.id, no: o.no, min: Math.floor(w), at: o.paidAt, items: (o.items || []).map((i) => i.name + "×" + i.qty).join("、"), pending: !o.servedAt });
      }
    });
    const autoRows = Object.keys(prod).sort((a, b) => prod[b] - prod[a]).map((k) => ({ name: k, qty: prod[k] }));
    const rows = autoRows;
    let sand = 0, drink = 0;
    rows.forEach((r) => { const k = kindOf(r.name), q = n0(r.qty); if (k === "sand") sand += q; else if (k === "drink") drink += q; });
    // 紙幣・硬貨 → 本日銀行入金 / 本日レジ残り金
    const bankD = {}, restD = {}; let bank = 0, rest = 0;
    DENOMS.forEach((d) => {
      const c = n0(f["c" + d]); const keep = Math.min(c, keepOf(d, n0(f.c5000)));
      if (keep) { restD[d] = keep; rest += keep * d; }
      if (c - keep) { bankD[d] = c - keep; bank += (c - keep) * d; }
    });
    const cashAuto = by.cash || 0;
    const cash = cashAuto;
    const profitAuto = Math.round(profit);
    const profitFinal = profitAuto;
    const barEntered = f.bar !== undefined && f.bar !== "";
    const barUsed = barEntered && C.prev.bar != null ? Math.max(0, C.prev.bar - n0(f.bar)) : 0; // 棒銀の使用本数(前日より減った本数)
    const barAdd = barUsed * 5000;
    const left = cash + C.prev.rest + barAdd, right = bank + rest, diff = right - left; // 正=実際の金額が多い
    const cumBefore = C.prev.cum;
    const cumIncl = cumBefore + bank;
    const cumDet = {};
    DENOMS.forEach((d) => { const v = (C.prev.cumDet[d] || 0) + (bankD[d] || 0); if (v) cumDet[d] = v; });
    const cumAfter = f.deposited ? 0 : cumIncl;
    let bud = null;
    if (C.bud && C.bud.ok && window.RegBudget) {
      RegBudget.state.sales = excl; RegBudget.state.staffHours = f.staffHours || [];
      const hours = RegBudget.totalLaborHours(), labor = RegBudget.laborCost();
      bud = { excl, hours, labor, rate: excl > 0 ? labor / excl * 100 : 0, budget: RegBudget.effectiveBudget(), breakdown: RegBudget.budgetBreakdownText(), u: RegBudget.unitInfo(), monthBudget: RegBudget.state.monthBudget, wage: RegBudget.state.avgWage, list: RegBudget.cumulativeStaffList() };
    }
    return { orders, sales, excl, profit: profitFinal, profitAuto, by, cash, cashAuto, barEntered, barUsed, barAdd, autoRows, rows, sand, drink, bankD, restD, bank, rest, left, right, diff, cumBefore, cumIncl, cumDet, cumAfter,
      avgServe: servCnt ? servSum / servCnt : null, over15, over20, over25: late25.length, late25: late25.sort((a, b) => a.at - b.at), bud, bar: n0(f.bar), cumBeforeRaw: cumBefore };
  }
  const detLines = (m) => { const k = DENOMS.filter((d) => m[d]); return k.length ? k.map((d) => `${DNAME[d]} ${m[d]}枚`).join("、") : "なし"; };
  const isDepositDay = () => { const w = dinfo(C.date).dow; return w === 1 || w === 5; };

  // ---------- 報告文(LINE) ----------
  function reportText(r) {
    const di = dinfo(C.date), f = C.f;
    const ratio = r.sand ? (r.drink / r.sand * 100).toFixed(1) : "-";
    const L = [];
    L.push(`${di.m}/${di.d}(${di.w}) 売上報告`, `担当:${f.staff || ""}`, "");
    L.push(`総売上 ${yen(r.sales)}`, `　現金 ${yen(r.by.cash || 0)}`, `　クレジットカード ${yen(r.by.card || 0)}`, `　PayPay ${yen(r.by.paypay || 0)}`, `粗利総額 ${yen(Math.round(r.profit))}`, "");
    L.push(`昨日レジ残り金 ${yen(C.prev.rest)}`, "");
    L.push(`本日銀行入金 ${yen(r.bank)}`); DENOMS.filter((d) => r.bankD[d]).forEach((d) => L.push(`${DNAME[d]} ${r.bankD[d]}枚`));
    L.push("", `本日レジ残り金合計 ${yen(r.rest)}`); DENOMS.filter((d) => r.restD[d]).forEach((d) => L.push(`${DNAME[d]} ${r.restD[d]}枚`));
    L.push("", `100円棒銀 残り本数 ${r.bar}本`); if (r.barUsed > 0) L.push(`棒銀使用本数 ${r.barUsed}本`);
    L.push("", `レジ金差異 ${yen(r.diff)}`, "");
    L.push(`累計銀行入金 ${yen(r.cumIncl)}`); DENOMS.filter((d) => r.cumDet[d]).forEach((d) => L.push(`${DNAME[d]} ${r.cumDet[d]}枚`));
    L.push("", "商品点数"); r.rows.forEach((x) => { if (n0(x.qty)) L.push(`${x.name} ${n0(x.qty)}個`); });
    L.push("", `ドリンク比率 = サンド系${r.sand}個 / ドリンク系${r.drink}個 = ${ratio}%`);
    if (r.avgServe != null) L.push("", `平均提供時間 ${r.avgServe.toFixed(1)}分`);
    if (r.bud) {
      const b = r.bud;
      L.push("", "クローズ定時報告致します。", `売上（税抜）：${n2(b.excl)}`, `予算：${n2(b.budget)}（${b.breakdown}）`, `予算達成率：${b.budget > 0 ? (b.excl / b.budget * 100).toFixed(1) : "0.0"}%`);
      L.push(`人件費：${n2(b.labor)}`, `退勤までの予測労働時間：${r2(b.hours)}時間`);
      if (b.list.length) { L.push("【出勤者】"); b.list.forEach((x) => L.push(`${x.name}：${r2(x.hours)}時間`)); }
      L.push(`人件費率：${b.rate.toFixed(1)}%`);
    }
    L.push(`15分オーバー　${r.over15}件`, `20分オーバー　${r.over20}件`, `25分オーバー　${r.over25}件`);
    r.late25.forEach((x) => L.push(`　・${x.no}（${hm(x.at)}会計・${x.min}分${x.pending ? "・未提供" : ""}）理由：${String((f.lateReasons || {})[x.id] || "").trim() || "（未入力）"}`));
    L.push(`累計呼び込み回数(77db以上)　${callN()}回`, "欠品商品");
    if (soldText().trim()) L.push(soldText().trim());
    if (f.note && f.note.trim()) L.push("", f.note.trim());
    return L.join("\n");
  }

  // ---------- GAS直書き込み(失敗したら端末に残して再送) ----------
  const RQ = "regRawQueue";
  const rqGet = () => { try { return JSON.parse(localStorage.getItem(RQ) || "[]"); } catch (e) { return []; } };
  const rqSet = (a) => { try { localStorage.setItem(RQ, JSON.stringify(a)); } catch (e) {} };
  let rqBusy = false;
  async function rqFlush() {
    if (rqBusy || !window.REG_API_URL) return; rqBusy = true;
    try {
      let q = rqGet();
      while (q.length) {
        const it = q[0];
        const res = await fetch(window.REG_API_URL, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify({ action: "set", key: it.key, value: JSON.stringify(it.value) }) });
        const j = await res.json(); if (!j || !j.ok) throw new Error("bad");
        q = rqGet().filter((x) => x.key !== it.key || JSON.stringify(x.value) !== JSON.stringify(it.value)); rqSet(q);
      }
    } catch (e) {} finally { rqBusy = false; }
  }
  function rawSet(key, value) { const q = rqGet().filter((x) => x.key !== key); q.push({ key, value }); rqSet(q); rqFlush(); }
  setInterval(rqFlush, 20000); window.addEventListener("online", rqFlush);

  // ---------- 部品 ----------
  const chkRow = (key, label) => `<div class="chk ${C.f[key] ? "on" : ""}" onclick="clTog('${key}')"><i>${C.f[key] ? "✓" : ""}</i><span>${label}</span></div>`;
  const cntRow = (d) => `<div class="cnt"><span class="nm">${DNAME[d]}</span><input class="in" type="number" inputmode="numeric" placeholder="0" value="${C.f["c" + d] || ""}" oninput="clSet('c${d}',this.value)" /><span class="u">枚</span></div>`;

  function sBd(r) {
    return `<div class="box"><div class="t"><span>🏦 本日銀行入金</span><span>${yen(r.bank)}</span></div><div class="sub">${detLines(r.bankD)}</div></div>
      <div class="box"><div class="t"><span>💴 本日レジ残り金合計</span><span>${yen(r.rest)}</span></div><div class="sub">${detLines(r.restD)}</div></div>
      <div class="sub" style="font-weight:800;color:#1f1d1a;margin-top:12px;font-size:14px">袋の確認</div>
      ${chkRow("bag0", "銀行入金分を袋に入れた")}${chkRow("bag1", "レジ金を別の袋に分けて入れた")}`;
  }
  function sDiff(r) {
    const d = r.diff;
    return `<div class="sub">現金売上 + 昨日レジ残り金 　=　 銀行入金 + レジ残り金合計</div>
      <div style="margin-top:6px;font-size:16px;line-height:1.9">${yen(r.cash)} + ${yen(C.prev.rest)}${r.barAdd ? ` + 棒銀${r.barUsed}本×¥5,000(${yen(r.barAdd)})` : ""} = ${yen(r.left)}<br>${yen(r.bank)} + ${yen(r.rest)} = ${yen(r.right)}</div>
      <div class="row sep"><b>レジ金差異</b><b class="big ${d === 0 ? "ok" : "ng"}">${yen(d)}</b></div>
      ${d !== 0 ? `<div class="warn">${d > 0 ? "実際の金額が多い状態です。" : "実際の金額が足りない状態です。"}下の確認項目を全てチェックしてください。</div>
        <div class="box"><div class="t"><span>差異が出たときの確認</span></div>${DIFF_CHECKS.map((t, i) => chkRow("dc" + i, t)).join("")}</div>` : ""}`;
  }
  function sCum(r) {
    const dep = isDepositDay(), f = C.f;
    let act;
    if (f.deposited) {
      act = `<div class="warn ok" style="color:#2F6F4E">✓ リセット済みです（保存すると累計が0円になります）</div><button class="btn2" onclick="clUndoReset()">リセットを取り消す</button>`;
    } else if (f.resetOpen) {
      act = `<div class="box"><div class="t"><span>リセット前の確認（全て必須）</span></div>${RESET_CHECKS.map((t, i) => chkRow("rc" + i, t)).join("")}</div>
        <button class="btn1" ${RESET_CHECKS.every((_, i) => f["rc" + i]) ? "" : "disabled style=\"opacity:.4\""} onclick="clReset()">リセットを確定する（${yen(r.cumIncl)}）</button><button class="btn3" onclick="clTog('resetOpen')">やめる</button>`;
    } else {
      act = dep ? `<button class="btn1" onclick="clTog('resetOpen')">銀行入金完了 → 累計をリセット</button><button class="btn3" onclick="clTog('resetOpen')">累計銀行入金をリセット（入金日以外）</button>`
        : `<button class="btn2" onclick="clTog('resetOpen')">累計銀行入金をリセット</button>`;
    }
    return `<h2>累計銀行入金 <span>${dep ? "本日は入金日(月・金)です" : "入金日は月・金です"}</span></h2>
      <div class="row dash"><span class="lab">本日分を除く累計</span><b class="big" style="font-size:20px">${yen(r.cumBefore)}</b></div>
      <div class="row sep"><b>本日分を含む累計</b><b class="big">${yen(r.cumIncl)}</b></div>
      <div class="sub" style="margin:8px 0">▶ 紙幣・硬貨の内訳: ${detLines(r.cumDet)}</div>${act}`;
  }
  function sRatio(r) {
    return `<div class="row dash"><span class="lab">サンド系 合計</span><b class="big" style="font-size:20px">${r.sand}個</b></div>
      <div class="row dash"><span class="lab">ドリンク系 合計</span><b class="big" style="font-size:20px">${r.drink}個</b></div>
      <div class="row sep"><b>ドリンク比率</b><b class="big">${r.sand ? (r.drink / r.sand * 100).toFixed(1) + "%" : "—"}</b></div>`;
  }
  function sProdRows(r) {
    return r.rows.length ? r.rows.map((x) => `<div class="row dash"><span class="lab" style="flex:1">${esc(x.name)}</span><b style="font-size:18px">${x.qty}個</b></div>`).join("") : `<div class="sub">まだ会計がありません。</div>`;
  }
  function sSales(r) {
    return `<div class="row"><span class="lab">現金売上</span><b style="font-size:20px">${yen(r.cash)}</b></div>
      <div class="row dash"><span class="lab">クレカ売上</span><b style="font-size:18px">${yen(r.by.card || 0)}</b></div>
      <div class="row dash"><span class="lab">PayPay売上</span><b style="font-size:18px">${yen(r.by.paypay || 0)}</b></div>
      <div class="row sep"><b>総売上</b><b class="big">${yen(r.sales)}</b></div>
      <div class="row dash"><span class="lab">粗利総額（税抜売上−原価）</span><b style="font-size:20px">${yen(Math.round(r.profit))}</b></div>
      <div class="row dash"><span class="lab">会計数 / 平均提供時間</span><b style="font-size:16px">${r.orders.length}件 / ${r.avgServe == null ? "-" : r.avgServe.toFixed(1) + "分"}</b></div>`;
  }
  function sBud(r) {
    const b = r.bud;
    if (!b && C.bud && C.bud.loading) return `<div class="sub">人件費・予算のデータを読み込み中…</div>`;
    if (!b) return `<div class="sub">シフト・予算データを読み込めませんでした（オフラインの可能性があります）。通信が戻ってからこの画面を開き直すと表示されます。</div>`;
    const ok = b.u && b.u.ok;
    return `<div class="row dash"><span class="lab">人件費（平均時給 ${n2(b.wage)}円 × 予測労働時間 ${r2(b.hours)}h）</span><b>${yen(b.labor)}</b></div>
      <div class="row dash"><span class="lab">人件費率（税抜売上比）</span><b>${b.rate.toFixed(1)}%</b></div>
      <div class="row dash"><span class="lab">予算（${esc(b.breakdown)}）</span><b>${yen(b.budget)}</b></div>
      <div class="row dash"><span class="lab">予算達成率（税抜売上 ${yen(b.excl)}）</span><b>${b.budget > 0 ? (b.excl / b.budget * 100).toFixed(1) : "0.0"}%</b></div>
      <div class="row dash"><span class="lab">予算判定（労働時間あたり）</span><b class="${ok ? "ok" : "ng"}">${b.budget > 0 ? (ok ? "達成" : "未達成") : "予算未設定"}</b></div>
      ${b.monthBudget > 0 ? "" : `<div class="sub">この月の月予算が未登録です（シフト管理サイトで登録すると予算が出ます）。</div>`}`;
  }
  function sStaff() {
    const dir = (window.RegBudget && RegBudget.state.staffDirectory) || [];
    return (C.f.staffHours || []).map((x, i) => `<div class="prow"><select class="in" style="flex:2" onchange="clStaff(${i},'name',this.value)"><option value=""></option>${dir.map((nm) => `<option ${nm === x.name ? "selected" : ""}>${esc(nm)}</option>`).join("")}${x.name && !dir.includes(x.name) ? `<option selected>${esc(x.name)}</option>` : ""}</select>
      <input class="in" style="flex:1" type="number" step="0.25" inputmode="decimal" placeholder="予測の時間" value="${x.hours === 0 || x.hours ? x.hours : ""}" oninput="clStaff(${i},'hours',this.value)" /><button class="x" onclick="clStaffDel(${i})">✕</button></div>`).join("")
      + `<button class="btn3" onclick="clStaffAdd()">＋ スタッフを追加</button>`;
  }

  function sExch(r) {
    if (!r.barEntered) return `<div class="sub">棒銀の残り本数を入力してください（必須）。</div>`;
    const rows = [];
    if (r.bar <= 1) rows.push(`<div class="warn">⚠ 100円棒銀が残り${r.bar}本です。両替してください。</div>`);
    rows.push(`<div class="row dash"><span class="lab">棒銀の使用本数（前日より減った本数）</span><b>${C.prev.bar == null ? "—（前日の記録なし）" : r.barUsed + "本"}</b></div>`);
    return rows.join("");
  }
  function missing(r) {
    const m = [], f = C.f;
    if (!(r.profit > 0)) m.push("粗利総額");
    if (!r.barEntered) m.push("100円棒銀 残り本数");
    if (!r.rows.some((x) => String(x.name || "").trim() && n0(x.qty) > 0)) m.push("商品点数（名前と数量の入った行を1つ以上）");
    if (!f.bag0 || !f.bag1) m.push("袋の確認");
    if (r.diff !== 0 && !DIFF_CHECKS.every((_, i) => f["dc" + i])) m.push("差異が出たときの確認項目");
    const noWhy = r.late25.filter((x) => !String((f.lateReasons || {})[x.id] || "").trim()).length;
    if (noWhy) m.push(`25分以上かかった注文の理由（あと${noWhy}件）`);
    return m;
  }
  function sMiss(r) {
    const m = missing(r);
    return m.length ? `<div class="warn">保存するには次が必要です：${m.join("、")}</div>` : "";
  }
  function sText(r) { return esc(reportText(r)); }
  function sLate(r) {
    if (!r.late25.length) return `<div class="sub" style="color:#2F6F4E;font-weight:700">✓ 25分以上かかった注文はありません。</div>`;
    return `<div class="warn">⚠ 25分以上かかった注文が ${r.late25.length}件 あります。それぞれ理由を入力してください（入力しないと保存できません）。</div>` + r.late25.map((x) => {
      const v = (C.f.lateReasons || {})[x.id] || "";
      return `<div class="box"><div class="t"><span>${esc(x.no)}　${hm(x.at)}会計</span><span class="ng">${x.min}分${x.pending ? "（未提供）" : ""}</span></div><div class="sub">${esc(x.items)}</div>
        <textarea class="in l" style="height:56px;margin-top:6px" placeholder="例：サンドの仕込み切れ／団体で注文が重なった" oninput="clLate('${x.id}',this.value)">${esc(v)}</textarea></div>`;
    }).join("");
  }

  // ---------- 画面更新(入力中のフォームは作り直さない) ----------
  function refresh() {
    const r = calc();
    const set = (id, h) => { const e = $c(id); if (e) e.innerHTML = h; };
    set("s-sales", sSales(r)); set("s-prodrows", sProdRows(r)); set("s-bd", sBd(r)); set("s-diff", sDiff(r)); set("s-cum", sCum(r)); set("s-ratio", sRatio(r)); set("s-bud", sBud(r)); set("s-exch", sExch(r)); set("s-miss", sMiss(r)); set("s-text", sText(r));
    set("s-hsum", sHsum());
    const sig = r.late25.map((x) => x.id).join(","); if (sig !== C.lateSig) { C.lateSig = sig; set("s-late", sLate(r)); } // 入力中の欄は作り直さない
    const sb = $c("s-save"); if (sb) sb.disabled = missing(r).length > 0;
    const a = $c("tb"), b = $c("tr"); if (a) a.textContent = yen(r.bank); if (b) b.textContent = yen(r.rest);
    const sv = $c("s-save"); if (sv) sv.textContent = C.saved ? "✓ 保存済み（もう一度保存する）" : "本日の報告を保存";
  }
  window.clRefresh = refresh;
  window.clSet = (k, v) => { C.f[k] = v; C.saved = false; refresh(); };
  window.clTog = (k) => { C.f[k] = !C.f[k]; C.saved = false; refresh(); };
  window.clReset = () => { C.f.deposited = true; C.f.resetOpen = false; C.saved = false; refresh(); };
  window.clUndoReset = () => { C.f.deposited = false; [0, 1, 2, 3].forEach((i) => { C.f["rc" + i] = false; }); C.saved = false; refresh(); };
  window.clDate = (d) => { if (!d) return; state.histDate = d; subscribeHist(); loadDay(d); };
  function ensureProd() { if (!C.f.prodEdited) { C.f.prod = calc().autoRows.map((x) => ({ ...x })); C.f.prodEdited = true; } }
  window.clProd = (i, k, v) => { ensureProd(); C.f.prod[i][k] = v; C.saved = false; refresh(); };
  window.clProdDel = (i) => { ensureProd(); C.f.prod.splice(i, 1); C.saved = false; $c("s-prodrows").innerHTML = sProdRows(calc()); refresh(); };
  window.clProdAdd = () => { ensureProd(); C.f.prod.push({ name: "", qty: 1 }); C.saved = false; $c("s-prodrows").innerHTML = sProdRows(calc()); refresh(); };
  window.clProdReset = () => { C.f.prodEdited = false; C.f.prod = null; $c("s-prodrows").innerHTML = sProdRows(calc()); refresh(); };
  window.clStaff = (i, k, v) => { C.f.staffHours[i][k] = v; C.saved = false; refresh(); };
  window.clStaffAdd = () => { C.f.staffHours.push({ name: "", hours: "" }); $c("s-staff").innerHTML = sStaff(); };
  window.clStaffDel = (i) => { C.f.staffHours.splice(i, 1); $c("s-staff").innerHTML = sStaff(); refresh(); };
  window.clLate = (id, v) => { C.f.lateReasons = C.f.lateReasons || {}; C.f.lateReasons[id] = v; C.saved = false; refresh(); };
  window.clWage = (v) => { if (window.RegBudget) { RegBudget.state.avgWage = Number(v) || 0; C.saved = false; refresh(); } };
  window.clWageSave = () => { if (window.RegBudget) rawSet("regAvgWage", RegBudget.state.avgWage); /* レジ締め専用(定時報告の平均時給とは別) */ };
  window.clPrevRest = (v) => { C.prev.rest = n0(v); C.saved = false; refresh(); };

  window.clCopy = async () => {
    const t = reportText(calc());
    try { await navigator.clipboard.writeText(t); toast("コピーしました。LINEに貼り付けてください", null, 3000); }
    catch (e) { showModal(`<h3>報告文</h3><textarea class="inp" style="height:320px" readonly>${esc(t)}</textarea><div class="row-btns" style="margin-top:10px"><button class="btn pri" onclick="closeModal()">閉じる</button></div>`); }
  };
  window.clSave = async () => {
    if (window.Callout) { try { C.callLog = await Callout.countUntil(C.date, ""); C.callAt = Date.now(); C.callState = "ok"; } catch (e) {} }
    const r = calc();
    const miss = missing(r);
    if (miss.length) { toast("保存できません：" + miss.join("、"), null, 4500, true); return; }
    Store.set("closings", C.date, { date: C.date, form: C.f, sales: r.sales, cashSales: r.cash, by: { cash: Math.round(r.by.cash || 0), card: Math.round(r.by.card || 0), paypay: Math.round(r.by.paypay || 0) }, profit: Math.round(r.profit), restTotal: r.rest, bankToday: r.bank, diff: r.diff,
      excl: Math.round(r.excl), post: null, teijiRep: null, staff: C.f.staff || "", prevRest: C.prev.rest, bar: r.bar, barUsed: r.barUsed, coins: DENOMS.reduce((a, d) => { a[d] = n0(C.f["c" + d]); return a; }, {}), products: r.rows,
      cumBefore: r.cumBefore, cumIncl: r.cumIncl, cumAfter: r.cumAfter, cumAfterDetail: C.f.deposited ? {} : r.cumDet, cumBackup: C.f.deposited ? { cum: r.cumIncl, det: r.cumDet } : null, resetAt: C.f.deposited ? Date.now() : null, lastDate: C.date, avgServe: r.avgServe, sand: r.sand, drink: r.drink, savedAt: Date.now() });
    lsSet("reg_lastRest", String(r.rest));
    if (r.bud && C.bud.ok) {
      const b = r.bud, u = b.u, ex = C.bud.existing || {};
      const rep = { ...ex, sales: Math.round(b.excl), over15Count: String(r.over15), overCount: String(r.over20), over25Count: String(r.over25), callOutCount: String(callN()),
        missingItems: soldText(), staffHours: (C.f.staffHours || []).filter((x) => x.name).map((x) => ({ name: x.name, hours: String(x.hours === "" ? 0 : x.hours) })), source: "register" };
      if (b.excl > 0 && b.budget > 0) {
        rep.final = { sales: Math.round(b.excl), budget: b.budget, hours: r2(b.hours), labor: Math.round(b.labor), plannedHours: u.planned, budgetPlanned: b.budget, budgetActual: Math.round(u.hours * u.budgetUnit),
          budgetUnit: Math.round(u.budgetUnit), salesUnit: Math.round(u.salesUnit), achievedByAmount: b.excl >= b.budget, achieved: u.ok };
      } else delete rep.final;
      rawSet("teijiReport:" + C.date + ":close", rep);
      Store.patch("closings", C.date, { teijiRep: rep });
    }
    syncCl = null;
    try { setTimeout(() => window.freeeSync && window.freeeSync(), 3000); } catch (e) {}
    C.saved = true; refresh(); toast("レジ締めを保存しました（翌日の「昨日レジ残り金」・累計に引き継がれます）", null, 3500);
  };

  // スプレッドシート貼り付け用
  window.clSheet = () => {
    const to = C.date, from = shiftDate(to, -6);
    showModal(`<h3>スプレッドシート貼り付け用</h3><p class="note">日付の範囲（30日前まで）を選び、売上だけ・粗利だけを別々にコピーできます。</p>
      <div class="grid2"><div><label class="field">開始</label><input class="inp" id="sh_from" type="date" value="${from}" /></div><div><label class="field">終了</label><input class="inp" id="sh_to" type="date" value="${to}" /></div></div>
      <div class="row-btns" style="margin-top:12px"><button class="btn" style="flex:1" onclick="closeModal()">閉じる</button><button class="btn pri" onclick="clSheetGo('sales')">売上をコピー</button><button class="btn pri" onclick="clSheetGo('profit')">粗利をコピー</button></div><div id="sh_out"></div>`);
  };
  window.clSheetGo = async (kind) => {
    let a = $c("sh_from").value; const b = $c("sh_to").value; if (!a || !b || a > b) return;
    const lim = shiftDate(ymd(), -30); if (a < lim) a = lim;
    const vals = []; let d = a, guard = 0;
    while (d <= b && guard++ < 40) {
      const c = await Store.getDoc("closings", d);
      vals.push(c ? (kind === "profit" ? (c.profit || 0) + ((c.post && c.post.profit) || 0) : (c.sales || 0) + ((c.post && c.post.incl) || 0)) : "");
      d = shiftDate(d, 1);
    }
    const t = vals.join("\n");
    $c("sh_out").innerHTML = `<p class="note" style="margin-top:10px">${a}〜${b}の${kind === "profit" ? "粗利" : "売上"}（1日1行・未保存の日は空行）</p><textarea class="inp" style="height:160px" readonly>${esc(t)}</textarea>`;
    try { await navigator.clipboard.writeText(t); toast("コピーしました", null, 2000); } catch (e) {}
  };

  // ---------- 締め保存後の会計(当日の売上に加算 / 現金はレジ残り金に加算) ----------
  let syncCl = null, syncAt = 0, syncBusy = false;
  async function syncPostClose() {
    if (syncBusy) return; syncBusy = true;
    try {
      const day = state.today;
      if (!syncCl || syncCl.date !== day || Date.now() - syncAt > 60000) { syncCl = await Store.getDoc("closings", day); syncAt = Date.now(); }
      const cl = syncCl;
      if (!cl || cl.excl == null) return;
      let incl = 0, excl = 0, profit = 0, cash = 0; const mb = { cash: 0, card: 0, paypay: 0 };
      state.orders.filter((o) => !o.voided).forEach((o) => { const t = orderTotals(o); incl += t.incl; excl += t.excl; profit += t.excl - t.cost; const pb = payBy(o); cash += pb.cash || 0; Object.keys(pb).forEach((k) => { mb[k] = (mb[k] || 0) + pb[k]; }); });
      const cb = cl.by || { cash: cl.cashSales || 0, card: 0, paypay: 0 };
      const post = { incl: incl - (cl.sales || 0), excl: excl - (cl.excl || 0), profit: Math.round(profit - (cl.profit || 0)), cash: cash - (cl.cashSales || 0), card: (mb.card || 0) - (cb.card || 0), paypay: (mb.paypay || 0) - (cb.paypay || 0) };
      const old = cl.post || { incl: 0, excl: 0, profit: 0, cash: 0, card: 0, paypay: 0 };
      if (post.incl === old.incl && post.excl === old.excl && post.cash === old.cash && post.profit === old.profit && (post.card || 0) === (old.card || 0) && (post.paypay || 0) === (old.paypay || 0)) return;
      const val = (post.incl || post.excl || post.cash || post.profit || post.card || post.paypay) ? post : null;
      Store.patch("closings", day, { post: val });
      syncCl = { ...cl, post: val };
      // シフト管理アプリの予算達成判定に使う報告も、当日の売上(税抜)に直す
      if (cl.teijiRep) {
        const rep = { ...cl.teijiRep, sales: Math.round((cl.excl || 0) + post.excl) };
        if (rep.final) {
          const f = { ...rep.final }; f.sales = rep.sales;
          f.salesUnit = f.hours > 0 ? Math.round(f.sales / f.hours) : 0;
          f.achievedByAmount = f.sales >= f.budget;
          f.achieved = f.budgetUnit > 0 && f.hours > 0 && f.sales / f.hours >= f.budgetUnit;
          rep.final = f;
        }
        rawSet("teijiReport:" + day + ":close", rep);
      }
      if (state.view === "close") refresh();
    } catch (e) {} finally { syncBusy = false; }
  }
  setInterval(syncPostClose, 6000);
  setInterval(async () => {
    if (state.view !== "close" || !C.loaded || !window.Callout || C.date !== state.today || Date.now() - (C.callAt || 0) < 60000) return;
    try { C.callLog = await Callout.countUntil(C.date, ""); C.callAt = Date.now(); C.callState = "ok"; const e = $c("s-call"); if (e) e.innerHTML = sCall(); } catch (e) {}
  }, 15000);

  // ---------- 画面 ----------
  window.viewClose = function () {
    if (C.date === null) { C.date = state.today; setTimeout(() => loadDay(state.today), 0); }
    if (!C.loaded) return `<div class="cl"><div class="cl-in"><button class="back" onclick="go('board')">‹ 戻る</button><p class="sub" style="padding:30px 0">読み込み中…</p></div></div>`;
    const r = calc(), di = dinfo(C.date), f = C.f;
    return `<div class="cl"><div class="cl-in">
      <button class="back" onclick="go('board')">‹ レジに戻る</button>
      <div class="hd"><small>DAILY CASH REPORT</small><label class="badge">${di.m}/${di.d}(${di.w})<input type="date" value="${C.date}" onchange="clDate(this.value)" style="position:absolute;inset:0;opacity:0;width:100%;height:100%" /></label></div>
      <h1>売上報告</h1>
      <div class="sub" style="margin:-4px 0 10px">日付のバッジをタップすると、別の日の締めを開けます。${state.today !== C.date ? "（過去の日を表示中）" : ""}</div>
      <div class="card"><h2>担当者</h2><input class="in l" placeholder="氏名を入力" value="${esc(f.staff || "")}" oninput="clSet('staff',this.value)" /></div>
      <div class="card"><h2>売上 <span>レジの会計から自動集計</span></h2><div id="s-sales">${sSales(r)}</div>
        <div class="sub" style="margin-top:8px">保存した後に入った会計は、当日の売上として扱われ、シフト管理アプリの予算判定にも自動で反映されます。現金の分は、翌日の「昨日レジ残り金」に自動で加算されます。</div>
</div>
      <div class="card"><h2>スプレッドシート貼り付け用 <span>日付範囲を選んでコピー(過去30日以内)</span></h2><button class="btn4" onclick="clSheet()">開く</button></div>
      <div class="card"><h2>レジ残り金</h2><div class="row"><span class="lab">昨日レジ残り金</span>${C.prev.found ? `<b class="big" style="font-size:22px">${yen(C.prev.rest)}</b></div>
        <div class="sub">前回保存した報告（${esc(C.prev.date || "")}）のレジ残り金が自動で入っています。${C.prev.postCash ? `締め後の現金売上 ${yen(C.prev.postCash)} も加算済みです。` : ""}</div>` : `<span style="width:55%"><input class="in" type="number" inputmode="numeric" value="${C.prev.rest}" oninput="clPrevRest(this.value)" /></span></div>
        <div class="sub">前回の保存データが見つかりません。今回だけ手入力してください。</div>`}</div>
      <div class="card"><h2>本日の紙幣・硬貨枚数</h2>${DENOMS.map(cntRow).join("")}
        <div class="row dash"><span class="lab">本日銀行入金</span><b class="big" id="tb">${yen(r.bank)}</b></div><div class="row dash"><span class="lab">本日レジ残り金合計</span><b class="big" id="tr">${yen(r.rest)}</b></div>
        <div class="sub">5千円札5枚・千円札25枚・500円玉20枚・100円玉・50円玉はレジ金として残り、それ以外は銀行入金（売上封筒金）に入ります。</div></div>
      <div class="card"><h2>本日の銀行入金・レジ残り金 内訳</h2><div id="s-bd">${sBd(r)}</div></div>
      <div class="card"><h2>両替指示 <span>棒銀の残り本数を入力（必須）</span></h2><div class="row"><span class="lab">100円棒銀 残り本数</span><span style="width:50%"><input class="in" type="number" inputmode="numeric" placeholder="0" value="${f.bar === undefined ? "" : f.bar}" oninput="clSet('bar',this.value)" /></span></div><div id="s-exch">${sExch(r)}</div></div>
      <div class="card"><h2>レジ金差異</h2><div id="s-diff">${sDiff(r)}</div></div>
      <div class="card" id="s-cum">${sCum(r)}</div>
      <div class="card"><h2>商品点数 <span>レジの会計から自動集計</span></h2><div id="s-prodrows">${sProdRows(r)}</div></div>
      <div class="card"><h2>ドリンク比率 <span>サンドメニューに対するドリンクの割合</span></h2><div id="s-ratio">${sRatio(r)}</div></div>
      <div class="card"><h2>人件費・予算 <span>定時報告と同じ計算</span></h2>
        <div class="sub">人件費＝平均時給×退勤までの予測労働時間の合計で概算します。</div>
        <div class="row"><span class="lab">人件費計算用 平均時給<br><span class="sub">レジ締め用の設定です（定時報告アプリとは別に、ここで決めます）</span></span><span id="s-wage" style="text-align:right">${sWage()}</span></div>
        <div style="background:#FFF1DC;border:2px solid #B5541E;border-radius:12px;padding:12px;margin:10px 0">
          <div style="font-size:19px;font-weight:900;color:#B5541E">⏱ 退勤までの予測労働時間</div>
          <div class="sub" style="margin:2px 0 8px">各スタッフが<b>退勤するまで</b>の労働時間の<b>予測</b>を入力してください（人を選んで、予測の時間を入れます）。</div>
          <div id="s-staff">${sStaff()}</div>
          <div class="row dash" style="margin-top:6px"><span class="lab" style="font-weight:800;color:#B5541E">予測労働時間の合計</span><b id="s-hsum" style="font-size:24px;color:#B5541E">${sHsum()}</b></div>
        </div>
        <div id="s-bud" style="margin-top:8px">${sBud(r)}</div></div>
      <div class="card"><h2>報告項目</h2>
        <div class="row"><span class="lab">15分オーバー（件）<br><span class="sub">会計から提供済までの時間から自動</span></span><b class="big" style="font-size:20px">${r.over15}件</b></div>
        <div class="row dash"><span class="lab">20分オーバー（件）<br><span class="sub">会計から提供済までの時間から自動</span></span><b class="big" style="font-size:20px">${r.over20}件</b></div>
        <div class="row dash"><span class="lab">25分オーバー（件）<br><span class="sub">25分以上は、下の「遅れの理由」の入力が必要です</span></span><b class="big" style="font-size:20px;${r.over25 ? "color:#B5541E" : ""}">${r.over25}件</b></div>
        <div class="row dash"><span class="lab">累計呼び込み回数(77db以上)<br><span class="sub">🎤 声出し記録から自動入力（変更はできません。訂正は声出し記録サイトで）</span></span><span id="s-call" style="text-align:right">${sCall()}</span></div>
        <div class="row dash"><span class="lab">欠品商品<br><span class="sub">売切設定から自動</span></span><b style="font-size:16px;text-align:right;white-space:pre-wrap">${esc(soldText() || "なし")}</b></div>
        <div class="sub" style="margin-top:8px">特記事項</div><textarea class="in l" style="height:60px;margin-top:4px" placeholder="メモ" oninput="clSet('note',this.value)">${esc(f.note || "")}</textarea></div>
      <div class="card"><h2>25分以上の遅れの理由 <span>クローズ時に入力</span></h2><div id="s-late">${(C.lateSig = r.late25.map((x) => x.id).join(","), sLate(r))}</div></div>
      <div id="s-miss">${sMiss(r)}</div>
      <button class="btn1" id="s-save" style="font-size:18px;padding:18px" ${missing(r).length ? "disabled" : ""} onclick="clSave()">${C.saved ? "✓ 保存済み（もう一度保存する）" : "本日の報告を保存"}</button>
      <button class="btn4" style="margin-top:10px;font-size:16px;padding:15px" onclick="clCopy()">📋 クローズ報告をコピー（LINE用）</button>
      <div class="card" style="margin-top:14px"><h2>LINE報告用テキスト <span>下のボタンでコピーできます</span></h2><div id="s-text" style="white-space:pre-wrap;font-size:14px;line-height:1.7;user-select:text;-webkit-user-select:text">${sText(r)}</div><button class="btn4" style="margin-top:10px" onclick="clCopy()">📋 コピーする</button></div>
      <div style="height:30px"></div>
    </div></div>`;
  };

  // 画面を開く時に、その日の会計を購読
  const _go = window.go;
  window.go = function (v) { if (v === "close") { C.date = null; C.loaded = false; state.histDate = state.today; subscribeHist(); } _go(v); };
  // 他の端末の会計が届いたら、レジ締めの集計も更新(入力中は触らない)
  setInterval(() => { if (state.view === "close" && C.loaded && !(document.activeElement && document.activeElement.matches("input,textarea,select"))) refresh(); }, 4000);
})();
