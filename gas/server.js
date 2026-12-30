// Google Apps Script 後端。建置時會接在 core 後面，成為 dist/Code.gs。
// 安全設計：
// 1. 收通知的網址是公開的，所以每次都要帶金鑰，而且只能「新增通知」，不能讀任何資料。
// 2. 看帳本的頁面與所有讀寫函式，都要求目前登入者就是試算表的主人。

const HEAD = ['id', '時間', '狀態', '類型', '金額', '幣別', '店家', '分類', '卡片', '來源', '報帳', '備註', '提醒', '通知原文', '內部'];
const props = () => PropertiesService.getScriptProperties();
const book = () => SpreadsheetApp.openById(props().getProperty('BOOK'));

// 第一次使用時執行：建立工作表和金鑰，金鑰會顯示在執行紀錄
function setup() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error('請從試算表的「擴充功能 → Apps Script」開啟這份程式');
  const p = props();
  p.setProperty('BOOK', ss.getId());
  if (!p.getProperty('KEY')) p.setProperty('KEY', (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, ''));
  if (!ss.getSheetByName('帳本')) {
    const s = ss.insertSheet('帳本');
    s.getRange(1, 1, 1, HEAD.length).setValues([HEAD]);
    s.setFrozenRows(1);
  }
  if (!ss.getSheetByName('習慣')) ss.insertSheet('習慣').getRange(1, 1, 1, 2).setValues([['店家', '分類次數']]);
  console.log('你的金鑰（貼到捷徑裡，不要給別人看）：\n' + p.getProperty('KEY'));
}
// 金鑰外流時執行：舊的立刻失效
function resetKey() {
  props().deleteProperty('KEY');
  setup();
}

// 每個文字都加單引號，試算表才會照原樣存。
// 不加的話「=1+1」會變公式、「1-2」會變日期、卡號「0012」會變成 12，編號「12e5」會變成數字
const quote = (v) => (typeof v === 'string' && v !== '' ? "'" + v : v);
// 分帳等新資料放進最後的「內部」欄，不加新欄位。舊試算表和使用者自己加在右邊的欄位都不受影響
const toRow = (r) => [r.id, new Date(r.at), r.status, r.type, r.amount, r.cur, r.merchant, r.cat, r.card, r.apps.join('、'), r.claim, r.note, r.flag, r.raw, JSON.stringify({ hash: r.hash, how: r.how, why: r.why, ...(r.split ? { split: r.split } : {}), ...(r.noTime ? { noTime: true } : {}), ...(r.inv ? { inv: r.inv } : {}), ...(r.items ? { items: r.items } : {}), ...(r.voided ? { voided: true } : {}) })].map(quote);
// 試算表可以手動改，所以每一格都當成不可信的輸入來讀
function fromRow(v) {
  let x = {};
  try { x = JSON.parse(v[14]) || {}; } catch (e) { /* 手動改壞也不影響其他欄位 */ }
  const text = (s) => String(s == null ? '' : s);
  const at = new Date(v[1]).getTime(), okTime = v[1] !== '' && at > 0;
  const okState = ['pending', 'done', 'dropped'].includes(v[2]), okType = ['spend', 'refund', 'transfer', 'income'].includes(v[3]);
  const amount = typeof v[4] === 'number' ? v[4] : Number(text(v[4]).replace(/[^\d.-]/g, ''));
  const broken = !okTime || !okState || !okType || !(amount >= 0);
  const split = tidySplit(x.split), inv = invOf(x.inv), items = tidyItems(x.items);
  return { id: text(v[0]), at: okTime ? at : Date.now(), status: broken ? 'pending' : v[2], type: okType ? v[3] : 'spend', amount: amount >= 0 ? amount : 0, cur: text(v[5]) || 'TWD', merchant: text(v[6]), cat: text(v[7]), card: text(v[8]), apps: text(v[9]).split('、').filter(Boolean), claim: v[10] === true, note: text(v[11]), flag: broken ? '試算表裡這一列被改過，讀不懂，請再確認一次' : text(v[12]), raw: text(v[13]), hash: text(x.hash || v[0]), how: text(x.how) || 'none', why: text(x.why), ...(split ? { split } : {}), ...(x.noTime === true ? { noTime: true } : {}), ...(inv ? { inv } : {}), ...(items ? { items } : {}), ...(x.voided === true ? { voided: true } : {}) };
}
function sheet(name) {
  const s = book().getSheetByName(name);
  if (!s) throw new Error(`找不到「${name}」工作表，可能被改名或刪掉了`);
  // 中間插了欄位的話，照原本位置寫會寫壞資料，不如停下來
  if (name === '帳本' && s.getRange(1, 1, 1, HEAD.length).getValues()[0].join() !== HEAD.join()) throw new Error('帳本前 15 欄的標題被改過，請改回來。自己的欄位要加在最右邊');
  return s;
}
// 名稱結尾有底線的函式，網頁端叫不到
function load_() {
  const s = sheet('帳本'), n = s.getLastRow() - 1;
  const seen = new Set();
  const rows = n > 0 ? s.getRange(2, 1, n, HEAD.length).getValues().filter((v) => v[0] !== '' && !seen.has(String(v[0])) && seen.add(String(v[0]))).map(fromRow) : [];
  const h = sheet('習慣'), m = h.getLastRow() - 1, learned = {};
  if (m > 0) h.getRange(2, 1, m, 2).getValues().forEach((v) => {
    try {
      const c = counts(JSON.parse(v[1])), k = String(v[0]);
      if (k && k !== '__proto__' && Object.keys(c).length) learned[k] = c;
    } catch (e) { /* 略過壞掉的列 */ }
  });
  const set = settings_();
  let skipped = [];
  try { skipped = JSON.parse(props().getProperty('SKIPPED') || '[]'); } catch (e) { /* 壞掉就從頭記 */ }
  return { v: 1, rows, learned, skipped: Array.isArray(skipped) ? skipped : [], ...set };
}
// 預算、規則、「不是固定扣款」放在「設定」工作表。舊的試算表沒有這張，讀的時候當成空的，第一次要存才建立
function settings_() {
  const s = book().getSheetByName('設定'), n = s ? s.getLastRow() - 1 : 0, raw = {};
  if (n > 0) s.getRange(2, 1, n, 2).getValues().forEach((v) => { try { raw[String(v[0])] = JSON.parse(v[1]) || {}; } catch (e) { /* 改壞的那格當成沒設定 */ } });
  const pick = (name, ok) => Object.fromEntries(Object.entries(raw[name] || {}).filter(([k, v]) => k !== '__proto__' && ok(v, k)));
  return { budgets: pick('預算', (v, k) => CATS.includes(k) && v > 0 && v <= 1e7), rules: pick('規則', (v, k) => CATS.includes(v) && ruleKey(k) === k), ignore: pick('不是固定扣款', (v) => v === true) };
}
function saveSettings_(st) {
  let s = book().getSheetByName('設定');
  if (!s) { s = book().insertSheet('設定'); s.getRange(1, 1, 1, 2).setValues([['名稱', '內容']]); }
  write_(s, 2, [['預算', st.budgets], ['規則', st.rules], ['不是固定扣款', st.ignore]].map(([k, v]) => [k, quote(JSON.stringify(v))]));
}
// 只寫有變動的列，不重寫整張表，使用者自己加的欄位和格式才不會被洗掉
function store_(before, after) {
  const s = sheet('帳本');
  const old = new Map(before.rows.map((r) => [r.id, r]));
  const ids = s.getLastRow() > 1 ? s.getRange(2, 1, s.getLastRow() - 1, 1).getValues().map((v) => String(v[0])) : [];
  const fresh = [];
  after.rows.forEach((r) => {
    if (!old.has(r.id)) { fresh.push(r); return; }
    if (old.get(r.id) === r) return;
    const i = ids.indexOf(r.id);
    if (i < 0) throw new Error('這一筆剛剛在試算表裡被刪掉了');
    s.getRange(i + 2, 1, 1, HEAD.length).setValues([toRow(r)]);
  });
  if (fresh.length) write_(s, s.getLastRow() + 1, fresh.reverse().map(toRow));
  if (after.learned !== before.learned) {
    const h = sheet('習慣'), L = Object.keys(after.learned).map((k) => [quote(k), quote(JSON.stringify(after.learned[k]))]);
    // 列數變少時，下面的舊資料要清空，不然下次會讀到舊習慣
    while (L.length < h.getLastRow() - 1) L.push(['', '']);
    if (L.length) write_(h, 2, L);
  }
  if (['budgets', 'rules', 'ignore'].some((k) => after[k] !== before[k])) saveSettings_(after);
  if (after.skipped !== before.skipped) props().setProperty('SKIPPED', JSON.stringify(after.skipped.slice(0, 30)));
}
// 新工作表只有一千列，寫到底要先加列，不然第一千筆開始會全部失敗
function write_(s, row, values) {
  const lack = row + values.length - 1 - s.getMaxRows();
  if (lack > 0) s.insertRowsAfter(s.getMaxRows(), lack);
  s.getRange(row, 1, values.length, values[0].length).setValues(values);
}
function locked(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000); // 兩則通知同時進來時排隊，才不會漏記或記兩次
  try {
    const r = fn();
    SpreadsheetApp.flush(); // 寫入會先暫存，放開鎖之前要真的寫完，下一則才讀得到
    return r;
  } finally { lock.releaseLock(); }
}
const reply = (o) => ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
function sameKey(a, b) {
  if (typeof a !== 'string' || !b || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

function doPost(e) {
  let m;
  if (!e || !e.postData || String(e.postData.contents).length > 8000) return reply({ ok: false, error: '內容是空的或太長' });
  try { m = JSON.parse(e.postData.contents); } catch (x) { return reply({ ok: false, error: '格式不對' }); }
  if (!m || !sameKey(m.key, props().getProperty('KEY'))) return reply({ ok: false, error: '金鑰不對' });
  if (m.test) return reply({ ok: true, result: '連線成功' });
  try {
    return reply(locked(() => {
      const a = load_(), r = ingest(a, { app: m.app, title: m.title, body: m.body, amount: m.amount, merchant: m.merchant, card: m.card, at: m.at }, Date.now());
      store_(a, r.state);
      return { ok: r.result !== 'full', result: r.result };
    }));
  } catch (x) {
    return reply({ ok: false, error: '沒有記到，請看試算表有沒有被改過' });
  }
}

const isOwner = () => { const u = Session.getActiveUser().getEmail(); return !!u && u === Session.getEffectiveUser().getEmail(); };
function doGet() {
  if (!isOwner()) return ContentService.createTextOutput('嗶一筆：這個網址只收通知，不能看帳本。');
  return HtmlService.createHtmlOutputFromFile('Index').setTitle('嗶一筆').addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

// 頁面唯一會呼叫的函式。回傳操作後的完整狀態，info 是這次動作的說明，例如貼上幾則、略過幾則
function api(op, a) {
  if (!isOwner()) throw new Error('沒有權限');
  if (op === 'load') return load_();
  return locked(() => {
    const s = load_();
    const r = apply(s, op, a || {}, Date.now());
    if (r.error) return { error: r.error };
    store_(s, r.state);
    const { state, ...info } = r;
    return { ...state, info };
  });
}
