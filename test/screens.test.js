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
  const P = b.see('home').cards; const pages = { home: {}, spend: {}, list: {}, fixed: {}, rules: { probe: '巷口咖啡' }, phone: {}, data: {}, budgets: {}, bill: { text: DEMO_BILL(now) }, row: { id: P[0].id }, add: { name: '路易莎' }, tryout: { text: '消費 60 元，商店:阿土伯' }, share: { amount: 100, people: 2 } };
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
  A.equal(r.error, undefined); A.equal(b.see('home').spent, '300'); A.equal(b.see('list').people.length, 2);
  b.act('undo', { list: r.undo }); A.equal(b.see('home').spent, '0'); A.equal(b.see('home').any, false);
});
