'use strict';
/* ═════════════ سجلات العقوبات (punishlogs.js) ═════════════
 *  لكل عقوبة أمر سجل خاص فيها، كلها بقسم «سجلات العقوبات» بلوحة !cmd:
 *  !warnlog !mutelog !vmutelog !deaflog !timeoutlog !kicklog !banlog !tempbanlog !softbanlog !prisonlog !downlog
 *  - مع عضو (منشن / آيدي / رد): سجل هذي العقوبة لهذا العضو
 *  - بدون عضو: آخر هذي العقوبة بالسيرفر كله (كل الأعضاء)
 *  - صفحات بأزرار • المصدر نفس بيانات !history (tools.js) فيشمل العقوبات المنفّذة بالبوت
 *  - الصلاحيات والاختصارات والقنوات من !cmd مثل باقي الأوامر
 */
const { ActionRowBuilder, ButtonBuilder, ButtonStyle, PermissionFlagsBits: P } = require('discord.js');

module.exports = function initPunishLogs(a) {
  const { client, log, DEFS, RUN, card, payload, say, failR, refUser, idsFrom, COLOR, ts, getHist } = a;
  const row = (...c) => new ActionRowBuilder().addComponents(...c);
  const PER = 6;

  // type = نوع العقوبة بسجل tools.js • key = اسم الأمر • name = الاسم بالعربي
  const TYPES = [
    { type: 'warn', key: 'warnlog', name: 'التحذيرات', ic: 'warn', one: 'تحذير' },
    { type: 'mute', key: 'mutelog', name: 'الميوت الكتابي', ic: 'noentry', one: 'ميوت كتابي' },
    { type: 'vmute', key: 'vmutelog', name: 'الميوت الصوتي', ic: 'micoff', one: 'ميوت صوتي' },
    { type: 'vdeaf', key: 'deaflog', name: 'الدفن الصوتي', ic: 'eye', one: 'دفن صوتي' },
    { type: 'timeout', key: 'timeoutlog', name: 'التايم اوت', ic: 'hourglass', one: 'تايم اوت' },
    { type: 'kick', key: 'kicklog', name: 'الطرد', ic: 'kick', one: 'طرد' },
    { type: 'ban', key: 'banlog', name: 'الباند', ic: 'hammer', one: 'باند' },
    { type: 'tempban', key: 'tempbanlog', name: 'الباند المؤقت', ic: 'hammer', one: 'باند مؤقت' },
    { type: 'softban', key: 'softbanlog', name: 'السوفت باند', ic: 'hammer', one: 'سوفت باند' },
    { type: 'prison', key: 'prisonlog', name: 'السجن', ic: 'prison', one: 'سجن' },
    { type: 'down', key: 'downlog', name: 'سحب الصلاحيات', ic: 'lock', one: 'سحب صلاحيات' },
  ];

  const human = (ms) => {
    const s = Math.round(ms / 1000), d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
    return [d && `${d} يوم`, h && `${h} ساعة`, m && `${m} دقيقة`, (!d && !h && !m && x) && `${x} ثانية`].filter(Boolean).join(' و ') || '1 ثانية';
  };

  /* ───────────── التعريفات ───────────── */
  for (const T of TYPES) {
    DEFS[T.key] = {
      cat: 'punishlogs', icon: T.ic, title: `سجل ${T.name}`,
      desc: `يعرض سجل ${T.name}: مع عضو (منشن/آيدي/رد) يطلع سجله هو، وبدون عضو يطلع آخر ${T.name} بالسيرفر كله — مع السبب والمدة والمسؤول والتاريخ، بصفحات.`,
      usage: `!${T.key} [@عضو | آيدي | رد على رسالته]`, perm: P.ModerateMembers, permName: 'Timeout Members', cd: 3,
    };
  }

  /* ───────────── العرض ───────────── */
  function collect(gid, T, uid) {
    const h = getHist(gid) || {}, out = [];
    for (const [id, list] of Object.entries(h)) {
      if (uid && id !== uid) continue;
      for (const e of list) if (e.y === T.type) out.push({ ...e, u: id });
    }
    return out.sort((x, y) => y.t - x.t).slice(0, 300);
  }
  function box(T, list, page, user, gname, withRows, owner) {
    const pages = Math.max(1, Math.ceil(list.length / PER));
    page = Math.min(Math.max(page, 0), pages - 1);
    const lines = [`**الإجمالي:** \`${list.length}\``];
    const slice = list.slice(page * PER, page * PER + PER);
    if (!slice.length) lines.push(user ? ':ic-check: ما في سجل لهذا العضو بهذي العقوبة.' : ':ic-check: ما في سجل بهذي العقوبة.');
    else lines.push('');
    slice.forEach((e, i) => {
      const n = list.length - (page * PER + i);
      lines.push(`**#${n}** ${user ? '' : `<@${e.u}> • `}${ts(e.t, 'R')}${e.d ? ` • ${human(e.d)}` : ''}\n-# السبب: ${e.r || 'بدون سبب'} • بواسطة <@${e.by}> • ${ts(e.t)}`);
    });
    const rows = [];
    if (withRows && pages > 1) {
      rows.push(row(
        new ButtonBuilder().setCustomId(`plg:prev:${owner}`).setStyle(ButtonStyle.Secondary).setLabel(':ic-right: السابق').setDisabled(page === 0),
        new ButtonBuilder().setCustomId(`plg:next:${owner}`).setStyle(ButtonStyle.Secondary).setLabel(':ic-left: التالي').setDisabled(page >= pages - 1),
      ));
    }
    return {
      page,
      box: card({
        color: list.length ? COLOR.warn : COLOR.ok, title: `:ic-${T.ic}: سجل ${T.name}`,
        head: user ? `<@${user.id}> • \`${user.id}\`` : `**${gname}** • كل الأعضاء`,
        thumb: user?.displayAvatarURL({ extension: 'png', size: 128 }), lines, rows,
        footer: pages > 1 ? `صفحة ${page + 1} / ${pages}` : undefined,
      }),
    };
  }

  for (const T of TYPES) {
    RUN[T.key] = async (msg, args) => {
      const g = msg.guild;
      const id = idsFrom(args)[0] || (await refUser(msg))?.id || null;
      let user = null;
      if (id) { user = await client.users.fetch(id).catch(() => null); if (!user) return void (await failR(msg, ':ic-cross: ما لقيت العضو.')); }
      const list = collect(g.id, T, user?.id);
      let page = 0;
      const sent = await say(msg, T.key, payload(box(T, list, page, user, g.name, true, msg.author.id).box));
      if (!sent || list.length <= PER) return;
      const col = sent.createMessageComponentCollector({ time: 120000 });
      col.on('collect', async (i) => {
        try {
          if (!i.customId.startsWith('plg:')) return;
          if (i.user.id !== msg.author.id) return void (await i.reply({ content: ':ic-cross: هذا السجل لصاحب الأمر فقط.', flags: 64 }));
          page += i.customId.startsWith('plg:next') ? 1 : -1;
          const r = box(T, list, page, user, g.name, true, msg.author.id);
          page = r.page;
          await i.update(payload(r.box));
        } catch (e) { log('punishlog-ui', e.message); }
      });
      col.on('end', () => { sent.edit(payload(box(T, list, page, user, g.name, false, msg.author.id).box)).catch(() => {}); });
    };
  }

  return { TYPES };
};
