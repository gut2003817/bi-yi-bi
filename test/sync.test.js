import test from 'node:test';
import A from 'node:assert/strict';
import * as S from '../core/sync.js';
import * as L from '../core/ledger.js';
import { CATS } from '../core/classify.js';
const now = Date.parse('2026-12-24T20:00+08:00');
const op = (s, o, a, t) => { const r = L.apply(s, o, a, t); A.equal(r.error, undefined, r.error); return S.stamp(s, r.state, t); };
const add = (s, m, amount, t) => op(s, 'add', { patch: { merchant: m, amount } }, t);
const same = (a, b, why) => { const x = (s) => S.canon({ ...s, skipped: [], hi: 0 }); A.equal(x(a), x(b), why); };
const row = (s, m) => s.rows.find((r) => r.merchant === m);

test('各記一筆，合併後兩筆都在', () => {
  const a = add(S.fresh(), '甲', 10, now), b = add(S.fresh(), '乙', 20, now + 5);
  A.equal(S.merge(a, b).rows.length, 2); same(S.merge(a, b), S.merge(b, a)); same(S.merge(a, a), a);
});
test('同一筆同時改不同欄位，兩邊的修改都留下', () => {
  const o = add(S.fresh(), '甲', 10, now), id = o.rows[0].id;
  const a = op(o, 'confirm', { id, patch: { cat: '餐飲' } }, now + 10), done = S.merge(o, a);
  const x = op(done, 'confirm', { id, patch: { note: '手機寫的' } }, now + 20), y = op(done, 'confirm', { id, patch: { cat: '購物' } }, now + 30), m = S.merge(x, y);
  A.deepEqual([m.rows[0].note, m.rows[0].cat, m.rows[0].status], ['手機寫的', '購物', 'done']); same(m, S.merge(y, x));
});
test('同一個欄位都改：較晚的贏，時間一樣也兩邊結果一致', () => {
  const o = add(S.fresh(), '甲', 10, now), id = o.rows[0].id, c = (n, t) => op(o, 'confirm', { id, patch: { cat: '餐飲', amount: n } }, t);
  A.equal(S.merge(c(11, now + 50), c(12, now + 40)).rows[0].amount, 11); same(S.merge(c(11, now + 50), c(12, now + 50)), S.merge(c(12, now + 50), c(11, now + 50)));
});
test('刪掉的不會因為另一台有舊資料而復活', () => {
  const o = add(S.fresh(), '甲', 10, now), a = op(o, 'drop', { id: o.rows[0].id }, now + 5); A.equal(S.merge(o, a).rows[0].status, 'dropped'); same(S.merge(a, o), S.merge(o, a));
});
test('確認後清掉的通知原文，不會從另一台回來', () => {
  const s = S.fresh(), o = S.stamp(s, L.ingest(s, { app: '甲銀行', title: '消費通知', body: '消費 60 元 商店:清心', at: now }, now).state, now);
  A.ok(o.rows[0].raw); const a = op(o, 'confirm', { id: o.rows[0].id, patch: {} }, now + 9); A.equal(S.merge(o, a).rows[0].raw, '');
});
test('刪掉的規則、預算、習慣不會復活', () => {
  let a = op(S.fresh(), 'rule', { word: '小館', cat: '餐飲' }, now); a = op(a, 'budget', { cat: '餐飲', amount: 3000 }, now + 1);
  let b = op(a, 'rule', { word: '小館' }, now + 5); b = op(b, 'budget', { cat: '餐飲', amount: 0 }, now + 6);
  const m = S.merge(a, b); A.deepEqual([m.rules, m.budgets], [{}, {}]); same(m, S.merge(b, a));
});
test('清除全部會傳到別台；清除之後才新增的留著', () => {
  const a = add(S.fresh(), '甲', 10, now), w = S.wipe(a, now + 5), b = add(a, '乙', 20, now + 9), m = S.merge(b, w);
  A.deepEqual(m.rows.map((r) => r.merchant), ['乙']); same(m, S.merge(w, b)); A.deepEqual(S.merge(op(a, 'rule', { word: '甲', cat: '其他' }, now + 1), w).rules, {});
});
test('時鐘慢了一天的手機，之後的修改仍然算比較新', () => {
  const o = add(S.fresh(), '甲', 10, now), a = op(S.merge(S.fresh(), o), 'confirm', { id: o.rows[0].id, patch: { cat: '購物' } }, now - 864e5); A.equal(S.merge(o, a).rows[0].cat, '購物');
});

// 隨機操作五台裝置，任何順序與分組合併都要得到同一個結果
test('順序無關：隨機三百輪', () => {
  let seed = 7; const R = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  for (let round = 0; round < 300; round++) {
    let base = S.fresh(); for (let i = 0; i < 3; i++) base = add(base, '店' + i, 10 + i, now + i);
    const D = Array.from({ length: 4 }, () => {
      let s = base;
      for (let i = 0; i < 1 + R(5); i++) {
        const t = now + 10 + R(12), live = s.rows, x = live.length ? live[R(live.length)] : null, k = R(9);
        if (k === 0) s = add(s, '新' + R(3), 1 + R(4), t);
        else if (k === 1) s = op(s, 'rule', { word: '店' + R(2), cat: R(2) ? CATS[R(5)] : '' }, t);
        else if (k === 2) s = op(s, 'budget', { cat: CATS[R(3)], amount: R(3) * 100 }, t);
        else if (k === 3) s = S.wipe(s, t);
        else if (x && k < 6) s = op(s, 'confirm', { id: x.id, patch: { cat: CATS[R(5)], amount: 1 + R(9), note: 'n' + R(3) } }, t);
        else if (x && k === 6) s = op(s, 'drop', { id: x.id }, t);
        else if (x) s = op(s, 'confirm', { id: x.id, patch: { cat: '餐飲', split: { people: [{ name: '小' + R(3), paid: !!R(2) }] } } }, t);
      }
      return s;
    });
    const [a, b, c, d] = D, all = S.merge(S.merge(S.merge(a, b), c), d);
    same(all, S.merge(d, S.merge(c, S.merge(b, a))), '倒過來'); same(all, S.merge(S.merge(a, c), S.merge(d, b)), '分組'); same(all, S.merge(all, c), '重複合併');
    same(all, S.fromDocs(S.toDocs(all)), '拆成文件再組回來'); same(S.fromDocs([...S.toDocs(a), ...S.toDocs(b)].sort((p, q) => (p[0] + p[1].rows?.length < q[0] + q[1].rows?.length ? 1 : -1))), S.merge(a, b), '舊文件混在一起');
  }
});
test('依月份分文件，太大會再切，每份都小於 256KB', () => {
  let s = S.fresh();
  s.rows = Array.from({ length: 1200 }, (_, i) => ({ id: 'r' + i, hash: 'h' + i, at: now - (i % 2) * 40 * 864e5, status: 'pending', type: 'spend', amount: 5, cur: 'TWD', merchant: '店'.repeat(30), cat: '餐飲', how: 'none', why: '', card: '', apps: ['貼上'], claim: false, note: '備'.repeat(80), raw: '原'.repeat(300), flag: '', b: 5, f: {} }));
  s = S.merge(S.normalize(s), S.fresh()); const d = S.toDocs(s); A.ok(d.size > 4); for (const [k, v] of d) { A.match(k, /^(?:meta|m-2026-1[12](?:-\d+)?)$/); A.ok(Buffer.byteLength(JSON.stringify(v)) < 262144, k); }
  same(S.fromDocs(d), s); const e = { ...s, rows: s.rows.map((r) => (r.id === 'r0' ? { ...r, note: 'x' } : r)) };
  A.ok([...S.toDocs(e)].filter(([k, v]) => S.canon(v) !== S.canon(d.get(k))).length <= 3, '改一筆不會重寫全部');
});
test('讀進來的壞資料會被整理，不會執行也不會污染', () => {
  for (const x of [null, 5, [], { rows: 'x' }, { rows: [null, {}, { id: '"><img>', status: 'done' }] }]) A.equal(S.normalize(x).rows.length, 0);
  const g = { id: 'a1', status: 'done', type: 'spend', at: now, amount: 5, merchant: '卡4311952212345678', f: { note: 1e99, __proto__x: 5, amount: 'x' }, split: { people: [{ name: {}, paid: 1 }] } };
  const s = S.normalize(JSON.parse(JSON.stringify({ rows: [g], rules: { 小館: '壞分類', 甲: '餐飲' }, learned: { 甲: { 餐飲: 'x' } }, budgets: { 餐飲: -5 }, clk: { 'bad:x': 5 } })));
  A.ok(!/9522/.test(JSON.stringify(s))); A.deepEqual(s.rules, { 甲: '餐飲' }); A.deepEqual([s.learned, s.budgets, s.clk], [{}, {}, {}]); A.equal(s.rows[0].split.people[0].paid, false); same(S.normalize(s), s, '整理兩次結果一樣');
  A.equal(S.normalize(JSON.parse('{"rules":{"__proto__":"餐飲"}}')).rules.x, undefined);
});
test('三千筆合併夠快', () => {
  const rows = Array.from({ length: 3000 }, (_, i) => ({ id: 'r' + i, hash: 'h', at: now - i * 1e6, status: 'done', type: 'spend', amount: 5, cur: 'TWD', merchant: '店', cat: '餐飲', how: '', why: '', card: '', apps: ['甲'], claim: false, note: '', raw: '', flag: '' }));
  const a = S.normalize({ rows }), b = S.normalize({ rows }), t = performance.now(); S.merge(a, b); S.toDocs(a); const d = performance.now() - t; console.log('合併加分文件 3000 筆', Math.round(d), 'ms'); A.ok(d < 3000);
});
