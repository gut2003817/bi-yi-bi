// 把核心、後端、介面組成三個檔：網頁、Code.gs、Index.html（後兩個貼到 Apps Script 用）
import fs from 'node:fs';
const read = (f) => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
// 直接接成一份，import 會整行拿掉，所以不能在 import 裡改名，不然網頁上找不到那個名字
const plain = (f) => { if (/^import .*\bas\b/m.test(read(f))) throw new Error(`${f} 的 import 不能用 as`); return strip(f); };
const strip = (f) => read(f).replace(/^import .*$/gm, '').replace(/^export /gm, '');
const join = (...f) => f.map((x) => plain(`core/${x}.js`)).join('\n');
// 後端只需要記帳本身，統計、對帳、同步都在瀏覽器算
const base = join('time', 'parse', 'classify', 'paste', 'invoice', 'ledger'), core = base + '\n' + join('insight', 'items', 'recurring', 'reconcile', 'sync');
const app = ['web/bee.js', 'web/honey.js', 'web/cloud.js', 'web/demo.js', 'web/app.js'].map(plain).join('\n');
// 有同名宣告或語法錯誤就在這裡停下，不要等使用者打開才發現
new Function(core); new Function(`${base}\n${read('gas/server.js')}`); new Function(`${core}\n{${app}}`);
fs.mkdirSync(new URL('../dist/setup', import.meta.url), { recursive: true });
const out = (f, s) => fs.writeFileSync(new URL('../dist/' + f, import.meta.url), s);
const page = read('web/index.html').replace('/*CORE*/', () => core).replace('/*APP*/', () => `{\n${app}\n}`).replace('/*CSS*/', () => read('web/style.css'));
if (/<\/script/i.test(core + app)) throw new Error('程式裡不能有 script 結尾標籤，網頁會被切斷');
out('index.html', page);
out('setup/Code.txt', `// 嗶一筆 後端，MIT 授權\n${base}\n${read('gas/server.js')}`);
out('setup/Index.txt', page);
// iPhone App 用同一個頁面。拿掉外部字型，App 不需要連網；core.js 給背景判斷通知用
const web = new URL('../ios/Beep/Web/', import.meta.url); fs.mkdirSync(web, { recursive: true });
fs.writeFileSync(new URL('index.html', web), page.replace(/<link href="https:\/\/fonts[^>]*>\n/, ''));
fs.writeFileSync(new URL('core.js', web), `${base}\nfunction beepRead(text) { const p = parse(JSON.parse(text)); return JSON.stringify(p.ok ? { ok: true, amount: p.amount, merchant: p.merchant } : { ok: false, why: p.why }); }\n`);
