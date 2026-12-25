// 用假的 Apps Script 環境執行建置後的 Code.gs。真正的 Google 環境沒有在這裡測到。
import test from 'node:test';
import A from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
import '../scripts/build.js';
const code = fs.readFileSync(new URL('../dist/setup/Code.txt', import.meta.url), 'utf8');
// 模仿試算表的自動轉換：單引號開頭照原樣存，其他像公式、日期、數字的字串都會被改掉
function typed(y) {
  if (typeof y !== 'string') return y;
  if (y[0] === "'") return y.slice(1);
  if (y[0] === '=') return '#ERROR!';
  if (/^\d{1,2}[-/]\d{1,2}$/.test(y)) return new Date(2026, 0, 2);
  return y !== '' && !Number.isNaN(Number(y)) ? Number(y) : y;
}
function world() {
  const sheets = {}, props = {}; let who = 'me@x', log = '';
  const sheet = () => { const d = []; let max = 1000; const s = { d, setFrozenRows() {}, getMaxRows: () => max, insertRowsAfter(_, n) { max += n; }, getLastRow: () => { let n = d.length; while (n && d[n - 1].every((x) => x === '' || x === undefined)) n--; return n; }, getRange: (r, c, h = 1, w = 1) => { A.ok(r + h - 1 <= max, '超出工作表範圍'); return { setValues(v) { A.equal(v.length, h); v.forEach((x, i) => { A.equal(x.length, w); while (d.length < r + i) d.push([]); x.forEach((y, j) => { d[r - 1 + i][c - 1 + j] = typed(y); }); }); }, getValues: () => d.slice(r - 1, r - 1 + h).map((x) => Array.from({ length: w }, (_, j) => (x[c - 1 + j] === undefined ? '' : x[c - 1 + j]))) }; } }; return s; };
  const ss = { getId: () => 'id', getSheetByName: (n) => sheets[n] || null, insertSheet: (n) => (sheets[n] = sheet()) };
  let locks = 0;
  const ctx = vm.createContext({ console: { log: (x) => { log += x; } }, SpreadsheetApp: { flush() { A.equal(locks, 1, '要在放開鎖之前寫完'); }, getActiveSpreadsheet: () => ss, openById: () => ss }, PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => (k in props ? props[k] : null), setProperty: (k, v) => { props[k] = v; }, deleteProperty: (k) => { delete props[k]; } }) }, Utilities: { getUuid: () => 'abcd-1234-' + Math.random().toString(16).slice(2) }, LockService: { getScriptLock: () => ({ waitLock() { locks++; }, releaseLock() { locks--; } }) }, ContentService: { MimeType: { JSON: 1 }, createTextOutput: (t) => ({ t, setMimeType() { return this; } }) }, HtmlService: { createHtmlOutputFromFile: () => ({ setTitle() { return this; }, addMetaTag() { return this; }, html: true }) }, Session: { getActiveUser: () => ({ getEmail: () => who }), getEffectiveUser: () => ({ getEmail: () => 'me@x' }) } });
  vm.runInContext(code, ctx); ctx.setup();
  return { ctx, sheets, props, as: (w) => { who = w; }, locks: () => locks, post: (o) => JSON.parse(ctx.doPost({ postData: { contents: typeof o === 'string' ? o : JSON.stringify(o) } }).t) };
}
const pay = { app: '國泰世華', title: '消費通知', body: '末四碼1234消費 85 元，商店:=HYPERLINK小館' };
test('金鑰錯誤、壞資料都不寫入', () => {
  const w = world();
  for (const x of ['{', 'null', '[]', { ...pay }, { ...pay, key: 'x' }, { ...pay, key: 5 }]) A.equal(w.post(x).ok, false);
  A.equal(w.sheets['帳本'].d.length, 1); A.equal(w.post({ key: w.props.KEY, test: true }).ok, true);
});
test('收通知 → 載入 → 確認 → 記住習慣，鎖都有放開', () => {
  const w = world();
  A.deepEqual(w.post({ ...pay, key: w.props.KEY }), { ok: true, result: 'added' });
  A.equal(w.post({ ...pay, key: w.props.KEY }).result, 'repeat');
  let s = w.ctx.api('load', {}); A.equal(s.rows.length, 1); A.equal(s.rows[0].merchant, '=HYPERLINK小館');
  s = w.ctx.api('confirm', { id: s.rows[0].id, patch: { cat: '餐飲' } });
  A.equal(s.rows[0].status, 'done'); s = w.ctx.api('load', {}); A.equal(s.rows[0].status, 'done'); A.equal(s.rows[0].raw, '');
  A.equal(Object.keys(s.learned).length, 1); A.ok(!JSON.stringify(w.sheets).includes('消費 85')); A.equal(w.locks(), 0);
});
test('不是主人就看不到也改不了', () => {
  const w = world(); w.as('');
  A.equal(w.ctx.doGet().html, undefined); A.throws(() => w.ctx.api('load', {})); w.as('other@x'); A.throws(() => w.ctx.api('drop', {}));
  w.as('me@x'); A.equal(w.ctx.doGet().html, true);
});
test('收通知的回應不含任何帳目', () => { const w = world(); A.deepEqual(Object.keys(w.post({ ...pay, key: w.props.KEY })).sort(), ['ok', 'result']); });
test('使用者自己重新排序試算表後，修改仍寫到正確的列', () => {
  const w = world(); for (let i = 1; i < 4; i++) w.post({ app: 'A' + i, body: `消費 ${i * 10} 元 商店:店${i}`, key: w.props.KEY });
  w.sheets['帳本'].d.splice(1, 3, ...w.sheets['帳本'].d.slice(1).reverse());
  const s = w.ctx.api('load', {}), r = s.rows.find((x) => x.amount === 20); w.ctx.api('confirm', { id: r.id, patch: { cat: '其他', note: 'ok' } });
  const z = w.ctx.api('load', {}); A.equal(z.rows.find((x) => x.amount === 20).note, 'ok'); A.equal(z.rows.filter((x) => x.status === 'done').length, 1); A.equal(z.rows.length, 3);
});

test('店名像日期、卡號有前導零、公式，存進去再讀出來都不變', () => {
  const w = world();
  for (const [m, c] of [['1-2', '0012'], ['=1+1', '0000'], ['0050', '1234']]) w.post({ app: '甲銀行', title: '消費通知', body: `末四碼${c}消費 NT$90，商店:店`, key: w.props.KEY }), w.ctx.api('confirm', { id: w.ctx.api('load').rows.find((r) => r.status === 'pending').id, patch: { merchant: m, cat: '餐飲', note: '007' } });
  const s = w.ctx.api('load'); A.deepEqual(s.rows.map((r) => [r.merchant, r.card, r.note]), [['1-2', '0012', '007'], ['=1+1', '0000', '007'], ['0050', '1234', '007']]);
  A.ok(Object.keys(s.learned).every((k) => ['1-2', '=1+1', '0050'].includes(k)));
});
test('超過一千列還能繼續記', () => {
  const w = world(), d = w.sheets['帳本'].d;
  for (let i = 0; i < 999; i++) d.push(['r' + i, new Date(), 'done', 'spend', 1, 'TWD', 'a', '其他', '', '甲', false, '', '', '', '{}']);
  A.equal(w.post({ ...pay, key: w.props.KEY }).result, 'added'); A.equal(w.ctx.api('load').rows.length, 1000);
});
test('試算表被手動改壞：讀得出來、標成待確認、通知照收', () => {
  const w = world(); for (let i = 1; i < 4; i++) w.post({ app: 'A' + i, body: `消費 ${i * 10} 元 商店:店${i}`, key: w.props.KEY });
  const d = w.sheets['帳本'].d; d[1][1] = '亂打'; d[1][2] = new Date(); d[2][14] = 'null'; d[3][4] = '1,234 元'; w.sheets['習慣'].d.push(['店', 'null'], ['乙', '[1]'], ['丙', '{"餐飲":"x"}'], ['丁', '{"餐飲":2}']);
  const s = w.ctx.api('load'); A.equal(s.rows.length, 3); A.match(s.rows[0].flag, /改過/); A.equal(s.rows[2].amount, 1234); A.deepEqual(Object.keys(s.learned), ['丁']);
  A.doesNotThrow(() => structuredClone(s)); A.equal(w.post({ ...pay, key: w.props.KEY }).result, 'added');
  d[0].splice(2, 0, '我加的'); const r = w.post({ ...pay, body: '消費 5 元', key: w.props.KEY }); A.equal(r.ok, false); A.equal(w.locks(), 0);
});
test('編輯途中那一列被刪掉，不能寫到標題列', () => {
  const w = world(); w.post({ ...pay, key: w.props.KEY }); const L = w.sheets['帳本'], id = L.d[1][0], real = w.ctx.apply;
  w.ctx.apply = (...a) => { const r = real(...a); L.d.splice(1, 1); return r; };
  A.throws(() => w.ctx.api('confirm', { id, patch: { cat: '餐飲' } }), /刪掉/); A.equal(L.d[0][0], 'id');
});
test('復原會清掉試算表裡的習慣，不留舊資料', () => {
  const w = world(); w.post({ ...pay, key: w.props.KEY }); const r = w.ctx.api('load').rows[0];
  A.equal(Object.keys(w.ctx.api('confirm', { id: r.id, patch: { cat: '餐飲' } }).learned).length, 1);
  w.ctx.api('undo', { row: r, habit: { name: r.merchant, cat: '餐飲', before: null } }); A.deepEqual(Object.keys(w.ctx.api('load').learned), []);
});
test('換金鑰後舊的立刻失效；驗證碼不留下內文', () => {
  const w = world(), old = w.props.KEY; w.ctx.resetKey(); A.equal(w.post({ ...pay, key: old }).ok, false);
  w.post({ app: '甲銀行', title: '安全通知', body: '您的驗證碼為 482913', key: w.props.KEY }); A.ok(!JSON.stringify([w.sheets, w.props]).includes('482913'));
});

// 舊試算表相容：這裡的列是照 0.1 版存出來的樣子手寫的，沒有「設定」工作表，內部欄沒有分帳
const OLD = (w) => {
  w.sheets['帳本'].d.push(['old1', new Date(Date.now() - 864e5), 'done', 'spend', 85, 'TWD', '阿義小館', '餐飲', '1234', 'LINE、國泰世華', false, '備註', '', '', '{"hash":"h1","how":"mine","why":"你上次這樣歸"}', '我自己加的欄位'], ['old2', new Date(), 'pending', 'spend', 60, 'TWD', '清心', '咖啡飲料', '', '玉山', false, '', '', '原文', '{"hash":"h2","how":"known","why":"常見店家"}']);
  w.sheets['習慣'].d.push(['阿義小館', '{"餐飲":3}']); return w;
};
test('舊試算表：新程式讀得到、改得動、不加欄位、右邊自己加的欄位還在', () => {
  const w = OLD(world()), head = w.sheets['帳本'].d[0].join(); let s = w.ctx.api('load');
  A.deepEqual(s.rows.map((r) => [r.id, r.amount, r.status]), [['old1', 85, 'done'], ['old2', 60, 'pending']]); A.deepEqual(structuredClone([s.budgets, s.rules, s.ignore]), [{}, {}, {}]); A.equal(w.sheets['設定'], undefined, '只讀的時候不該動到試算表');
  s = w.ctx.api('confirm', { id: 'old1', patch: { split: { people: [{ name: '小安', paid: false }] } } }); s = w.ctx.api('paid', { id: 'old1', i: 0, on: true }); A.equal(w.ctx.api('load').rows[0].split.people[0].paid, true);
  A.equal(w.sheets['帳本'].d[0].join(), head); A.equal(w.sheets['帳本'].d[0].length, 15); A.equal(w.sheets['帳本'].d[1][15], '我自己加的欄位'); A.equal(w.sheets['帳本'].d[1][6], '阿義小館');
  A.equal(w.post({ ...pay, key: w.props.KEY }).result, 'added'); A.equal(w.ctx.api('load').rows.length, 3);
});
test('新版存的列，0.1 版的讀法也讀得懂', () => {
  const w = world(); w.ctx.api('add', { patch: { amount: 90, merchant: '火鍋' } }); const id = w.ctx.api('load').rows[0].id; w.ctx.api('confirm', { id, patch: { cat: '餐飲', split: { people: [{ name: '甲' }] } } });
  const v = w.sheets['帳本'].d[1], x = JSON.parse(v[14]); A.equal(v.length, 15); A.deepEqual([v[2], v[3], v[4], v[7], typeof x.hash, typeof x.how, typeof x.why], ['done', 'spend', 90, '餐飲', 'string', 'string', 'string']);
});
test('預算和規則存在另一張工作表；改壞了不影響帳本', () => {
  const w = OLD(world()); w.ctx.api('budget', { cat: '餐飲', amount: 3000 }); w.ctx.api('rule', { word: '清心', cat: '學習' }); w.ctx.api('ignore', { name: 'Netflix', on: true });
  let s = w.ctx.api('load'); A.deepEqual(structuredClone([s.budgets, s.rules, s.ignore]), [{ 餐飲: 3000 }, { 清心: '學習' }, { netflix: true }]); A.equal(s.rows[1].cat, '學習', '待確認的跟著新規則走'); A.equal(w.locks(), 0);
  w.sheets['設定'].d[1][1] = '{壞'; w.sheets['設定'].d[2][1] = '{"甲":"不存在的分類"}'; s = w.ctx.api('load'); A.deepEqual(structuredClone([s.budgets, s.rules]), [{}, {}]); A.equal(s.rows.length, 2);
});
test('貼上多則、對帳補進，在試算表版也能用，並回報每則結果', () => {
  const w = world(), r = w.ctx.api('paste', { text: '玉山銀行 末四碼1234消費 85 元，商店:甲店\n您的驗證碼為 482913' }); A.deepEqual(structuredClone(r.info.log.map((x) => x.result)), ['added', 'skipped']); A.ok(!JSON.stringify([w.sheets, w.props]).includes('482913'));
  const n = w.ctx.api('lines', { lines: [{ id: 'b1-1', at: Date.now() - 864e5, desc: '=1+1', amount: 50 }] }); A.equal(n.info.n, 1); A.equal(w.sheets['帳本'].d[2][6], '=1+1'); A.equal(w.ctx.api('load').rows.find((x) => x.id === 'b1-1').noTime, true);
});
