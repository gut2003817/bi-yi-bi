import test from 'node:test';
import A from 'node:assert/strict';
import { parse, mask } from '../core/parse.js';
import { suggest, learn, shop } from '../core/classify.js';
import * as L from '../core/ledger.js';
import { single, series, runSingle, runSeries } from '../eval/review.js';
const tw = (s) => Date.parse(s + '+08:00');
const now = tw('2026-12-24T20:00');
const msg = (body, app = '國泰世華', at = now, title = '') => ({ app, title, body, at });
const feed = (list) => list.reduce((s, m) => L.ingest(s, m, now).state, L.empty());

test('多個數字時選付款金額，不選餘額、回饋、卡號', () => {
  const p = parse(msg('末四碼 5566 消費 1,234 元，可用額度 88,000 元，回饋 12 元，累計 9,999 元'));
  A.equal(p.amount, 1234); A.equal(p.card, '5566');
});
test('驗證碼、失敗、帳單、廣告、聊天都不記', () => {
  for (const [b, app, title] of [['驗證碼 123456 消費 500 元'], ['交易失敗 NT$50'], ['本期帳單應繳 500 元'], ['刷卡滿 500 元抽獎'], ['我付款 300 元了', 'LINE', '小明'], ['', 'x']]) A.equal(parse(msg(b, app, now, title || '')).ok, false, b);
  A.equal(parse(msg('LINE Pay 付款 NT$ 18 付款完成。商店名稱: 統一超商', 'LINE', now, 'LINE錢包')).amount, 18);
});
test('長數字遮住，金額不受影響', () => {
  A.equal(mask('卡號 4311-9522-1234-5678 消費 1,234,567 元'), '卡號 ****5678 消費 1,234,567 元');
});
test('時間：民國年、跨年、不合理的日期', () => {
  A.equal(parse(msg('115/12/24 08:30 消費 50 元')).at, tw('2026-12-24T08:30'));
  const ny = tw('2027-01-01T00:05');
  A.equal(parse(msg('12/31 23:59 消費 50 元', 'x', ny)).at, tw('2026-12-31T23:59'));
  A.equal(parse(msg('2026/02/31 10:00 消費 50 元')).at, now);
});
test('錢包交易直接給欄位', () => {
  const p = parse({ app: '錢包', amount: 'NT$120.00', merchant: '路易莎', card: '國泰 CUBE', at: now });
  A.deepEqual([p.amount, p.cur, p.merchant], [120, 'TWD', '路易莎']);
});
test('怪輸入不當機', () => {
  for (const b of [null, undefined, 5, {}, 'NT$', '消費'.repeat(5000), '9'.repeat(900) + '元 消費', '$'.repeat(900)]) { const t = Date.now(); parse({ body: b, at: now }); A.ok(Date.now() - t < 200); }
});
test('行動支付加銀行通知併成一筆，店名取較清楚的', () => {
  const s = feed([msg('LINE Pay 付款 NT$ 85 付款完成。 商店名稱: 八方雲集', 'LINE', now, 'LINE錢包'), msg('末四碼1234消費 85 元，商店:連加*八方雲集-公館店', '國泰世華', now + 40000)]);
  A.equal(s.rows.length, 1); A.deepEqual(s.rows[0].apps, ['LINE', '國泰世華']); A.equal(s.rows[0].card, '1234');
});
test('同 App 兩筆同金額都保留，完全相同的重送只算一次', () => {
  const s = feed([msg('消費 60 元 商店:清心'), msg('消費 60 元 商店:清心', '國泰世華', now + 4 * 6e4), msg('消費 60 元 商店:清心')]);
  A.equal(s.rows.length, 2);
});
test('不同店同金額不併，但會提醒', () => {
  const s = feed([msg('消費 100 元 商店:清心'), msg('消費 100 元 商店:高鐵', '玉山')]);
  A.equal(s.rows.length, 2); A.match(s.rows[0].flag, /可能重複/);
});
test('確認一次就記住；改分類立刻生效；連鎖分店共用', () => {
  let s = feed([msg('消費 60 元 商店:阿義小館')]);
  s = L.confirm(s, s.rows[0].id, { cat: '其他' }).state;
  A.equal(s.rows[0].raw, '');
  A.deepEqual(suggest('阿義小館-公館店', s.learned).cat, '其他');
  A.equal(suggest('阿義小館', learn(learn(s.learned, '阿義小館', '其他'), '阿義小館', '餐飲')).cat, '餐飲');
});
test('店名惡意鍵不會污染物件', () => {
  const l = learn({}, '__proto__', '餐飲'); A.equal({}.餐飲, undefined); A.deepEqual(l, {});
  A.equal(suggest('constructor', {}).how !== 'mine', true);
});
test('統計：退款扣回、代墊與轉帳不算、外幣分開', () => {
  const r = (o) => ({ status: 'done', type: 'spend', amount: 100, cur: 'TWD', cat: '餐飲', at: now, claim: false, ...o });
  const x = L.summary([r({}), r({ type: 'refund', amount: 30 }), r({ claim: true }), r({ type: 'transfer' }), r({ cur: 'JPY', amount: 900 }), r({ status: 'pending' }), r({ at: now - 40 * 864e5 })], 2026, 11);
  A.equal(x.total, 70); A.equal(x.claim, 100); A.deepEqual(x.foreign, { JPY: 900 });
});
test('不能沒金額或沒分類就確認；略過與復原', () => {
  let s = feed([msg('您已完成付款，商店:阿明')]);
  A.equal(s.rows[0].amount, 0); const id = s.rows[0].id;
  A.ok(L.confirm(s, id, { cat: '餐飲' }).error);
  const before = s.rows[0]; s = L.apply(s, 'drop', { id }, now).state; A.equal(s.rows[0].status, 'dropped');
  s = L.apply(s, 'undo', { row: before }, now).state; A.equal(s.rows[0].status, 'pending');
  A.ok(L.apply(s, 'rm -rf', {}, now).error);
});
test('匯出防公式注入', () => A.match(L.tsv([{ at: now, type: 'spend', merchant: '=1+1', cat: '餐飲', cur: 'TWD', amount: 5, claim: true, note: 'a\tb' }]), /\t'=1\+1\t.*\t是\ta b$/));
test('店名正規化', () => { A.equal(shop('連加*全家便利商店-台科店'), '全家便利商店'); A.equal(shop('7-ELEVEN'), '7-eleven'); A.equal(shop('統一超商－天鑫'), '統一超商'); });

// 以下是審查後補的測試。60 則找錯用的通知在 eval/review.js，這裡讓它們以後不會退步
test('審查集的每一則都維持通過', () => {
  for (const c of single) A.equal(runSingle(c).ok, true, c[0]);
  for (const c of series) A.equal(runSeries(c).ok, true, c[0]);
});
test('不管執行環境在哪個時區，時間都照台灣算', () => {
  const old = process.env.TZ;
  for (const z of ['America/New_York', 'UTC', 'Asia/Taipei']) { process.env.TZ = z; A.equal(parse(msg('12/24 19:05 消費 50 元')).at, tw('2026-12-24T19:05'), z); }
  if (old === undefined) delete process.env.TZ; else process.env.TZ = old;
});
test('比收到通知還晚的時間不採用；上午 12 點是半夜', () => {
  A.equal(parse(msg('12/24 23:00 消費 50 元')).at, now);
  A.equal(parse(msg('12/24 上午 12:30 消費 50 元')).at, tw('2026-12-24T00:30'));
});
test('沒看過的幣別照記，但會請使用者再看', () => A.equal(parse(msg('海外消費 KWD 12.50')).sure, false));
test('銀行用 LINE 官方帳號通知，也能和 LINE Pay 併成一筆', () => {
  const s = feed([msg('LINE Pay 付款 NT$ 85 付款完成。 商店名稱: 八方雲集', 'LINE', now, 'LINE錢包'), msg('末四碼1234消費 NT$85，商店:八方雲集', 'LINE', now + 4e4, '國泰世華銀行')]);
  A.equal(s.rows.length, 1); A.deepEqual(s.rows[0].apps, ['LINE', '國泰世華銀行']);
});
test('待確認滿了就停收，並留下原因', () => {
  let s = L.empty(); s.rows = Array.from({ length: L.MAX_PENDING }, (_, i) => ({ id: 'x' + i, hash: 'x' + i, status: 'pending', apps: ['假'], at: now, amount: 1, cur: 'TWD', type: 'spend', merchant: '', card: '' }));
  const r = L.ingest(s, msg('消費 60 元 商店:清心'), now); A.equal(r.result, 'full'); A.equal(r.state.rows.length, L.MAX_PENDING); A.match(r.state.skipped[0].why, /滿/);
});
test('讀不懂的金額要擋下，不能沿用舊的', () => {
  const s = feed([msg('消費 60 元 商店:清心')]); A.ok(L.confirm(s, s.rows[0].id, { cat: '餐飲', amount: NaN }).error);
});
test('復原會退回那次學到的習慣，之後又改過就不動', () => {
  const s0 = feed([msg('消費 60 元 商店:阿義小館')]), r = s0.rows[0];
  const s1 = L.confirm(s0, r.id, { cat: '其他' }).state, habit = { name: r.merchant, cat: '其他', before: null };
  const back = L.apply(s1, 'undo', { row: r, habit }, now).state;
  A.deepEqual(back.learned, {}); A.equal(back.rows[0].status, 'pending');
  const s2 = { ...s1, learned: learn(s1.learned, '阿義小館', '餐飲') };
  A.deepEqual(L.apply(s2, 'undo', { row: r, habit }, now).state.learned, s2.learned);
});
test('匯出時店名像日期或有前導零要保持文字', () => {
  const x = L.tsv([{ at: now, type: 'spend', merchant: '1-2', cat: '餐飲', cur: 'TWD', amount: 5, note: '0012' }]); A.match(x, /\t'1-2\t/); A.match(x, /\t'0012$/);
});
test('ReDoS：各種重複字元都要很快算完', () => {
  for (const u of ['1', '9,', '1.', '1-', '1 ', '$', '於', '於 ', '商店:', '「', '如需', '請勿', 'A', '消費 1', '取消', '本次消費，', '12/24 ']) for (const tail of ['', '元消費', '\n商店:']) {
    const t = performance.now(); L.ingest(L.empty(), msg(u.repeat(4000) + tail), now); const d = performance.now() - t; A.ok(d < 250, `${u} ${d}`);
  }
});

// 天天用的功能
const have = (o = {}) => ({ id: 'a' + Math.random().toString(36).slice(2), hash: 'h', at: now, status: 'done', type: 'spend', amount: 100, cur: 'TWD', merchant: '小館', cat: '餐飲', how: '', why: '', card: '', apps: ['手動'], claim: false, note: '', raw: '', flag: '', ...o });
test('分帳：零頭算自己的，台幣沒有小數，外幣到分', () => {
  const p = (n) => ({ people: Array.from({ length: n }, () => ({ name: '', paid: false })) });
  A.deepEqual(L.shares(have({ split: p(2) })), { each: 33, mine: 34 }); A.deepEqual(L.shares(have({ cur: 'USD', amount: 10, split: p(2) })), { each: 3.33, mine: 3.34 });
  A.deepEqual(L.shares(have({ type: 'refund', split: p(2) })), { each: 0, mine: 100 }); A.deepEqual(L.shares(have({ amount: 1, split: p(3) })), { each: 0, mine: 1 }); A.equal(L.tidySplit({ people: [] }), null);
});
test('分帳：可以填每個人的錢，沒填的平分剩下的；填超過會擋', () => {
  const p = (...x) => ({ people: x.map((amount) => ({ name: '', paid: false, ...(amount === null ? {} : { amount }) })) });
  const x = have({ amount: 900, split: p(400, null) }); A.deepEqual(L.portions(x), [400, 250]); A.equal(L.cost(x), 250); A.equal(L.splitSay(x), '朋友一共 650，我出 250');
  const all = have({ amount: 900, split: p(500, 400) }); A.equal(L.cost(all), 0); A.equal(L.splitOver(all), false); A.deepEqual(L.portions(have({ amount: 900, split: p(0, null) })), [0, 450]);
  const usd = have({ cur: 'USD', amount: 10.1, split: p(3.33, null) }); A.deepEqual(L.portions(usd), [3.33, 3.38]); A.equal(L.cost(usd), 3.39);
  const s = { ...L.empty(), rows: [have({ id: 'x', amount: 300 })] }; A.match(L.confirm(s, 'x', { split: p(200, 101) }).error, /比這筆還多/); A.equal(L.confirm(s, 'x', { split: p(200, 100) }).error, undefined);
  // 之後金額被帳單改小，統計也不能變成負的
  A.equal(L.cost(have({ amount: 100, split: p(200) })), 0);
  A.deepEqual(L.tidySplit({ people: [{ name: '甲', amount: -1, paid: false, back: 5 }, { name: '乙', amount: '5', paid: true, back: 5 }, { name: '丙', amount: null }] }), { people: [{ name: '甲', paid: false }, { name: '乙', paid: true, back: 5 }, { name: '丙', paid: false }] });
});
test('誰欠我：同一人加總、還了就扣掉、待確認和刪掉的不算', () => {
  const w = (...x) => ({ people: x.map(([name, paid]) => ({ name, paid: !!paid })) });
  let s = { ...L.empty(), rows: [have({ id: 'x', amount: 300, split: w(['小安'], ['阿哲']) }), have({ amount: 100, split: w(['小安']) }), have({ status: 'pending', split: w(['小安']) }), have({ status: 'dropped', split: w(['小安']) })] };
  A.deepEqual(L.owed(s.rows).map((o) => [o.name, o.total]), [['小安', 150], ['阿哲', 100]]);
  s = L.apply(s, 'paid', { id: 'x', i: 0, on: true }, now).state; A.equal(L.owed(s.rows).find((o) => o.name === '小安').total, 50); A.ok(L.apply(s, 'paid', { id: 'x', i: 9 }, now).error);
});
test('復原會把後來加的分帳拿掉', () => {
  const r = have({ id: 'x' }), s = { ...L.empty(), rows: [r] }, a = L.confirm(s, 'x', { split: { people: [{ name: '甲' }] } }).state;
  A.equal(L.owed(a.rows).length, 1); A.equal(L.owed(L.apply(a, 'undo', { row: r }, now).state.rows).length, 0);
});
test('自己的規則：說得出原因、比較長的優先、贏過內建、輸給確認過的店', () => {
  const rules = { 小館: '娛樂訂閱', 阿義小館: '學習' };
  A.equal(suggest('阿義小館', {}, rules).cat, '學習'); A.match(suggest('大小館', {}, rules).why, /你的規則.*小館/); A.equal(suggest('路易莎', {}, { 路易莎: '學習' }).cat, '學習');
  A.equal(suggest('阿義小館', { 阿義小館: { 餐飲: 1 } }, rules).cat, '餐飲'); A.match(suggest('路易莎', {}, {}).why, /內建規則.*路易莎/);
});
test('加規則會更新待確認，也讓衝突的舊習慣讓位；刪掉就退回', () => {
  let s = feed([msg('消費 60 元 商店:路易莎'), msg('消費 70 元 商店:路易莎', '玉山', now - 9e6)]); s.learned = { 路易莎: { 購物: 2 }, 路易莎台大: { 學習: 1 } };
  const r = L.apply(s, 'rule', { word: '路易莎', cat: '學習' }, now); A.equal(r.dropped, 1); A.deepEqual(r.state.rows.map((x) => x.cat), ['咖啡飲料', '咖啡飲料'], '使用者改過習慣前就存在的分類和目前猜的不同，所以不動');
  let t = feed([msg('消費 60 元 商店:路易莎')]); t = L.apply(t, 'rule', { word: ' 路易莎 ', cat: '學習' }, now).state; A.equal(t.rows[0].cat, '學習'); t = L.apply(t, 'rule', { word: '路易莎', cat: '' }, now).state; A.equal(t.rows[0].cat, '咖啡飲料');
  A.ok(L.apply(s, 'rule', { word: '', cat: '學習' }, now).error); A.ok(L.apply(s, 'rule', { word: 'x', cat: '亂填' }, now).error); A.deepEqual(L.apply(s, 'rule', { word: '__proto__', cat: '學習' }, now).state.rules, {});
});
test('改了一筆的分類，同一家店其他待確認的跟著改；自己在試算表改過的不動', () => {
  let s = feed([msg('消費 60 元 商店:阿義小館'), msg('消費 70 元 商店:阿義小館', '玉山', now - 9e6), msg('消費 80 元 商店:阿義小館', '中信', now - 2e7)]);
  s = { ...s, rows: s.rows.map((r, i) => (i === 0 ? { ...r, cat: '購物' } : r)) }; s = L.confirm(s, s.rows[2].id, { cat: '學習' }).state; A.deepEqual(s.rows.map((r) => r.cat), ['購物', '學習', '學習']);
});
test('規則匯出再匯入一樣；檔案裡不含帳目；壞檔擋下', () => {
  let s = L.confirm({ ...L.empty(), rows: [have({ id: 'x', status: 'pending', merchant: '阿義小館', note: '秘密' })] }, 'x', { cat: '餐飲' }).state; s = L.setRule(s, '健身', '醫療').state;
  const t = L.exportLearned(s); A.ok(!/秘密|100/.test(t)); const b = L.apply(L.empty(), 'learned', { data: JSON.parse(t) }, now); A.deepEqual([b.state.rules, b.state.learned, b.n], [s.rules, s.learned, 2]);
  for (const d of [null, {}, { app: 'beep-rules' }, { app: 'beep-rules', rules: { a: '不存在' }, learned: { b: { 不存在: 3 } } }]) A.ok(L.apply(L.empty(), 'learned', { data: d }, now).error);
});
test('預算：只收現有分類和合理數字，填 0 是拿掉', () => {
  const s = L.apply(L.empty(), 'budget', { cat: '餐飲', amount: 3000 }, now).state; A.deepEqual(s.budgets, { 餐飲: 3000 }); A.deepEqual(L.apply(s, 'budget', { cat: '餐飲', amount: 0 }, now).state.budgets, {});
  for (const a of [{ cat: 'x', amount: 1 }, { cat: '餐飲', amount: -1 }, { cat: '餐飲', amount: NaN }]) A.ok(L.apply(s, 'budget', a, now).error);
});
test('CSV：防公式、引號與逗號、中文開頭標記、自己負擔的金額', () => {
  const x = L.csv([have({ merchant: '=HYPERLINK("http://x","a")', note: '甲,乙\n丙', split: { people: [{ name: '+小安', paid: false }] } }), have({ merchant: '@cmd', note: '-1+1', claim: true })]);
  const [h, a, b] = x.split('\r\n'); A.equal(h[0], '\ufeff'); A.match(a, /"'=HYPERLINK\(""http:\/\/x"",""a""\)"/); A.match(a, /,100,50,,'\+小安 50 未還,"甲,乙 丙",,$/); A.match(b, /'@cmd.*,100,0,是,,'-1\+1,,$/);
});

test('App 的測試通知：進待記錄，但不猜分類、不說重複、記了也不學', () => {
  const t = Date.UTC(2026, 11, 30, 12), msg = (at) => ({ app: '嗶一筆', title: '消費通知', body: '消費 NT$1，商店:嗶一筆測試', at });
  const { apply } = L, assert = A; let s = apply(L.empty(), 'ingest', { msg: msg(t) }, t).state;
  s = apply(s, 'confirm', { id: s.rows[0].id, patch: { cat: '醫療' } }, t).state;
  assert.deepEqual(s.learned, {});
  s = apply(s, 'ingest', { msg: msg(t + 6e4) }, t + 6e4).state;
  assert.equal(s.rows[0].cat, ''); assert.equal(s.rows[0].flag, '這是測試，按略過就好');
});
