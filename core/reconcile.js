// 跟帳單對帳。第一步把貼上的表格變成一行一筆，第二步和帳本比對。
import { clean, mask } from './parse.js';
import { sameShop, hash } from './ledger.js';
import { shop } from './classify.js';
import { DAY, dateAt, tw, dayOf } from './time.js';

function splitCsv(text, sep) {
  const rows = []; let row = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoted = false; else cell += c; }
    else if (c === '"' && !cell.trim()) { quoted = true; cell = ''; }
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n') { rows.push([...row, cell]); row = []; cell = ''; }
    else cell += c;
  }
  rows.push([...row, cell]);
  return rows;
}
// 從 PDF 帳單複製出來的常常只有空白分隔，靠「開頭是日期、後面有金額」拆開
function splitLoose(line) {
  const w = line.trim().split(/\s+/), dates = [];
  while (w.length && dates.length < 2 && !Number.isNaN(dateOf(w[0], Date.now()))) dates.push(w.shift());
  if (!dates.length) return [line.trim()];
  let i = w.length - 1;
  while (i >= 0 && Number.isNaN(moneyOf(w[i]))) i--;
  return i < 0 ? [...dates, w.join(' ')] : [dates[0], dates[1] || '', w.slice(0, i).join(' '), w[i]];
}
export function table(input) {
  const text = String(input == null ? '' : input).slice(0, 400000).replace(/^\ufeff/, '').replace(/\r\n?/g, '\n').trim();
  if (!text) return [];
  const lines = text.split('\n').slice(0, 3000);
  // 用「最多行都切得出三格以上」決定分隔符號，金額裡的千分位逗號才不會誤導
  const score = (sep) => splitCsv(lines.slice(0, 40).join('\n'), sep).filter((r) => r.length >= 3).length;
  const best = ['\t', ',', ';', '|'].map((s) => [s, score(s)]).sort((a, b) => b[1] - a[1])[0];
  const rows = best[1] >= Math.max(1, Math.min(40, lines.length) / 3) && !(best[0] === ',' && lines.some((l) => /^\s*\d{1,4}\/\d{1,2}\S*\s/.test(l) && l.split(',').length < 4)) ? splitCsv(lines.join('\n'), best[0]) : lines.map(splitLoose);
  return rows.map((r) => r.map((c) => clean(c).slice(0, 120))).filter((r) => r.some(Boolean));
}

export function dateOf(s, now) {
  const t = clean(s);
  let m = t.match(/^(\d{4}|\d{3})[/\-.年](\d{1,2})[/\-.月](\d{1,2})日?(?:\s.*)?$/) || t.match(/^(20\d\d|1[01]\d)(\d\d)(\d\d)$/);
  if (m) { const y = Number(m[1]); return dateAt(y < 1000 ? y + 1911 : y, Number(m[2]), Number(m[3]), 12); }
  m = t.match(/^(\d{1,2})[/\-月](\d{1,2})日?(?:\s.*)?$/);
  if (!m) return NaN;
  const y = tw(now).y, a = dateAt(y, Number(m[1]), Number(m[2]), 12);
  return a > now + 3 * DAY ? dateAt(y - 1, Number(m[1]), Number(m[2]), 12) : a;
}
export function moneyOf(s) {
  const t = clean(s).replace(/\s/g, '');
  const m = t.match(/^(\()?([-+])?(?:NT\$?|TWD|\$)?([-+])?(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?(?:元|TWD)?(\))?(-|CR)?$/i);
  if (!m) return NaN;
  const v = Number(m[4].replace(/,/g, '') + (m[5] || ''));
  return m[1] || m[2] === '-' || m[3] === '-' || m[7] ? -v : v;
}

// 猜每一欄是什麼。猜錯可以在畫面上改，所以這裡只求大多數情況正確
export function guess(T, now) {
  const w = Math.max(0, ...T.map((r) => r.length)), cols = Array.from({ length: w }, (_, i) => i);
  // 標題列：前十列裡第一個沒有日期、但有「日期」和「金額」類字眼的
  const head = T.slice(0, 10).findIndex((r) => r.some((c) => /日/.test(c) && Number.isNaN(dateOf(c, now))) && r.some((c) => /金額|支出|提出|借方|消費額/.test(c)));
  const H = head >= 0 ? T[head] : [], body = T.slice(head + 1);
  const rate = (i, f) => body.filter((r) => f(r[i] || '')).length / Math.max(1, body.length);
  const name = (i, re) => re.test(H[i] || '');
  const dates = cols.map((i) => [i, rate(i, (c) => !Number.isNaN(dateOf(c, now)))]).filter((x) => x[1] > 0.4).map((x) => x[0]);
  const date = dates.find((i) => name(i, /消費|交易/)) ?? dates[0] ?? -1;
  const nums = cols.filter((i) => !dates.includes(i) && rate(i, (c) => c !== '' && !Number.isNaN(moneyOf(c))) > 0.25 && !name(i, /卡|末|餘額|結餘|外幣|匯率|期數|序|編號/));
  // 每一列都同樣四碼的多半是卡號
  const real = nums.filter((i) => !(nums.length > 1 && body.length > 1 && new Set(body.map((r) => r[i])).size === 1 && /^\d{4}$/.test(body[0][i] || '')));
  const amount = real.find((i) => name(i, /支出|提出|借方/)) ?? real.find((i) => name(i, /[新台臺].*金額|TWD/)) ?? real.find((i) => name(i, /金額|消費額/)) ?? real[real.length - 1] ?? -1;
  const credit = real.find((i) => i !== amount && name(i, /存入|收入|貸方/)) ?? -1;
  const texts = cols.filter((i) => !dates.includes(i) && !nums.includes(i));
  const len = (i) => body.reduce((s, r) => s + new Set(clean(r[i] || '').replace(/[\d\s]/g, '')).size, 0);
  const desc = texts.find((i) => name(i, /說明|明細|商店|店|摘要|內容|項目|備註/)) ?? [...texts].sort((a, b) => len(b) - len(a))[0] ?? -1;
  const vals = body.map((r) => moneyOf(r[amount] || '')).filter((v) => !Number.isNaN(v) && v !== 0);
  return { head, date, desc, amount, credit, flip: vals.length > 1 && vals.filter((v) => v < 0).length > vals.length / 2, width: w };
}

const PAYMENT = /繳款|自動扣繳|繳卡|感謝您|前期應繳|本期應繳|上期|帳單金額|轉帳繳|信用卡款/;
// amount 一律轉成「正的是花掉，負的是退回」
export function linesOf(T, map, now) {
  const lines = [], bad = [], paid = [], seen = {};
  T.slice(map.head + 1).forEach((r, i) => {
    const at = dateOf(r[map.date] || '', now), desc = mask(r[map.desc] || '').slice(0, 30);
    let v = moneyOf(r[map.amount] || '');
    if (Number.isNaN(v) && map.credit >= 0) { const c = moneyOf(r[map.credit] || ''); if (c > 0) return void paid.push(desc); }
    if (Number.isNaN(at) || Number.isNaN(v) || !v) { if (r.filter(Boolean).length > 1) bad.push(i + map.head + 2); return; }
    if (map.flip) v = -v;
    if (PAYMENT.test(desc)) { paid.push(desc); return; }
    const sig = `${dayOf(at)}|${desc}|${v}`;
    seen[sig] = (seen[sig] || 0) + 1; // 同一天同一家同金額買兩次，要算兩筆
    lines.push({ id: `b${hash(sig)}${hash(v + desc + dayOf(at))}-${seen[sig]}`, at, desc, amount: v });
  });
  return { lines, bad, paid };
}

const EARLY = 1, LATE = 7; // 帳單日期可能比付款晚一週，也可能因時差早一天
export function reconcile(lines, rows, opt = {}) {
  const known = new Map(rows.map((r) => [r.id, r]));
  const skipped = lines.filter((l) => known.has(l.id) && known.get(l.id).status === 'dropped');
  const L = lines.filter((l) => !skipped.includes(l));
  const R = rows.filter((r) => r.status !== 'dropped' && (r.type === 'spend' || r.type === 'refund') && (!opt.card || r.card === opt.card)).map((r) => ({ r, day: Math.floor((r.at + 8 * 36e5) / DAY), v: r.type === 'refund' ? -r.amount : r.amount }));
  const base = (l) => Math.floor((l.at + 8 * 36e5) / DAY);
  const late = (l, x) => base(l) - x.day;
  const inWindow = (l, x) => { const d = late(l, x); return d >= -EARLY && d <= LATE; };
  const blank = (l, x) => !shop(l.desc) || !shop(x.r.merchant);
  const fee = (l, x) => Math.abs(late(l, x)) + (l.id === x.r.id ? -20 : sameShop(l.desc, x.r.merchant) ? 0 : blank(l, x) ? 3 : 6);
  // 店名完全不同時日期要更接近，不然兩筆剛好都是 100 元就會被配在一起，真正漏記的反而看不到
  const same = (l, x) => x.r.cur === 'TWD' && Math.abs(x.v - l.amount) < 0.5 && inWindow(l, x) && (l.id === x.r.id || sameShop(l.desc, x.r.merchant) || blank(l, x) || Math.abs(late(l, x)) <= 3);
  const options = L.map((l) => R.map((x, j) => (same(l, x) ? j : -1)).filter((j) => j >= 0).sort((a, b) => fee(l, R[a]) - fee(l, R[b]) || a - b));
  const byRow = new Map(), byLine = new Map();
  const pairs = options.flatMap((o, i) => o.map((j) => [i, j, fee(L[i], R[j])])).sort((a, b) => a[2] - b[2] || a[0] - b[0] || a[1] - b[1]);
  for (const [i, j] of pairs) if (!byLine.has(i) && !byRow.has(j)) { byLine.set(i, j); byRow.set(j, i); }
  // 先挑最像的可能讓後面的沒得配，所以再試著讓已配好的換一個，能多配到就換
  const move = (i, tried) => { for (const j of options[i]) { if (tried.has(j)) continue; tried.add(j); if (!byRow.has(j) || move(byRow.get(j), tried)) { byLine.set(i, j); byRow.set(j, i); return true; } } return false; };
  L.forEach((_, i) => { if (!byLine.has(i)) move(i, new Set()); });

  // 剩下的裡面，同一家店、日期接近、金額不同的，多半是同一筆記錯
  const diff = [], D = [];
  L.forEach((l, i) => { if (!byLine.has(i)) R.forEach((x, j) => { if (byRow.has(j) || !sameShop(l.desc, x.r.merchant) || !inWindow(l, x) || Math.sign(l.amount) !== Math.sign(x.v)) return; const ratio = l.amount / x.v; if (x.r.cur !== 'TWD' || (ratio > 0.5 && ratio < 2) || !x.v) D.push([i, j, Math.abs(late(l, x)) + Math.abs(Math.log(ratio || 1)) * 5]); }); });
  for (const [i, j] of D.sort((a, b) => a[2] - b[2] || a[0] - b[0] || a[1] - b[1])) if (!byLine.has(i) && !byRow.has(j)) { byLine.set(i, j); byRow.set(j, i); diff.push({ line: L[i], row: R[j].r }); }

  const days = L.map(base), from = Math.min(...days), to = Math.max(...days);
  const matched = L.map((l, i) => ({ l, j: byLine.get(i) })).filter((x) => x.j !== undefined && !diff.some((d) => d.line === x.l)).map((x) => ({ line: x.l, row: R[x.j].r, odd: !sameShop(x.l.desc, R[x.j].r.merchant) && !blank(x.l, R[x.j]) }));
  // 只看帳單涵蓋的日子；最後幾天的消費可能還沒入帳，另外標出來
  const mineOnly = R.filter((x, j) => !byRow.has(j) && L.length && x.day >= from && x.day <= to).map((x) => ({ row: x.r, soon: to - x.day <= 4 })).sort((a, b) => a.row.at - b.row.at);
  return { matched, billOnly: L.filter((_, i) => !byLine.has(i)), mineOnly, diff, skipped };
}
