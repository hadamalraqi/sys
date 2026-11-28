'use strict';
/* ═════════ allow / deny — منح وسحب صلاحية استعمال أمر لعضو أو رتبة ═════════
 * !allow <أمر> <@عضو | @رتبة>  → يعطيه استخدام الأمر (بدون ما يقفل الأمر عن غيره)
 * !deny <أمر>                  → قائمة بكل من يملك الصلاحية ويختار منها اللي يشيله
 * !deny <أمر> <@عضو | @رتبة>   → يشيله لو عنده صلاحية، وإلا يمنعه من الأمر
 */
const { StringSelectMenuBuilder, ActionRowBuilder, PermissionFlagsBits: P } = require('discord.js');

module.exports = function initAccess(a) {
  const { client, DEFS, RUN, card, payload, say, failR, okR, COLOR, cfgOf, saveCmd, resolveTok } = a;
  const add = (arr, v) => { if (!arr.includes(v)) arr.push(v); };
  const del = (arr, v) => { const i = arr.indexOf(v); if (i >= 0) arr.splice(i, 1); return i >= 0; };
  Object.assign(DEFS, {
    allow: { cat: 'staff', icon: 'check', title: 'منح صلاحية أمر', desc: 'يعطي عضو أو رتبة صلاحية استخدام أمر معين (مثال: !allow move @عضو).', usage: '!allow <أمر> <@عضو | @رتبة>', perm: P.Administrator, permName: 'Administrator', cd: 2 },
    deny: { cat: 'staff', icon: 'cross', title: 'سحب صلاحية أمر', desc: 'يعرض من يملك صلاحية الأمر ويسحبها منه، أو يمنع عضو/رتبة من الأمر.', usage: '!deny <أمر> [@عضو | @رتبة]', perm: P.Administrator, permName: 'Administrator', cd: 2 },
  });
  CATS_ADD(a);
  function CATS_ADD({ CATS }) { for (const k of ['allow', 'deny']) if (CATS.staff && !CATS.staff.order.includes(k)) CATS.staff.order.push(k); }

  const keyOf = (g, tok) => { const n = String(tok || '').toLowerCase().replace(/^!+/, ''); return (DEFS[n] && n) || resolveTok(g.id, `!${n}`) || null; };
  const targetOf = (g, s) => {
    const r = /^<@&(\d{17,20})>$/.exec(s || '')?.[1]; if (r && g.roles.cache.has(r)) return { t: 'R', id: r };
    const u = /^<@!?(\d{17,20})>$/.exec(s || '')?.[1] || (/^\d{17,20}$/.test(s || '') ? s : null); if (u) return { t: 'U', id: u };
    return null;
  };
  const tag = (t) => (t.t === 'R' ? `<@&${t.id}>` : `<@${t.id}>`);
  const reply = (msg, key, title, lines, color = COLOR.ok) => say(msg, key, payload(card({ color, title, lines })));

  RUN.allow = async (msg, args) => {
    const g = msg.guild, key = keyOf(g, args[0]), t = targetOf(g, args[1]);
    if (!key || !t) return void (await failR(msg, `:ic-warn: **الاستخدام:** \`${DEFS.allow.usage}\`\n-# مثال: \`!allow move @عضو\``));
    const c = cfgOf(g.id, key);
    add(c['grant' + t.t], t.id); del(c['deny' + t.t], t.id);
    saveCmd();
    await reply(msg, 'allow', ':ic-check: تم منح الصلاحية', [`**الأمر:** \`!${key}\``, `**الهدف:** ${tag(t)}`, '-# لإزالتها استعمل `!deny`']);
  };

  RUN.deny = async (msg, args) => {
    const g = msg.guild, key = keyOf(g, args[0]);
    if (!key) return void (await failR(msg, `:ic-warn: **الاستخدام:** \`${DEFS.deny.usage}\``));
    const c = cfgOf(g.id, key), t = targetOf(g, args[1]);
    if (t) {
      const had = del(c['grant' + t.t], t.id) | del(c['allow' + t.t], t.id);
      if (!had) add(c['deny' + t.t], t.id);
      saveCmd();
      return void (await reply(msg, 'deny', had ? ':ic-cross: تم سحب الصلاحية' : ':ic-noentry: تم المنع من الأمر', [`**الأمر:** \`!${key}\``, `**الهدف:** ${tag(t)}`], COLOR.warn));
    }
    const holders = [...new Set([...c.grantU, ...c.allowU])].map((id) => ({ t: 'U', id })).concat([...new Set([...c.grantR, ...c.allowR])].map((id) => ({ t: 'R', id }))).slice(0, 25);
    if (!holders.length) return void (await failR(msg, `:ic-warn: ما فيه أحد معطى صلاحية \`!${key}\` (غير الأدمن والموثوقين وأصحاب صلاحية ديسكورد الأصلية).`));
    const label = (h) => (h.t === 'R' ? `رتبة: ${g.roles.cache.get(h.id)?.name || h.id}` : `عضو: ${g.members.cache.get(h.id)?.displayName || h.id}`).slice(0, 100);
    const menu = new StringSelectMenuBuilder().setCustomId(`dn:${msg.id}`).setPlaceholder('اختر من تبي تسحب منه الصلاحية')
      .addOptions(holders.map((h) => ({ label: label(h), value: `${h.t}${h.id}` })));
    const sent = await msg.reply(payload(card({ color: COLOR.warn, title: ':ic-cross: سحب صلاحية', head: `**الأمر:** \`!${key}\`\n${holders.map((h) => `• ${tag(h)}`).join('\n')}`, rows: [new ActionRowBuilder().addComponents(menu)], footer: 'ينتهي خلال 60 ثانية • لصاحب الأمر فقط' }))).catch(() => null);
    if (!sent) return;
    try {
      const i = await sent.awaitMessageComponent({ filter: (x) => x.user.id === msg.author.id && x.customId === `dn:${msg.id}`, time: 60000 });
      const v = i.values[0], h = { t: v[0], id: v.slice(1) };
      del(c['grant' + h.t], h.id); del(c['allow' + h.t], h.id); saveCmd();
      await i.update(payload(card({ color: COLOR.ok, title: ':ic-check: تم سحب الصلاحية', lines: [`**الأمر:** \`!${key}\``, `**الهدف:** ${tag(h)}`] }))).catch(() => {});
    } catch { await sent.delete().catch(() => {}); }
  };
  return {};
};
