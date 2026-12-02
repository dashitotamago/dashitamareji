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

  async function load() { F.st = await gas({ action: "freee", op: "status" }); redraw(); }
  window.fzLoad = load;
  window.fzTax = (m) => { lsSet("reg_taxmode", m); toast(m === "exempt" ? "免税事業者モードにしました（過去分は分析の「再集計」で直ります）" : "課税事業者モードにしました", null, 3000); render(); };
  window.fzAuth = async () => {
    let w = null; try { w = window.open("", "_blank"); } catch (e) {}   // ポップアップ禁止を避けるため、先に空のタブを開く
    const r = await gas({ action: "freee", op: "authUrl" });
    if (r.ok) { F.authUrl = r.url; if (w) { try { w.location.href = r.url; } catch (e) {} } F.msg = w ? "" : "タブが開けませんでした。下のリンクをタップしてください"; }
    else { F.msg = r.error; if (w) w.close(); }
    redraw();
  };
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
      Object.assign(cfg, { companyId: m.companyId, accountItemId: Number(g("fz_ai")), taxCode: Number(g("fz_tax")), cashWalletableId: Number(g("fz_cash")), cashWalletableType: w ? w.type : "wallet" });
    }
    const r = await gas({ action: "freee", op: "saveCfg", cfg });
    F.msg = r.ok ? (enabled ? "自動登録をオンにしました" : "保存しました") : r.error; await load();
    if (r.ok && enabled) window.freeeSync(true);
  };
  window.fzOff = () => window.fzSave(false);
  window.fzDisc = async () => { if (!confirm("freeeとの連携を解除しますか？")) return; await gas({ action: "freee", op: "disconnect" }); F.master = null; await load(); };
  window.fzNow = () => window.freeeSync(true);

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
      <div class="row-btns" style="margin-top:8px"><button class="btn pri" onclick="fzAuth()">freeeで許可する</button></div>${F.authUrl ? `<p class="note" style="margin-top:8px"><a href="${esc(F.authUrl)}" target="_blank" rel="noopener" style="font-weight:700;font-size:16px">▶ ここをタップしてfreeeの許可画面を開く</a></p>` : ""}
      <input class="inp" id="fz_code" placeholder="認可コード" style="margin-top:8px" /><button class="btn pri" style="margin-top:8px" onclick="fzCode()">連携する</button>`;
    else {
      const m = F.master;
      h += `<div class="note">freeeと連携済みです。${cfg.enabled ? "<b>自動登録：オン</b>" : "自動登録：オフ"}</div>`;
      if (m) {
        const sales = m.accountItems.filter((a) => /売上/.test(a.name));
        const aiList = (sales.length ? sales : m.accountItems).map((a) => [a.id, a.name]);
        const tx = m.taxes.filter((t) => t.available !== false).map((t) => [t.code, t.name + "（" + t.code + "）"]);
        const nt = (m.taxes.find((t) => /対象外/.test(t.name)) || {}).code;
        h += `<label class="field">売上の勘定科目</label>${sel("fz_ai", aiList, cfg.accountItemId)}
          <label class="field">税区分（免税事業者は「対象外」など、税額を分けないもの）</label>${sel("fz_tax", tx, cfg.taxCode !== undefined ? cfg.taxCode : nt)}
          <label class="field">現金売上の入金先（現金口座）</label>${sel("fz_cash", m.walletables.map((w) => [w.id, w.name + "（" + w.type + "）"]), cfg.cashWalletableId)}
          <div class="row-btns" style="margin-top:10px"><button class="btn pri" onclick="fzSave(true)">保存して自動登録をオンにする</button>${cfg.enabled ? `<button class="btn" onclick="fzOff()">オフにする</button>` : ""}</div>`;
      } else h += `<button class="btn pri" style="margin-top:8px" onclick="fzMaster()">${cfg.companyId ? "freeeの科目・口座を選び直す" : "② freeeの科目・口座を読み込む"}</button>`;
      if (cfg.enabled) {
        const keys = Object.keys(s.sent || {}).sort().slice(-5).reverse();
        h += `<div class="note" style="margin-top:10px">登録済み（直近）：${keys.length ? keys.map((k) => `${k} ${yen(s.sent[k].total)}`).join("／") : "まだありません"}</div><button class="btn" style="margin-top:6px" onclick="fzNow()">今すぐ送る</button>`;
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
        const total = Math.round((cl.sales || 0) + (post.incl || 0)), cash = Math.round((cl.cashSales || 0) + (post.cash || 0));
        const sig = total + "|" + cash;
        if (!force && last[d] === sig) continue;
        const r = await gas({ action: "freee", op: "push", date: d, total, cash });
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
