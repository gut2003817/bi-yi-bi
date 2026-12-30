// 兩台裝置的合併。每個欄位記住最後修改的時間，合併時各取較新的，
// 所以手機改分類、電腦改備註，兩邊都會留下。不管合併幾次、先後順序如何，結果都一樣。
import { empty, tidySplit, counts } from './ledger.js';
import { mask, clean } from './parse.js';
import { invOf, tidyItems } from './invoice.js';
import { CATS, ruleKey } from './classify.js';
import { monthOf } from './time.js';

export const MAPS = ['learned', 'budgets', 'rules', 'ignore'];
const META = new Set(['b', 'f']); // b 是建立時間，f 是各欄位的修改時間
const own = (o, k) => (o && Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined);
export const canon = (v) => (v === undefined ? '' : v && typeof v === 'object' ? (Array.isArray(v) ? `[${v.map(canon).join()}]` : `{${Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => JSON.stringify(k) + ':' + canon(v[k])).join()}}`) : JSON.stringify(v));

export const fresh = () => ({ ...empty(), clk: {}, wiped: 0, hi: 0 });
const clockOf = (r, k) => own(r.f, k) || r.b || 0;

// 每次操作後蓋時間章。時鐘只會往前：某台裝置時間慢了，它之後的修改仍然算比較新
export function stamp(before, after, now) {
  if (before === after) return before;
  const ts = Math.max(now, (before.hi || 0) + 1), old = new Map(before.rows.map((r) => [r.id, r]));
  const rows = before.rows === after.rows ? before.rows : after.rows.map((r) => {
    const p = old.get(r.id);
    if (!p) return { ...r, b: ts, f: {} };
    if (p === r) return r;
    const f = { ...p.f };
    for (const k of new Set([...Object.keys(p), ...Object.keys(r)])) if (!META.has(k) && canon(p[k]) !== canon(r[k])) f[k] = ts;
    return { ...r, b: p.b || 0, f };
  });
  const clk = { ...before.clk };
  for (const m of MAPS) if (before[m] !== after[m]) for (const k of new Set([...Object.keys(before[m] || {}), ...Object.keys(after[m] || {})])) if (canon(own(before[m], k)) !== canon(own(after[m], k))) clk[`${m}:${k}`] = ts;
  return { ...after, rows, clk, wiped: before.wiped || 0, hi: ts };
}
// 清除全部也要讓其他裝置知道，所以留下一個時間點：在那之前的都不算數
export const wipe = (state, now) => { const ts = Math.max(now, (state.hi || 0) + 1); return { ...fresh(), wiped: ts, hi: ts }; };

const newer = (x, cx, y, cy) => (cx !== cy ? cx > cy : canon(x) >= canon(y));
export function mergeRow(a, b) {
  if (a === b) return a;
  if ((a.b || 0) !== (b.b || 0)) return (a.b || 0) > (b.b || 0) ? a : b;
  const out = {}, f = {};
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (META.has(k)) continue;
    const ca = clockOf(a, k), cb = clockOf(b, k), v = newer(a[k], ca, b[k], cb) ? a[k] : b[k], c = Math.max(ca, cb);
    if (v !== undefined) out[k] = v;
    if (c > (a.b || 0)) f[k] = c;
  }
  const row = { ...out, b: a.b || 0, f };
  const same = canon(row);
  return same === canon(a) ? a : same === canon(b) ? b : row;
}
export function merge(a, b) {
  const wiped = Math.max(a.wiped || 0, b.wiped || 0), by = new Map();
  for (const r of [...a.rows, ...b.rows]) { const p = by.get(r.id); by.set(r.id, p ? mergeRow(p, r) : r); }
  const rows = [...by.values()].filter((r) => (r.b || 0) > wiped || !wiped).sort((x, y) => y.at - x.at || (x.id < y.id ? -1 : 1));
  const clk = {}, maps = {};
  for (const m of MAPS) maps[m] = {};
  const keys = new Set([a, b].flatMap((s) => [...Object.keys(s.clk || {}), ...MAPS.flatMap((m) => Object.keys(s[m] || {}).map((k) => `${m}:${k}`))]));
  for (const key of [...keys].sort()) {
    const i = key.indexOf(':'), m = key.slice(0, i), k = key.slice(i + 1);
    if (!MAPS.includes(m) || k === '__proto__') continue;
    const ca = own(a.clk, key) || 0, cb = own(b.clk, key) || 0, va = own(a[m], k), vb = own(b[m], k), c = Math.max(ca, cb);
    if (wiped && c <= wiped) continue;
    const v = newer(va, ca, vb, cb) ? va : vb;
    if (v !== undefined) maps[m][k] = v;
    if (c) clk[key] = c;
  }
  // 略過紀錄只是這台裝置的說明，不同步
  return { v: 1, rows, ...maps, skipped: a.skipped && a.skipped.length ? a.skipped : b.skipped || [], clk, wiped, hi: Math.max(a.hi || 0, b.hi || 0, wiped) };
}

// 從本機、雲端或檔案讀進來的都當成不可信的輸入：型別不對就丟掉，長數字一樣要遮
const STATUS = ['pending', 'done', 'dropped'], TYPE = ['spend', 'refund', 'transfer', 'income'];
const num = (v) => (Number.isFinite(v) && v >= 0 ? v : 0);
function cleanRow(r) {
  if (!r || typeof r !== 'object' || typeof r.id !== 'string' || !/^[\w.-]{1,60}$/.test(r.id) || !STATUS.includes(r.status) || !TYPE.includes(r.type) || !(num(r.at) > 0)) return null;
  const text = (v, n) => (typeof v === 'string' ? mask(v).slice(0, n) : '');
  // 系統自己寫的說明不能再正規化一次，不然全形逗號會變半形，和雲端那份永遠對不起來
  const said = (v, n) => (typeof v === 'string' ? v.replace(/\d{9,}/g, '****').slice(0, n) : '');
  const out = { id: r.id, hash: typeof r.hash === 'string' ? r.hash.slice(0, 200) : r.id, at: r.at, status: r.status, type: r.type, amount: num(r.amount), cur: /^[A-Z]{3}$/.test(r.cur) ? r.cur : 'TWD', merchant: text(r.merchant, 30), cat: CATS.includes(r.cat) ? r.cat : clean(r.cat).slice(0, 10), how: text(r.how, 10), why: said(r.why, 60), card: text(r.card, 30), apps: Array.isArray(r.apps) ? r.apps.slice(0, 4).map((x) => clean(x).slice(0, 20)) : [], claim: r.claim === true, note: typeof r.note === 'string' ? clean(r.note).slice(0, 80) : '', raw: text(r.raw, 300), flag: said(r.flag, 80) };
  if (r.noTime === true || r.noTime === false) out.noTime = r.noTime;
  if (r.split !== undefined) out.split = tidySplit(r.split);
  if (invOf(r.inv)) out.inv = invOf(r.inv);
  const items = tidyItems(r.items); if (items) out.items = items;
  if (r.voided === true) out.voided = true;
  const f = {};
  if (r.f && typeof r.f === 'object') for (const [k, v] of Object.entries(r.f)) if (/^\w{1,12}$/.test(k) && k !== '__proto__' && num(v) > 0) f[k] = v;
  return { ...out, b: num(r.b), f };
}
export function normalize(raw) {
  const s = fresh();
  if (!raw || typeof raw !== 'object') return s;
  s.rows = (Array.isArray(raw.rows) ? raw.rows : []).map(cleanRow).filter(Boolean);
  const each = (m, f) => { if (raw[m] && typeof raw[m] === 'object' && !Array.isArray(raw[m])) for (const [k, v] of Object.entries(raw[m])) { const x = k !== '__proto__' && k.length <= 60 ? f(v, k) : undefined; if (x !== undefined) s[m][k] = x; } };
  each('learned', (v) => { const c = counts(v); return Object.keys(c).length ? c : undefined; });
  each('budgets', (v, k) => (CATS.includes(k) && v > 0 && v <= 1e7 ? Math.round(v) : undefined));
  each('rules', (v, k) => (CATS.includes(v) && ruleKey(k) === k ? v : undefined));
  each('ignore', (v) => (v === true ? true : undefined));
  each('clk', (v, k) => (MAPS.includes(k.split(':')[0]) && num(v) > 0 ? v : undefined));
  s.wiped = num(raw.wiped);
  if (Array.isArray(raw.skipped)) s.skipped = raw.skipped.filter((x) => x && num(x.at) > 0).slice(0, 30).map((x) => ({ at: x.at, app: clean(x.app).slice(0, 20), why: String(x.why).slice(0, 40) }));
  let hi = Math.max(num(raw.hi), s.wiped);
  for (const r of s.rows) { hi = Math.max(hi, r.b); for (const k in r.f) hi = Math.max(hi, r.f[k]); }
  for (const k in s.clk) hi = Math.max(hi, s.clk[k]);
  s.hi = hi;
  return s;
}

// 雲端依月份分文件。單一文件上限是 256KB，太大就再切
const LIMIT = 80000; // 字數。中文一字最多三個位元組，全是中文也只有 240KB
export function toDocs(state) {
  const by = new Map(), docs = new Map();
  for (const r of [...state.rows].sort((x, y) => (x.id < y.id ? -1 : 1))) { const m = monthOf(r.at); if (!by.has(m)) by.set(m, []); by.get(m).push(r); }
  for (const [m, rows] of by) {
    let part = 1, size = 0, list = [];
    const flush = () => { docs.set(`m-${m}${part > 1 ? `-${part}` : ''}`, { v: 2, rows: list }); part++; size = 0; list = []; };
    for (const r of rows) { const n = canon(r).length; if (size + n > LIMIT) flush(); size += n; list.push(r); }
    flush();
  }
  docs.set('meta', { v: 2, wiped: state.wiped || 0, clk: state.clk, ...Object.fromEntries(MAPS.map((m) => [m, state[m] || {}])) });
  return docs;
}
export function fromDocs(docs) {
  let s = fresh();
  for (const [id, d] of docs) s = merge(s, normalize(id === 'meta' ? { ...d, rows: [] } : { rows: d && d.rows }));
  return s;
}

