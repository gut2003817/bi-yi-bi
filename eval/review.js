// 審查集：由沒參與開發的審查者讀完程式後，刻意針對弱點寫的通知。全部是虛構內容，不是真實銀行樣本。
// 它是用來找錯的，不代表平常會遇到的比例，也不和 data.js 的測試集數字合併。
// 首跑結果在 review-first-run.txt；之後規則照著它修過，所以現在的分數不能當成獨立成績。
import { pathToFileURL } from 'node:url';
import { parse } from '../core/parse.js';
import { empty, ingest } from '../core/ledger.js';
import { shop } from '../core/classify.js';

const at = Date.parse('2026-12-24T20:00:00+08:00');
const S = 1000, M = 60 * S;

// 單則：[說明, 標題, 內文, 預期]。預期 null 代表不該記；店家寫 undefined 代表不檢查；最後的 true 代表必須提醒再看一眼
export const single = [
  ['全形冒號', '', '消費金額：350元，商店：路易莎咖啡', ['spend', 350, 'TWD', '路易莎咖啡']],
  ['全形冒號加餘額', '', '扣款金額：120元，帳戶餘額 8,231 元', ['spend', 120, 'TWD']],
  ['全形數字', '', '您的信用卡消費１，２８０元', ['spend', 1280, 'TWD']],
  ['全形逗號後接日期', '', '信用卡消費350，12/24 19:05，商店：全聯', ['spend', 350, 'TWD', '全聯']],
  ['半形逗號後接日期', '', '刷卡NT$350,12/24 19:05', ['spend', 350, 'TWD']],
  ['日期緊接消費', '', '12/24消費350元', ['spend', 350, 'TWD']],
  ['金額緊接日期', '', '消費350元12/24 19:05於全家便利商店', ['spend', 350, 'TWD']],
  ['中文日期緊接金額', '', '12月24日消費1,250元', ['spend', 1250, 'TWD']],
  ['八碼日期', '', '20261224 1905 刷卡成功 NT$500', ['spend', 500, 'TWD']],
  ['點分隔日期', '', '2026.12.24 19:05 消費 88 元', ['spend', 88, 'TWD']],
  ['只有標題有金額', '付款成功 NT$120', '路易莎咖啡 台科店', ['spend', 120, 'TWD']],
  ['標題有金額，內文只有卡號', '您消費了 1,560 元', '卡號末四碼 4321', ['spend', 1560, 'TWD']],
  ['小數台幣', '', '消費 NT$120.50，商店：美廉社', ['spend', 120.5, 'TWD', '美廉社']],
  ['美金小數', '', '國外刷卡 USD 9.99，商店：NOTION', ['spend', 9.99, 'USD', 'NOTION']],
  ['美金符號', '', '您的卡片消費 US$1,234.56', ['spend', 1234.56, 'USD']],
  ['泰銖', '', '國外交易 THB 350.00，商店：BIG C', ['spend', 350, 'THB', 'BIG C']],
  ['英鎊', '', '海外消費 GBP 12.40，商店：TESCO', ['spend', 12.4, 'GBP', 'TESCO']],
  ['日圓寫在後面', '', '海外消費 1,540日圓，商店：LAWSON', ['spend', 1540, 'JPY', 'LAWSON']],
  ['日元寫法', '', '海外刷卡 2,000日元', ['spend', 2000, 'JPY']],
  ['人民幣', '', '海外消費 人民幣 88 元', ['spend', 88, 'CNY']],
  ['外幣加折合台幣', '', '消費 EUR 35.50，折合新臺幣 1,250 元', ['spend', 35.5, 'EUR']],
  ['台幣寫在外幣前', '', '刷卡約新臺幣 650 元（USD 20.00）', ['spend', 20, 'USD']],
  ['分期，總額在前', '', '分期消費 NT$12,000，分 12 期，每期 NT$1,000', ['spend', 12000, 'TWD']],
  ['分期，每期在前', '', '分期交易成功，每期金額 NT$1,000，共 12 期，總金額 NT$12,000', ['spend', 12000, 'TWD']],
  ['分期入帳', '', '信用卡分期付款第 3 期 NT$1,000 已入帳', ['spend', 1000, 'TWD']],
  ['預授權', '', '預授權 NT$1,500，商店：台灣中油', ['spend', 1500, 'TWD', '台灣中油', true]],
  ['預授權取消', '', '預授權 NT$1,500 已取消，不會請款', null],
  ['部分退款', '', '原消費 NT$1,000，已退款 NT$300', ['refund', 300, 'TWD']],
  ['退款附原金額', '', '退款 NT$300 成功（原交易金額 NT$1,000）', ['refund', 300, 'TWD']],
  ['負號退款', '', '退刷通知 -NT$450，商店：UNIQLO', ['refund', 450, 'TWD', 'UNIQLO']],
  ['說明文字提到取消交易', '', '消費 NT$500，商店：全聯。如需取消交易請洽客服', ['spend', 500, 'TWD', '全聯']],
  ['說明文字提到驗證碼', '', '您的信用卡消費 NT$500，商店：全聯。本行不會要求您提供驗證碼', ['spend', 500, 'TWD', '全聯']],
  ['驗證碼混在消費文字', '', '您正在網路消費 NT$500，482913，請勿將驗證碼告知他人', null],
  ['折抵後金額', '', '付款完成，折抵後金額 NT$450，原價 NT$500', ['spend', 450, 'TWD']],
  ['優惠後付款', '', '優惠後付款 NT$85，獲得 10 點', ['spend', 85, 'TWD']],
  ['額度寫在前面', '', '可用額度：NT$50,000，本次消費：NT$200', ['spend', 200, 'TWD']],
  ['累計寫在前面', '', '本月累計消費 NT$12,000，本次消費 NT$300', ['spend', 300, 'TWD']],
  ['電信帳單已扣款', '', '您的電信帳單已自動扣款成功 NT$599', ['spend', 599, 'TWD']],
  ['繳信用卡', '', '您已付款信用卡帳款 8,420 元', ['transfer', 8420, 'TWD']],
  ['繳卡費', '', '信用卡費 NT$8,420 扣款成功', ['transfer', 8420, 'TWD']],
  ['錢包儲值', 'LINE Pay Money', '儲值 1,000 元成功', ['transfer', 1000, 'TWD']],
  ['儲值並附餘額', '', '悠遊卡加值成功，餘額 1,320 元，本次加值 500 元', ['transfer', 500, 'TWD']],
  ['英文通知', 'Transaction alert', 'You spent TWD 320 at STARBUCKS on card ending 4321', ['spend', 320, 'TWD', 'STARBUCKS']],
  ['店名含數字', '', '消費 NT$65，商店：85度C 公館店', ['spend', 65, 'TWD', '85度C 公館店']],
  ['店名像日期', '', '消費 NT$90，商店：1-2 小吃', ['spend', 90, 'TWD', '1-2 小吃']],
  ['滿額廣告', '', '今日付款滿 NT$500 現折 NT$50，點我看通知', null],
  ['付款提醒', '', '提醒您明天將扣款 NT$390（Netflix）', null],
  ['卡號後面沒有金額', '', '您的卡片末四碼 4321 消費成功', ['spend', 0, 'TWD', undefined, true]],
];

const line = (body, t = 0) => ({ app: 'LINE', title: 'LINE錢包', body, at: at + t });
const bank = (body, t = 0, app = '甲銀行') => ({ app, title: '消費通知', body, at: at + t });
// 連續：[說明, 通知清單, 應有幾筆, 是否要有「可能重複」提醒]
export const series = [
  ['行動支付加銀行', [line('LINE Pay 付款 NT$ 85 付款完成。 商店名稱: 八方雲集'), bank('末四碼1234消費 NT$85，商店:連加*八方雲集', 30 * S)], 1, false],
  ['行動支付加銀行，銀行沒寫店名', [line('LINE Pay 付款 NT$ 85 付款完成。 商店名稱: 八方雲集'), bank('末四碼1234消費 NT$85', 30 * S)], 1, false],
  ['同店一分鐘內連買兩次，內容一字不差', [bank('消費 NT$60，商店:清心'), bank('消費 NT$60，商店:清心', 60 * S)], 2, true],
  ['兩秒內重送', [bank('消費 NT$60，商店:清心'), bank('消費 NT$60，商店:清心', 2 * S)], 1, false],
  ['兩秒內重送，剛好跨過兩分鐘的界線', [bank('消費 NT$60，商店:清心', -S), bank('消費 NT$60，商店:清心', S)], 1, false],
  ['兩家銀行都沒寫店名', [bank('消費 NT$100'), bank('消費 NT$100', 2 * M, '乙銀行')], 2, true],
  ['同店同金額但卡片不同', [bank('末四碼1111消費 NT$150，商店:清心'), bank('末四碼2222消費 NT$150，商店:清心', 2 * M, '乙銀行')], 2, true],
  ['銀行通知晚二十分鐘，內文沒寫時間', [line('LINE Pay 付款 NT$ 85 付款完成。 商店名稱: 八方雲集'), bank('消費 NT$85，商店:八方雲集', 20 * M)], 2, true],
  ['銀行通知晚三小時，內文有寫時間', [line('LINE Pay 付款 NT$ 85 付款完成。 商店名稱: 八方雲集'), bank('12/24 20:01 消費 NT$85，商店:八方雲集', 180 * M)], 1, false],
  ['兩杯飲料，兩邊各兩則', [line('LINE Pay 付款 NT$ 60 付款完成。 商店名稱: 清心'), line('LINE Pay 付款 NT$ 60 付款完成。 商店名稱: 清心', 60 * S), bank('消費 NT$60，商店:清心', 70 * S), bank('消費 NT$60，商店:清心', 90 * S)], 2, true],
  ['附近有別家同金額，仍要併到對的那筆', [line('LINE Pay 付款 NT$ 60 付款完成。 商店名稱: 清心'), line('LINE Pay 付款 NT$ 60 付款完成。 商店名稱: 八方雲集', 60 * S), bank('消費 NT$60，商店:清心', 90 * S)], 2, false],
  ['買完馬上退', [bank('消費 NT$399，商店:UNIQLO'), bank('退刷 NT$399，商店:UNIQLO', 60 * S)], 2, false],
];

export function runSingle([, title, body, want]) {
  const g = parse({ title, body, at });
  if (!want) return { ok: !g.ok, got: g.ok ? [g.type, g.amount, g.cur, g.merchant] : g.why };
  const got = g.ok ? [g.type, g.amount, g.cur, g.merchant, g.sure] : g.why;
  const ok = g.ok && g.type === want[0] && g.amount === want[1] && g.cur === want[2] && (want[3] === undefined || shop(g.merchant) === shop(want[3])) && (!want[4] || !g.sure);
  return { ok, got };
}
export function runSeries([, list, rows, warn]) {
  const s = list.reduce((x, m) => ingest(x, m, m.at).state, empty());
  const got = [s.rows.length, s.rows.some((r) => /重複/.test(r.flag))];
  return { ok: got[0] === rows && got[1] === warn, got };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  for (const [name, list, run, want] of [['單則', single, runSingle, (c) => c[3]], ['連續', series, runSeries, (c) => c.slice(2)]]) {
    const R = list.map((c) => [c, run(c)]);
    R.filter((r) => !r[1].ok).forEach(([c, r]) => console.log(`  ✗ ${c[0]}\n     得到 ${JSON.stringify(r.got)} 應為 ${JSON.stringify(want(c))}`));
    console.log(`審查集${name} ${list.length} 則：通過 ${R.filter((r) => r[1].ok).length}/${list.length}`);
  }
}
