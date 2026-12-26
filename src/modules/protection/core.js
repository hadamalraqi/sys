'use strict';
/* ═════════════ حماية السيرفر — النواة (core.js) ═════════════
 * التخزين • تعريف الحمايات • البحث عن المنفّذ بالأوديت لوق • العقوبات • خط المخالفات (عدّاد → عقاب → تراجع → لوق)
 * البيانات: data/protection.json
 */
const fs = require('fs');
const path = require('path');
const { AuditLogEvent, PermissionFlagsBits: P } = require('discord.js');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ACTS = {
  alert: 'تنبيه باللوق فقط', strip: 'سحب الرتب الخطيرة', timeout: 'تايم اوت', kick: 'طرد', ban: 'باند', rename: 'تغيير النك نيم', softban: 'طرد + مسح رسائله (سوفت باند)',
};
const STD = ['alert', 'strip', 'timeout', 'kick', 'ban'];

/* تعريف كل حماية: الاسم • مجموعة اللوق • العقوبات المتاحة • القيم الافتراضية • الأرقام والخيارات القابلة للتعديل */
const DEFS = {
  ban: { name: 'الباند الجماعي', en: 'Mass Ban', log: 'pMassBan', acts: STD, def: { action: 'ban', limit: 3, seconds: 60, revert: true }, nums: true, revertLabel: 'فك الباند تلقائياً',
    desc: 'إذا شخص غير موثوق عمل باند لأكثر من العدد المحدد خلال المدة، يُعاقب ويُفكّ الباند.' },
  kick: { name: 'الطرد الجماعي', en: 'Mass Kick', log: 'pMassKick', acts: STD, def: { action: 'ban', limit: 3, seconds: 60 }, nums: true,
    desc: 'إذا شخص غير موثوق طرد أكثر من العدد المحدد خلال المدة، يُعاقب.' },
  roleCreate: { name: 'إنشاء رتب', en: 'Role Create', log: 'pRoles', acts: STD, def: { action: 'strip', limit: 1, seconds: 30, revert: true }, nums: true, revertLabel: 'حذف الرتب المُنشأة',
    desc: 'إنشاء الرتب لصاحب السيرفر والموثوقين فقط.' },
  roleDelete: { name: 'حذف رتب', en: 'Role Delete', log: 'pRoles', acts: STD, def: { action: 'ban', limit: 1, seconds: 30, revert: true }, nums: true, revertLabel: 'إعادة إنشاء الرتبة المحذوفة',
    desc: 'حذف الرتب لصاحب السيرفر والموثوقين فقط. (الرتبة تُعاد بنفس إعداداتها، أما أعضاؤها فيحتاجون إعادة إعطاء)' },
  roleEdit: { name: 'تعديل رتب', en: 'Role Edit', log: 'pRoles', acts: STD, def: { action: 'strip', limit: 1, seconds: 30, revert: true }, nums: true, revertLabel: 'استرجاع التعديل (الاسم/اللون/الصلاحيات)',
    desc: 'تعديل الرتب (اسم • لون • صلاحيات) لصاحب السيرفر والموثوقين فقط.' },
  chCreate: { name: 'إنشاء رومات', en: 'Channel Create', log: 'pChannels', acts: STD, def: { action: 'strip', limit: 1, seconds: 30, revert: true }, nums: true, revertLabel: 'حذف الرومات المُنشأة',
    desc: 'إنشاء الرومات لصاحب السيرفر والموثوقين فقط.' },
  chDelete: { name: 'حذف رومات', en: 'Channel Delete', log: 'pChannels', acts: STD, def: { action: 'ban', limit: 1, seconds: 30, revert: true }, nums: true, revertLabel: 'إعادة إنشاء الروم المحذوف',
    desc: 'حذف الرومات لصاحب السيرفر والموثوقين فقط. (الروم يُعاد بنفس الإعدادات والصلاحيات دون الرسائل)' },
  chEdit: { name: 'تعديل رومات', en: 'Channel Edit', log: 'pChannels', acts: STD, def: { action: 'strip', limit: 1, seconds: 30, revert: true }, nums: true, revertLabel: 'استرجاع التعديل (الاسم/الموضوع/...)',
    desc: 'تعديل الرومات لصاحب السيرفر والموثوقين فقط.' },
  chPerms: { name: 'صلاحيات الرومات', en: 'Channel Permissions', log: 'pChannels', acts: STD, def: { action: 'strip', limit: 1, seconds: 30, revert: true }, nums: true, revertLabel: 'استرجاع الصلاحيات',
    desc: 'تعديل صلاحيات الرومات (Overwrites) لصاحب السيرفر والموثوقين فقط.' },
  bots: { name: 'دخول البوتات', en: 'Bot Add', log: 'pBots', acts: STD, def: { action: 'ban' },
    desc: 'أي بوت يُضاف بدون موثوق يُباند **دائماً (ثابت)**. العقوبة المختارة تنطبق على الشخص اللي أضافه.' },
  danger: { name: 'الرتب الخطيرة', en: 'Dangerous Roles', log: 'pDanger', acts: STD, def: { action: 'strip', revert: true }, revertLabel: 'سحب الرتبة / الصلاحية الخطيرة تلقائياً',
    desc: 'إعطاء رتبة فيها صلاحية خطيرة (Administrator • Manage Server/Roles/Channels/Webhooks • Ban • Kick • Timeout) أو إضافة هذه الصلاحيات لرتبة، لغير الموثوقين.' },
  webhookEdit: { name: 'إنشاء/تعديل/حذف ويب هوك', en: 'Webhook Change', log: 'pWebhooks', acts: STD, def: { action: 'strip', limit: 1, seconds: 30, revert: true }, nums: true, revertLabel: 'حذف الويب هوك المُنشأ',
    desc: 'إنشاء أو تعديل أو حذف الويب هوك لصاحب السيرفر والموثوقين فقط.' },
  webhookMsg: { name: 'رسائل الويب هوك', en: 'Webhook Messages', log: 'pWebhooks', acts: STD, def: { action: 'alert' },
    opts: [['delwh', 'حذف الويب هوك غير المصرح نفسه', true]],
    desc: 'رسائل أي ويب هوك أنشأه غير موثوق (أو غير مضاف للقائمة المسموحة) تُحذف تلقائياً، ويشمل ذلك everyone و here والروابط.' },
  impersonate: { name: 'انتحال الإدارة', en: 'Staff Impersonation', log: 'pImperson', acts: ['alert', 'rename', 'timeout', 'kick', 'ban'], def: { action: 'rename', sim: 85, nick: 'منتحل شخصية {num}' },
    numsOnly: [['sim', 'نسبة التشابه المطلوبة %', 60, 100]],
    opts: [['avatar', 'مطابقة الصورة (نفس الصورة أو شبيهة)', true], ['username', 'مطابقة اليوزر', true], ['name', 'مطابقة الاسم (الاسم المعروض / النك نيم)', true], ['trusted', 'حماية الموثوقين أيضاً (مو بس المالك)', false], ['staff', 'حماية الإداريين والمسؤولين', true]],
    desc: 'يكشف من ينتحل المالك أو الإداريين: نفس الصورة أو الاسم أو اليوزر أو قريب جداً منها.' },
  evasion: { name: 'التهرب من الباند', en: 'Ban Evasion', log: 'pEvasion', acts: ['alert', 'timeout', 'kick', 'ban'], def: { action: 'alert', days: 30, sim: 90 },
    desc: 'حساب عمره أقل من 30 يوم وصورته أو اسمه يشبه محظور. ديسكورد ما يعطي البوتات الآيبي، فهذا كشف بالتشابه وممكن يغلط.' },
  catch: { name: 'حماية المخترقين', en: 'Hacker Protection', log: 'pCatch', acts: ['alert', 'timeout', 'kick', 'softban', 'ban'], def: { action: 'ban', channels: [] },
    opts: [['dm', 'إرسال DM للشخص قبل العقوبة', true], ['timeoutFirst', 'تايم اوت ساعة فوراً قبل الطرد/الباند', true], ['forward', 'نسخة الرسالة والصور في اللوق', true], ['learn', 'حفظ بصمة صورة النصب لقاعدة AutoMod', true], ['warnMsg', 'رسالة التحذير وزر «المحظورين» داخل الروم', true], ['recent', 'مسح آخر 15 دقيقة فقط (بدل ساعة)', false], ['randname', 'تغيير اسم الروم يومياً عشوائياً', false]],
    desc: 'روم مخصص لصيد الحسابات المخترقة والبوتات غير المرغوبة: أي رسالة فيه (ولو نقطة) من غير موثوق = عقوبة فورية وتُحذف رسائله.' },
  server: { name: 'تعديل إعدادات السيرفر', en: 'Server Settings', log: 'pServer', acts: STD, def: { action: 'strip', revert: true }, revertLabel: 'استرجاع الإعدادات القديمة تلقائياً',
    opts: [['name', 'الاسم', true], ['icon', 'الصورة', true], ['banner', 'البنر والخلفيات', true], ['bio', 'الوصف (البايو)', true], ['other', 'باقي التفاصيل (التحقق • الإشعارات • AFK • قنوات النظام)', true]],
    desc: 'تعديل اسم/صورة/بنر/وصف/تفاصيل السيرفر لصاحب السيرفر والموثوقين فقط.' },
};
const KEYS = Object.keys(DEFS);
const GROUP_LOGS = {
  pMassBan: { name: 'log-protect-mass-ban', label: ':ic-shield: حماية: الباند الجماعي' },
  pMassKick: { name: 'log-protect-mass-kick', label: ':ic-shield: حماية: الطرد الجماعي' },
  pRoles: { name: 'log-protect-roles', label: ':ic-shield: حماية: الرتب' },
  pChannels: { name: 'log-protect-channels', label: ':ic-shield: حماية: الرومات' },
  pBots: { name: 'log-protect-bots', label: ':ic-shield: حماية: البوتات' },
  pDanger: { name: 'log-protect-dangerous-roles', label: ':ic-shield: حماية: الرتب الخطيرة' },
  pWebhooks: { name: 'log-protect-webhooks', label: ':ic-shield: حماية: الويب هوك' },
  pImperson: { name: 'log-protect-impersonation', label: ':ic-shield: حماية: التقليد' },
  pCatch: { name: 'log-protect-hackers', label: ':ic-shield: حماية: المخترقين' },
  pEvasion: { name: 'log-protect-ban-evasion', label: ':ic-shield: حماية: التهرب من الباند' },
  pServer: { name: 'log-protect-server', label: ':ic-shield: حماية: إعدادات السيرفر' },
};
const DANGEROUS = [
  P.Administrator, P.ManageGuild, P.ManageRoles, P.ManageChannels, P.ManageWebhooks, P.BanMembers, P.KickMembers, P.ModerateMembers,
];
const dangerNames = (perms) => DANGEROUS.filter((f) => perms.has(f)).map((f) => Object.entries(P).find(([, v]) => v === f)?.[0]).filter(Boolean);

module.exports = function createCore(ctx) {
  const { client, DATA_DIR, log, trust, sendLog, card, avatarURL, doAction } = ctx;
  const FILE = path.join(DATA_DIR, 'protection.json');
  let db = {};
  try { db = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { db = {}; }
  let saveT = null;
  const save = () => {
    clearTimeout(saveT);
    saveT = setTimeout(() => { try { fs.writeFileSync(FILE + '.tmp', JSON.stringify(db)); fs.renameSync(FILE + '.tmp', FILE); } catch (e) { log('prot-save', e.message); } }, 400);
  };

  /* ── الإعدادات: الافتراضي مطفي حتى يفعّله المالك (حتى لا تعاقب البوت أحداً بعد التحديث بدون علمه) ── */
  function cfgOf(gid) {
    const raw = db[gid] ||= {};
    raw.enabled ??= false; raw.allowBots ??= true; raw.timeoutMin ??= 60; raw.webhookAllow ??= []; raw.cfg ||= {};
    for (const k of KEYS) {
      const d = DEFS[k], cur = raw.cfg[k] ||= {};
      cur.on ??= true; cur.action = d.acts.includes(cur.action) ? cur.action : d.def.action;
      for (const [f, v] of Object.entries(d.def)) if (f !== 'action') cur[f] ??= v;
      if (!d.nums && !d.numsOnly) { cur.limit = 1; cur.seconds = 30; }
      for (const [id,, v] of d.opts || []) cur[id] ??= v;
      cur.ex ||= {}; cur.ex.users ||= []; cur.ex.roles ||= []; cur.ex.channels ||= []; // استثناءات: أشخاص • رتب • رومات
    }
    if (raw.max) applyMax(raw);
    return raw;
  }

  /* ── الحماية القصوى: كل الحمايات شغالة • العقوبة باند • الحد 1 • التراجع التلقائي شغال • كل الخيارات مفعّلة • البوتات ما تُستثنى
   * تُفرض داخل cfgOf نفسها (فلا يقدر أحد يضعّفها من اللوحة أو يفتح ثغرة بحماية جديدة). الاستثناءات (ex) المحددة يدوياً تبقى. */
  const MAX_FIELDS = ['on', 'action', 'limit', 'seconds', 'revert'];
  function applyMax(raw) {
    raw.enabled = true; raw.allowBots = false;
    for (const k of KEYS) {
      const d = DEFS[k], cur = raw.cfg[k];
      cur.on = true; cur.action = k === 'evasion' ? cur.action : 'ban'; // التشابه ممكن يغلط: ما نفرض باند
      if (d.nums) cur.limit = 1;
      if (d.revertLabel) cur.revert = true;
      for (const [id] of d.opts || []) cur[id] = true;
    }
  }
  /* تفعيل/إيقاف: عند التفعيل نحفظ نسخة من الإعدادات الحالية، وعند الإيقاف نرجّعها كما كانت */
  function setMax(gid, on) {
    const raw = cfgOf(gid);
    if (on && !raw.max) {
      raw.maxBackup = { enabled: raw.enabled, allowBots: raw.allowBots, cfg: Object.fromEntries(KEYS.map((k) => { const { ex, ...rest } = raw.cfg[k]; return [k, JSON.parse(JSON.stringify(rest))]; })) };
      raw.max = true; applyMax(raw);
    } else if (!on && raw.max) {
      const bk = raw.maxBackup; raw.max = false;
      if (bk) {
        raw.enabled = bk.enabled; raw.allowBots = bk.allowBots;
        for (const k of KEYS) if (bk.cfg[k]) Object.assign(raw.cfg[k], bk.cfg[k]);
      }
      delete raw.maxBackup;
    }
    save(); return raw;
  }

  const isAllowed = (guild, uid) => {
    if (!uid || uid === client.user.id) return true;
    return trust.is(guild, uid);
  };
  const isAllowedExec = (guild, user) => {
    if (isAllowed(guild, user?.id)) return true;
    return !!(user?.bot && cfgOf(guild.id).allowBots);
  };

  /* ── الاستثناءات (لكل حماية): شخص • رتبة • روم/كاتيجوري ── */
  const CH_KEYS = ['chCreate', 'chDelete', 'chEdit', 'chPerms', 'webhookEdit', 'webhookMsg'];
  async function isExempt(guild, key, userId, channelIds = []) {
    const ex = cfgOf(guild.id).cfg[key]?.ex; if (!ex) return false;
    if (userId && ex.users.includes(userId)) return true;
    const chs = [].concat(channelIds).filter(Boolean);
    if (chs.length && chs.some((id) => ex.channels.includes(id))) return true;
    if (userId && ex.roles.length) {
      const m = guild.members.cache.get(userId) || await guild.members.fetch(userId).catch(() => null);
      if (m && ex.roles.some((r) => m.roles.cache.has(r))) return true;
    }
    return false;
  }

  /* ── الأوديت لوق: نجيب المنفّذ بدقّة (بدون عدّ نفس الإدخال مرتين) ── */
  const seen = new Set();
  const batch = new Map();
  function fetchLogs(guild, type) {
    const k = `${guild.id}:${type ?? 'all'}`, b = batch.get(k);
    if (b && Date.now() - b.t < 350) return b.p;
    const p = guild.fetchAuditLogs({ ...(type != null ? { type } : {}), limit: 10 }).then((l) => [...l.entries.values()]).catch(() => []);
    batch.set(k, { t: Date.now(), p });
    if (batch.size > 200) batch.clear();
    return p;
  }
  /* يرجع أول إدخال جديد يطابق (النوع + الهدف). ns = اسم الحماية حتى لا تستهلك حمايتان نفس الإدخال */
  async function findEntry(guild, { types, targetId, ns, tries = 4, delay = 600, maxAge = 15000, filter }) {
    if (!guild.members.me?.permissions.has(P.ViewAuditLog)) return null;
    for (let n = 0; n < tries; n++) {
      await sleep(n === 0 ? Math.min(delay, 450) : delay);
      for (const t of [].concat(types)) {
        const list = await fetchLogs(guild, t);
        const e = list.find((x) => (targetId == null || x.targetId === targetId) && Date.now() - x.createdTimestamp < maxAge && !seen.has(`${ns}:${x.id}`) && (!filter || filter(x)));
        if (e) { seen.add(`${ns}:${e.id}`); if (seen.size > 3000) seen.clear(); return e; }
      }
    }
    return null;
  }

  /* ── العقوبات ── */
  const punished = new Map();
  async function punish(guild, userId, action, reason) {
    const P0 = cfgOf(guild.id);
    if (action === 'alert') return 'alert';
    let m = guild.members.cache.get(userId) || await guild.members.fetch(userId).catch(() => null);
    if (!m) {
      if (action === 'ban' || action === 'kick') { try { await guild.members.ban(userId, { reason }); return 'ok'; } catch (e) { return String(e.message).slice(0, 80); } }
      return 'not in server';
    }
    if (action === 'strip') {
      const roles = m.roles.cache.filter((r) => r.id !== guild.id && !r.managed && r.editable);
      const risky = roles.filter((r) => DANGEROUS.some((f) => r.permissions.has(f)));
      const take = risky.size ? risky : roles;
      if (!take.size) return m.roles.cache.some((r) => r.managed) ? 'managed roles (bot) — use kick/ban' : 'noperm';
      try { await m.roles.remove([...take.keys()], reason); return 'ok'; } catch (e) { return String(e.message).slice(0, 80); }
    }
    if (action === 'rename') {
      if (!m.manageable) return 'noperm';
      try { await m.setNickname(String(P0.cfg.impersonate.nick || 'Impersonator').replaceAll('{num}', m.id.slice(-4)).slice(0, 32), reason); return 'ok'; } catch (e) { return String(e.message).slice(0, 80); }
    }
    return doAction(m, action, { reason, minutes: P0.timeoutMin });
  }
  const statusText = (r) => (r === 'ok' ? ':ic-check: Done' : r === 'alert' ? ':ic-bell: Alert only' : r === 'noperm' ? ':ic-cross: Missing permission / role hierarchy' : `:ic-cross: ${r}`);

  /* ── اللوق ── */
  const logThrottle = new Map();
  async function writeLog(guild, key, user, lines, color = 0xe74c3c, files) {
    const d = DEFS[key];
    const tk = `${guild.id}:${user?.id}:${key}`;
    if (Date.now() - (logThrottle.get(tk) || 0) < 8000) return;
    logThrottle.set(tk, Date.now()); if (logThrottle.size > 500) logThrottle.clear();
    const box = card({
      color, title: `:ic-shield: ${d.en} Protection`, thumb: user ? avatarURL(user) : null,
      head: user ? `<@${user.id}> · \`${user.username}\`\n-# ID \`${user.id}\`` : '**Unknown**',
      lines, footer: `<t:${Math.floor(Date.now() / 1000)}:f>`,
    });
    await sendLog(guild, d.log, box, files);
  }

  /* ── خط المخالفة: عدّاد → عقوبة → تراجع → لوق ── */
  const counters = new Map();
  async function violation(guild, key, executor, { lines = [], revert = null, notify = null, channels = [] } = {}) {
    const P0 = cfgOf(guild.id), d = P0.cfg[key], def = DEFS[key];
    if (!P0.enabled || !d.on || !executor || isAllowedExec(guild, executor)) return false;
    if (await isExempt(guild, key, executor.id, channels)) return false; // مستثنى (شخص/رتبة/روم) لهذه الحماية
    const wk = `${guild.id}:${executor.id}:${key}`, now = Date.now();
    const list = (counters.get(wk) || []).filter((x) => now - x.t < d.seconds * 1000);
    list.push({ t: now, revert });
    if (list.length < d.limit) { counters.set(wk, list); return false; }
    counters.delete(wk);
    const pk = `${guild.id}:${executor.id}`;
    let res;
    if (d.action === 'alert') res = 'alert';
    else if (now - (punished.get(pk) || 0) < 30000) res = 'already punished';
    else { punished.set(pk, now); if (punished.size > 500) punished.clear(); res = await punish(guild, executor.id, d.action, `Protection: ${def.en}`); }
    const rv = [];
    if (d.revert && def.revertLabel) for (const x of list.slice(-25)) if (x.revert) rv.push(await x.revert().then(() => 1, (e) => String(e.message || e).slice(0, 60)));
    if (typeof notify === 'function') await notify(res).catch(() => {});
    const okN = rv.filter((v) => v === 1).length, bad = rv.find((v) => v !== 1);
    await writeLog(guild, key, executor, [
      ...(list.length > 1 ? [`:ic-trend: **Count** — \`${list.length}\` in \`${d.seconds}s\` (limit ${d.limit})`] : []),
      ...lines,
      `:ic-gear: **Punishment** — \`${ACTS[d.action]}\``,
      `:ic-check: **Result** — ${statusText(res)}`,
      ...(rv.length ? [`:ic-refresh: **Reverted** — \`${okN}/${rv.length}\`${bad ? ` (${bad})` : ''}`] : []),
    ]).catch((e) => log('prot-log', e.message));
    return true;
  }

  const purge = (gid) => { delete db[gid]; save(); };
  return { purge, setMax, CH_KEYS, isExempt, DEFS, KEYS, ACTS, GROUP_LOGS, DANGEROUS, dangerNames, cfgOf, save, isAllowed, isAllowedExec, findEntry, punish, violation, writeLog, statusText, sleep, AuditLogEvent };
};
