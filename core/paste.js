// 沒接手機也能用：把貼上的一大段文字切成一則一則通知。
// 切錯的後果不一樣：切太細會多一則「不是交易」，沒切開會漏記一筆。所以看到第二個付款金額就切。
import { parse, clean, amounts } from './parse.js';
import { dateAt, tw, DAY } from './time.js';

const SOURCES = [
  ['LINE Pay', /LINE\s*(?:Pay|錢包|Wallet)/i], ['街口支付', /街口/], ['悠遊付', /悠遊付/], ['全支付', /全支付/], ['全盈+PAY', /全盈/], ['一卡通', /一卡通|iPASS/i],
  ['玉山銀行', /玉山/], ['國泰世華', /國泰/], ['中國信託', /中國信託|中信/], ['台新銀行', /[台臺]新/], ['富邦銀行', /富邦/], ['永豐銀行', /永豐/], ['第一銀行', /第一銀行|第一商銀/],
  ['華南銀行', /華南/], ['兆豐銀行', /兆豐/], ['聯邦銀行', /聯邦/], ['台灣銀行', /[台臺]灣銀行/], ['郵局', /郵局|郵政/], ['將來銀行', /將來銀行/], ['LINE Bank', /LINE\s*Bank/i], ['Apple Pay', /Apple\s*Pay/i],
];
// 先看最前面的字，因為店名裡也可能有「富邦」「第一」
export const sourceOf = (text) => {
  const head = text.slice(0, 24).replace(/(?:商店|店家|特店).*$/s, '');
  const hit = SOURCES.find(([, re]) => re.test(head)) || (/銀行|信用卡|金融卡|末四碼/.test(text) ? ['銀行'] : null);
  return hit ? hit[0] : '貼上';
};

// 貼上的多半是舊通知，所以容許一年內的日期。只有日期沒有時間也收，但會標記 noTime，統計時段時不算它
export function pastedAt(text, now) {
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

export function splitNotices(input) {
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
