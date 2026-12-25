// 從帳目找出每月重複的訂閱與帳單。
// 誤報比漏報討厭：每天喝的咖啡、每月剛好剪一次頭髮都不該被當成訂閱，所以條件偏嚴。
import { shop } from './classify.js';
import { DAY, tw, fromTw, daysIn } from './time.js';

const PERIODS = [{ months: 1, min: 23, max: 38 }, { months: 2, min: 52, max: 69 }];
// 訂閱會漲價、水電費每期不同，所以容許金額變動；其他分類要金額一樣才算
const LOOSE = { 娛樂訂閱: 0.35, 住家帳單: 0.6 };
const near = (a, b, tol) => Math.abs(a - b) <= Math.max(1, Math.max(a, b) * tol);

// 某年某月的第 anchor 天，31 號遇到小月就算月底
const slot = (y, m, anchor) => { const i = y * 12 + m - 1, yy = Math.floor(i / 12), mm = (i % 12) + 1; return fromTw(yy, mm, Math.min(anchor, daysIn(yy, mm)), 12); };
function closest(t, anchor) {
  const p = tw(t);
  return [-1, 0, 1].map((k) => ({ y: p.y, m: p.m + k, off: Math.round((t - slot(p.y, p.m + k, anchor)) / DAY) })).sort((a, b) => Math.abs(a.off) - Math.abs(b.off))[0];
}
// 找一個「幾號」，讓每次扣款離它最近。帳單遇假日會晚幾天，差太多就不是固定扣款
function anchorOf(chain) {
  let best = null;
  for (let a = 1; a <= 31; a++) {
    const offs = chain.map((r) => Math.abs(closest(r.at, a).off)), worst = Math.max(...offs), sum = offs.reduce((x, y) => x + y, 0);
    if (!best || worst < best.worst || (worst === best.worst && sum < best.sum)) best = { a, worst, sum };
  }
  return best;
}
function chainOf(pool, tol, P) {
  const chain = [pool[pool.length - 1]];
  for (let i = pool.length - 2; i >= 0; i--) {
    const gap = (chain[0].at - pool[i].at) / DAY;
    if (gap >= P.min && gap <= P.max && near(pool[i].amount, chain[0].amount, tol)) chain.unshift(pool[i]);
  }
  // 中間還有其他金額相近的消費，代表只是常去，不是固定扣款
  const extra = pool.filter((r) => !chain.includes(r) && r.at > chain[0].at - 20 * DAY && chain.some((c) => near(r.amount, c.amount, tol)));
  return extra.length ? [] : chain;
}

export function recurring(rows, now, ignore = {}) {
  const groups = new Map();
  for (const r of rows) {
    const k = shop(r.merchant);
    if (r.status !== 'done' || r.type !== 'spend' || !k || !(r.amount > 0) || (Object.prototype.hasOwnProperty.call(ignore, k) && ignore[k])) continue;
    const g = `${k}|${r.cur}`;
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(r);
  }
  const out = [];
  for (const list of groups.values()) {
    let pool = [...list].sort((a, b) => a.at - b.at);
    // 同一個店名可能有兩個訂閱，例如 Apple 的雲端空間和音樂，所以抓到一條之後再看剩下的
    for (let turn = 0; pool.length > 1 && turn < 12; turn++) {
      const last = pool[pool.length - 1], tol = LOOSE[last.cat] || 0;
      const found = (tol ? [tol, 0] : [0]).flatMap((t) => PERIODS.map((P) => ({ P, chain: chainOf(pool, t, P) }))).map((x) => ({ ...x, anchor: x.chain.length > 1 ? anchorOf(x.chain) : null }))
        .filter((x) => x.anchor && x.chain.length >= (tol ? 2 : 3) && x.anchor.worst <= (tol ? 5 : 2)).sort((a, b) => b.chain.length - a.chain.length)[0];
      if (found) out.push(describe(found, now));
      pool = pool.filter((r) => (found ? !found.chain.includes(r) : !near(r.amount, last.amount, 0)));
    }
  }
  const live = out.filter((x) => !x.stopped), sure = live.filter((x) => x.sure && x.cur === 'TWD');
  return { list: live.sort((a, b) => a.next - b.next), stopped: out.filter((x) => x.stopped), year: Math.round(sure.reduce((s, x) => s + x.year, 0)), month: Math.round(sure.reduce((s, x) => s + x.year / 12, 0)) };
}
function describe({ P, chain, anchor }, now) {
  const last = chain[chain.length - 1], at = closest(last.at, anchor.a), next = slot(at.y, at.m + P.months, anchor.a);
  let rise = null;
  // 之前要先穩定過，才說得上漲價。水電費每期都不同，不會跳出來煩人
  for (let i = 2; i < chain.length; i++) if (chain[i].amount > chain[i - 1].amount && chain[i - 1].amount === chain[i - 2].amount && now - chain[i].at < 100 * DAY) rise = { from: chain[i - 1].amount, to: chain[i].amount, at: chain[i].at };
  return { name: last.merchant, cat: last.cat, cur: last.cur, amount: last.amount, months: P.months, count: chain.length, sure: chain.length >= 3, lastAt: last.at, next, late: now > next + 5 * DAY, stopped: now > next + 15 * DAY, day: anchor.a, year: (last.amount * 12) / P.months, varies: new Set(chain.map((r) => r.amount)).size > 1, rise, ids: chain.map((r) => r.id) };
}
