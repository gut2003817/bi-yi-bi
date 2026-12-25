// 全部用台灣時間。Apps Script 的專案時區、使用者出國時的手機時區都可能不是台北，
// 照執行環境換算的話，同一筆帳會在不同裝置落在不同天、不同月。台灣沒有日光節約時間，固定加八小時就對
const TW = 8 * 36e5;
export const DAY = 864e5;
const two = (n) => String(n).padStart(2, '0');
export function tw(t) {
  const d = new Date(t + TW);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), h: d.getUTCHours(), mi: d.getUTCMinutes(), dow: d.getUTCDay() };
}
export const fromTw = (y, m, d, h = 0, mi = 0) => Date.UTC(y, m - 1, d, h, mi) - TW;
export const daysIn = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
export const monthOf = (t) => { const p = tw(t); return `${p.y}-${two(p.m)}`; };
export const dayOf = (t) => { const p = tw(t); return `${p.y}-${two(p.m)}-${two(p.d)}`; };
export const stampOf = (t) => { const p = tw(t); return `${dayOf(t)} ${two(p.h)}:${two(p.mi)}`; };
// '2026-12' 往前或往後幾個月
export function addMonths(ym, n) {
  const [y, m] = ym.split('-').map(Number), i = y * 12 + m - 1 + n;
  return `${Math.floor(i / 12)}-${two((i % 12) + 1)}`;
}
export function monthSpan(ym) {
  const [y, m] = ym.split('-').map(Number);
  return { y, m, days: daysIn(y, m), from: fromTw(y, m, 1), to: fromTw(y, m + 1, 1) };
}
// 把日期拆出來檢查，2/31 這種不存在的日期回傳 NaN
export function dateAt(y, m, d, h = 0, mi = 0) {
  return y > 1990 && y < 2200 && m >= 1 && m <= 12 && d >= 1 && d <= daysIn(y, m) && h >= 0 && h < 24 && mi >= 0 && mi < 60 ? fromTw(y, m, d, h, mi) : NaN;
}
