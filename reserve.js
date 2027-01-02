// =====================================================================
//  予約サイト(出汁と卵HP)との連携：当日の予約を取り込み、提供前画面に予約カードを出す
//  ・予約のカードは「予約」→「提供待ち」→「会計」の順(提供待ちの印は全タブレットで共有)。会計=お渡し
//  ・「会計」を押すと、商品・持ち帰り・メモが入った注文入力画面が開きます
//  ・新しい予約・変更があると音と画面でお知らせします
//  ・会計済みかどうかは、レジの注文に付く予約番号(resId)で判定します(他のタブレットにも反映)
// =====================================================================
(function () {
  const YOYAKU_URL = "https://script.google.com/macros/s/AKfycbzkxyY8RxTDBH5wbsJjC6eJI_NFVODsOh_0PVxSj5Jy8GYCpmD8Rj2CP6FzATiQJmtMTA/exec"; // 予約サイトのGAS（埋め込み）
  const R = { cfg: { url: YOYAKU_URL, pass: "", on: false }, list: [], ok: null, msg: "", fresh: {}, first: true, busy: false };
  const CFG_KEY = "regConfig:reserve";
  try { const c = JSON.parse(localStorage.getItem("reg_res_cfg") || "null"); if (c) R.cfg = { ...R.cfg, ...c, url: YOYAKU_URL }; } catch (e) {}
  const apiGet = async (key) => { try { const r = await fetch(window.REG_API_URL + "?action=get&key=" + encodeURIComponent(key)); const j = await r.json(); return j && j.value ? JSON.parse(j.value) : null; } catch (e) { return null; } };
  const apiSet = async (key, v) => { try { await fetch(window.REG_API_URL, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify({ action: "set", key, value: JSON.stringify(v) }) }); return true; } catch (e) { return false; } };
  async function loadCfg() { const c = await apiGet(CFG_KEY); if (c) { R.cfg = { ...R.cfg, ...c, url: YOYAKU_URL }; try { localStorage.setItem("reg_res_cfg", JSON.stringify(R.cfg)); } catch (e) {} } }

  // ---------- 予約の「提供待ち」→「会計」(提供待ちにしたことを、どのタブレットにも共有) ----------
  // 提供待ちの印は {予約番号: [提供待ちにした時刻, 更新時刻]}。時刻が0なら「元に戻した」の意味。端末とGAS(regResServed:日付)を、新しい方を採用して合わせる
  const svKey = (d) => "reg_res_served_" + d;
  const svGet = (d) => { try { return JSON.parse(localStorage.getItem(svKey(d)) || "{}"); } catch (e) { return {}; } };
  const svSet = (d, m) => { try { localStorage.setItem(svKey(d), JSON.stringify(m)); } catch (e) {} };
  const servedTs = (id) => { const e = svGet(state.today)[id]; return e && e[0] > 0 ? e[0] : 0; };
  let svBusy = false;
  async function syncServed() {
    if (svBusy || !window.REG_API_URL || !R.cfg.on) return; svBusy = true;
    try {
      const day = state.today, key = "regResServed:" + day;
      const r = await fetch(window.REG_API_URL + "?action=get&key=" + encodeURIComponent(key)); const j = await r.json();
      const rem = j && j.value ? JSON.parse(j.value) : {}, loc = svGet(day), out = { ...rem };
      let push = false, ch = false;
      Object.keys(loc).forEach((id) => { if (!out[id] || out[id][1] < loc[id][1]) { out[id] = loc[id]; push = true; } });
      Object.keys(out).forEach((id) => { if (!loc[id] || loc[id][1] < out[id][1]) ch = true; });
      svSet(day, out);
      if (push) await fetch(window.REG_API_URL, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify({ action: "set", key, value: JSON.stringify(out) }) });
      if ((ch || push) && state.view === "board") render();
    } catch (e) {} finally { svBusy = false; }
  }
  window.resServe = function (id) {
    const m = svGet(state.today), now = Date.now(); m[id] = [now, now]; svSet(state.today, m);
    render(); syncServed();
    toast("提供待ちにしました。お客様が来たら「会計」を押してください", { label: "元に戻す", fn: () => { const x = svGet(state.today), t = Date.now(); x[id] = [0, t]; svSet(state.today, x); render(); syncServed(); } }, 7000);
  };
  setInterval(syncServed, 10000);
  setTimeout(syncServed, 4000);

  // ---------- 音 ----------
  let actx = null;
  function unlock() { try { actx = actx || new (window.AudioContext || window.webkitAudioContext)(); if (actx.state === "suspended") actx.resume(); } catch (e) {} }
  document.addEventListener("pointerdown", unlock, { once: false, passive: true });
  function chime() {
    try {
      unlock(); if (!actx) return;
      [0, 0.32, 0.64].forEach((t, i) => {
        const o = actx.createOscillator(), g = actx.createGain(); o.type = "sine"; o.frequency.value = i === 1 ? 1175 : 880;
        g.gain.setValueAtTime(0.0001, actx.currentTime + t); g.gain.exponentialRampToValueAtTime(0.5, actx.currentTime + t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, actx.currentTime + t + 0.28);
        o.connect(g); g.connect(actx.destination); o.start(actx.currentTime + t); o.stop(actx.currentTime + t + 0.3);
      });
    } catch (e) {}
  }
  window.resTestSound = () => { chime(); };

  // ---------- 取得 ----------
  const seenKey = () => "reg_res_seen_" + state.today;
  const getSeen = () => { try { return JSON.parse(localStorage.getItem(seenKey()) || "{}"); } catch (e) { return {}; } };
  async function fetchFeed() {
    const u = R.cfg.url.trim(), p = R.cfg.pass;
    const r = await fetch(u + (u.includes("?") ? "&" : "?") + "action=registerFeed&passcode=" + encodeURIComponent(p));
    const j = await r.json();
    if (!j || !j.ok) throw new Error((j && j.error) || "取得できませんでした");
    return j.orders || [];
  }
  async function poll(manual) {
    if (R.busy || !R.cfg.on || !R.cfg.url) return; R.busy = true;
    try {
      const list = await fetchFeed();
      R.ok = true; R.msg = "";
      const seen = getSeen(), news = [], changed = [];
      list.forEach((o) => {
        const sig = String(o.updatedAt || 0) + "|" + o.total + "|" + (o.pickupTime || "");
        if (seen[o.reservationId] === undefined) { if (!R.first) news.push(o); }
        else if (seen[o.reservationId] !== sig && !R.first) changed.push(o);
        seen[o.reservationId] = sig;
      });
      try { localStorage.setItem(seenKey(), JSON.stringify(seen)); } catch (e) {}
      R.list = list;
      if (!R.first && (news.length || changed.length)) {
        const now = Date.now(); news.concat(changed).forEach((o) => { R.fresh[o.reservationId] = now; });
        chime(); setTimeout(chime, 1800);
        toast(news.length ? `📅 新しい予約が${news.length}件入りました（${news.map((o) => o.pickupTime + " " + o.name + "様").join("、")}）` : `📝 予約が変更されました（${changed.map((o) => o.pickupTime + " " + o.name + "様").join("、")}）`, null, 12000);
      }
      R.first = false;
    } catch (e) { R.ok = false; R.msg = String(e.message || e); if (manual) toast("予約サイトに接続できません：" + R.msg, null, 5000, true); }
    finally { R.busy = false; if (state.view === "board" || state.view === "settings") render(); }
  }
  window.resPoll = () => poll(true);
  setInterval(() => poll(), 30000);
  setTimeout(async () => { await loadCfg(); poll(); }, 3000);
  setInterval(loadCfg, 300000);

  // ---------- 予約→注文入力 ----------
  // 全角/半角・大文字小文字・空白・記号(・ ー などの揺れ)をそろえて照合する
  const norm = (s) => String(s || "").normalize("NFKC").toLowerCase().replace(/[\s　・･\-－ー―〜~_.,。、，／\/|｜]/g, "");
  // 末尾の金額や「（…）」の注記を除いた名前
  const core = (s) => norm(String(s || "").normalize("NFKC").replace(/[(（\[【][^)）\]】]*[)）\]】]/g, "").replace(/[+＋]\s*[\d,]+\s*円?/g, ""));
  function parseItems(r, once) {
    let arr = null;
    try { const j = JSON.parse(r.itemsJson); arr = Array.isArray(j) ? j : (j && (j.items || j.cart || j.lines)) || null; } catch (e) {}
    const out = [];
    if (arr && arr.length) {
      arr.forEach((e) => {
        const name = e.name || e.itemName || e.label || e.title || "", qty = Number(e.qty || e.quantity || e.count || e.q || 1) || 1;
        if (!name) return;
        const price = Number(e.price != null ? e.price : e.unitPrice != null ? e.unitPrice : NaN);
        out.push({ name, qty, price: isNaN(price) ? null : price });
        const ops = e.options || e.opts || e.selectedOptions || [];
        (Array.isArray(ops) ? ops : []).forEach((op) => {
          const label = typeof op === "string" ? op : (op.label || op.name || ""), pr = typeof op === "string" ? NaN : Number(op.price);
          const m = String(label).match(/\+?\s*(\d+)\s*円/);
          const clean = String(label).replace(/\s*\+?\s*\d+\s*円.*$/, "").trim();
          if (clean) out.push({ name: clean, qty: Number(op.qty || 1) * (once ? 1 : qty), price: !isNaN(pr) ? pr : m ? Number(m[1]) : null, opt: true });
        });
      });
      if (out.length) return out;
    }
    String(r.itemsText || "").split(/\n/).forEach((ln) => {
      const m = ln.match(/^\s*[・\-•]?\s*(.+?)\s*[×xX✕＊*]\s*(\d+)/);
      if (m) out.push({ name: m[1].trim(), qty: Number(m[2]), price: null });
    });
    return out;
  }
  // 予約サイトの正式名称(商品の「予約サイトでの正式名称」に登録)と、レジの略称の両方で照合する
  const aliasesOf = (p) => String(p.resNames || "").split(/[、,，\n]/).map(norm).filter(Boolean);
  const coreNamesOf = (p) => [p.name].concat(String(p.resNames || "").split(/[、,，\n]/)).map(core).filter(Boolean);
  const namesOf = (p) => [norm(p.name)].concat(aliasesOf(p)).filter(Boolean);
  function matchProduct(name) {
    const n = norm(name), ps = activeProducts();
    // 商品名そのものが一致する商品を最優先。別名(正式名称)が複数の商品に入っていたら、名前がいちばん近い商品を選ぶ
    let best = ps.find((p) => norm(p.name) === n);
    if (best) return best;
    const hit = ps.filter((p) => namesOf(p).includes(n));
    if (hit.length === 1) return hit[0];
    if (hit.length > 1) {
      const bg = (t) => { const a = new Set(); for (let i = 0; i < t.length - 1; i++) a.add(t.slice(i, i + 2)); return a; };
      const dice = (a, b) => { const A = bg(a), B = bg(b); let c = 0; A.forEach((x) => { if (B.has(x)) c++; }); return A.size + B.size ? (2 * c) / (A.size + B.size) : 0; };
      hit.sort((x, y) => dice(norm(y.name), n) - dice(norm(x.name), n));
      return hit[0];
    }
    const cn = core(name);
    if (cn) { best = ps.find((p) => coreNamesOf(p).includes(cn)); if (best) return best; }   // 注記・金額・記号の違いだけなら同じ商品
    const c = [];
    ps.forEach((p) => { namesOf(p).forEach((pn) => {
      if (pn.length < 2) return;
      if (pn.includes(n)) { c.push({ p, len: pn.length }); return; }          // レジ側の名前のほうが長い
      if (n.includes(pn)) {                                                    // 予約側の名前のほうが長い
        // 余った部分に「牛しぐれ」のような別の商品を表す言葉が残るなら、別の商品なので合わせない(括弧の注記や2文字以内の差だけ許す)
        const rest = n.replace(pn, "").replace(/[（(][^）)]*[）)]/g, "");
        if (rest.length <= 2) c.push({ p, len: pn.length });
      }
    }); });
    c.sort((a, b) => b.len - a.len);
    return c[0] ? c[0].p : null;
  }
  window.resMatch = matchProduct;
  window.resPay = function (id) {
    const r = R.list.find((x) => x.reservationId === id); if (!r) return;
    if (state.orders.some((o) => !o.voided && o.resId === id)) { toast("この予約はすでに会計済みです", null, 2500); return; }
    const take = r.orderType !== "来店";
    const fee = Number(r.packagingFee) || 0;
    const build = (once) => {
      const lines = [], unmatched = [];
      parseItems(r, once).forEach((it) => {
        const p = matchProduct(it.name);
        if (p) lines.push({ pid: p.id, name: p.name, qty: it.qty, to: 0, unitIncl: Number(p.priceIncl) || 0, taxRate: Number(p.taxRate) || 0, cost: Number(p.cost) || 0 });
        else { unmatched.push(it.name); lines.push({ pid: "", name: it.name, qty: it.qty, to: 0, unitIncl: it.price != null ? it.price : 0, taxRate: 0, cost: 0 }); }
      });
      if (take && fee > 0) {
        const pk = activeProducts().find((p) => /資材|包材/.test(p.name));
        lines.push(pk ? { pid: pk.id, name: pk.name, qty: 1, to: 0, unitIncl: fee, taxRate: Number(pk.taxRate) || 0, cost: Number(pk.cost) || 0 } : { pid: "", name: "テイクアウト包材代", qty: 1, to: 0, unitIncl: fee, taxRate: 0, cost: 0 });
      }
      return { lines, unmatched, sum: lines.reduce((a, i) => a + i.unitIncl * i.qty, 0) };
    };
    // 追加オプション(○○増し等)が「1個ごと」か「1回だけ」か分からないため、予約の合計と合う方を採用する
    let B = build(false); if (Number(r.total) && B.sum !== Number(r.total)) { const B2 = build(true); if (B2.sum === Number(r.total)) B = B2; }
    const lines = B.lines, unmatched = B.unmatched;
    if (take) lines.forEach((i) => { if (canTake(i.name)) i.to = i.qty; });
    const memo = (`予約${r.reservationId} ${r.name}様 ${r.notes || ""}`).trim().slice(0, 60);
    state.draft = { guests: 1, items: lines, cat: null, allTo: take, memo, resId: id, resServedAt: servedTs(id) };
    state.guestStr = "";
    go("items");
    const sum = B.sum;
    if (unmatched.length) toast("⚠ レジに無い商品があります：" + unmatched.join("、") + "（商品設定の「予約サイトでの正式名称」に登録すると、次から自動で合います。今回は金額を確認してください）", null, 9000, true);
    else if (Number(r.total) && sum !== Number(r.total)) toast(`⚠ 予約の合計（${yen(Number(r.total))}）とレジの合計（${yen(sum)}）が違います。内容を確認してください`, null, 9000, true);
  };

  // ---------- 提供前画面の予約カード ----------
  const st = document.createElement("style");
  st.textContent = `
  .resbar{display:flex;gap:8px;align-items:stretch;padding:6px 12px;background:#f4eefb;border-bottom:1px solid #ddd;overflow-x:auto;flex-shrink:0}
  .resbar .rl{align-self:center;font-weight:800;color:#6b3fa0;font-size:14px;white-space:nowrap;margin-right:2px}
  .rcard{flex:0 0 auto;width:190px;background:#fff;border:2px dashed #b794e0;border-radius:10px;padding:6px 8px;display:flex;flex-direction:column;gap:2px}
  .rcard.soon{border-color:#e0a21b;background:#fffaf0}.rcard.late{border-color:#e05a4a;background:#fff3f1}
  .rcard.fresh{animation:rflash 1s infinite alternate}
  @keyframes rflash{from{box-shadow:0 0 0 0 rgba(107,63,160,.0)}to{box-shadow:0 0 0 4px rgba(107,63,160,.35)}}
  .rcard .rt{display:flex;justify-content:space-between;align-items:baseline;font-weight:800}
  .rcard .rt b{font-size:19px}.rcard .rt span{font-size:12px;color:#c2580a}
  .rcard .rn{font-size:13px;color:#555;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .rcard .ri{font-size:13px;font-weight:600;line-height:1.3;max-height:56px;overflow:hidden}
  .rcard .rm{font-size:12px;color:#8a6d00;background:#fffbe6;border-radius:4px;padding:1px 4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .rcard.srv{border:2px solid #e0a020;background:#fff8e6}
  .rcard .rs2{display:flex;gap:6px;margin-top:2px}.rcard .rs2 button{flex:1;margin-top:0}
  .rcard button.pay{background:#2a9d5c}.rcard button.pre{background:#fff;color:#7b4bb3;border:1px solid #b794e0;font-size:12px;flex:0 0 auto;padding:8px 8px}
  .rcard button{border:none;border-radius:8px;background:#7b4bb3;color:#fff;font-weight:800;padding:8px 0;font-size:15px;margin-top:2px}
  `;
  document.head.appendChild(st);
  const toMin = (t) => { const m = String(t).match(/(\d+):(\d+)/); return m ? Number(m[1]) * 60 + Number(m[2]) : 0; };
  window.resBar = function () {
    if (!R.cfg.on || !R.cfg.url) return "";
    const paid = new Set(state.orders.filter((o) => !o.voided && o.resId).map((o) => o.resId));
    const todo = R.list.filter((r) => !paid.has(r.reservationId));
    if (!todo.length && R.ok !== false) return "";
    const nowM = new Date().getHours() * 60 + new Date().getMinutes(), now = Date.now();
    const cards = todo.map((r) => {
      const d = toMin(r.pickupTime) - nowM, cls = d < -10 ? "late" : d <= 15 ? "soon" : "";
      const f = R.fresh[r.reservationId] && now - R.fresh[r.reservationId] < 600000 ? "fresh" : "";
      const take = r.orderType === "来店" ? "来店" : "🥡持帰";
      const items = String(r.itemsText || "").split("\n").map((s) => s.trim()).filter(Boolean).join(" ／ ");
      const sv = servedTs(r.reservationId);
      const btns = sv ? `<button class="pay" onclick="resPay('${esc(r.reservationId)}')">会計</button>`
        : `<button onclick="resServe('${esc(r.reservationId)}')">提供待ちにする</button>`;
      return `<div class="rcard ${sv ? "srv" : cls} ${f}"><div class="rt"><b>${esc(r.pickupTime)}</b><span>${sv ? "⏳ " + hm(sv) + " 提供待ち" : take + (d < 0 ? "・" + -d + "分過ぎ" : d <= 60 ? "・あと" + d + "分" : "")}</span></div>
        <div class="rn">${esc(r.name)} 様　${yen(Number(r.total) || 0)}</div><div class="ri">${esc(items)}</div>${r.notes ? `<div class="rm">📝 ${esc(r.notes)}</div>` : ""}
        ${btns}</div>`;
    }).join("");
    return `<div class="resbar"><div class="rl">📅 予約<br>${todo.length}件${R.ok === false ? '<br><span style="color:#c0392b;font-size:11px">接続エラー</span>' : ""}</div>${cards}</div>`;
  };


  // ---------- 予約サイトの商品名と、レジの商品を自動で結びつける ----------
  // 略称は正式名称の一部の文字でできていることが多いので、「他の商品名にはない文字」ほど重く見て照合する
  function makeScorer(resNames, ps) {
    const R2 = resNames.map(norm);
    const wt = (c) => { const k = Math.max(1, R2.filter((n) => n.includes(c)).length); return 1 / (k * k * k); };
    return (resName) => {
      const n = norm(resName), rcs = [...new Set(n.split(""))], rtot = rcs.reduce((x, c) => x + wt(c), 0) || 1;
      // 「増し」「追加」「無し」「抜き」などの注文の変更(トッピング)は、同じ言葉を持つ商品としか合わせない
      const mk = (t) => /増|追加|無し|なし|抜き|トッピング/.test(t);
      const sc = ps.filter((p) => norm(p.name) && mk(n) === mk(norm(p.name))).map((p) => {
        const pn = norm(p.name), cs = [...new Set(pn.split(""))];
        const tot = cs.reduce((x, c) => x + wt(c), 0) || 1;
        const cov = cs.filter((c) => n.includes(c)).reduce((x, c) => x + wt(c), 0) / tot;   // レジの名前の文字が、予約側にどれだけあるか
        const rev = rcs.filter((c) => pn.includes(c)).reduce((x, c) => x + wt(c), 0) / rtot; // 予約側の特徴的な文字(牛しぐれ等)を、レジの名前が説明できているか
        return { p, cov, s: cov > 0 && rev > 0 ? (2 * cov * rev) / (cov + rev) : 0 };
      }).filter((x) => x.cov >= 0.75).sort((x, y) => y.s - x.s);
      // 「だし巻き卵サンド」のような共通部分だけの商品は、特徴的な文字(牛しぐれ等)を説明できないので点が低くなる
      return { p: sc[0] ? sc[0].p : null, score: sc[0] ? sc[0].s : 0, gap: sc[0] ? sc[0].s - (sc[1] ? sc[1].s : 0) : 0 };
    };
  }
  window.resAutoLink = async () => {
    try {
      const u = R.cfg.url.trim();
      const r = await fetch(u + (u.includes("?") ? "&" : "?") + "action=config");
      const j = await r.json();
      const menu = (j && (j.menu || (j.config && j.config.menu))) || [];
      if (!menu.length) { toast("予約サイトの商品一覧を読み込めませんでした", null, 4000, true); return; }
      const ps = activeProducts();
      const done = [], same = [], ask = [];
      // 予約サイトの商品名とオプション名(「サーモン増し +100円」の金額部分を除く)の両方を対象にする
      const names = [];
      menu.forEach((m) => { if (m && m.name) names.push(m.name); (m.options || []).forEach((o) => { const l = String(typeof o === "string" ? o : o.label || "").replace(/[+＋]\s*[\d,]+\s*円?/, "").trim(); if (l) names.push(l); }); });
      const plan = {};
      const uniq = [...new Set(names)], scorer = makeScorer(uniq, ps);
      uniq.forEach((nm) => {
        if (ps.some((p) => namesOf(p).includes(norm(nm)))) { same.push(nm); return; }
        const { p, score, gap } = scorer(nm);
        if (p && score >= 0.35 && gap >= 0.08) { (plan[p.id] = plan[p.id] || { p, add: [] }).add.push(nm); done.push([nm, p.name, score]); }
        else ask.push([nm, p ? p.name : "", score]);
      });
      Object.values(plan).forEach(({ p, add }) => {
        const cur = String(p.resNames || "").split(/[、,，\n]/).map((x) => x.trim()).filter(Boolean);
        const merged = cur.concat(add.filter((x) => !cur.includes(x)));
        Store.patch("products", p.id, { resNames: merged.join("、") });
      });
      const row = (a) => `<div class="note" style="margin:4px 0">${esc(a[0])} ⇔ ${esc(a[1] || "（該当なし）")}</div>`;
      showModal(`<h3>予約サイトの商品名を合わせました</h3>
        <p class="note">予約サイトの商品 ${names.length}件のうち、すでに合っていたもの ${same.length}件、今回自動で登録したもの ${done.length}件、合わせられなかったもの ${ask.length}件です。</p>
        ${done.length ? `<label class="field">今回登録（予約サイトの名前 ⇔ レジの商品）</label>${done.map(row).join("")}` : ""}
        ${ask.length ? `<label class="field">合わせられなかった（レジの商品設定で手入力してください。右は近い候補）</label>${ask.map(row).join("")}` : ""}
        <div class="row-btns" style="margin-top:12px"><button class="btn pri" style="flex:1" onclick="closeModal()">閉じる</button></div>`);
    } catch (e) { toast("予約サイトに接続できませんでした", null, 4000, true); }
  };

  // ---------- 設定画面 ----------
  window.resCfgSave = async () => {
    const g = (id) => (document.getElementById(id) || {}).value || "";
    R.cfg = { url: YOYAKU_URL, pass: g("rs_pass").trim(), on: !!(document.getElementById("rs_on") || {}).checked };
    try { localStorage.setItem("reg_res_cfg", JSON.stringify(R.cfg)); } catch (e) {}
    const ok = await apiSet(CFG_KEY, R.cfg);
    toast(ok ? "予約連携の設定を保存しました（他のタブレットにも反映されます）" : "この端末に保存しました（GASに保存できませんでした）", null, 3500);
    R.first = true; poll(true);
  };
  const _vs = window.viewSettings;
  window.viewSettings = function () {
    const base = _vs(), i = base.lastIndexOf("</div></div>");
    const c = R.cfg;
    const panel = `<div class="panel" style="margin-top:12px"><label class="field" style="margin-top:0">予約サイト連携（当日の予約をレジに表示）</label>
      <label class="field">管理画面のパスコード</label><input class="inp" id="rs_pass" type="password" value="${esc(c.pass)}" />
      <label style="display:flex;gap:10px;align-items:center;margin-top:12px;font-weight:700"><input type="checkbox" id="rs_on" ${c.on ? "checked" : ""} style="width:22px;height:22px" />予約を取り込む</label>
      <div class="row-btns" style="margin-top:10px"><button class="btn pri" onclick="resCfgSave()">保存して接続確認</button><button class="btn" onclick="resTestSound()">🔔 音のテスト</button></div>
      <div class="row-btns" style="margin-top:8px"><button class="btn" onclick="resAutoLink()">🔗 予約サイトの商品名と自動で合わせる</button></div>
      <div class="note" style="margin-top:8px">${!c.on ? "オフです。" : R.ok === true ? `接続OK（今日の予約 ${R.list.length}件）` : R.ok === false ? `<span style="color:#c0392b">接続エラー：${esc(R.msg)}</span>` : "確認中…"}　音は、営業開始時に一度画面をタップすると鳴るようになります。</div></div>`;
    return i < 0 ? base : base.slice(0, i + 6) + panel + base.slice(i + 6);
  };
})();
