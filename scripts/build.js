// 把核心、後端、介面組成三個檔：網頁、Code.gs、Index.html（後兩個貼到 Apps Script 用）
import fs from 'node:fs';
const read = (f) => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
// 直接接成一份，import 會整行拿掉，所以不能在 import 裡改名，不然網頁上找不到那個名字
const plain = (f) => { if (/^import .*\bas\b/m.test(read(f))) throw new Error(`${f} 的 import 不能用 as`); return strip(f); };
const strip = (f) => read(f).replace(/^import .*$/gm, '').replace(/^export /gm, '');
const join = (...f) => f.map((x) => plain(`core/${x}.js`)).join('\n');
// 後端只需要記帳本身，統計、對帳、同步都在瀏覽器算
const base = join('time', 'parse', 'classify', 'paste', 'invoice', 'ledger'), core = base + '\n' + join('insight', 'items', 'recurring', 'reconcile', 'sync');
const app = ['web/bee.js', 'web/cloud.js', 'web/demo.js', 'web/app.js'].map(plain).join('\n');
// 有同名宣告或語法錯誤就在這裡停下，不要等使用者打開才發現
new Function(core); new Function(`${base}\n${read('gas/server.js')}`); new Function(`${core}\n{${app}}`);
fs.mkdirSync(new URL('../dist/setup', import.meta.url), { recursive: true });
const out = (f, s) => fs.writeFileSync(new URL('../dist/' + f, import.meta.url), s);
const page = read('web/index.html').replace('/*CORE*/', () => core).replace('/*APP*/', () => `{\n${app}\n}`).replace('/*CSS*/', () => read('web/style.css'));
if (/<\/script/i.test(core + app)) throw new Error('程式裡不能有 script 結尾標籤，網頁會被切斷');
out('index.html', page);
out('setup/Code.txt', `// 嗶一筆 後端，MIT 授權\n${base}\n${read('gas/server.js')}`);
out('setup/Index.txt', page);
// iPhone App 的畫面是 SwiftUI。core.js 是同一份判斷，加上每一頁要顯示什麼。
// 進出都用 JSON 文字，Swift 那邊才不用碰 JavaScript 的物件
const web = new URL('../ios/Beep/Core/', import.meta.url); fs.mkdirSync(web, { recursive: true });
const native = `${core}\nvar beep;\n{\n${plain('core/screens.js')}
let b = openBook('');
const J = (v) => JSON.stringify(v === undefined ? null : v), P = (t) => (t ? JSON.parse(t) : {});
beep = {
  open: (t) => { b = openBook(t); return b.ok; },
  text: () => b.text(),
  waiting: () => b.waiting(),
  screen: (n, q, now) => J(b.screen(n, P(q), now)),
  file: (n, q, now) => J(b.file(n, P(q), now)),
  // 復原要用的資料對 Swift 來說只是一段文字，收著、需要時原樣交回來
  act: (n, t, now) => { const a = P(t); if (typeof a.list === 'string') a.list = P(a.list); const r = b.act(n, a, now); if (r.undo) r.undo = J(r.undo); return J(r); },
  read: (t) => { const p = parse(P(t)); return J(p.ok ? { ok: true, amount: p.amount, merchant: p.merchant } : { ok: false, why: p.why }); },
};
}
`;
new Function(native);
fs.writeFileSync(new URL('core.js', web), native);
