import test from 'node:test';
import A from 'node:assert/strict';
import { table, guess, linesOf, reconcile, dateOf, moneyOf } from '../core/reconcile.js';
import * as L from '../core/ledger.js';
import { dayOf } from '../core/time.js';
const at = (s) => Date.parse(s + '+08:00'), now = at('2026-12-24T20:00');
const read = (t) => { const T = table(t), m = guess(T, now); return { ...linesOf(T, m, now), m }; };
let n = 0;
const r = (d, merchant, amount, o = {}) => ({ id: 'r' + n++, hash: 'h', status: 'done', type: 'spend', cur: 'TWD', at: at(d.length > 10 ? d : d + 'T12:00'), merchant, amount, cat: '餐飲', card: '', apps: ['甲'], ...o });
const l = (d, desc, amount) => ({ id: 'b' + n++, at: at(d + 'T12:00'), desc, amount });

test('信用卡 CSV：有標題、引號千分位、卡號末四碼、退款、繳款', () => {
  const x = read('消費日,入帳日,說明,卡號末四碼,新臺幣金額\n115/12/03,115/12/05,統一超商,1234,85\n115/12/04,115/12/06,"家樂福, 桂林店",1234,"1,280"\n115/12/06,115/12/07,蝦皮退貨,1234,-300\n115/12/08,115/12/08,自動扣繳感謝您,1234,"-5,000"');
  A.deepEqual(x.lines.map((i) => [dayOf(i.at), i.desc, i.amount]), [['2026-12-03', '統一超商', 85], ['2026-12-04', '家樂福, 桂林店', 1280], ['2026-12-06', '蝦皮退貨', -300]]);
  A.equal(x.paid.length, 1); A.equal(x.bad.length, 0);
});
test('試算表貼上、銀行支出存入兩欄、從 PDF 複製的空白分隔', () => {
  const b = read('帳務日期\t摘要\t支出\t存入\t餘額\n2026/12/01\t提款\t1,000\t\t20,000\n2026/12/02\t薪資\t\t30,000\t50,000\n2026/12/03\t全聯\t250\t\t49,750');
  A.deepEqual(b.lines.map((i) => i.amount), [1000, 250]); A.equal(b.paid.length, 1);
  const p = read('12/03 12/05 統一超商 台北 85\n12/04 12/06 AMAZON US 1,280\n合計 1,365');
  A.deepEqual(p.lines.map((i) => [i.desc, i.amount]), [['統一超商 台北', 85], ['AMAZON US', 1280]]); A.deepEqual(p.bad, []);
});
test('沒有標題、負數是支出，也讀得懂', () => {
  const x = read('2026-12-01,甲店,-50\n2026-12-02,乙店,-60\n2026-12-03,丙店,-70'); A.equal(x.m.flip, true); A.deepEqual(x.lines.map((i) => i.amount), [50, 60, 70]);
});
test('日期與金額的各種寫法和反例', () => {
  for (const [s, d] of [['2026/1/5', '2026-01-05'], ['1150105', '2026-01-05'], ['20260105', '2026-01-05'], ['12/30', '2025-12-30'], ['12月3日', '2026-12-03']]) A.equal(dayOf(dateOf(s, now)), d);
  for (const s of ['2026/13/01', '2/30', '85', '', '1,234', '12345678']) A.ok(Number.isNaN(dateOf(s, now)), s);
  for (const [s, v] of [['NT$1,234', 1234], ['(500)', -500], ['-$20', -20], ['300CR', -300], ['1234.50', 1234.5]]) A.equal(moneyOf(s), v);
  for (const s of ['12/03', '1,23', 'abc', '', '1-2']) A.ok(Number.isNaN(moneyOf(s)), s);
});
test('帳單裡的完整卡號不會存下來', () => A.ok(!/9522/.test(JSON.stringify(read('2026/12/01,卡 4311952212345678 甲店,50\n2026/12/02,乙店,50').lines))));

test('入帳晚幾天也對得到；漏記、多記、金額不同分得開', () => {
  const rows = [r('2026-12-03', '統一超商-天鑫', 85), r('2026-12-05', '阿義小館', 110), r('2026-12-06', '路易莎', 75), r('2026-12-08', '夜市', 200)];
  const x = reconcile([l('2026-12-07', '統一超商', 85), l('2026-12-06', '阿義小館', 120), l('2026-12-09', '高鐵', 700), l('2026-12-14', '全聯', 5)], rows);
  A.equal(x.matched.length, 1); A.deepEqual(x.diff.map((d) => [d.line.amount, d.row.amount]), [[120, 110]]);
  A.deepEqual(x.billOnly.map((i) => i.desc), ['高鐵', '全聯']); A.deepEqual(x.mineOnly.map((i) => i.row.merchant), ['路易莎', '夜市']);
});
test('反例：超過一週、比付款早兩天、不同店隔很多天，不能算同一筆', () => {
  A.equal(reconcile([l('2026-12-12', '甲店', 85)], [r('2026-12-03', '甲店', 85)]).matched.length, 0);
  A.equal(reconcile([l('2026-12-01', '甲店', 85)], [r('2026-12-03', '甲店', 85)]).matched.length, 0);
  A.equal(reconcile([l('2026-12-09', '高鐵', 85)], [r('2026-12-03', '甲店', 85)]).matched.length, 0);
  A.equal(reconcile([l('2026-12-04', '高鐵', 85)], [r('2026-12-03', '甲店', 85)]).matched[0].odd, true);
});
test('同金額好幾筆時，配對數要最多，不會搶走別人唯一的對象', () => {
  // 帳單 12/10 只能配 12/7 那筆，帳單 12/7 兩筆都能配。只挑最近的，12/10 就會落單
  const rows = [r('2026-12-01', '', 100), r('2026-12-07', '', 100)];
  A.equal(reconcile([l('2026-12-07', '甲', 100), l('2026-12-10', '乙', 100)], rows).matched.length, 2);
  A.equal(reconcile([l('2026-12-07', '甲店', 60), l('2026-12-07', '甲店', 60)], [r('2026-12-07', '甲店', 60)]).billOnly.length, 1);
});
test('最後幾天的可能還沒入帳；不要的不參與；退款只配退款；外幣提醒', () => {
  const x = reconcile([l('2026-12-01', '甲店', 1), l('2026-12-20', '乙店', 1)], [r('2026-12-19', '丙店', 300), r('2026-12-05', '丁店', 400), r('2026-12-05', '戊店', 400, { status: 'dropped' })]);
  A.deepEqual(x.mineOnly.map((i) => [i.row.merchant, i.soon]), [['丁店', false], ['丙店', true]]);
  A.equal(reconcile([l('2026-12-05', '甲店', -50)], [r('2026-12-05', '甲店', 50)]).matched.length, 0);
  A.equal(reconcile([l('2026-12-05', 'OpenAI', 650)], [r('2026-12-05', 'OpenAI', 20, { cur: 'USD' })]).diff.length, 1);
});
test('一鍵補進：進待確認、貼兩次不重複、按過不用記的不再出現', () => {
  const t = '2026/12/03,甲店,85\n2026/12/03,甲店,85\n2026/12/05,退貨店,-30', x = read(t);
  let s = L.apply(L.empty(), 'lines', { lines: x.lines }, now); A.equal(s.n, 3); A.equal(s.state.rows.filter((i) => i.type === 'refund').length, 1); A.ok(s.state.rows.every((i) => i.status === 'pending'));
  A.equal(L.apply(s.state, 'lines', { lines: read(t).lines }, now).n, 0); A.equal(reconcile(read(t).lines, s.state.rows).matched.length, 3);
  const gone = L.apply(s.state, 'drop', { id: x.lines[0].id }, now).state, y = reconcile(read(t).lines, gone.rows); A.equal(y.skipped.length, 1); A.equal(y.billOnly.length, 0);
});
test('改成帳單金額後要重新確認，而且可以復原', () => {
  const row = r('2026-12-05', '甲店', 110, { claim: false, note: '', raw: '', flag: '' }), s = { ...L.empty(), rows: [row] };
  const a = L.apply(s, 'fix', { id: row.id, amount: 120 }, now).state; A.equal(a.rows[0].status, 'pending'); A.equal(a.rows[0].amount, 120); A.match(a.rows[0].flag, /110/);
  const b = L.apply(a, 'undo', { row }, now).state.rows[0]; A.equal(b.amount, 110); A.equal(b.status, 'done');
});
test('空的、亂的、很大的帳單不當機', () => {
  for (const t of ['', '   ', 'abc', ',,,\n,,,', '"', '"a\nb', '日期,金額']) { const x = read(t); A.equal(x.lines.length, 0, t); A.equal(reconcile(x.lines, [r('2026-12-05', '甲', 1)]).mineOnly.length, 0); }
  const big = Array.from({ length: 1500 }, (_, i) => `2026/12/${String((i % 24) + 1).padStart(2, '0')},店${i % 40},${50 + (i % 30)}`).join('\n'), rows = Array.from({ length: 1500 }, (_, i) => r(`2026-12-${String((i % 24) + 1).padStart(2, '0')}`, '店' + (i % 40), 50 + (i % 30)));
  const x = read(big), t0 = performance.now(), y = reconcile(x.lines, rows); const d = performance.now() - t0; A.equal(y.matched.length, 1500); A.ok(d < 6000, `${d}`);
});
