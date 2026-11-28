'use strict';
/* ═════════════ !rooms — الإداريين الغير موجودين بالفويس (rooms.js) ═════════════
 *  !rooms ← يعرض الإداريين (أصحاب الرتب المعيّنة) اللي مو بأي روم صوتي الحين، مع منشن لهم
 *  - لازم تعيّن الرتب أولاً: !cmd rooms ← زر «تعيين رتب» ← حتى 30 رتبة (تنضاف للقائمة) وتحذف منها أو تمسح الكل
 *  - بدون رتب معيّنة الأمر ما يشتغل ويطلع لك تنبيه
 *  - زر «منشن للجميع» تحت النتيجة يرسل منشن حقيقي (لصاحب الأمر فقط)
 *  - صلاحياته وقنواته واختصاراته من !cmd rooms مثل باقي الأوامر
 * البيانات: داخل إعدادات الأمر (data/cmds.json ← rmRoles)
 */
const {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, RoleSelectMenuBuilder, StringSelectMenuBuilder, Events, MessageFlags, PermissionFlagsBits: P,
} = require('discord.js');

module.exports = function initRooms(a) {
  const { client, log, DEFS, RUN, cfgOf, saveCmd, card, payload, say, notice, failR, COLOR, trust, isAdmin } = a;
  const MAX_ROLES = 30;
  const V2 = MessageFlags.IsComponentsV2;
  const row = (...c) => new ActionRowBuilder().addComponents(...c);
  const cfgIds = (g) => (cfgOf(g.id, 'rooms').rmRoles || []).filter((id) => g.roles.cache.has(id));

  /* ───────────── التعريف ───────────── */
  Object.assign(DEFS, {
    rooms: {
      cat: 'voice', icon: 'mic', title: 'الإداريين خارج الفويس',
      desc: 'يعرض الإداريين (أصحاب الرتب اللي تعيّنها من زر «تعيين رتب») اللي ما هم بأي روم صوتي الحين، مع منشن لهم. لازم تعيّن الرتب أولاً من !cmd rooms (حتى 30 رتبة).',
      usage: '!rooms', perm: P.ManageMessages, permName: 'Manage Messages', cd: 5,
      panelLines: (g) => {
        const ids = cfgIds(g);
        return [`**رتب الإداريين** | ${ids.length ? `\`${ids.length}\` / ${MAX_ROLES} رتبة` : ':ic-warn: غير معيّنة — الأمر ما يشتغل بدونها'}`, ...(ids.length ? [`-# ${ids.slice(0, 10).map((x) => `<@&${x}>`).join(' ')}${ids.length > 10 ? ` +${ids.length - 10}` : ''}`] : [])];
      },
      panelRows: (g) => [row(new ButtonBuilder().setCustomId('rms:roles').setLabel(`:ic-tag: تعيين رتب (${cfgIds(g).length}/${MAX_ROLES})`).setStyle(ButtonStyle.Primary))],
    },
  });

  /* ───────────── !rooms ───────────── */
  const MAX_SHOW = 90;   // حد المنشنات بالعرض (حتى ما يتعدى حد النص بديسكورد)
  RUN.rooms = async (msg) => {
    const g = msg.guild, ids = cfgIds(g);
    if (!ids.length) return void (await failR(msg, ':ic-warn: ما تم تعيين رتب الإداريين.\nافتح `!cmd rooms` ← زر **«تعيين رتب»** ← اختر الرتب (حتى 30) ثم جرّب الأمر.'));
    const all = await Promise.race([g.members.fetch(), new Promise((r) => setTimeout(() => r(g.members.cache), 8000))]).catch(() => g.members.cache);
    const rolePos = (id) => g.roles.cache.get(id)?.position ?? -1;
    const staff = [...all.values()].filter((m) => !m.user.bot && m.roles.cache.some((r) => ids.includes(r.id)));
    const away = staff.filter((m) => !m.voice?.channelId);
    const inVoice = staff.length - away.length;
    if (!staff.length) return void (await notice(msg, ':ic-warn: ما في أحد عنده الرتب المعيّنة.'));
    if (!away.length) {
      return void (await say(msg, 'rooms', payload(card({ color: COLOR.ok, title: ':ic-mic: الإداريين خارج الفويس', head: ':ic-check: **كل الإداريين بالفويس الحين!**', footer: `${inVoice} من ${staff.length} بالفويس` }))));
    }
    // تجميع حسب أعلى رتبة معيّنة عند العضو (الأعلى أولاً)
    const groups = new Map();
    for (const m of away) {
      const top = m.roles.cache.filter((r) => ids.includes(r.id)).sort((x, y) => y.position - x.position).first();
      if (!groups.has(top.id)) groups.set(top.id, []);
      groups.get(top.id).push(m.id);
    }
    const lines = []; let shown = 0, hidden = 0;
    for (const rid of [...groups.keys()].sort((x, y) => rolePos(y) - rolePos(x))) {
      const list = groups.get(rid), room = Math.max(0, MAX_SHOW - shown), take = list.slice(0, room);
      hidden += list.length - take.length;
      if (!take.length) continue;
      shown += take.length;
      lines.push(`**<@&${rid}>** — \`${list.length}\`\n${take.map((x) => `<@${x}>`).join(' ')}`);
    }
    if (hidden) lines.push(`-# +${hidden} آخرين ما انعرضوا`);
    const mentionIds = away.map((m) => m.id);
    const withBtn = (disabled) => [row(new ButtonBuilder().setCustomId(`rms:ping:${msg.author.id}`).setLabel(':ic-bell: منشن للجميع').setStyle(ButtonStyle.Danger).setDisabled(disabled))];
    const build = (disabled) => payload(card({
      color: COLOR.warn, title: ':ic-mic: الإداريين خارج الفويس', head: `**${away.length}** إداري ما هم بأي روم صوتي`,
      lines, footer: `${inVoice} بالفويس • ${staff.length} إجمالي الإداريين`, rows: withBtn(disabled),
    }));
    const sent = await say(msg, 'rooms', build(false));
    if (!sent) return;
    const col = sent.createMessageComponentCollector({ time: 120000 });
    col.on('collect', async (i) => {
      try {
        if (!i.customId.startsWith('rms:ping:')) return;
        if (i.user.id !== msg.author.id) return void (await i.reply({ content: ':ic-cross: هذا الزر لصاحب الأمر فقط.', flags: 64 }));
        // نعيد الفحص وقت الضغط: ننادي فقط اللي لسا مو بالفويس
        const still = mentionIds.filter((id) => { const mm = g.members.cache.get(id); return mm && !mm.voice?.channelId; });
        if (!still.length) return void (await i.reply({ content: ':ic-check: كلهم دخلوا الفويس.', flags: 64 }));
        await i.update(build(true));
        for (let n = 0; n < still.length; n += 60) {
          const part = still.slice(n, n + 60);
          await msg.channel.send({ content: `${n ? '' : ':ic-bell: **نداء للإداريين — ادخلوا رومات صوتية**\n'}${part.map((x) => `<@${x}>`).join(' ')}`, allowedMentions: { users: part } }).catch(() => {});
        }
      } catch (e) { log('rooms-ping', e.message); }
    });
    col.on('end', () => { sent.edit(build(true)).catch(() => {}); });
  };

  /* ═════════════ لوحة «تعيين رتب» (زر داخل !cmd rooms) ═════════════ */
  function rolesPanel(g, note) {
    const c = cfgOf(g.id, 'rooms');
    c.rmRoles = (c.rmRoles || []).filter((id) => g.roles.cache.has(id));
    const list = c.rmRoles;
    const rows = [row(new RoleSelectMenuBuilder().setCustomId('rms:add').setPlaceholder('أضف رتب الإداريين (تنضاف للقائمة)...').setMinValues(1).setMaxValues(25))];
    if (list.length) {
      rows.push(row(new StringSelectMenuBuilder().setCustomId('rms:del').setPlaceholder('احذف رتب من القائمة...').setMinValues(1)
        .setMaxValues(Math.min(25, list.length)).addOptions(list.slice(0, 25).map((id) => ({ label: g.roles.cache.get(id).name.slice(0, 100), value: id })))));
    }
    rows.push(row(new ButtonBuilder().setCustomId('rms:clr').setLabel(':ic-trash: مسح الكل').setStyle(ButtonStyle.Danger).setDisabled(!list.length)));
    return payload(card({
      color: COLOR.main, title: ':ic-tag: رتب الإداريين (!rooms)', head: list.length ? `**${list.length}** / ${MAX_ROLES} رتبة معيّنة` : ':ic-warn: ما عيّنت رتب — الأمر !rooms ما يشتغل لين تعيّن',
      lines: [...(note ? [note, ''] : []), ...(list.length ? list.map((id) => `<@&${id}>`) : []), '', `-# اختر رتب الإداريين اللي تبي !rooms يتابعهم • الحد ${MAX_ROLES} رتبة (كل اختيار حتى 25 ويتراكم)`],
      rows,
    }));
  }
  client.on(Events.InteractionCreate, async (i) => {
    try {
      if (!i.guild || !i.customId?.startsWith('rms:')) return;
      const id = i.customId;
      if (id.startsWith('rms:ping:')) return;                  // يعالجه collector الأمر نفسه
      const g = i.guild;
      if (!(isAdmin(i.member) || trust.is(g, i.user.id))) return void (await i.reply({ content: ':ic-noentry: لصاحب السيرفر والموثوقين والأدمن فقط.', flags: 64 }));
      const c = cfgOf(g.id, 'rooms');
      c.rmRoles ||= [];
      if (id === 'rms:roles') return void (await i.reply({ ...rolesPanel(g), flags: 64 | V2 }));
      let note = '';
      if (id === 'rms:add') {
        let added = 0, capped = false, skipped = 0;
        for (const rid of i.values) {
          const r = g.roles.cache.get(rid);
          if (!r || r.id === g.id || r.managed) { skipped++; continue; }
          if (c.rmRoles.includes(rid)) continue;
          if (c.rmRoles.length >= MAX_ROLES) { capped = true; break; }
          c.rmRoles.push(rid); added++;
        }
        note = `:ic-check: انضاف \`${added}\`${capped ? ` • وصلت الحد (${MAX_ROLES})` : ''}${skipped ? ` • تجاهلت \`${skipped}\` (رتبة بوت/everyone)` : ''}`;
      } else if (id === 'rms:del') {
        c.rmRoles = c.rmRoles.filter((x) => !i.values.includes(x));
        note = `:ic-trash: انحذف \`${i.values.length}\` من القائمة.`;
      } else if (id === 'rms:clr') {
        c.rmRoles = [];
        note = ':ic-trash: تم مسح كل الرتب.';
      } else return;
      saveCmd();
      await i.update(rolesPanel(g, note));
    } catch (e) { log('rooms-ui', e.message); }
  });

  return {};
};
