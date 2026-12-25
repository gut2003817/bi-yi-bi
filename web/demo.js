// 示範帳本：全部虛構，只在記憶體裡，不會存也不會同步
import { empty, addManual, confirm, ingest, apply } from '../core/ledger.js';
import { DAY, tw, fromTw, monthOf, addMonths, monthSpan } from '../core/time.js';

export const SAMPLES = [
  { app: 'LINE', title: 'LINE錢包', body: 'LINE Pay 付款 NT$ {a} 付款完成。 商店名稱: {s} 回饋: 1 點', s: ['統一超商-天鑫', '迷客夏-公館店', '巷口牛肉麵店'], a: [35, 65, 140] },
  { app: '示範銀行', title: '消費通知', body: '您的信用卡末四碼1234消費新臺幣{a}元，商店:{s}', s: ['全聯福利中心', '台灣高鐵', '小日子選物'], a: [286, 700, 520] },
  { app: '示範支付', title: '付款成功', body: '付款成功 ${a}，店家：{s}，獲得回饋 1 元', s: ['路易莎咖啡', '阿義小館', '學校影印部'], a: [75, 110, 48] },
];
export const fill = (t, i) => ({ app: t.app, title: t.title, body: t.body.replace('{a}', t.a[i].toLocaleString('en-US')).replace('{s}', t.s[i]) });

export function demoBook(now) {
  let s = empty();
  const add = (y, m, d, h, merchant, amount, cat, more) => {
    const at = fromTw(y, m, d, h, (d * 7) % 60);
    if (at > now - 36e5 || d > monthSpan(monthOf(fromTw(y, m, 1))).days) return;
    const r = addManual(s, { merchant, amount, at }, at);
    s = confirm(r.state, r.id, { cat, ...more }).state;
  };
  const thisMonth = monthOf(now);
  for (let back = 3; back >= 0; back--) {
    const ym = addMonths(thisMonth, -back), { y, m, days } = monthSpan(ym);
    add(y, m, 1, 9, '房東轉帳', 6500, '住家帳單');
    add(y, m, 2, 10, 'iCloud', 30, '娛樂訂閱');
    add(y, m, 3, 10, 'Spotify', back > 1 ? 149 : 168, '娛樂訂閱');
    add(y, m, 6, 11, 'Netflix', 390, '娛樂訂閱');
    add(y, m, 8, 9, '中華電信', 499, '住家帳單');
    for (let d = 1; d <= days; d++) {
      const dow = tw(fromTw(y, m, d, 12)).dow, k = d + m * 3;
      if (dow > 0 && dow < 6) add(y, m, d, 12, ['自助餐', '八方雲集', '阿義小館', '學校餐廳'][k % 4], 85 + (k * 13) % 45, '餐飲');
      if (dow === 1 || dow === 3) add(y, m, d, 9, '路易莎咖啡-台科店', [60, 75, 75, 90][k % 4], '咖啡飲料');
      if (dow === 5) add(y, m, d, 19, back ? '巷口牛肉麵店' : ['燒肉小聚', '石二鍋', '居酒屋'][k % 3], back ? 150 : 420 + (k * 31) % 160, '餐飲');
      if (dow === 6) add(y, m, d, 16, '全聯福利中心', 230 + (k * 37) % 190, '生活用品');
      if (dow === 2) add(y, m, d, 20, '統一超商-天鑫', 45 + (k * 11) % 50, '超商');
      if (d === 4 || d === 18) add(y, m, d, 18, '悠遊卡加值', 500, '交通');
      if (d === 14) add(y, m, d, 15, back % 2 ? '博客來' : '小日子選物', back % 2 ? 380 : 620, back % 2 ? '學習' : '購物');
    }
  }
  const t = tw(now - 3 * DAY), u = tw(now - 6 * DAY);
  add(t.y, t.m, t.d, 20, '慶生火鍋', 2004, '餐飲', { split: { people: [{ name: '小安', paid: true }, { name: '阿哲', paid: false }, { name: '小米', paid: false }] } });
  add(u.y, u.m, u.d, 14, '學校影印部', 160, '學習', { claim: true, note: '課程講義' });
  for (const [cat, amount] of [['餐飲', 5000], ['咖啡飲料', 700], ['生活用品', 1500], ['購物', 1000]]) s = apply(s, 'budget', { cat, amount }, now).state;
  const H = 36e5;
  s = ingest(s, { ...fill(SAMPLES[2], 1), at: now - 3 * H }, now).state;
  s = ingest(s, { ...fill(SAMPLES[1], 2), at: now - 2 * H }, now).state;
  s = ingest(s, { ...fill(SAMPLES[0], 0), at: now - H }, now).state;
  s = ingest(s, { app: '示範銀行', title: '安全通知', body: '您的驗證碼為 482913', at: now - H }, now).state;
  return ingest(s, { app: '示範銀行', title: '消費通知', body: '您的信用卡末四碼1234消費新臺幣35元，商店:連加*統一超商-天鑫', at: now - H + 3e4 }, now).state;
}
export const DEMO_BILL = (now) => {
  const d = (n) => { const p = tw(now - n * DAY); return `${p.y}/${p.m}/${p.d}`; };
  return `消費日,說明,卡號末四碼,新臺幣金額\n${d(1)},小日子選物,1234,520\n${d(2)},台灣高鐵,1234,700\n${d(0)},統一超商-天鑫,1234,35\n${d(3)},慶生火鍋,1234,2040\n${d(9)},蝦皮購物,1234,349`;
};
