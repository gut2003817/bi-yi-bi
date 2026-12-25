// 私人雲端同步。沒有 window.claude、沒登入、被拒絕，都直接當成只有本機，不影響記帳。
// 三條規則：讀到雲端確實的答案之前不寫；一次只寫一份文件；內容沒變就不寫。
import { toDocs, fromDocs, canon } from '../core/sync.js';

const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));
export function cloudSync({ claude, get, take, status, wait = 700, retry = [1500, 6000, 20000], slow = 10000 }) {
  let late = 0, col = null, remote = null, newer = null, writing = false, again = false, timer = 0, stopped = false, unsub = () => {};
  const say = (s, why) => status(s, why || '');
  const stop = (why) => { stopped = true; unsub(); clearTimeout(late); clearTimeout(timer); say('off', why); };

  // 自己剛寫完的內容先記在 remote，下一次比對才不會重寫
  async function push() {
    if (!remote || stopped) return;
    if (writing) { again = true; return; }
    writing = true;
    try {
      do {
        again = false;
        // 寫到一半時別台也寫了，就以最新看到的雲端為準重新比一次，不然會以為自己那份還在
        if (newer) { remote = newer; newer = null; }
        const want = toDocs(get());
        const jobs = [...want].filter(([id, d]) => canon(d) !== canon(remote.get(id))).map(([id, d]) => [id, d]);
        // meta 先寫，清除全部的時間點要比刪除月份文件早到，別台才不會把舊資料補回去
        jobs.sort((a, b) => (a[0] === 'meta' ? -1 : b[0] === 'meta' ? 1 : 0));
        for (const id of remote.keys()) if (!want.has(id)) jobs.push([id, null]);
        if (jobs.length) say('saving');
        for (const [id, d] of jobs) {
          await tryWrite(id, d);
          if (stopped) return;
          if (d) remote.set(id, d); else remote.delete(id);
        }
      } while (again && !stopped);
      say('on');
    } catch (e) {
      const code = e && e.code;
      if (code === 'quota_exceeded') say('stuck', '雲端空間滿了，新的帳只存在這台裝置');
      else if (code === 'invalid_argument') stop('這個帳號不能寫入雲端，帳目只存在這台裝置');
      else if (code === 'revoked' || code === 'not_granted') stop('雲端連線被中斷，帳目先存在這台裝置');
      else { say('stuck', '雲端暫時寫不進去，帳目已存在這台裝置，稍後會再試'); clearTimeout(timer); timer = setTimeout(push, 60000); }
    } finally { writing = false; }
  }
  async function tryWrite(id, d) {
    for (let i = 0; ; i++) {
      try { return await (d ? col.doc(id).set(JSON.parse(JSON.stringify(d))) : col.doc(id).delete()); } catch (e) {
        if (i >= retry.length || !e || !['unavailable', 'resource_exhausted'].includes(e.code)) throw e;
        await pause(retry[i] * (0.8 + Math.random() * 0.4));
      }
    }
  }
  const later = () => { clearTimeout(timer); if (remote && !stopped) timer = setTimeout(push, wait); };

  async function start() {
    if (!claude || !claude.use) return say('none');
    say('asking');
    let db = null, id = null;
    try {
      const [d, u] = await Promise.all([claude.use('db'), claude.use('user')]);
      db = d; id = u && (await u.id());
    } catch (e) { /* 當成沒有雲端 */ }
    if (!db || !id) return say('none');
    col = db.collection(`data/users/${id}/lists/beep`);
    late = setTimeout(() => say('stuck', '還沒讀到雲端，先存在這台裝置'), slow);
    unsub = col.onSnapshot((snap) => {
      const docs = new Map(snap.docs.map((x) => [x.id, x.data()]));
      // 快取的內容可以先合併進來看，但「快取裡沒有」不代表雲端沒有，所以不能據此開始寫
      const sure = !(snap.metadata && (snap.metadata.fromCache || snap.metadata.hasPendingWrites));
      if ([...docs.values()].some((d) => d && d.v > 2)) return stop('雲端的資料是較新版本寫的，請重新整理頁面');
      if (docs.size) take(fromDocs(docs));
      if (!sure) return;
      clearTimeout(late);
      if (writing) { newer = docs; again = true; return; }
      remote = docs;
      say('on');
      later();
    }, () => { stop('雲端連線中斷，帳目先存在這台裝置，重新整理會再試'); });
  }
  return { start, later, flush: push };
}
