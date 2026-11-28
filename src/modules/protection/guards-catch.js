'use strict';
/* ═════════════ حماية المخترقين (Catch) ═════════════
 * روم (أو أكثر) مفتوح للجميع: أي رسالة فيه — ولو نقطة — من غير موثوق = حساب مخترق/بوت مزعج → عقوبة فورية.
 * خطوات التنفيذ: حذف الرسالة → (تايم اوت أولاً) → DM للشخص → العقوبة (+ مسح رسائله الأخيرة) → حفظ بصمة صورة النصب
 *                → لوق مع نسخة من الرسالة والصور → تحديث رسالة التحذير وزر «المحظورين» فوراً.
 * الإعدادات داخل core.cfg.catch: channels • dm • timeoutFirst • forward • learn • warnMsg • recent • randname
 */
const {
  Events, MessageFlags, AttachmentBuilder, ChannelType, PermissionFlagsBits: P, ContainerBuilder, TextDisplayBuilder, SeparatorBuilder,
  SeparatorSpacingSize, ActionRowBuilder, ButtonBuilder, ButtonStyle,
} = require('discord.js');

const NAMES = ['pls-dont-chat-here', 'free-nitro', 'giveaway', 'general-2', 'chat-here', 'airdrop', 'support-ticket', 'announcements-2', 'free-robux', 'staff-apply'];
const V2 = MessageFlags.IsComponentsV2;
const T = (t) => new TextDisplayBuilder().setContent(t);
const SEP = (d = true) => new SeparatorBuilder().setDivider(d).setSpacing(SeparatorSpacingSize.Small);

module.exports = function initCatch({ client, core, ctx }) {
  const { cfgOf, save, writeLog, isAllowed, isExempt } = core;
  const { log, enqueue, fetchBuf, dhashes, isOverloaded, get, save: saveMain, silentLeaves } = ctx;
  const sleep = core.sleep;
  const busy = new Set();

  const cfgC = (gid) => { const P0 = cfgOf(gid), d = P0.cfg.catch; d.channels = Array.isArray(d.channels) ? d.channels : []; d.msgs ||= {}; d.count = Number(d.count) || 0; return { P0, d }; };
  const isTrap = (d, ch) => d.channels.includes(ch.id) || (ch.isThread?.() && d.channels.includes(ch.parentId));

  /* ══ رسالة التحذير (V2) + زر «المحظورين» — تتحدّث فوراً مع كل صيد ══ */
  const warnBox = (d) => {
    const box = new ContainerBuilder().setAccentColor(0xe74c3c)
      .addTextDisplayComponents(T('## انتبه ❗'))
      .addSeparatorComponents(SEP())
      .addTextDisplayComponents(T([
        'هذا الروم مخصص لصيد **الحسابات المخترقة** و**البوتات غير المرغوب فيها** داخل السيرفر.',
        '',
        '**أي رسالة تُرسَل هنا — حتى لو نقطة — تُعاقَب فوراً.**',
      ].join('\n')))
      .addSeparatorComponents(SEP(false))
      .addActionRowComponents(new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('ct:stats').setLabel(`المحظورين  •  ${d.count}`).setStyle(ButtonStyle.Danger),
      ))
      .addTextDisplayComponents(T('-# Hacker Protection • fyora studio'));
    return { components: [box], flags: V2, allowedMentions: { parse: [] } };
  };

  /* تحديث الرسالة: تنفيذ فوري، وإذا جاءت طلبات أثناء التنفيذ تُدمج بتحديث واحد أخير (آخر رقم دائماً) */
  const editing = new Map(); // channelId → { running, again }
  async function refreshWarning(ch, d) {
    if (!d.warnMsg || !ch?.isTextBased?.()) return;
    const st = editing.get(ch.id) || { running: false, again: false };
    editing.set(ch.id, st);
    if (st.running) { st.again = true; return; }
    st.running = true;
    try {
      do {
        st.again = false;
        const mid = d.msgs[ch.id];
        let done = false;
        if (mid) {
          const m = await ch.messages.fetch(mid).catch(() => null);
          if (m && m.author.id === client.user.id) { await m.edit(warnBox(d)); done = true; }
        }
        if (!done) { const m = await ch.send(warnBox(d)); d.msgs[ch.id] = m.id; save(); }
      } while (st.again);
    } catch (e) { log('catch-warn', e.message); }
    finally { st.running = false; if (editing.size > 100) editing.clear(); }
  }

  /* ══ روم اللوق: إذا ما فيه روم مُعيَّن لهذه الحماية يُنشأ تلقائياً داخل كاتيجوري اللوقات ══ */
  async function ensureLog(guild) {
    const key = core.DEFS.catch.log, c = get(guild.id), t = core.GROUP_LOGS[key];
    try {
      const cur = c.logs.ch[key] && (guild.channels.cache.get(c.logs.ch[key]) || await guild.channels.fetch(c.logs.ch[key]).catch(() => null));
      if (cur) { if (!c.logs.on[key]) { c.logs.on[key] = true; saveMain(); } return cur; }
      const me = guild.members.me;
      if (!me?.permissions.has(P.ManageChannels)) return null;
      const overwrites = [
        { id: guild.id, deny: [P.ViewChannel] },
        { id: me.id, allow: [P.ViewChannel, P.SendMessages, P.EmbedLinks, P.AttachFiles, P.ReadMessageHistory] },
      ];
      let cat = c.logs.category && guild.channels.cache.get(c.logs.category);
      if (cat && cat.type !== ChannelType.GuildCategory) cat = null;
      ctx.setupBusy?.add(guild.id);
      try {
        if (!cat) { cat = await guild.channels.create({ name: ':ic-clipboard: LOGS', type: ChannelType.GuildCategory, permissionOverwrites: overwrites, reason: 'Hacker Protection log' }); c.logs.category = cat.id; }
        const ch = await guild.channels.create({ name: t.name, type: ChannelType.GuildText, parent: cat.id, permissionOverwrites: overwrites, reason: 'Hacker Protection log' });
        c.logs.ch[key] = ch.id; c.logs.on[key] = true; saveMain();
        return ch;
      } finally { setTimeout(() => ctx.setupBusy?.delete(guild.id), 5000); }
    } catch (e) { log('catch-ensurelog', e.message); return null; }
  }

  /* ── إنشاء روم جديد لحماية المخترقين ── */
  async function createTrap(guild, name) {
    const ch = await guild.channels.create({
      name: name || NAMES[Math.floor(Math.random() * NAMES.length)], type: ChannelType.GuildText, position: 0,
      topic: 'Security channel — do NOT write here',
      permissionOverwrites: [
        { id: guild.roles.everyone.id, allow: [P.ViewChannel, P.SendMessages, P.AttachFiles, P.EmbedLinks] },
        { id: client.user.id, allow: [P.ViewChannel, P.SendMessages, P.ManageMessages, P.EmbedLinks, P.ReadMessageHistory] },
      ],
      reason: 'Hacker Protection channel',
    });
    const { d } = cfgC(guild.id);
    d.channels = [...new Set([...d.channels, ch.id])]; save();
    await ensureLog(guild);
    await refreshWarning(ch, d);
    return ch;
  }

  /* ── العقوبة ── */
  async function act(guild, userId, d, P0, reason) {
    const secs = d.recent ? 900 : 3600; // مسح رسائله: آخر 15 دقيقة أو ساعة
    if (d.action === 'alert') return 'alert';
    try {
      if (d.action === 'timeout') {
        const m = guild.members.cache.get(userId) || await guild.members.fetch(userId).catch(() => null);
        if (!m) return 'not in server';
        return await ctx.doAction(m, 'timeout', { reason, minutes: P0.timeoutMin });
      }
      if (d.action === 'kick') {
        const m = guild.members.cache.get(userId) || await guild.members.fetch(userId).catch(() => null);
        if (!m) return 'not in server';
        silentLeaves?.add(userId);
        await m.kick(reason);
        return 'ok';
      }
      silentLeaves?.add(userId);
      await guild.members.ban(userId, { deleteMessageSeconds: secs, reason });
      if (d.action === 'softban') { await sleep(300); await guild.members.unban(userId, reason).catch(() => {}); }
      return 'ok';
    } catch (e) {
      silentLeaves?.delete(userId);
      return /permission|hierarchy|Missing/i.test(e.message || '') ? 'noperm' : String(e.message || 'error').slice(0, 80);
    }
  }

  /* ── حفظ بصمة صورة النصب (يُغذّي قاعدة «النصب» في AutoMod) ── */
  async function learn(guild, buf) {
    try {
      if (!buf) return 0;
      const hs = await dhashes(buf), mod = get(guild.id).mod;
      const have = new Set(mod.scamHashes);
      for (const h of hs) have.add(String(h));
      mod.scamHashes = [...have].slice(-100); saveMain();
      return hs.length / 2;
    } catch (e) { log('catch-learn', e.message); return 0; }
  }

  async function onTrap(msg, d, P0) {
    const g = msg.guild, uid = msg.author.id;
    const trusted = isAllowed(g, uid);
    const imgs = [...msg.attachments.values()].filter((a) => a.contentType?.startsWith('image/') && a.size <= 6 * 1048576).slice(0, 3);
    const text = (msg.content || '').slice(0, 900);

    // نسخ الصور قبل الحذف (روابط ديسكورد تموت بعد حذف الرسالة)
    const bufP = d.forward || d.learn ? Promise.all(imgs.map((a) => fetchBuf(a.url, 6000).catch(() => null))) : Promise.resolve([]);
    msg.delete().catch(() => {});

    if (trusted || await isExempt(g, 'catch', uid, [msg.channelId])) {
      return void await writeLog(g, 'catch', msg.author, [
        `:ic-warn: **${trusted ? 'موثوق/مالك' : 'مستثنى'}** كتب في روم حماية المخترقين <#${msg.channelId}> — لم أعاقبه.`,
      ], 0xf1c40f).catch(() => {});
    }

    if (busy.has(uid)) return; busy.add(uid); setTimeout(() => busy.delete(uid), 30000);

    const reason = `Hacker Protection: ${core.ACTS[d.action]}`;
    const member = msg.member || g.members.cache.get(uid);

    // 1) تايم اوت فوري أولاً حتى ما يكمل نشر السبام قبل الباند
    if (d.timeoutFirst && d.action !== 'alert' && d.action !== 'timeout' && member?.moderatable) await member.timeout(3600000, reason).catch(() => {});

    // 2) DM للشخص (بحد أقصى ثانيتين حتى ما نتأخر بالعقوبة) — البوتات ما تستقبل DM
    if (d.dm && !msg.author.bot) {
      const dm = new ContainerBuilder().setAccentColor(0xe74c3c)
        .addTextDisplayComponents(T('## ⛔ تم اتخاذ إجراء ضدك'))
        .addSeparatorComponents(SEP())
        .addTextDisplayComponents(T([
          `كتبت في روم حماية المخترقين في **${g.name}**، وهذا يدل أن حسابك مخترق أو يرسل رسائل نصب.`,
          `**الإجراء:** ${core.ACTS[d.action]}`,
          '',
          'غيّر كلمة السر وفعّل التحقق بخطوتين، وتأكد أنك ما ضغطت روابط مشبوهة.',
        ].join('\n')));
      await Promise.race([msg.author.send({ components: [dm], flags: V2 }).catch(() => {}), sleep(2000)]);
    }

    // 3) العقوبة
    const res = await act(g, uid, d, P0, reason);
    if (res === 'ok' || res === 'alert') { d.count++; save(); }

    // 4) تحديث رسالة التحذير وزر «المحظورين» فوراً (قبل أي شي بطيء)
    const warnCh = msg.channel.isThread?.() ? msg.channel.parent : msg.channel;
    const refreshed = (res === 'ok' || res === 'alert') ? refreshWarning(warnCh, d) : Promise.resolve();

    // 5) بصمة صورة النصب + لوق بنسخة الرسالة
    const bufs = (await bufP).filter(Boolean);
    let learned = 0;
    if (d.learn && bufs.length && !isOverloaded()) for (const b of bufs) learned += await enqueue(() => learn(g, b)).catch(() => 0);
    const files = d.forward ? bufs.map((b, i) => new AttachmentBuilder(b, { name: `catch-${i + 1}.png` })) : [];
    await ensureLog(g);
    await writeLog(g, 'catch', msg.author, [
      `:ic-pin: **Channel** — <#${msg.channelId}>`,
      `:ic-gear: **Action** — \`${core.ACTS[d.action]}\``,
      `:ic-check: **Result** — ${core.statusText(res)}`,
      ...(text ? [`:ic-memo: **Message**\n>>> ${text.replace(/`/g, "'")}`] : [`:ic-memo: **Message** — \`(no text)\``]),
      ...(imgs.length ? [`:ic-image: **Images** — \`${imgs.length}\`${learned ? ` • بصمة محفوظة بقاعدة النصب: \`${learned}\`` : ''}`] : []),
      `:ic-trend: **Total caught** — \`${d.count}\``,
    ], 0xe74c3c, files).catch((e) => log('catch-log', e.message));
    await refreshed;
  }

  client.on(Events.MessageCreate, async (msg) => {
    try {
      if (!msg.guild || msg.author.system || msg.webhookId || msg.author.id === client.user.id) return;
      const { P0, d } = cfgC(msg.guild.id);
      if (!d.on || !d.channels.length || !isTrap(d, msg.channel)) return; // مستقلة عن مفتاح «حماية السيرفر» العام
      await onTrap(msg, d, P0); // يشمل البوتات غير الموثوقة (الموثوق/المالك يُستثنى داخل onTrap)
    } catch (e) { log('catch', e.message); }
  });

  /* ── زر «المحظورين»: يعرض الإجمالي (للجميع، مخفي) ── */
  client.on(Events.InteractionCreate, async (i) => {
    try {
      if (!i.isButton() || i.customId !== 'ct:stats' || !i.guild) return;
      const { d } = cfgC(i.guild.id);
      await i.reply({ content: `🚫 إجمالي الحسابات المحظورة: **${d.count}**`, flags: MessageFlags.Ephemeral });
    } catch (e) { log('catch-btn', e.message); }
  });

  /* ── حذف الروم من الإعدادات إذا انحذف ── */
  client.on(Events.ChannelDelete, (ch) => {
    try {
      if (!ch.guild) return;
      const { d } = cfgC(ch.guild.id);
      if (d.channels.includes(ch.id)) { d.channels = d.channels.filter((x) => x !== ch.id); delete d.msgs[ch.id]; save(); }
    } catch (e) { log('catch-chdel', e.message); }
  });

  /* ── تغيير اسم الروم يومياً (يخدع بوتات النصب اللي تتجنب أسماء معينة) ── */
  setInterval(async () => {
    for (const g of client.guilds.cache.values()) {
      try {
        const { P0, d } = cfgC(g.id);
        if (!d.on || !d.randname) continue;
        for (const id of d.channels) { const ch = g.channels.cache.get(id); if (ch?.manageable) await ch.setName(NAMES[Math.floor(Math.random() * NAMES.length)], 'Hacker Protection daily rename').catch(() => {}); }
      } catch (e) { log('catch-rename', e.message); }
    }
  }, 24 * 3600 * 1000).unref?.();

  core.catcher = { createTrap, ensureLog, refreshWarning, NAMES };
};
