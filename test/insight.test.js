import test from 'node:test';
import A from 'node:assert/strict';
import * as I from '../core/insight.js';
import * as L from '../core/ledger.js';
import { addMonths } from '../core/time.js';
const at = (s) => Date.parse(s + '+08:00'), now = at('2026-12-24T20:00');
let n = 0;
const r = (when, merchant, amount, cat, o = {}) => ({ id: 'r' + n++, status: 'done', type: 'spend', cur: 'TWD', claim: false, at: at(when.length > 10 ? when : when + 'T12:30'), merchant, amount, cat, ...o });
const nov = (...x) => x.map(([d, m, a, c, h]) => r(`2026-11-${d}T${h || '12:30'}`, m, a, c)), dec = (...x) => x.map(([d, m, a, c, h]) => r(`2026-12-${d}T${h || '12:30'}`, m, a, c));
const base = nov(['01', '八方', 100, '餐飲'], ['03', '高鐵', 200, '交通'], ['06', '小館', 100, '餐飲', '19:00'], ['10', '八方', 100, '餐飲'], ['12', '八方', 100, '餐飲'], ['28', '百貨', 9000, '購物']);

test('多出來的錢主要在星期五晚上，說得出來', () => {
  const rows = [...base, ...dec(['01', '八方', 100, '餐飲'], ['02', '高鐵', 200, '交通'], ['04', '燒肉', 500, '餐飲', '19:00'], ['11', '火鍋', 420, '餐飲', '20:00'], ['15', '八方', 100, '餐飲'], ['16', '八方', 100, '餐飲'])];
  const m = I.monthReport(rows, '2026-12', now);
  A.deepEqual(m.says, ['總共比上月同期多 820 元。', '餐飲比上月同期多 820 元，主要是星期五晚上。']);
  A.equal(m.total, 1420); A.equal(m.before, 600); // 11/28 的 9000 在 24 號之後，不拿來比
});
test('只有一筆大的：說是那一筆，不說成習慣', () => {
  const m = I.monthReport([...base, ...dec(['01', '八方', 100, '餐飲'], ['02', '高鐵', 200, '交通'], ['05', '王品', 1500, '餐飲'], ['06', '八方', 100, '餐飲'], ['07', '八方', 100, '餐飲'])], '2026-12', now);
  A.match(m.says[1], /主要是 12\/5 在「王品」那筆 1,500 元/);
});
test('差額很分散時不硬掰原因', () => {
  const m = I.monthReport([...base, ...dec(['01', '甲', 130, '餐飲', '08:00'], ['02', '乙', 140, '餐飲'], ['03', '丙', 150, '餐飲', '15:00'], ['04', '丁', 130, '餐飲', '19:00'], ['05', '戊', 140, '餐飲', '23:30'], ['06', '己', 135, '餐飲', '09:00'], ['07', '高鐵', 200, '交通'])], '2026-12', now);
  A.match(m.says[1], /^餐飲比上月同期多 425 元。$/);
});
test('資料不足就不下結論，並說明原因', () => {
  const d = dec(['01', '八方', 100, '餐飲'], ['02', '高鐵', 200, '交通'], ['04', '燒肉', 500, '餐飲'], ['11', '火鍋', 420, '餐飲'], ['15', '八方', 100, '餐飲']);
  const late = I.monthReport([...nov(['12', '八方', 100, '餐飲'], ['13', '八方', 100, '餐飲'], ['14', '八方', 100, '餐飲'], ['15', '八方', 100, '餐飲'], ['16', '八方', 100, '餐飲']), ...d], '2026-12', now);
  A.deepEqual(late.says, []); A.match(late.why, /11\/12 才開始記/); A.equal(late.cats[0].before, null);
  A.match(I.monthReport(d, '2026-12', now).why, /上個月沒有紀錄/); A.match(I.monthReport([], '2026-12', now).why, /還沒有紀錄/);
  A.match(I.monthReport([...base, ...d.slice(0, 2)], '2026-12', now).why, /5 筆以上/); A.match(I.monthReport(base, '2027-02', now).why, /還沒開始/);
});
test('比較區間：月中比同期，月底和過去的月份比整月，31 號對小月', () => {
  const w = I.windows('2026-12', now); A.equal(w.day, 24); A.equal(w.prevTo, at('2026-11-25T00:00'));
  A.equal(I.windows('2026-12', at('2026-12-31T09:00')).partial, false); A.equal(I.windows('2026-11', now).prevTo, at('2026-11-01T00:00'));
  A.equal(I.windows('2027-03', at('2027-03-30T09:00')).prevTo, at('2027-03-01T00:00')); A.equal(addMonths('2026-01', -1), '2025-12');
});
test('退款扣回、代墊和轉帳不算、分帳只算自己的份', () => {
  const x = [r('2026-12-01', '鞋店', 1000, '購物'), r('2026-12-02', '鞋店', 1000, '購物', { type: 'refund' }), r('2026-12-03', '印表', 99, '學習', { claim: true }), r('2026-12-03', '', 99, '', { type: 'transfer' }), r('2026-12-04', '火鍋', 1000, '餐飲', { split: { people: [{ name: '甲', paid: true }, { name: '乙', paid: false }] } }), r('2026-12-05', '機票', 9, '交通', { cur: 'USD' })];
  A.equal(I.monthReport(x, '2026-12', now).total, 334); A.equal(I.daily(x, '2026-12')[3].sum, 334); A.equal(L.summary(x, 2026, 11).total, 334);
  A.deepEqual(I.budgetsOf(x, '2026-12', { 餐飲: 300 }, now), [{ name: '餐飲', limit: 300, used: 334, left: -34, days: 7 }]);
});
test('只有日期的帳不拿來推論時段', () => A.equal(I.cause([r('2026-12-04', '甲', 500, '餐飲', { noTime: true }), r('2026-12-11', '乙', 500, '餐飲', { noTime: true })], [], 1000), '星期五'));
test('常去的店把分店算在一起', () => {
  const t = I.topShops([r('2026-12-01', '路易莎-公館店', 60, '咖啡飲料'), r('2026-12-02', '路易莎-台大店', 70, '咖啡飲料'), r('2026-12-02', '高鐵', 700, '交通')], '2026-12');
  A.deepEqual([t[0].name, t[0].count, t[0].sum], ['路易莎-台大店', 2, 130]);
});
test('三千筆算一個月的統計夠快', () => {
  const rows = Array.from({ length: 3000 }, (_, i) => ({ ...r('2026-12-01', '店' + (i % 90), 50 + (i % 70), ['餐飲', '交通', '購物'][i % 3]), at: now - i * 5e6 }));
  const t = performance.now(); I.monthReport(rows, '2026-12', now); I.daily(rows, '2026-12'); I.topShops(rows, '2026-12'); A.ok(performance.now() - t < 400);
});
