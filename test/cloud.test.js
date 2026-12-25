// 用假的雲端跑真的 web/cloud.js。真正的 Claude 雲端沒有在這裡測到。
import test from 'node:test';
import A from 'node:assert/strict';
import { cloudSync } from '../web/cloud.js';
import * as S from '../core/sync.js';
import * as L from '../core/ledger.js';
import { fakeCloud, tick } from './fake-cloud.js';
const NOW = Date.parse('2026-12-24T20:00+08:00');
let t = NOW;
function device(cloud, o = {}) {
  const d = { state: o.state || S.fresh(), said: [] };
  d.sync = cloudSync({ claude: cloud.view(o), get: () => d.state, take: (x) => { d.state = S.merge(d.state, x); }, status: (s, w) => d.said.push(w ? `${s}:${w}` : s), wait: 5, retry: [5, 10], slow: 60 });
  if (cloud.names.length) cloud.names.at(-1).state = d;
  d.do = (op, a) => { const r = L.apply(d.state, op, a, ++t); A.equal(r.error, undefined); d.state = S.stamp(d.state, r.state, t); d.sync.later(); };
  d.add = (m, amount) => d.do('add', { patch: { merchant: m, amount } });
  return d;
}
const names = (d) => d.state.rows.filter((r) => r.status !== 'dropped').map((r) => r.merchant).sort();
const calm = (d) => S.canon({ ...d.state, hi: 0, skipped: [] });

test('沒有雲端、被拒絕、沒登入：都只留本機，不出錯', async () => {
  for (const o of [{ none: true }, { db: null }, { id: null }, { useFails: true }]) { const d = device(fakeCloud(), o); await d.sync.start(); d.add('甲', 1); await tick(30); A.equal(d.said.at(-1), 'none'); A.equal(names(d).length, 1); }
});
test('雲端還沒回答之前不寫，舊資料不會被空帳本蓋掉', async () => {
  const c = fakeCloud(); const a = device(c); await a.sync.start(); a.add('甲', 1); await tick(60);
  const b = device(c, { delay: 80, cacheFirst: true }); b.sync.start(); await tick(40); b.add('乙', 2); await tick(30); A.equal(c.writes.filter((w) => w.by === b).length, 0); const before = c.writes.length; A.equal(before, c.writes.length);
  await tick(150); A.deepEqual(names(b), ['乙', '甲']); A.deepEqual(names(a), ['乙', '甲']); A.equal(calm(a), calm(b));
});
test('兩台同時改同一個月，最後一致，而且會停下來不再寫', async () => {
  const c = fakeCloud({ lag: 8 }), a = device(c), b = device(c); await a.sync.start(); await b.sync.start(); await tick(40);
  for (let i = 0; i < 6; i++) { a.add('甲' + i, i + 1); b.add('乙' + i, i + 1); await tick(i % 3 ? 3 : 14); }
  a.do('rule', { word: '甲', cat: '學習' }); b.do('budget', { cat: '餐飲', amount: 500 }); b.do('drop', { id: b.state.rows.find((r) => r.merchant === '乙0').id });
  await tick(500); A.equal(names(a).length, 11); A.equal(calm(a), calm(b)); A.deepEqual([a.state.budgets, b.state.rules], [{ 餐飲: 500 }, { 甲: '學習' }]);
  const n = c.writes.length; await tick(150); A.equal(c.writes.length, n, '沒有變動就不該再寫'); A.equal(c.overlap, 0, '一份文件一次只能有一個寫入'); A.equal(S.canon({ ...S.fromDocs(c.docs), hi: 0, skipped: [] }), calm(a));
});
test('一台清除全部，離線的另一台回來後也跟著清，之後新增的留著', async () => {
  const c = fakeCloud(), a = device(c), b = device(c); await a.sync.start(); await b.sync.start(); a.add('甲', 1); await tick(80); A.deepEqual(names(b), ['甲']);
  c.offline(b, true); a.state = S.wipe(a.state, ++t); a.sync.later(); await tick(60); A.deepEqual([...c.docs.keys()], ['meta']);
  c.offline(b, false); b.add('乙', 2); await tick(120); A.deepEqual(names(b), ['乙']); A.deepEqual(names(a), ['乙']); A.ok(!JSON.stringify([...c.docs]).includes('甲'));
});
test('寫入暫時失敗會重試；空間滿、不能寫、被中斷都說明，本機照用', async () => {
  const run = async (code, times) => { const c = fakeCloud(), d = device(c); await d.sync.start(); await tick(20); c.fail(code, times); d.add('甲', 1); await tick(150); return [d.said.at(-1), c.docs.size, names(d).length]; };
  A.deepEqual((await run('unavailable', 1)).slice(0, 2), ['on', 2]);
  A.match((await run('quota_exceeded', 99))[0], /^stuck:.*滿/); A.match((await run('invalid_argument', 99))[0], /^off:.*不能寫/); A.match((await run('revoked', 99))[0], /^off:.*中斷/); A.equal((await run('revoked', 99))[2], 1);
});
test('太久沒回應會說還沒讀到；較新版本寫的資料不去動', async () => {
  const c = fakeCloud(), d = device(c, { delay: 200 }); d.sync.start(); await tick(100); A.match(d.said.at(-1), /還沒讀到/); await tick(200); A.equal(d.said.at(-1), 'on');
  const n = fakeCloud(); n.docs.set('meta', { v: 9 }); const e = device(n); await e.sync.start(); await tick(20); e.add('甲', 1); await tick(40); A.match(e.said.at(-1), /較新版本/); A.equal(n.writes.length, 0);
});
