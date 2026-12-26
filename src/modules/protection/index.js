'use strict';
/* ═════════════ حماية السيرفر (modules/protection) ═════════════
 * core.js               — الإعدادات • العقوبات • عدّاد المخالفات • اللوق
 * guards-nuke.js        — باند • طرد • رتب • رومات • صلاحيات رومات • إعدادات السيرفر
 * guards-access.js      — دخول البوتات • الرتب الخطيرة • الويب هوك
 * guards-impersonate.js — تقليد صاحب السيرفر
 * guards-catch.js       — حماية المخترقين (!catch)
 * panel.js              — لوحة !protection والأزرار
 * (حماية التكرار موجودة داخل AutoMod: قاعدة «التكرار والحروف المكررة»)
 */
const createCore = require('./core');

module.exports = function initProtection(ctx) {
  const core = createCore(ctx);
  ctx.registerLogs(core.GROUP_LOGS);
  const args = { client: ctx.client, core, ctx };
  const parts = ['./guards-nuke', './guards-access', './guards-impersonate', './guards-catch', './guards-evasion'];
  for (const p of parts) { try { require(p)(args); } catch (e) { ctx.log('protection init ' + p, e.message); } }
  const ui = require('./panel')(args);
  const status = (g) => { const P0 = core.cfgOf(g.id); return { enabled: P0.enabled, on: core.KEYS.filter((k) => P0.cfg[k].on).length, total: core.KEYS.length, missing: ui.missing(g) }; };
  return { home: ui.home, detail: ui.detail, status, core, purge: core.purge };
};
