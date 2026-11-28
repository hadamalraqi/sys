'use strict';
/* ═════════════ نشاط الأعضاء (activity.js) ═════════════
 * يسجّل رسائل ودقائق فويس كل عضو يومياً (لبطاقة !stats) — يحتفظ بآخر 31 يوم فقط.
 * البيانات: data/activity.json → { [gid]: { [uid]: { 'YYYY-MM-DD': [رسائل, دقائق_فويس] } } }
 */
const fs = require('fs');
const path = require('path');

module.exports = function initActivity({ DATA_DIR, log, dayKey }) {
  const FILE = path.join(DATA_DIR, 'activity.json');
  const KEEP = 31;
  let db = {};
  try { db = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { db = {}; }
  let timer = null;
  const save = () => {
    if (timer) return;
    timer = setTimeout(() => {
      timer = null;
      fs.promises.writeFile(FILE + '.tmp', JSON.stringify(db)).then(() => fs.promises.rename(FILE + '.tmp', FILE)).catch((e) => log('activity', e.message));
    }, 20000);
    timer.unref?.();
  };
  const oldest = () => dayKey(Date.now() - KEEP * 864e5);
  function rec(gid, uid) {
    const u = ((db[gid] ||= {})[uid] ||= {}), k = dayKey();
    if (!u[k]) { u[k] = [0, 0]; const cut = oldest(); for (const d of Object.keys(u)) if (d < cut) delete u[d]; }
    return u[k];
  }
  const msg = (gid, uid) => { rec(gid, uid)[0]++; save(); };
  const voice = (gid, uid, n = 1) => { rec(gid, uid)[1] += n; save(); };
  function sums(gid, uid) {
    const u = db[gid]?.[uid] || {}, r = { m: { d: 0, w: 0, mo: 0 }, v: { d: 0, w: 0, mo: 0 } };
    for (let n = 0; n < 30; n++) {
      const e = u[dayKey(Date.now() - n * 864e5)]; if (!e) continue;
      for (const [i, f] of [[0, 'm'], [1, 'v']]) { if (n < 1) r[f].d += e[i]; if (n < 7) r[f].w += e[i]; r[f].mo += e[i]; }
    }
    return r;
  }
  function top(gid, i) { // أنشط عضو اليوم: i=0 رسائل، 1 فويس
    const k = dayKey(); let best = null;
    for (const [uid, u] of Object.entries(db[gid] || {})) { const v = u[k]?.[i] || 0; if (v > 0 && (!best || v > best.n)) best = { uid, n: v }; }
    return best;
  }
  function sweep() { // يحذف الأعضاء الخاملين (ما لهم أيام محفوظة)
    const cut = oldest();
    for (const [gid, g] of Object.entries(db)) {
      for (const [uid, u] of Object.entries(g)) { for (const d of Object.keys(u)) if (d < cut) delete u[d]; if (!Object.keys(u).length) delete g[uid]; }
      if (!Object.keys(g).length) delete db[gid];
    }
    save();
  }
  setInterval(sweep, 6 * 3600e3).unref?.();
  return { msg, voice, sums, top, sweep, purge: (gid) => { delete db[gid]; save(); } };
};
