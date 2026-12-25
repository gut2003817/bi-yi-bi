// 介面。帳目的計算都在 core/，這裡只負責畫面、存檔和把操作送出去
import { apply, csv, tsv, owed, shares, cost, summary, exportLearned, TYPE_NAME } from '../core/ledger.js';
import { CATS, shop, suggest } from '../core/classify.js';
import { parse } from '../core/parse.js';
import { tw, stampOf, monthOf, addMonths, monthSpan, dateAt } from '../core/time.js';
import { monthReport, daily, topShops, budgetsOf, usual, reason } from '../core/insight.js';
import { recurring } from '../core/recurring.js';
import { table, guess, linesOf, reconcile } from '../core/reconcile.js';
import { fresh, stamp, wipe, merge, normalize, canon } from '../core/sync.js';
import { cloudSync } from './cloud.js';
import { demoBook, DEMO_BILL, SAMPLES, fill } from './demo.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt() + ';');
const has = (o, k) => Object.prototype.hasOwnProperty.call(o || {}, k);
// 在 Apps Script 裡開啟時，帳本就是那份試算表
const LIVE = typeof google !== 'undefined' && google.script && google.script.run;
const KEY = 'beep-book', PREF = 'beep-pref';
const claude = window.claude && typeof window.claude.use === 'function' ? window.claude : null;

const book = { mine: fresh(), demo: null };
let mode = 'mine', tab = 'wait', page = '', ym = monthOf(Date.now()), busy = false, turn = 0, toastTimer;
let draft = {}, focusId = '', open = false, edit = {}, filter = { kind: '', cat: '' }, daySel = 0, pasteMode = false;
const keep = { bill: '', map: null, card: '', word: '', cat: '', probe: '', all: false };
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
  try { const t = localStorage.getItem(KEY); return t && t !== saved ? [t, normalize(JSON.parse(t))] : null; } catch (e) { return null; }
}
function save() {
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
function dialog(html, label) { $('dlg').innerHTML = html; $('dlg').setAttribute('aria-label', label); if (!$('dlg').open) $('dlg').showModal(); $('dlg').scrollTop = 0; }
const closeRow = '<div class="row end"><button data-close>關閉</button></div>';
async function copy(text, okText) {
  try { await navigator.clipboard.writeText(text); toast(okText); } catch (e) { showText(text, '瀏覽器不讓我直接複製。全選下面的文字，自己複製就好。'); }
}
function showText(text, why) {
  dialog(`<div class="stack"><h2>複製內容</h2><p>${esc(why)}</p><textarea id="dump" rows="9" readonly></textarea><div class="row"><button class="main" data-dump>複製</button><button data-close>關閉</button></div></div>`, '複製內容');
  $('dump').value = text; $('dump').focus(); $('dump').select();
}
async function saveFile(filename, text, type) {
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
  const el = $('reader'); el.classList.remove('beep'); void el.offsetWidth; el.classList.add('beep'); setTimeout(() => el.classList.remove('beep'), 900);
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
  return `<div class="f"><span>幾個人分</span><div class="step"><button type="button" data-n="-1" aria-label="少一人" ${n < 2 ? 'disabled' : ''}>−</button><b>${n === 1 ? '自己' : `${n} 人`}</b><button type="button" data-n="1" aria-label="多一人" ${n > 19 ? 'disabled' : ''}>+</button><span>${sp ? `每人 ${n0(sh.each)}，我出 ${n0(sh.mine)}` : ''}</span></div>
  ${sp ? sp.people.map((p, i) => `<div class="who"><input data-who="${i}" id="who${i}" maxlength="12" value="${esc(p.name)}" placeholder="朋友 ${i + 1}" aria-label="第 ${i + 1} 位朋友的名字"><label class="ck"><input type="checkbox" data-paid="${i}" ${p.paid ? 'checked' : ''}>還了</label></div>`).join('') : ''}</div>`;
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
function card(r) {
  const d = draft, wide = open || !r.amount || (spendish(r) && !r.cat), c = 'cat' in d ? d.cat : r.cat;
  return `<div class="tick" data-form="${esc(r.id)}">
    <div class="amt"><small>${r.cur === 'TWD' ? 'NT$' : esc(r.cur)}</small><span data-live>${n0(num(d.amount) || r.amount || 0)}</span></div>
    <label class="f"><span class="vh">哪一家</span><input class="shop" id="wm" data-f="merchant" maxlength="30" value="${esc('merchant' in d ? d.merchant : r.merchant)}" placeholder="通知沒寫店名，自己補上"></label>
    <p class="soft">${when(r)}，${r.apps.map(esc).join(' 和 ')}${/^\d{4}$/.test(r.card) ? `，卡片 ${esc(r.card)}` : ''}${r.apps.length > 1 ? '。兩則通知已合併' : ''}</p>
    ${spendish(r) && c ? `<p class="guess"><b>${esc(c)}</b><span>${c === r.cat ? esc(reason(r, S().rows)) : '你剛剛選的'}</span></p>` : ''}
    ${!spendish(r) ? `<p class="guess"><b>${TYPE_NAME[r.type]}</b><span>不算進花費</span></p>` : ''}
    ${r.flag ? `<p class="flag">${esc(r.flag)}</p>` : ''}
    ${wide ? form(r, d, 'w') : ''}
    <div class="row do"><p class="flag" data-err role="alert"></p><button class="main grow" data-ok>對，記下來</button>${wide && !open ? '' : `<button data-more aria-expanded="${wide}">${wide ? '收起來' : '改一下'}</button>`}<button data-no>不用記</button></div>
    ${r.raw ? `<details class="raw"><summary>看通知原文</summary><p>${esc(r.raw)}</p><p>確認後就會刪掉。</p></details>` : ''}</div>`;
}
// 正在改的那筆不能一起記，不然改到一半的內容會不見
const ready = (P) => P.filter((x) => (x.how === 'mine' || x.how === 'rule') && x.cat && x.amount > 0 && !x.flag && !(x.id === focusId && Object.keys(draft).length));
const item = (r, more = '') => {
  const sh = r.split && r.type === 'spend' ? shares(r) : null, left = sh ? r.split.people.filter((p) => !p.paid).length : 0;
  return `<button class="li" data-open="${esc(r.id)}"><b>${esc(r.merchant || '沒寫店名')}</b><span class="n">${r.type === 'refund' || r.type === 'income' ? '+' : ''}${money(r)}</span><span>${when(r)}${r.type === 'spend' ? '' : '，' + TYPE_NAME[r.type]}${r.cat ? '，' + esc(r.cat) : ''}${r.claim ? '，要報帳' : ''}${sh ? `，我出 ${n0(sh.mine)}${left ? `，${left} 人還沒還` : '，都還了'}` : ''}${r.note ? '，' + esc(r.note) : ''}${more}</span></button>`;
};
function drawWait() {
  const P = pending(), any = S().rows.some((r) => r.status === 'done');
  if (!P.length) {
    focusId = ''; draft = {}; open = false;
    return any ? `<div class="calm"><h2>都看完了</h2><p>下一次嗶之前，沒有事要做。</p>${mode === 'demo' ? '<button data-sim>模擬一次付款</button>' : ''}</div>`
      : `<div class="calm"><h2>帳本還是空的</h2><p>在上面打金額和店家，或把付款通知貼進來。每一筆都會先停在這裡，等你點頭才算數。</p><div class="row"><button data-mode="demo">先看示範長怎樣</button></div></div>`;
  }
  if (!P.some((r) => r.id === focusId)) { focusId = P[0].id; draft = {}; open = false; }
  const r = P.find((x) => x.id === focusId), known = ready(P), rest = P.filter((x) => x !== r);
  return `<div class="two"><div>${card(r)}</div><div><div class="row between"><h2>${rest.length ? `還有 ${rest.length} 筆` : '只剩這一筆'}</h2>${mode === 'demo' ? '<button data-sim>模擬一次付款</button>' : ''}</div>${known.length > 1 ? `<p class="gap"><button class="main" data-known>${known.length} 筆是老地方，一次記好</button></p>` : ''}${rest.slice(0, 60).map((r) => item(r)).join('')}${rest.length > 60 ? `<p class="soft gap">先列 60 筆，記掉幾筆就會往下補。</p>` : ''}</div></div>`;
}

/* 花費 */
const monthBar = (extra = '') => { const p = monthSpan(ym); return `<div class="month"><button data-m="-1" aria-label="上個月">←</button><h2>${p.y} 年 ${p.m} 月</h2><button data-m="1" aria-label="下個月" ${ym >= monthOf(now()) ? 'disabled' : ''}>→</button>${extra}</div>`; };
let fixCache = [null, null];
const fixed = () => { if (fixCache[0] !== S()) fixCache = [S(), recurring(S().rows, now(), S().ignore)]; return fixCache[1]; };
function dayText(D, i) { const o = D[i]; return `${monthSpan(ym).m}/${o.day}　${o.count ? `$${n0(o.sum)}，${o.count} 筆` : '沒有花錢'}`; }
let dayData = [];
function drawSpend() {
  const rows = S().rows, m = monthReport(rows, ym, now()), sp = monthSpan(ym), sum = summary(rows, sp.y, sp.m - 1);
  if (!m.count && !sum.claim && !Object.keys(sum.foreign).length) return monthBar() + `<div class="calm"><h2>這個月還沒有紀錄</h2><p>${pending().length ? `有 ${pending().length} 筆在等你確認，確認後就會算進來。` : '記下第一筆之後，這裡會告訴你錢花在哪。'}</p></div>`;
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
  const s = monthSpan(ym), K = { claim: (r) => r.claim, split: (r) => r.type === 'spend' && r.split && r.split.people.some((p) => !p.paid) };
  return S().rows.filter((r) => r.status === 'done' && r.at >= s.from && r.at < s.to && (!filter.kind || K[filter.kind](r)) && (!filter.cat || (r.cat || '沒有分類') === filter.cat)).sort((a, b) => b.at - a.at);
}
function drawList() {
  const R = listed(), O = owed(S().rows); let day = '';
  const kinds = [['', '全部'], ['claim', '要報帳'], ['split', '還沒還我']];
  return `${O.length ? `<section class="owe"><h2>別人還欠你 ${O.filter((o) => o.cur === 'TWD').length ? `<span class="n">$${n0(O.filter((o) => o.cur === 'TWD').reduce((s, o) => s + o.total, 0))}</span>` : '一些外幣'}</h2>${O.map((o) => `<details><summary><b>${esc(o.name || '沒寫名字')}</b><span class="n">${money(o, o.total)}</span></summary>${o.items.map((i) => `<div class="due"><span>${md(i.at)} ${esc(i.merchant || '沒寫店名')}，${money(o, i.each)}</span><button data-back="${esc(i.id)}" data-i="${i.i}">還了</button></div>`).join('')}</details>`).join('')}</section>` : ''}
  ${monthBar()}
  <div class="row filters"><div class="chips">${kinds.map(([k, n]) => `<button data-kind="${k}" aria-pressed="${filter.kind === k}">${n}</button>`).join('')}${filter.cat ? `<button data-cats="" aria-pressed="true">${esc(filter.cat)} ×</button>` : ''}</div></div>
  <div class="lists">${R.map((r) => { const p = tw(r.at), k = `${p.m} 月 ${p.d} 日`, h = k === day ? '' : `<p class="day">${k}</p>`; day = k; return h + item(r); }).join('') || '<p class="soft gap">這裡沒有紀錄。</p>'}</div>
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
const PAGES = { bill: ['跟帳單對帳', '貼上信用卡或銀行明細，找出漏記和記錯的'], rules: ['分類怎麼猜的', '看你教過它什麼，自己加規則'], phone: ['接上手機', '讓付款通知自動進來，不接也能用'], data: ['資料存在哪', '備份、還原、清除全部'] };
const back = '<button class="back" data-go="">← 更多</button>';
function drawMore() {
  const f = { bill: drawBill, rules: drawRules, phone: drawPhone, data: drawData }[page];
  return f ? back + f() : `<div class="menu">${Object.entries(PAGES).map(([k, [a, b]]) => `<button data-go="${k}"><b>${a}</b><span>${b}</span></button>`).join('')}</div>`;
}
let match = null;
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
  const install = LIVE ? '' : `<p>這一步可以不做。想讓通知自動進來時再設定，大約要弄一次 Google 試算表和 iPhone 捷徑。</p><p>接上之後，自動進來的帳會在你的試算表裡，和這個網頁的「我的帳本」是兩本。看帳要打開試算表那邊的網址。</p><h3>先蓋好試算表</h3>
    <ol class="steps"><li>開一份空白的 Google 試算表，點<b>擴充功能 → Apps Script</b>。</li>
    <li>把 <code>Code.gs</code> 的內容全部換成這份：<button data-get="Code">複製後端程式</button></li>
    <li>左邊按 <b>+ → HTML</b>，檔名打 <code>Index</code>，內容全部換成這份：<button data-get="Index">複製頁面程式</button></li>
    <li>上面選 <code>setup</code> 再按<b>執行</b>，同意權限。執行紀錄會出現一串金鑰，先留著。</li>
    <li><b>部署 → 新增部署作業 → 網頁應用程式</b>，做兩次：<table><tr><th>用途</th><th>執行身分</th><th>誰可以存取</th></tr><tr><td>收通知</td><td>我</td><td>所有人（不是「擁有 Google 帳戶的所有人」）</td></tr><tr><td>看帳本</td><td>我</td><td>只有我自己</td></tr></table></li>
    <li>把「看帳本」的網址用 Safari 打開，加到主畫面。「收通知」的網址等一下貼進捷徑，它只能新增，看不到帳本。</li></ol>`;
  const sk = S().skipped || [];
  return `<div class="narrow"><h2>接上手機</h2>${install}<h3>讓手機一收到通知就送過來</h3><p>需要 iOS 27。不同版本的按鈕名稱可能略有差異。</p>
    <ol class="steps"><li>打開「捷徑」，新增自動化，選<b>收到通知</b>，加入你的銀行、支付 App 和 LINE。</li>
    <li>加入動作<b>取得 URL 內容</b>，網址貼「收通知」那一個，方法選 <b>POST</b>，要求主體選 <b>JSON</b>。</li>
    <li>加入四個文字欄位：<table><tr><th>名稱</th><th>內容</th></tr><tr><td><code>key</code></td><td>剛才那串金鑰</td></tr><tr><td><code>app</code></td><td>變數「通知」的 App</td></tr><tr><td><code>title</code></td><td>變數「通知」的標題</td></tr><tr><td><code>body</code></td><td>變數「通知」的內文</td></tr></table></li>
    <li>關掉「執行時顯示」，選<b>立即執行</b>。</li></ol>
    <h3>還沒升級 iOS 27</h3><p>改用「交易」自動化，感應 Apple Pay 時會觸發。欄位換成 <code>key</code>、<code>app</code>（打「錢包」）、<code>merchant</code>、<code>amount</code>、<code>card</code>。LINE Pay 和掃碼付款抓不到。</p>
    <h3>先拿真的通知試試看</h3><p>各家銀行的寫法不同。貼上來看讀得對不對，這裡只試讀，不會記。</p>
    <label class="f gap"><span>通知內文</span><textarea id="try" rows="3" placeholder="您的信用卡末四碼1234消費新臺幣350元，商店:路易莎咖啡"></textarea></label><p id="tryout" role="status"></p>
    <h3>出問題的時候</h3><p>金鑰被別人看到：在 Apps Script 執行 <code>resetKey</code>，舊的立刻失效，再把新的貼進捷徑。假的紀錄按「不用記」就好。</p><p>更新程式：貼上新內容後，兩個部署都要到<b>管理部署作業</b>改成新版本，網址不會變。舊的帳會留著。</p><p>手機沒有網路時，那則通知不會補送，要自己手動補一筆。</p>
    <h3>哪些東西會被丟掉</h3><p>驗證碼、交易失敗、帳單提醒、廣告、LINE 聊天都不會記。卡號只留末四碼。</p>${sk.length ? `<table><tr><th>時間</th><th>來源</th><th>為什麼沒記</th></tr>${sk.slice(0, 8).map((s) => `<tr><td>${md(s.at)}</td><td>${esc(s.app)}</td><td>${esc(s.why)}</td></tr>`).join('')}</table>` : ''}</div>`;
}
const placeText = () => {
  if (LIVE) return '存在你的 Google 試算表';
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
const sound = () => `<label class="ck gap"><input type="checkbox" id="sound" ${pref.sound ? 'checked' : ''}>記帳時嗶一聲</label>`;

/* 畫面更新 */
// 重畫會換掉整塊內容，所以先記住焦點和游標，畫完放回去
function draw() {
  const a = document.activeElement, dlg = $('dlg').open;
  const attr = a && ['data-m', 'data-tab', 'data-open', 'data-cat', 'data-copy', 'data-kind', 'data-more', 'data-budget', 'data-habit', 'data-go', 'data-all'].find((k) => a.hasAttribute(k));
  const where = !a || dlg || !$('main').contains(a) ? '' : a.id ? '#' + CSS.escape(a.id) : attr ? `[${attr}="${CSS.escape(a.getAttribute(attr))}"]` : '';
  const caret = where && a.matches('input:not([type=checkbox]):not([type=datetime-local]),textarea') ? [a.selectionStart, a.selectionEnd] : null;
  const opened = [...$('main').querySelectorAll('details[open]>summary>b:first-child')].map((x) => x.textContent), wasCols = !!$('main').querySelector('.cols[open]');
  paint();
  $('main').querySelectorAll('details>summary>b:first-child').forEach((x) => { if (opened.includes(x.textContent)) x.parentNode.parentNode.open = true; });
  if (wasCols && $('main').querySelector('.cols')) $('main').querySelector('.cols').open = true;
  const to = where && $('main').querySelector(where);
  if (to) { to.focus({ preventScroll: true }); if (caret) to.setSelectionRange(...caret); }
}
let usualKey = '';
function paint() {
  const n = pending().length;
  document.body.dataset.tab = tab; document.body.dataset.mode = LIVE ? 'sheet' : mode;
  $('badge').textContent = n || ''; $('count').textContent = n ? `${n} 筆等你看` : '';
  $('demo').hidden = mode !== 'demo';
  document.querySelectorAll('#modes [data-mode]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.mode === mode));
  document.querySelectorAll('nav [data-tab]').forEach((b) => { if (b.dataset.tab === tab) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
  $('main').innerHTML = { wait: drawWait, spend: drawSpend, list: drawList, fixed: drawFixed, more: drawMore }[tab]();
  if (tab === 'spend' && $('days')) showDay(daySel && daySel <= dayData.length ? daySel - 1 : null);
  const U = usual(S().rows, now()), k = U.join('|');
  if (k !== usualKey) { usualKey = k; $('usual').replaceChildren(...U.map((x) => { const b = document.createElement('button'); b.type = 'button'; b.dataset.fill = x; b.textContent = x; return b; })); }
  drawWhere();
}
function go(t, p = '') { tab = t; page = p; daySel = 0; paint(); scrollTo(0, 0); }
function setMode(m) {
  if (m === mode) return;
  mode = m; if (m === 'demo' && !book.demo) book.demo = demoBook(now());
  draft = {}; open = false; focusId = ''; filter = { kind: '', cat: '' }; keep.bill = ''; keep.map = null; keep.card = ''; ym = monthOf(now()); page = '';
  if ($('dlg').open) $('dlg').close();
  $('toast').hidden = true;
  draw(); scrollTo(0, 0);
}
function setPaste(on) {
  pasteMode = on; $('typing').hidden = on; $('pasting').hidden = !on; $('go').textContent = on ? '嗶，讀進來' : '嗶，記一筆'; $('swap').textContent = on ? '改用打字' : '改用貼上'; $('qe').textContent = '';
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
const shut = (id) => { $('dlg').close(); const b = document.querySelector(`main [data-open="${CSS.escape(id)}"]`); if (b) b.focus({ preventScroll: true }); };
async function submit(box) {
  const id = box.dataset.form, r = rowOf(id), inDlg = !!box.closest('dialog');
  if (!r) return;
  const p = gather(box, r, inDlg ? edit : draft), err = (t) => { const e = document.querySelector(`[data-form="${CSS.escape(id)}"] [data-err]`); if (e) e.textContent = t; };
  if ('amount' in p && !(p.amount > 0)) return err('金額要大於 0');
  const undoIt = undoing(r, p), res = await run('confirm', { id, patch: p });
  if (res.error) return err(res.error);
  if (inDlg) shut(id); else if (tab === 'wait') { const ok = document.querySelector('main [data-ok]'); if (ok && document.activeElement === document.body) ok.focus({ preventScroll: true }); }
  toast(r.status === 'pending' ? '記好了' : '改好了', '復原', () => undo([undoIt]));
}
async function quick() {
  $('qe').textContent = '';
  if (pasteMode) {
    const text = $('qp').value; if (!text.trim()) { $('qe').textContent = '先把通知文字貼進來'; return; }
    const r = await run('paste', { text }); if (r.error) { $('qe').textContent = r.error; return; }
    const c = (k) => r.log.filter((x) => x.result === k).length, bad = r.log.filter((x) => x.result === 'skipped' || x.result === 'full');
    const got = c('added'), said = [got && `讀到 ${got} 筆`, c('merged') && `${c('merged')} 則是同一筆，併好了`, c('repeat') && `${c('repeat')} 則之前貼過`, bad.length && `${bad.length} 則沒記：${[...new Set(bad.map((x) => x.why))].join('、')}`].filter(Boolean).join('。');
    if (got || c('merged')) { beep(); $('qp').value = ''; setPasteDone(); toast(said || '好了'); } else $('qe').textContent = said || '沒有讀到付款';
    return;
  }
  const amount = num($('qa').value), merchant = $('qm').value.trim();
  if (!(amount > 0)) { $('qe').textContent = '先填金額'; $('qa').focus(); return; }
  const r = await run('add', { patch: { amount, merchant } });
  if (r.error) { $('qe').textContent = r.error; return; }
  beep(); $('qa').value = $('qm').value = '';
  const s = suggest(merchant, S().learned, S().rules);
  if (tab !== 'wait') go('wait'); else if (!Object.keys(draft).length && !open) { focusId = r.id || ''; draw(); }
  $('qa').focus({ preventScroll: true });
  toast(`嗶！${merchant || '這筆'} $${n0(amount)}${s.cat ? `，先猜${s.cat}` : ''}`, r.id ? '不要這筆' : '', () => run('drop', { id: r.id }));
}
const setPasteDone = () => { draft = {}; open = false; focusId = ''; if (tab !== 'wait') go('wait'); else draw(); };
function openRow(r) {
  if (r.status === 'pending') { focusId = r.id; draft = {}; open = false; if (tab !== 'wait') { tab = 'wait'; page = ''; } draw(); $('main').scrollIntoView(); return; }
  edit = {};
  dialog(`<div class="tick plain" data-form="${esc(r.id)}"><label class="f"><span>哪一家</span><input class="shop" id="dm" data-f="merchant" maxlength="30" value="${esc(r.merchant)}"></label>${form(r, {}, 'd')}<div class="row do"><p class="flag" data-err role="alert"></p><button class="main grow" data-ok>存起來</button><button data-no>刪掉</button><button data-close>關閉</button></div></div>`, '修改這一筆');
}
const redoSplit = (box, r, t) => { box.querySelector('[data-split]').innerHTML = whoForm(r, { ...t, type: box.querySelector('[data-f=type]').value, amount: box.querySelector('[data-f=amount]').value }); };

const ACT = {
  mode: (v) => setMode(v),
  tab: (v) => go(v),
  go: (v) => go('more', v),
  cat: (v, b, box) => { const t = box.closest('dialog') ? edit : draft; t.cat = v; box.querySelectorAll('[data-cat]').forEach((x) => x.setAttribute('aria-pressed', x === b)); const g = box.querySelector('.guess'); if (g) { g.firstChild.textContent = v; g.lastChild.textContent = '你剛剛選的'; } },
  ok: (v, b, box) => submit(box),
  more: () => { open = !open; if (!open) draft = {}; draw(); },
  n: (v, b, box) => {
    const t = box.closest('dialog') ? edit : draft, r = rowOf(box.dataset.form), people = [...(splitOf(r, t) || { people: [] }).people];
    if (v > 0) people.push({ name: '', paid: false }); else people.pop();
    t.split = people.length ? { people } : null; redoSplit(box, r, t);
    const again = box.querySelector(`[data-n="${v}"]`); (again && !again.disabled ? again : box.querySelector('[data-n="1"]')).focus({ preventScroll: true });
  },
  no: async (v, b, box) => { const r = rowOf(box.dataset.form), res = await run('drop', { id: r.id }); if (res.error) return toast(res.error); if (box.closest('dialog')) $('dlg').close(); toast(r.status === 'pending' ? '這筆不記' : '刪掉了', '復原', () => undo([{ row: r }])); },
  open: (v) => { const r = rowOf(v); if (r) openRow(r); },
  close: () => $('dlg').close(),
  known: async () => { const backs = []; for (const x of ready(pending())) { const r = rowOf(x.id), u = undoing(r, {}); if (!(await run('confirm', { id: r.id, patch: {} })).error) backs.push(u); } toast(`${backs.length} 筆記好了`, '復原', () => undo(backs)); },
  sim: async () => { const t = SAMPLES[Math.floor(Math.random() * 3)], m = fill(t, Math.floor(Math.random() * 3)); beep(); const r = await run('ingest', { msg: { ...m, at: now() } }); toast({ added: '嗶！多了一筆待確認', merged: '兩則通知是同一筆，併好了', repeat: '這則剛剛收過了' }[r.result] || r.error || '這則不用記'); },
  m: (v) => { const x = addMonths(ym, Number(v)); if (x > monthOf(now())) return; ym = x; daySel = 0; draw(); },
  cats: (v) => { filter = { kind: '', cat: v }; if (tab !== 'list') go('list'); else draw(); },
  kind: (v) => { filter.kind = v; draw(); },
  back: async (v, b) => { const i = Number(b.dataset.i), r = await run('paid', { id: v, i, on: true }); toast(r.error || '記下來了', r.error ? '' : '復原', () => run('paid', { id: v, i, on: false })); },
  copy: () => copy(tsv(listed()), '複製好了，到試算表貼上就可以'),
  csv: () => saveFile(`嗶一筆-${ym}.csv`, csv(listed()), 'text/csv;charset=utf-8'),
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
  pick: (v) => { picking = v; if (v === 'bill') { $('file').accept = '.csv,.txt,.tsv,text/csv,text/plain'; $('file').click(); return; } dialog(`<div class="stack"><h2>${v === 'rules' ? '匯入規則' : '從備份還原'}</h2><p>${v === 'rules' ? '同樣的店會改成檔案裡的分類。' : '備份會和現在的帳合併，不會蓋掉後來記的。'}</p><button data-file>選檔案</button><label class="f"><span>或把內容貼在這裡</span><textarea id="paste-in" rows="5"></textarea></label><p class="flag" id="perr" role="alert"></p><div class="row"><button class="main grow" data-load>帶進來</button><button data-close>取消</button></div></div>`, '匯入'); },
  file: () => { $('file').accept = '.json,application/json'; $('file').click(); },
  load: () => bring($('paste-in').value),
  wipe: () => dialog(`<div class="stack"><h2>真的要全部清掉嗎</h2><p>${S().rows.filter((r) => r.status !== 'dropped').length} 筆帳、${Object.keys(S().rules).length} 條規則和所有習慣、預算都會刪掉。這個動作不能復原。</p><p class="soft">需要的話先匯出備份。雲端會留一個清除時間，讓其他裝置知道要一起清。</p><div class="row"><button class="bad grow" data-wiped>全部清掉</button><button class="main grow" data-close>先不要</button></div></div>`, '清除全部'),
  wiped: () => { book.mine = wipe(book.mine, now()); try { localStorage.removeItem(KEY); saved = null; } catch (e) { /* 本來就沒存 */ } save(); cloud.later(); draft = {}; focusId = ''; $('dlg').close(); go('wait'); toast('都清掉了'); },
  fill: (v) => { $('qm').value = v; $(num($('qa').value) > 0 ? 'go' : 'qa').focus(); },
  get: (v, b) => fetch(`./setup/${v}.txt`).then((r) => { if (!r.ok) throw 0; return r.text(); }).then((t) => copy(t, '複製好了')).catch(() => { b.textContent = '這裡拿不到，請用 dist/setup 裡的檔案'; }),
};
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
  if (picking === 'bill' && text.includes('\ufffd')) { try { text = new TextDecoder('big5').decode(buf); } catch (e) { /* 照原樣 */ } }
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
  if (t.id === 'try') { const v = t.value.trim(), p = v ? parse({ body: v, at: now() }) : null; $('tryout').textContent = !p ? '' : !p.ok ? `不會記：${p.why}` : `${TYPE_NAME[p.type]} ${p.cur} ${n0(p.amount)}，店家${p.merchant ? '「' + p.merchant + '」' : '沒讀到'}${p.merchant ? `，分類會先選「${suggest(p.merchant, S().learned, S().rules).cat || '留給你選'}」` : ''}${p.sure ? '' : '。金額不太確定，會請你再看一眼'}`; return; }
  if (t.dataset.keep) { keep[t.dataset.keep] = t.value; if (t.id === 'probe') $('probed').textContent = probe(); if (t.id === 'bill') { keep.map = null; clearTimeout(draw.bill); draw.bill = setTimeout(draw, t.value.length > 5000 ? 400 : 150); } return; }
  const box = t.closest('[data-form]'); if (!box) return;
  const d = box.closest('dialog') ? edit : draft, r = rowOf(box.dataset.form); if (!r) return;
  if (t.dataset.who !== undefined || t.dataset.paid !== undefined) { const i = Number(t.dataset.who ?? t.dataset.paid); d.split = { people: splitOf(r, d).people.map((p, j) => (j !== i ? p : t.dataset.who !== undefined ? { ...p, name: t.value } : { ...p, paid: t.checked })) }; return; }
  if (!f) return;
  d[f] = t.type === 'checkbox' ? t.checked : t.value;
  if (f === 'amount') { const live = box.querySelector('[data-live]'); if (live) live.textContent = n0(num(t.value) || 0); if (splitOf(r, d)) redoSplit(box, r, d); }
  if (f === 'type') { const chipsNow = box.querySelector('.chips'), sp = t.value === 'spend' || t.value === 'refund'; if (chipsNow) chipsNow.parentNode.hidden = !sp; else if (sp) t.closest('.pair').insertAdjacentHTML('beforebegin', `<div class="f"><span>算哪一類</span>${chips(d.cat, 'data-cat')}</div>`); redoSplit(box, r, d); }
});
document.addEventListener('change', async (e) => {
  const t = e.target;
  if (t.dataset.col || t.id === 'flip') { const T = table(keep.bill); keep.map = { ...(keep.map || guess(T, now())) }; if (t.id === 'flip') keep.map.flip = t.checked; else keep.map[t.dataset.col] = Number(t.value); draw(); }
  else if (t.id === 'cards') { keep.card = t.value; draw(); }
  else if (t.id === 'wcat') keep.cat = t.value;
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
  else if (e.target.matches('#word')) { e.preventDefault(); ACT.rule(); }
  else if (e.target.matches('[data-b]')) { e.preventDefault(); ACT.setb(); }
});
const overDay = (e) => { const box = $('days'); if (!box || !box.contains(e.target)) return; const r = box.getBoundingClientRect(); showDay(Math.min(dayData.length - 1, Math.max(0, Math.floor(((e.clientX - r.left) / r.width) * dayData.length)))); };
document.addEventListener('pointermove', overDay);
document.addEventListener('pointerdown', overDay);

/* 開始 */
try { pref = { ...pref, ...JSON.parse(localStorage.getItem(PREF) || '{}') }; } catch (e) { /* 用預設 */ }
if (LIVE) {
  $('modes').hidden = true; $('count').textContent = '正在打開試算表';
  google.script.run.withSuccessHandler((s) => { book.mine = s; draw(); }).withFailureHandler(() => { $('lead').textContent = '沒有連上試算表，請重新整理。'; }).api('load', {});
  const calm = () => !document.hidden && !busy && !$('dlg').open && !Object.keys(draft).length && !(document.activeElement.closest('main') && document.activeElement.matches('input,select,textarea'));
  // 更新途中若使用者又做了別的事，這份就過期了，不能蓋上去
  setInterval(() => { if (!calm()) return; const mine = turn; google.script.run.withSuccessHandler((s) => { if (!calm() || turn !== mine) return; const n = pending().length; book.mine = s; draw(); if (pending().length > n) beep(); }).api('load', {}); }, 60000);
} else {
  const old = readStored();
  if (old) { saved = old[0]; book.mine = old[1]; }
  try { localStorage.setItem('beep-test', '1'); localStorage.removeItem('beep-test'); } catch (e) { canSave = false; }
  draw();
  addEventListener('storage', (e) => { if (e.key === KEY && e.newValue) { const o = readStored(); if (o) take(o[1]); } });
  cloud.start();
  if (claude) claude.use('downloads').then((d) => { downloads = d; }, () => {});
}
