// iPhone App 會看到的東西。Swift 只負責畫，所以這裡對了，畫面上的字就對
import test from 'node:test';
import A from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { demoBook, DEMO_BILL, demoInvoices } from '../web/demo.js';
const now = Date.parse('2026-12-30T20:31+08:00');
const load = (text) => { const c = vm.createContext({}); vm.runInContext(fs.readFileSync(new URL('../ios/Beep/Core/core.js', import.meta.url), 'utf8'), c); const ok = c.beep.open(text || ''); return { ok, c, see: (n, q = {}, t = now) => JSON.parse(c.beep.screen(n, JSON.stringify(q), t)), act: (n, a = {}, t = now) => JSON.parse(c.beep.act(n, JSON.stringify(a), t)), file: (n, q = {}) => JSON.parse(c.beep.file(n, JSON.stringify(q), now)), book: () => JSON.parse(c.beep.text()) }; };
const pay = (n, shop, at = now, app = '示範銀行') => ({ app, title: '消費通知', body: `消費新臺幣${n}元，商店:${shop}`, at });

test('通知進來：待記錄有一筆，回傳可以拿來問要不要記', () => {
  const b = load(), r = b.act('ingest', pay(85, '路易莎咖啡'));
  A.equal(r.ask, true); A.equal(r.said, '路易莎咖啡 $85'); A.equal(r.cat, '咖啡飲料'); A.equal(r.waiting, 1);
  const h = b.see('home'); A.equal(h.waiting, 1); A.equal(h.cards[0].cash, '$85'); A.equal(h.lines[0].wait, true); A.equal(h.spent, '0'); A.equal(h.title, '12 月');
});
test('沒看過的店會給三個常用分類，驗證碼不會問', () => {
  const b = load(), r = b.act('ingest', pay(60, '阿土伯')); A.equal(r.cat, ''); A.equal(r.offer.length, 3);
  const c = b.act('ingest', { app: '示範銀行', title: '安全通知', body: '您的驗證碼為 482913，請勿告訴別人', at: now }); A.equal(c.result, 'skipped'); A.equal(c.ask, false); A.ok(!JSON.stringify(b.book()).includes('482913'));
});
test('記錄帶備註，復原後備註和習慣都退回', () => {
  const b = load(), id = b.act('ingest', pay(60, '阿土伯')).id;
  A.equal(b.act('confirm', { id, patch: {} }).need, 'cat');
  const r = b.act('confirm', { id, patch: { cat: '餐飲', note: '跟小美吃' } }); A.equal(r.say, '記好了，餐飲'); A.equal(b.see('home').lines[0].sub, '20:31，餐飲，跟小美吃'); A.equal(b.see('home').spent, '60');
  b.act('undo', { list: r.undo }); A.deepEqual(b.book().learned, {}); A.equal(b.see('home').waiting, 1); A.equal(b.see('home').cards[0].note, '');
});
test('自己記一筆：可以記在別天，不要這筆會全部退掉', () => {
  const b = load(), r = b.act('add', { amount: 120, merchant: '巷口麵', cat: '餐飲', day: '2026-12-28' });
  A.equal(b.see('home', { day: '2026-12-28' }).lines.length, 1); b.act('undo', { list: r.undo }); A.equal(b.see('home', { day: '2026-12-28' }).lines.length, 0); A.deepEqual(b.book().learned, {});
  A.match(b.act('add', { amount: 0, merchant: 'x' }).error, /金額/);
});
test('日曆：上一週、上個月、不能翻到未來、返回今天', () => {
  const b = load(), h = b.see('home', { step: -1 }); A.equal(h.day, '2026-12-23'); A.equal(h.isToday, false); A.equal(h.canNext, true);
  A.equal(b.see('home', { monthly: true, step: -1 }).day, '2026-11-30'); A.equal(b.see('home', { monthly: true }).canNext, false); A.equal(b.see('home', { step: 1 }).day, '');
  A.equal(b.see('home', { day: '2025-12-31' }).title, '2025 年 12 月'); A.equal(b.see('home', { monthly: true }).days.length % 7, 0);
});
test('舊帳本照樣打得開；壞掉的檔案會說出來，不會當成空的', () => {
  const a = load(); a.act('add', { amount: 50, merchant: '全家', cat: '超商' }); const t = JSON.stringify(a.book());
  const b = load(t); A.equal(b.ok, true); A.equal(b.see('home').spent, '50'); A.equal(load('{"rows":[').ok, false);
});
test('示範帳本走過每一頁，都有內容而且沒有 undefined', () => {
  const b = load(JSON.stringify(demoBook(now))); b.act('bring', { text: demoInvoices(now) });
  const P = b.see('home').cards; const pages = { home: {}, spend: {}, list: {}, fixed: {}, rules: { probe: '巷口咖啡' }, phone: {}, data: {}, budgets: {}, bill: { text: DEMO_BILL(now) }, row: { id: P[0].id }, add: { name: '路易莎' }, tryout: { text: '消費 60 元，商店:阿土伯' }, share: { amount: 100, people: [{ name: '' }, { name: '小美' }] }, debts: {} };
  for (const [n, q] of Object.entries(pages)) { const t = JSON.stringify(b.see(n, q)); A.ok(t.length > 10, n); A.ok(!/undefined|NaN|\[object/.test(t), n + t.match(/.{40}(undefined|NaN|\[object).{20}/)?.[0]); }
  A.equal(b.see('spend').empty, false); A.ok(b.see('fixed').list.length); A.ok(b.see('bill', pages.bill).result); A.equal(b.see('share', pages.share).text, '每人 33，我出 34');
  A.match(b.file('csv', {}).text, /店家/); const s = b.file('backup').text; A.match(load().act('restore', { text: s }).say, /還原好了/); A.equal(b.see('list', { q: '咖啡' }).days.length > 0, true);
});
test('整批記錄可以一次復原', () => {
  const b = load(); for (const [i, n] of [85, 90, 120].entries()) b.act('ingest', pay(n, '路易莎咖啡', now - (i + 1) * 5 * 36e5));
  const g = b.see('home').groups; A.equal(g[0].ids.length, 3); const before = b.book().learned, r = b.act('group', { list: g }); A.equal(r.say, '3 筆記好了'); b.act('undo', { list: r.undo }); A.equal(b.see('home').waiting, 3); A.deepEqual(b.book().learned, before);
});
test('刪掉花費會把蜂蜜放回去，復原會再舀走，略過待記錄不會', () => {
  const b = load(), r = b.act('add', { amount: 180, merchant: '路易莎咖啡', cat: '咖啡飲料' }), id = b.see('home').lines[0].id;
  const d = b.act('drop', { id }); A.equal(d.honey, 1); A.equal(b.act('undo', { list: d.undo }).honey, -1); A.equal(b.act('undo', { list: r.undo }).honey, 1);
  b.act('ingest', pay(85, '全聯')); const x = b.act('drop', { id: b.see('home').cards[0].id }); A.equal(x.say, '略過了'); A.equal(x.honey, 0); A.equal(b.act('undo', { list: x.undo }).honey, 0);
});
test('記一筆時就分帳：只算我那份，也查得到誰還沒還', () => {
  const b = load(), r = b.act('add', { amount: 900, merchant: '阿義小館', cat: '餐飲', split: { people: [{ name: '小美', paid: false }, { name: '', paid: false }] } });
  A.equal(r.error, undefined); A.equal(b.see('home').spent, '300'); A.equal(b.see('debts').people.length, 2);
  b.act('undo', { list: r.undo }); A.equal(b.see('home').spent, '0'); A.equal(b.see('home').any, false);
});
const meal = (b, amount, merchant, people, day) => b.act('add', { amount, merchant, cat: '餐飲', day, split: { people: people.map(([name, n, paid]) => ({ name, paid: !!paid, ...(n === undefined ? {} : { amount: n }) })) } });
test('欠款頁：照人加總，還一筆、全部還、改回沒還都能復原', () => {
  const b = load(); A.equal(b.see('debts').empty, true); A.equal(b.see('home').owed, '');
  meal(b, 900, '阿義小館', [['小美', 400], ['阿哲']], '2026-12-28'); meal(b, 300, '巷口麵', [['小美']], '2026-12-29');
  let d = b.see('debts'); A.equal(d.total, '$800'); A.equal(d.sub, '2 個人，3 筆還沒還'); A.deepEqual(d.people.map((p) => [p.name, p.cash, p.open.length]), [['小美', '$550', 2], ['阿哲', '$250', 1]]);
  A.deepEqual(d.people[0].open.map((x) => [x.shop, x.cash, x.sub]), [['巷口麵', '$150', '12/29，整筆 $300'], ['阿義小館', '$400', '12/28，整筆 $900']]);
  A.deepEqual([b.see('home').owed, b.see('home').owedSub, b.see('list').owed], ['$800', '3 筆還沒還', '$800']); A.equal(b.see('home').spent, '400');
  const x = d.people[0].open[1], r = b.act('paid', { id: x.id, i: x.i }); A.equal(r.say, '小美還了，記下來了');
  d = b.see('debts'); A.equal(d.people[1].name, '小美'); A.equal(d.people[1].cash, '$150'); A.equal(d.people[1].backText, '已經還了 1 筆，$400'); A.equal(d.people[1].back[0].sub, '12/30 還的，12/28 的帳'); A.equal(b.see('home').spent, '400', '還錢不影響我花的');
  const u = b.act('paid', { id: x.id, i: x.i, on: false }, now + 3 * 864e5); A.equal(b.see('debts').total, '$800'); b.act('undo', { list: u.undo }, now + 3 * 864e5); A.equal(b.see('debts').people[1].back[0].sub, '12/30 還的，12/28 的帳', '還的日子也要一起回來');
  b.act('undo', { list: r.undo }); const all = b.act('settle', { name: '小美' }); A.equal(all.say, '小美還清了，$550'); d = b.see('debts'); A.equal(d.people[1].clear, true); A.equal(d.people[1].cash, '還清了'); A.equal(d.total, '$250');
  b.act('undo', { list: all.undo }); A.equal(b.see('debts').total, '$800'); A.match(b.act('settle', { name: '沒這個人' }).error, /沒有/);
});
test('分的錢超過總額不會存，也不會留下半筆帳', () => {
  const b = load(); A.match(meal(b, 100, '巷口麵', [['小美', 150]]).error, /比這筆還多/); A.equal(b.book().rows.length, 0);
  const s = b.see('share', { amount: 100, people: [{ name: '小美', amount: 150 }] }); A.equal(s.over, true); A.match(s.text, /多了 50/);
  meal(b, 100, '巷口麵', [['小美', 30]]); A.deepEqual(b.see('share', { amount: 100, people: [{ name: '' }] }).friends, ['小美']); A.deepEqual(b.see('share', { amount: 100, people: [{ name: '' }, { name: '小美' }] }).friends, []);
});
test('舊帳本和舊備份的分帳照樣平分，已經還的也在；新備份帶得走每人的金額', () => {
  const old = { v: 1, rows: [{ id: 'm1', hash: 'm1', at: now - 864e5, status: 'done', type: 'spend', amount: 1000, cur: 'TWD', merchant: '火鍋', cat: '餐飲', how: '', why: '', card: '', apps: ['手動'], claim: false, note: '', raw: '', flag: '', split: { people: [{ name: '小安', paid: true }, { name: '阿哲', paid: false }] }, b: 1, f: {} }], learned: {}, skipped: [], budgets: {}, rules: {}, ignore: {}, clk: {}, wiped: 0, hi: 1 };
  const a = load(JSON.stringify(old)), c = load(); A.equal(a.ok, true); c.act('restore', { text: JSON.stringify({ app: 'beep-backup', v: 2, state: old }) });
  for (const b of [a, c]) { const d = b.see('debts'); A.deepEqual(d.people.map((p) => [p.name, p.cash]), [['阿哲', '$333'], ['小安', '還清了']]); A.equal(d.people[1].back[0].sub, '已經還了，12/29 的帳'); }
  meal(a, 900, '阿義小館', [['小美', 400, true]]); const n = load(); n.act('restore', { text: a.file('backup').text }); A.deepEqual(n.see('debts'), a.see('debts'));
});
