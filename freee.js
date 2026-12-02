// =====================================================================
//  freee連携（設定画面の「消費税モード」「freee連携」＋日次売上の自動送信）
//  GAS側の freee.gs と対になっています。
// =====================================================================
(function () {
  const F = { st: null, master: null, msg: "", busy: false, code: "" };
  const API = () => window.REG_API_URL;
  async function gas(body) {
    if (!API()) return { ok: false, error: "config.js にGASのURLがありません" };
    try {
      const r = await fetch(API(), { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(body) });
      return await r.json();
    } catch (e) { return { ok: false, error: "通信できません（オフラインの可能性）" }; }
  }
  const redraw = () => { if (state.view === "settings") render(); };
  const sel = (id, list, cur, lab) => `<select class="inp" id="${id}">${list.map((x) => `<option value="${x[0]}" ${String(x[0]) === String(cur) ? "selected" : ""}>${esc(x[1])}</option>`).join("")}</select>`;

  async function load() {
    F.st = await gas({ action: "freee", op: "status" });
    if (F.st && F.st.ok && F.st.configured && !F.st.authed && !F.authUrl) { const r = await gas({ action: "freee", op: "authUrl" }); if (r.ok) F.authUrl = r.url; }
    redraw();
  }
  window.fzLoad = load;
  window.fzTax = (m) => { lsSet("reg_taxmode", m); toast(m === "exempt" ? "免税事業者モードにしました（過去分は分析の「再集計」で直ります）" : "課税事業者モードにしました", null, 3000); render(); };
  window.fzCode = async () => {
    const code = (document.getElementById("fz_code") || {}).value || ""; if (!code.trim()) return;
    F.msg = "連携中…"; redraw();
    const r = await gas({ action: "freee", op: "code", code }); F.msg = r.ok ? "連携できました" : r.error; await load();
  };
  window.fzMaster = async () => {
    F.msg = "freeeから取得中…"; redraw();
    const r = await gas({ action: "freee", op: "master", companyId: (F.st && F.st.cfg && F.st.cfg.companyId) || undefined });
    if (r.ok) { F.master = r; F.msg = ""; } else F.msg = r.error;
    redraw();
  };
  window.fzSave = async (enabled) => {
    const g = (id) => (document.getElementById(id) || {}).value;
    const m = F.master, old = (F.st && F.st.cfg) || {};
    const cfg = { ...old, enabled };
    if (m) {
      const w = m.walletables.find((x) => String(x.id) === String(g("fz_cash")));
      Object.assign(cfg, { companyId: m.companyId, accountItemId: Number(g("fz_ai")), taxCode: Number(g("fz_tax")), cashWalletableId: Number(g("fz_cash")), cashWalletableType: w ? w.type : "wallet", cardWalletableId: Number(g("fz_card")) || cfg.cardWalletableId, paypayWalletableId: Number(g("fz_pp")) || cfg.paypayWalletableId, bankWalletableId: Number(g("fz_bank")) || cfg.bankWalletableId, feeAccountItemId: Number(g("fz_fee")) || cfg.feeAccountItemId });
    }
    const r = await gas({ action: "freee", op: "saveCfg", cfg });
    F.msg = r.ok ? (enabled ? "自動登録をオンにしました" : "保存しました") : r.error; await load();
    if (r.ok && enabled) window.freeeSync(true);
  };
  window.fzMkWallets = async () => {
    F.msg = "口座を作成中…"; redraw();
    const old = (F.st && F.st.cfg) || {};
    if (!old.companyId) { F.msg = "先に一度「保存」して事業所を登録してください"; redraw(); return; }
    const r = await gas({ action: "freee", op: "setupWallets" });
    if (!r.ok) { F.msg = r.error + "（作れない場合は、freeeの「口座」から現金の口座を3つ手作業で追加してください）"; redraw(); return; }
    await gas({ action: "freee", op: "saveCfg", cfg: { ...old, cashWalletableId: r.cash, cashWalletableType: "wallet", cardWalletableId: r.card, paypayWalletableId: r.paypay } });
    F.msg = "3つの口座を用意しました"; await load(); await window.fzMaster();
  };
  window.fzOff = () => window.fzSave(false);
  window.fzDisc = async () => { if (!confirm("freeeとの連携を解除しますか？")) return; await gas({ action: "freee", op: "disconnect" }); F.master = null; await load(); };
  window.fzNow = () => window.freeeSync(true);

  // ---------- 入金登録 ----------
  const P = { kind: "paypay", from: "", to: "", date: "", sales: 0, count: 0, deposit: "", busy: false };
  const addD = (d, n) => { const t = new Date(d + "T00:00:00"); t.setDate(t.getDate() + n); return ymd(t); };
  function payModal() {
    const fee = P.sales - (Number(P.deposit) || 0), rate = P.sales > 0 && P.deposit !== "" ? (fee / P.sales * 100).toFixed(2) : "-";
    const ok = P.sales > 0 && Number(P.deposit) > 0 && fee >= 0 && P.date;
    showModal(`<h3>入金を登録</h3>
      <div style="display:flex;gap:8px"><button class="gbtn ${P.kind === "paypay" ? "on" : ""}" onclick="fzPayK('paypay')">PayPay</button><button class="gbtn ${P.kind === "card" ? "on" : ""}" onclick="fzPayK('card')">カード</button></div>
      <label class="field">入金される売上の期間（この期間の${P.kind === "card" ? "カード" : "PayPay"}売上）</label>
      <div class="grid2"><input class="inp" type="date" id="py_from" value="${P.from}" onchange="fzPayD()" /><input class="inp" type="date" id="py_to" value="${P.to}" onchange="fzPayD()" /></div>
      <label class="field">入金日</label><input class="inp" type="date" id="py_date" value="${P.date}" onchange="P_set('date',this.value)" />
      <div class="panel" style="margin-top:10px">${P.busy ? "売上を集計中…" : `期間の売上：<b style="font-size:20px">${yen(P.sales)}</b>（${P.count}件）`}</div>
      <label class="field">実際の入金額（円）</label><input class="inp" type="number" inputmode="numeric" id="py_dep" value="${P.deposit}" oninput="fzPayAmt(this.value)" />
      <div class="note" id="py_fee" style="margin-top:8px">手数料（自動）：<b>${P.deposit === "" ? "-" : yen(fee)}</b>　（売上の ${rate}%）${fee < 0 ? ' <span style="color:#c0392b">入金額が売上より多いです</span>' : ""}</div>
      <div class="note" id="py_note">freeeには「レジ${P.kind === "card" ? "カード" : "PayPay"}口座 → 銀行 ${P.deposit === "" ? "" : yen(Number(P.deposit) || 0)} の口座振替」と「支払手数料 ${P.deposit === "" ? "" : yen(Math.max(0, fee))}」を登録します。</div>
      <div class="row-btns" style="margin-top:12px"><button class="btn" style="flex:1" onclick="closeModal()">閉じる</button><button class="btn pri" id="py_go" ${ok ? "" : "disabled"} onclick="fzPayGo()">freeeに登録</button></div>`);
  }
  window.P_set = (k, v) => { P[k] = v; };
  // 前回の登録と同じ区切り(同じ日数／月単位)で、次の期間と入金日を自動で入れる
  function nextPeriod(kind) {
    const t = ymd(), list = Object.values((F.st && F.st.payouts) || {}).filter((p) => p.kind === kind).sort((a, b) => (a.to < b.to ? 1 : -1));
    const l = list[0];
    if (!l) return { from: addD(t, -7), to: addD(t, -1), date: t };
    const f = new Date(l.from + "T00:00:00"), e = new Date(l.to + "T00:00:00"), dt = new Date(l.date + "T00:00:00");
    const lastDay = new Date(e.getFullYear(), e.getMonth() + 1, 0).getDate();
    if (f.getDate() === 1 && e.getDate() === lastDay && (e.getMonth() !== f.getMonth() || e.getFullYear() !== f.getFullYear() || true)) {
      const months = (e.getFullYear() - f.getFullYear()) * 12 + e.getMonth() - f.getMonth() + 1;   // 月単位(1か月・2か月…)
      const nf = new Date(f.getFullYear(), f.getMonth() + months, 1), ne = new Date(nf.getFullYear(), nf.getMonth() + months, 0);
      const nd = new Date(dt.getFullYear(), dt.getMonth() + months, Math.min(dt.getDate(), new Date(dt.getFullYear(), dt.getMonth() + months + 1, 0).getDate()));
      return { from: ymd(nf), to: ymd(ne), date: ymd(nd) };
    }
    const n = Math.round((e - f) / 86400000) + 1;
    return { from: addD(l.to, 1), to: addD(l.to, n), date: addD(l.date, n) };
  }
  function applyNext(kind) { const x = nextPeriod(kind); P.from = x.from; P.to = x.to; P.date = x.date; }
  window.fzPayOpen = () => { P.kind = "paypay"; applyNext("paypay"); P.deposit = ""; P.sales = 0; P.count = 0; payModal(); fzPayCalc(); };
  window.fzPayK = (k) => { P.kind = k; applyNext(k); P.deposit = ""; payModal(); fzPayCalc(); };
  window.fzPayD = () => { P.from = document.getElementById("py_from").value; P.to = document.getElementById("py_to").value; fzPayCalc(); };
  window.fzPayAmt = (v) => { P.deposit = v; const fee = P.sales - (Number(v) || 0); const el = document.getElementById("py_go"); if (el) el.disabled = !(P.sales > 0 && Number(v) > 0 && fee >= 0 && P.date);
    const lab = P.kind === "card" ? "カード" : "PayPay", f = document.getElementById("py_fee"), n = document.getElementById("py_note");
    if (f) f.innerHTML = `手数料（自動）：<b>${v === "" ? "-" : yen(fee)}</b>　（売上の ${P.sales > 0 && v !== "" ? (fee / P.sales * 100).toFixed(2) : "-"}%）${fee < 0 ? ' <span style="color:#c0392b">入金額が売上より多いです</span>' : ""}`;
    if (n) n.textContent = `freeeには「レジ${lab}口座 → 銀行 ${v === "" ? "" : yen(Number(v) || 0)} の口座振替」と「支払手数料 ${v === "" ? "" : yen(Math.max(0, fee))}」を登録します。`; };
  async function fzPayCalc() {
    if (!P.from || !P.to || P.from > P.to) return;
    P.busy = true; const tok = (P.tok = (P.tok || 0) + 1); payModal();
    const os = await Store.fetchOrders(P.from, P.to);
    if (tok !== P.tok) return;
    const m = os.filter((o) => !o.voided && o.method === P.kind);
    P.sales = m.reduce((a, o) => a + orderTotals(o).incl, 0); P.count = m.length; P.busy = false;
    const keep = P.deposit; payModal(); const el = document.getElementById("py_dep"); if (el) el.value = keep;
  }
  window.fzPayGo = async () => {
    const el = document.getElementById("py_go"); if (el) el.disabled = true;
    const r = await gas({ action: "freee", op: "payout", kind: P.kind, from: P.from, to: P.to, date: P.date, sales: P.sales, deposit: Number(P.deposit) });
    if (r.ok) { closeModal(); toast(`入金を登録しました（手数料 ${yen(r.fee)}）`, null, 4000); F.st = null; load(); }
    else { toast("登録できません：" + r.error, null, 7000, true); if (el) el.disabled = false; }
  };
  window.fzPayUndo = async (k) => { if (!confirm("この入金登録を取り消します（freeeの振替と手数料も削除されます）。よろしいですか？")) return; const r = await gas({ action: "freee", op: "payoutUndo", key: k }); toast(r.ok ? "取り消しました" : r.error, null, 3000, !r.ok); F.st = null; load(); };

  function panel() {
    const s = F.st, cfg = (s && s.cfg) || {};
    const tm = lsGet("reg_taxmode", "exempt");
    let h = `<div class="panel" style="margin-top:12px"><label class="field" style="margin-top:0">消費税モード（この端末の設定。タブレットごとに同じにしてください）</label>
      <div style="display:flex;gap:8px"><button class="gbtn ${tm === "exempt" ? "on" : ""}" style="padding:12px 18px" onclick="fzTax('exempt')">免税事業者（税額を分けない）</button><button class="gbtn ${tm !== "exempt" ? "on" : ""}" style="padding:12px 18px" onclick="fzTax('taxable')">課税事業者（税抜で計算）</button></div>
      <div class="note">免税：売上＝税込価格そのまま、粗利＝売上−原価。</div></div>`;
    h += `<div class="panel" style="margin-top:12px"><label class="field" style="margin-top:0">freee連携（日次売上を自動登録）</label>`;
    if (!s) h += `<div class="note">未確認です。</div><button class="btn pri" onclick="fzLoad()">状態を確認する</button>`;
    else if (!s.ok) h += `<div class="note" style="color:#c0392b">${esc(s.error || "取得できませんでした")}</div><button class="btn pri" onclick="fzLoad()">もう一度確認</button>`;
    else if (!s.configured) h += `<div class="note">GASのスクリプトプロパティに <b>FREEE_CLIENT_ID</b> と <b>FREEE_CLIENT_SECRET</b> を設定してから、もう一度確認してください。</div><button class="btn pri" onclick="fzLoad()">もう一度確認</button>`;
    else if (!s.authed) h += `<div class="note">① 「freeeで許可する」を押し、freeeで許可 → 表示された認可コードを下に貼り付けます。</div>
      ${F.authUrl ? `<a href="${esc(F.authUrl)}" target="_blank" rel="noopener" class="btn pri" style="display:block;text-align:center;text-decoration:none;margin-top:8px;padding:16px;font-size:17px">▶ freeeの許可画面を開く</a><p class="note" style="margin-top:6px">開けない場合は、このアドレスをコピーしてブラウザのアドレス欄に貼ってください：</p><textarea class="inp" readonly style="height:70px;font-size:12px" onclick="this.select()">${esc(F.authUrl)}</textarea>` : `<div class="note">許可画面のアドレスを取得中…（出ない場合は設定の「状態を確認する」）</div>`}
      <input class="inp" id="fz_code" placeholder="認可コード" style="margin-top:8px" /><button class="btn pri" style="margin-top:8px" onclick="fzCode()">連携する</button>`;
    else {
      const m = F.master;
      h += `<div class="note">freeeと連携済みです。${cfg.enabled ? "<b>自動登録：オン</b>" : "自動登録：オフ"}</div>`;
      if (m) {
        const sales = m.accountItems.filter((a) => /売上/.test(a.name));
        const aiList = (sales.length ? sales : m.accountItems).map((a) => [a.id, a.name]);
        const tx = m.taxes.filter((t) => t.available !== false).map((t) => [t.code, t.name + "（" + t.code + "）"]);
        const nt = (m.taxes.find((t) => /対象外/.test(t.name)) || {}).code;
        const wl = m.walletables.filter((w) => w.type === "wallet").map((w) => [w.id, w.name]);
        const bk = m.walletables.filter((w) => w.type === "bank_account").map((w) => [w.id, w.name]);
        const feeL = m.accountItems.filter((a) => /手数料/.test(a.name)); const feeList = (feeL.length ? feeL : m.accountItems).map((a) => [a.id, a.name]);
        const find = (n) => (m.walletables.find((w) => w.name === n) || {}).id;
        h += `<label class="field">売上の勘定科目</label>${sel("fz_ai", aiList, cfg.accountItemId)}
          <label class="field">税区分（免税事業者は「対象外」など、税額を分けないもの）</label>${sel("fz_tax", tx, cfg.taxCode !== undefined ? cfg.taxCode : nt)}
          <div class="note" style="margin-top:10px"><b>レジ用の口座（3つ）</b>：現金・カード・PayPayごとに分けて登録します。</div>
          <button class="btn" style="margin-top:6px" onclick="fzMkWallets()">freeeに3つの口座を自動で作る（レジ現金／レジカード／レジPayPay）</button>
          <label class="field">レジ現金の口座</label>${sel("fz_cash", wl, cfg.cashWalletableId || find("レジ現金"))}
          <label class="field">レジカードの口座</label>${sel("fz_card", wl, cfg.cardWalletableId || find("レジカード"))}
          <label class="field">レジPayPayの口座</label>${sel("fz_pp", wl, cfg.paypayWalletableId || find("レジPayPay"))}
          <label class="field">入金先の銀行口座（PayPay・カードの入金が入る口座）</label>${sel("fz_bank", bk.length ? bk : [["", "（銀行口座がありません）"]], cfg.bankWalletableId)}
          <label class="field">支払手数料の科目</label>${sel("fz_fee", feeList, cfg.feeAccountItemId)}
          <div class="row-btns" style="margin-top:10px"><button class="btn pri" onclick="fzSave(true)">保存して自動登録をオンにする</button>${cfg.enabled ? `<button class="btn" onclick="fzOff()">オフにする</button>` : ""}</div>`;
      } else h += `<button class="btn pri" style="margin-top:8px" onclick="fzMaster()">${cfg.companyId ? "freeeの科目・口座を選び直す" : "② freeeの科目・口座を読み込む"}</button>`;
      if (cfg.enabled) {
        const keys = Object.keys(s.sent || {}).sort().slice(-5).reverse();
        h += `<div class="note" style="margin-top:10px">登録済み（直近）：${keys.length ? keys.map((k) => `${k} ${yen(s.sent[k].total)}`).join("／") : "まだありません"}</div><button class="btn" style="margin-top:6px" onclick="fzNow()">今すぐ送る</button>
          <div style="margin-top:14px;border-top:1px solid #eee;padding-top:12px"><b>PayPay・カードの入金登録</b><div class="note">入金があったら、期間と入金額を入れて登録します（手数料は自動計算）。</div>
          <button class="btn pri" style="margin-top:6px" onclick="fzPayOpen()">入金を登録する</button>
          ${Object.keys(s.payouts || {}).sort().reverse().slice(0, 6).map((k) => { const p = s.payouts[k]; return `<div class="note" style="margin-top:6px">${p.kind === "card" ? "カード" : "PayPay"} ${p.from}〜${p.to}　売上${yen(p.sales)}／入金${yen(p.deposit)}／手数料${yen(p.fee)}　<a href="#" onclick="fzPayUndo('${esc(k)}');return false">取消</a></div>`; }).join("")}</div>`;
      }
      h += `<div style="margin-top:12px"><button class="btn" onclick="fzDisc()">連携を解除</button></div>`;
    }
    if (F.msg) h += `<div class="note" style="margin-top:8px;font-weight:700">${esc(F.msg)}</div>`;
    return h + `</div>`;
  }
  const _vs = window.viewSettings;
  window.viewSettings = function () {
    if (!F.st && !F.busy) { F.busy = true; setTimeout(async () => { await load(); F.busy = false; }, 50); }
    const base = _vs();
    const i = base.lastIndexOf("</div></div>");
    return i < 0 ? base : base.slice(0, i + 6) + panel() + base.slice(i + 6);
  };

  // ---------- 自動送信：レジ締めが済んだ日の売上(締め後の追加分も含む)をfreeeへ ----------
  let running = false;
  window.freeeSync = async function (force) {
    if (running || !API()) return; running = true;
    try {
      const st = F.st || (F.st = await gas({ action: "freee", op: "status" }));
      if (!st.ok || !st.authed || !(st.cfg && st.cfg.enabled)) return;
      const last = (() => { try { return JSON.parse(lsGet("reg_freeeLast", "{}")); } catch (e) { return {}; } })();
      let d = ymd(), msgs = [];
      for (let i = 0; i < 7; i++, d = shiftD(d, -1)) {
        const cl = await Store.getDoc("closings", d);
        if (!cl || cl.sales == null) continue;
        const post = cl.post || {};
        const total = Math.round((cl.sales || 0) + (post.incl || 0));
        const cb = cl.by || { cash: cl.cashSales || 0, card: 0, paypay: 0 };
        const cash = Math.round((cb.cash || 0) + (post.cash || 0)), paypay = Math.round((cb.paypay || 0) + (post.paypay || 0));
        let card = Math.round((cb.card || 0) + (post.card || 0));
        if (!cl.by) card = Math.max(0, total - cash - paypay);   // 旧データは現金以外をカード扱い
        const sig = total + "|" + cash + "|" + card + "|" + paypay;
        if (!force && last[d] === sig) continue;
        const r = await gas({ action: "freee", op: "push", date: d, total, cash, card, paypay });
        if (r.ok) { last[d] = sig; lsSet("reg_freeeLast", JSON.stringify(last)); if (!r.skipped) msgs.push(d + " をfreeeに登録しました"); }
        else { toast("freee送信エラー：" + r.error, null, 6000, true); }
      }
      if (msgs.length) toast(msgs.join("／"), null, 4000);
      if (force) { F.st = null; load(); }
    } catch (e) {} finally { running = false; }
  };
  function shiftD(s, n) { const t = new Date(s + "T00:00:00"); t.setDate(t.getDate() + n); return ymd(t); }
  setInterval(() => window.freeeSync(), 180000);
  setTimeout(() => window.freeeSync(), 8000);
})();
