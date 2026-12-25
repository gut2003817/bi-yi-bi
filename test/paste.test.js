import test from 'node:test';
import A from 'node:assert/strict';
import { splitNotices, sourceOf, pastedAt } from '../core/paste.js';
import { mask } from '../core/parse.js';
import { tw, stampOf } from '../core/time.js';
import * as L from '../core/ledger.js';
const at = (s) => Date.parse(s + '+08:00'), now = at('2026-12-24T20:00');
const paste = (text, s = L.empty()) => L.apply(s, 'paste', { text }, now);

test('一行一則、空行分隔、一則多行，都切得開', () => {
  A.equal(splitNotices('您的信用卡末四碼1234消費新臺幣350元，商店:路易莎\n您的信用卡末四碼1234消費新臺幣90元，商店:全家').length, 2);
  const line = 'LINE Pay 付款\nNT$ 85 付款完成。\n商店名稱: 八方雲集';
  A.equal(splitNotices(line).length, 1);
  A.equal(splitNotices(line + '\n\n' + line.replace('85', '60')).length, 2);
  A.equal(splitNotices('消費通知\n消費 350 元\n商店:甲店\n消費通知\n消費 90 元\n商店:乙店').length, 2);
  A.equal(splitNotices('消費通知\n\n末四碼1234消費 350 元\n\n商店: 甲店').length, 1);
  A.deepEqual(splitNotices('  \n\n '), []); A.deepEqual(splitNotices(null), []);
});
test('混著驗證碼和廣告：該記的都記，其他說明原因，驗證碼不留', () => {
  const r = paste('12/24 12:10 玉山銀行 末四碼1234消費 120 元，商店:阿義小館\n您的驗證碼為 482913，請勿告訴別人\n刷卡滿千抽獎，立即領\n12/23 08:20 LINE Pay 付款 NT$ 55 付款完成。商店名稱: 路易莎');
  A.deepEqual(r.log.map((x) => x.result), ['added', 'skipped', 'skipped', 'added']);
  A.equal(r.log[1].why, '驗證碼'); A.ok(!JSON.stringify(r.state).includes('482913'));
  A.deepEqual(r.state.rows.map((x) => [x.merchant, x.amount, x.apps[0], stampOf(x.at)]), [['路易莎', 55, 'LINE Pay', '2026-12-23 08:20'], ['阿義小館', 120, '玉山銀行', '2026-12-24 12:10']]);
});
test('同一段貼兩次：有時間的不重複，沒時間的會提醒', () => {
  const t = '12/24 12:10 玉山銀行消費 120 元，商店:阿義小館', a = paste(t), b = paste(t, a.state);
  A.equal(b.log[0].result, 'repeat'); A.equal(b.state.rows.length, 1);
  const c = paste('消費 120 元，商店:阿義小館', paste('消費 120 元，商店:阿義小館').state);
  A.equal(c.state.rows.length, 2); A.match(c.state.rows[0].flag, /可能重複/); A.match(c.state.rows[0].flag, /沒寫日期/);
});
test('錢包加銀行的雙通知：有寫時間才合併', () => {
  const two = (d) => paste(`${d}LINE Pay 付款 NT$ 85 付款完成。商店名稱: 八方雲集\n${d}玉山銀行末四碼1234消費 85 元，商店:連加*八方雲集`).state.rows.length;
  A.equal(two('12/24 12:10 '), 1); A.equal(two(''), 2);
});
test('日期：半年前、跨年、未來、不存在、只有日期、版本號和電話不是日期', () => {
  const d = (s) => { const x = pastedAt(s, now); return x && stampOf(x.at) + (x.timed ? '' : ' 無時間'); };
  A.equal(d('2026/06/02 09:05 消費'), '2026-06-02 09:05'); A.equal(d('115年6月2日 消費'), '2026-06-02 12:00 無時間');
  A.equal(d('12/31 23:00 消費'), '2025-12-31 23:00'); A.equal(d('2027/03/01 消費'), null); A.equal(d('2/31 消費'), null);
  A.equal(d('12/24 下午 3:05 消費'), '2026-12-24 15:05'); A.equal(d('12月24日(四) 08:00'), '2026-12-24 08:00');
  A.equal(d('02-2733-3141 消費 50 元'), null); A.equal(d('消費 50 元'), null);
});
test('來源只看開頭，不會被店名騙', () => {
  A.equal(sourceOf('玉山銀行 消費 50 元'), '玉山銀行'); A.equal(sourceOf('付款成功 商店:富邦momo'), '貼上'); A.equal(sourceOf('您的信用卡末四碼1234消費 1 元'), '銀行');
});
test('卡號後面接逗號、句號、點分隔都要遮住；日期和金額不能誤遮', () => {
  for (const s of ['卡號 4311-9522-1234-5678，消費 100 元', '卡號4311952212345678.', '帳號 4311952212345678，500 元', '4311 9522 1234 5678', '4311.9522.1234.5678', '４３１１９５２２１２３４５６７８。']) { const m = mask(s); A.ok(!/9522|1234-|^4311/.test(m), m); A.match(m, /\*{4}5678/); }
  A.equal(mask('消費 85 2026-12-24 10:00'), '消費 85 2026-12-24 10:00'); A.equal(mask('1,234,567,890 元'), '1,234,567,890 元');
});
test('店名和備註裡的卡號也不會存下來', () => {
  const s = L.apply(L.empty(), 'add', { patch: { amount: 5, merchant: '4311952212345678', note: '卡 4311 9522 1234 5678 電話 0912345678' } }, now).state;
  A.ok(!/9522/.test(JSON.stringify(s))); A.match(s.rows[0].note, /0912345678/);
});
test('一次貼很多、很亂的內容也很快', () => {
  for (const t of ['消費 50 元 商店:甲\n'.repeat(900), '1/'.repeat(9000), '\n'.repeat(20000), '消費'.repeat(9000), '12/24 '.repeat(4000), '1 '.repeat(9999)]) { const a = performance.now(); paste(t); const d = performance.now() - a; A.ok(d < 1500, `${t.slice(0, 6)} ${d}`); }
});
test('台灣時間換算', () => A.deepEqual(tw(at('2027-01-01T00:30')), { y: 2027, m: 1, d: 1, h: 0, mi: 30, dow: 5 }));
