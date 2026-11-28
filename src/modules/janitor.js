'use strict';
/* ═════════════ منظّف البيانات التلقائي (janitor.js) ═════════════
 * يمنع امتلاء القرص/الذاكرة بالبيانات اللي ما لها داعي:
 *  1) ملفات .tmp العالقة (من كتابة انقطعت) داخل data/
 *  2) صور/ملفات سيرفرات ما عاد البوت فيها (bg • colors • lines) بعد مهلة 7 أيام
 *  3) بيانات سيرفر خرج منه البوت: تنحذف كاملة بعد 7 أيام (ولو رجع البوت قبلها تنلغي الإزالة)
 * كل عمليات الحذف محمية: ما تشتغل قبل ما يكتمل اتصال البوت، وما تلمس ملف أحدث من المهلة.
 */
const fs = require('fs');
const path = require('path');
const { Events } = require('discord.js');

module.exports = function initJanitor({ client, DATA_DIR, log, purge }) {
  const GRACE = 7 * 864e5, TMP_AGE = 10 * 60e3;
  const FILE = path.join(DATA_DIR, 'janitor.json');
  let left = {}; // { gid: leftAtMs }
  try { left = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { left = {}; }
  const saveLeft = () => { try { fs.writeFileSync(FILE + '.tmp', JSON.stringify(left)); fs.renameSync(FILE + '.tmp', FILE); } catch (e) { log('janitor-save', e.message); } };
  const ready = () => client.isReady() && client.guilds.cache.size > 0 && client.uptime > 120e3;
  const gidOf = (name) => /^(\d{17,20})/.exec(name)?.[1] || null;
  const old = (f, ms) => { try { return Date.now() - fs.statSync(f).mtimeMs > ms; } catch { return false; } };

  function sweepTmp() {
    try { for (const n of fs.readdirSync(DATA_DIR)) if (n.endsWith('.tmp') && old(path.join(DATA_DIR, n), TMP_AGE)) fs.rmSync(path.join(DATA_DIR, n), { force: true }); } catch (e) { log('janitor-tmp', e.message); }
  }
  function sweepOrphans() {
    if (!ready()) return;
    let n = 0;
    for (const sub of ['bg', 'colors', 'lines']) {
      const dir = path.join(DATA_DIR, sub);
      let names = []; try { names = fs.readdirSync(dir); } catch { continue; }
      for (const f of names) {
        const gid = gidOf(f);
        if (!gid || client.guilds.cache.has(gid)) continue;
        const p = path.join(dir, f);
        if (old(p, GRACE)) { fs.rmSync(p, { force: true }); n++; }
      }
    }
    if (n) log(`janitor: removed ${n} orphan file(s)`);
  }
  async function sweepLeft() {
    if (!ready()) return;
    for (const [gid, t] of Object.entries(left)) {
      if (client.guilds.cache.has(gid)) { delete left[gid]; saveLeft(); continue; } // رجع البوت للسيرفر
      if (Date.now() - t < GRACE) continue;
      try { await purge(gid); log(`janitor: purged data of left guild ${gid}`); } catch (e) { log('janitor-purge', e.message); }
      delete left[gid]; saveLeft();
    }
  }

  client.on(Events.GuildDelete, (g) => { if (g.available === false) return; left[g.id] = Date.now(); saveLeft(); }); // available=false → انقطاع ديسكورد مو خروج فعلي
  client.on(Events.GuildCreate, (g) => { if (left[g.id]) { delete left[g.id]; saveLeft(); } });

  const run = () => { sweepTmp(); sweepOrphans(); sweepLeft().catch(() => {}); };
  setInterval(run, 60 * 60e3).unref?.();
  setTimeout(run, 3 * 60e3).unref?.();
  return { run };
};
