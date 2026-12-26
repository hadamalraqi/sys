'use strict';
/* ═════════════ قفل رتب السجن والميوت (jaillock.js) ═════════════
 * رتبة Prison / Muted ما تنعطى إلا بأمر !prison / !mute — أي إعطاء ثاني (يدوي حتى من المالك، أو !arole) ينسحب.
 */
const fs = require('fs');
const path = require('path');
const { Events } = require('discord.js');
const actorctx = require('./actorctx');

module.exports = function initJailLock({ client, DATA_DIR, log, sendLog, card, who, avatarURL, langOf }) {
  const read = (f) => { try { return JSON.parse(fs.readFileSync(path.join(DATA_DIR, f), 'utf8')); } catch { return {}; } };
  /* الرتب المقفولة اللي مع العضو وما له سجل عقوبة */
  function illegal(m) {
    const p = read('prison.json')[m.guild.id], mo = read('mod.json')[m.guild.id];
    return [[p?.roleId, p?.members?.[m.id]], [mo?.mutedRole, mo?.mutes?.[m.id]]]
      .filter(([role, record]) => role && !record && m.roles.cache.has(role)).map(([role]) => role);
  }
  const pending = new Set();
  client.on(Events.GuildMemberUpdate, (o, n) => {
    if (!o.partial && n.roles.cache.size <= o.roles.cache.size && n.roles.cache.every((r) => o.roles.cache.has(r.id))) return;
    const k = `${n.guild.id}:${n.id}`;
    if (pending.has(k) || !illegal(n).length) return;
    pending.add(k);
    setTimeout(async () => { // مهلة حتى ينحفظ سجل الأمر
      pending.delete(k);
      try {
        const m = n.guild.members.cache.get(n.id); if (!m) return;
        const ids = illegal(m); if (!ids.length) return;
        await actorctx.system(() => m.roles.remove(ids, 'Kfo sys: jail/mute roles are command-only'));
        const en = langOf(m.guild.id) === 'en';
        await sendLog(m.guild, 'roles', card({
          color: 0xe74c3c, thumb: avatarURL(m.user), head: who(m.user),
          title: `:ic-shield: ${en ? 'Manual jail/mute role blocked' : 'منع إعطاء رتبة السجن أو الميوت يدوياً'}`,
          lines: [`:ic-medal: ${ids.map((r) => `<@&${r}>`).join(' ')}`, `:ic-gear: ${en ? 'Use !prison or !mute' : 'استخدم أمر !prison أو !mute'}`],
          footer: `<t:${Math.floor(Date.now() / 1000)}:f>`,
        }));
      } catch (e) { log('jaillock', e.message); }
    }, 5000);
  });
};
