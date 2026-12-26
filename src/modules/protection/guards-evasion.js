'use strict';
/* كشف التهرب من الباند: حساب جديد يشبه محظور (نفس الصورة أو اسم قريب) */
const { Events } = require('discord.js');
const { similarity } = require('./guards-impersonate');

module.exports = function initEvasion({ client, core, ctx }) {
  const cache = new Map(); // gid → { t, list }
  async function bans(g) {
    const c = cache.get(g.id);
    if (c && Date.now() - c.t < 5 * 60000) return c.list;
    const list = [...(await g.bans.fetch({ limit: 1000 })).values()].map((b) => b.user);
    cache.set(g.id, { t: Date.now(), list });
    return list;
  }
  client.on(Events.GuildBanAdd, (b) => cache.delete(b.guild.id));
  client.on(Events.GuildMemberAdd, async (m) => {
    try {
      const P0 = core.cfgOf(m.guild.id), d = P0.cfg.evasion;
      if (!P0.enabled || !d.on || m.user.bot) return;
      const age = (Date.now() - m.user.createdTimestamp) / 864e5;
      if (age > d.days) return;
      for (const b of await bans(m.guild)) {
        if (b.id === m.id) continue;
        const why = [];
        if (m.user.avatar && m.user.avatar === b.avatar) why.push('Avatar identical');
        if ([m.user.username, m.user.globalName].some((a) => a && [b.username, b.globalName].some((x) => x && similarity(a, x) >= d.sim))) why.push(`Username \`${m.user.username}\` ≈ \`${b.username}\``);
        if (!why.length) continue;
        return void await core.violation(m.guild, 'evasion', m.user, {
          lines: [`:ic-noentry: **Similar To** — <@${b.id}> \`${b.id}\``, `:ic-hourglass: **Account Age** — \`${Math.floor(age)} days\``, ...why.map((w) => `:ic-target: **Match** — ${w}`)],
        });
      }
    } catch (e) { ctx.log('evasion', e.message); }
  });
};
