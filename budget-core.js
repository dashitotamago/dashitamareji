// 定時報告アプリ(teiji-report.html)の予算計算を、そのまま取り出したもの。レジ締めで同じ予算判定を使うためのファイルです。
(function () {
const API = window.REG_API_URL;
const LATE_BUDGET_MULT = 0.8;
// シフトの枠の設定が未保存のときに使う初期値(定時報告アプリと同じ)
const DEFAULT_WEEKDAY_SLOTS = [{ id: "w1", label: "ワンオペ", start: "09:00", end: "18:00" }];
const DEFAULT_HOLIDAY_SLOTS = [
  { id: "s1", label: "10:00〜15:00", start: "10:00", end: "15:00" },
  { id: "s2", label: "11:30〜16:30", start: "11:30", end: "16:30" },
];
const DEFAULT_HOLIDAY_END_SLOTS = [
  { id: "h1", label: "10:00〜15:00", start: "10:00", end: "15:00" },
  { id: "h2", label: "11:30〜16:30", start: "11:30", end: "16:30" },
];
const _holidayCache = {};
let _allCfgCache = null;
const state = { targetDate: "", checkpoint: "close", holidays: [], dateOverrides: {}, nextMonthHolidays: [], weekdaySlots: [], holidaySlots: [], holidayEndSlots: [],
  confirmedMonth: {}, confirmed: {}, monthBudget: 0, dayOv: {}, avgWage: 1200, staffHours: [], sales: 0, staffDirectory: [] };
async function apiListValues(prefix) {
  const res = await fetch(`${API}?action=listValues&prefix=${encodeURIComponent(prefix)}`);
  const data = await res.json(); const out = {};
  for (const it of (data && data.items) || []) { if (it.value == null || it.value === "") continue; try { out[it.key] = JSON.parse(it.value); } catch (e) {} }
  return out;
}
// 手入力の労働時間(定時報告の「人・時間」一覧と同じ)
function totalLaborHours() { return state.staffHours.reduce((a, s) => a + (Number(s.hours) || 0), 0); }
function cumulativeStaffList() { return state.staffHours.filter((s) => s.name && Number(s.hours) > 0).map((s) => ({ name: s.name, hours: Number(s.hours) })); }
function cumulativeHoursTotal() { return totalLaborHours(); }
function calculatedLaborHours() {
  const slots = slotsForDate(new Date(state.targetDate + "T00:00:00")); let h = 0;
  for (const s of slots) { if (!state.confirmed[s.id]) continue; h += Math.max(0, hmToMinutes(s.end) - hmToMinutes(s.start)) / 60; }
  return h;
}
function effSales() { return Math.max(0, Number(state.sales) || 0); }
function dateKey(d) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; }
function monthKey(d) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; }
function hmToMinutes(hm) { const [h, m] = String(hm).split(":").map(Number); return (h || 0) * 60 + (m || 0); }
function fmtNum(n) { return Math.round(n).toLocaleString("ja-JP"); }
function round2(h) { return Math.round((Number(h) || 0) * 100) / 100; }
function fmtH(h) { return String(Math.round((Number(h) || 0) * 100) / 100); }
function nthMonday(year, month, n) {
  const d = new Date(year, month - 1, 1);
  let count = 0;
  while (true) {
    if (d.getDay() === 1) { count++; if (count === n) return new Date(d); }
    d.setDate(d.getDate() + 1);
  }
}
function vernalEquinox(year) { return Math.floor(20.8431 + 0.242194 * (year - 1980) - Math.floor((year - 1980) / 4)); }
function autumnalEquinox(year) { return Math.floor(23.2488 + 0.242194 * (year - 1980) - Math.floor((year - 1980) / 4)); }
function getJapanHolidays(year) {
  if (_holidayCache[year]) return _holidayCache[year];
  const list = [];
  const add = (m, d, name) => list.push({ date: new Date(year, m - 1, d), name });
  add(1, 1, "元日");
  list.push({ date: nthMonday(year, 1, 2), name: "成人の日" });
  add(2, 11, "建国記念の日");
  add(2, 23, "天皇誕生日");
  add(3, vernalEquinox(year), "春分の日");
  add(4, 29, "昭和の日");
  add(5, 3, "憲法記念日");
  add(5, 4, "みどりの日");
  add(5, 5, "こどもの日");
  list.push({ date: nthMonday(year, 7, 3), name: "海の日" });
  add(8, 11, "山の日");
  list.push({ date: nthMonday(year, 9, 3), name: "敬老の日" });
  add(9, autumnalEquinox(year), "秋分の日");
  list.push({ date: nthMonday(year, 10, 2), name: "スポーツの日" });
  add(11, 3, "文化の日");
  add(11, 23, "勤労感謝の日");
  const byKey = {};
  for (const h of list) byKey[dateKey(h.date)] = h.name;
  for (const h of [...list]) {
    if (h.date.getDay() === 0) {
      let sub = new Date(h.date);
      do { sub.setDate(sub.getDate() + 1); } while (byKey[dateKey(sub)]);
      byKey[dateKey(sub)] = "振替休日";
    }
  }
  const sortedKeys = Object.keys(byKey).sort();
  for (const k of sortedKeys) {
    const d = new Date(k + "T00:00:00");
    const next = new Date(d); next.setDate(next.getDate() + 2);
    const between = new Date(d); between.setDate(between.getDate() + 1);
    if (between.getDay() !== 0 && !byKey[dateKey(between)] && byKey[dateKey(next)]) byKey[dateKey(between)] = "国民の休日";
  }
  _holidayCache[year] = byKey;
  return byKey;
}
function isPublicHoliday(d) { return !!getJapanHolidays(d.getFullYear())[dateKey(d)]; }
function pickSlots(category, snapshot, liveCfg) {
  const legacyKey = category === "holiday" ? "saturday" : category === "holidayEnd" ? "sundayHoliday" : null;
  if (snapshot) {
    if (snapshot[category] && snapshot[category].length) return snapshot[category];
    if (legacyKey && snapshot[legacyKey] && snapshot[legacyKey].length) return snapshot[legacyKey];
    if (category !== "weekday" && snapshot.weekend && snapshot.weekend.length) return snapshot.weekend;
  }
  if (liveCfg) {
    if (liveCfg[category] && liveCfg[category].length) return liveCfg[category];
    if (legacyKey && liveCfg[legacyKey] && liveCfg[legacyKey].length) return liveCfg[legacyKey];
    if (category !== "weekday" && liveCfg.weekend && liveCfg.weekend.length) return liveCfg.weekend;
  }
  if (category === "weekday") return DEFAULT_WEEKDAY_SLOTS;
  if (category === "holiday") return DEFAULT_HOLIDAY_SLOTS;
  return DEFAULT_HOLIDAY_END_SLOTS;
}
async function resolveSlotsFor(mKey, cfgM, monthlyMap) {
  const own = monthlyMap && monthlyMap["slotsConfig:" + mKey];
  if (own) return own;
  if (cfgM && cfgM.slotsSnapshot) return cfgM.slotsSnapshot;
  let [y, m] = mKey.split("-").map(Number);
  for (let i = 0; i < 24; i++) {
    m--; if (m === 0) { m = 12; y--; }
    const k = `${y}-${String(m).padStart(2, "0")}`;
    if (monthlyMap && monthlyMap["slotsConfig:" + k]) return monthlyMap["slotsConfig:" + k];
    if (!_allCfgCache) _allCfgCache = apiListValues("config:");
    const all = await _allCfgCache;
    const c = all["config:" + k];
    if (c && c.slotsSnapshot) return c.slotsSnapshot;
  }
  return null;
}
function isAutoNonWorking(d) { const dow = d.getDay(); return dow === 0 || dow === 6 || isPublicHoliday(d); }
function isNonWorkingDay(d) { return isAutoNonWorking(d) || state.holidays.includes(dateKey(d)); }
function dayCategory(d) {
  if (!isNonWorkingDay(d)) return "weekday";
  const next = new Date(d);
  next.setDate(next.getDate() + 1);
  const nk = dateKey(next);
  const nextNonWorking = isAutoNonWorking(next) || state.holidays.includes(nk) || (state.nextMonthHolidays || []).includes(nk);
  return nextNonWorking ? "holiday" : "holidayEnd";
}
function slotsForDate(d) {
  const override = state.dateOverrides[dateKey(d)];
  if (override && override.length) return override;
  const cat = dayCategory(d);
  if (cat === "holiday") return state.holidaySlots;
  if (cat === "holidayEnd") return state.holidayEndSlots;
  return state.weekdaySlots;
}
function weightForPeople(n) { return n <= 0 ? 0 : n === 1 ? 1 : n === 2 ? 1.5 : 1.3; }
function dayBudgetItems(slots, dayConf) {
  const hasConf = Object.values(dayConf || {}).some(Boolean);
  const items = [];
  for (const s of slots || []) {
    const name = hasConf ? (dayConf || {})[s.id] : "slot:" + s.id;
    if (!name) continue;
    const st = hmToMinutes(s.start), en = hmToMinutes(s.end);
    if (en > st) items.push({ name, st, en });
  }
  return items;
}
function dayLastEnd(slots, dayConf) {
  const items = dayBudgetItems(slots, dayConf);
  if (!items.length) return "";
  const m = Math.max(...items.map((i) => i.en));
  return String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0");
}
function dayBudgetPeople(slots, dayConf) {
  const items = dayBudgetItems(slots, dayConf);
  let max = 0;
  for (const a of items) {
    const names = new Set();
    for (const b of items) if (b.st <= a.st && a.st < b.en) names.add(b.name);
    if (names.size > max) max = names.size;
  }
  return max;
}
function dayPlannedHours(slots, dayConf) {
  // その日の予定労働時間(確定シフトの合計。確定前の日は枠の合計)
  const hasConf = Object.values(dayConf || {}).some(Boolean);
  let h = 0;
  for (const s of slots || []) {
    if (hasConf && !(dayConf || {})[s.id]) continue;
    h += Math.max(0, hmToMinutes(s.end) - hmToMinutes(s.start)) / 60;
  }
  return round2(h);
}
function monthBudgetInfo() {
  const [y, m] = state.targetDate.split("-").map(Number);
  let sum = 0, wT = 0, pT = 0, hT = 0, nT = 0, lT = 0, lastEndT = "", ovT = null;
  const d = new Date(y, m - 1, 1);
  while (d.getMonth() === m - 1) {
    const k = dateKey(d);
    const slots = slotsForDate(d);
    const dayConf = (state.confirmedMonth || {})[k] || {};
    const people = dayBudgetPeople(slots, dayConf);
    const w = weightForPeople(people);
    const h = dayPlannedHours(slots, dayConf);
    sum += w * h;
    if (k === state.targetDate) { wT = w; pT = people; nT = h; lT = 0; hT = h; lastEndT = dayLastEnd(slots, dayConf); const o = (state.dayOv || {})[k]; ovT = (o !== undefined && o !== null && o !== "" && Number.isFinite(Number(o))) ? Math.round(Number(o)) : null; }
    d.setDate(d.getDate() + 1);
  }
  const mb = Number(state.monthBudget) || 0;
  const base = mb > 0 && sum > 0 ? mb / sum : 0;
  return { weight: wT, people: pT, hours: hT, normal: nT, late: lT, lastEnd: lastEndT, sum, baseRate: base, rate: base * wT, ov: ovT };
}
function budgetCalc() {
  const g = monthBudgetInfo();
  const delta = cumulativeHoursTotal() - calculatedLaborHours();
  let normal = g.hours, late = 0;
  if (delta > 0) late = delta; else normal = Math.max(0, g.hours + delta);
  normal = round2(normal); late = round2(late);
  const present = cumulativeStaffList().length; // 時間が0より大きいスタッフの人数
  const people = g.people > 0 ? Math.min(g.people, present) : present;
  const mult = weightForPeople(people);
  // 日ごとに変更した予算(管理者が設定)がある日は、その金額を基準にする(他の日の単価は変えない)
  const ov = g.ov;
  let baseRate = g.baseRate, fixed = false;
  if (ov != null) { if (g.hours * g.weight > 0) baseRate = ov / (g.hours * g.weight); else fixed = true; }
  const hoursAll = round2(normal + late);
  const rate = fixed ? ov / Math.max(hoursAll, 1) : baseRate * mult;
  return { hours: hoursAll, normal, late, rate, mult, people, planned: g.hours, weight: g.weight, plannedPeople: g.people, baseRate, ov, fixed };
}
function budgetBreakdownText() {
  const c = budgetCalc();
  const r = Math.round(c.rate);
  if (c.late > 0) return `${fmtH(c.normal)}h×${fmtNum(r)}円＋延長${fmtH(c.late)}h×${fmtNum(Math.round(c.rate * LATE_BUDGET_MULT))}円`;
  return `${fmtH(c.hours)}h×${fmtNum(r)}円`;
}
function effectiveBudget() {
  const c = budgetCalc();
  if (c.fixed) return Math.round(c.ov);
  return Math.round(c.rate * (c.normal + LATE_BUDGET_MULT * c.late));
}
function unitInfo() {
  const g = budgetCalc();
  const budget = effectiveBudget();
  const hours = totalLaborHours();
  const sales = effSales();
  const salesUnit = hours > 0 ? sales / hours : 0;
  const budgetUnit = g.hours > 0 ? budget / g.hours : g.rate; // 16:30以降の0.8倍を含めた、1時間あたりの平均予算
  return { budget, planned: g.planned, budgetUnit, hours, sales, salesUnit, ok: budgetUnit > 0 && salesUnit >= budgetUnit };
}
function periodHoursBreakdown(fromMin, toMin) {
  const d = new Date(state.targetDate + "T00:00:00");
  const slots = slotsForDate(d);
  const byName = {};
  for (const s of slots) {
    const name = state.confirmed[s.id];
    if (!name) continue;
    const startMin = hmToMinutes(s.start);
    const endMin = hmToMinutes(s.end);
    const overlapStart = Math.max(startMin, fromMin);
    const overlapEnd = Math.min(endMin, toMin);
    const minutes = Math.max(0, overlapEnd - overlapStart);
    if (minutes <= 0) continue;
    const h = minutes / 60;
    byName[name] = (byName[name] || 0) + h;
  }
  return Object.entries(byName).map(([name, hours]) => ({ name, hours: round2(hours) })).sort((a, b) => b.hours - a.hours);
}
function prevKey(date) { const d = new Date(date + "T00:00:00"); d.setDate(d.getDate() - 1); return dateKey(d); }
async function load(date) {
  const mKey = date.slice(0, 7);
  const nd = new Date(date + "T00:00:00"); nd.setDate(nd.getDate() + 1);
  const nextMKey = monthKey(nd);
  const keys = ["staffList", "slotsConfig", "avgWageForReport", "regAvgWage", "confirmed:" + mKey, "monthBudget:" + mKey, "dayBudgetOverride:" + mKey, "teijiReport:" + date + ":close"];
  const res = await fetch(`${API}?action=getMany&keys=${encodeURIComponent(JSON.stringify(keys))}&prefixes=${encodeURIComponent(JSON.stringify(["slotsConfig:", "config:"]))}`);
  const data = await res.json();
  if (!data || !data.values) throw new Error("bad response");
  const v = {}, l = {};
  for (const k in data.values) { try { v[k] = JSON.parse(data.values[k]); } catch (e) {} }
  for (const pf in data.lists || {}) { l[pf] = {}; for (const it of data.lists[pf]) { try { l[pf][it.key] = JSON.parse(it.value); } catch (e) {} } }
  const cfgAll = l["config:"] || {};
  const cfg = cfgAll["config:" + mKey] || null;
  const nextCfg = nextMKey !== mKey ? (cfgAll["config:" + nextMKey] || null) : null;
  _allCfgCache = Promise.resolve(cfgAll);
  state.targetDate = date;
  state.holidays = (cfg && cfg.holidays) || [];
  state.dateOverrides = (cfg && cfg.dateOverrides) || {};
  state.nextMonthHolidays = (nextCfg && nextCfg.holidays) || [];
  const slotsCfg = v.slotsConfig || null;
  const snap = await resolveSlotsFor(mKey, cfg, l["slotsConfig:"] || {});
  state.weekdaySlots = pickSlots("weekday", snap, slotsCfg);
  state.holidaySlots = pickSlots("holiday", snap, slotsCfg);
  state.holidayEndSlots = pickSlots("holidayEnd", snap, slotsCfg);
  state.confirmedMonth = v["confirmed:" + mKey] || {};
  state.confirmed = state.confirmedMonth[date] || {};
  // 平均時給: レジ締め専用の設定(regAvgWage)を使う。まだ決めていなければ、定時報告アプリの値を初期値として使う
  state.avgWage = v.regAvgWage != null && v.regAvgWage !== "" ? Number(v.regAvgWage) : (v.avgWageForReport != null ? Number(v.avgWageForReport) : 1200);
  state.monthBudget = Number(v["monthBudget:" + mKey]) || 0;
  state.dayOv = v["dayBudgetOverride:" + mKey] || {};
  let names = []; const sl = v.staffList;
  try { const arr = typeof sl === "string" ? JSON.parse(sl) : sl; names = (arr || []).map((x) => (typeof x === "string" ? x : x && x.name)).filter(Boolean); } catch (e) {}
  state.staffDirectory = names;
  return { existingClose: v["teijiReport:" + date + ":close"] || null };
}
window.RegBudget = {
  state, load, effectiveBudget, budgetCalc, budgetBreakdownText, unitInfo, totalLaborHours, cumulativeStaffList, periodHoursBreakdown,
  isHolidayStr: (s) => isPublicHoliday(new Date(s + "T00:00:00")),
  plannedBreakdown: () => periodHoursBreakdown(0, Infinity),
  laborCost: () => totalLaborHours() * state.avgWage,
};
})();
