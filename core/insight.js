// 看得懂錢去哪。每一句結論都由帳目算出來，資料不夠就說不夠，不硬湊。
import { shop } from './classify.js';
import { cost } from './ledger.js';
import { DAY, tw, fromTw, monthOf, addMonths, monthSpan, daysIn } from './time.js';

const cent = (n) => Math.round(n * 100) / 100;
const total = (R) => cent(R.reduce((s, r) => s + cost(r), 0));
// 和 summary 用同一套標準：台幣、已確認、不含代墊
export const spending = (rows, from, to) => rows.filter((r) => r.status === 'done' && r.cur === 'TWD' && !r.claim && (r.type === 'spend' || r.type === 'refund') && r.at >= from && r.at < to);

// 這個月還沒過完時，只拿上個月的同一段日子來比，不然月初永遠「比上月少」
export function windows(ym, now) {
  const cur = monthSpan(ym), prev = monthSpan(addMonths(ym, -1));
  const partial = ym === monthOf(now) && tw(now).d < cur.days;
  const day = partial ? tw(now).d : cur.days;
  return { cur, prev, partial, day, curTo: partial ? fromTw(cur.y, cur.m, day + 1) : cur.to, prevTo: partial && day < prev.days ? fromTw(prev.y, prev.m, day + 1) : prev.to };
}

const MIN_ROWS = 5;
export function comparable(rows, ym, now) {
  const w = windows(ym, now), a = spending(rows, w.cur.from, w.curTo), b = spending(rows, w.prev.from, w.prevTo);
  const first = rows.reduce((t, r) => (r.status === 'done' && r.at < t ? r.at : t), Infinity);
  let why = '';
  if (ym > monthOf(now)) why = '這個月還沒開始。';
  else if (!a.length) why = '這個月還沒有紀錄。';
  else if (first === Infinity || first >= w.prev.to) why = '上個月沒有紀錄，下個月就能開始比較。';
  // 上個月中途才開始記的話，「比上月多」只是因為上月沒記，不是真的花比較多
  else if (first > w.prev.from + 3 * DAY) { const p = tw(first); why = `上個月從 ${p.m}/${p.d} 才開始記，先不比較。`; }
  else if (a.length < MIN_ROWS || b.length < MIN_ROWS) why = `兩個月都要有 ${MIN_ROWS} 筆以上才比較，現在是 ${a.length} 筆和上月 ${b.length} 筆。`;
  return { ...w, a, b, ok: !why, why };
}

const WEEK = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];
const partOf = (h) => (h < 5 ? '深夜' : h < 11 ? '早上' : h < 14 ? '中午' : h < 17 ? '下午' : h < 23 ? '晚上' : '深夜');
// 找出差額主要從哪裡來。要能解釋一半以上，而且不是只有一次的巧合，才說得出口
export function cause(a, b, delta) {
  const sign = Math.sign(delta), need = Math.abs(delta) / 2, out = [];
  const group = (key, label, weight) => {
    const g = new Map();
    const add = (R, s) => R.forEach((r) => { const k = key(r); if (!k) return; const o = g.get(k) || { d: 0, n: 0, r }; o.d += s * cost(r); if (s === sign) { o.n++; o.r = r; } g.set(k, o); });
    add(a, 1); add(b, -1);
    for (const [k, o] of g) if (o.d * sign >= need && o.n >= 2) out.push({ text: label(k, o), score: Math.min(o.d * sign, Math.abs(delta) * 1.2) * weight });
  };
  group((r) => (r.noTime ? '' : WEEK[tw(r.at).dow] + partOf(tw(r.at).h)), (k) => k, 1.3);
  group((r) => shop(r.merchant), (k, o) => `「${o.r.merchant}」`, 1.2);
  group((r) => WEEK[tw(r.at).dow], (k) => k, 1);
  if (sign > 0) for (const r of a) if (cost(r) >= need) { const p = tw(r.at); out.push({ text: ` ${p.m}/${p.d} ${r.merchant ? `在「${r.merchant}」` : ''}那筆 ${cost(r).toLocaleString('en-US')} 元`, score: cost(r) }); }
  out.sort((x, y) => y.score - x.score || (x.text < y.text ? -1 : 1));
  return out[0] ? out[0].text : '';
}

const yuan = (n) => `${Math.round(Math.abs(n)).toLocaleString('en-US')} 元`;
export function monthReport(rows, ym, now) {
  const c = comparable(rows, ym, now), sum = total(c.a), before = total(c.b);
  const names = [...new Set([...c.a, ...(c.ok ? c.b : [])].map((r) => r.cat || '沒有分類'))];
  const of = (R, n) => R.filter((r) => (r.cat || '沒有分類') === n);
  const cats = names.map((name) => { const x = of(c.a, name), y = of(c.b, name); return { name, now: total(x), before: c.ok ? total(y) : null, count: x.length }; }).sort((x, y) => y.now - x.now || (y.before || 0) - (x.before || 0));
  const says = [], vs = c.partial ? '上月同期' : '上月';
  if (c.ok) {
    const d = sum - before;
    says.push(Math.abs(d) < Math.max(50, before * 0.03) ? `總共花的和${vs}差不多。` : `總共比${vs}${d > 0 ? '多' : '少'} ${yuan(d)}。`);
    const moved = cats.map((x) => ({ ...x, d: x.now - x.before })).filter((x) => Math.abs(x.d) >= 100 && Math.abs(x.d) >= x.before * 0.1);
    for (const pick of [moved.filter((x) => x.d > 0).sort((x, y) => y.d - x.d)[0], moved.filter((x) => x.d < 0).sort((x, y) => x.d - y.d)[0]]) {
      if (!pick) continue;
      const why = cause(of(c.a, pick.name), of(c.b, pick.name), pick.d);
      says.push(`${pick.name}比${vs}${pick.d > 0 ? '多' : '少'} ${yuan(pick.d)}${why ? `，主要是${why}` : ''}。`);
    }
  }
  return { ym, total: sum, before: c.ok ? before : null, partial: c.partial, day: c.day, vs, cats, says, why: c.why, count: c.a.length };
}

export function daily(rows, ym) {
  const s = monthSpan(ym), out = Array.from({ length: s.days }, (_, i) => ({ day: i + 1, sum: 0, count: 0 }));
  for (const r of spending(rows, s.from, s.to)) { const o = out[tw(r.at).d - 1]; o.sum = cent(o.sum + cost(r)); o.count++; }
  return out;
}

export function topShops(rows, ym, n = 5) {
  const s = monthSpan(ym), g = new Map();
  for (const r of spending(rows, s.from, s.to)) {
    const k = shop(r.merchant); if (!k || r.type !== 'spend') continue;
    const o = g.get(k) || { name: r.merchant, at: 0, count: 0, sum: 0 };
    if (r.at > o.at) { o.at = r.at; o.name = r.merchant; }
    o.count++; o.sum = cent(o.sum + cost(r)); g.set(k, o);
  }
  return [...g.values()].sort((a, b) => b.count - a.count || b.sum - a.sum || (a.name < b.name ? -1 : 1)).slice(0, n);
}

export function budgetsOf(rows, ym, budgets, now) {
  const s = monthSpan(ym), R = spending(rows, s.from, s.to), p = ym === monthOf(now) ? daysIn(s.y, s.m) - tw(now).d : 0;
  return Object.entries(budgets || {}).map(([name, limit]) => { const used = total(R.filter((r) => r.cat === name)); return { name, limit, used, left: cent(limit - used), days: p }; }).sort((a, b) => b.used / b.limit - a.used / a.limit);
}

// 快速記帳時的捷徑：最近兩個月最常去的店
export function usual(rows, now, n = 4) {
  const g = new Map();
  for (const r of rows) {
    const k = shop(r.merchant);
    if (r.status !== 'done' || r.type !== 'spend' || !k || r.at < now - 60 * DAY) continue;
    const o = g.get(k) || { name: r.merchant, count: 0, at: 0 };
    o.count++; if (r.at > o.at) { o.at = r.at; o.name = r.merchant; }
    g.set(k, o);
  }
  return [...g.values()].filter((o) => o.count > 1).sort((a, b) => b.count - a.count || b.at - a.at).slice(0, n).map((o) => o.name);
}

// 分類為什麼這樣猜。習慣只存次數，所以回頭找是哪一筆確認造成的
export function reason(row, rows) {
  if (row.how !== 'mine') return row.why || '';
  const k = shop(row.merchant);
  const src = rows.filter((r) => r.id !== row.id && r.status === 'done' && r.cat === row.cat && shop(r.merchant) === k).sort((a, b) => b.at - a.at)[0];
  if (!src) return row.why;
  const p = tw(src.at);
  return `${row.why}，最近一次是 ${p.m}/${p.d} 的「${src.merchant}」`;
}
