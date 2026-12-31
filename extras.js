// =====================================================================
//  レジの追加機能(index.html から読み込まれます)
//  1) コーヒーのフィルター清掃のお知らせ: コーヒーを N杯(初期値5杯)提供済にするごとに、提供前の画面に赤い帯と音で知らせる。
//     杯数は全タブレットで共有(GASの regFilter)。Wi-Fiが無い間は端末に貯めて、つながったら足し合わせる。
//  2) 定時報告アプリへの「レジの今の数字」の受け渡し: 売上・20分/25分オーバー・欠品を、Wi-Fiがある時だけ
//     GASの regLive:日付 に送る(定時報告アプリが読んで自動入力する)。Wi-Fiが無い間は送らない。
// =====================================================================
(function () {
  const API = () => window.REG_API_URL;
  const post = (key, v) => fetch(API(), { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify({ action: "set", key, value: JSON.stringify(v) }) }).then((r) => r.json());
  const getRemote = async (key) => { const r = await fetch(API() + "?action=get&key=" + encodeURIComponent(key)); const j = await r.json(); return j && j.value ? JSON.parse(j.value) : null; };
  const redraw = () => { try { if (state.view === "board" || state.view === "settings") render(); } catch (e) {} };

  // ---------- 1) フィルター清掃 ----------
  const LS = "reg_filter";
  const DEF = { count: 0, cleanedAt: 0, n: 5, kw: "コーヒー,珈琲,コヒ", ex: "牛乳", pendAdd: 0, pendBase: null, pendCfg: false };
  let F = { ...DEF };
  try { F = { ...DEF, ...JSON.parse(localStorage.getItem(LS) || "{}") }; } catch (e) {}
  const save = () => { try { localStorage.setItem(LS, JSON.stringify(F)); } catch (e) {} };
  if (F.ver !== 3) { if (F.ver !== 2) F.n = 5; if (!F.kw || F.kw === "コーヒー,珈琲" || F.kw === "コーヒー") F.kw = DEF.kw; F.ver = 3; F.pendCfg = true; save(); } // 以前の「4杯」の保存値を、5杯に切り替える(設定画面で変更可)
  const words = (t) => String(t || "").split(/[、,，\s]+/).map((x) => x.trim()).filter(Boolean);
  const isCoffee = (name) => { const k = words(F.kw), x = words(F.ex); return k.some((w) => name.includes(w)) && !x.some((w) => name.includes(w)); };
  const cups = (items) => (items || []).reduce((a, i) => a + (isCoffee(String(i.name || "")) ? Number(i.qty) || 0 : 0), 0);
  let notified = F.count >= F.n;
  function check() {
    const due = F.count >= F.n;
    if (due && !notified) {
      notified = true;
      try { if (window.resTestSound) { window.resTestSound(); setTimeout(window.resTestSound, 1800); } } catch (e) {}
      try { toast(`☕ コーヒーが${F.count}杯になりました。フィルターを清掃してください`, null, 10000, true); } catch (e) {}
    }
    if (!due) notified = false;
  }
  let busy = false;
  async function flush() {
    if (busy || !API() || navigator.onLine === false) return; busy = true;
    try {
      const rem = await getRemote("regFilter");
      if (F.pendAdd || F.pendBase != null || F.pendCfg) {
        const base = F.pendBase != null ? { count: F.pendBase, cleanedAt: F.cleanedAt } : (rem || { count: 0, cleanedAt: 0 });
        const next = { count: (Number(base.count) || 0) + F.pendAdd, cleanedAt: base.cleanedAt || 0, n: F.n, kw: F.kw, ex: F.ex, v: Date.now() };
        const j = await post("regFilter", next);
        if (!j || !j.ok) throw new Error("bad");
        F = { ...F, ...next, pendAdd: 0, pendBase: null, pendCfg: false };
      } else if (rem) {
        F = { ...F, count: Number(rem.count) || 0, cleanedAt: rem.cleanedAt || 0, n: Number(rem.n) || F.n, kw: rem.kw != null ? rem.kw : F.kw, ex: rem.ex != null ? rem.ex : F.ex };
      }
      save(); check(); redraw();
    } catch (e) {} finally { busy = false; }
  }
  // 提供済にした商品のうち、コーヒーを数える(index.html から呼ばれる)
  window.regOnOrder = function (items) {
    const q = cups(items);
    if (!q) return;
    F.count += q; F.pendAdd += q; save(); check(); flush();
  };
  window.filterBar = function () {
    if (F.count < F.n) return `<div style="padding:2px 14px;font-size:12px;color:#8a7a68;flex-shrink:0">☕ フィルター清掃まで あと${F.n - F.count}杯（提供済にしたコーヒー ${F.count}/${F.n}杯）</div>`;
    return `<div style="display:flex;align-items:center;gap:12px;padding:10px 14px;background:#c0392b;color:#fff;font-weight:800;font-size:17px;flex-shrink:0">
      <span style="font-size:24px">☕</span><span style="flex:1">フィルターの清掃の時間です（コーヒー ${F.count}杯）</span>
      <button style="border:2px solid #fff;background:#fff;color:#c0392b;border-radius:10px;padding:10px 18px;font-weight:800;font-size:16px" onclick="filterClean()">清掃した</button></div>`;
  };
  window.filterClean = function () {
    F.count = 0; F.pendAdd = 0; F.pendBase = 0; F.cleanedAt = Date.now(); notified = false; save(); redraw(); flush();
    try { toast("フィルター清掃を記録しました（杯数を0に戻しました）", null, 3000); } catch (e) {}
  };
  window.fltSave = function () {
    const g = (id) => (document.getElementById(id) || {}).value || "";
    const n = Math.max(1, Math.floor(Number(g("fl_n")) || 4));
    F.n = n; F.kw = g("fl_kw").trim() || "コーヒー"; F.ex = g("fl_ex").trim();
    const c = g("fl_c"); if (c !== "" && Number(c) >= 0 && Math.floor(Number(c)) !== F.count) { F.count = Math.floor(Number(c)); F.pendBase = F.count; F.pendAdd = 0; }
    F.pendCfg = true; save(); check(); flush(); redraw();
    try { toast("フィルター清掃の設定を保存しました", null, 2500); } catch (e) {}
  };
  const _vs = window.viewSettings;
  window.viewSettings = function () {
    const base = _vs(), i = base.lastIndexOf("</div></div>");
    const panel = `<div class="panel" style="margin-top:12px"><label class="field" style="margin-top:0">☕ フィルター清掃のお知らせ</label>
      <div class="note">コーヒーを決めた杯数出すごとに、提供前の画面に赤い帯と音でお知らせします。杯数は全タブレットで共有されます。</div>
      <div style="font-size:18px;font-weight:800;margin:8px 0">いまの杯数：${F.count}杯／${F.n}杯　${F.cleanedAt ? `<span class="note">（前回の清掃 ${new Date(F.cleanedAt).getMonth() + 1}/${new Date(F.cleanedAt).getDate()} ${hm(F.cleanedAt)}）</span>` : ""}</div>
      <div class="grid2"><div><label class="field">何杯ごとに清掃するか</label><input class="inp" id="fl_n" type="number" inputmode="numeric" value="${F.n}" /></div>
        <div><label class="field">いまの杯数（ずれた時は直せます）</label><input class="inp" id="fl_c" type="number" inputmode="numeric" value="${F.count}" /></div></div>
      <label class="field">コーヒーとして数える商品名に含まれる文字（「、」区切り）</label><input class="inp" id="fl_kw" value="${esc(F.kw)}" />
      <label class="field">数えない商品名に含まれる文字（例：コーヒー牛乳を外すなら「牛乳」）</label><input class="inp" id="fl_ex" value="${esc(F.ex)}" />
      <div class="row-btns" style="margin-top:10px"><button class="btn pri" onclick="fltSave()">保存</button><button class="btn" onclick="filterClean()">清掃した（0に戻す）</button></div></div>`;
    return i < 0 ? base : base.slice(0, i + 6) + panel + base.slice(i + 6);
  };
  setInterval(flush, 15000);
  setTimeout(flush, 3500);
  window.addEventListener("online", flush);

  // ---------- 2) 定時報告アプリへ「レジの今の数字」を渡す(Wi-Fiがある時だけ) ----------
  let lastSig = "";
  async function pushLive() {
    try {
      if (!API() || navigator.onLine === false || !Store.isOnline()) return;
      const day = ymd(); if (state.today !== day) return;
      const now = Date.now();
      const os = state.orders.filter((o) => !o.voided);
      if (!os.length) return; // 読み込み前の空のデータで上書きしないため
      const arr = os.map((o) => { const w = waitMin(o, now); return [o.paidAt, Math.round(orderTotals(o).excl), w == null ? null : Math.round(w * 10) / 10, o.servedAt && !o.pre ? 1 : 0]; });
      const sold = state.products.filter((p) => !p.archived && p.soldOutDate === state.today).map((p) => p.name);
      const sig = JSON.stringify([arr.map((a) => [a[0], a[1], a[3]]), sold, Math.floor(now / 120000)]);
      if (sig === lastSig) return;
      const j = await post("regLive:" + day, { date: day, updatedAt: now, o: arr, sold });
      if (j && j.ok) lastSig = sig;
    } catch (e) {}
  }
  window.regLivePush = pushLive;
  setInterval(pushLive, 20000);
  setTimeout(pushLive, 7000);
})();
