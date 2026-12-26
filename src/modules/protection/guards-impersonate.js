'use strict';
/* ═════════════ حماية تقليد صاحب السيرفر: صورة • اسم • يوزر (مطابق أو قريب) ═════════════ */
const { Events, PermissionFlagsBits: P } = require('discord.js');
const STAFF_PERMS = [P.Administrator, P.ManageGuild, P.ManageRoles, P.ManageChannels, P.BanMembers, P.KickMembers, P.ModerateMembers, P.ManageMessages];

const HOMO = {
  'а': 'a', 'е': 'e', 'о': 'o', 'р': 'p', 'с': 'c', 'х': 'x', 'у': 'y', 'і': 'l', 'ј': 'j', 'ѕ': 's', 'ɑ': 'a', 'ο': 'o', 'ι': 'l',
  '0': 'o', '1': 'l', '3': 'e', '4': 'a', '5': 's', '7': 't', '8': 'b', '@': 'a', '$': 's', '!': 'l', '|': 'l', 'i': 'l',
};
/* توحيد الاسم: زخرفة يونيكود • تشكيل • تطويل • حروف مشابهة • أرقام بديلة • رموز */
function normName(s) {
  let t = String(s ?? '').normalize('NFKD').replace(/[\u0300-\u036f\u064b-\u065f\u0670\u0640\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g, '').toLowerCase();
  t = t.replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي');
  t = [...t].map((c) => HOMO[c] ?? c).join('');
  return t.replace(/[^\p{L}\p{N}]+/gu, '');
}
function lev(a, b) {
  const m = a.length, n = b.length; if (!m) return n; if (!n) return m;
  let prev = Array.from({ length: n + 1 }, (_, i) => i);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[n];
}
/* نسبة التشابه 0-100 بين اسمين (بعد التوحيد). الأسماء القصيرة جداً (<4) تُقبل مطابقة تامة فقط */
function similarity(a, b) {
  const x = normName(a), y = normName(b);
  if (!x || !y) return 0;
  if (x === y) return 100;
  const min = Math.min(x.length, y.length), max = Math.max(x.length, y.length);
  if (min < 4) return 0;
  if (min >= 5 && (x.includes(y) || y.includes(x)) && min / max >= 0.7) return 92;
  return Math.round((1 - lev(x, y) / max) * 100);
}
const pop = (h) => { let n = 0; while (h) { n += Number(h & 1n); h >>= 1n; } return n; };

module.exports = function initImpersonate({ client, core, ctx }) {
  const { cfgOf, violation } = core;
  const { log, trust, dhashes, ham, fetchBuf, enqueue, isOverloaded } = ctx;
  const safe = (fn) => (...a) => Promise.resolve(fn(...a)).catch((e) => log('prot', e.message));

  const hashCache = new Map(); // رابط الصورة → hash
  async function hashOf(url) {
    if (hashCache.has(url)) return hashCache.get(url);
    const h = (await enqueue(() => fetchBuf(url, 6000).then(dhashes)))[0];
    hashCache.set(url, h); if (hashCache.size > 300) hashCache.clear();
    return h;
  }
  const avUrl = (x) => x.displayAvatarURL({ extension: 'png', size: 128, forceStatic: true });
  const cool = new Map();

  /* الإداري: عنده صلاحية إدارية، أو رتبته مسحوبة مؤقتاً بحماية الأوفلاين */
  const isStaff = (m) => !m.user.bot && (STAFF_PERMS.some((f) => m.permissions.has(f)) || !!ctx.isStashedStaff?.(m.guild.id, m.id));
  async function targetsOf(g, opt) {
    const ids = new Set([g.ownerId]);
    if (opt.staff) for (const m of g.members.cache.values()) { if (isStaff(m)) ids.add(m.id); if (ids.size >= 100) break; }
    if (opt.trusted) for (const t of trust.list(g)) ids.add(t.id);
    const out = [];
    for (const id of ids) {
      const m = g.members.cache.get(id) || await g.members.fetch(id).catch(() => null);
      if (m) out.push(m);
    }
    return out;
  }
  async function check(m) {
    const g = m.guild, P0 = cfgOf(g.id), d = P0.cfg.impersonate;
    if (!P0.enabled || !d.on || core.isAllowed(g, m.id) || (d.staff && isStaff(m))) return;
    if (await core.isExempt(g, 'impersonate', m.id)) return; // مستثنى (شخص/رتبة)
    if (Date.now() - (cool.get(`${g.id}:${m.id}`) || 0) < 20000) return;
    cool.set(`${g.id}:${m.id}`, Date.now()); if (cool.size > 1000) cool.clear();
    const sim = d.sim;
    for (const t of await targetsOf(g, d)) {
      if (t.id === m.id) continue;
      const why = [];
      const tName = [t.user.username, t.user.globalName, t.nickname, t.displayName];
      if (d.username && tName.some((n) => similarity(m.user.username, n) >= sim)) why.push(`Username \`${m.user.username}\` ≈ \`${t.user.username}\``);
      if (d.name) {
        const mine = [m.user.globalName, m.nickname].filter(Boolean);
        const hit = mine.find((x) => tName.some((n) => similarity(x, n) >= sim));
        if (hit) why.push(`Name \`${hit.slice(0, 40)}\` ≈ \`${(t.displayName || t.user.username).slice(0, 40)}\``);
      }
      if (d.avatar) {
        const mh = [m.user.avatar, m.avatar].filter(Boolean), th = [t.user.avatar, t.avatar].filter(Boolean);
        if (mh.some((h) => th.includes(h))) why.push('Avatar identical');
        else if (mh.length && th.length && !isOverloaded()) {
          try {
            const [a, b] = await Promise.all([hashOf(avUrl(m)), hashOf(avUrl(t))]);
            const pc = pop(b);
            if (pc >= 14 && pc <= 50 && ham(a, b) <= 4) why.push(`Avatar similar (distance ${ham(a, b)}/64)`);
          } catch (e) { log('imp-avatar', e.message); }
        }
      }
      if (!why.length) continue;
      await violation(g, 'impersonate', m.user, {
        lines: [`:ic-crown: **Impersonating** — <@${t.id}> · \`${t.user.username}\``, ...why.map((w) => `:ic-target: **Match** — ${w}`)],
        notify: null,
      });
      return;
    }
  }

  client.once(Events.ClientReady, safe(async () => { // تحميل الأعضاء حتى نعرف كل الإداريين
    await new Promise((r) => setTimeout(r, 45000)); // بعد ما تخلص حماية الأوفلاين من جلب الأعضاء
    for (const g of client.guilds.cache.values()) { const P0 = cfgOf(g.id); if (P0.enabled && P0.cfg.impersonate.on && P0.cfg.impersonate.staff && g.members.cache.size < g.memberCount) await g.members.fetch().catch(() => {}); }
  }));
  client.on(Events.GuildMemberAdd, safe((m) => check(m)));
  client.on(Events.GuildMemberUpdate, safe((o, n) => { if (o.partial || o.nickname !== n.nickname || o.avatar !== n.avatar || o.user.avatar !== n.user.avatar) return check(n); }));
  client.on(Events.UserUpdate, safe(async (o, n) => {
    if (o.username === n.username && o.globalName === n.globalName && o.avatar === n.avatar) return;
    for (const g of client.guilds.cache.values()) {
      const m = g.members.cache.get(n.id);
      if (m && cfgOf(g.id).enabled) await check(m);
    }
  }));
};
module.exports.normName = normName;
module.exports.similarity = similarity;
