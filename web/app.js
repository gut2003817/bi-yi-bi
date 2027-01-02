// 介面。帳目的計算都在 core/，這裡只負責畫面、存檔和把操作送出去
import { apply, csv, tsv, owed, shares, splitSay, cost, summary, exportLearned, TYPE_NAME } from '../core/ledger.js';
import { CATS, shop, suggest, brand, learn } from '../core/classify.js';
import { parse } from '../core/parse.js';
import { tw, stampOf, monthOf, addMonths, monthSpan, dateAt } from '../core/time.js';
import { monthReport, daily, topShops, budgetsOf, usual, reason } from '../core/insight.js';
import { recurring } from '../core/recurring.js';
import { topItems, priceMoves } from '../core/items.js';
import { maybeSame } from '../core/invoice.js';
import { table, guess, linesOf, reconcile } from '../core/reconcile.js';
import { fresh, stamp, wipe, merge, normalize, canon } from '../core/sync.js';
import { bee, jar } from './bee.js';
import { cloudSync } from './cloud.js';
import { demoBook, demoInvoices, DEMO_BILL, SAMPLES, fill } from './demo.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt() + ';');
const has = (o, k) => Object.prototype.hasOwnProperty.call(o || {}, k);
// 在 Apps Script 裡開啟時，帳本就是那份試算表
const LIVE = typeof google !== 'undefined' && google.script && google.script.run;
// 在 iPhone App 裡時，帳本由 App 存成檔案，付款通知也由 App 交過來
const PHONE = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.beep;
if (PHONE) { document.documentElement.dataset.phone = ''; document.querySelector('meta[name=viewport]').content += ',maximum-scale=1,user-scalable=no'; }
let last = window.__beepLast || null, passed = window.__beepPassed || 0, setup = '';
// 設好流程的捷徑分享連結。填上之後，使用者按一下就能加入，不用自己做
const RECIPE = '';
const KEY = 'beep-book', PREF = 'beep-pref';
const claude = window.claude && typeof window.claude.use === 'function' ? window.claude : null;

const book = { mine: fresh(), demo: null };
let mode = 'mine', tab = 'wait', page = '', ym = monthOf(Date.now()), busy = false, turn = 0, toastTimer;
let edit = {}, filter = { kind: '', cat: '' }, daySel = 0, pasteMode = false, view = 'one', day = '', monthly = false, size = 'half', qcat = '';
const memo = {}; // 還沒按記錄前先打好的備註
const choice = {}; // 待記錄那幾筆，還沒按記錄前改過的分類
const picks = {}; // 整批整理時改過的分類
const keep = { q: '', bill: '', map: null, card: '', word: '', cat: '', probe: '', all: false };
let canSave = true, saved = null, cloudState = 'none', cloudWhy = '', downloads = null, pref = { sound: true };
const now = () => Date.now();
const S = () => book[mode];
const n0 = (n) => Number(n).toLocaleString('en-US');
const money = (r, v = r.amount) => (r.cur === 'TWD' ? '$' : esc(r.cur) + ' ') + n0(v);
const md = (t) => { const p = tw(t); return `${p.m}/${p.d}`; };
const when = (r) => { const p = tw(r.at), today = stampOf(now()).slice(0, 10) === stampOf(r.at).slice(0, 10); return (today ? '今天' : `${p.m}/${p.d}`) + (r.noTime ? '' : ' ' + stampOf(r.at).slice(11)); };
const num = (v) => { const s = String(v == null ? '' : v).normalize('NFKC').replace(/[,\s$]/g, ''); return s === '' ? NaN : Number(s); };
const pending = () => S().rows.filter((r) => r.status === 'pending').sort((a, b) => b.at - a.at || (a.id < b.id ? -1 : 1));
const rowOf = (id) => S().rows.find((r) => r.id === id);

/* 存檔 */
function readStored() {
  if (PHONE) { const t = window.__beepBook; if (!t || t === saved) return null; try { return [t, normalize(JSON.parse(t))]; } catch (e) { return null; } }
  try { const t = localStorage.getItem(KEY); return t && t !== saved ? [t, normalize(JSON.parse(t))] : null; } catch (e) { return null; }
}
function save(took = []) {
  if (PHONE) { const t = JSON.stringify(book.mine); window.__beepBook = saved = t; PHONE.postMessage({ op: 'save', text: t, took, wait: book.mine.rows.filter((r) => r.status === 'pending').length }); return; }
  // 另一個分頁可能剛寫過，先合併再存，才不會互相蓋掉
  const other = readStored();
  if (other) book.mine = merge(book.mine, other[1]);
  try { const t = JSON.stringify(book.mine); localStorage.setItem(KEY, t); saved = t; canSave = true; } catch (e) { canSave = false; }
}
function take(incoming) {
  const next = merge(book.mine, incoming);
  if (canon({ ...next, hi: 0, skipped: 0 }) === canon({ ...book.mine, hi: 0, skipped: 0 })) return;
  book.mine = next; save();
  if (mode === 'mine') draw();
}
const cloud = cloudSync({ claude: LIVE ? null : claude, get: () => book.mine, take, status: (s, why) => { cloudState = s; cloudWhy = why; drawWhere(); if (page === 'data' && tab === 'more' && !$('dlg').open) draw(); } });

async function run(op, a) {
  if (busy) return { error: '上一個動作還在處理' };
  if (!LIVE) {
    const r = apply(S(), op, a, now());
    if (r.error) return r;
    if (mode === 'mine') { book.mine = stamp(book.mine, r.state, now()); save(); cloud.later(); } else book.demo = r.state;
    draw();
    return r;
  }
  busy = true; turn++;
  try {
    const r = await new Promise((ok, no) => google.script.run.withSuccessHandler(ok).withFailureHandler(no).api(op, a || {}));
    if (r.error) return r;
    book.mine = r; draw();
    return r.info || {};
  } catch (e) { return { error: e && /試算表|工作表|帳本/.test(e.message) ? e.message.replace(/^\w*Error:\s*/, '') : '沒有連上試算表，請再試一次' }; } finally { busy = false; turn++; }
}

/* 小工具 */
function toast(text, label, act) {
  $('toast').replaceChildren(document.createTextNode(text));
  if (label) { const b = document.createElement('button'); b.textContent = label; b.onclick = () => { $('toast').hidden = true; act(); }; $('toast').append(b); }
  $('toast').hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('toast').hidden = true; }, label ? 6000 : 3500);
}
function dialog(html, label) { $('dlg').innerHTML = html; $('dlg').setAttribute('aria-label', label); if (!$('dlg').open) $('dlg').showModal(); $('dlg').focus({ preventScroll: true }); $('dlg').scrollTop = 0; } // 焦點放在視窗本身，手機才不會一打開就跳鍵盤
const closeRow = '<div class="row end"><button data-close>關閉</button></div>';
async function copy(text, okText) {
  try { await navigator.clipboard.writeText(text); toast(okText); } catch (e) { showText(text, '瀏覽器不讓我直接複製。全選下面的文字，自己複製就好。'); }
}
function showText(text, why) {
  dialog(`<div class="stack"><h2>複製內容</h2><p>${esc(why)}</p><textarea id="dump" rows="9" readonly></textarea><div class="row"><button class="main" data-dump>複製</button><button data-close>關閉</button></div></div>`, '複製內容');
  $('dump').value = text; $('dump').focus(); $('dump').select();
}
async function saveFile(filename, text, type) {
  if (PHONE) { PHONE.postMessage({ op: 'share', name: filename, text }); return; }
  const blob = new Blob([text], { type });
  if (downloads) {
    try { await downloads.save({ filename, data: blob }); toast('存好了'); } catch (e) { toast('沒有存檔', '改用複製', () => copy(text.replace(/^\ufeff/, ''), '複製好了')); }
    return;
  }
  // 沙盒裡的 a[download] 會默默失敗，連錯誤都沒有，所以在 Claude 裡沒有下載能力時直接給文字
  if (claude) return showText(text.replace(/^\ufeff/, ''), '這裡不能下載檔案。複製後貼到試算表或文字檔就可以。');
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = filename; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
function beep() {
  const el = $('logo'); el.classList.remove('hop'); void el.offsetWidth; el.classList.add('hop'); setTimeout(() => el.classList.remove('hop'), 900);
  if (!pref.sound) return;
  try { const C = window.AudioContext || window.webkitAudioContext; beep.c = beep.c || new C(); const o = beep.c.createOscillator(), g = beep.c.createGain(), t = beep.c.currentTime; o.frequency.value = 1760; g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.1, t + 0.01); g.gain.setValueAtTime(0.1, t + 0.12); g.gain.linearRampToValueAtTime(0.0001, t + 0.15); o.connect(g).connect(beep.c.destination); o.start(t); o.stop(t + 0.2); } catch (e) { /* 沒有聲音也沒關係 */ }
}
const chips = (cur, attr) => `<div class="chips">${CATS.map((c) => `<button type="button" ${attr}="${c}" aria-pressed="${c === cat(cur)}">${c}</button>`).join('')}</div>`;
const cat = (c) => c || '';

/* 記帳 */
const splitOf = (r, d) => ('split' in d ? d.split : r.split) || null;
function whoForm(r, d) {
  const type = d.type || r.type; if (type !== 'spend') return '';
  const sp = splitOf(r, d), n = sp ? sp.people.length + 1 : 1, amount = num(d.amount) || r.amount || 0, sh = shares({ type: 'spend', cur: r.cur, amount, split: sp });
  return `<div class="f"><span>幾個人分</span><div class="step"><button type="button" data-n="-1" aria-label="少一人" ${n < 2 ? 'disabled' : ''}>−</button><b>${n === 1 ? '自己' : `${n} 人`}</b><button type="button" data-n="1" aria-label="多一人" ${n > 19 ? 'disabled' : ''}>+</button><span data-say>${splitSay({ type: 'spend', cur: r.cur, amount, split: sp })}</span></div>
  ${sp ? sp.people.map((p, i) => `<div class="who"><input data-who="${i}" id="who${i}" maxlength="12" value="${esc(p.name)}" placeholder="朋友 ${i + 1}" aria-label="第 ${i + 1} 位朋友的名字"><input data-part="${i}" id="part${i}" inputmode="decimal" value="${p.amount === undefined ? '' : p.amount}" placeholder="${n0(sh.each)}" aria-label="第 ${i + 1} 位朋友要分的錢"><label class="ck"><input type="checkbox" data-paid="${i}" ${p.paid ? 'checked' : ''}>還了</label></div>`).join('') : ''}</div>`;
}
function form(r, d, id) {
  const type = d.type || r.type, c = 'cat' in d ? d.cat : r.cat, spend = type === 'spend' || type === 'refund';
  return `${spend ? `<div class="f"><span>算哪一類</span>${chips(c, 'data-cat')}</div>` : ''}
    <div class="pair"><label class="f"><span>金額</span><input id="${id}a" data-f="amount" inputmode="decimal" value="${esc('amount' in d ? d.amount : r.amount || '')}"></label>
    <label class="f"><span>這是</span><select id="${id}t" data-f="type">${Object.entries(TYPE_NAME).map(([k, n]) => `<option value="${k}" ${k === type ? 'selected' : ''}>${n}</option>`).join('')}</select></label></div>
    <label class="f"><span>什麼時候</span><input id="${id}d" data-f="when" type="datetime-local" value="${esc('when' in d ? d.when : stampOf(r.at).replace(' ', 'T'))}"></label>
    <div data-split>${whoForm(r, d)}</div>
    <label class="ck"><input type="checkbox" id="${id}c" data-f="claim" ${('claim' in d ? d.claim : r.claim) ? 'checked' : ''}>之後要報帳，先不算我的花費</label>
    <label class="f"><span>備註</span><input id="${id}n" data-f="note" maxlength="80" value="${esc('note' in d ? d.note : r.note)}" placeholder="可以不填"></label>`;
}
const spendish = (r) => r.type === 'spend' || r.type === 'refund';
// 發票帶來的品項
const goods = (r) => (r.items ? `<details class="soft"><summary>買了 ${r.items.length} 樣，${esc(r.items[0][0])}${r.items.length > 1 ? '等' : ''}</summary><ul class="goods">${r.items.map(([n, v]) => `<li><span>${esc(n)}</span><span class="n">${n0(v)}</span></li>`).join('')}</ul></details>` : '');
const sameBox = (r) => maybeSame(S().rows, r).map((x) => `<div class="same"><p>${when(x)} 已經有「${esc(x.merchant || '沒寫店名')}」${money(x)}，來自${x.apps.map(esc).join('和')}。</p><div class="row"><button type="button" data-join="${esc(x.id)}">是同一筆，併起來</button></div></div>`).join('');
const item = (r, more = '') => {
  const sh = r.split && r.type === 'spend' ? shares(r) : null, left = sh ? r.split.people.filter((p) => !p.paid).length : 0;
  return `<button class="li" data-open="${esc(r.id)}"><b>${esc(r.merchant || '沒寫店名')}</b><span class="n">${r.type === 'refund' || r.type === 'income' ? '+' : ''}${money(r)}</span><span>${when(r)}${r.type === 'spend' ? '' : '，' + TYPE_NAME[r.type]}${r.cat ? '，' + esc(r.cat) : ''}${r.claim ? '，要報帳' : ''}${sh ? `，我出 ${n0(sh.mine)}${left ? `，${left} 人還沒還` : '，都還了'}` : ''}${r.note ? '，' + esc(r.note) : ''}${r.items ? `，${esc(r.items[0][0])}${r.items.length > 1 ? `等 ${r.items.length} 樣` : ''}` : ''}${more}</span></button>`;
};
// 依店家整理：帶進一大批時，一家店按一次就好。有疑問的、退款、沒店名的還是要一筆一筆看
function groupsOf(P) {
  const g = new Map();
  for (const r of P) {
    if (r.type !== 'spend' || !(r.amount > 0) || r.flag || !shop(r.merchant)) continue;
    const k = brand(r.merchant), o = g.get(k) || { k, name: r.merchant, rows: [], cat: '', known: false };
    o.rows.push(r); if (r.cat && !o.cat) { o.cat = r.cat; o.known = r.how !== 'guess'; o.why = r.why; }
    g.set(k, o);
  }
  return [...g.values()].map((o) => ({ ...o, cat: has(picks, o.k) ? picks[o.k] : o.cat, known: has(picks, o.k) ? !!picks[o.k] : o.known })).sort((a, b) => (a.cat ? 1 : 0) - (b.cat ? 1 : 0) || b.rows.length - a.rows.length || (a.k < b.k ? -1 : 1));
}
function drawGroups(P) {
  const G = groupsOf(P), left = P.length - G.reduce((s, g) => s + g.rows.length, 0);
  return `${G.slice(0, 60).map((g) => `<div class="grp"><h3>${esc(g.name)}</h3><span class="n">$${n0(Math.round(g.rows.reduce((s, r) => s + (r.cur === 'TWD' ? r.amount : 0), 0)))}</span>
      <details><summary><b class="soft">${g.rows.length} 筆</b></summary>${g.rows.map((r) => item(r)).join('')}</details>
      <div class="pick"><select data-gcat="${esc(g.k)}" aria-label="${esc(g.name)} 的分類">${g.cat ? '' : '<option value="">選分類</option>'}${CATS.map((c) => `<option ${c === g.cat ? 'selected' : ''}>${c}</option>`).join('')}</select><button ${g.cat ? 'class="main"' : 'disabled'} data-group="${esc(g.k)}">${g.rows.length > 1 ? '都記錄' : '記錄'}</button></div></div>`).join('')}
    ${left ? `<p class="soft gap">還有 ${left} 筆要一筆一筆看，可能重複、是退款，或沒寫店名。</p>` : ''}`;
}
// 下方的待記錄視窗。付款通知進來就停在這裡，只有「記錄」和「略過」能讓它離開
const catOf = (r) => (has(choice, r.id) ? choice[r.id] : r.cat);
const memoOf = (r) => (has(memo, r.id) ? memo[r.id] : r.note);
function todo(r) {
  const c = catOf(r), sp = spendish(r), same = r.flag && maybeSame(S().rows, r)[0];
  return `<div class="todo" data-todo="${esc(r.id)}"><button class="what" data-open="${esc(r.id)}"><span class="cash">${r.amount ? money(r) : '沒讀到'}</span><span class="who8"><b>${esc(r.merchant || '沒寫店名')}</b><small>${when(r)}，${r.apps.map(esc).join('和')}</small></span></button>
    ${r.flag ? `<p class="flag">${esc(r.flag)}${same ? `：${when(same)}「${esc(same.merchant || '沒寫店名')}」${money(same)}` : ''}</p>` : ''}
    <input class="memo" data-memo="${esc(r.id)}" maxlength="80" enterkeyhint="done" aria-label="備註" value="${esc(memoOf(r))}" placeholder="備註，可以不填">
    <div class="do8">${sp ? `<select data-pick1="${esc(r.id)}" aria-label="分類">${c ? '' : '<option value="">是哪一類？</option>'}${CATS.map((x) => `<option ${x === c ? 'selected' : ''}>${x}</option>`).join('')}</select>` : `<p class="soft">${TYPE_NAME[r.type]}，不算花費</p>`}<button class="no" data-skip="${esc(r.id)}">略過</button><button class="main" data-rec="${esc(r.id)}">記錄</button></div>
    ${sp && c ? `<small>${c === r.cat ? esc(reason(r, S().rows)) : '你剛剛選的'}</small>` : ''}</div>`;
}
function paintSheet() {
  const P = pending(), box = $('sheet'), on = P.length > 0 && tab === 'wait';
  if (!P.length) view = 'one';
  const G = groupsOf(P), sure = G.filter((g) => g.cat && g.known), n = sure.reduce((s, g) => s + g.rows.length, 0), old = box.querySelector('.pile'), top = old ? old.scrollTop : 0;
  document.body.classList.toggle('has8', on); document.body.dataset.size = size; box.hidden = !on; box.dataset.size = size;
  if (!on) { box.innerHTML = ''; return; }
  box.innerHTML = `${bee('beep', 'sit')}<button class="grab" data-size8 aria-expanded="${size !== 'peek'}"><b>${P.length} 筆待記錄</b><i>${size === 'peek' ? '打開' : size === 'full' ? '收起來' : '拉高'}</i></button>
    <div class="pile" ${size === 'peek' && innerWidth < 761 ? 'inert' : ''}>${P.length > 5 && G.length || sure.length > 1 && n > 2 ? `<div class="tools">${sure.length > 1 && n > 2 ? `<button class="main" data-allgroups>認得的 ${n} 筆，一次記錄</button>` : ''}${P.length > 5 && G.length ? `<div class="chips"><button data-view="one" aria-pressed="${view === 'one'}">一筆一筆</button><button data-view="group" aria-pressed="${view === 'group'}">依店家</button></div>` : ''}</div>` : ''}
    ${view === 'group' && G.length ? drawGroups(P) : P.slice(0, 60).map(todo).join('') + (P.length > 60 ? '<p class="soft gap">先列 60 筆，處理幾筆就會往下補。</p>' : '')}</div>`;
  box.querySelector('.pile').scrollTop = top;
}

/* 帳本首頁 */
const dayKey = (t) => stampOf(t).slice(0, 10);
const dayAt = (k) => dateAt(...k.split('-').map(Number), 12);
const entry = (r) => { const wait = r.status === 'pending', sh = r.split && r.type === 'spend' ? shares(r) : null; return `<button class="ent ${wait ? 'gray' : ''}" data-open="${esc(r.id)}"><b>${r.type === 'refund' || r.type === 'income' ? '+' : ''}${r.amount ? money(r) : '？'}</b><span><b>${esc(r.merchant || '沒寫店名')}</b><small>${[r.noTime ? '' : stampOf(r.at).slice(11), r.type === 'spend' ? '' : TYPE_NAME[r.type], wait ? '' : r.cat, r.claim ? '要報帳' : '', sh ? `我出 ${n0(sh.mine)}` : '', r.note].filter(Boolean).map(esc).join('，')}</small></span><em>${wait ? '待記錄' : ''}</em></button>`; };
function drawWait() {
  const rows = S().rows.filter((r) => r.status !== 'dropped'), today = dayKey(now()), sel = day || today, p = tw(dayAt(sel)), cur = sel.slice(0, 7);
  const m = monthReport(rows, cur, now()), B = budgetsOf(rows, cur, S().budgets, now()), limit = B.reduce((s, b) => s + b.limit, 0), left = Math.round(B.reduce((s, b) => s + b.left, 0));
  const by = {}; for (const r of rows) { const k = dayKey(r.at), o = by[k] || (by[k] = { done: 0, wait: 0 }); o[r.status === 'done' ? 'done' : 'wait']++; }
  const s0 = monthSpan(cur), lead = tw(s0.from).dow;
  const T = monthly ? Array.from({ length: Math.ceil((lead + s0.days) / 7) * 7 }, (_, i) => dayKey(s0.from + (i - lead) * DAY + DAY / 2)) : Array.from({ length: 7 }, (_, i) => dayKey(dayAt(sel) + (i - p.dow) * DAY));
  const list = rows.filter((r) => dayKey(r.at) === sel).sort((a, b) => (a.status === 'pending' ? 0 : 1) - (b.status === 'pending' ? 0 : 1) || b.at - a.at), spent = Math.round(list.filter((r) => r.status === 'done' && r.cur === 'TWD' && !r.claim && spendish(r)).reduce((s, r) => s + cost(r), 0));
  const C = m.cats.filter((c) => c.now > 0), sum = C.reduce((s, c) => s + c.now, 0) || 1;
  return `<div class="cards"><button data-spendof="${cur}"><span>${p.m} 月花了</span><b>${n0(Math.round(m.total))}</b><div class="mix ${C.length ? '' : 'one'}">${C.slice(0, 6).map((c) => `<i style="flex:${c.now / sum}"></i>`).join('')}</div><span>${C.length ? C.slice(0, 2).map((c) => esc(c.name)).join('、') + '最多' : '還沒有紀錄'}</span></button>
    <button data-budget><span>預算還剩</span><b class="${left < 0 ? 'neg' : ''}">${limit ? n0(left) : '還沒設'}</b><span>${limit ? `一共 ${n0(limit)}` : '按這裡設定'}</span>${jar(limit ? left / limit : 0)}</button></div>
  <section class="cal"><div class="calbar"><div class="when8"><h2>${p.y === tw(now()).y ? '' : `${p.y} 年 `}${p.m} 月</h2>${sel === today ? '' : '<button data-today>返回今天</button>'}</div><button data-step="-1" aria-label="往前">←</button><button data-step="1" aria-label="往後" ${(monthly ? cur >= today.slice(0, 7) : T[6] >= today) ? 'disabled' : ''}>→</button><div class="seg"><button data-monthly="" aria-pressed="${!monthly}">週</button><button data-monthly="1" aria-pressed="${monthly}">月</button></div><button data-find aria-label="搜尋和整月明細"><svg viewBox="0 0 24 24" width="24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5 5"/></svg></button></div>
  <div class="week">${['日', '一', '二', '三', '四', '五', '六'].map((x) => `<span>${x}</span>`).join('')}${T.map((k) => { const o = by[k] || { done: 0, wait: 0 }; return `<button data-day8="${k}" aria-pressed="${k === sel}" class="${k.slice(0, 7) !== cur ? 'out' : ''}${k === today ? ' now' : ''}" ${k === today ? 'aria-current="date"' : ''} ${k > today ? 'disabled' : ''} aria-label="${Number(k.slice(5, 7))} 月 ${Number(k.slice(8))} 日${o.done ? `，${o.done} 筆` : ''}${o.wait ? `，${o.wait} 筆待記錄` : ''}">${Number(k.slice(8))}<i>${o.done ? '<u></u>' : ''}${o.wait ? '<u class="w8"></u>' : ''}</i></button>`; }).join('')}</div>
  <div class="dayhead"><h3>${sel === today ? '今天' : `${p.m} 月 ${p.d} 日`}</h3>${spent ? `<span class="soft n">共 $${n0(spent)}</span>` : ''}</div>
  ${list.map(entry).join('') || (rows.length ? '<p class="none8">這天沒有紀錄</p>' : '')}</section>
  ${rows.length && !pending().length ? `<p class="rest">${bee('zzz')}<span>都記完了，小嗶在等下一聲嗶。</span></p>` : ''}${rows.length ? '' : passed || last || S().rows.length ? `<div class="calm">${bee('hi', 'xl')}<p class="soft">小嗶在聽，付款就會嗶一聲。</p></div>` : `<div class="calm">${bee('hi', 'xl')}<h2>讓小嗶幫你記</h2><p>付款通知一來就會出現在下面的「待記錄」，你只要按記錄或略過。</p><div class="row"><button class="main" data-go="phone">設定自動記帳</button><button data-go="import">從載具發票帶進來</button>${LIVE || PHONE ? '' : '<button data-mode="demo">看示範</button>'}</div></div>`}`;
}

/* 花費 */
const monthBar = (extra = '') => { const p = monthSpan(ym); return `<div class="month"><button data-m="-1" aria-label="上個月">←</button><h2>${p.y} 年 ${p.m} 月</h2><button data-m="1" aria-label="下個月" ${ym >= monthOf(now()) ? 'disabled' : ''}>→</button>${extra}</div>`; };
let fixCache = [null, null];
const fixed = () => { if (fixCache[0] !== S()) fixCache = [S(), recurring(S().rows, now(), S().ignore)]; return fixCache[1]; };
// 品項和漲價都從發票明細來，沒有匯入過發票就不出現
function boughtBox(rows) {
  const I = topItems(rows, ym), P = priceMoves(rows, now()), up = P.moves.slice(0, 4), b = P.basket;
  return `${up.length || b ? `<section class="moves"><h3>你的物價</h3>${b ? `<p class="basket">你常買的 ${b.count} 樣東西，${Math.abs(b.pct) < 0.5 ? '這兩個月沒什麼變' : `這兩個月${b.pct > 0 ? '貴了' : '便宜了'} ${Math.abs(b.pct)}%`}。</p>` : ''}${up.map((m) => `<p><b>${esc(m.name)}</b> ${n0(m.from)} → ${n0(m.to)}<br><span class="soft">${esc(m.shop)}，${md(m.at)} 起${m.to > m.from ? '變貴' : '變便宜'}</span></p>`).join('')}<p class="soft small">最近 60 天和再往前 60 天比，新舊價格都看過兩次才算。</p></section>` : ''}
  ${I.length ? `<section><h3>買了什麼</h3><ol class="tops">${I.map((t) => `<li><b>${esc(t.name)}</b><span>${t.count} 次</span><span class="n">$${n0(t.sum)}</span></li>`).join('')}</ol></section>` : ''}`;
}
function dayText(D, i) { const o = D[i]; return `${monthSpan(ym).m}/${o.day}　${o.count ? `$${n0(o.sum)}，${o.count} 筆` : '沒有花錢'}`; }
let dayData = [];
function drawSpend() {
  const rows = S().rows, m = monthReport(rows, ym, now()), sp = monthSpan(ym), sum = summary(rows, sp.y, sp.m - 1);
  if (!m.count && !sum.claim && !Object.keys(sum.foreign).length) return monthBar() + `<div class="calm"><h2>這個月還沒有紀錄</h2><p>${pending().length ? `有 ${pending().length} 筆在待記錄，記錄後就會算進來。` : '記下第一筆之後，這裡會告訴你錢花在哪。'}</p></div>`;
  const fx = new Set(fixed().list.filter((x) => x.sure).flatMap((x) => x.ids));
  const inMonth = rows.filter((r) => fx.has(r.id) && r.status === 'done' && !r.claim && r.cur === 'TWD' && r.at >= sp.from && r.at < sp.to), fixedSum = Math.round(inMonth.reduce((s, r) => s + cost(r), 0));
  dayData = daily(rows.filter((r) => !fx.has(r.id)), ym);
  const top = Math.max(1, ...dayData.map((d) => d.sum)), peak = dayData.reduce((a, d, i) => (d.sum > dayData[a].sum ? i : a), 0), today = m.partial ? tw(now()).d : 99;
  const scale = Math.max(1, ...m.cats.flatMap((c) => [c.now, c.before || 0])), B = budgetsOf(rows, ym, S().budgets, now()), T = topShops(rows, ym);
  const any = m.cats.some((c) => c.before !== null);
  return `${monthBar()}
  <div class="two spend"><div>
    <div class="amt"><small>NT$</small>${n0(m.total)}</div>
    <p class="soft">${m.partial ? `到 ${sp.m}/${m.day}，` : ''}自己花的${m.before !== null ? `，${m.vs} ${n0(m.before)}` : ''}</p>
    <div class="says">${m.says.map((s) => `<p>${esc(s)}</p>`).join('') || `<p class="soft">${esc(m.why)}</p>`}</div>
    ${sum.claim ? `<p class="soft">另外代墊 $${n0(sum.claim)}，等報帳。</p>` : ''}${Object.keys(sum.foreign).length ? `<p class="soft">外幣沒有換算，另外列：${Object.entries(sum.foreign).map(([c, v]) => `${esc(c)} ${n0(v)}`).join('、')}</p>` : ''}
    <section><h3>花在哪一類</h3>${any ? '<p class="key"><i class="k1"></i>這個月<i class="k2"></i>上個月</p>' : ''}
    <div class="bars">${m.cats.map((c) => `<button data-cats="${esc(c.name)}"><span>${esc(c.name)}</span><span class="track"><i class="k1 ${c.now > 0 ? '' : 'none'}" style="width:${Math.max(0, (c.now / scale) * 100)}%"></i>${c.before !== null ? `<i class="k2 ${c.before > 0 ? '' : 'none'}" style="width:${Math.max(0, (c.before / scale) * 100)}%"></i>` : ''}</span><b>${n0(c.now)}</b>${c.before !== null ? `<em>${Math.abs(c.now - c.before) < 1 ? '一樣' : (c.now > c.before ? '多 ' : '少 ') + n0(Math.round(Math.abs(c.now - c.before)))}</em>` : ''}</button>`).join('')}</div></section>
    ${boughtBox(rows)}
  </div><div>
    <section><h3>每天花多少</h3>
    <p class="readout" id="dayout" data-def="${esc(dayData[peak].sum > 0 ? `最多的一天是 ${dayText(dayData, peak)}` : '')}"></p>
    <div class="days" id="days" tabindex="0" role="slider" aria-label="每天花多少，用左右鍵看每一天" aria-valuemin="1" aria-valuemax="${sp.days}" aria-valuenow="${daySel || peak + 1}">${dayData.map((d, i) => `<span class="${d.day > today ? 'later' : ''}" data-day="${i}"><i style="height:${Math.max(0, (d.sum / top) * 100)}%"></i></span>`).join('')}</div>
    <div class="ticks" style="--n:${sp.days}">${[1, 10, 20, sp.days].map((d) => `<span style="grid-column:${d === sp.days ? d - 2 : d}/span 3;${d === 1 ? 'text-align:left' : d === sp.days ? 'text-align:right' : 'transform:translateX(-33%)'}">${d}</span>`).join('')}</div>
    ${fixedSum ? `<p class="soft small">房租、訂閱這類固定扣款共 $${n0(fixedSum)}，沒有畫進來。</p>` : ''}
    <details><summary>用表格看</summary><table><tr><th>日期</th><th>花費</th><th>筆數</th></tr>${dayData.filter((d) => d.count).map((d) => `<tr><td>${sp.m}/${d.day}</td><td>${n0(d.sum)}</td><td>${d.count}</td></tr>`).join('')}</table></details></section>
    <section><div class="row between"><h3>每月預算</h3><button data-budget>${B.length ? '調整' : '設定'}</button></div>
    ${B.map((b) => `<div class="meter ${b.left < 0 ? 'over' : ''}"><p><b>${esc(b.name)}</b><span>${b.left < 0 ? `超過 ${n0(-b.left)}` : `還剩 ${n0(b.left)}`}</span></p><div><i style="width:${Math.min(100, Math.max(0, (b.used / b.limit) * 100))}%"></i></div><p class="soft small">${n0(b.used)}，預算 ${n0(b.limit)}${b.days && b.left > 0 ? `，這個月還有 ${b.days} 天` : ''}</p></div>`).join('') || '<p class="soft">可以只設一兩類，例如餐飲。</p>'}</section>
    ${T.length ? `<section><h3>最常去的店</h3><ol class="tops">${T.map((t) => `<li><b>${esc(t.name)}</b><span>${t.count} 次</span><span class="n">$${n0(t.sum)}</span></li>`).join('')}</ol></section>` : ''}
  </div></div>`;
}
function showDay(i) {
  const box = $('days'); if (!box) return;
  daySel = i === null ? 0 : i + 1;
  box.querySelectorAll('span').forEach((e, j) => e.classList.toggle('on', j === i));
  $('dayout').textContent = i === null ? $('dayout').dataset.def : dayText(dayData, i);
  if (i !== null) { box.setAttribute('aria-valuenow', i + 1); box.setAttribute('aria-valuetext', dayText(dayData, i)); }
}

/* 明細 */
function listed() {
  const words = keep.q.normalize('NFKC').toLowerCase().split(/\s+/).filter(Boolean);
  // 搜尋不分月份，店名、品項、備註都找
  if (words.length) return S().rows.filter((r) => r.status !== 'dropped' && words.every((w) => `${r.merchant} ${r.cat} ${r.note} ${r.amount} ${(r.items || []).map((x) => x[0]).join(' ')}`.toLowerCase().includes(w))).sort((a, b) => b.at - a.at).slice(0, 300);
  const s = monthSpan(ym), K = { claim: (r) => r.claim, split: (r) => r.type === 'spend' && r.split && r.split.people.some((p) => !p.paid) };
  return S().rows.filter((r) => r.status !== 'dropped' && r.at >= s.from && r.at < s.to && (!filter.kind || K[filter.kind](r)) && (!filter.cat || (r.cat || '沒有分類') === filter.cat)).sort((a, b) => b.at - a.at);
}
function drawList() {
  const R = listed(), O = owed(S().rows); let last = '';
  const kinds = [['', '全部'], ['claim', '要報帳'], ['split', '還沒還我']];
  return `<button class="back" data-tab="wait">← 帳本</button>${O.length ? `<section class="owe"><h2>別人還欠你 ${O.filter((o) => o.cur === 'TWD').length ? `<span class="n">$${n0(O.filter((o) => o.cur === 'TWD').reduce((s, o) => s + o.total, 0))}</span>` : '一些外幣'}</h2>${O.map((o) => `<details><summary><b>${esc(o.name || '沒寫名字')}</b><span class="n">${money(o, o.total)}</span></summary>${o.items.map((i) => `<div class="due"><span>${md(i.at)} ${esc(i.merchant || '沒寫店名')}，${money(o, i.each)}</span><button data-back="${esc(i.id)}" data-i="${i.i}">還了</button></div>`).join('')}</details>`).join('')}</section>` : ''}
  <label class="f find"><span>找店家、買過的東西或備註</span><input id="q" type="search" data-keep="q" maxlength="40" value="${esc(keep.q)}" placeholder="例如 鮮乳"></label>
  ${keep.q.trim() ? `<h2 class="gap">找到 ${R.length} 筆，共 $${n0(Math.round(R.filter((r) => r.status === 'done' && r.cur === 'TWD' && spendish(r)).reduce((s, r) => s + cost(r), 0)))}</h2>` : monthBar()}
  <div class="row filters" ${keep.q.trim() ? 'hidden' : ''}><div class="chips">${kinds.map(([k, n]) => `<button data-kind="${k}" aria-pressed="${filter.kind === k}">${n}</button>`).join('')}${filter.cat ? `<button data-cats="" aria-pressed="true">${esc(filter.cat)} ×</button>` : ''}</div></div>
  <div class="lists">${R.map((r) => { const p = tw(r.at), k = `${keep.q.trim() ? `${p.y} 年 ` : ''}${p.m} 月 ${p.d} 日`, h = k === last ? '' : `<p class="day">${k}</p>`; last = k; return h + entry(r); }).join('') || '<p class="soft gap">這裡沒有紀錄。</p>'}</div>
  <div class="row gap"><button data-copy ${R.length ? '' : 'disabled'}>複製到試算表</button><button data-csv ${R.length ? '' : 'disabled'}>存成 CSV</button><button data-go="bill">跟帳單對帳</button></div>`;
}

/* 固定扣款 */
function drawFixed() {
  const F = fixed(), U = F.list.filter((x) => x.rise);
  if (!F.list.length) return `<div class="calm"><h2>還沒看到固定扣款</h2><p>同一家店每個月差不多日子、差不多金額扣兩次，就會出現在這裡。訂閱和帳單都算。</p></div>`;
  const line = (x) => `<details class="fix"><summary><b>${esc(x.name)}</b><span class="n">${money(x)}</span><span class="soft">${x.late ? `${md(x.next)} 該扣了，還沒看到` : `下次大約 ${md(x.next)}`}${x.months === 2 ? '，兩個月一次' : ''}${x.sure ? '' : '，只看過兩次'}</span></summary>
    <p>${x.sure ? `看過 ${x.count} 次，${x.varies ? '金額不固定，照最近一次算，' : ''}一年約 ${money(x, x.year)}。` : '再出現一次才會算進總額。'}</p><button data-not="${esc(x.name)}">這不是固定扣款</button></details>`;
  return `<div class="two"><div><p class="soft">固定要付的，照最近一次的金額，一年約</p><div class="amt"><small>NT$</small>${n0(F.year)}</div><p class="soft">平均一個月 ${n0(F.month)}</p>
    ${U.map((x) => `<p class="rise"><b>${esc(x.name)} 漲價了</b>${md(x.rise.at)} 起從 ${n0(x.rise.from)} 變成 ${n0(x.rise.to)}，一年多付 ${n0(Math.round(((x.rise.to - x.rise.from) * 12) / x.months))}。</p>`).join('')}</div>
    <div><h2>接下來</h2>${F.list.map(line).join('')}${F.stopped.length ? `<p class="soft gap">好一陣子沒扣，可能停了：${F.stopped.map((x) => esc(x.name)).join('、')}</p>` : ''}</div></div>`;
}

/* 更多 */
const PAGES = { phone: PHONE ? ['自動收付款通知', '設定捷徑、看有沒有通'] : ['讓 iPhone 自動收通知', '用捷徑收進一個檔案，不用架任何東西'], import: ['從載具發票帶進來', '付現的也有，連買了什麼都知道'], bill: ['跟帳單對帳', '貼上信用卡或銀行明細，找出漏記和記錯的'], rules: ['分類怎麼猜的', '看你教過它什麼，自己加規則'], data: ['資料存在哪', '備份、還原、清除全部'] };
const back = '<button class="back" data-go="">← 更多</button>';
function drawMore() {
  const f = { import: drawImport, bill: drawBill, rules: drawRules, phone: drawPhone, data: drawData }[page];
  return f ? back + f() : `<div class="menu">${Object.entries(PAGES).map(([k, [a, b]]) => `<button data-go="${k}"><b>${a}</b><span>${b}</span></button>`).join('')}</div>`;
}
let match = null;
function drawImport() {
  return `<div class="narrow"><h2>從載具發票帶進來</h2><p>結帳時存進載具的發票，付現的也算。一次把幾個月補齊，還會知道每次買了什麼。</p>
    <div class="row"><button class="main" data-pick="bring">選發票檔案</button>${mode === 'demo' ? '<button data-demoinv>用虛構發票試試</button>' : ''}</div>
    <h3>檔案怎麼拿</h3><ol class="steps"><li>登入<a href="https://www.einvoice.nat.gov.tw/" target="_blank" rel="noopener">財政部電子發票整合服務平台</a>。</li><li>在<b>通知設定</b>打開寄送消費資訊，選每月或每期寄一次。</li><li>收到「消費發票彙整通知」後，存下信裡附的 CSV，回來這裡選它。</li></ol>
    <h3>帶進來之後</h3><ul class="steps"><li>已經記過的會自動配對，不會變兩筆。</li><li>沒記過的先待確認，可以一家店一次按完。</li><li>同一個檔案再帶一次，也不會重複。</li><li>作廢的不記。之前記過、後來才作廢的會提醒你。</li></ul>
    <p class="soft">載具號碼和統編不會存。檔案只在這裡讀，${LIVE ? '會送到你自己的試算表' : '不會傳到別的地方'}。</p></div>`;
}
function drawBill() {
  match = null;
  const T = keep.bill.trim() ? table(keep.bill) : [];
  let out = '';
  if (T.length) {
    const g = keep.map || guess(T, now()), L = linesOf(T, g, now());
    const col = (k, label, none) => `<label class="f"><span>${label}</span><select data-col="${k}" id="col-${k}">${none ? `<option value="-1">沒有這一欄</option>` : g[k] < 0 ? '<option value="-1">請選一欄</option>' : ''}${Array.from({ length: g.width }, (_, i) => `<option value="${i}" ${i === g[k] ? 'selected' : ''}>${esc(`第 ${i + 1} 欄　${(g.head >= 0 && T[g.head][i]) || (T[g.head + 1] || [])[i] || ''}`.slice(0, 24))}</option>`).join('')}</select></label>`;
    const cards = [...new Set(S().rows.map((r) => r.card).filter((c) => /^\d{4}$/.test(c)))];
    out = `<details class="cols" ${L.lines.length ? '' : 'open'}><summary>${L.lines.length ? `讀到 ${L.lines.length} 筆。欄位不對可以自己改` : '沒有讀到消費。幫我指一下欄位'}</summary><div class="grid">${col('date', '日期')}${col('desc', '店家或說明')}${col('amount', '金額')}${col('credit', '存入金額', true)}</div><label class="ck"><input type="checkbox" id="flip" ${g.flip ? 'checked' : ''}>負數才是花掉的錢</label></details>
      ${L.paid.length ? `<p class="soft small">${L.paid.length} 筆是繳款或存入，不用對。</p>` : ''}${L.bad.length ? `<p class="soft small">第 ${L.bad.slice(0, 6).join('、')} 行${L.bad.length > 6 ? '等' : ''}讀不懂，先跳過。</p>` : ''}
      ${cards.length ? `<label class="f half"><span>只比這張卡</span><select id="cards"><option value="">全部都比</option>${cards.map((c) => `<option ${c === keep.card ? 'selected' : ''}>${c}</option>`).join('')}</select></label>` : ''}`;
    if (L.lines.length) {
      const M = (match = reconcile(L.lines, S().rows, { card: keep.card })), li = (l) => `<div class="due"><span>${md(l.at)} ${esc(l.desc || '沒寫說明')}</span><b class="n">${l.amount < 0 ? '退 ' : ''}$${n0(Math.abs(l.amount))}</b></div>`;
      const ok = !M.billOnly.length && !M.diff.length && !M.mineOnly.length;
      out += `<div class="result">${ok ? '<h2>全部對得起來</h2>' : ''}
        ${M.billOnly.length ? `<section><h2>帳單有，我沒記 <small>${M.billOnly.length}</small></h2>${M.billOnly.slice(0, 80).map(li).join('')}<p class="gap"><button class="main" data-fillin>${M.billOnly.length} 筆都補進待確認</button></p></section>` : ''}
        ${M.diff.length ? `<section><h2>金額不同 <small>${M.diff.length}</small></h2>${M.diff.map((d, i) => `<div class="due"><span>${md(d.row.at)} ${esc(d.row.merchant)}<br><span class="soft">我記 ${money(d.row)}，帳單 $${n0(Math.abs(d.line.amount))}</span></span><button data-fix="${i}">改成帳單的</button></div>`).join('')}</section>` : ''}
        ${M.mineOnly.length ? `<section><h2>我記了，帳單沒有 <small>${M.mineOnly.length}</small></h2><p class="soft">付現金、用別張卡，或還沒入帳的都會在這裡。</p>${M.mineOnly.slice(0, 80).map((x) => item(x.row, x.soon ? '，可能還沒入帳' : '')).join('')}</section>` : ''}
        <details><summary>${M.matched.length} 筆對得上${M.skipped.length ? `，${M.skipped.length} 筆你說過不用記` : ''}</summary>${M.matched.slice(0, 200).map((x) => `<div class="due"><span>${md(x.line.at)} ${esc(x.line.desc)}${x.odd ? `<br><span class="flag">店名不同，我記的是「${esc(x.row.merchant)}」</span>` : ''}</span><b class="n">$${n0(Math.abs(x.line.amount))}</b></div>`).join('')}</details></div>`;
    }
  }
  return `<div class="narrow"><h2>跟帳單對帳</h2><p>打開網路銀行的明細，全選複製後貼在這裡，或選 CSV 檔。帳單只在這個頁面裡比對，不會存起來。</p>
    <label class="f gap"><span>帳單內容</span><textarea id="bill" data-keep="bill" rows="5" placeholder="12/03　統一超商　85">${esc(keep.bill)}</textarea></label>
    <div class="row gap"><button data-pick="bill">選 CSV 檔</button>${keep.bill ? '<button data-clearbill>清空</button>' : ''}${mode === 'demo' && !keep.bill ? '<button data-sample>用虛構帳單試試</button>' : ''}</div>${out}</div>`;
}
function probe() {
  const v = keep.probe.trim(); if (!v) return '';
  const s = suggest(v, S().learned, S().rules);
  return s.cat ? `會先選「${s.cat}」。${s.why}。` : `會留給你選。${s.why}。`;
}
function drawRules() {
  const st = S(), R = Object.entries(st.rules || {}).sort((a, b) => (a[0] < b[0] ? -1 : 1)), H = Object.entries(st.learned || {}).map(([k, c]) => [k, Object.entries(c).sort((a, b) => b[1] - a[1])[0]]).sort((a, b) => b[1][1] - a[1][1] || (a[0] < b[0] ? -1 : 1)), show = keep.all ? H : H.slice(0, 12);
  return `<div class="narrow"><h2>分類怎麼猜的</h2><p>由上往下看，先中的先用。沒有用 AI，也不會把店名傳出去。</p>
    <ol class="steps"><li>你確認過的店，照你上次選的。</li><li>你自己寫的規則。</li><li>內建的 ${CATS.length} 類常見店家。</li><li>都沒有的話，看用字像哪一類。不夠像就留給你選。</li></ol>
    <label class="f"><span>打一個店名試試</span><input id="probe" data-keep="probe" maxlength="30" value="${esc(keep.probe)}" placeholder="例如 巷口咖啡"></label><p id="probed" role="status">${esc(probe())}</p>
    <h3>你的規則</h3>${R.map(([w, c]) => `<div class="due"><span>店名有「${esc(w)}」就算<b>${esc(c)}</b></span><button data-unrule="${esc(w)}">刪掉</button></div>`).join('') || '<p class="soft">還沒有。</p>'}
    <div class="addrule"><label class="f"><span>店名裡有</span><input id="word" data-keep="word" maxlength="20" value="${esc(keep.word)}"></label><label class="f"><span>就算</span><select id="wcat"><option value="">選分類</option>${CATS.map((c) => `<option ${c === keep.cat ? 'selected' : ''}>${c}</option>`).join('')}</select></label><button class="main" data-rule>加規則</button></div><p class="flag" id="ruleerr" role="alert"></p>
    <h3>記住的習慣</h3>${show.map(([k, [c, n]]) => `<div class="due habit"><span>${esc(k)}<br><span class="soft small">歸過 ${n} 次</span></span><select data-habit="${esc(k)}" aria-label="${esc(k)} 的分類">${(CATS.includes(c) ? CATS : [c, ...CATS]).map((x) => `<option ${x === c ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select><button data-forget="${esc(k)}">忘掉</button></div>`).join('') || '<p class="soft">確認第一筆之後，就會開始記。</p>'}
    ${H.length > show.length ? `<p class="gap"><button data-all>看全部 ${H.length} 家</button></p>` : ''}
    <h3>帶走或帶進來</h3><p>只有規則和習慣，不含任何一筆帳，可以分享給朋友。</p><div class="row gap"><button data-outrules>匯出規則</button><button data-pick="rules">匯入規則</button></div></div>`;
}
function drawPhone() {
  if (PHONE) {
    const say = { back: '回來了！按一下，看看有沒有通。', wait: '現在就回到主畫面，5 秒後會跳出「消費通知」。看到後再打開嗶一筆，待記錄會多一筆 $1。', denied: '要先允許通知，才能測試。到手機的設定 → 通知 → 嗶一筆，把通知和橫幅都打開。', timeout: '沒有等到。先確認按完有馬上回主畫面，也有看到「消費通知」跳出來。有跳出來卻沒通，就到捷徑看自動化的開關有沒有打開、App 有沒有加入嗶一筆。' }[setup] || '';
    return `<div class="narrow setup"><div class="hi8">${bee(passed ? 'beep' : setup === 'timeout' ? 'zzz' : 'hi')}<div><h2>${passed ? '通了，之後付款會自己記' : '讓小嗶自己記帳'}</h2><p>${passed ? (last ? `上次收到：${when({ at: last.at })}，${esc(last.said)}` : '下次付款後，回來看看待記錄。') : '兩步就好，設定一次之後都不用管。'}</p></div></div>
      <div class="opt"><h3>1　加入捷徑</h3><p>${RECIPE ? '會打開捷徑，流程都設好了。按「加入捷徑」，再把上面的自動化打開。' : '會打開捷徑。第一次要自己照下面的步驟做。'}</p><button class="${passed || setup === 'back' ? '' : 'main'}" data-setup>${RECIPE ? '一鍵加入捷徑' : '打開捷徑'}</button></div>
      <div class="opt"><h3>2　測試</h3><p>按下去之後馬上回到主畫面。小嗶會發一則通知給自己，走完整條路回來才算通。</p><button class="${!passed && setup === 'back' ? 'main' : ''}" data-test ${setup === 'wait' ? 'disabled' : ''}>${setup === 'wait' ? '等待中' : passed ? '再測一次' : '測試一下'}</button>${say ? `<p role="status" class="${setup === 'denied' || setup === 'timeout' ? 'flag' : ''}">${say}</p>` : ''}</div>
      <details class="gap" ${RECIPE ? '' : 'open'}><summary><b>${RECIPE ? '想自己設定，或要多加 App' : '捷徑裡要做的事'}</b></summary><p class="soft">需要 iOS 27。各版本的按鈕名稱可能略有差異。</p>
      <ol class="steps"><li>點<b>自動化</b>，選<b>通知</b>。App 加入<b>嗶一筆</b>（測試要用）、你的銀行、支付 App 和 LINE，文字篩選都留空。</li>
      <li>在最下面搜尋<b>嗶一筆</b>，選<b>收下付款通知</b>。</li>
      <li>每一格都先放進<b>通知</b>（Notification），再點一下那顆藍色的字，選這格要的部分：<table><tr><th>位置</th><th>選</th></tr><tr><td>「收下」後面</td><td>App</td></tr><tr><td>「通知：」後面</td><td>標題（Title）</td></tr><tr><td>最後一格</td><td>內文（Body）</td></tr></table></li>
      <li>點自動化旁邊的箭頭，把<b>啟用</b>（Enabled）打開。</li></ol></details>
      <details><summary><b>測試通了，但付款沒有進來</b></summary><ul class="steps"><li>那家銀行的 App 要加進自動化。</li><li>App 如果用 Face ID 鎖住，通知不會交給捷徑，要先解除。</li><li>通知要顯示預覽，不然讀不到金額。</li><li>把那則通知複製，貼在這裡看讀不讀得到，只試讀不會記。</li></ul><label class="f"><span>通知內文</span><textarea id="try" rows="3" placeholder="您的信用卡末四碼1234消費新臺幣350元，商店:路易莎咖啡"></textarea></label><p id="tryout" role="status"></p></details>
      <details><summary><b>哪些不會記</b></summary><p>驗證碼、交易失敗、帳單提醒、廣告、LINE 聊天都會略過，而且內文不會存進手機。</p>${(S().skipped || []).length ? `<table><tr><th>時間</th><th>來源</th><th>為什麼沒記</th></tr>${S().skipped.slice(0, 8).map((s) => `<tr><td>${md(s.at)}</td><td>${esc(s.app)}</td><td>${esc(s.why)}</td></tr>`).join('')}</table>` : ''}</details>
      <details><summary><b>還沒升級 iOS 27</b></summary><p>自動化改選<b>交易</b>，動作選<b>收下 Apple Pay 付款</b>。只有感應 Apple Pay 會觸發，LINE Pay 和掃碼付款抓不到。</p></details></div>`;
  }
  const sk = S().skipped || [];
  const sheet = `${LIVE ? '' : `<p>通知一到就寫進你自己的 Google 試算表，不用再匯入。要花比較多時間設定，而且試算表和這裡的「我的帳本」是兩本，看帳要開試算表那邊的網址。</p><h3>先蓋好試算表</h3>
    <ol class="steps"><li>開一份空白的 Google 試算表，點<b>擴充功能 → Apps Script</b>。</li>
    <li>把 <code>Code.gs</code> 的內容全部換成這份：<button data-get="Code">複製後端程式</button></li>
    <li>左邊按 <b>+ → HTML</b>，檔名打 <code>Index</code>，內容全部換成這份：<button data-get="Index">複製頁面程式</button></li>
    <li>上面選 <code>setup</code> 再按<b>執行</b>，同意權限。執行紀錄會出現一串金鑰，先留著。</li>
    <li><b>部署 → 新增部署作業 → 網頁應用程式</b>，做兩次：<table><tr><th>用途</th><th>執行身分</th><th>誰可以存取</th></tr><tr><td>收通知</td><td>我</td><td>所有人（不是「擁有 Google 帳戶的所有人」）</td></tr><tr><td>看帳本</td><td>我</td><td>只有我自己</td></tr></table></li>
    <li>把「看帳本」的網址用 Safari 打開，加到主畫面。「收通知」的網址等一下貼進捷徑，它只能新增，看不到帳本。</li></ol>`}
    <h3>捷徑直接送過去</h3><ol class="steps"><li>自動化一樣選<b>通知</b>，動作改用<b>取得 URL 內容</b>，網址貼「收通知」那一個，方法選 <b>POST</b>，要求主體選 <b>JSON</b>。</li>
    <li>加入四個文字欄位：<table><tr><th>名稱</th><th>內容</th></tr><tr><td><code>key</code></td><td>剛才那串金鑰</td></tr><tr><td><code>app</code></td><td>變數「通知」的 App</td></tr><tr><td><code>title</code></td><td>變數「通知」的標題</td></tr><tr><td><code>body</code></td><td>變數「通知」的內文</td></tr></table></li></ol>
    <p>金鑰被別人看到：在 Apps Script 執行 <code>resetKey</code>，舊的立刻失效，再把新的貼進捷徑。更新程式時，兩個部署都要到<b>管理部署作業</b>改成新版本，網址不會變。沒有網路時那則通知不會補送。</p>`;
  return `<div class="narrow"><h2>讓 iPhone 自動收通知</h2><p class="opt"><b>手機已經裝了嗶一筆 App？不用看這頁。</b>打開 App，到「更多 → 自動收付款通知」，照那邊的兩步做就好。這頁是給沒裝 App 的人用的。</p><p>付款通知一來，捷徑就把內容接在一個文字檔後面。想記帳時把檔案帶進來，一次整理完。檔案在你自己的 iCloud，不經過別人。</p>
    <h3>設定一次就好</h3><p class="soft">需要 iOS 27。各版本的按鈕名稱可能略有差異。</p>
    <ol class="steps"><li>打開「捷徑」，新增自動化，選<b>通知</b>，加入你的銀行、支付 App 和 LINE，並確認自動化的開關是打開的。</li>
    <li>加一個<b>文字</b>動作，先貼上這段：<button data-boxtext>複製文字</button><br>再把四個空格換成變數「通知」的日期、App、標題、內文。</li>
    <li>再加<b>附加到文字檔案</b>，檔名打 <code>嗶一筆.txt</code>，打開「換新行」。</li></ol>
    <h3>要記帳的時候</h3><p>選 iCloud 雲碟裡「Shortcuts」資料夾的 <code>嗶一筆.txt</code>。記過的不會重複，所以檔案不用清。</p><p><button class="main" data-pick="bring">選收件匣檔案</button></p>
    <h3>先拿真的通知試試看</h3><p>各家銀行的寫法不同。貼上來看讀得對不對，這裡只試讀，不會記。</p>
    <label class="f"><span>通知內文</span><textarea id="try" rows="3" placeholder="您的信用卡末四碼1234消費新臺幣350元，商店:路易莎咖啡"></textarea></label><p id="tryout" role="status"></p>
    <h3>哪些東西不會記</h3><p>驗證碼、交易失敗、帳單提醒、廣告、LINE 聊天都會跳過。不過<b>文字檔本身會留著所有通知的原文</b>，所以只加付款會用到的 App，偶爾把檔案刪掉就好。</p>${sk.length ? `<table><tr><th>時間</th><th>來源</th><th>為什麼沒記</th></tr>${sk.slice(0, 8).map((s) => `<tr><td>${md(s.at)}</td><td>${esc(s.app)}</td><td>${esc(s.why)}</td></tr>`).join('')}</table>` : ''}
    <h3>還沒升級 iOS 27</h3><p>可以改用「交易」自動化，感應 Apple Pay 時會觸發，但 LINE Pay 和掃碼付款抓不到。或是把通知複製後，在上面按「改用貼上」。</p>
    <details class="opt" ${LIVE ? 'open' : ''}><summary><b>進階：接 Google 試算表，連匯入都省掉</b></summary>${sheet}</details></div>`;
}
const placeText = () => {
  if (LIVE) return '存在你的 Google 試算表';
  if (PHONE && mode === 'mine') return canSave ? '存在這支手機裡' : '手機空間不夠，剛剛的沒有存到';
  if (mode === 'demo') return '示範資料，關掉就不見';
  const here = canSave ? '存在這台裝置' : '這個瀏覽器不讓網頁存資料，關掉就會不見';
  return { on: canSave ? '存在這台裝置和你的 Claude 私人雲端' : '存在你的 Claude 私人雲端', saving: '正在存到雲端', asking: `${here}，正在找雲端`, stuck: cloudWhy, off: cloudWhy }[cloudState] || here;
};
function drawWhere() { $('where').textContent = placeText(); $('where').dataset.s = !LIVE && mode === 'mine' && (!canSave && cloudState !== 'on' || cloudState === 'stuck' || cloudState === 'off') ? 'warn' : ''; }
function drawData() {
  const n = S().rows.filter((r) => r.status !== 'dropped').length;
  if (LIVE) return `<div class="narrow"><h2>資料存在哪</h2><p>${n} 筆帳都在你自己的 Google 試算表裡，沒有別的副本。要清除的話，直接刪掉那份試算表。Google 的版本紀錄可能還看得到舊內容。</p><div class="row gap"><button data-backup>匯出全部</button></div>${sound()}</div>`;
  if (mode === 'demo') return `<div class="narrow"><h2>資料存在哪</h2><p><b>示範資料只在這個畫面裡，重新整理就會回到原樣。</b></p><p>你自己的帳在「我的帳本」，兩邊不會混在一起。</p><div class="row gap"><button data-mode="mine">回我的帳本</button></div>${sound()}</div>`;
  const cl = { on: '也同步到你的 Claude 私人雲端，用同一個 Claude 帳號在別台裝置打開就看得到。', saving: '正在同步到你的 Claude 私人雲端。', asking: '正在找你的 Claude 私人雲端，找到就會同步。', none: '沒有同步到雲端。換手機或清掉瀏覽器資料之前，記得先匯出備份。' }[cloudState] || `${cloudWhy}。`;
  return `<div class="narrow"><h2>資料存在哪</h2><p><b>${esc(placeText())}。</b></p><p>${canSave ? '帳目存在這個瀏覽器裡。' : '這個瀏覽器不讓網頁存資料。'}${esc(cl)}</p>
    <p>雲端那份放在你個人的區域，其他打開這個頁面的人讀不到。通知原文留到你按確認為止，九碼以上的數字會先遮掉。對帳貼上的帳單不會存。</p>
    <h3>備份</h3><p>目前有 ${n} 筆。備份檔包含所有帳目、規則和預算，請自己收好。</p><div class="row gap"><button data-backup>匯出全部</button><button data-pick="backup">從備份還原</button></div>${sound()}
    <h3>清除全部</h3><p>這台裝置和雲端的帳目、規則、預算都會刪掉，其他裝置下次打開也會一起清。</p><p class="gap"><button class="bad" data-wipe>清除全部</button></p></div>`;
}
const tint = () => { if (pref.tint === 'green') document.documentElement.dataset.tint = 'green'; else delete document.documentElement.dataset.tint; };
const sound = () => `<label class="ck gap"><input type="checkbox" id="sound" ${pref.sound ? 'checked' : ''}>記帳時嗶一聲</label><div class="row gap"><span>輔色</span><div class="chips"><button data-tint="" aria-pressed="${pref.tint !== 'green'}">灰藍</button><button data-tint="green" aria-pressed="${pref.tint === 'green'}">綠色</button></div></div>`;

/* 畫面更新 */
// 重畫會換掉整塊內容，所以先記住焦點和游標，畫完放回去
function draw() {
  const a = document.activeElement, dlg = $('dlg').open;
  const attr = a && ['data-m', 'data-tab', 'data-open', 'data-cat', 'data-copy', 'data-kind', 'data-more', 'data-budget', 'data-habit', 'data-gcat', 'data-group', 'data-pick1', 'data-memo', 'data-skip', 'data-rec', 'data-size8', 'data-step', 'data-day8', 'data-monthly', 'data-view', 'data-go', 'data-all'].find((k) => a.hasAttribute(k));
  const inBox = a && ($('main').contains(a) ? $('main') : $('sheet').contains(a) ? $('sheet') : null);
  const where = !a || dlg || !inBox ? '' : a.id ? '#' + CSS.escape(a.id) : attr ? `[${attr}="${CSS.escape(a.getAttribute(attr))}"]` : '';
  const caret = where && a.matches('input:not([type=checkbox]):not([type=datetime-local]),textarea') ? [a.selectionStart, a.selectionEnd] : null;
  const opened = [...$('main').querySelectorAll('details[open]>summary>b:first-child')].map((x) => x.textContent), wasCols = !!$('main').querySelector('.cols[open]');
  paint();
  $('main').querySelectorAll('details>summary>b:first-child').forEach((x) => { if (opened.includes(x.textContent)) x.parentNode.parentNode.open = true; });
  if (wasCols && $('main').querySelector('.cols')) $('main').querySelector('.cols').open = true;
  const to = where && inBox.querySelector(where);
  // iPhone 上選單一拿到焦點就會自己打開，選完又跳出來一次，所以觸控裝置不放回去
  if (to && !(to.matches('select') && matchMedia('(pointer:coarse)').matches)) { to.focus({ preventScroll: true }); if (caret) to.setSelectionRange(...caret); }
}
let usualKey = '';
function paint() {
  const n = pending().length;
  document.body.dataset.tab = tab; document.body.dataset.mode = LIVE ? 'sheet' : mode;
  $('badge').textContent = n || '';
  $('demo').hidden = mode !== 'demo';
  document.querySelectorAll('#modes [data-mode]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.mode === mode));
  document.querySelectorAll('nav [data-tab]').forEach((b) => { if (b.dataset.tab === (tab === 'list' ? 'wait' : tab)) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
  $('main').innerHTML = { wait: drawWait, spend: drawSpend, list: drawList, fixed: drawFixed, more: drawMore }[tab]();
  if (tab === 'spend' && $('days')) showDay(daySel && daySel <= dayData.length ? daySel - 1 : null);
  const U = usual(S().rows, now()), k = U.join('|');
  if (k !== usualKey) { usualKey = k; $('usual').replaceChildren(...U.map((x) => { const b = document.createElement('button'); b.type = 'button'; b.dataset.fill = x; b.textContent = x; return b; })); }
  paintSheet(); drawWhere();
}
function go(t, p = '') { tab = t; page = p; daySel = 0; paint(); scrollTo(0, 0); }
function setMode(m) {
  if (m === mode) return;
  mode = m; if (m === 'demo' && !book.demo) book.demo = demoBook(now());
  day = ''; monthly = false; for (const k in choice) delete choice[k]; filter = { kind: '', cat: '' }; view = 'one'; keep.q = ''; for (const k in picks) delete picks[k]; keep.bill = ''; keep.map = null; keep.card = ''; ym = monthOf(now()); page = '';
  if ($('dlg').open) $('dlg').close();
  $('toast').hidden = true;
  draw(); scrollTo(0, 0);
}
function setPaste(on) {
  pasteMode = on; $('typing').hidden = on; $('pasting').hidden = !on; $('go').textContent = on ? '嗶，讀進來' : '嗶，記下來'; $('swap').textContent = on ? '改用打字' : '改用貼上'; $('fromfile').hidden = !on; $('qe').textContent = '';
  $(on ? 'qp' : 'qa').focus();
}

/* 操作 */
function gather(box, r, d) {
  const p = { ...d };
  box.querySelectorAll('[data-f]').forEach((e) => { p[e.dataset.f] = e.type === 'checkbox' ? e.checked : e.value; });
  if ('amount' in p) p.amount = num(p.amount);
  if ('when' in p) {
    const m = String(p.when).match(/^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)/), was = stampOf(r.at).replace(' ', 'T');
    // 沒動過就不要送，不然只有日期的帳會被當成有時間
    if (m && p.when.slice(0, 16) !== was) { p.at = dateAt(...m.slice(1, 6).map(Number)); p.noTime = false; }
    delete p.when;
  }
  if (!('cat' in p)) p.cat = r.cat;
  return p;
}
// 復原時連這次學到的習慣一起退回，所以要記住確認前的樣子
const undoing = (r, p) => {
  const name = 'merchant' in p ? p.merchant : r.merchant, key = shop(name);
  return { row: r, habit: { name, cat: p.cat || r.cat, before: has(S().learned, key) ? S().learned[key] : null } };
};
async function undo(list) {
  for (const a of [...list].reverse()) { const r = await run('undo', a); if (r.error) return toast(r.error); }
  toast('復原了');
}
const shut = (id) => { $('dlg').close(); const b = document.querySelector(`#stage [data-open="${CSS.escape(id)}"]`); if (b) b.focus({ preventScroll: true }); };
async function submit(box) {
  const id = box.dataset.form, r = rowOf(id); if (!r) return;
  const p = gather(box, r, edit), err = (t) => { const e = box.querySelector('[data-err]'); if (e) e.textContent = t; };
  if ('amount' in p && !(p.amount > 0)) return err('金額要大於 0');
  const undoIt = undoing(r, p), res = await run('confirm', { id, patch: p });
  if (res.error) return err(res.error);
  delete choice[id]; shut(id);
  toast(r.status === 'pending' ? '記好了' : '改好了', '復原', () => undo([undoIt]));
}
// 帶進來之後說清楚：幾筆新的、幾筆配到、幾筆沒記和原因
function brought(r) {
  const parts = [];
  if (r.kind === 'invoice') {
    if (!r.read) return { got: 0, said: r.bad ? '讀不懂這個發票檔，格式可能又改過了' : '裡面沒有發票' };
    parts.push(r.added && `${r.added} 張新的`, r.paired && `${r.paired} 張配到已經記過的`, r.known && !r.added && !r.paired && '這些都帶過了', r.voided && `${r.voided} 張後來作廢，等你看`, r.bad && `${r.bad} 行讀不懂`, r.full && `待確認滿了，還有 ${r.full} 張沒進來`);
  } else if (r.kind === 'inbox') {
    if (!r.read) return { got: 0, said: '收件匣是空的' };
    parts.push(r.added && `${r.added} 筆新的`, r.merged && `${r.merged} 則是同一筆，併好了`, !r.added && !r.merged && '沒有新的付款', r.skipped && `${r.skipped} 則不用記`, r.full && `待確認滿了，還有 ${r.full} 則沒進來`);
  } else {
    const c = (k) => r.log.filter((x) => x.result === k).length, bad = r.log.filter((x) => x.result === 'skipped' || x.result === 'full');
    parts.push(c('added') && `讀到 ${c('added')} 筆`, c('merged') && `${c('merged')} 則是同一筆，併好了`, c('repeat') && `${c('repeat')} 則之前貼過`, bad.length && `${bad.length} 則沒記：${[...new Set(bad.map((x) => x.why))].join('、')}`);
    return { got: c('added') + c('merged'), said: parts.filter(Boolean).join('。') };
  }
  if (r.added > 5) view = 'group';
  return { got: r.added + (r.paired || 0) + (r.merged || 0) + (r.voided || 0), said: parts.filter(Boolean).join('。') };
}
async function quick() {
  $('qe').textContent = '';
  if (pasteMode) {
    const text = $('qp').value; if (!text.trim()) { $('qe').textContent = '先把通知文字貼進來'; return; }
    const r = await run('bring', { text }); if (r.error) { $('qe').textContent = r.error; return; }
    const { said, got } = brought(r);
    if (got) { beep(); $('qp').value = ''; $('adder').close(); go('wait'); toast(said || '好了'); } else $('qe').textContent = said || '沒有讀到付款';
    return;
  }
  const amount = num($('qa').value), merchant = $('qm').value.trim();
  if (!(amount > 0)) { $('qe').textContent = '先填金額'; $('qa').focus(); return; }
  const c = qcat || suggest(merchant, S().learned, S().rules).cat;
  if (!c) { $('qe').textContent = '選一個分類，下次去這家就會自己填'; return; }
  // 自己打的就是要記，不用再確認一次。日曆停在哪一天就記在那一天
  const at = day && day !== dayKey(now()) ? { at: dayAt(day), noTime: true } : {}, was = S().learned, r = await run('add', { patch: { amount, merchant, ...at } });
  if (r.error) { $('qe').textContent = r.error; return; }
  const row = rowOf(r.id), done = await run('confirm', { id: r.id, patch: { cat: c } });
  if (done.error) { $('qe').textContent = done.error; return; }
  beep(); $('qa').value = $('qm').value = ''; qcat = ''; $('adder').close(); if (tab !== 'wait') go('wait');
  toast(`嗶！${merchant || '這筆'} $${n0(amount)}，${c}`, '不要這筆', async () => { const k = shop(merchant); await run('undo', { row, habit: { name: merchant, cat: c, before: has(was, k) ? was[k] : null } }); await run('drop', { id: r.id }); });
}
// 打店名時就先把分類選好，看得到為什麼
function paintAdd() {
  const name = $('qm').value.trim(), s = suggest(name, S().learned, S().rules), c = qcat || s.cat;
  $('qcat').innerHTML = CATS.map((x) => `<button type="button" data-qcat="${x}" aria-pressed="${x === c}">${x}</button>`).join('');
  $('qwhy').textContent = !name ? '' : qcat ? '你選的' : s.why;
}
function openRow(r) {
  const wait = r.status === 'pending'; edit = { ...(has(choice, r.id) ? { cat: choice[r.id] } : {}), ...(has(memo, r.id) ? { note: memo[r.id] } : {}) };
  dialog(`<div class="tick plain" data-form="${esc(r.id)}">${wait ? `<p class="soft">${when(r)}，${r.apps.map(esc).join('和')}${/^\d{4}$/.test(r.card) ? `，卡片 ${esc(r.card)}` : ''}${r.apps.length > 1 ? '。通知已合併' : ''}</p>${r.flag ? `<p class="flag">${esc(r.flag)}</p>` : ''}${sameBox(r)}` : ''}<label class="f"><span>哪一家</span><input class="shop" id="dm" data-f="merchant" maxlength="30" value="${esc(r.merchant)}" placeholder="通知沒寫店名，自己補上"></label>${goods(r)}${form(r, edit, 'd')}
    ${wait && r.raw ? `<details class="raw"><summary>看通知原文</summary><p>${esc(r.raw)}</p><p>記錄後就會刪掉。</p></details>` : ''}<div class="row do"><p class="flag" data-err role="alert"></p><button class="main grow" data-ok>${wait ? '記錄' : '存起來'}</button><button data-no>${wait ? '略過' : '刪掉'}</button><button data-close>關閉</button></div></div>`, wait ? '記錄這一筆' : '修改這一筆');
}
const redoSplit = (box, r, t) => { box.querySelector('[data-split]').innerHTML = whoForm(r, { ...t, type: box.querySelector('[data-f=type]').value, amount: box.querySelector('[data-f=amount]').value }); };

const ACT = {
  mode: (v) => setMode(v),
  tab: (v) => go(v),
  go: (v) => go('more', v),
  cat: (v, b, box) => { edit.cat = v; box.querySelectorAll('[data-cat]').forEach((x) => x.setAttribute('aria-pressed', x === b)); },
  ok: (v, b, box) => submit(box),
  n: (v, b, box) => {
    const t = edit, r = rowOf(box.dataset.form), people = [...(splitOf(r, t) || { people: [] }).people];
    if (v > 0) people.push({ name: '', paid: false }); else people.pop();
    t.split = people.length ? { people } : null; redoSplit(box, r, t);
    const again = box.querySelector(`[data-n="${v}"]`); (again && !again.disabled ? again : box.querySelector('[data-n="1"]')).focus({ preventScroll: true });
  },
  no: async (v, b, box) => { const r = rowOf(box.dataset.form), res = await run('drop', { id: r.id }); if (res.error) return toast(res.error); $('dlg').close(); toast(r.status === 'pending' ? '略過了' : '刪掉了', '復原', () => undo([{ row: r }])); },
  open: (v) => { const r = rowOf(v); if (r) openRow(r); },
  close: () => $('dlg').close(),
  skip: async (v) => { const r = rowOf(v), res = await run('drop', { id: v }); toast(res.error || '略過了', res.error ? '' : '復原', () => undo([{ row: r }])); },
  rec: async (v, b) => {
    const r = rowOf(v), c = catOf(r), sel = b.parentNode.querySelector('select');
    if (!r.amount) { openRow(r); return; }
    if (spendish(r) && !c) { toast('先選分類，下次去這家就會自己填'); if (sel) sel.focus(); return; }
    const p = { ...(spendish(r) ? { cat: c } : {}), note: memoOf(r).trim() }, u = undoing(r, p), res = await run('confirm', { id: v, patch: p });
    if (res.error) return toast(res.error);
    delete choice[v]; delete memo[v]; beep(); toast(`記好了${c ? `，${c}` : ''}`, '復原', () => undo([u]));
  },
  size8: () => { size = size === 'peek' ? 'half' : size === 'half' ? 'full' : 'peek'; paintSheet(); $('sheet').querySelector('.grab').focus({ preventScroll: true }); },
  today: () => { day = ''; draw(); const b = $('main').querySelector('.week .now'); if (b) b.focus({ preventScroll: true }); },
  day8: (v) => { day = v; draw(); },
  step: (v) => { const sel = day || dayKey(now()), n = Number(v); if (monthly) { const x = monthSpan(addMonths(sel.slice(0, 7), n)); day = dayKey(dateAt(x.y, x.m, Math.min(tw(dayAt(sel)).d, x.days), 12)); } else day = dayKey(dayAt(sel) + n * 7 * DAY); if (day > dayKey(now())) day = dayKey(now()); draw(); },
  monthly: (v) => { monthly = !!v; draw(); },
  find: () => { ym = (day || dayKey(now())).slice(0, 7); go('list'); $('q').focus({ preventScroll: true }); },
  spendof: (v) => { ym = v; go('spend'); },
  add: () => { qcat = ''; setPaste(false); paintAdd(); $('adder').showModal(); $('qa').focus(); },
  closeadd: () => $('adder').close(),
  qcat: (v) => { qcat = v; paintAdd(); },
  tint: (v) => { pref.tint = v; try { localStorage.setItem(PREF, JSON.stringify(pref)); } catch (x) { /* 這次有效就好 */ } tint(); draw(); },
  view: (v) => { view = v; draw(); },
  group: async (v) => { const g = groupsOf(pending()).find((x) => x.k === v); if (g) await saveGroups([g]); },
  allgroups: async () => saveGroups(groupsOf(pending()).filter((g) => g.cat && g.known)),
  join: async (v, b, box) => { const a = rowOf(box.dataset.form), x = rowOf(v), r = await run('join', { id: a.id, into: v }); if (r.error) return toast(r.error); $('dlg').close(); toast('併成一筆了', '復原', () => undo([{ row: x }, { row: a }])); },
  setup: () => { setup = ''; PHONE.postMessage({ op: 'setup', link: RECIPE }); },
  test: () => { setup = 'wait'; passed = 0; draw(); PHONE.postMessage({ op: 'test' }); },
  boxtext: () => copy('@@嗶｜ ｜ \n \n ', '複製好了，貼進捷徑的文字動作'),
  demoinv: async () => { const r = await run('bring', { text: demoInvoices(now()) }); go('wait'); toast(brought(r).said); draw(); },
  sim: async () => { const t = SAMPLES[Math.floor(Math.random() * 3)], m = fill(t, Math.floor(Math.random() * 3)); beep(); const r = await run('ingest', { msg: { ...m, at: now() } }); toast({ added: '嗶！多了一筆待確認', merged: '兩則通知是同一筆，併好了', repeat: '這則剛剛收過了' }[r.result] || r.error || '這則不用記'); },
  m: (v) => { const x = addMonths(ym, Number(v)); if (x > monthOf(now())) return; ym = x; daySel = 0; draw(); },
  cats: (v) => { keep.q = ''; filter = { kind: '', cat: v }; if (tab !== 'list') go('list'); else draw(); },
  kind: (v) => { filter.kind = v; draw(); },
  back: async (v, b) => { const i = Number(b.dataset.i), r = await run('paid', { id: v, i, on: true }); toast(r.error || '記下來了', r.error ? '' : '復原', () => run('paid', { id: v, i, on: false })); },
  copy: () => copy(tsv(listed().filter((r) => r.status === 'done')), '複製好了，到試算表貼上就可以'),
  csv: () => saveFile(`嗶一筆-${ym}.csv`, csv(listed().filter((r) => r.status === 'done')), 'text/csv;charset=utf-8'),
  dump: () => { $('dump').select(); navigator.clipboard.writeText($('dump').value).then(() => { $('dlg').close(); toast('複製好了'); }, () => toast('請長按選取，自己複製')); },
  budget: () => dialog(`<div class="stack"><h2>每月預算</h2><p class="soft">空著就是不設。每個月都一樣。</p>${CATS.map((c, i) => `<label class="budget"><span>${c}</span><input inputmode="numeric" id="b${i}" data-b="${c}" maxlength="8" value="${(S().budgets || {})[c] || ''}" placeholder="不設"></label>`).join('')}<div class="row do"><p class="flag" id="berr" role="alert"></p><button class="main grow" data-setb>存起來</button><button data-close>取消</button></div></div>`, '每月預算'),
  setb: async () => {
    const F = [...$('dlg').querySelectorAll('[data-b]')].map((e) => [e.dataset.b, e.value.trim() === '' ? 0 : num(e.value)]);
    const wrong = F.find(([, v]) => !(v >= 0 && v <= 1e7)); if (wrong) { $('berr').textContent = `${wrong[0]}要填數字`; return; }
    for (const [c, v] of F) if (v !== ((S().budgets || {})[c] || 0)) { const r = await run('budget', { cat: c, amount: v }); if (r.error) { $('berr').textContent = r.error; return; } }
    $('dlg').close(); toast('預算存好了');
  },
  not: async (v) => { const r = await run('ignore', { name: v, on: true }); toast(r.error || `${v} 不算固定扣款了`, r.error ? '' : '復原', () => run('ignore', { name: v, on: false })); },
  fillin: async () => { const M = match, r = await run('lines', { lines: M.billOnly.map(({ id, at, desc, amount }) => ({ id, at, desc, amount })) }); toast(r.error || `補了 ${r.n} 筆到待確認${r.full ? '。待確認滿了，先確認一些再補' : ''}`, r.error ? '' : '去確認', () => go('wait')); },
  fix: async (v) => { const d = match.diff[v], r = await run('fix', { id: d.row.id, amount: Math.abs(d.line.amount) }); toast(r.error || '改好了，在待確認等你看', r.error ? '' : '復原', () => undo([{ row: d.row }])); },
  clearbill: () => { keep.bill = ''; keep.map = null; draw(); },
  sample: () => { keep.bill = DEMO_BILL(now()); keep.map = null; draw(); },
  rule: async () => { const r = await run('rule', { word: keep.word, cat: keep.cat || '' }); if (!keep.cat && !r.error) { $('ruleerr').textContent = '先選一個分類'; return; } if (r.error) { $('ruleerr').textContent = r.error; return; } keep.word = keep.cat = ''; draw(); toast(`規則加好了${r.dropped ? `，${r.dropped} 家店的舊習慣改照這條` : ''}`); },
  unrule: async (v) => { const c = S().rules[v], r = await run('rule', { word: v, cat: '' }); toast(r.error || '規則刪掉了', r.error ? '' : '復原', () => run('rule', { word: v, cat: c })); },
  forget: async (v) => { const r = await run('habit', { key: v, cat: '' }); toast(r.error || `忘掉${v}了，下次重新猜`); },
  all: () => { keep.all = true; draw(); },
  outrules: () => saveFile('嗶一筆-規則.json', exportLearned(S()), 'application/json'),
  backup: () => saveFile(`嗶一筆-備份-${stampOf(now()).slice(0, 10)}.json`, JSON.stringify({ app: 'beep-backup', v: 2, state: { ...S(), skipped: [], info: undefined } }), 'application/json'),
  pick: (v) => { picking = v; if (v === 'bill' || v === 'bring') { $('file').accept = '.csv,.txt,.tsv,text/csv,text/plain'; $('file').click(); return; } dialog(`<div class="stack"><h2>${v === 'rules' ? '匯入規則' : '從備份還原'}</h2><p>${v === 'rules' ? '同樣的店會改成檔案裡的分類。' : '備份會和現在的帳合併，不會蓋掉後來記的。'}</p><button data-file>選檔案</button><label class="f"><span>或把內容貼在這裡</span><textarea id="paste-in" rows="5"></textarea></label><p class="flag" id="perr" role="alert"></p><div class="row"><button class="main grow" data-load>帶進來</button><button data-close>取消</button></div></div>`, '匯入'); },
  file: () => { $('file').accept = '.json,application/json'; $('file').click(); },
  load: () => bring($('paste-in').value),
  wipe: () => dialog(`<div class="stack"><h2>真的要全部清掉嗎</h2><p>${S().rows.filter((r) => r.status !== 'dropped').length} 筆帳、${Object.keys(S().rules).length} 條規則和所有習慣、預算都會刪掉。這個動作不能復原。</p><p class="soft">需要的話先匯出備份。雲端會留一個清除時間，讓其他裝置知道要一起清。</p><div class="row"><button class="bad grow" data-wiped>全部清掉</button><button class="main grow" data-close>先不要</button></div></div>`, '清除全部'),
  wiped: () => { book.mine = wipe(book.mine, now()); try { localStorage.removeItem(KEY); saved = null; } catch (e) { /* 本來就沒存 */ } save(); cloud.later(); $('dlg').close(); go('wait'); toast('都清掉了'); },
  fill: (v) => { $('qm').value = v; qcat = ''; paintAdd(); $(num($('qa').value) > 0 ? 'go' : 'qa').focus(); },
  get: (v, b) => fetch(`./setup/${v}.txt`).then((r) => { if (!r.ok) throw 0; return r.text(); }).then((t) => copy(t, '複製好了')).catch(() => { b.textContent = '這裡拿不到，請用 dist/setup 裡的檔案'; }),
};
async function saveGroups(G) {
  const backs = []; let n = 0, L = S().learned;
  // 每記一筆習慣就多一次，復原要一筆一筆退，所以先算好每一步之前的樣子
  for (const g of G) { const u = g.rows.map((x) => { const row = rowOf(x.id), k = shop(row.merchant), before = has(L, k) ? L[k] : null; L = learn(L, row.merchant, g.cat); return { row, habit: { name: row.merchant, cat: g.cat, before } }; }), r = await run('batch', { ids: g.rows.map((x) => x.id), cat: g.cat }); if (r.error) { toast(r.error); return; } delete picks[g.k]; backs.push(...u); n += r.n; }
  toast(`${n} 筆記好了`, '復原', () => undo(backs));
}
let picking = '';
async function bring(text) {
  let d = null; try { d = JSON.parse(String(text).replace(/^\ufeff/, '')); } catch (e) { /* 下面會說明 */ }
  const err = (t) => { $('perr').textContent = t; };
  if (!d) return err('讀不懂這個內容');
  if (picking === 'rules') { const r = await run('learned', { data: d }); if (r.error) return err(r.error); $('dlg').close(); toast(`帶進 ${r.n} 條`); return; }
  if (d.app !== 'beep-backup' || !d.state) return err('這不是嗶一筆的備份');
  const inc = normalize(d.state), was = book.mine.rows.length;
  // 清除之後再還原備份，是使用者明確要這些帳回來，所以當成現在新增的
  const old = book.mine.wiped || 0;
  if (old && inc.rows.length) { const t = Math.max(now(), book.mine.hi + 1); inc.rows = inc.rows.map((r) => (r.b <= old ? { ...r, b: t, f: {} } : r)); for (const m of ['learned', 'budgets', 'rules', 'ignore']) for (const k in inc[m]) inc.clk[`${m}:${k}`] = Math.max(inc.clk[`${m}:${k}`] || 0, t); inc.hi = t; }
  book.mine = merge(book.mine, { ...inc, wiped: 0 }); save(); cloud.later(); $('dlg').close(); draw(); toast(`還原好了，多了 ${book.mine.rows.length - was} 筆`);
}
$('file').addEventListener('change', async () => {
  const f = $('file').files[0]; $('file').value = ''; if (!f) return;
  if (f.size > 3e7) return toast('檔案太大了');
  const buf = await f.arrayBuffer(); let text = new TextDecoder('utf-8').decode(buf);
  // 不少銀行的 CSV 還是 Big5，用 UTF-8 讀會變成一堆問號方塊
  if ((picking === 'bill' || picking === 'bring') && text.includes('\ufffd')) { try { text = new TextDecoder('big5').decode(buf); } catch (e) { /* 照原樣 */ } }
  if (picking === 'bring') { const r = await run('bring', { text }); if (r.error) return toast(r.error); const { got, said } = brought(r); if (got) { beep(); if ($('adder').open) $('adder').close(); go('wait'); } toast(said || '沒有讀到付款'); return; }
  if (picking === 'bill') { keep.bill = text; keep.map = null; draw(); } else bring(text);
});

document.addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b || b.disabled) return;
  const k = Object.keys(b.dataset).find((x) => has(ACT, x));
  if (k) ACT[k](b.dataset[k], b, b.closest('[data-form]'));
  else if (b.id === 'swap') setPaste(!pasteMode);
});
$('reader').addEventListener('submit', (e) => { e.preventDefault(); quick(); });
document.addEventListener('input', (e) => {
  const t = e.target, f = t.dataset.f;
  if (t.dataset.memo) { memo[t.dataset.memo] = t.value; return; }
  if (t.id === 'qm') { qcat = ''; paintAdd(); return; }
  if (t.id === 'try') { const v = t.value.trim(), p = v ? parse({ body: v, at: now() }) : null; $('tryout').textContent = !p ? '' : !p.ok ? `不會記：${p.why}` : `${TYPE_NAME[p.type]} ${p.cur} ${n0(p.amount)}，店家${p.merchant ? '「' + p.merchant + '」' : '沒讀到'}${p.merchant ? `，分類會先選「${suggest(p.merchant, S().learned, S().rules).cat || '留給你選'}」` : ''}${p.sure ? '' : '。金額不太確定，會請你再看一眼'}`; return; }
  if (t.dataset.keep) { keep[t.dataset.keep] = t.value; if (t.id === 'probe') $('probed').textContent = probe(); if (t.id === 'q' && !e.isComposing) draw(); if (t.id === 'bill') { keep.map = null; clearTimeout(draw.bill); draw.bill = setTimeout(draw, t.value.length > 5000 ? 400 : 150); } return; }
  const box = t.closest('[data-form]'); if (!box) return;
  const d = edit, r = rowOf(box.dataset.form); if (!r) return;
  if (t.dataset.part !== undefined) {
    // 只換旁邊的字，不重畫，不然打到一半游標會跳走
    const i = Number(t.dataset.part), v = num(t.value); d.split = { people: splitOf(r, d).people.map((p, j) => (j !== i ? p : { ...p, amount: v >= 0 ? v : undefined })) };
    const x = { type: 'spend', cur: r.cur, amount: num(d.amount) || r.amount || 0, split: d.split }; box.querySelector('[data-say]').textContent = splitSay(x); box.querySelectorAll('[data-part]').forEach((e) => { e.placeholder = n0(shares(x).each); }); return;
  }
  if (t.dataset.who !== undefined || t.dataset.paid !== undefined) { const i = Number(t.dataset.who ?? t.dataset.paid); d.split = { people: splitOf(r, d).people.map((p, j) => (j !== i ? p : t.dataset.who !== undefined ? { ...p, name: t.value } : { ...p, paid: t.checked, back: t.checked ? now() : undefined })) }; return; }
  if (!f) return;
  d[f] = t.type === 'checkbox' ? t.checked : t.value;
  if (f === 'amount') { if (splitOf(r, d)) redoSplit(box, r, d); }
  if (f === 'type') { const chipsNow = box.querySelector('.chips'), sp = t.value === 'spend' || t.value === 'refund'; if (chipsNow) chipsNow.parentNode.hidden = !sp; else if (sp) t.closest('.pair').insertAdjacentHTML('beforebegin', `<div class="f"><span>算哪一類</span>${chips(d.cat, 'data-cat')}</div>`); redoSplit(box, r, d); }
});
document.addEventListener('compositionend', (e) => { if (e.target.id === 'q') { keep.q = e.target.value; draw(); } });
document.addEventListener('change', async (e) => {
  const t = e.target;
  if (t.dataset.col || t.id === 'flip') { const T = table(keep.bill); keep.map = { ...(keep.map || guess(T, now())) }; if (t.id === 'flip') keep.map.flip = t.checked; else keep.map[t.dataset.col] = Number(t.value); draw(); }
  else if (t.id === 'cards') { keep.card = t.value; draw(); }
  else if (t.id === 'wcat') keep.cat = t.value;
  else if (t.dataset.pick1) { choice[t.dataset.pick1] = t.value; draw(); }
  else if (t.dataset.gcat) { picks[t.dataset.gcat] = t.value; draw(); }
  else if (t.dataset.habit) { const r = await run('habit', { key: t.dataset.habit, cat: t.value }); toast(r.error || '改好了'); }
  else if (t.id === 'sound') { pref.sound = t.checked; try { localStorage.setItem(PREF, JSON.stringify(pref)); } catch (x) { /* 這次有效就好 */ } if (pref.sound) beep(); }
});
document.addEventListener('keydown', (e) => {
  if (e.target.id === 'days') {
    const n = dayData.length, i = { ArrowLeft: daySel - 2, ArrowRight: daySel, Home: 0, End: n - 1 }[e.key];
    if (i !== undefined) { e.preventDefault(); showDay(Math.min(n - 1, Math.max(0, i))); }
    return;
  }
  // Safari 選字的 Enter 會在組字結束後才送出，isComposing 已經是 false，要靠 229 認出來
  if (e.key !== 'Enter') return;
  if (e.isComposing || e.keyCode === 229) { if (e.target.closest('#reader')) e.preventDefault(); return; }
  if (e.target.matches('input[data-f]:not([type=checkbox]),input[data-who]')) { e.preventDefault(); submit(e.target.closest('[data-form]')); }
  else if (e.target.matches('[data-memo]')) { e.preventDefault(); e.target.blur(); }
  else if (e.target.matches('#word')) { e.preventDefault(); ACT.rule(); }
  else if (e.target.matches('[data-b]')) { e.preventDefault(); ACT.setb(); }
});
const overDay = (e) => { const box = $('days'); if (!box || !box.contains(e.target)) return; const r = box.getBoundingClientRect(); showDay(Math.min(dayData.length - 1, Math.max(0, Math.floor(((e.clientX - r.left) / r.width) * dayData.length)))); };
// 待記錄視窗可以用拖的，放開時停在下一個大小
let grab = null;
$('sheet').addEventListener('pointerdown', (e) => { grab = e.target.closest('.grab') && innerWidth < 761 ? e.clientY : null; });
addEventListener('pointerup', (e) => {
  if (grab === null) return; const d = e.clientY - grab; grab = null; if (Math.abs(d) < 24) return;
  const L = ['peek', 'half', 'full'], stop = (x) => { x.stopPropagation(); x.preventDefault(); };
  size = L[Math.min(2, Math.max(0, L.indexOf(size) + (d < 0 ? 1 : -1)))];
  // 拖完不要再觸發一次點擊
  addEventListener('click', stop, true); setTimeout(() => { removeEventListener('click', stop, true); paintSheet(); }, 30);
});
document.addEventListener('pointermove', overDay);
document.addEventListener('pointerdown', overDay);

/* 開始 */
if (PHONE) $('modes').hidden = true; // 示範是給網頁訪客看的，自己的 App 不需要
$('logo').innerHTML = bee('hi'); $('helper').innerHTML = bee('beep');
try { pref = { ...pref, ...JSON.parse(localStorage.getItem(PREF) || '{}') }; } catch (e) { /* 用預設 */ }
tint();
if (LIVE) {
  $('modes').hidden = true; $('main').innerHTML = '<p class="none8">正在打開試算表</p>';
  google.script.run.withSuccessHandler((s) => { book.mine = s; draw(); }).withFailureHandler(() => { $('main').innerHTML = '<div class="calm"><h2>沒有連上試算表</h2><p>請重新整理。</p></div>'; }).api('load', {});
  const calm = () => !document.hidden && !busy && !$('dlg').open && !$('adder').open && !(document.activeElement.closest('main') && document.activeElement.matches('input,select,textarea'));
  // 更新途中若使用者又做了別的事，這份就過期了，不能蓋上去
  setInterval(() => { if (!calm()) return; const mine = turn; google.script.run.withSuccessHandler((s) => { if (!calm() || turn !== mine) return; const n = pending().length; book.mine = s; draw(); if (pending().length > n) beep(); }).api('load', {}); }, 60000);
} else {
  const old = readStored();
  if (old) { saved = old[0]; book.mine = old[1]; }
  try { localStorage.setItem('beep-test', '1'); localStorage.removeItem('beep-test'); } catch (e) { canSave = false; }
  draw();
  addEventListener('storage', (e) => { if (e.key === KEY && e.newValue) { const o = readStored(); if (o) take(o[1]); } });
  if (PHONE) {
    // App 收到的通知在這裡進帳本。帳本存好之後，App 才會刪掉原本那幾則
    window.beepInbox = (list, seen) => {
      last = seen || last;
      if (!list.length) return;
      let s = book.mine;
      for (const e of list) s = stamp(s, e.notice ? apply(s, 'ingest', { msg: e.notice }, now()).state : { ...s, skipped: [{ at: e.skip.at, app: e.skip.app, why: e.skip.why }, ...s.skipped].slice(0, 30) }, now());
      const more = s.rows.filter((r) => r.status === 'pending').length > book.mine.rows.filter((r) => r.status === 'pending').length;
      book.mine = s; save(list.map((e) => e.id));
      if (more && mode === 'mine' && document.hasFocus()) beep();
      if (mode === 'mine' && !$('adder').open) draw();
    };
    window.beepSetup = (what) => { if (what === 'passed') { passed = now(); setup = ''; beep(); } else setup = what; if ($('dlg').open || $('adder').open) return; if (what === 'passed') { go('wait'); toast('通了！多了一筆 $1 的測試，按略過就好'); } else if (tab === 'more' && page === 'phone') draw(); else if (what === 'back') go('more', 'phone'); };
    window.beepFull = () => { canSave = false; drawWhere(); toast('手機空間不夠，沒有存到'); };
    PHONE.postMessage({ op: 'ready' });
  }
  cloud.start();
  if (claude) claude.use('downloads').then((d) => { downloads = d; }, () => {});
}
