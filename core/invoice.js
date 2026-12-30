// 載具發票：財政部每月寄的「消費發票彙整通知」CSV，和不用伺服器的 iPhone 收件匣。
// 發票的好處是連現金消費和買了什麼都有，缺點是店名常是公司登記名、只有日期沒有時間。
import { clean, mask } from './parse.js';
import { shop, brand, nice, sameShop, suggest } from './classify.js';
import { dateAt, tw, DAY } from './time.js';
import { pastedAt } from './paste.js';

const INV = /^[A-Z]{2}\d{8}$/;
export const invOf = (s) => { const t = clean(s).toUpperCase().replace(/[-\s]/g, ''); return INV.test(t) ? t : ''; };
const MAX_ITEMS = 30;
export function tidyItems(list) {
  if (!Array.isArray(list)) return null;
  const out = list.filter((x) => Array.isArray(x) && clean(x[0]) && Number.isFinite(x[1]) && Math.abs(x[1]) <= 1e8).slice(0, MAX_ITEMS).map((x) => [mask(x[0]).slice(0, 24), Math.round(x[1] * 100) / 100]);
  return out.length ? out : null;
}

// 看得出是哪一種內容就不用讓使用者選
export function kindOf(text) {
  const t = String(text == null ? '' : text).replace(/^\ufeff/, '');
  if (/^"?M"?[|,\t].*[A-Z]{2}\d{8}/m.test(t)) return 'invoice';
  return /^@@嗶/m.test(t) ? 'inbox' : 'paste';
}

const day8 = (s) => { const m = s.match(/^(\d{4})[/-]?(\d\d)[/-]?(\d\d)$/); return m ? dateAt(Number(m[1]), Number(m[2]), Number(m[3]), 12) : NaN; };
const amountOf = (s) => (/^-?\d{1,3}(?:,\d{3})+$|^-?\d+(?:\.\d+)?$/.test(s) ? Number(s.replace(/,/g, '')) : NaN);
// 官方改過欄位順序：早期發票狀態在最前面，現在在最後面。所以不靠位置，靠每一格長什麼樣子來認。
// 兩種順序裡「日期、統編、店名」都連在一起，總金額都是最後一個數字
export function readInvoices(text) {
  const by = new Map(), orphan = [];
  let bad = 0;
  for (const raw of String(text == null ? '' : text).slice(0, 3e6).replace(/^\ufeff/, '').split(/\r\n?|\n/)) {
    const m = raw.match(/^\s*"?([MD])"?([|,\t])/);
    if (!m) continue;
    const f = raw.trim().split(m[2]).map((x) => x.trim().replace(/^"|"$/g, '').normalize('NFKC'));
    if (m[1] === 'M') {
      const inv = f.map(invOf).find(Boolean), i = f.findIndex((x, k) => !Number.isNaN(day8(x)) && /^\d{8}$/.test(f[k + 1] || ''));
      const amount = [...f.slice(i + 3)].reverse().map(amountOf).find((v) => !Number.isNaN(v));
      if (!inv || i < 0 || amount === undefined) { bad++; continue; }
      const state = f.filter((_, k) => k !== i + 2 && k > 0).find((x) => /^(?:開立|作廢|註銷|折讓|退回)/.test(x)) || '';
      by.set(inv, { inv, at: day8(f[i]), name: nice(f[i + 2]), amount, void: /^(?:作廢|註銷|退回)/.test(state), items: [] });
    } else {
      const inv = invOf(f[1] || ''), v = amountOf(f[2] || ''), name = f.slice(3).filter(Boolean).join(' ');
      if (inv && !Number.isNaN(v) && name) orphan.push([inv, name, v]);
    }
  }
  // 明細可能排在主檔前面，所以最後才掛上去
  for (const [inv, name, v] of orphan) { const o = by.get(inv); if (o && o.items.length < MAX_ITEMS) o.items.push([name, v]); }
  return { list: [...by.values()].map((o) => ({ ...o, items: tidyItems(o.items) })).sort((a, b) => a.at - b.at), bad };
}

// 店名認不出來時，看買了什麼。只在店名完全沒線索時才用
const GOODS = [
  ['咖啡飲料', /拿鐵|美式|咖啡|奶茶|紅茶|綠茶|烏龍|珍珠|鮮奶茶|果汁|冰沙|可可/],
  ['交通', /無鉛|汽油|柴油|停車|車票|騎乘|租車|過路/],
  ['生活用品', /衛生紙|面紙|洗髮|沐浴|洗衣|牙膏|牙刷|垃圾袋|電池|清潔|抹布|洗碗/],
  ['醫療', /口罩|藥|OK繃|維他命|酒精/i],
  ['學習', /影印|列印|原子筆|筆記本|書籍|講義|文具/],
  ['娛樂訂閱', /訂閱|月租會員|電影票|遊戲點數/],
  ['住家帳單', /電信費|月租費|電費|水費|瓦斯費|管理費/],
  ['餐飲', /便當|套餐|定食|飯|麵|鍋|餃|湯|漢堡|披薩|三明治|吐司|蛋餅|炸雞|壽司|咖哩|內用|外帶/],
];
export function guessOf(name, learned, rules, items) {
  const s = suggest(name, learned, rules);
  if (s.cat || !items) return s;
  const n = {}; let first = '';
  for (const [x, v] of items) { if (!(v > 0)) continue; const hit = GOODS.find(([, re]) => re.test(x)); if (hit) { n[hit[0]] = (n[hit[0]] || 0) + v; first = first || x; } }
  const top = Object.entries(n).sort((a, b) => b[1] - a[1])[0];
  if (!top) return s;
  const cat = top[0], word = items.find(([x]) => (GOODS.find(([, re]) => re.test(x)) || [])[0] === cat)[0];
  return { cat, how: 'guess', why: `沒看過這家店，因為買了「${word}」才這樣猜` };
}

const dayNo = (t) => Math.floor((t + 8 * 36e5) / DAY);
const same = (a, b) => Math.abs(a - b) < 0.5;
// 發票和已經記過的付款配對。配錯會少一筆帳，所以只有「同一家店」或「那筆沒寫店名而且同一天」才自動配
export function pairInvoices(list, rows) {
  const pool = rows.filter((r) => r.type === 'spend' && r.cur === 'TWD' && !r.inv), pairs = [];
  list.forEach((o, i) => pool.forEach((r, j) => {
    if (!same(o.amount, r.amount)) return;
    const late = dayNo(o.at) - dayNo(r.at), named = sameShop(o.name, r.merchant);
    // 網購常在出貨後才開發票；實體店當天就開
    if (!(named ? late >= -1 && late <= (r.cat === '購物' ? 7 : 1) : !shop(r.merchant) && late === 0)) return;
    pairs.push([i, j, Math.abs(late) * 4 + (named ? 0 : 2) + (r.status === 'dropped' ? 1 : 0)]);
  }));
  const got = new Map(), used = new Set();
  for (const [i, j] of pairs.sort((a, b) => a[2] - b[2] || a[0] - b[0] || a[1] - b[1])) if (!got.has(i) && !used.has(j)) { got.set(i, pool[j]); used.add(j); }
  return got;
}
// 不敢自動配，但值得問一句的。兩筆都有發票的一定是兩次消費
export function maybeSame(rows, r) {
  if (r.type !== 'spend' || !(r.amount > 0)) return [];
  const ask = /可能(?:重複|是同一筆)/.test(r.flag || '');
  return rows.filter((x) => x.id !== r.id && x.status !== 'dropped' && x.type === 'spend' && x.cur === r.cur && !(x.inv && r.inv) && (ask || x.inv || r.inv)).filter((x) => {
    const d = Math.abs(dayNo(x.at) - dayNo(r.at)), k = x.amount / r.amount;
    // 用點數折抵時，發票金額會比實付高一些
    return (same(x.amount, r.amount) && d <= 3) || (d === 0 && brand(x.merchant) && brand(x.merchant) === brand(r.merchant) && k > 0.7 && k < 1.43);
  }).sort((a, b) => Math.abs(a.at - r.at) - Math.abs(b.at - r.at)).slice(0, 2);
}

// 收件匣：捷徑把每則通知接在同一個文字檔後面，格式是「@@嗶｜時間｜App」、標題一行、內文。
// 同一個檔會一直變長、一直重複匯入，所以時間要從檔案裡讀，不能用匯入當下的時間
export function readInbox(text, now) {
  return String(text == null ? '' : text).slice(-2e6).replace(/^\ufeff/, '').replace(/\r\n?/g, '\n').split(/^@@嗶/m).slice(1).slice(-3000).map((part) => {
    const [head, ...rest] = part.split('\n'), [, when = '', app = ''] = head.split(/[|｜]/).map((x) => x.trim());
    const iso = /^\d{4}-\d\d-\d\dT/.test(when) ? Date.parse(when) : NaN, t = Number.isNaN(iso) ? pastedAt(clean(when), now) : { at: iso, timed: true };
    while (rest.length && !rest[rest.length - 1].trim()) rest.pop();
    const title = rest.length > 1 ? rest[0] : '', body = (rest.length > 1 ? rest.slice(1) : rest).join('\n');
    return { app, title, body, at: t && t.at > 0 && t.at <= now + 6e5 ? t.at : 0, timed: !!t && t.timed };
  }).filter((m) => m.body.trim() || m.title.trim());
}
