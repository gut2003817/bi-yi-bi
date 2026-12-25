import { parse } from '../core/parse.js';
import { suggest, shop } from '../core/classify.js';
import { dev, test, shops } from './data.js';
const at = new Date(2026, 11, 24, 20).getTime();
const set = process.argv.includes('--dev') ? ['開發集', dev] : ['測試集', test];
let kind = 0, amount = 0, name = 0, named = 0, tx = 0;
for (const [body, want] of set[1]) {
  const g = parse({ body, at }), got = g.ok ? [g.type, g.amount, g.cur, g.merchant] : null;
  const a = want ? !!got && got[0] === want[0] : !got;
  const b = !want || (!!got && got[1] === want[1] && got[2] === want[2]);
  kind += a;
  if (want) { tx++; amount += b; if (want[3]) { named++; name += !!got && shop(got[3]) === shop(want[3]); } }
  if (!a || !b || (want && want[3] && shop(got ? got[3] : '') !== shop(want[3]))) console.log('  ✗', body, '\n     得到', JSON.stringify(got || g.why), '應為', JSON.stringify(want));
}
console.log(`${set[0]} ${set[1].length} 則：判斷要不要記、哪一類 ${kind}/${set[1].length}；金額與幣別 ${amount}/${tx}；店名 ${name}/${named}`);
if (!process.argv.includes('--dev')) {
  const R = shops.map(([n, c]) => [n, c, suggest(n, {})]);
  const right = R.filter((r) => r[2].cat === r[1]).length, blank = R.filter((r) => !r[2].cat).length;
  console.log(`店名分類 ${shops.length} 家：對 ${right}、不猜 ${blank}、猜錯 ${shops.length - right - blank}`);
  R.filter((r) => r[2].cat && r[2].cat !== r[1]).forEach((r) => console.log('  ✗', r[0], r[2].cat, '應為', r[1]));
}
