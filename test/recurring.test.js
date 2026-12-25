import test from 'node:test';
import A from 'node:assert/strict';
import { recurring } from '../core/recurring.js';
import { dayOf } from '../core/time.js';
const at = (s) => Date.parse(s + 'T10:00+08:00'), now = at('2026-12-24');
let n = 0;
const R = (merchant, cat, list, o = {}) => list.map(([d, amount]) => ({ id: 'r' + n++, status: 'done', type: 'spend', cur: 'TWD', at: at(d), merchant, amount, cat, ...o }));
const one = (...x) => recurring(x.flat(), now);

test('每月訂閱：下次日期與一年加總', () => {
  const x = one(R('Netflix', '娛樂訂閱', [['2026-10-15', 390], ['2026-11-15', 390], ['2026-12-15', 390]]));
  A.equal(x.list.length, 1); A.equal(dayOf(x.list[0].next), '2027-01-15'); A.equal(x.year, 4680); A.equal(x.list[0].rise, null);
});
test('月底 31 號、遇假日晚幾天、跨年都認得', () => {
  const x = one(R('房租', '住家帳單', [['2026-09-30', 8000], ['2026-10-31', 8000], ['2026-11-30', 8000]]));
  A.equal(dayOf(x.list[0].next), '2026-12-31');
  A.equal(one(R('中華電信', '住家帳單', [['2026-10-05', 499], ['2026-11-08', 520], ['2026-12-04', 499]])).list.length, 1);
});
test('漲價會提醒；每期都不同的電費不會', () => {
  const x = one(R('Spotify', '娛樂訂閱', [['2026-09-03', 149], ['2026-10-03', 149], ['2026-11-03', 149], ['2026-12-03', 168]]));
  A.deepEqual([x.list[0].rise.from, x.list[0].rise.to], [149, 168]); A.equal(x.year, 2016);
  const e = one(R('台電', '住家帳單', [['2026-08-10', 800], ['2026-10-10', 1100], ['2026-12-10', 700]]));
  A.equal(e.list[0].months, 2); A.equal(e.list[0].rise, null); A.equal(e.year, 4200);
});
test('同一個店名的兩個訂閱分開算', () => {
  const x = one(R('Apple.com/bill', '娛樂訂閱', [['2026-10-02', 30], ['2026-11-02', 30], ['2026-12-02', 30]]), R('Apple.com/bill', '娛樂訂閱', [['2026-10-20', 390], ['2026-11-20', 390], ['2026-12-20', 390]]));
  A.deepEqual(x.list.map((i) => i.amount).sort((a, b) => a - b), [30, 390]);
});
test('只有兩次先不算進總額', () => { const x = one(R('KKBOX', '娛樂訂閱', [['2026-11-09', 149], ['2026-12-09', 149]])); A.equal(x.list[0].sure, false); A.equal(x.year, 0); });
// 反例
test('反例：每天的咖啡、每週的採買不是固定扣款', () => {
  A.equal(one(R('路易莎', '咖啡飲料', Array.from({ length: 80 }, (_, i) => [dayOf(now - i * 864e5), 75]))).list.length, 0);
  A.equal(one(R('全聯', '生活用品', Array.from({ length: 13 }, (_, i) => [dayOf(now - i * 7 * 864e5), 300]))).list.length, 0);
});
test('反例：一個月剪一次頭髮，日子不固定、金額不同，不算', () => {
  A.equal(one(R('髮廊', '其他', [['2026-09-12', 500], ['2026-10-17', 500], ['2026-11-14', 500], ['2026-12-20', 500]])).list.length, 0);
  A.equal(one(R('燒肉', '餐飲', [['2026-10-15', 620], ['2026-11-15', 480], ['2026-12-15', 555]])).list.length, 0);
});
test('反例：待確認、不要的、退款、使用者說不是的，都不算', () => {
  const d = [['2026-10-15', 390], ['2026-11-15', 390], ['2026-12-15', 390]];
  for (const o of [{ status: 'pending' }, { status: 'dropped' }, { type: 'refund' }]) A.equal(one(R('Netflix', '娛樂訂閱', d, o)).list.length, 0);
  A.equal(recurring(R('Netflix', '娛樂訂閱', d), now, { netflix: true }).list.length, 0);
});
test('停掉的訂閱不再列入總額；晚幾天只提醒還沒看到', () => {
  const x = one(R('Disney', '娛樂訂閱', [['2026-07-01', 270], ['2026-08-01', 270], ['2026-09-01', 270]])); A.equal(x.list.length, 0); A.equal(x.stopped.length, 1); A.equal(x.year, 0);
  A.equal(one(R('Disney', '娛樂訂閱', [['2026-09-15', 270], ['2026-10-15', 270], ['2026-11-15', 270]])).list[0].late, true);
});
test('五千筆也很快', () => { const x = Array.from({ length: 5000 }, (_, i) => R('店' + (i % 60), i % 2 ? '娛樂訂閱' : '餐飲', [[dayOf(now - i * 3e6), 50 + (i % 400)]])).flat(); const t = performance.now(); recurring(x, now); A.ok(performance.now() - t < 1500); });
