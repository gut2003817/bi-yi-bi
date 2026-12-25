// 假的 window.claude：照文件寫的行為做，包含快取先到、回應延遲、寫入延遲、錯誤碼、凍結的物件。
// Node 測試和瀏覽器流程測試共用
export const tick = (ms) => new Promise((ok) => setTimeout(ok, ms));
const freeze = (o) => { if (o && typeof o === 'object') { Object.values(o).forEach(freeze); Object.freeze(o); } return o; };
export function fakeCloud({ lag = 0, docs = new Map() } = {}) {
  const c = { docs, writes: [], overlap: 0, subs: new Set() }, off = new Set(), active = new Map();
  let bad = null, left = 0;
  const snap = (path, meta) => ({ docs: [...c.docs].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([id, d]) => ({ id, exists: true, data: () => freeze(structuredClone(d)), metadata: meta })), metadata: meta });
  const tell = () => { for (const s of c.subs) if (s.ready && !off.has(s.who)) setTimeout(() => c.subs.has(s) && !off.has(s.who) && s.next(snap(s.path, { fromCache: false, hasPendingWrites: false })), lag); };
  c.changed = tell;
  c.fail = (code, times) => { bad = code; left = times; };
  c.offline = (dev, on) => { c.names.forEach((v) => { if (v.state === dev) (on ? off.add(v) : off.delete(v)); }); if (!on) tell(); };
  c.names = [];
  c.view = (o) => {
    if (o.none) return null;
    const who = { state: null, key: c.names.length + '|' }; c.names.push(who);
    const write = async (id, d) => {
      if (id === undefined) throw new TypeError('id');
      if (off.has(who)) { while (off.has(who)) await tick(5); }
      const n = (active.get(who.key + id) || 0) + 1; active.set(who.key + id, n); if (n > 1) c.overlap++;
      await tick(lag + 1); active.set(who.key + id, 0);
      if (bad && left-- > 0) throw { code: bad, message: bad };
      c.writes.push({ by: who, id, gone: !d });
      if (d) { const t = JSON.stringify(d); if (t.length * 3 > 1e6) throw { code: 'invalid_argument' }; c.docs.set(id, JSON.parse(t)); } else c.docs.delete(id);
      tell();
    };
    const db = { collection: (path) => {
      if (path.split('/').length % 2 === 0) throw new TypeError('collection 路徑要是奇數段');
      return { doc: (id) => ({ set: (d) => write(id, d), delete: () => write(id, null) }), onSnapshot(next) {
        const s = { who, path, next, ready: false }; c.subs.add(s);
        if (o.cacheFirst) setTimeout(() => next({ docs: [], metadata: { fromCache: true, hasPendingWrites: false } }), 1);
        setTimeout(() => { s.ready = true; if (!off.has(who)) next(snap(path, { fromCache: false, hasPendingWrites: false })); }, o.delay || 2);
        return () => c.subs.delete(s);
      } };
    } };
    return { who, use: async (name) => { if (o.useFails) throw new Error('no'); if (o.wait) await tick(o.wait); if (name === 'db') return o.db === null ? null : db; if (name === 'user') return { id: async () => (o.id === null ? null : 'u1') }; if (name === 'downloads') return o.downloads || null; return null; } };
  };
  return c;
}
