// 發票內容全是虛構的。欄位順序照兩份公開資料寫，新舊兩種都要能讀
import test from 'node:test';
import A from 'node:assert/strict';
import { readInvoices, kindOf, pairInvoices, readInbox } from '../core/invoice.js';
import { empty, ingest, addManual, confirm, apply } from '../core/ledger.js';
import { brand, nice, sameShop, suggest } from '../core/classify.js';
import { topItems, priceMoves } from '../core/items.js';
import { normalize, canon, stamp, merge, fresh } from '../core/sync.js';
import { fromTw, DAY } from '../core/time.js';

const NOW = fromTw(2026, 12, 30, 20);
const NEW = `表頭=M|載具名稱|載具號碼|發票日期|商店統編|商店店名|發票號碼|總金額|發票狀態|
明細=D|發票號碼|小計|品項名稱|
M|手機條碼|/ABC+123|20261228|12345678|和德昌股份有限公司台北公館分公司|AB12345678|159|開立|
D|AB12345678|159|大麥克套餐|
M|手機條碼|/ABC+123|20261229|22555003|統一超商股份有限公司|AB12345679|80|開立|
D|AB12345679|55|中熱拿鐵|
D|AB12345679|25|御飯糰|
M|手機條碼|/ABC+123|20261229|22555003|統一超商股份有限公司|AB12345680|99|作廢|
D|AB12345680|99|便當|
`;
const OLD = 'M|開立|ZZ00000050|20130111|97162640|示範便利店第1000號門市|手機條碼|/WYY+.,H|97|\nD|ZZ00000050|97|三明治|';
const add = (s, patch, at = NOW) => { const r = addManual(s, { at, ...patch }, at); return confirm(r.state, r.id, { cat: patch.cat || '餐飲' }).state; };
const live = (s) => s.rows.filter((r) => r.status !== 'dropped');

test('兩種欄位順序、作廢、明細都讀得到，載具號碼不留下', () => {
  const r = readInvoices(NEW); A.equal(r.bad, 0);
  A.deepEqual(r.list.map((x) => [x.inv, x.name, x.amount, x.void]), [['AB12345678', '麥當勞', 159, false], ['AB12345679', '統一超商', 80, false], ['AB12345680', '統一超商', 99, true]]);
  A.deepEqual(r.list[1].items, [['中熱拿鐵', 55], ['御飯糰', 25]]);
  const o = readInvoices(OLD).list[0]; A.deepEqual([o.inv, o.name, o.amount, o.void, o.items], ['ZZ00000050', '示範便利店第1000號門市', 97, false, [['三明治', 97]]]);
  A.ok(!JSON.stringify([r, o]).match(/ABC\+|WYY/));
});
test('換行、引號、逗號或 Tab 分隔、明細排在前面、壞掉的行', () => {
  const lines = NEW.trim().split('\n').slice(2);
  for (const t of [NEW.replace(/\n/g, '\r\n'), '\ufeff' + NEW, lines.join('\n').replace(/\|/g, '\t'), lines.map((l) => l.split('|').map((c) => `"${c}"`).join(',')).join('\n'), [...lines].reverse().join('\n')]) A.equal(readInvoices(t).list.length, 3);
  A.equal(readInvoices('M|a|b|c|\nM|手機條碼|/A|20261399|12345678|店|AB12345678|10|開立|\nD|XX|').bad, 2); A.deepEqual(readInvoices(null).list, []);
});
test('認得出貼的是哪一種', () => {
  A.equal(kindOf(NEW), 'invoice'); A.equal(kindOf(OLD), 'invoice'); A.equal(kindOf('@@嗶｜2026-12-30｜LINE\n哈'), 'inbox'); A.equal(kindOf('MUJI|消費 300 元'), 'paste'); A.equal(kindOf('玉山銀行消費 85 元，商店:甲店'), 'paste');
});
test('登記名和品牌是同一家，不相干的店不會', () => {
  for (const [a, b] of [['悠旅生活事業股份有限公司', 'STARBUCKS 公館'], ['統一超商股份有限公司', '7-ELEVEN'], ['家福股份有限公司', '家樂福'], ['連加*統一超商-天鑫', '7-11']]) A.ok(sameShop(a, b), a);
  for (const [a, b] of [['統一超商', '統一生活事業'], ['全家便利商店', '全聯福利中心'], ['路易莎', '路易十三'], ['', '']]) A.ok(!sameShop(a, b), a + b);
  A.equal(nice('大心小館股份有限公司第三分公司'), '大心小館'); A.equal(nice('香港商示範服飾有限公司'), '示範服飾'); A.equal(nice('股份有限公司'), '股份有限公司');
  A.equal(suggest('和德昌股份有限公司', {}, {}).cat, '餐飲'); A.equal(suggest('統一超商', { '7-eleven': { 餐飲: 2 } }, {}).cat, '餐飲'); A.equal(brand('巷口小館'), '巷口小館');
});
test('發票和已記的付款自動對上，沒記的進待確認，重匯不會多', () => {
  let s = add(empty(), { merchant: '麥當勞-公館店', amount: 159 }, fromTw(2026, 12, 28, 12));
  const r = apply(s, 'bring', { text: NEW }, NOW); s = r.state;
  A.deepEqual([r.kind, r.read, r.paired, r.added, r.voided], ['invoice', 3, 1, 1, 0]); A.equal(live(s).length, 2);
  const m = s.rows.find((x) => x.inv === 'AB12345678'); A.equal(m.status, 'done'); A.equal(m.merchant, '麥當勞-公館店'); A.deepEqual(m.items, [['大麥克套餐', 159]]); A.equal(new Date(m.at).getTime(), fromTw(2026, 12, 28, 12));
  const p = s.rows.find((x) => x.inv === 'AB12345679'); A.deepEqual([p.status, p.cat, p.noTime, p.flag], ['pending', '超商', true, '']);
  const again = apply(s, 'bring', { text: NEW }, NOW); A.equal(again.known, 2); A.equal(again.state, s);
  // 說過不用記的，再匯一次也不會回來
  s = apply(s, 'drop', { id: p.id }, NOW).state; A.equal(live(apply(s, 'bring', { text: NEW }, NOW).state).length, 1);
});
test('同店同價的兩杯咖啡，各自配到對的那天；差一天以上的實體店不硬配', () => {
  const inv = (d, n) => ({ inv: 'AB0000000' + n, at: fromTw(2026, 12, d, 12), name: '路易莎', amount: 75 }), row = (d, id) => ({ id, at: fromTw(2026, 12, d, 9), type: 'spend', cur: 'TWD', amount: 75, merchant: '路易莎咖啡', cat: '咖啡飲料', status: 'done' });
  const g = pairInvoices([inv(2, 1), inv(3, 2), inv(9, 3)], [row(3, 'c'), row(2, 'b'), row(6, 'x')]); A.deepEqual([g.get(0).id, g.get(1).id, g.get(2)], ['b', 'c', undefined]);
  A.equal(pairInvoices([{ ...inv(9, 1), name: 'momo' }], [{ ...row(4, 'm'), merchant: '富邦媒體科技', cat: '購物' }]).get(0).id, 'm');
  A.equal(pairInvoices([inv(2, 1)], [{ ...row(2, 'z'), merchant: '阿義小館' }]).size, 0);
});
test('店名對不上時只提醒，使用者說是同一筆才合併，復原得回來', () => {
  let s = ingest(empty(), { app: '甲銀行', title: '消費通知', body: '末四碼1234消費 80 元，商店:天鑫門市', at: fromTw(2026, 12, 29, 9) }, NOW).state; const pay = s.rows[0].id;
  s = apply(s, 'bring', { text: NEW }, NOW).state; const x = s.rows.find((r) => r.inv === 'AB12345679'); A.match(x.flag, /同一筆/);
  const j = apply(s, 'join', { id: x.id, into: pay }, NOW).state, k = j.rows.find((r) => r.id === pay);
  A.deepEqual([k.inv, k.items.length, k.amount, k.card, k.at], ['AB12345679', 2, 80, '1234', fromTw(2026, 12, 29, 9)]); A.equal(j.rows.find((r) => r.id === x.id).status, 'dropped');
  A.equal(apply(j, 'bring', { text: NEW }, NOW).added, 0);
  let u = apply(j, 'undo', { row: s.rows.find((r) => r.id === x.id) }, NOW).state; u = apply(u, 'undo', { row: s.rows.find((r) => r.id === pay) }, NOW).state;
  const key = (z) => z.rows.map((r) => [r.id, r.status, r.amount, r.at, r.flag, r.apps, r.inv, r.items, r.merchant, r.raw]); A.equal(canon(key(u)), canon(key(s))); A.ok(apply(s, 'join', { id: x.id, into: s.rows.find((r) => r.inv && r.id !== x.id).id }, NOW).error);
});
test('後來才作廢的只問一次', () => {
  const was = NEW.replace('99|作廢', '99|開立'); let s = apply(empty(), 'bring', { text: was }, NOW).state; const id = 'iab12345680';
  s = confirm(s, id, { cat: '餐飲' }).state; const r = apply(s, 'bring', { text: NEW }, NOW); A.equal(r.voided, 1); A.equal(r.state.rows.find((x) => x.id === id).status, 'pending');
  s = confirm(r.state, id, {}).state; A.equal(apply(s, 'bring', { text: NEW }, NOW).voided, 0);
});
test('沒看過的店用品項猜，教過之後聽你的', () => {
  const t = 'M|手機條碼|/A|20261229|12345678|青禾實業有限公司|AB11111111|65|開立|\nD|AB11111111|65|珍珠奶茶|';
  let s = apply(empty(), 'bring', { text: t + '\n' + t.replace(/AB11111111/g, 'AB11111112') }, NOW).state; A.equal(s.rows[0].cat, '咖啡飲料'); A.match(s.rows[0].why, /珍珠奶茶/);
  s = confirm(s, s.rows[0].id, { cat: '餐飲' }).state; A.equal(s.rows[1].cat, '餐飲'); A.equal(s.rows[1].how, 'mine');
});
test('一家店一次確認', () => {
  const s = apply(empty(), 'bring', { text: NEW.replace('作廢', '開立') }, NOW).state, ids = s.rows.filter((r) => r.merchant === '統一超商').map((r) => r.id);
  const r = apply(s, 'batch', { ids: [...ids, '沒有這筆'], cat: '超商' }, NOW); A.equal(r.n, 2); A.equal(r.state.rows.filter((x) => x.status === 'done').length, 2);
  A.ok(apply(r.state, 'batch', { ids, cat: '超商' }, NOW).error); A.ok(apply(s, 'batch', { ids, cat: '亂寫' }, NOW).error);
});
const BOX = `@@嗶｜2026年12月29日 下午1:05｜LINE
LINE錢包
LINE Pay 付款 NT$ 35 付款完成。 商店名稱: 統一超商-天鑫

@@嗶|2026-12-29T13:06:20+08:00|示範銀行
消費通知
您的信用卡末四碼1234消費新臺幣35元，商店:連加*統一超商-天鑫
@@嗶｜2026-12-29T13:08:00+08:00｜示範銀行
您的驗證碼為 482913
@@嗶｜讀不懂的時間｜示範支付
付款成功
付款成功 $75，店家：路易莎咖啡
`;
test('收件匣：讀時間、併雙通知、略過驗證碼，整份重匯不會多', () => {
  A.deepEqual(readInbox(BOX, NOW).map((m) => [m.app, m.title, m.timed]), [['LINE', 'LINE錢包', true], ['示範銀行', '消費通知', true], ['示範銀行', '', true], ['示範支付', '付款成功', false]]);
  const r = apply(empty(), 'bring', { text: BOX }, NOW); A.deepEqual([r.kind, r.added, r.merged, r.skipped], ['inbox', 2, 1, 1]); A.equal(r.state.rows.find((x) => x.amount === 35).at, fromTw(2026, 12, 29, 13, 5));
  const more = apply(r.state, 'bring', { text: BOX + '@@嗶｜2026-12-30T09:00:00+08:00｜示範支付\n付款成功\n付款成功 $75，店家：路易莎咖啡\n' }, NOW + DAY); A.equal(more.added, 1); A.equal(more.repeat, 3); A.ok(!JSON.stringify(more.state).includes('482913'));
});
test('大份收件匣和大份發票都不會卡住', () => {
  let t = ''; for (let i = 0; i < 1500; i++) t += `@@嗶｜${new Date(NOW - i * 6e6).toISOString()}｜示範銀行\n消費通知\n末四碼1234消費 ${50 + i} 元，商店:店${i % 40}\n`;
  const a = performance.now(), r = apply(empty(), 'bring', { text: t }, NOW); A.equal(r.added, 500); A.equal(r.full, 1000); A.ok(performance.now() - a < 6000);
});
test('品項排行與漲價：看過兩次才算，買兩個不算漲價', () => {
  let s = empty(), n = 0;
  const buy = (ago, shopName, items) => { const at = NOW - ago * DAY, r = addManual(s, { merchant: shopName, amount: items.reduce((x, y) => x + y[1], 0), at }, at + n++); s = confirm(r.state, r.id, { cat: '生活用品' }).state; s = { ...s, rows: s.rows.map((x) => (x.id === r.id ? { ...x, items } : x)) }; };
  for (const d of [100, 90, 80]) buy(d, '全聯', [['鮮乳 936ml', 92], ['雞蛋', 65], ['香蕉', 30], ['購物袋', 1]]);
  for (const d of [20, 10, 3]) buy(d, '全聯福利中心', [['鮮乳936ML', 97], ['雞蛋', d === 3 ? 130 : 65], ['香蕉', 30]]);
  buy(2, '全聯', [['蘋果', 50]]);
  const p = priceMoves(s.rows, NOW); A.deepEqual(p.moves.map((x) => [x.from, x.to, x.pct]), [[92, 97, 5.4]]); A.equal(p.basket.count, 3); A.ok(p.basket.pct > 2 && p.basket.pct < 4);
  A.deepEqual(topItems(s.rows, '2026-12').slice(0, 1).map((x) => x.count), [3]); A.ok(!topItems(s.rows, '2026-10').some((x) => /購物袋/.test(x.name)));
  A.deepEqual(priceMoves([], NOW), { moves: [], basket: null });
});
test('發票和品項存進去再讀出來一樣，兩台裝置合併也在', () => {
  const s = stamp(fresh(), { ...fresh(), ...apply(empty(), 'bring', { text: NEW }, NOW).state }, NOW), t = normalize(JSON.parse(JSON.stringify(s)));
  A.equal(canon(t.rows), canon(s.rows)); A.equal(canon(merge(t, fresh()).rows), canon(s.rows));
  A.equal(normalize({ rows: [{ ...s.rows[0], inv: '<b>', items: [['x', 'y'], 5, ['<img>', 3]] }] }).rows[0].inv, undefined);
});
test('iPhone 只給套件識別碼、甚至沒給 App 時，照樣分得出 LINE 聊天和來源', () => {
  const chat = ingest(empty(), { app: 'jp.naver.line', title: '小安', body: '我付款 300 元成功了', at: NOW }, NOW); A.equal(chat.result, 'skipped'); A.match(chat.why, /LINE/);
  const pay = ingest(empty(), { app: 'jp.naver.line', title: 'LINE錢包', body: 'LINE Pay 付款 NT$ 35 付款完成。 商店名稱: 統一超商-天鑫', at: NOW }, NOW); A.deepEqual(pay.state.rows[0].apps, ['LINE']);
  const two = ingest(pay.state, { app: '', title: '玉山銀行', body: '您的信用卡末四碼1234消費新臺幣35元，商店:統一超商', at: NOW + 3e4 }, NOW + 3e4); A.equal(two.result, 'merged'); A.deepEqual(two.state.rows[0].apps, ['LINE', '玉山銀行']);
  A.deepEqual(ingest(empty(), { app: 'tw.com.example.bank', title: '消費通知', body: '消費 50 元，商店:甲店', at: NOW }, NOW).state.rows[0].apps, ['付款通知']);
});
