// 全部用台灣時間。Apps Script 的專案時區、使用者出國時的手機時區都可能不是台北，
// 照執行環境換算的話，同一筆帳會在不同裝置落在不同天、不同月。台灣沒有日光節約時間，固定加八小時就對
const TW = 8 * 36e5;
const DAY = 864e5;
const two = (n) => String(n).padStart(2, '0');
function tw(t) {
  const d = new Date(t + TW);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), h: d.getUTCHours(), mi: d.getUTCMinutes(), dow: d.getUTCDay() };
}
const fromTw = (y, m, d, h = 0, mi = 0) => Date.UTC(y, m - 1, d, h, mi) - TW;
const daysIn = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const monthOf = (t) => { const p = tw(t); return `${p.y}-${two(p.m)}`; };
const dayOf = (t) => { const p = tw(t); return `${p.y}-${two(p.m)}-${two(p.d)}`; };
const stampOf = (t) => { const p = tw(t); return `${dayOf(t)} ${two(p.h)}:${two(p.mi)}`; };
// '2026-12' 往前或往後幾個月
function addMonths(ym, n) {
  const [y, m] = ym.split('-').map(Number), i = y * 12 + m - 1 + n;
  return `${Math.floor(i / 12)}-${two((i % 12) + 1)}`;
}
function monthSpan(ym) {
  const [y, m] = ym.split('-').map(Number);
  return { y, m, days: daysIn(y, m), from: fromTw(y, m, 1), to: fromTw(y, m + 1, 1) };
}
// 把日期拆出來檢查，2/31 這種不存在的日期回傳 NaN
function dateAt(y, m, d, h = 0, mi = 0) {
  return y > 1990 && y < 2200 && m >= 1 && m <= 12 && d >= 1 && d <= daysIn(y, m) && h >= 0 && h < 24 && mi >= 0 && mi < 60 ? fromTw(y, m, d, h, mi) : NaN;
}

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

const clean = (s) =>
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
const mask = (s) =>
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

function amounts(text) {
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

function merchantOf(text) {
  for (const re of MERCHANT) {
    const m = text.match(re);
    const n = m && m[1].replace(/^[\s\-－:：「『【]+|[\s\-－:：(（」』】]+$/g, '');
    if (n && !NOT_NAME.test(n)) return mask(n).slice(0, 30);
  }
  return '';
}

function cardOf(text) {
  const m =
    text.match(/(?:末四碼|後四碼|末4碼|後4碼|末四位|尾號|卡號末|ending(?: in)?)\D{0,6}(\d{4})(?!\d)/i) ||
    text.match(/(?:卡|卡號)\s*[(（:：]?\s*[*xX.\-]*\s*(\d{4})\s*[)）]?(?!\d)/) ||
    text.match(/[*xX]{2,}[- ]?(\d{4})(?!\d)/);
  return m ? m[1] : '';
}

// 通知裡的時間若合理就採用，否則用收到通知的時間。
// 固定用台灣時間換算：Apps Script 專案的時區可能不是台北，照執行環境換算會差好幾個小時
function timeOf(text, received) {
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
const appName = (v) => { const s = clean(v); return /naver\.line/i.test(s) ? 'LINE' : /^[\w-]+(?:\.[\w-]+){2,}$/.test(s) ? '' : s; };

const skip = (why) => ({ ok: false, why });

function parse(msg) {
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

// 不花錢的自動分類，四層：你確認過的店 → 你自己寫的規則 → 內建常見店家 → 用字相近的猜測。
// 每次確認都會讓第一層和第三層變準。所有計算都在本地，不呼叫任何 AI 服務。



const CATS = ['餐飲', '咖啡飲料', '超商', '生活用品', '交通', '購物', '娛樂訂閱', '醫療', '學習', '住家帳單', '其他'];

const SEED = {
  餐飲: '麥當勞 肯德基 摩斯 漢堡王 必勝客 達美樂 鼎泰豐 八方雲集 四海遊龍 吉野家 すき家 壽司郎 藏壽司 爭鮮 石二鍋 王品 西堤 陶板屋 鬍鬚張 三商巧福 頂呱呱 拉亞漢堡 麥味登 早餐 便當 餐廳 小吃 火鍋 燒肉 拉麵 牛肉麵 自助餐 麵館 食堂 熱炒 滷味 鹹酥雞 水餃 foodpanda ubereats 小館 飯館 居酒屋 牛排 咖哩 壽司 餐飲 料理',
  咖啡飲料: '星巴克 starbucks 路易莎 louisa cama 85度c 五十嵐 50嵐 清心福全 迷客夏 可不可 麻古 珍煮丹 茶湯會 春水堂 大苑子 得正 鶴茶樓 咖啡 coffee cafe 飲料 手搖 茶飲 茶舖 鮮茶道 烘焙 甜點',
  超商: '統一超商 7-eleven 7-11 全家便利 全家 萊爾富 ok超商 ok mart 便利商店 familymart hi-life',
  生活用品: '全聯 家樂福 大潤發 愛買 美廉社 屈臣氏 康是美 寶雅 poya 好市多 costco 小北百貨 大創 daiso 無印良品 muji 特力屋 ikea 宜家 超市 五金 生活百貨 棉花田',
  交通: '台北捷運 臺北捷運 捷運 高鐵 台灣高鐵 台鐵 臺鐵 uber 台灣大車隊 yoxi 中油 台塑石油 台亞 停車 youbike ubike 客運 悠遊卡 和運 irent gogoro wemo 計程車 加油站 航空 公車 機場',
  購物: '蝦皮 shopee momo 富邦媒體 pchome 網路家庭 博客來購物 露天 uniqlo gu zara net 誠品生活 新光三越 sogo 遠東百貨 微風 amazon 淘寶 apple store 燦坤 全國電子 順發 光華 百貨 服飾 鞋 pinkoi',
  娛樂訂閱: 'netflix spotify youtube disney icloud apple.com/bill google play steam playstation nintendo 任天堂 kkbox 威秀 秀泰 國賓影城 影城 ktv 錢櫃 好樂迪 openai chatgpt claude anthropic adobe canva notion patreon 健身 遊戲 訂閱',
  醫療: '診所 醫院 藥局 牙醫 大樹藥局 丁丁藥局 杏一 眼科 皮膚科 健保 中醫 物理治療',
  學習: '書店 誠品書店 博客來 三民書局 金石堂 udemy coursera hahow 影印 文具 補習 大學 學費 報名費 圖書 九乘九 多益 toeic github',
  住家帳單: '台電 台灣電力 自來水 瓦斯 中華電信 台灣大哥大 遠傳 電信 房租 管理費 第四台 寬頻 保險 水費 電費 電話費',
};
// 支付業者會在店名前加代碼，例如「連加*」，去掉後才看得出真正的店
const PREFIX = /^(?:連加|line\s*pay|街口(?:支付)?|jko|全支付|悠遊付|綠界(?:科技)?|藍新(?:科技|金流)?|ecpay|newebpay|tappay|pi錢包|sq|sp|paypal)\s*[*＊\-－_:：]+\s*/i;

const shop = (name) => {
  let s = String(name || '').normalize('NFKC').toLowerCase().trim();
  for (let i = 0; i < 3 && PREFIX.test(s); i++) s = s.replace(PREFIX, '');
  // 「統一超商-天鑫」「全家便利商店 台大店」視為同一家連鎖
  s = s.replace(/股份有限公司|有限公司/g, '').replace(/\s*[-－–_/|(（].*$/, (m, i) => (i >= 2 && !/^-(?:11|eleven)/.test(m) ? '' : m));
  return s.replace(/\s+\S{1,8}(?:店|門市|分店)$/, '').replace(/[\s.,，。'’*]+/g, '');
};

// 發票上印的多半是公司登記名，手機通知寫的是品牌。兩邊要認得出是同一家，才配得起來也才分得了類
const ALIAS = [
  ['麥當勞', '和德昌 麥當勞 mcdonald'], ['星巴克', '悠旅生活 星巴克 starbucks'], ['統一超商', '統一超商 7-eleven 7eleven 7-11'], ['全家', '全家便利 familymart'], ['萊爾富', '萊爾富 hi-life hilife'], ['OK超商', '來來超商 ok超商 okmart'],
  ['全聯', '全聯'], ['家樂福', '家福股份 家樂福 carrefour'], ['摩斯漢堡', '安心食品 摩斯'], ['美廉社', '三商家購 美廉社'], ['康是美', '統一生活事業 康是美 cosmed'], ['屈臣氏', '屈臣氏 watsons'], ['寶雅', '寶雅 poya'], ['好市多', '好市多 costco'],
  ['路易莎', '路易莎 louisa'], ['momo', '富邦媒體 momo購物 momoshop'], ['PChome', '網路家庭 pchome'], ['蝦皮', '蝦皮 shopee'], ['無印良品', '無印良品 muji'], ['IKEA', '宜家家居 ikea'], ['大創', '大創 daiso'], ['UNIQLO', '優衣庫 uniqlo'],
  ['台灣高鐵', '灣高速鐵路 灣高鐵'], ['台灣中油', '灣中油 中油'], ['Uber Eats', '優食台灣 優食臺灣 ubereats'], ['foodpanda', '富胖達 foodpanda'], ['Gogoro', '睿能創意 gogoro'],
].flatMap(([name, words]) => words.split(' ').map((w) => [w, name])).sort((a, b) => b[0].length - a[0].length);
const plainName = (name) => String(name || '').normalize('NFKC').toLowerCase().replace(/[\s.,，。'’*]+/g, '');
const aliasOf = (name) => { const t = plainName(name), hit = t && ALIAS.find(([w]) => t.includes(w)); return hit ? hit[1] : ''; };
// 同一個品牌的共同名稱。沒有別名的店就用原本的店名鍵
const brand = (name) => { const a = aliasOf(name); return a ? shop(a) : shop(name); };
// 給人看的店名：認得的寫品牌，不認得的把公司、分公司這些字拿掉
function nice(name) {
  const t = clean(name), hit = aliasOf(t);
  if (hit) return hit;
  return mask(t.replace(/^(?:[\u4e00-\u9fff]{2,8}商)(?=[\u4e00-\u9fff]{4})/, '').replace(/(?:股份)?有限公司.*$|(?:企業社|商行|實業社)$/, '') || t).slice(0, 30);
}
const sameShop = (a, b) => { const x = shop(a), y = shop(b); return !!x && !!y && (x === y || brand(a) === brand(b) || (Math.min(x.length, y.length) > 1 && (x.includes(y) || y.includes(x)))); };

const grams = (s) => {
  const t = `^${s}$`;
  const out = [];
  for (let i = 0; i < t.length - 1; i++) out.push(t.slice(i, i + 2));
  return out;
};
const SEEDS = Object.entries(SEED).flatMap(([c, w]) => w.split(' ').map((k) => [k.replace(/\s/g, ''), c]));

const has = (o, k) => Object.prototype.hasOwnProperty.call(o || {}, k);
// 規則的字和店名都先正規化再比，使用者打「7-ELEVEN」或「７-eleven」都算同一條
const ruleKey = (word) => String(word || '').normalize('NFKC').toLowerCase().replace(/[\s.,，。'’*]+/g, '').slice(0, 20);

// learned：{ 店名鍵: { 分類: 次數 } }，rules：{ 店名裡的字: 分類 }
function suggest(name, learned, rules) {
  const key = shop(name);
  if (!key) return { cat: '', how: 'none', why: '通知裡沒有店名' };
  const L = learned || {};
  // 先看一模一樣的店名，再看同品牌的。「7-ELEVEN」教過的，「統一超商」也算數
  const b = brand(name), twin = has(L, key) ? key : aliasOf(name) ? Object.keys(L).filter((k) => brand(k) === b).sort((x, y) => Math.max(...Object.values(L[y])) - Math.max(...Object.values(L[x])) || (x < y ? -1 : 1))[0] : '';
  const mine = twin ? Object.entries(L[twin]).sort((x, y) => y[1] - x[1]) : [];
  if (mine.length) return { cat: mine[0][0], how: 'mine', why: mine[0][1] > 1 ? `你歸過 ${mine[0][1]} 次` : '你上次這樣歸' };
  // 規則取最長的那條，「小館」和「阿義小館」都中的時候，寫得比較細的優先
  const rule = Object.keys(rules || {}).filter((w) => w && ruleKey(name).includes(w)).sort((a, b) => b.length - a.length || (a < b ? -1 : 1))[0];
  if (rule) return { cat: rules[rule], how: 'rule', why: `你的規則：店名有「${rule}」` };
  let best = null;
  for (const [k, c] of SEEDS) if ((k.length > 2 || /[^\x00-\x7f]/.test(k) ? key.includes(k) || (b !== key && b.includes(k)) : key === k) && (!best || k.length > best[0].length)) best = [k, c];
  if (best) return { cat: best[1], how: 'known', why: `內建規則：店名有「${best[0]}」` };
  // 單純貝氏，特徵是相鄰兩字；你確認過的店權重是內建詞的三倍
  const count = {}, total = {}, vocab = new Set();
  const add = (word, c, w) => grams(word).forEach((g) => { (count[c] = count[c] || {})[g] = ((count[c] || {})[g] || 0) + w; total[c] = (total[c] || 0) + w; vocab.add(g); });
  SEEDS.forEach(([k, c]) => add(k, c, 1));
  Object.entries(L).forEach(([k, cs]) => Object.keys(cs).forEach((c) => add(k, c, 3)));
  const G = grams(key).filter((g) => vocab.has(g));
  if (G.length < 2) return { cat: '', how: 'none', why: '第一次看到這家店' };
  const score = Object.keys(total).map((c) => [c, G.reduce((s, g) => s + Math.log(((count[c][g] || 0) + 0.2) / (total[c] + 0.2 * vocab.size)), 0)]).sort((a, b) => b[1] - a[1]);
  return score.length > 1 && score[0][1] - score[1][1] < 1.2 ? { cat: '', how: 'none', why: '第一次看到這家店' } : { cat: score[0][0], how: 'guess', why: '沒看過這家店，用字像這一類，只是猜的' };
}

function learn(learned, name, cat) {
  const key = shop(name);
  if (!key || !cat || key === '__proto__') return learned;
  const old = Object.prototype.hasOwnProperty.call(learned, key) ? learned[key] : {};
  // 改分類時，新的要立刻生效：直接超過舊的最高次數
  const top = Math.max(0, ...Object.entries(old).filter(([c]) => c !== cat).map(([, n]) => n));
  return { ...learned, [key]: { ...old, [cat]: Math.max((old[cat] || 0) + 1, top + 1) } };
}

// 沒接手機也能用：把貼上的一大段文字切成一則一則通知。
// 切錯的後果不一樣：切太細會多一則「不是交易」，沒切開會漏記一筆。所以看到第二個付款金額就切。



const SOURCES = [
  ['LINE Pay', /LINE\s*(?:Pay|錢包|Wallet)/i], ['街口支付', /街口/], ['悠遊付', /悠遊付/], ['全支付', /全支付/], ['全盈+PAY', /全盈/], ['一卡通', /一卡通|iPASS/i],
  ['玉山銀行', /玉山/], ['國泰世華', /國泰/], ['中國信託', /中國信託|中信/], ['台新銀行', /[台臺]新/], ['富邦銀行', /富邦/], ['永豐銀行', /永豐/], ['第一銀行', /第一銀行|第一商銀/],
  ['華南銀行', /華南/], ['兆豐銀行', /兆豐/], ['聯邦銀行', /聯邦/], ['台灣銀行', /[台臺]灣銀行/], ['郵局', /郵局|郵政/], ['將來銀行', /將來銀行/], ['LINE Bank', /LINE\s*Bank/i], ['Apple Pay', /Apple\s*Pay/i],
];
// 先看最前面的字，因為店名裡也可能有「富邦」「第一」
const sourceOf = (text) => {
  const head = text.slice(0, 24).replace(/(?:商店|店家|特店).*$/s, '');
  const hit = SOURCES.find(([, re]) => re.test(head)) || (/銀行|信用卡|金融卡|末四碼/.test(text) ? ['銀行'] : null);
  return hit ? hit[0] : '貼上';
};

// 貼上的多半是舊通知，所以容許一年內的日期。只有日期沒有時間也收，但會標記 noTime，統計時段時不算它
function pastedAt(text, now) {
  const m = text.match(/(?<![\d/-])(?:(\d{4}|\d{3})\s?[/\-.年]\s?)?(\d{1,2})\s?[/\-月]\s?(\d{1,2})(?!\d|[/\-.,]\d)\s?日?(?:\s*\([^)]{1,5}\))?(?:\s*(上午|下午|晚上|AM|PM)?\s*(\d{1,2}):(\d{2}))?/i);
  if (!m) return null;
  let y = m[1] ? Number(m[1]) : tw(now).y;
  if (y < 1000) y += 1911;
  const timed = m[5] !== undefined;
  let h = timed ? Number(m[5]) : 12;
  if (/下午|晚上|PM/i.test(m[4] || '') && h < 12) h += 12;
  if (/上午|AM/i.test(m[4] || '') && h === 12) h = 0;
  const make = (year) => dateAt(year, Number(m[2]), Number(m[3]), h, timed ? Number(m[6]) : 0);
  let t = make(y);
  if (!m[1] && t > now + DAY / 2) t = make(y - 1);
  if (!(t <= now + DAY / 2 && t > now - 400 * DAY)) return null;
  return { at: Math.min(t, now), timed };
}

const paysOf = (text) => { const p = parse({ body: text, at: 1 }); return p.ok && p.amount > 0; };
const refuse = (text) => { const p = parse({ body: text, at: 1 }); return !p.ok && !/不是交易|空白/.test(p.why); };

function splitNotices(input) {
  const blocks = String(input == null ? '' : input).slice(0, 20000).replace(/\r\n?/g, '\n').split(/\n\s*\n+/).map((b) => b.split('\n').map((l) => l.trim()).filter(Boolean)).filter((b) => b.length);
  const out = [];
  let head = [];
  for (const lines of blocks) {
    let cur = [];
    for (const line of lines) {
      const before = cur.join('\n');
      // 前面已經湊成一則，這一行自己又是一則，就從這裡切開
      if (cur.length && ((paysOf(before) || refuse(before)) && (paysOf(line) || refuse(line)))) { out.push([...head, ...cur].join('\n')); head = []; cur = []; }
      // 一則佔好幾行時，標題會重複出現，例如每則都用「消費通知」開頭
      else if (cur.length > 1 && line === cur[0] && paysOf(before)) { out.push([...head, ...cur].join('\n')); head = []; cur = []; }
      cur.push(line);
    }
    const text = cur.join('\n');
    if (paysOf(text) || refuse(text)) { out.push([...head, text].join('\n')); head = []; }
    // 沒有金額的一小段：寫了店名就接到上一則，不然當成下一則的標題
    else if (out.length && !head.length && /^(?:商店|店家|特店|消費地點|商店名稱)/.test(text)) out[out.length - 1] += '\n' + text;
    else if (!amounts(clean(text)).length && text.length < 30) head.push(text);
    else { out.push([...head, text].join('\n')); head = []; }
  }
  if (head.length) out.push(head.join('\n'));
  return out.slice(0, 60);
}

// 載具發票：財政部每月寄的「消費發票彙整通知」CSV，和不用伺服器的 iPhone 收件匣。
// 發票的好處是連現金消費和買了什麼都有，缺點是店名常是公司登記名、只有日期沒有時間。





const INV = /^[A-Z]{2}\d{8}$/;
const invOf = (s) => { const t = clean(s).toUpperCase().replace(/[-\s]/g, ''); return INV.test(t) ? t : ''; };
const MAX_ITEMS = 30;
function tidyItems(list) {
  if (!Array.isArray(list)) return null;
  const out = list.filter((x) => Array.isArray(x) && clean(x[0]) && Number.isFinite(x[1]) && Math.abs(x[1]) <= 1e8).slice(0, MAX_ITEMS).map((x) => [mask(x[0]).slice(0, 24), Math.round(x[1] * 100) / 100]);
  return out.length ? out : null;
}

// 看得出是哪一種內容就不用讓使用者選
function kindOf(text) {
  const t = String(text == null ? '' : text).replace(/^\ufeff/, '');
  if (/^"?M"?[|,\t].*[A-Z]{2}\d{8}/m.test(t)) return 'invoice';
  return /^@@嗶/m.test(t) ? 'inbox' : 'paste';
}

const day8 = (s) => { const m = s.match(/^(\d{4})[/-]?(\d\d)[/-]?(\d\d)$/); return m ? dateAt(Number(m[1]), Number(m[2]), Number(m[3]), 12) : NaN; };
const amountOf = (s) => (/^-?\d{1,3}(?:,\d{3})+$|^-?\d+(?:\.\d+)?$/.test(s) ? Number(s.replace(/,/g, '')) : NaN);
// 官方改過欄位順序：早期發票狀態在最前面，現在在最後面。所以不靠位置，靠每一格長什麼樣子來認。
// 兩種順序裡「日期、統編、店名」都連在一起，總金額都是最後一個數字
function readInvoices(text) {
  const by = new Map(), orphan = [];
  let bad = 0;
  for (const raw of String(text == null ? '' : text).slice(0, 3e6).replace(/^\ufeff/, '').split(/\r\n?|\n/)) {
    const m = raw.match(/^\s*"?([MD])"?([|,\t])/);
    if (!m) continue;
    const f = raw.trim().split(m[2]).map((x) => x.trim().replace(/^"|"$/g, '').normalize('NFKC'));
    if (m[1] === 'M') {
      const inv = f.map(invOf).find(Boolean), i = f.findIndex((x, k) => !Number.isNaN(day8(x)) && /^\d{8}$/.test(f[k + 1] || ''));
      const amount = [...f.slice(i + 3)].reverse().map(amountOf).find((v) => !Number.isNaN(v));
      if (!inv || i < 0 || amount === undefined) { bad++; continue; }
      const state = f.filter((_, k) => k !== i + 2 && k > 0).find((x) => /^(?:開立|作廢|註銷|折讓|退回)/.test(x)) || '';
      by.set(inv, { inv, at: day8(f[i]), name: nice(f[i + 2]), amount, void: /^(?:作廢|註銷|退回)/.test(state), items: [] });
    } else {
      const inv = invOf(f[1] || ''), v = amountOf(f[2] || ''), name = f.slice(3).filter(Boolean).join(' ');
      if (inv && !Number.isNaN(v) && name) orphan.push([inv, name, v]);
    }
  }
  // 明細可能排在主檔前面，所以最後才掛上去
  for (const [inv, name, v] of orphan) { const o = by.get(inv); if (o && o.items.length < MAX_ITEMS) o.items.push([name, v]); }
  return { list: [...by.values()].map((o) => ({ ...o, items: tidyItems(o.items) })).sort((a, b) => a.at - b.at), bad };
}

// 店名認不出來時，看買了什麼。只在店名完全沒線索時才用
const GOODS = [
  ['咖啡飲料', /拿鐵|美式|咖啡|奶茶|紅茶|綠茶|烏龍|珍珠|鮮奶茶|果汁|冰沙|可可/],
  ['交通', /無鉛|汽油|柴油|停車|車票|騎乘|租車|過路/],
  ['生活用品', /衛生紙|面紙|洗髮|沐浴|洗衣|牙膏|牙刷|垃圾袋|電池|清潔|抹布|洗碗/],
  ['醫療', /口罩|藥|OK繃|維他命|酒精/i],
  ['學習', /影印|列印|原子筆|筆記本|書籍|講義|文具/],
  ['娛樂訂閱', /訂閱|月租會員|電影票|遊戲點數/],
  ['住家帳單', /電信費|月租費|電費|水費|瓦斯費|管理費/],
  ['餐飲', /便當|套餐|定食|飯|麵|鍋|餃|湯|漢堡|披薩|三明治|吐司|蛋餅|炸雞|壽司|咖哩|內用|外帶/],
];
function guessOf(name, learned, rules, items) {
  const s = suggest(name, learned, rules);
  if (s.cat || !items) return s;
  const n = {}; let first = '';
  for (const [x, v] of items) { if (!(v > 0)) continue; const hit = GOODS.find(([, re]) => re.test(x)); if (hit) { n[hit[0]] = (n[hit[0]] || 0) + v; first = first || x; } }
  const top = Object.entries(n).sort((a, b) => b[1] - a[1])[0];
  if (!top) return s;
  const cat = top[0], word = items.find(([x]) => (GOODS.find(([, re]) => re.test(x)) || [])[0] === cat)[0];
  return { cat, how: 'guess', why: `沒看過這家店，因為買了「${word}」才這樣猜` };
}

const dayNo = (t) => Math.floor((t + 8 * 36e5) / DAY);
const same = (a, b) => Math.abs(a - b) < 0.5;
// 發票和已經記過的付款配對。配錯會少一筆帳，所以只有「同一家店」或「那筆沒寫店名而且同一天」才自動配
function pairInvoices(list, rows) {
  const pool = rows.filter((r) => r.type === 'spend' && r.cur === 'TWD' && !r.inv), pairs = [];
  list.forEach((o, i) => pool.forEach((r, j) => {
    if (!same(o.amount, r.amount)) return;
    const late = dayNo(o.at) - dayNo(r.at), named = sameShop(o.name, r.merchant);
    // 網購常在出貨後才開發票；實體店當天就開
    if (!(named ? late >= -1 && late <= (r.cat === '購物' ? 7 : 1) : !shop(r.merchant) && late === 0)) return;
    pairs.push([i, j, Math.abs(late) * 4 + (named ? 0 : 2) + (r.status === 'dropped' ? 1 : 0)]);
  }));
  const got = new Map(), used = new Set();
  for (const [i, j] of pairs.sort((a, b) => a[2] - b[2] || a[0] - b[0] || a[1] - b[1])) if (!got.has(i) && !used.has(j)) { got.set(i, pool[j]); used.add(j); }
  return got;
}
// 不敢自動配，但值得問一句的。兩筆都有發票的一定是兩次消費
function maybeSame(rows, r) {
  if (r.type !== 'spend' || !(r.amount > 0)) return [];
  const ask = /可能(?:重複|是同一筆)/.test(r.flag || '');
  return rows.filter((x) => x.id !== r.id && x.status !== 'dropped' && x.type === 'spend' && x.cur === r.cur && !(x.inv && r.inv) && (ask || x.inv || r.inv)).filter((x) => {
    const d = Math.abs(dayNo(x.at) - dayNo(r.at)), k = x.amount / r.amount;
    // 用點數折抵時，發票金額會比實付高一些
    return (same(x.amount, r.amount) && d <= 3) || (d === 0 && brand(x.merchant) && brand(x.merchant) === brand(r.merchant) && k > 0.7 && k < 1.43);
  }).sort((a, b) => Math.abs(a.at - r.at) - Math.abs(b.at - r.at)).slice(0, 2);
}

// 收件匣：捷徑把每則通知接在同一個文字檔後面，格式是「@@嗶｜時間｜App」、標題一行、內文。
// 同一個檔會一直變長、一直重複匯入，所以時間要從檔案裡讀，不能用匯入當下的時間
function readInbox(text, now) {
  return String(text == null ? '' : text).slice(-2e6).replace(/^\ufeff/, '').replace(/\r\n?/g, '\n').split(/^@@嗶/m).slice(1).slice(-3000).map((part) => {
    const [head, ...rest] = part.split('\n'), [, when = '', app = ''] = head.split(/[|｜]/).map((x) => x.trim());
    const iso = /^\d{4}-\d\d-\d\dT/.test(when) ? Date.parse(when) : NaN, t = Number.isNaN(iso) ? pastedAt(clean(when), now) : { at: iso, timed: true };
    while (rest.length && !rest[rest.length - 1].trim()) rest.pop();
    const title = rest.length > 1 ? rest[0] : '', body = (rest.length > 1 ? rest.slice(1) : rest).join('\n');
    return { app, title, body, at: t && t.at > 0 && t.at <= now + 6e5 ? t.at : 0, timed: !!t && t.timed };
  }).filter((m) => m.body.trim() || m.title.trim());
}

// 帳本操作：全部是純函式。示範網頁（localStorage）和 Google 試算表後端共用同一份。






// budgets { 分類: 每月金額 }，rules { 店名裡的字: 分類 }，ignore { 店名鍵: true } 是「這不是固定扣款」
const empty = () => ({ v: 1, rows: [], learned: {}, skipped: [], budgets: {}, rules: {}, ignore: {} });
const MIN = 6e4;
const hash = (s) => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0; return h.toString(36); };
const isWallet = (app) => /^LINE$|^LINE Pay$|錢包|支付|悠遊付|一卡通|全盈|\bpay\b|px ?pay|wallet|icash|ipass/i.test(app);

// 同一次付款常同時收到「行動支付」和「銀行」兩則通知，要併成一筆。
// 併錯會少記一筆錢，沒併到只是多按一次「不用記」，所以沒有把握就不併，只提醒。
const alike = (r, t) => r.status !== 'dropped' && r.type === t.type && t.amount > 0 && r.amount === t.amount && r.cur === t.cur;
function mergeable(r, t, app) {
  if (r.apps.includes(app) || r.apps.length > 2) return false; // 同一個 App 傳兩則，可能真的買了兩杯
  const wallets = [r.apps.some(isWallet), isWallet(app)];
  if (wallets[0] && wallets[1]) return false; // 兩種行動支付不會是同一次付款
  if (/^\d{4}$/.test(r.card) && /^\d{4}$/.test(t.card) && r.card !== t.card) return false;
  if (shop(r.merchant) && shop(t.merchant)) return sameShop(r.merchant, t.merchant);
  return wallets[0] !== wallets[1]; // 有一邊沒寫店名時，只接受「行動支付加銀行」
}
function twin(rows, t, app) {
  return rows.filter((r) => alike(r, t) && Math.abs(r.at - t.at) <= 5 * MIN && mergeable(r, t, app)).sort((a, b) => Math.abs(a.at - t.at) - Math.abs(b.at - t.at))[0];
}

// 金鑰外流被灌假通知時的上限，免得試算表大到打不開
const MAX_PENDING = 500;
const SKIP = (state, at, app, why) => ({ ...state, skipped: [{ at, app, why }, ...state.skipped].slice(0, 30) });

// how.pasted：使用者自己貼的舊通知。時間可以比較久以前，但沒寫時間的不能拿時間相近來合併
// App 的測試通知用這個店名。它不是真的花費，所以不猜分類、不說重複、也不學
const TRIAL = '嗶一筆測試';
function ingest(state, msg, now, how = {}) {
  const at = Number(msg.at) > 0 && (how.pasted || Math.abs(Number(msg.at) - now) < 30 * 864e5) ? Number(msg.at) : now;
  // 沒有 App 名稱時，從通知內容認是哪家銀行或支付
  const from = sourceOf(clean(`${msg.title || ''} ${msg.body || ''}`));
  let app = appName(msg.app).slice(0, 20) || (from === '貼上' ? '付款通知' : from);
  const p = parse({ ...msg, at });
  if (!p.ok) return { state: SKIP(state, at, app, p.why), result: 'skipped', why: p.why };
  // 銀行也會用 LINE 官方帳號通知。來源要記成銀行，才能和 LINE Pay 那則併在一起
  if (/^line$/i.test(app)) app = /LINE\s*(?:錢包|Pay|Wallet)/i.test(clean(msg.title)) ? 'LINE' : clean(msg.title).slice(0, 20) || 'LINE';
  const same = hash([app, clean(msg.title), clean(msg.body), msg.amount || '', msg.merchant || ''].join('|')) + hash(String(p.amount) + app);
  // 內容一字不差：十秒內是重送，只算一次；超過十秒可能真的又買一次，所以照記並提醒
  const ago = state.rows.flatMap((r) => r.hash.split(' ')).filter((x) => x.split('.')[0] === same).map((x) => Math.abs(parseInt(x.split('.')[1], 36) - at));
  // 收件匣會整份重複匯入。讀不到時間的那幾則只能靠內容認，不然每次都多一筆
  if (how.once && !how.timed && ago.length) return { state, result: 'repeat' };
  if (ago.some((x) => x <= 1e4) && !(how.pasted && !how.timed)) return { state, result: 'repeat' };
  const h = `${same}.${at.toString(36)}`;
  const t = how.pasted && !how.timed ? null : twin(state.rows, p, app);
  if (t) {
    const merchant = shop(p.merchant).length > shop(t.merchant).length || !t.merchant ? p.merchant || t.merchant : t.merchant;
    const s = t.status === 'pending' ? suggest(merchant, state.learned, state.rules) : null;
    const spend = t.type === 'spend' || t.type === 'refund';
    const row = { ...t, merchant: t.status === 'pending' ? merchant : t.merchant, cat: s && spend ? s.cat : t.cat, how: s ? s.how : t.how, why: s ? s.why : t.why, card: t.card || p.card, apps: [...t.apps, app], hash: `${t.hash} ${h}` };
    return { state: put(state, row), result: 'merged', id: t.id };
  }
  if (state.rows.filter((r) => r.status === 'pending').length >= MAX_PENDING) {
    const why = `待確認滿 ${MAX_PENDING} 筆，這筆沒有記`;
    return { state: SKIP(state, at, app, why), result: 'full', why };
  }
  const raw = p.sure && msg.amount != null ? '' : mask(`${clean(msg.title)} ${clean(msg.body)}`).slice(0, 300);
  const double = ago.some((x) => x <= 10 * MIN || how.pasted) || state.rows.some((r) => alike(r, p) && Math.abs(r.at - p.at) <= (r.apps.includes(app) ? 0 : 60 * MIN));
  const flag = [!p.amount ? '沒有讀到金額' : p.hint || (p.sure ? '' : '金額請再看一眼'), double ? '附近有同金額的一筆，可能重複' : '', how.pasted && !how.timed ? (how.dated ? '通知只寫了日期' : '通知沒寫日期，先當成今天') : ''].filter(Boolean).join('。');
  const trial = p.merchant === TRIAL, s = trial ? { cat: '', how: '', why: '' } : suggest(p.merchant, state.learned, state.rules);
  const id = same + at.toString(36);
  const row = { id, hash: h, at: p.at, status: 'pending', type: p.type, amount: p.amount, cur: p.cur, merchant: p.merchant, cat: p.type === 'spend' || p.type === 'refund' ? s.cat : '', how: s.how, why: s.why, card: p.card, apps: [app], claim: false, note: '', raw, flag: trial ? '這是測試，按略過就好' : flag };
  if (how.pasted && !how.timed) row.noTime = true;
  return { state: { ...state, rows: [row, ...state.rows] }, result: 'added', id };
}
const put = (state, row) => ({ ...state, rows: state.rows.map((r) => (r.id === row.id ? row : r)) });

// 備註可能是電話或訂單編號，只遮像卡號的長度
const hideCard = (s) => clean(s).replace(/(?<!\d)\d(?:[ .-]?\d){12,18}(?!\d)/g, (m) => '****' + m.replace(/\D/g, '').slice(-4));
// 分帳：只記別人有誰、還了沒。每人多少由金額算出來，改金額時才不會兜不攏
function tidySplit(s) {
  const p = s && Array.isArray(s.people) ? s.people.slice(0, 19).map((x) => ({ name: clean(x && x.name).slice(0, 12), paid: !!x && x.paid === true })) : [];
  return p.length ? { people: p } : null;
}
// 除不盡的零頭算自己的，台幣不會出現小數
function shares(r) {
  const n = r.type === 'spend' && r.split ? r.split.people.length : 0;
  const unit = r.cur === 'TWD' || r.cur === 'JPY' || r.cur === 'KRW' ? 1 : 100;
  const each = n ? Math.floor((r.amount * unit) / (n + 1)) / unit : 0;
  return { each, mine: Math.round((r.amount - each * n) * 100) / 100 };
}
// 這一筆真正算我花的錢，退款是負的
const cost = (r) => (r.type === 'refund' ? -r.amount : shares(r).mine);
function owed(rows) {
  const by = new Map();
  for (const r of rows) {
    if (r.status !== 'done' || r.type !== 'spend' || !r.split) continue;
    const { each } = shares(r);
    r.split.people.forEach((p, i) => {
      if (p.paid || !each) return;
      const k = `${p.name}|${r.cur}`, o = by.get(k) || { name: p.name, cur: r.cur, total: 0, items: [] };
      o.total = Math.round((o.total + each) * 100) / 100;
      o.items.push({ id: r.id, i, merchant: r.merchant, at: r.at, each });
      by.set(k, o);
    });
  }
  return [...by.values()].map((o) => ({ ...o, items: o.items.sort((a, b) => a.at - b.at) })).sort((a, b) => (a.cur === 'TWD' ? 0 : 1) - (b.cur === 'TWD' ? 0 : 1) || b.total - a.total);
}

const TYPES = ['spend', 'refund', 'transfer', 'income'];
function tidy(patch) {
  const o = {};
  if ('merchant' in patch) o.merchant = mask(patch.merchant).slice(0, 30);
  if ('note' in patch) o.note = hideCard(patch.note).slice(0, 80);
  if ('cat' in patch) o.cat = clean(patch.cat).slice(0, 10);
  if ('claim' in patch) o.claim = patch.claim === true;
  if (TYPES.includes(patch.type)) o.type = patch.type;
  if ('amount' in patch) { const n = Math.round(Number(patch.amount) * 100) / 100; if (n > 0 && n <= 1e8) { o.amount = n; o.flag = ''; } }
  if (Number(patch.at) > 0) o.at = Number(patch.at);
  if ('noTime' in patch) o.noTime = patch.noTime === true;
  if ('split' in patch) o.split = tidySplit(patch.split);
  return o;
}

// 確認後就刪掉通知原文，只留下帳目需要的欄位
function confirm(state, id, patch) {
  const r = state.rows.find((x) => x.id === id);
  if (!r) return { state, error: '找不到這一筆，可能已經處理過了' };
  const fix = tidy(patch || {});
  // 填了讀不懂的金額要擋下來，不能默默沿用舊金額
  if (patch && 'amount' in patch && !('amount' in fix)) return { state, error: '金額要大於 0' };
  const row = { ...r, ...fix, status: 'done', raw: '', flag: '' };
  if (!(row.amount > 0)) return { state, error: '先填金額' };
  const counts = row.type === 'spend' || row.type === 'refund';
  if (counts && !row.cat) return { state, error: '先選一個分類' };
  if (!counts) row.cat = '';
  const changed = r.status !== 'done' || r.cat !== row.cat || r.merchant !== row.merchant;
  const next = { ...put(state, row), learned: counts && changed && row.merchant !== TRIAL ? learn(state.learned, row.merchant, row.cat) : state.learned };
  return { state: resuggest(next, state) };
}
// 學到新習慣或改了規則後，其他待確認的也跟著更新。
// 只動「分類還是當初系統猜的那個」的列，使用者在試算表裡自己改過的不碰
function resuggest(state, before) {
  if (state.learned === before.learned && state.rules === before.rules) return state;
  let hit = false;
  const rows = state.rows.map((r) => {
    if (r.status !== 'pending' || (r.type !== 'spend' && r.type !== 'refund')) return r;
    if (guessOf(r.merchant, before.learned, before.rules, r.items).cat !== r.cat) return r;
    const s = guessOf(r.merchant, state.learned, state.rules, r.items);
    if (s.cat === r.cat && s.how === r.how && s.why === r.why) return r;
    hit = true;
    return { ...r, cat: s.cat, how: s.how, why: s.why };
  });
  return hit ? { ...state, rows } : state;
}
const drop = (state, id) => ({ state: { ...state, rows: state.rows.map((r) => (r.id === id ? { ...r, status: 'dropped', raw: '' } : r)) } });
function addManual(state, patch, now) {
  const p = tidy(patch);
  if (!p.amount) return { state, error: '先填金額' };
  const id = 'm' + hash(`${now}${p.amount}${p.merchant}`) + now.toString(36);
  const s = suggest(p.merchant, state.learned, state.rules);
  return { state: { ...state, rows: [{ id, hash: id, at: now, status: 'pending', type: 'spend', cur: 'TWD', merchant: '', cat: s.cat, how: s.how, why: s.why, card: '', apps: ['手動'], claim: false, note: '', raw: '', flag: '', ...p }, ...state.rows] }, id };
}

// 統計只算台幣；外幣另外列出，不亂套匯率。month 從 0 起算
function summary(rows, year, month) {
  const a = fromTw(year, month + 1, 1), b = fromTw(year, month + 2, 1);
  const R = rows.filter((r) => r.status === 'done' && r.at >= a && r.at < b && (r.type === 'spend' || r.type === 'refund'));
  const cats = {}, foreign = {};
  let total = 0, claim = 0;
  for (const r of R) {
    const v = cost(r);
    if (r.cur !== 'TWD') { foreign[r.cur] = (foreign[r.cur] || 0) + v; continue; }
    if (r.claim) { claim += v; continue; } // 代墊會拿回來，不算自己的花費
    total += v;
    cats[r.cat] = (cats[r.cat] || 0) + v;
  }
  const cent = (n) => Math.round(n * 100) / 100; // 小數相加會有誤差
  Object.keys(foreign).forEach((c) => { foreign[c] = cent(foreign[c]); });
  Object.keys(cats).forEach((c) => { cats[c] = cent(cats[c]); });
  return { total: cent(total), claim: cent(claim), foreign, count: R.length, cats: Object.entries(cats).sort((x, y) => y[1] - x[1]) };
}
// 貼上時會被當成公式的要擋；店名像「1-2」或「0012」也要擋，不然會變成日期或掉了零
const cell = (v, text) => { let s = String(v == null ? '' : v).replace(/[\t\r\n]+/g, ' '); if ((/^[=+\-@"]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) || (text && /^(?:0\d|\d+[-/]\d)/.test(s))) s = "'" + s; return s; };
const TYPE_NAME = { spend: '支出', refund: '退款', transfer: '轉帳', income: '收入' };
function tsv(rows) {
  return [['時間', '類型', '店家', '分類', '幣別', '金額', '報帳', '備註'], ...rows.map((r) => [stampOf(r.at), TYPE_NAME[r.type], r.merchant, r.cat, r.cur, r.amount, r.claim ? '是' : '', r.note])].map((r) => r.map((v, i) => cell(v, i === 2 || i === 3 || i === 7)).join('\t')).join('\n');
}

// CSV 給 Excel 和其他記帳工具用。開頭的 BOM 讓 Excel 認出是 UTF-8，不然中文會變亂碼
function csv(rows) {
  const q = (v) => (/[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const who = (r) => (r.split ? r.split.people.map((p, i) => `${p.name || `朋友${i + 1}`}${p.paid ? '已還' : '未還'}`).join('、') : '');
  const text = [2, 3, 8, 9, 11];
  return '\ufeff' + [['時間', '類型', '店家', '分類', '幣別', '金額', '自己負擔', '報帳', '分帳', '備註', '發票號碼', '買了什麼'], ...rows.map((r) => [stampOf(r.at), TYPE_NAME[r.type], r.merchant, r.cat, r.cur, r.amount, r.claim ? 0 : r.type === 'spend' ? cost(r) : '', r.claim ? '是' : '', who(r), r.note, r.inv || '', (r.items || []).map(([n, v]) => `${n} ${v}`).join('、')])].map((r) => r.map((v, i) => q(cell(v, text.includes(i)))).join(',')).join('\r\n');
}

// 貼上一大段文字，逐則處理。每一則的結果都要回報，不能默默丟掉
function pasteAll(state, text, now) {
  let s = state;
  const log = [];
  for (const body of splitNotices(text)) {
    const when = pastedAt(clean(body), now);
    const r = ingest(s, { app: sourceOf(body), title: '', body, at: when ? when.at : now }, now, { pasted: true, dated: !!when, timed: !!when && when.timed });
    s = r.state;
    const row = r.id && s.rows.find((x) => x.id === r.id);
    log.push({ result: r.result, why: r.why || '', id: r.id || '', amount: row ? row.amount : 0, merchant: row ? row.merchant : '' });
  }
  return { state: s, log };
}
// 載具發票。編號就是發票號碼，同一份匯入幾次都不會重複
function addInvoices(state, text, now) {
  const { list, bad } = readInvoices(text), log = { kind: 'invoice', read: list.length, bad, added: 0, paired: 0, known: 0, voided: 0, full: 0 };
  const byInv = new Map(state.rows.filter((r) => r.inv).map((r) => [r.inv, r])), change = new Map(), fresh = [];
  const news = [];
  for (const o of list) {
    const r = byInv.get(o.inv);
    if (o.void) {
      // 之前記過、後來作廢的，要拿回來請使用者決定。只問一次
      if (r && r.status !== 'dropped' && !r.voided) { change.set(r.id, { ...r, status: 'pending', voided: true, flag: '這張發票後來作廢了，退掉的話就按不用記' }); log.voided++; }
      continue;
    }
    if (r) { log.known++; if (!r.items && o.items) change.set(r.id, { ...r, items: o.items }); continue; }
    if (o.amount > 0 && o.at <= now + 864e5) news.push(o);
  }
  const got = pairInvoices(news, state.rows);
  let room = MAX_PENDING - state.rows.filter((r) => r.status === 'pending').length;
  news.forEach((o, i) => {
    const extra = { inv: o.inv, ...(o.items ? { items: o.items } : {}) }, r = got.get(i);
    if (r) {
      const named = r.status === 'pending' && !shop(r.merchant) ? { merchant: o.name } : {}, s = named.merchant ? guessOf(o.name, state.learned, state.rules, o.items) : null;
      change.set(r.id, { ...r, ...extra, ...named, ...(s && !r.cat ? { cat: s.cat, how: s.how, why: s.why } : {}) });
      log.paired++; return;
    }
    if (room <= 0) { log.full++; return; }
    room--; log.added++;
    const s = guessOf(o.name, state.learned, state.rules, o.items), id = 'i' + o.inv.toLowerCase();
    const row = { id, hash: id, at: o.at, status: 'pending', type: 'spend', amount: o.amount, cur: 'TWD', merchant: o.name, cat: s.cat, how: s.how, why: s.why, card: '', apps: ['載具發票'], claim: false, note: '', raw: '', flag: '', noTime: true, ...extra };
    fresh.push(maybeSame(state.rows, row).length ? { ...row, flag: '附近有金額很像的一筆，可能是同一筆' } : row);
  });
  if (!change.size && !fresh.length) return { state, ...log };
  return { state: { ...state, rows: [...fresh.reverse(), ...state.rows.map((r) => change.get(r.id) || r)] }, ...log };
}
// iPhone 收件匣。整個檔案每次都從頭讀，記過的靠時間和內容認出來
function addInbox(state, text, now) {
  const log = { kind: 'inbox', read: 0, added: 0, merged: 0, repeat: 0, skipped: 0, full: 0 };
  let s = state;
  for (const m of readInbox(text, now)) {
    log.read++;
    const r = ingest(s, { app: m.app, title: m.title, body: m.body, at: m.at || now }, now, { pasted: true, dated: m.at > 0, timed: m.timed, once: true });
    s = r.state; log[r.result]++;
  }
  return { state: s, ...log };
}
function bringIn(state, text, now) {
  const kind = kindOf(text);
  return kind === 'invoice' ? addInvoices(state, text, now) : kind === 'inbox' ? addInbox(state, text, now) : { ...pasteAll(state, text, now), kind };
}
// 一家店一次確認。只收還在待確認、有金額的，其他的留著讓人自己看
function batch(state, ids, cat) {
  if (!CATS.includes(cat)) return { state, error: '先選一個分類' };
  let s = state, n = 0;
  for (const id of Array.isArray(ids) ? ids.slice(0, MAX_PENDING) : []) {
    const r = s.rows.find((x) => x.id === id);
    if (!r || r.status !== 'pending' || !(r.amount > 0)) continue;
    const next = confirm(s, id, { cat }); if (next.error) continue;
    s = next.state; n++;
  }
  return n ? { state: s, n } : { state, error: '這幾筆已經處理過了' };
}
// 使用者說是同一筆：留下 into，把發票和品項搬過去，另一筆收掉。金額照付款那筆，因為那才是真的付出去的
function join(state, id, into) {
  const a = state.rows.find((x) => x.id === id), b = state.rows.find((x) => x.id === into);
  if (!a || !b || a === b || (a.inv && b.inv) || a.status === 'dropped' || b.status === 'dropped') return { state, error: '這兩筆沒辦法合併' };
  const pay = a.inv ? b : a, card = b.card || a.card, items = b.items || a.items;
  const row = { ...b, inv: b.inv || a.inv, ...(items ? { items } : {}), amount: pay.amount, at: pay.at, ...(pay.noTime ? {} : { noTime: false }), merchant: b.merchant || a.merchant, card, apps: [...new Set([...b.apps, ...a.apps])].slice(0, 4), flag: b.status === 'pending' ? '' : b.flag };
  return { state: put(put(state, { ...a, status: 'dropped', raw: '' }), row) };
}
// 對帳補進來的。編號由帳單內容算出，同一份帳單貼兩次、在兩台裝置各貼一次，都不會重複
function addLines(state, lines, now) {
  let rows = state.rows, n = 0;
  const seen = new Set(rows.map((r) => r.id));
  let left = MAX_PENDING - rows.filter((r) => r.status === 'pending').length;
  for (const l of Array.isArray(lines) ? lines.slice(0, 1000) : []) {
    const p = tidy({ merchant: l.desc, amount: Math.abs(Number(l.amount)), at: l.at }), id = clean(l.id).slice(0, 40);
    if (!id || seen.has(id) || !p.amount || !p.at || left <= 0) continue;
    seen.add(id); left--; n++;
    const s = suggest(p.merchant, state.learned, state.rules);
    rows = [{ id, hash: id, status: 'pending', type: Number(l.amount) < 0 ? 'refund' : 'spend', cur: 'TWD', cat: s.cat, how: s.how, why: s.why, card: '', apps: ['帳單'], claim: false, note: '', raw: '', noTime: true, ...p, flag: '帳單補的，日期可能是入帳日' }, ...rows];
  }
  return { state: n ? { ...state, rows } : state, n, full: left <= 0 };
}

// 復原確認時，那次學到的習慣也要退回。只有習慣還停在那次確認後的樣子才退，之後又改過就不動
function counts(o) {
  const out = {};
  if (o && typeof o === 'object' && !Array.isArray(o)) for (const [c, n] of Object.entries(o)) if (c !== '__proto__' && Number.isFinite(n) && n > 0) out[clean(c).slice(0, 10)] = n;
  return out;
}
function forget(learned, habit) {
  const key = habit && shop(habit.name);
  if (!key || !Object.prototype.hasOwnProperty.call(learned, key)) return learned;
  const before = counts(habit.before), had = Object.keys(before).length > 0;
  const after = learn(had ? { [key]: before } : {}, habit.name, clean(habit.cat))[key];
  if (JSON.stringify(after) !== JSON.stringify(learned[key])) return learned;
  const next = { ...learned };
  if (had) next[key] = before; else delete next[key];
  return next;
}

// 新規則是使用者剛剛講的話，要立刻算數，所以和它衝突的舊習慣要拿掉
function setRule(state, word, cat) {
  const w = ruleKey(word), rules = { ...state.rules };
  if (!w || w === '__proto__') return { state, error: '先填店名裡會出現的字' };
  if (!cat) { delete rules[w]; return { state: resuggest({ ...state, rules }, state), dropped: 0 }; }
  if (!CATS.includes(cat)) return { state, error: '先選一個分類' };
  if (!Object.prototype.hasOwnProperty.call(rules, w) && Object.keys(rules).length >= 200) return { state, error: '規則最多 200 條' };
  rules[w] = cat;
  const old = Object.entries(state.learned), keep = old.filter(([k, c]) => !k.includes(w) || Object.entries(c).sort((x, y) => y[1] - x[1])[0][0] === cat);
  return { state: resuggest({ ...state, rules, learned: keep.length === old.length ? state.learned : Object.fromEntries(keep) }, state), dropped: old.length - keep.length };
}
// 規則和習慣可以單獨匯出，分享給別人時不會帶到任何一筆帳
const exportLearned = (state) => JSON.stringify({ app: 'beep-rules', v: 1, rules: state.rules, learned: state.learned }, null, 1);
function importLearned(state, data) {
  if (!data || data.app !== 'beep-rules') return { state, error: '這不是嗶一筆的規則檔' };
  const rules = { ...state.rules }, learned = { ...state.learned };
  let n = 0;
  for (const [w, c] of Object.entries(data.rules || {}).slice(0, 200)) { const k = ruleKey(w); if (k && k !== '__proto__' && CATS.includes(c)) { rules[k] = c; n++; } }
  for (const [w, c] of Object.entries(data.learned || {}).slice(0, 5000)) {
    const k = shop(w), v = Object.fromEntries(Object.entries(counts(c)).filter(([x]) => CATS.includes(x)));
    if (k && k !== '__proto__' && Object.keys(v).length) { learned[k] = v; n++; }
  }
  return n ? { state: resuggest({ ...state, rules, learned }, state), n } : { state, error: '檔案裡沒有可以用的規則' };
}

// 介面能做的所有操作都從這裡進來，前後端行為才會一致
function apply(state, op, a, now) {
  if (op === 'confirm') return confirm(state, a.id, a.patch);
  if (op === 'drop') return drop(state, a.id);
  if (op === 'add') return addManual(state, a.patch || {}, now);
  if (op === 'paste') return pasteAll(state, a.text, now);
  if (op === 'bring') return bringIn(state, a.text, now);
  if (op === 'batch') return batch(state, a.ids, a.cat);
  if (op === 'join') return join(state, a.id, a.into);
  if (op === 'lines') return addLines(state, a.lines, now);
  if (op === 'fix') {
    // 金額和帳單不同：改成帳單的數字，但仍然要使用者確認
    const r = state.rows.find((x) => x.id === a.id), p = tidy({ amount: a.amount });
    if (!r || !p.amount) return { state, error: '沒辦法改這一筆' };
    return { state: put(state, { ...r, amount: p.amount, cur: 'TWD', status: 'pending', flag: `已改成帳單的金額，原本記的是 ${r.cur === 'TWD' ? '' : r.cur + ' '}${r.amount.toLocaleString('en-US')}` }) };
  }
  if (op === 'paid') {
    const r = state.rows.find((x) => x.id === a.id);
    if (!r || !r.split || !r.split.people[a.i]) return { state, error: '找不到這個人' };
    return { state: put(state, { ...r, split: { people: r.split.people.map((p, i) => (i === a.i ? { ...p, paid: a.on === true } : p)) } }) };
  }
  if (op === 'budget') {
    const n = Math.round(Number(a.amount)), b = { ...state.budgets };
    if (!CATS.includes(a.cat) || !(n >= 0 && n <= 1e7)) return { state, error: '預算要填 0 以上的數字' };
    if (n) b[a.cat] = n; else delete b[a.cat];
    return { state: { ...state, budgets: b } };
  }
  if (op === 'rule') return setRule(state, a.word, a.cat);
  if (op === 'habit') {
    const key = String(a.key || ''), next = { ...state.learned };
    if (!Object.prototype.hasOwnProperty.call(next, key)) return { state, error: '找不到這個習慣' };
    if (CATS.includes(a.cat)) next[key] = { [a.cat]: 1 }; else delete next[key];
    return { state: resuggest({ ...state, learned: next }, state) };
  }
  if (op === 'ignore') {
    const g = { ...state.ignore }, k = shop(a.name);
    if (!k || k === '__proto__') return { state, error: '沒有店名' };
    if (a.on) g[k] = true; else delete g[k];
    return { state: { ...state, ignore: g } };
  }
  if (op === 'learned') return importLearned(state, a.data);
  if (op === 'ingest') return ingest(state, a.msg || {}, now);
  if (op === 'undo') {
    // 復原只還原那一筆；用傳回的舊資料，但一樣要經過欄位整理
    const o = a.row || {}, r = state.rows.find((x) => x.id === o.id);
    if (!r || !['pending', 'done', 'dropped'].includes(o.status)) return { state, error: '沒辦法復原' };
    // 舊資料沒有的新欄位要明確還原成沒有，不然復原後分帳還留著
    const back = { inv: invOf(o.inv) || undefined, items: tidyItems(o.items) || undefined, voided: o.voided === true || undefined, apps: Array.isArray(o.apps) ? o.apps.slice(0, 4).map((x) => clean(x).slice(0, 20)) : r.apps };
    const row = { ...r, ...back, ...tidy({ split: null, noTime: false, ...o }), cur: /^[A-Z]{3}$/.test(o.cur) ? o.cur : r.cur, status: o.status, raw: mask(o.raw || '').slice(0, 300), flag: String(o.flag || '').replace(/\d{9,}/g, '****').slice(0, 80), amount: Number(o.amount) >= 0 ? Number(o.amount) : r.amount };
    return { state: resuggest({ ...put(state, row), learned: forget(state.learned, a.habit) }, state) };
  }
  return { state, error: '不支援的操作' };
}

function beepRead(text) { const p = parse(JSON.parse(text)); return JSON.stringify(p.ok ? { ok: true, amount: p.amount, merchant: p.merchant } : { ok: false, why: p.why }); }
