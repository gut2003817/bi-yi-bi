// iPhone App 的每一頁要顯示什麼，都在這裡算好，Swift 只負責畫。
// 這樣文字、金額和規則不用寫兩次，也不用開模擬器就能測。
import { apply, csv, tsv, shares, portions, splitOver, splitSay, OVER, cost, summary, exportLearned, TYPE_NAME, tidySplit } from './ledger.js';
import { CATS, shop, suggest, brand, learn } from './classify.js';
import { parse } from './parse.js';
import { DAY, tw, stampOf, dayOf, monthOf, addMonths, monthSpan, dateAt } from './time.js';
import { monthReport, daily, topShops, budgetsOf, usual, reason } from './insight.js';
import { recurring } from './recurring.js';
import { topItems, priceMoves } from './items.js';
import { maybeSame } from './invoice.js';
import { table, guess, linesOf, reconcile } from './reconcile.js';
import { fresh, stamp, wipe, merge, normalize } from './sync.js';

const own = (o, k) => Object.prototype.hasOwnProperty.call(o || {}, k);
const n0 = (n) => Number(n).toLocaleString('en-US');
const cash = (r, v = r.amount) => (r.cur === 'TWD' ? '$' : r.cur + ' ') + n0(v);
const md = (t) => { const p = tw(t); return `${p.m}/${p.d}`; };
const spendish = (r) => r.type === 'spend' || r.type === 'refund';
const plus = (r) => (r.type === 'refund' || r.type === 'income' ? '+' : '');
const whenOf = (r, now) => (dayOf(now) === dayOf(r.at) ? '今天' : md(r.at)) + (r.noTime ? '' : ' ' + stampOf(r.at).slice(11));
const noon = (key) => { const [y, m, d] = key.split('-').map(Number); return dateAt(y, m, d, 12); };
const shopName = (r) => r.merchant || '沒寫店名';
const live = (s) => s.rows.filter((r) => r.status !== 'dropped');
const waiting = (s) => s.rows.filter((r) => r.status === 'pending').sort((a, b) => b.at - a.at || (a.id < b.id ? -1 : 1));

function line(r) {
  const wait = r.status === 'pending', sh = r.split && r.type === 'spend' ? shares(r) : null;
  return { id: r.id, cash: plus(r) + (r.amount ? cash(r) : '？'), shop: shopName(r), wait, sub: [r.noTime ? '' : stampOf(r.at).slice(11), r.type === 'spend' ? '' : TYPE_NAME[r.type], wait ? '' : r.cat, r.claim ? '要報帳' : '', sh ? `我出 ${n0(sh.mine)}` : '', r.note].filter(Boolean).join('，') };
}
function card(s, r, now) {
  const same = r.flag && maybeSame(s.rows, r)[0];
  return { id: r.id, cash: plus(r) + (r.amount ? cash(r) : '沒讀到'), hasAmount: r.amount > 0, shop: shopName(r), when: `${whenOf(r, now)}，${r.apps.join('和')}`, flag: r.flag ? r.flag + (same ? `：${whenOf(same, now)}「${shopName(same)}」${cash(same)}` : '') : '', cat: r.cat || '', why: r.cat ? reason(r, s.rows) : '', note: r.note || '', spend: spendish(r), kind: TYPE_NAME[r.type] };
}
// 依店家整理。有疑問的、退款、沒店名的還是要一筆一筆看
function groups(P) {
  const g = new Map();
  for (const r of P) {
    if (r.type !== 'spend' || !(r.amount > 0) || r.flag || !shop(r.merchant)) continue;
    const k = brand(r.merchant), o = g.get(k) || { id: k, name: r.merchant, ids: [], sum: 0, cat: '', known: false };
    o.ids.push(r.id); if (r.cur === 'TWD') o.sum += r.amount; if (r.cat && !o.cat) { o.cat = r.cat; o.known = r.how !== 'guess'; } g.set(k, o);
  }
  return [...g.values()].map((o) => ({ ...o, cash: '$' + n0(Math.round(o.sum)) })).sort((a, b) => (a.cat ? 1 : 0) - (b.cat ? 1 : 0) || b.ids.length - a.ids.length || (a.id < b.id ? -1 : 1));
}

// 誰欠我、誰還過。一個名字一個人，還清的排後面
function debts(s) {
  const by = new Map(), add = (o, k, cur, v) => { o[k][cur] = Math.round(((o[k][cur] || 0) + v) * 100) / 100; };
  for (const r of s.rows) {
    if (r.status !== 'done' || r.type !== 'spend' || !r.split) continue;
    portions(r).forEach((v, i) => {
      if (!v) return;
      const p = r.split.people[i], o = by.get(p.name) || { name: p.name, due: {}, got: {}, open: [], back: [] };
      add(o, p.paid ? 'got' : 'due', r.cur, v); (p.paid ? o.back : o.open).push({ r, i, v, at: p.back || 0 }); by.set(p.name, o);
    });
  }
  const list = [...by.values()], due = {};
  for (const o of list) { o.open.sort((a, b) => b.r.at - a.r.at); o.back.sort((a, b) => (b.at || b.r.at) - (a.at || a.r.at)); for (const [c, v] of Object.entries(o.due)) due[c] = Math.round(((due[c] || 0) + v) * 100) / 100; }
  list.sort((a, b) => (a.open.length ? 0 : 1) - (b.open.length ? 0 : 1) || (b.due.TWD || 0) - (a.due.TWD || 0) || (a.name < b.name ? -1 : 1));
  return { list, due: sums(due), count: list.reduce((n, o) => n + o.open.length, 0), who: list.filter((o) => o.open.length).length };
}
// 外幣不換算，台幣排前面
const sums = (m) => Object.entries(m).sort((a, b) => (a[0] === 'TWD' ? 0 : 1) - (b[0] === 'TWD' ? 0 : 1) || (a[0] < b[0] ? -1 : 1)).map(([cur, v]) => cash({ cur }, v)).join('、');
const pals = (s) => {
  const n = {}; for (const r of s.rows) if (r.status !== 'dropped' && r.split) for (const p of r.split.people) if (p.name && p.name !== '__proto__') n[p.name] = (n[p.name] || 0) + 1;
  return Object.keys(n).sort((a, b) => n[b] - n[a] || (a < b ? -1 : 1)).slice(0, 8);
};

const SCREENS = {
  home(s, q, now) {
    const today = dayOf(now), rows = live(s);
    let sel = q.day || today;
    if (q.step) {
      if (q.monthly) { const x = monthSpan(addMonths(sel.slice(0, 7), q.step)); sel = dayOf(dateAt(x.y, x.m, Math.min(tw(noon(sel)).d, x.days), 12)); } else sel = dayOf(noon(sel) + q.step * 7 * DAY);
      if (sel > today) sel = today;
    }
    const p = tw(noon(sel)), cur = sel.slice(0, 7), s0 = monthSpan(cur), lead = tw(s0.from).dow;
    const m = monthReport(rows, cur, now), B = budgetsOf(rows, cur, s.budgets, now), limit = B.reduce((a, b) => a + b.limit, 0), left = Math.round(B.reduce((a, b) => a + b.left, 0));
    const by = {}; for (const r of rows) { const k = dayOf(r.at), o = by[k] || (by[k] = { done: 0, wait: 0 }); o[r.status === 'done' ? 'done' : 'wait']++; }
    const keys = q.monthly ? Array.from({ length: Math.ceil((lead + s0.days) / 7) * 7 }, (_, i) => dayOf(s0.from + (i - lead) * DAY + DAY / 2)) : Array.from({ length: 7 }, (_, i) => dayOf(noon(sel) + (i - p.dow) * DAY));
    const list = rows.filter((r) => dayOf(r.at) === sel).sort((a, b) => (a.status === 'pending' ? 0 : 1) - (b.status === 'pending' ? 0 : 1) || b.at - a.at);
    const spent = Math.round(list.filter((r) => r.status === 'done' && r.cur === 'TWD' && !r.claim && spendish(r)).reduce((a, r) => a + cost(r), 0));
    const C = m.cats.filter((c) => c.now > 0), sum = C.reduce((a, c) => a + c.now, 0) || 1, P = waiting(s), G = groups(P), sure = G.filter((g) => g.cat && g.known), D = debts(s);
    return {
      day: sel === today ? '' : sel, ym: cur, title: `${p.y === tw(now).y ? '' : `${p.y} 年 `}${p.m} 月`, isToday: sel === today, canNext: q.monthly ? cur < today.slice(0, 7) : keys[6] < today,
      spentTitle: `${p.m} 月花了`, spent: n0(Math.round(m.total)), mix: C.slice(0, 6).map((c) => c.now / sum), mixText: C.length ? C.slice(0, 2).map((c) => c.name).join('、') + '最多' : '還沒有紀錄',
      budget: limit ? n0(left) : '還沒設', budgetText: limit ? `一共 ${n0(limit)}` : '按這裡設定', jar: limit ? Math.max(0, Math.min(1, left / limit)) : 0, over: left < 0, capped: limit > 0,
      days: keys.map((k) => ({ id: k, n: Number(k.slice(8)), out: k.slice(0, 7) !== cur, now: k === today, on: k === sel, later: k > today, done: !!(by[k] || {}).done, wait: !!(by[k] || {}).wait, label: `${Number(k.slice(5, 7))} 月 ${Number(k.slice(8))} 日${by[k] && by[k].done ? `，${by[k].done} 筆` : ''}${by[k] && by[k].wait ? `，${by[k].wait} 筆待記錄` : ''}` })),
      dayTitle: sel === today ? '今天' : `${p.m} 月 ${p.d} 日`, daySum: spent ? `共 $${n0(spent)}` : '', lines: list.map(line), any: rows.length > 0, used: s.rows.length > 0, owed: D.due, owedSub: D.count ? `${D.count} 筆還沒還` : '',
      waiting: P.length, cards: P.slice(0, 60).map((r) => card(s, r, now)), groups: G.slice(0, 60), sure: sure.length > 1 ? sure.reduce((a, g) => a + g.ids.length, 0) : 0,
    };
  },
  row(s, q, now) {
    const r = s.rows.find((x) => x.id === q.id); if (!r) return { error: '找不到這一筆' };
    return {
      id: r.id, wait: r.status === 'pending', head: `${whenOf(r, now)}，${r.apps.join('和')}${/^\d{4}$/.test(r.card) ? `，卡片 ${r.card}` : ''}${r.apps.length > 1 ? '。通知已合併' : ''}`, flag: r.flag || '', merchant: r.merchant || '', cat: r.cat || '', amount: r.amount || 0, cur: r.cur, type: r.type, at: r.at, noTime: r.noTime === true, claim: r.claim === true, note: r.note || '', raw: r.raw || '',
      people: r.split ? r.split.people : [], items: (r.items || []).map(([name, v]) => ({ name, cash: n0(v) })), same: r.status === 'pending' ? maybeSame(s.rows, r).map((x) => ({ id: x.id, text: `${whenOf(x, now)} 已經有「${shopName(x)}」${cash(x)}，來自${x.apps.join('和')}。` })) : [],
    };
  },
  add(s, q, now) {
    const x = suggest(q.name || '', s.learned, s.rules);
    return { cat: x.cat, why: (q.name || '').trim() ? x.why : '', usual: usual(s.rows, now) };
  },
  // 正在填的分帳：每人自動算出多少、合起來對不對、常一起分的人
  share(s, q) {
    const r = { type: 'spend', cur: q.cur || 'TWD', amount: q.amount || 0, split: tidySplit({ people: q.people }) }, has = new Set((q.people || []).map((p) => (p.name || '').trim()));
    return { text: splitSay(r), over: r.amount > 0 && splitOver(r), auto: n0(shares(r).each), friends: has.has('') ? pals(s).filter((n) => !has.has(n)) : [] };
  },
  debts(s, q, now) {
    const D = debts(s), y = tw(now).y, day = (t) => (tw(t).y === y ? '' : `${tw(t).y}/`) + md(t);
    const it = (x) => ({ id: x.r.id, i: x.i, shop: shopName(x.r), cash: cash(x.r, x.v), sub: x.r.split.people[x.i].paid ? (x.at ? `${day(x.at)} 還的` : '已經還了') + `，${day(x.r.at)} 的帳` : `${day(x.r.at)}，整筆 ${cash(x.r)}` });
    return {
      empty: !D.list.length, total: D.due || '$0', sub: D.count ? `${D.who} 個人，${D.count} 筆還沒還` : '大家都還清了',
      people: D.list.map((o) => ({ id: o.name, name: o.name || '沒寫名字', named: !!o.name, clear: !o.open.length, cash: sums(o.due) || '還清了', open: o.open.map(it), back: o.back.map(it), backText: o.back.length ? `已經還了 ${o.back.length} 筆，${sums(o.got)}` : '' })),
    };
  },
  spend(s, q, now) {
    let ym = q.ym || monthOf(now); if (q.step) ym = addMonths(ym, q.step); if (ym > monthOf(now)) ym = monthOf(now);
    const rows = s.rows, m = monthReport(rows, ym, now), sp = monthSpan(ym), sum = summary(rows, sp.y, sp.m - 1), F = recurring(rows, now, s.ignore);
    const fx = new Set(F.list.filter((x) => x.sure).flatMap((x) => x.ids)), inMonth = rows.filter((r) => fx.has(r.id) && r.status === 'done' && !r.claim && r.cur === 'TWD' && r.at >= sp.from && r.at < sp.to), fixedSum = Math.round(inMonth.reduce((a, r) => a + cost(r), 0));
    const D = daily(rows.filter((r) => !fx.has(r.id)), ym), peak = D.reduce((a, d, i) => (d.sum > D[a].sum ? i : a), 0), scale = Math.max(1, ...m.cats.flatMap((c) => [c.now, c.before || 0])), P = priceMoves(rows, now), b = P.basket, W = waiting(s).length;
    const say = (d) => `${sp.m}/${d.day}　${d.count ? `$${n0(d.sum)}，${d.count} 筆` : '沒有花錢'}`;
    return {
      ym, title: `${sp.y} 年 ${sp.m} 月`, canNext: ym < monthOf(now), empty: !m.count && !sum.claim && !Object.keys(sum.foreign).length, emptyText: W ? `有 ${W} 筆在待記錄，記錄後就會算進來。` : '記下第一筆之後，這裡會告訴你錢花在哪。',
      total: n0(m.total), sub: `${m.partial ? `到 ${sp.m}/${m.day}，` : ''}自己花的${m.before !== null ? `，${m.vs} ${n0(m.before)}` : ''}`, says: m.says, why: m.why,
      extra: [sum.claim ? `另外代墊 $${n0(sum.claim)}，等報帳。` : '', Object.keys(sum.foreign).length ? `外幣沒有換算，另外列：${Object.entries(sum.foreign).map(([c, v]) => `${c} ${n0(v)}`).join('、')}` : ''].filter(Boolean),
      compare: m.cats.some((c) => c.before !== null), cats: m.cats.map((c) => ({ name: c.name, cash: n0(c.now), now: Math.max(0, c.now / scale), before: Math.max(0, (c.before || 0) / scale), diff: c.before === null ? '' : Math.abs(c.now - c.before) < 1 ? '一樣' : (c.now > c.before ? '多 ' : '少 ') + n0(Math.round(Math.abs(c.now - c.before))) })),
      days: D.map((d) => ({ day: d.day, sum: Math.max(0, d.sum), text: say(d) })), peak: D[peak].sum > 0 ? `最多的一天是 ${say(D[peak])}` : '', fixed: fixedSum ? `房租、訂閱這類固定扣款共 $${n0(fixedSum)}，沒有畫進來。` : '',
      budgets: budgetsOf(rows, ym, s.budgets, now).map((x) => ({ name: x.name, part: Math.min(1, Math.max(0, x.used / x.limit)), over: x.left < 0, left: x.left < 0 ? `超過 ${n0(-x.left)}` : `還剩 ${n0(x.left)}`, sub: `${n0(x.used)}，預算 ${n0(x.limit)}${x.days && x.left > 0 ? `，這個月還有 ${x.days} 天` : ''}` })),
      shops: topShops(rows, ym).map((t) => ({ name: t.name, count: `${t.count} 次`, cash: '$' + n0(t.sum) })), goods: topItems(rows, ym).map((t) => ({ name: t.name, count: `${t.count} 次`, cash: '$' + n0(t.sum) })),
      basket: b ? `你常買的 ${b.count} 樣東西，${Math.abs(b.pct) < 0.5 ? '這兩個月沒什麼變' : `這兩個月${b.pct > 0 ? '貴了' : '便宜了'} ${Math.abs(b.pct)}%`}。` : '', moves: P.moves.slice(0, 4).map((x) => ({ name: x.name, cash: `${n0(x.from)} → ${n0(x.to)}`, sub: `${x.shop}，${md(x.at)} 起${x.to > x.from ? '變貴' : '變便宜'}` })),
    };
  },
  budgets(s) { return { list: CATS.map((name) => ({ name, value: (s.budgets || {})[name] || 0 })) }; },
  list(s, q, now) {
    let ym = q.ym || monthOf(now); if (q.step) ym = addMonths(ym, q.step); if (ym > monthOf(now)) ym = monthOf(now);
    const R = found(s, { ...q, ym }), D = debts(s), sp = monthSpan(ym), out = [], search = !!(q.q || '').trim();
    for (const r of R) { const p = tw(r.at), k = `${search ? `${p.y} 年 ` : ''}${p.m} 月 ${p.d} 日`; if (!out.length || out[out.length - 1].title !== k) out.push({ title: k, lines: [] }); out[out.length - 1].lines.push(line(r)); }
    return {
      ym, title: `${sp.y} 年 ${sp.m} 月`, canNext: ym < monthOf(now), found: search ? `找到 ${R.length} 筆，共 $${n0(Math.round(R.filter((r) => r.status === 'done' && r.cur === 'TWD' && spendish(r)).reduce((a, r) => a + cost(r), 0)))}` : '', days: out,
      owed: D.due, owedSub: D.count ? `${D.count} 筆還沒還` : '',
    };
  },
  fixed(s, q, now) {
    const F = recurring(s.rows, now, s.ignore);
    return {
      empty: !F.list.length, year: n0(F.year), month: `平均一個月 ${n0(F.month)}`, stopped: F.stopped.length ? `好一陣子沒扣，可能停了：${F.stopped.map((x) => x.name).join('、')}` : '',
      rises: F.list.filter((x) => x.rise).map((x) => ({ name: `${x.name} 漲價了`, sub: `${md(x.rise.at)} 起從 ${n0(x.rise.from)} 變成 ${n0(x.rise.to)}，一年多付 ${n0(Math.round(((x.rise.to - x.rise.from) * 12) / x.months))}。` })),
      list: F.list.map((x, i) => ({ id: `${i}${x.name}`, name: x.name, cash: cash(x), late: x.late, sub: `${x.late ? `${md(x.next)} 該扣了，還沒看到` : `下次大約 ${md(x.next)}`}${x.months === 2 ? '，兩個月一次' : ''}${x.sure ? '' : '，只看過兩次'}`, more: x.sure ? `看過 ${x.count} 次，${x.varies ? '金額不固定，照最近一次算，' : ''}一年約 ${cash(x, x.year)}。` : '再出現一次才會算進總額。' })),
    };
  },
  rules(s, q) {
    const v = (q.probe || '').trim(), x = v ? suggest(v, s.learned, s.rules) : null;
    return {
      probe: !x ? '' : x.cat ? `會先選「${x.cat}」。${x.why}。` : `會留給你選。${x.why}。`, rules: Object.entries(s.rules || {}).sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([word, cat]) => ({ word, cat })),
      habits: Object.entries(s.learned || {}).map(([k, c]) => [k, Object.entries(c).sort((a, b) => b[1] - a[1])[0]]).sort((a, b) => b[1][1] - a[1][1] || (a[0] < b[0] ? -1 : 1)).map(([key, [cat, n]]) => ({ key, cat, times: `歸過 ${n} 次` })),
    };
  },
  phone(s) { return { skipped: (s.skipped || []).slice(0, 8).map((x, i) => ({ id: i, when: md(x.at), app: x.app, why: x.why })) }; },
  tryout(s, q, now) {
    const v = (q.text || '').trim(), p = v ? parse({ body: v, at: now }) : null;
    return { text: !p ? '' : !p.ok ? `不會記：${p.why}` : `${TYPE_NAME[p.type]} ${p.cur} ${n0(p.amount)}，店家${p.merchant ? `「${p.merchant}」，分類會先選「${suggest(p.merchant, s.learned, s.rules).cat || '留給你選'}」` : '沒讀到'}${p.sure ? '' : '。金額不太確定，會請你再看一眼'}` };
  },
  bill(s, q, now) {
    const T = (q.text || '').trim() ? table(q.text) : []; if (!T.length) return { ready: false, cols: [], width: 0, result: null, info: [], map: null, cards: [] };
    const g = q.map || guess(T, now), L = linesOf(T, g, now), cards = [...new Set(s.rows.map((r) => r.card).filter((c) => /^\d{4}$/.test(c)))];
    const M = L.lines.length ? reconcile(L.lines, s.rows, { card: q.card || '' }) : null, due = (l) => ({ id: l.id, text: `${md(l.at)} ${l.desc || '沒寫說明'}`, cash: `${l.amount < 0 ? '退 ' : ''}$${n0(Math.abs(l.amount))}` });
    return {
      ready: true, map: g, cards, width: g.width, cols: Array.from({ length: g.width }, (_, i) => `第 ${i + 1} 欄　${(g.head >= 0 && T[g.head][i]) || (T[g.head + 1] || [])[i] || ''}`.slice(0, 24)), read: L.lines.length ? `讀到 ${L.lines.length} 筆。欄位不對可以自己改` : '沒有讀到消費。幫我指一下欄位',
      info: [L.paid.length ? `${L.paid.length} 筆是繳款或存入，不用對。` : '', L.bad.length ? `第 ${L.bad.slice(0, 6).join('、')} 行${L.bad.length > 6 ? '等' : ''}讀不懂，先跳過。` : ''].filter(Boolean),
      result: M && { ok: !M.billOnly.length && !M.diff.length && !M.mineOnly.length, billOnly: M.billOnly.map(due), add: M.billOnly.map(({ id, at, desc, amount }) => ({ id, at, desc, amount })), diff: M.diff.map((d) => ({ id: d.row.id, amount: Math.abs(d.line.amount), text: `${md(d.row.at)} ${d.row.merchant}`, sub: `我記 ${cash(d.row)}，帳單 $${n0(Math.abs(d.line.amount))}` })), mineOnly: M.mineOnly.map((x) => ({ id: x.row.id, text: `${md(x.row.at)} ${shopName(x.row)}${x.soon ? '，可能還沒入帳' : ''}`, cash: cash(x.row) })), matched: `${M.matched.length} 筆對得上${M.skipped.length ? `，${M.skipped.length} 筆你說過不用記` : ''}` },
    };
  },
  data(s) { return { count: live(s).length }; },
};
function found(s, q) {
  const words = (q.q || '').normalize('NFKC').toLowerCase().split(/\s+/).filter(Boolean);
  // 搜尋不分月份，店名、品項、備註都找
  if (words.length) return live(s).filter((r) => words.every((w) => `${r.merchant} ${r.cat} ${r.note} ${r.amount} ${(r.items || []).map((x) => x[0]).join(' ')}`.toLowerCase().includes(w))).sort((a, b) => b.at - a.at).slice(0, 300);
  const sp = monthSpan(q.ym), K = { claim: (r) => r.claim, split: (r) => r.type === 'spend' && r.split && r.split.people.some((p) => !p.paid) };
  return live(s).filter((r) => r.at >= sp.from && r.at < sp.to && (!q.kind || K[q.kind](r)) && (!q.cat || (r.cat || '沒有分類') === q.cat)).sort((a, b) => b.at - a.at);
}
const FILES = {
  csv: (s, q, now) => ({ name: `嗶一筆-${q.ym || monthOf(now)}.csv`, text: csv(found(s, { ...q, ym: q.ym || monthOf(now) }).filter((r) => r.status === 'done')) }),
  tsv: (s, q, now) => ({ name: '', text: tsv(found(s, { ...q, ym: q.ym || monthOf(now) }).filter((r) => r.status === 'done')) }),
  rules: (s) => ({ name: '嗶一筆-規則.json', text: exportLearned(s) }),
  backup: (s, q, now) => ({ name: `嗶一筆-備份-${dayOf(now)}.json`, text: JSON.stringify({ app: 'beep-backup', v: 2, state: { ...s, skipped: [], info: undefined } }) }),
};

// 帶進來之後說清楚：幾筆新的、幾筆配到、幾筆沒記和原因
function brought(r) {
  if (r.kind === 'invoice') {
    if (!r.read) return r.bad ? '讀不懂這個發票檔，格式可能又改過了' : '裡面沒有發票';
    return [r.added && `${r.added} 張新的`, r.paired && `${r.paired} 張配到已經記過的`, r.known && !r.added && !r.paired && '這些都帶過了', r.voided && `${r.voided} 張後來作廢，等你看`, r.bad && `${r.bad} 行讀不懂`, r.full && `待記錄滿了，還有 ${r.full} 張沒進來`].filter(Boolean).join('。');
  }
  if (r.kind === 'inbox') return !r.read ? '收件匣是空的' : [r.added && `${r.added} 筆新的`, r.merged && `${r.merged} 則是同一筆，併好了`, !r.added && !r.merged && '沒有新的付款', r.skipped && `${r.skipped} 則不用記`].filter(Boolean).join('。');
  const c = (k) => r.log.filter((x) => x.result === k).length, bad = r.log.filter((x) => x.result === 'skipped' || x.result === 'full');
  return [c('added') && `讀到 ${c('added')} 筆`, c('merged') && `${c('merged')} 則是同一筆，併好了`, c('repeat') && `${c('repeat')} 則之前貼過`, bad.length && `${bad.length} 則沒記：${[...new Set(bad.map((x) => x.why))].join('、')}`].filter(Boolean).join('。') || '沒有讀到付款';
}

// 手機上的一本帳。每個動作都回傳要說的話，和怎麼復原
export function openBook(text) {
  let s = fresh(), ok = true;
  if (text) try { s = normalize(JSON.parse(text)); } catch (e) { ok = false; }
  const habit = (r, name, cat, L = s.learned) => ({ name, cat, before: own(L, shop(name)) ? L[shop(name)] : null });
  const row = (id) => s.rows.find((r) => r.id === id);
  const run = (op, a, now) => { const r = apply(s, op, a, now); if (!r.error) s = stamp(s, r.state, now); return r; };
  const back = (r, h) => ({ op: 'undo', a: h ? { row: r, habit: h } : { row: r } });
  // 記好的花費變少就是把蜂蜜放回去（1），變多就是舀走（-1），沒變是 0
  const kept = () => s.rows.filter((r) => r.status === 'done' && spendish(r)).length;
  const honey = (was) => Math.sign(was - kept());
  const ACTS = {
    confirm(a, now) {
      const r = row(a.id); if (!r) return { error: '找不到這一筆，可能已經處理過了' };
      const p = { ...a.patch }; if (!('cat' in p)) p.cat = r.cat;
      const type = p.type || r.type, u = back(r, habit(r, 'merchant' in p ? p.merchant : r.merchant, p.cat));
      if ((type === 'spend' || type === 'refund') && !p.cat) return { error: '先選分類，下次去這家就會自己填', need: 'cat' };
      if (!(('amount' in p ? p.amount : r.amount) > 0)) return { error: '先填金額', need: 'amount' };
      const x = run('confirm', { id: a.id, patch: p }, now); if (x.error) return x;
      return { say: r.status === 'pending' ? `記好了${spendish(row(a.id)) ? `，${p.cat}` : ''}` : '改好了', undo: [u] };
    },
    drop(a, now) { const r = row(a.id); if (!r) return { error: '找不到這一筆' }; const n = kept(); run('drop', a, now); return { say: r.status === 'pending' ? '略過了' : '刪掉了', honey: honey(n), undo: [back(r)] }; },
    add(a, now) {
      const name = (a.merchant || '').trim(), cat = a.cat || suggest(name, s.learned, s.rules).cat;
      if (!(a.amount > 0)) return { error: '先填金額' }; if (!cat) return { error: '選一個分類，下次去這家就會自己填' };
      if (splitOver({ type: 'spend', amount: a.amount, split: tidySplit(a.split) })) return { error: OVER };
      const L = s.learned, r = run('add', { patch: { amount: a.amount, merchant: name, note: a.note || '', ...(a.day && a.day !== dayOf(now) ? { at: noon(a.day), noTime: true } : {}) } }, now); if (r.error) return r;
      const was = row(r.id), h = habit(was, name, cat, L), x = run('confirm', { id: r.id, patch: { cat, ...(a.split ? { split: a.split } : {}) } }, now); if (x.error) return x;
      return { say: `嗶！${name || '這筆'} $${n0(a.amount)}，${cat}`, undo: [{ op: 'drop', a: { id: r.id } }, back(was, h)] };
    },
    group(a, now) {
      const u = []; let n = 0;
      for (const g of a.list) { let L = s.learned; for (const id of g.ids) { const r = row(id); if (!r) continue; u.push(back(r, habit(r, r.merchant, g.cat, L))); L = learn(L, r.merchant, g.cat); } const x = run('batch', g, now); if (x.error) return x; n += x.n; }
      return { say: `${n} 筆記好了`, undo: u };
    },
    join(a, now) { const x = row(a.id), y = row(a.into), r = run('join', a, now); return r.error ? r : { say: '併成一筆了', undo: [back(y), back(x)] }; },
    paid(a, now) {
      const was = ((row(a.id) || {}).split || { people: [] }).people[a.i], on = a.on !== false, r = run('paid', { id: a.id, i: a.i, on }, now);
      return r.error ? r : { say: on ? `${was.name || '朋友'}還了，記下來了` : '改回還沒還', undo: [{ op: 'paid', a: { id: a.id, i: a.i, on: !on, back: was.back || 0 } }] };
    },
    settle(a, now) {
      const o = debts(s).list.find((x) => x.name === a.name); if (!o || !o.open.length) return { error: '這個人沒有欠你的帳' };
      const say = `${o.name || '朋友'}還清了，${sums(o.due)}`, undo = o.open.map((x) => ({ op: 'paid', a: { id: x.r.id, i: x.i, on: false } }));
      for (const x of o.open) { const r = run('paid', { id: x.r.id, i: x.i, on: true }, now); if (r.error) return r; }
      return { say, undo };
    },
    budgets(a, now) { for (const x of a.list) if (x.value !== ((s.budgets || {})[x.name] || 0)) { const r = run('budget', { cat: x.name, amount: x.value }, now); if (r.error) return { error: `${x.name}：${r.error}` }; } return { say: '預算存好了' }; },
    ignore(a, now) { const r = run('ignore', { name: a.name, on: true }, now); return r.error ? r : { say: `${a.name} 不算固定扣款了`, undo: [{ op: 'ignore', a: { name: a.name, on: false } }] }; },
    rule(a, now) { if (!a.cat) return { error: '先選一個分類' }; const r = run('rule', a, now); return r.error ? r : { say: `規則加好了${r.dropped ? `，${r.dropped} 家店的舊習慣改照這條` : ''}` }; },
    unrule(a, now) { const cat = s.rules[a.word], r = run('rule', { word: a.word, cat: '' }, now); return r.error ? r : { say: '規則刪掉了', undo: [{ op: 'rule', a: { word: a.word, cat } }] }; },
    habit(a, now) { const r = run('habit', a, now); return r.error ? r : { say: a.cat ? '改好了' : `忘掉${a.key}了，下次重新猜` }; },
    lines(a, now) { const r = run('lines', a, now); return r.error ? r : { say: `補了 ${r.n} 筆到待記錄${r.full ? '。待記錄滿了，先處理一些再補' : ''}` }; },
    fix(a, now) { const x = row(a.id), r = run('fix', a, now); return r.error ? r : { say: '改好了，在待記錄等你看', undo: [back(x)] }; },
    bring(a, now) { const r = run('bring', { text: a.text }, now); return r.error ? r : { say: brought(r) }; },
    restore(a, now) {
      let d = null; try { d = JSON.parse(String(a.text).replace(/^\ufeff/, '')); } catch (e) { return { error: '讀不懂這個檔案' }; }
      if (d && d.app === 'beep-rules') { const r = run('learned', { data: d }, now); return r.error ? r : { say: `帶進 ${r.n} 條` }; }
      if (!d || d.app !== 'beep-backup' || !d.state) return { error: '這不是嗶一筆的備份' };
      const inc = normalize(d.state), n = s.rows.length, old = s.wiped || 0;
      // 清除之後再還原備份，是使用者明確要這些帳回來，所以當成現在新增的
      if (old && inc.rows.length) { const t = Math.max(now, s.hi + 1); inc.rows = inc.rows.map((r) => (r.b <= old ? { ...r, b: t, f: {} } : r)); for (const m of ['learned', 'budgets', 'rules', 'ignore']) for (const k in inc[m]) inc.clk[`${m}:${k}`] = Math.max(inc.clk[`${m}:${k}`] || 0, t); inc.hi = t; }
      s = merge(s, { ...inc, wiped: 0 }); return { say: `還原好了，多了 ${s.rows.length - n} 筆` };
    },
    wipe(a, now) { s = wipe(s, now); return { say: '都清掉了' }; },
    undo(a, now) { const n = kept(); for (const u of [...a.list].reverse()) { const r = run(u.op, u.a, now); if (r.error) return r; } return { say: '復原了', honey: honey(n) }; },
    skip(a, now) { s = stamp(s, { ...s, skipped: [{ at: a.at, app: a.app, why: a.why }, ...s.skipped].slice(0, 30) }, now); return {}; },
    // 通知進來。回傳夠寫一則「要記嗎」的通知
    ingest(a, now) {
      const r = run('ingest', { msg: a }, now); if (r.error) return r;
      const x = r.id ? row(r.id) : null, tally = {};
      for (const y of s.rows) if (y.status === 'done' && y.cat) tally[y.cat] = (tally[y.cat] || 0) + 1;
      const offer = [...Object.keys(tally).sort((p, q) => tally[q] - tally[p] || (p < q ? -1 : 1)), '餐飲', '咖啡飲料', '生活用品', '購物'].filter((c, i, l) => l.indexOf(c) === i).slice(0, 3);
      return { result: r.result, why: r.why || '', id: r.id || '', ask: !!x && x.status === 'pending' && x.amount > 0 && spendish(x), said: x ? `${shopName(x)} ${plus(x)}${x.amount ? cash(x) : '沒讀到金額'}` : '', cat: x ? x.cat : '', flag: x ? x.flag : '', offer };
    },
  };
  return {
    ok,
    text: () => JSON.stringify(s),
    waiting: () => s.rows.filter((r) => r.status === 'pending').length,
    screen: (name, q, now) => SCREENS[name](s, q || {}, now),
    file: (name, q, now) => FILES[name](s, q || {}, now),
    act: (op, a, now) => { const r = ACTS[op](a || {}, now), { state, ...rest } = r; return { ...rest, waiting: s.rows.filter((x) => x.status === 'pending').length }; },
  };
}
