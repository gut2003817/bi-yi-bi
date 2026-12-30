// 不花錢的自動分類，四層：你確認過的店 → 你自己寫的規則 → 內建常見店家 → 用字相近的猜測。
// 每次確認都會讓第一層和第三層變準。所有計算都在本地，不呼叫任何 AI 服務。

import { clean, mask } from './parse.js';

export const CATS = ['餐飲', '咖啡飲料', '超商', '生活用品', '交通', '購物', '娛樂訂閱', '醫療', '學習', '住家帳單', '其他'];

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

export const shop = (name) => {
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
export const brand = (name) => { const a = aliasOf(name); return a ? shop(a) : shop(name); };
// 給人看的店名：認得的寫品牌，不認得的把公司、分公司這些字拿掉
export function nice(name) {
  const t = clean(name), hit = aliasOf(t);
  if (hit) return hit;
  return mask(t.replace(/^(?:[\u4e00-\u9fff]{2,8}商)(?=[\u4e00-\u9fff]{4})/, '').replace(/(?:股份)?有限公司.*$|(?:企業社|商行|實業社)$/, '') || t).slice(0, 30);
}
export const sameShop = (a, b) => { const x = shop(a), y = shop(b); return !!x && !!y && (x === y || brand(a) === brand(b) || (Math.min(x.length, y.length) > 1 && (x.includes(y) || y.includes(x)))); };

const grams = (s) => {
  const t = `^${s}$`;
  const out = [];
  for (let i = 0; i < t.length - 1; i++) out.push(t.slice(i, i + 2));
  return out;
};
export const SEEDS = Object.entries(SEED).flatMap(([c, w]) => w.split(' ').map((k) => [k.replace(/\s/g, ''), c]));

const has = (o, k) => Object.prototype.hasOwnProperty.call(o || {}, k);
// 規則的字和店名都先正規化再比，使用者打「7-ELEVEN」或「７-eleven」都算同一條
export const ruleKey = (word) => String(word || '').normalize('NFKC').toLowerCase().replace(/[\s.,，。'’*]+/g, '').slice(0, 20);

// learned：{ 店名鍵: { 分類: 次數 } }，rules：{ 店名裡的字: 分類 }
export function suggest(name, learned, rules) {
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

export function learn(learned, name, cat) {
  const key = shop(name);
  if (!key || !cat || key === '__proto__') return learned;
  const old = Object.prototype.hasOwnProperty.call(learned, key) ? learned[key] : {};
  // 改分類時，新的要立刻生效：直接超過舊的最高次數
  const top = Math.max(0, ...Object.entries(old).filter(([c]) => c !== cat).map(([, n]) => n));
  return { ...learned, [key]: { ...old, [cat]: Math.max((old[cat] || 0) + 1, top + 1) } };
}
