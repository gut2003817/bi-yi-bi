// 通知文字 → 一筆交易。各家銀行格式不同也會改版，所以不寫死單一格式，
// 而是「找出所有像金額的數字，再看它旁邊的字」來判斷哪個才是付款金額。

// 認不出的幣別會被當成台幣記錯，所以常見旅遊與網購幣別都要列
const CURRENCY = [
  ['TWD', String.raw`NT\$?|TWD|新?[臺台]幣`],
  ['JPY', String.raw`JP¥|JPY|日[圓幣元]`],
  ['USD', String.raw`US\$|USD|美[金元]`],
  ['EUR', String.raw`EUR|€|歐元`],
  ['KRW', String.raw`KRW|₩|韓[元圜圓幣]`],
  ['HKD', String.raw`HK\$|HKD|港[幣元]`],
  ['CNY', String.raw`CNY|RMB|CN¥|人民幣`],
  ['THB', String.raw`THB|฿|泰[銖幣]`],
  ['GBP', String.raw`GBP|£|英鎊`],
  ['SGD', String.raw`SGD|S\$|新加坡[幣元]`],
  ['AUD', String.raw`AUD|A\$|澳[幣元]`],
  ['CAD', String.raw`CAD|C\$|加[幣元]`],
  ['MYR', String.raw`MYR|馬來西亞[幣元]|令吉`],
  ['VND', String.raw`VND|₫|越南盾`],
  ['PHP', String.raw`PHP|₱|披索`],
  ['IDR', String.raw`IDR|印尼盾`],
  ['CHF', String.raw`CHF|瑞士法郎`],
  ['NZD', String.raw`NZD|NZ\$|紐幣`],
  ['MOP', String.raw`MOP|澳門[幣元]`],
].map(([code, p]) => [code, p, new RegExp(`^(?:${p})$`, 'i')]);
const CUR = String.raw`(?<![A-Za-z])(?:${CURRENCY.map((c) => c[1]).join('|')}|[$¥])`;
const NUM = String.raw`\d{1,3}(?:,\d{3})+(?!\d)(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?`;

export const clean = (s) =>
  String(s == null ? '' : s)
    .slice(0, 4000)
    // 全形逗號多半是句子的停頓。NFKC 會把它變成千分位逗號，「350，12/24」就讀錯了，所以先隔開
    .replace(/([０-９])，(?=[０-９]{3}(?![０-９]))/g, '$1,')
    .replace(/，(?=[\d０-９])/g, '， ')
    .normalize('NFKC')
    .replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, '')
    .replace(/[ \t\u00a0]+/g, ' ')
    .trim()
    .slice(0, 1000);

// 只留末四碼，其他長數字一律遮住，避免卡號或帳號被存下來。
// 分兩步：先遮連續九碼以上，再遮用空格、減號或點隔開的。第二步要避開日期，不然「85 2026-12-24」會被當成一組號碼
const last4 = (m) => '****' + m.replace(/\D/g, '').slice(-4);
export const mask = (s) =>
  clean(s)
    .replace(/\d{9,}/g, last4)
    .replace(/(?<!\d)\d{4}\.\d{4}\.\d{4}\.\d{1,4}(?!\d)/g, last4)
    .replace(/(?<!\d|\d[,.])\d(?:[ -]{0,3}\d){8,}(?!\d|[,.]\d)/g, (m) => (/(?:^|\D)\d{2,4}-\d{1,2}-\d{1,2}(?:\D|$)/.test(m) ? m : last4(m)));

const OTP = /驗證碼|認證碼|動態密碼|OTP|一次性密碼|簡訊密碼|verification code/i;
const FAILED = /交易失敗|付款失敗|授權失敗|未成功|遭拒|被拒|刷卡失敗|扣款失敗|餘額不足|declined/i;
const REFUND = /退款|退刷|刷退|退貨|取消交易|交易已?取消|沖正|refund/i;
const TRANSFER = /轉帳|轉出|轉入|匯款|儲值|加值|提款|提領|繳信用卡|信用卡款|繳款成功|自動扣繳.*卡款/;
const INCOME = /薪資|入帳|存入|收到.{0,12}(?:轉帳|款項)|轉入/;
const BILL = /應繳|繳款截止|繳費期限|帳單已|本期帳單|最低應繳|電子帳單/;
// 這些是通知尾端的提醒文字，不能拿來判斷這筆是什麼。例如「如需取消交易請洽客服」不是退款
const ADVICE = /[如若](?:需|非|欲|有|要|您|未|已|果|不)[^。;\n]{0,40}|(?:不會|切勿|請勿|勿)[^。;\n]{0,20}(?:驗證碼|認證碼|密碼|OTP)[^。;\n]{0,12}/gi;
// 有「驗證碼」字樣又有單獨的六到八碼數字，就當成驗證碼通知，寧可不記也不留存
const LONE_CODE = /(?<![\d,.*:/$-])(?<!\$ )(?!20\d{6})\d{6,8}(?![:/-]?\d|[,.]\d| ?[元圓])/;
const DONE = /已(?:自動|完成|成功)*(?:扣款|扣繳|繳款|付款|繳費)|(?:扣款|扣繳|繳款|付款|繳費)(?:成功|完成)/;
const SOON = /將於|即將|明[天日]|預計|將自動|將扣|將從/;
const CARD_BILL = /信用卡(?:帳款|費|款)|繳納?信用卡|卡費|卡款/;
const PREAUTH = /預先?授權/;
const SPEND = /消費|刷卡|付款|支付|扣款|交易|購買|感應|授權|簽帳|請款|paid|purchase|spent|transaction/i;
const PROMO = /限時|抽獎|優惠券|折價券|最高回饋|立即領|登錄|活動|即日起|滿額|享.{0,6}折|點我|快來/;

const GOOD = /(?:消費|刷卡|付款|支付|扣款|交易|金額|授權|簽帳|退款|退刷|刷退|轉帳|轉出|轉入|儲值|加值|提款|共計|合計|總計|實付|總額|折抵後|折後|優惠價|spent|paid|amount)[^\d]{0,14}$/i;
const BAD_BEFORE = /(?:餘額|可用額度|額度|剩餘|回饋|點數|累計|累積|手續費|滿|折抵|折扣|現折|應繳|末四碼|後四碼|末4碼|後4碼|卡號|尾號|單號|序號|編號|原價|原消費|原交易|原金額|原訂單|優惠)[^\d]{0,8}$|第\s*$/;
// 「折抵後」「優惠價」後面反而是真正付的錢
const BAD_BUT = /(?:優惠|折抵|折扣|現折|手續費|點數)[^\d]*(?:後|價|付款|支付|扣款|實付)/;
// 換算金額和每期金額是次要數字，有別的可選時讓給別的
const MINOR = /(?:每期|約|折合)[^\d]{0,8}$/;
const BAD_AFTER = /^\s*(?:點|%|折|期|碼|年|月|日|時|分|秒|次|筆|張|倍|號|樓|:|\/)/;

export function amounts(text) {
  const out = [];
  const re = new RegExp(`(${CUR})?\\s*(-)?\\s*(${CUR})?\\s*(${NUM})(?!\\.?\\d|,\\d{3}(?!\\d))\\s*(元|圓|塊|${CUR})?`, 'gi');
  for (const m of text.matchAll(re)) {
    const at = m.index + m[0].search(/\d/);
    const prev = text[at - 1] || '';
    const before = text.slice(Math.max(0, m.index - 24), m.index);
    const after = text.slice(at + m[4].length);
    // 卡號遮罩、網址、英數編號裡的數字不是金額；日期時間也不是
    // 冒號只有在數字後面才是時間，「金額：350元」的冒號要放行
    if ((/[A-Za-z*#_/.]/.test(prev) || /\d:$/.test(text.slice(0, at))) && !m[1] && !m[3]) continue;
    if (/^[-/:]\d/.test(after) || (/[-/:]$/.test(text.slice(0, at)) && /\d[-/:]$/.test(text.slice(0, at)))) continue;
    const unit = m[1] || m[3] || m[5];
    if (!unit && BAD_AFTER.test(after)) continue;
    const value = Number(m[4].replace(/,/g, ''));
    if (!(value > 0) || value > 1e8) continue;
    let score = 0;
    if (unit) score += 3;
    if (GOOD.test(before)) score += 3;
    const near = before.split(/[,;。!(\n]/).pop();
    if (BAD_BEFORE.test(near) && !BAD_BUT.test(near)) score -= 6;
    if (MINOR.test(near)) score -= 4;
    if (/(?:退款|退刷|刷退)[^\d]{0,8}$/.test(near)) score += 1;
    if (!unit && !GOOD.test(before)) score -= 2;
    const hit = unit && CURRENCY.find((c) => c[2].test(unit));
    const cur = hit ? hit[0] : /¥/.test(unit || '') ? 'JPY' : 'TWD';
    // 前面有沒看過的三碼幣別，金額照記但一定請使用者再看
    const odd = !m[1] && !m[3] && /(?<![A-Za-z])[A-Z]{3}\s*$/.test(before + m[0].slice(0, m[0].search(/\d/)));
    out.push({ value, cur, score, at, odd });
  }
  return out.sort((a, b) => b.score - a.score || a.at - b.at);
}

const STOP = String.raw`[，,。;；!！\n]|回饋|時間|日期|金額|消費|付款|刷卡|交易|扣款|NT|TWD|新?[臺台]幣|$`;
const MERCHANT = [
  new RegExp(String.raw`(?:商店名稱|特店名稱|特約商店|消費店家|消費地點|交易商店|商店|店家|商家|特店|merchant)\s*[:：]\s*(.+?)\s*(?=[:：]?\s*(?:${STOP}))`, 'i'),
  /(?:於|在|至|向)\s*(?!\d{1,4}[/:年月日-]|\d+\s*[元,])([^\s，,。:：][^，,。\n]{0,30}?)\s*(?:消費|刷卡|付款|支付|交易|購買|感應|扣款|簽帳)/,
  /(?:付款給|支付給|付給|(?<![a-z])(?:paid to|at)\s)\s*([^，,。\n]{1,30}?)\s*(?=[，,。\n]|NT|TWD|\$|成功|\s(?:on|with|using|via)\s|$)/i,
  /[元\d]\s*於\s*([^\s，,。\d][^，,。\n]{0,29})$/m,
  /[「『【]([^」』】]{1,30})[」』】]\s*(?:消費|刷卡|付款|交易|扣款)/,
];
const NOT_NAME = /^(?:本行|本卡|貴戶|您|你|國內|國外|海外|網路|特約商店|商店|信用卡|卡片|.*末四碼.*|.*信用卡.*|.*月.*日.*|[\s\p{P}\p{S}\d]*)$/u;

export function merchantOf(text) {
  for (const re of MERCHANT) {
    const m = text.match(re);
    const n = m && m[1].replace(/^[\s\-－:：「『【]+|[\s\-－:：(（」』】]+$/g, '');
    if (n && !NOT_NAME.test(n)) return mask(n).slice(0, 30);
  }
  return '';
}

export function cardOf(text) {
  const m =
    text.match(/(?:末四碼|後四碼|末4碼|後4碼|末四位|尾號|卡號末|ending(?: in)?)\D{0,6}(\d{4})(?!\d)/i) ||
    text.match(/(?:卡|卡號)\s*[(（:：]?\s*[*xX.\-]*\s*(\d{4})\s*[)）]?(?!\d)/) ||
    text.match(/[*xX]{2,}[- ]?(\d{4})(?!\d)/);
  return m ? m[1] : '';
}

// 通知裡的時間若合理就採用，否則用收到通知的時間。
// 固定用台灣時間換算：Apps Script 專案的時區可能不是台北，照執行環境換算會差好幾個小時
export function timeOf(text, received) {
  const m = text.match(/(?:(\d{4}|\d{3})[/\-年])?(\d{1,2})[/\-月](\d{1,2})日?\s*(?:上午|下午|AM|PM)?\s*(\d{1,2}):(\d{2})/i);
  if (!m) return received;
  const HOUR = 36e5;
  let y = m[1] ? Number(m[1]) : new Date(received + 8 * HOUR).getUTCFullYear();
  if (y < 1000) y += 1911;
  let h = Number(m[4]);
  if (/下午|PM/i.test(m[0]) && h < 12) h += 12;
  if (/上午|AM/i.test(m[0]) && h === 12) h = 0;
  const make = (year) => {
    const d = new Date(Date.UTC(year, Number(m[2]) - 1, Number(m[3]), h, Number(m[5])));
    return d.getUTCMonth() === Number(m[2]) - 1 && h < 24 && Number(m[5]) < 60 ? d.getTime() - 8 * HOUR : NaN;
  };
  let t = make(y);
  if (!m[1] && t - received > 24 * HOUR) t = make(y - 1); // 元旦收到 12/31 的通知
  // 交易時間不會在收到通知之後，容許手機時鐘差十分鐘
  return received - t < 7 * 24 * HOUR && t - received < HOUR / 6 ? t : received;
}

// iOS 27 的通知自動化常常拿不到 App 名稱，只有套件識別碼（例如 jp.naver.line）
export const appName = (v) => { const s = clean(v); return /naver\.line/i.test(s) ? 'LINE' : /^[\w-]+(?:\.[\w-]+){2,}$/.test(s) ? '' : s; };

const skip = (why) => ({ ok: false, why });

export function parse(msg) {
  const received = Number(msg.at) || Date.now();
  const title = clean(msg.title);
  const body = clean(msg.body);
  const text = `${title}\n${body}`;
  // 錢包的「交易」觸發會直接給欄位，不需要猜
  if (msg.amount != null && String(msg.amount).trim() !== '') {
    const a = amounts(clean(msg.amount))[0];
    if (!a) return skip('讀不出金額');
    return { ok: true, type: 'spend', amount: a.value, cur: a.cur, merchant: mask(msg.merchant).slice(0, 30), card: mask(msg.card).slice(0, 30), at: received, sure: !a.odd };
  }
  if (!body && !title) return skip('空白通知');
  // LINE 是聊天軟體：只收錢包與銀行官方帳號，朋友傳來的訊息一律不看也不存
  if (/^line$/i.test(appName(msg.app)) && !/LINE\s*(?:錢包|Pay|Wallet)|銀行|支付|商銀/i.test(title)) return skip('LINE 聊天訊息');
  if (/貨到付款|欠我|你欠|幫我付|記得付/.test(text)) return skip('還沒付款');
  const plain = text.replace(ADVICE, ' ');
  if (OTP.test(plain) || (OTP.test(text) && LONE_CODE.test(text))) return skip('驗證碼');
  if (FAILED.test(plain)) return skip('交易沒有成功');
  if (BILL.test(plain) && !DONE.test(plain)) return skip('帳單提醒');
  if (SOON.test(plain) && /扣款|付款|扣繳|繳款|續訂/.test(plain) && !DONE.test(plain) && !/消費|刷卡/.test(plain)) return skip('還沒付款');
  const preauth = PREAUTH.test(plain);
  if (preauth && /取消|釋放|解除|不會請款/.test(plain)) return skip('預授權已取消');
  const refund = REFUND.test(plain);
  const paid = SPEND.test(text);
  const cardBill = CARD_BILL.test(plain);
  const moved = cardBill || TRANSFER.test(plain) || INCOME.test(plain);
  if (!refund && !paid && !moved) return skip('不是交易通知');
  const list = amounts(text);
  const a = list[0];
  // 有「完成、成功、末四碼、商店」這類字眼才像真的交易，否則廣告裡的「刷卡滿千送百」會混進來
  const real = /完成|成功|通知|已於|末四碼|後四碼|商店|店家|特店|卡號|您於|您的.*卡/.test(text);
  if (PROMO.test(text) && !real) return skip('優惠廣告');
  if (!a || a.score < 1) return PROMO.test(text) || !real ? skip('不是交易通知') : { ok: true, type: refund ? 'refund' : 'spend', amount: 0, cur: 'TWD', merchant: merchantOf(body), card: cardOf(text), at: timeOf(body, received), sure: false };
  let type = 'spend';
  if (refund) type = 'refund';
  else if (cardBill) type = 'transfer'; // 刷卡當下已經記過，繳卡費再算支出就重複了
  else if (moved && !/消費|刷卡|簽帳|分期/.test(plain)) type = /薪資|入帳|存入|轉入|收到/.test(text) ? 'income' : 'transfer';
  const rival = list[1] && list[1].score === a.score && list[1].value !== a.value;
  return { ok: true, type, amount: a.value, cur: a.cur, merchant: merchantOf(body) || merchantOf(title), card: cardOf(text), at: timeOf(body, received), sure: a.score >= 3 && !rival && !preauth && !a.odd, hint: preauth ? '這是預授權，實際請款金額可能不同' : '' };
}
