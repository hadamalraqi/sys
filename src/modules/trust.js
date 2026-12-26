'use strict';
/* ═════════════ نظام الثقة (trust.js) ═════════════
 * الموثوق: معفى من كل حمايات البوت • يفتح لوحة !admin و !cmd ويعدّل الأوامر • محمي من أوامر العقوبات
 * مالك السيرفر موثوق دائماً (ضمنياً) ولا يظهر بالقائمة ولا يمكن سحب الثقة منه.
 * البيانات: data/trust.json  →  { [guildId]: { [userId]: { by, t } } }
 */
const fs = require('fs');
const path = require('path');

/* مالك البوت الأساسي: موثوق دائماً بكل سيرفر، يتحكم بكل أوامر ولوحات البوت، ومحمي من كل أوامر العقوبات. */
const BOT_OWNERS = new Set(String(process.env.BOT_OWNERS || '').split(/[\s,]+/).filter((x) => /^\d{17,20}$/.test(x)));

module.exports = function initTrust({ DATA_DIR, log = () => {} }) {
  const FILE = path.join(DATA_DIR, 'trust.json');
  let db = {};
  try { db = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { db = {}; }
  const save = () => { try { fs.writeFileSync(FILE, JSON.stringify(db)); } catch (e) { log('trust-save', e.message); } };
  const gid = (g) => (typeof g === 'string' ? g : g?.id);
  return {
    // g = Guild أو آيدي السيرفر. المالك موثوق دائماً (إذا مررت Guild).
    isOwner: (uid) => BOT_OWNERS.has(uid),
    is(g, uid) {
      if (!uid) return false;
      if (BOT_OWNERS.has(uid)) return true;
      if (typeof g !== 'string' && g?.ownerId === uid) return true;
      return !!db[gid(g)]?.[uid];
    },
    has: (g, uid) => BOT_OWNERS.has(uid) || !!db[gid(g)]?.[uid],
    add(g, uid, by) { (db[gid(g)] ||= {})[uid] = { by, t: Date.now() }; save(); },
    remove(g, uid) { if (BOT_OWNERS.has(uid)) return false; const d = db[gid(g)]; if (!d?.[uid]) return false; delete d[uid]; save(); return true; },
    purge(g) { delete db[gid(g)]; save(); },
    list: (g) => Object.entries(db[gid(g)] || {}).map(([id, v]) => ({ id, ...v })),
  };
};
