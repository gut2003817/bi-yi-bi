// 買了什麼、哪些東西變貴了。發票明細只有品名和小計，沒有數量，
// 所以「92 元」可能是一瓶也可能是兩瓶。單價用最常出現的小計來估，看不出來就不說
import { brand } from './classify.js';
import { spending } from './insight.js';
import { DAY, monthSpan } from './time.js';

const NOT_GOODS = /折扣|折抵|折價|優惠|點數|購物袋|塑膠袋|提袋|運費|手續費|服務費|稅|找零|四捨五入/;
export const itemKey = (s) => String(s).normalize('NFKC').toLowerCase().replace(/[\s*＊#·.,，。()（）[\]【】]+/g, '');
const rowsWith = (rows) => rows.filter((r) => r.status === 'done' && r.type === 'spend' && r.cur === 'TWD' && Array.isArray(r.items));

export function topItems(rows, ym, n = 8) {
  const s = monthSpan(ym), g = new Map();
  for (const r of spending(rowsWith(rows), s.from, s.to)) for (const [name, v] of r.items) {
    const k = itemKey(name); if (!k || !(v > 0) || NOT_GOODS.test(name)) continue;
    const o = g.get(k) || { name, count: 0, sum: 0 };
    o.count++; o.sum += v; g.set(k, o);
  }
  return [...g.values()].map((o) => ({ ...o, sum: Math.round(o.sum) })).sort((a, b) => b.count - a.count || b.sum - a.sum || (a.name < b.name ? -1 : 1)).slice(0, n);
}

// 出現最多次的小計。並列時取低的，因為一次買兩個只會變高
function mode(list) {
  const c = new Map(); for (const v of list) c.set(v, (c.get(v) || 0) + 1);
  const [v, n] = [...c].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0] || [0, 0];
  return { v, n };
}
const TIMES = 2; // 新舊價格都要看過兩次，不然可能只是那次買了別的規格
const SPAN = 60 * DAY;
// 同一家店的同一樣東西才比。基準是最近 60 天和再往前 60 天
export function priceMoves(rows, now) {
  const g = new Map();
  for (const r of rowsWith(rows)) for (const [name, v] of r.items) {
    const k = itemKey(name); if (!k || !(v > 0) || NOT_GOODS.test(name) || r.at > now || r.at < now - 2 * SPAN) continue;
    const id = `${brand(r.merchant)}|${k}`, o = g.get(id) || { name, shop: r.merchant, all: [] };
    o.all.push([r.at, v]); g.set(id, o);
  }
  const seen = [], moves = [];
  for (const o of g.values()) {
    const a = mode(o.all.filter(([t]) => t < now - SPAN).map((x) => x[1])), b = mode(o.all.filter(([t]) => t >= now - SPAN).map((x) => x[1]));
    if (a.n < TIMES || b.n < TIMES) continue;
    const k = b.v / a.v;
    if (k > 1.5 || k < 0.67) continue; // 差這麼多比較像換了容量或一次買兩個
    const buys = o.all.filter(([t]) => t >= now - SPAN).length;
    seen.push({ k, w: a.v * buys });
    if (Math.abs(k - 1) >= 0.01) moves.push({ name: o.name, shop: o.shop, from: a.v, to: b.v, at: Math.min(...o.all.filter(([, v]) => v === b.v).map((x) => x[0])), pct: Math.round((k - 1) * 1000) / 10, buys });
  }
  // 自己的物價：用自己實際買的次數加權。少於三樣就不算，免得一瓶牛奶代表全部
  const w = seen.reduce((s, x) => s + x.w, 0);
  return { moves: moves.sort((a, b) => Math.abs((b.to - b.from) * b.buys) - Math.abs((a.to - a.from) * a.buys)), basket: seen.length >= 3 ? { count: seen.length, pct: Math.round((seen.reduce((s, x) => s + x.k * x.w, 0) / w - 1) * 1000) / 10 } : null };
}
