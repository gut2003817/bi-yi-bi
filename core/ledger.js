// 帳本操作：全部是純函式。示範網頁（localStorage）和 Google 試算表後端共用同一份。
import { parse, mask, clean, appName } from './parse.js';
import { suggest, learn, shop, sameShop, ruleKey, CATS } from './classify.js';
import { readInvoices, readInbox, pairInvoices, maybeSame, guessOf, kindOf, invOf, tidyItems } from './invoice.js';
import { splitNotices, sourceOf, pastedAt } from './paste.js';
import { stampOf, fromTw } from './time.js';

// budgets { 分類: 每月金額 }，rules { 店名裡的字: 分類 }，ignore { 店名鍵: true } 是「這不是固定扣款」
export const empty = () => ({ v: 1, rows: [], learned: {}, skipped: [], budgets: {}, rules: {}, ignore: {} });
const MIN = 6e4;
export const hash = (s) => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0; return h.toString(36); };
const isWallet = (app) => /^LINE$|^LINE Pay$|錢包|支付|悠遊付|一卡通|全盈|\bpay\b|px ?pay|wallet|icash|ipass/i.test(app);

// 同一次付款常同時收到「行動支付」和「銀行」兩則通知，要併成一筆。
// 併錯會少記一筆錢，沒併到只是多按一次「不用記」，所以沒有把握就不併，只提醒。
const alike = (r, t) => r.status !== 'dropped' && r.type === t.type && t.amount > 0 && r.amount === t.amount && r.cur === t.cur;
function mergeable(r, t, app) {
  if (r.apps.includes(app) || r.apps.length > 2) return false; // 同一個 App 傳兩則，可能真的買了兩杯
  const wallets = [r.apps.some(isWallet), isWallet(app)];
  if (wallets[0] && wallets[1]) return false; // 兩種行動支付不會是同一次付款
  if (/^\d{4}$/.test(r.card) && /^\d{4}$/.test(t.card) && r.card !== t.card) return false;
  if (shop(r.merchant) && shop(t.merchant)) return sameShop(r.merchant, t.merchant);
  return wallets[0] !== wallets[1]; // 有一邊沒寫店名時，只接受「行動支付加銀行」
}
export function twin(rows, t, app) {
  return rows.filter((r) => alike(r, t) && Math.abs(r.at - t.at) <= 5 * MIN && mergeable(r, t, app)).sort((a, b) => Math.abs(a.at - t.at) - Math.abs(b.at - t.at))[0];
}

// 金鑰外流被灌假通知時的上限，免得試算表大到打不開
export const MAX_PENDING = 500;
const SKIP = (state, at, app, why) => ({ ...state, skipped: [{ at, app, why }, ...state.skipped].slice(0, 30) });

// how.pasted：使用者自己貼的舊通知。時間可以比較久以前，但沒寫時間的不能拿時間相近來合併
// App 的測試通知用這個店名。它不是真的花費，所以不猜分類、不說重複、也不學
const TRIAL = '嗶一筆測試';
export function ingest(state, msg, now, how = {}) {
  const at = Number(msg.at) > 0 && (how.pasted || Math.abs(Number(msg.at) - now) < 30 * 864e5) ? Number(msg.at) : now;
  // 沒有 App 名稱時，從通知內容認是哪家銀行或支付
  const from = sourceOf(clean(`${msg.title || ''} ${msg.body || ''}`));
  let app = appName(msg.app).slice(0, 20) || (from === '貼上' ? '付款通知' : from);
  const p = parse({ ...msg, at });
  if (!p.ok) return { state: SKIP(state, at, app, p.why), result: 'skipped', why: p.why };
  // 銀行也會用 LINE 官方帳號通知。來源要記成銀行，才能和 LINE Pay 那則併在一起
  if (/^line$/i.test(app)) app = /LINE\s*(?:錢包|Pay|Wallet)/i.test(clean(msg.title)) ? 'LINE' : clean(msg.title).slice(0, 20) || 'LINE';
  const same = hash([app, clean(msg.title), clean(msg.body), msg.amount || '', msg.merchant || ''].join('|')) + hash(String(p.amount) + app);
  // 內容一字不差：十秒內是重送，只算一次；超過十秒可能真的又買一次，所以照記並提醒
  const ago = state.rows.flatMap((r) => r.hash.split(' ')).filter((x) => x.split('.')[0] === same).map((x) => Math.abs(parseInt(x.split('.')[1], 36) - at));
  // 收件匣會整份重複匯入。讀不到時間的那幾則只能靠內容認，不然每次都多一筆
  if (how.once && !how.timed && ago.length) return { state, result: 'repeat' };
  if (ago.some((x) => x <= 1e4) && !(how.pasted && !how.timed)) return { state, result: 'repeat' };
  const h = `${same}.${at.toString(36)}`;
  const t = how.pasted && !how.timed ? null : twin(state.rows, p, app);
  if (t) {
    const merchant = shop(p.merchant).length > shop(t.merchant).length || !t.merchant ? p.merchant || t.merchant : t.merchant;
    const s = t.status === 'pending' ? suggest(merchant, state.learned, state.rules) : null;
    const spend = t.type === 'spend' || t.type === 'refund';
    const row = { ...t, merchant: t.status === 'pending' ? merchant : t.merchant, cat: s && spend ? s.cat : t.cat, how: s ? s.how : t.how, why: s ? s.why : t.why, card: t.card || p.card, apps: [...t.apps, app], hash: `${t.hash} ${h}` };
    return { state: put(state, row), result: 'merged', id: t.id };
  }
  if (state.rows.filter((r) => r.status === 'pending').length >= MAX_PENDING) {
    const why = `待確認滿 ${MAX_PENDING} 筆，這筆沒有記`;
    return { state: SKIP(state, at, app, why), result: 'full', why };
  }
  const raw = p.sure && msg.amount != null ? '' : mask(`${clean(msg.title)} ${clean(msg.body)}`).slice(0, 300);
  const double = ago.some((x) => x <= 10 * MIN || how.pasted) || state.rows.some((r) => alike(r, p) && Math.abs(r.at - p.at) <= (r.apps.includes(app) ? 0 : 60 * MIN));
  const flag = [!p.amount ? '沒有讀到金額' : p.hint || (p.sure ? '' : '金額請再看一眼'), double ? '附近有同金額的一筆，可能重複' : '', how.pasted && !how.timed ? (how.dated ? '通知只寫了日期' : '通知沒寫日期，先當成今天') : ''].filter(Boolean).join('。');
  const trial = p.merchant === TRIAL, s = trial ? { cat: '', how: '', why: '' } : suggest(p.merchant, state.learned, state.rules);
  const id = same + at.toString(36);
  const row = { id, hash: h, at: p.at, status: 'pending', type: p.type, amount: p.amount, cur: p.cur, merchant: p.merchant, cat: p.type === 'spend' || p.type === 'refund' ? s.cat : '', how: s.how, why: s.why, card: p.card, apps: [app], claim: false, note: '', raw, flag: trial ? '這是測試，按略過就好' : flag };
  if (how.pasted && !how.timed) row.noTime = true;
  return { state: { ...state, rows: [row, ...state.rows] }, result: 'added', id };
}
const put = (state, row) => ({ ...state, rows: state.rows.map((r) => (r.id === row.id ? row : r)) });

// 備註可能是電話或訂單編號，只遮像卡號的長度
const hideCard = (s) => clean(s).replace(/(?<!\d)\d(?:[ .-]?\d){12,18}(?!\d)/g, (m) => '****' + m.replace(/\D/g, '').slice(-4));
// 分帳：記別人有誰、還了沒。自己填過的金額記在 amount，沒填的由總額算出來，改總額時才不會兜不攏。
// back 是哪天還的。舊帳沒有這兩欄，照樣平分
const cents = (n) => Math.round(n * 100) / 100;
export function tidySplit(s) {
  const p = s && Array.isArray(s.people) ? s.people.slice(0, 19).map((x) => {
    const o = { name: clean(x && x.name).slice(0, 12), paid: !!x && x.paid === true };
    if (x && Number.isFinite(x.amount) && x.amount >= 0 && x.amount <= 1e8) o.amount = cents(x.amount);
    if (o.paid && Number.isFinite(x.back) && x.back > 0) o.back = x.back;
    return o;
  }) : [];
  return p.length ? { people: p } : null;
}
const friendsOf = (r) => (r.type === 'spend' && r.split ? r.split.people : []);
const fixedSum = (P) => cents(P.reduce((a, p) => a + (p.amount === undefined ? 0 : p.amount), 0));
// 先扣掉填好的，剩下的由沒填的人和自己平分。除不盡的零頭算自己的，台幣不會出現小數
export function shares(r) {
  const P = friendsOf(r), free = P.filter((p) => p.amount === undefined).length, fixed = fixedSum(P);
  const unit = r.cur === 'TWD' || r.cur === 'JPY' || r.cur === 'KRW' ? 1 : 100;
  const each = free ? Math.floor(cents(Math.max(0, r.amount - fixed) * unit) / (free + 1)) / unit : 0;
  return { each, mine: Math.max(0, cents(r.amount - fixed - each * free)) };
}
// 每個朋友各要給多少，順序和名單一樣
export function portions(r) { const { each } = shares(r); return friendsOf(r).map((p) => (p.amount === undefined ? each : p.amount)); }
export const splitOver = (r) => fixedSum(friendsOf(r)) > r.amount;
export const OVER = '分給別人的錢比這筆還多';
export function splitSay(r) {
  const P = friendsOf(r), { each, mine } = shares(r), n = (v) => v.toLocaleString('en-US');
  if (!P.length) return '';
  if (r.amount > 0 && splitOver(r)) return `${OVER}，多了 ${n(cents(fixedSum(P) - r.amount))}`;
  return P.some((p) => p.amount !== undefined) ? `朋友一共 ${n(cents(portions(r).reduce((a, v) => a + v, 0)))}，我出 ${n(mine)}` : `每人 ${n(each)}，我出 ${n(mine)}`;
}
// 這一筆真正算我花的錢，退款是負的
export const cost = (r) => (r.type === 'refund' ? -r.amount : shares(r).mine);
export function owed(rows) {
  const by = new Map();
  for (const r of rows) {
    if (r.status !== 'done' || r.type !== 'spend' || !r.split) continue;
    const part = portions(r);
    r.split.people.forEach((p, i) => {
      const each = part[i];
      if (p.paid || !each) return;
      const k = `${p.name}|${r.cur}`, o = by.get(k) || { name: p.name, cur: r.cur, total: 0, items: [] };
      o.total = Math.round((o.total + each) * 100) / 100;
      o.items.push({ id: r.id, i, merchant: r.merchant, at: r.at, each });
      by.set(k, o);
    });
  }
  return [...by.values()].map((o) => ({ ...o, items: o.items.sort((a, b) => a.at - b.at) })).sort((a, b) => (a.cur === 'TWD' ? 0 : 1) - (b.cur === 'TWD' ? 0 : 1) || b.total - a.total);
}

const TYPES = ['spend', 'refund', 'transfer', 'income'];
export function tidy(patch) {
  const o = {};
  if ('merchant' in patch) o.merchant = mask(patch.merchant).slice(0, 30);
  if ('note' in patch) o.note = hideCard(patch.note).slice(0, 80);
  if ('cat' in patch) o.cat = clean(patch.cat).slice(0, 10);
  if ('claim' in patch) o.claim = patch.claim === true;
  if (TYPES.includes(patch.type)) o.type = patch.type;
  if ('amount' in patch) { const n = Math.round(Number(patch.amount) * 100) / 100; if (n > 0 && n <= 1e8) { o.amount = n; o.flag = ''; } }
  if (Number(patch.at) > 0) o.at = Number(patch.at);
  if ('noTime' in patch) o.noTime = patch.noTime === true;
  if ('split' in patch) o.split = tidySplit(patch.split);
  return o;
}

// 確認後就刪掉通知原文，只留下帳目需要的欄位
export function confirm(state, id, patch) {
  const r = state.rows.find((x) => x.id === id);
  if (!r) return { state, error: '找不到這一筆，可能已經處理過了' };
  const fix = tidy(patch || {});
  // 填了讀不懂的金額要擋下來，不能默默沿用舊金額
  if (patch && 'amount' in patch && !('amount' in fix)) return { state, error: '金額要大於 0' };
  const row = { ...r, ...fix, status: 'done', raw: '', flag: '' };
  if (!(row.amount > 0)) return { state, error: '先填金額' };
  if (splitOver(row)) return { state, error: OVER };
  const counts = row.type === 'spend' || row.type === 'refund';
  if (counts && !row.cat) return { state, error: '先選一個分類' };
  if (!counts) row.cat = '';
  const changed = r.status !== 'done' || r.cat !== row.cat || r.merchant !== row.merchant;
  const next = { ...put(state, row), learned: counts && changed && row.merchant !== TRIAL ? learn(state.learned, row.merchant, row.cat) : state.learned };
  return { state: resuggest(next, state) };
}
// 學到新習慣或改了規則後，其他待確認的也跟著更新。
// 只動「分類還是當初系統猜的那個」的列，使用者在試算表裡自己改過的不碰
export function resuggest(state, before) {
  if (state.learned === before.learned && state.rules === before.rules) return state;
  let hit = false;
  const rows = state.rows.map((r) => {
    if (r.status !== 'pending' || (r.type !== 'spend' && r.type !== 'refund')) return r;
    if (guessOf(r.merchant, before.learned, before.rules, r.items).cat !== r.cat) return r;
    const s = guessOf(r.merchant, state.learned, state.rules, r.items);
    if (s.cat === r.cat && s.how === r.how && s.why === r.why) return r;
    hit = true;
    return { ...r, cat: s.cat, how: s.how, why: s.why };
  });
  return hit ? { ...state, rows } : state;
}
export const drop = (state, id) => ({ state: { ...state, rows: state.rows.map((r) => (r.id === id ? { ...r, status: 'dropped', raw: '' } : r)) } });
export function addManual(state, patch, now) {
  const p = tidy(patch);
  if (!p.amount) return { state, error: '先填金額' };
  const id = 'm' + hash(`${now}${p.amount}${p.merchant}`) + now.toString(36);
  const s = suggest(p.merchant, state.learned, state.rules);
  return { state: { ...state, rows: [{ id, hash: id, at: now, status: 'pending', type: 'spend', cur: 'TWD', merchant: '', cat: s.cat, how: s.how, why: s.why, card: '', apps: ['手動'], claim: false, note: '', raw: '', flag: '', ...p }, ...state.rows] }, id };
}

// 統計只算台幣；外幣另外列出，不亂套匯率。month 從 0 起算
export function summary(rows, year, month) {
  const a = fromTw(year, month + 1, 1), b = fromTw(year, month + 2, 1);
  const R = rows.filter((r) => r.status === 'done' && r.at >= a && r.at < b && (r.type === 'spend' || r.type === 'refund'));
  const cats = {}, foreign = {};
  let total = 0, claim = 0;
  for (const r of R) {
    const v = cost(r);
    if (r.cur !== 'TWD') { foreign[r.cur] = (foreign[r.cur] || 0) + v; continue; }
    if (r.claim) { claim += v; continue; } // 代墊會拿回來，不算自己的花費
    total += v;
    cats[r.cat] = (cats[r.cat] || 0) + v;
  }
  const cent = (n) => Math.round(n * 100) / 100; // 小數相加會有誤差
  Object.keys(foreign).forEach((c) => { foreign[c] = cent(foreign[c]); });
  Object.keys(cats).forEach((c) => { cats[c] = cent(cats[c]); });
  return { total: cent(total), claim: cent(claim), foreign, count: R.length, cats: Object.entries(cats).sort((x, y) => y[1] - x[1]) };
}
// 貼上時會被當成公式的要擋；店名像「1-2」或「0012」也要擋，不然會變成日期或掉了零
const cell = (v, text) => { let s = String(v == null ? '' : v).replace(/[\t\r\n]+/g, ' '); if ((/^[=+\-@"]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) || (text && /^(?:0\d|\d+[-/]\d)/.test(s))) s = "'" + s; return s; };
export const TYPE_NAME = { spend: '支出', refund: '退款', transfer: '轉帳', income: '收入' };
export function tsv(rows) {
  return [['時間', '類型', '店家', '分類', '幣別', '金額', '報帳', '備註'], ...rows.map((r) => [stampOf(r.at), TYPE_NAME[r.type], r.merchant, r.cat, r.cur, r.amount, r.claim ? '是' : '', r.note])].map((r) => r.map((v, i) => cell(v, i === 2 || i === 3 || i === 7)).join('\t')).join('\n');
}

// CSV 給 Excel 和其他記帳工具用。開頭的 BOM 讓 Excel 認出是 UTF-8，不然中文會變亂碼
export function csv(rows) {
  const q = (v) => (/[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const who = (r) => (r.split ? r.split.people.map((p, i) => `${p.name || `朋友${i + 1}`} ${portions(r)[i] || 0} ${p.paid ? '已還' : '未還'}`).join('、') : '');
  const text = [2, 3, 8, 9, 11];
  return '\ufeff' + [['時間', '類型', '店家', '分類', '幣別', '金額', '自己負擔', '報帳', '分帳', '備註', '發票號碼', '買了什麼'], ...rows.map((r) => [stampOf(r.at), TYPE_NAME[r.type], r.merchant, r.cat, r.cur, r.amount, r.claim ? 0 : r.type === 'spend' ? cost(r) : '', r.claim ? '是' : '', who(r), r.note, r.inv || '', (r.items || []).map(([n, v]) => `${n} ${v}`).join('、')])].map((r) => r.map((v, i) => q(cell(v, text.includes(i)))).join(',')).join('\r\n');
}

// 貼上一大段文字，逐則處理。每一則的結果都要回報，不能默默丟掉
export function pasteAll(state, text, now) {
  let s = state;
  const log = [];
  for (const body of splitNotices(text)) {
    const when = pastedAt(clean(body), now);
    const r = ingest(s, { app: sourceOf(body), title: '', body, at: when ? when.at : now }, now, { pasted: true, dated: !!when, timed: !!when && when.timed });
    s = r.state;
    const row = r.id && s.rows.find((x) => x.id === r.id);
    log.push({ result: r.result, why: r.why || '', id: r.id || '', amount: row ? row.amount : 0, merchant: row ? row.merchant : '' });
  }
  return { state: s, log };
}
// 載具發票。編號就是發票號碼，同一份匯入幾次都不會重複
export function addInvoices(state, text, now) {
  const { list, bad } = readInvoices(text), log = { kind: 'invoice', read: list.length, bad, added: 0, paired: 0, known: 0, voided: 0, full: 0 };
  const byInv = new Map(state.rows.filter((r) => r.inv).map((r) => [r.inv, r])), change = new Map(), fresh = [];
  const news = [];
  for (const o of list) {
    const r = byInv.get(o.inv);
    if (o.void) {
      // 之前記過、後來作廢的，要拿回來請使用者決定。只問一次
      if (r && r.status !== 'dropped' && !r.voided) { change.set(r.id, { ...r, status: 'pending', voided: true, flag: '這張發票後來作廢了，退掉的話就按不用記' }); log.voided++; }
      continue;
    }
    if (r) { log.known++; if (!r.items && o.items) change.set(r.id, { ...r, items: o.items }); continue; }
    if (o.amount > 0 && o.at <= now + 864e5) news.push(o);
  }
  const got = pairInvoices(news, state.rows);
  let room = MAX_PENDING - state.rows.filter((r) => r.status === 'pending').length;
  news.forEach((o, i) => {
    const extra = { inv: o.inv, ...(o.items ? { items: o.items } : {}) }, r = got.get(i);
    if (r) {
      const named = r.status === 'pending' && !shop(r.merchant) ? { merchant: o.name } : {}, s = named.merchant ? guessOf(o.name, state.learned, state.rules, o.items) : null;
      change.set(r.id, { ...r, ...extra, ...named, ...(s && !r.cat ? { cat: s.cat, how: s.how, why: s.why } : {}) });
      log.paired++; return;
    }
    if (room <= 0) { log.full++; return; }
    room--; log.added++;
    const s = guessOf(o.name, state.learned, state.rules, o.items), id = 'i' + o.inv.toLowerCase();
    const row = { id, hash: id, at: o.at, status: 'pending', type: 'spend', amount: o.amount, cur: 'TWD', merchant: o.name, cat: s.cat, how: s.how, why: s.why, card: '', apps: ['載具發票'], claim: false, note: '', raw: '', flag: '', noTime: true, ...extra };
    fresh.push(maybeSame(state.rows, row).length ? { ...row, flag: '附近有金額很像的一筆，可能是同一筆' } : row);
  });
  if (!change.size && !fresh.length) return { state, ...log };
  return { state: { ...state, rows: [...fresh.reverse(), ...state.rows.map((r) => change.get(r.id) || r)] }, ...log };
}
// iPhone 收件匣。整個檔案每次都從頭讀，記過的靠時間和內容認出來
export function addInbox(state, text, now) {
  const log = { kind: 'inbox', read: 0, added: 0, merged: 0, repeat: 0, skipped: 0, full: 0 };
  let s = state;
  for (const m of readInbox(text, now)) {
    log.read++;
    const r = ingest(s, { app: m.app, title: m.title, body: m.body, at: m.at || now }, now, { pasted: true, dated: m.at > 0, timed: m.timed, once: true });
    s = r.state; log[r.result]++;
  }
  return { state: s, ...log };
}
export function bringIn(state, text, now) {
  const kind = kindOf(text);
  return kind === 'invoice' ? addInvoices(state, text, now) : kind === 'inbox' ? addInbox(state, text, now) : { ...pasteAll(state, text, now), kind };
}
// 一家店一次確認。只收還在待確認、有金額的，其他的留著讓人自己看
export function batch(state, ids, cat) {
  if (!CATS.includes(cat)) return { state, error: '先選一個分類' };
  let s = state, n = 0;
  for (const id of Array.isArray(ids) ? ids.slice(0, MAX_PENDING) : []) {
    const r = s.rows.find((x) => x.id === id);
    if (!r || r.status !== 'pending' || !(r.amount > 0)) continue;
    const next = confirm(s, id, { cat }); if (next.error) continue;
    s = next.state; n++;
  }
  return n ? { state: s, n } : { state, error: '這幾筆已經處理過了' };
}
// 使用者說是同一筆：留下 into，把發票和品項搬過去，另一筆收掉。金額照付款那筆，因為那才是真的付出去的
export function join(state, id, into) {
  const a = state.rows.find((x) => x.id === id), b = state.rows.find((x) => x.id === into);
  if (!a || !b || a === b || (a.inv && b.inv) || a.status === 'dropped' || b.status === 'dropped') return { state, error: '這兩筆沒辦法合併' };
  const pay = a.inv ? b : a, card = b.card || a.card, items = b.items || a.items;
  const row = { ...b, inv: b.inv || a.inv, ...(items ? { items } : {}), amount: pay.amount, at: pay.at, ...(pay.noTime ? {} : { noTime: false }), merchant: b.merchant || a.merchant, card, apps: [...new Set([...b.apps, ...a.apps])].slice(0, 4), flag: b.status === 'pending' ? '' : b.flag };
  return { state: put(put(state, { ...a, status: 'dropped', raw: '' }), row) };
}
// 對帳補進來的。編號由帳單內容算出，同一份帳單貼兩次、在兩台裝置各貼一次，都不會重複
export function addLines(state, lines, now) {
  let rows = state.rows, n = 0;
  const seen = new Set(rows.map((r) => r.id));
  let left = MAX_PENDING - rows.filter((r) => r.status === 'pending').length;
  for (const l of Array.isArray(lines) ? lines.slice(0, 1000) : []) {
    const p = tidy({ merchant: l.desc, amount: Math.abs(Number(l.amount)), at: l.at }), id = clean(l.id).slice(0, 40);
    if (!id || seen.has(id) || !p.amount || !p.at || left <= 0) continue;
    seen.add(id); left--; n++;
    const s = suggest(p.merchant, state.learned, state.rules);
    rows = [{ id, hash: id, status: 'pending', type: Number(l.amount) < 0 ? 'refund' : 'spend', cur: 'TWD', cat: s.cat, how: s.how, why: s.why, card: '', apps: ['帳單'], claim: false, note: '', raw: '', noTime: true, ...p, flag: '帳單補的，日期可能是入帳日' }, ...rows];
  }
  return { state: n ? { ...state, rows } : state, n, full: left <= 0 };
}

// 復原確認時，那次學到的習慣也要退回。只有習慣還停在那次確認後的樣子才退，之後又改過就不動
export function counts(o) {
  const out = {};
  if (o && typeof o === 'object' && !Array.isArray(o)) for (const [c, n] of Object.entries(o)) if (c !== '__proto__' && Number.isFinite(n) && n > 0) out[clean(c).slice(0, 10)] = n;
  return out;
}
function forget(learned, habit) {
  const key = habit && shop(habit.name);
  if (!key || !Object.prototype.hasOwnProperty.call(learned, key)) return learned;
  const before = counts(habit.before), had = Object.keys(before).length > 0;
  const after = learn(had ? { [key]: before } : {}, habit.name, clean(habit.cat))[key];
  if (JSON.stringify(after) !== JSON.stringify(learned[key])) return learned;
  const next = { ...learned };
  if (had) next[key] = before; else delete next[key];
  return next;
}

// 新規則是使用者剛剛講的話，要立刻算數，所以和它衝突的舊習慣要拿掉
export function setRule(state, word, cat) {
  const w = ruleKey(word), rules = { ...state.rules };
  if (!w || w === '__proto__') return { state, error: '先填店名裡會出現的字' };
  if (!cat) { delete rules[w]; return { state: resuggest({ ...state, rules }, state), dropped: 0 }; }
  if (!CATS.includes(cat)) return { state, error: '先選一個分類' };
  if (!Object.prototype.hasOwnProperty.call(rules, w) && Object.keys(rules).length >= 200) return { state, error: '規則最多 200 條' };
  rules[w] = cat;
  const old = Object.entries(state.learned), keep = old.filter(([k, c]) => !k.includes(w) || Object.entries(c).sort((x, y) => y[1] - x[1])[0][0] === cat);
  return { state: resuggest({ ...state, rules, learned: keep.length === old.length ? state.learned : Object.fromEntries(keep) }, state), dropped: old.length - keep.length };
}
// 規則和習慣可以單獨匯出，分享給別人時不會帶到任何一筆帳
export const exportLearned = (state) => JSON.stringify({ app: 'beep-rules', v: 1, rules: state.rules, learned: state.learned }, null, 1);
export function importLearned(state, data) {
  if (!data || data.app !== 'beep-rules') return { state, error: '這不是嗶一筆的規則檔' };
  const rules = { ...state.rules }, learned = { ...state.learned };
  let n = 0;
  for (const [w, c] of Object.entries(data.rules || {}).slice(0, 200)) { const k = ruleKey(w); if (k && k !== '__proto__' && CATS.includes(c)) { rules[k] = c; n++; } }
  for (const [w, c] of Object.entries(data.learned || {}).slice(0, 5000)) {
    const k = shop(w), v = Object.fromEntries(Object.entries(counts(c)).filter(([x]) => CATS.includes(x)));
    if (k && k !== '__proto__' && Object.keys(v).length) { learned[k] = v; n++; }
  }
  return n ? { state: resuggest({ ...state, rules, learned }, state), n } : { state, error: '檔案裡沒有可以用的規則' };
}

// 介面能做的所有操作都從這裡進來，前後端行為才會一致
export function apply(state, op, a, now) {
  if (op === 'confirm') return confirm(state, a.id, a.patch);
  if (op === 'drop') return drop(state, a.id);
  if (op === 'add') return addManual(state, a.patch || {}, now);
  if (op === 'paste') return pasteAll(state, a.text, now);
  if (op === 'bring') return bringIn(state, a.text, now);
  if (op === 'batch') return batch(state, a.ids, a.cat);
  if (op === 'join') return join(state, a.id, a.into);
  if (op === 'lines') return addLines(state, a.lines, now);
  if (op === 'fix') {
    // 金額和帳單不同：改成帳單的數字，但仍然要使用者確認
    const r = state.rows.find((x) => x.id === a.id), p = tidy({ amount: a.amount });
    if (!r || !p.amount) return { state, error: '沒辦法改這一筆' };
    return { state: put(state, { ...r, amount: p.amount, cur: 'TWD', status: 'pending', flag: `已改成帳單的金額，原本記的是 ${r.cur === 'TWD' ? '' : r.cur + ' '}${r.amount.toLocaleString('en-US')}` }) };
  }
  if (op === 'paid') {
    const r = state.rows.find((x) => x.id === a.id);
    if (!r || !r.split || !r.split.people[a.i]) return { state, error: '找不到這個人' };
    // 記下哪天還的。復原時把原本的日子帶回來，原本沒記的就還是沒有
    const on = a.on === true, back = on ? (a.back === undefined ? now : a.back) : undefined;
    return { state: put(state, { ...r, split: tidySplit({ people: r.split.people.map((p, i) => (i === a.i ? { ...p, paid: on, back } : p)) }) }) };
  }
  if (op === 'budget') {
    const n = Math.round(Number(a.amount)), b = { ...state.budgets };
    if (!CATS.includes(a.cat) || !(n >= 0 && n <= 1e7)) return { state, error: '預算要填 0 以上的數字' };
    if (n) b[a.cat] = n; else delete b[a.cat];
    return { state: { ...state, budgets: b } };
  }
  if (op === 'rule') return setRule(state, a.word, a.cat);
  if (op === 'habit') {
    const key = String(a.key || ''), next = { ...state.learned };
    if (!Object.prototype.hasOwnProperty.call(next, key)) return { state, error: '找不到這個習慣' };
    if (CATS.includes(a.cat)) next[key] = { [a.cat]: 1 }; else delete next[key];
    return { state: resuggest({ ...state, learned: next }, state) };
  }
  if (op === 'ignore') {
    const g = { ...state.ignore }, k = shop(a.name);
    if (!k || k === '__proto__') return { state, error: '沒有店名' };
    if (a.on) g[k] = true; else delete g[k];
    return { state: { ...state, ignore: g } };
  }
  if (op === 'learned') return importLearned(state, a.data);
  if (op === 'ingest') return ingest(state, a.msg || {}, now);
  if (op === 'undo') {
    // 復原只還原那一筆；用傳回的舊資料，但一樣要經過欄位整理
    const o = a.row || {}, r = state.rows.find((x) => x.id === o.id);
    if (!r || !['pending', 'done', 'dropped'].includes(o.status)) return { state, error: '沒辦法復原' };
    // 舊資料沒有的新欄位要明確還原成沒有，不然復原後分帳還留著
    const back = { inv: invOf(o.inv) || undefined, items: tidyItems(o.items) || undefined, voided: o.voided === true || undefined, apps: Array.isArray(o.apps) ? o.apps.slice(0, 4).map((x) => clean(x).slice(0, 20)) : r.apps };
    const row = { ...r, ...back, ...tidy({ split: null, noTime: false, ...o }), cur: /^[A-Z]{3}$/.test(o.cur) ? o.cur : r.cur, status: o.status, raw: mask(o.raw || '').slice(0, 300), flag: String(o.flag || '').replace(/\d{9,}/g, '****').slice(0, 80), amount: Number(o.amount) >= 0 ? Number(o.amount) : r.amount };
    return { state: resuggest({ ...put(state, row), learned: forget(state.learned, a.habit) }, state) };
  }
  return { state, error: '不支援的操作' };
}
