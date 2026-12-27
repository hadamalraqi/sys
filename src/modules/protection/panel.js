'use strict';
/* ═════════════ لوحة حماية السيرفر + أمر !protection ═════════════
 * للمالك والموثوقين فقط (نظام trust). الأزرار: pr:*
 */
const {
  Events, MessageFlags, ContainerBuilder, TextDisplayBuilder, SeparatorBuilder, SeparatorSpacingSize, ActionRowBuilder,
  StringSelectMenuBuilder, UserSelectMenuBuilder, RoleSelectMenuBuilder, ChannelSelectMenuBuilder, ButtonBuilder, ButtonStyle, ModalBuilder, TextInputBuilder, TextInputStyle, PermissionFlagsBits: P,
} = require('discord.js');
const VERSION = require('../../../package.json').version;

module.exports = function initPanel({ client, core, ctx }) {
  const { DEFS, KEYS, ACTS, cfgOf, save, DANGEROUS, setMax } = core;
  const { trust, log, setupLogs } = ctx;
  const V2 = MessageFlags.IsComponentsV2, EPH = MessageFlags.Ephemeral;
  const T = (t) => new TextDisplayBuilder().setContent(t);
  const SEP = (d = true) => new SeparatorBuilder().setDivider(d).setSpacing(SeparatorSpacingSize.Small);
  const row = (...c) => new ActionRowBuilder().addComponents(...c);
  const btn = (id, label, style = ButtonStyle.Secondary) => new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style);
  const tog = (id, on) => btn(id, on ? ':ic-noentry: تعطيل' : ':ic-check: تفعيل', on ? ButtonStyle.Danger : ButtonStyle.Success);
  const st = (on) => (on ? ':ic-check:' : ':ic-noentry:');
  const shell = (parts, note) => {
    const box = new ContainerBuilder().setAccentColor(0xe74c3c);
    if (note) box.addTextDisplayComponents(T(note)).addSeparatorComponents(SEP(false));
    for (const p of parts) {
      if (p instanceof ActionRowBuilder) box.addActionRowComponents(p);
      else if (p instanceof SeparatorBuilder) box.addSeparatorComponents(p);
      else box.addTextDisplayComponents(p);
    }
    box.addSeparatorComponents(SEP(false)).addTextDisplayComponents(T(`-# Kfo sys • protection v${VERSION}`));
    return { components: [box], flags: V2, allowedMentions: { parse: [] } };
  };

  const NEED = [[P.ViewAuditLog, 'View Audit Log'], [P.BanMembers, 'Ban Members'], [P.KickMembers, 'Kick Members'], [P.ManageRoles, 'Manage Roles'],
    [P.ManageChannels, 'Manage Channels'], [P.ManageWebhooks, 'Manage Webhooks'], [P.ManageGuild, 'Manage Server'], [P.ModerateMembers, 'Moderate Members']];
  const missing = (g) => { const me = g.members.me; return me?.permissions.has(P.Administrator) ? [] : NEED.filter(([f]) => !me?.permissions.has(f)).map(([, n]) => n); };

  const summary = (P0, k) => {
    const d = P0.cfg[k], def = DEFS[k];
    const num = def.nums ? ` • ${d.limit}/${d.seconds}s` : '';
    return `${st(k === 'catch' ? d.on : P0.enabled && d.on)} **${def.name}** — ${k === 'bots' ? 'باند ثابت' : ACTS[d.action]}${num}`;
  };

  /* ── الرئيسية ── */
  function home(guild, note = '') {
    const P0 = cfgOf(guild.id), miss = missing(guild);
    const parts = [
      T(`## :ic-shield: حماية السيرفر\n${st(P0.enabled)} **الحالة العامة:** ${P0.enabled ? 'مفعّلة' : 'معطّلة (فعّلها من الزر تحت)'}\n${P0.max ? ':ic-lock: **الحماية القصوى مفعّلة** — كل الحمايات على باند • الحد 1 • الإعدادات مقفلة\n' : ''}-# المسموح لهم: مالك السيرفر والموثوقون فقط • أي شخص غيرهم يُعاقَب حسب الإعدادات`),
      SEP(), T(KEYS.map((k) => summary(P0, k)).join('\n')), SEP(false),
      T(`${st(P0.allowBots)} **البوتات المعتمدة لا تُعاقَب** على إنشاء/حذف رومات ورتب (مثل بوتات التذاكر) • تايم اوت: \`${P0.timeoutMin}\` دقيقة`),
    ];
    if (miss.length) parts.push(T(`:ic-warn: **صلاحيات ناقصة للبوت:** ${miss.join(' • ')}\n-# وارفع رتبة البوت فوق رتب الأعضاء حتى تنجح العقوبات.`));
    parts.push(row(new StringSelectMenuBuilder().setCustomId('pr:sel').setPlaceholder('اختر حماية لتعديلها...')
      .addOptions(KEYS.map((k) => ({ label: DEFS[k].name, value: k, description: DEFS[k].desc.replace(/\*\*/g, '').slice(0, 95) })))));
    parts.push(row(tog('pr:master', P0.enabled), btn('pr:logs', ':ic-clipboard: تجهيز لوقات الحماية', ButtonStyle.Primary),
      btn('pr:ab', `${P0.allowBots ? ':ic-check:' : ':ic-noentry:'} البوتات المعتمدة`), btn('pr:tm', ':ic-hourglass: مدة التايم اوت'),
      btn('pr:max', P0.max ? ':ic-lock: إيقاف الحماية القصوى' : ':ic-lock: الحماية القصوى', P0.max ? ButtonStyle.Success : ButtonStyle.Danger)));
    parts.push(row(btn('pg:open', ':ic-shield: الأوفلاين والمتصفح', ButtonStyle.Primary)));
    return shell(parts, note);
  }

  /* ── تأكيد تفعيل الحماية القصوى ── */
  function maxConfirm(guild) {
    const miss = missing(guild);
    return shell([
      T(['## :ic-lock: الحماية القصوى', 'تفعّل **كل** الحمايات دفعة وحدة وتقفلها على أقصى صرامة:',
        '• كل حماية شغالة والعقوبة **باند** (حتى دخول البوتات وتقليد المالك)',
        '• الحد **1**: أول مخالفة من غير موثوق = عقوبة فورية',
        '• التراجع التلقائي شغال بكل الحمايات وكل الخيارات مفعّلة',
        '• البوتات غير الموثوقة تُعاقَب مثل الأعضاء — **وثّق بوتاتك أول** بـ `!trust @بوت` (مثل بوتات التذاكر)',
        '• الإعدادات مقفلة من اللوحة (الاستثناءات فقط تتعدل) — وإذا أوقفتها ترجع إعداداتك السابقة كما كانت',
        ...(miss.length ? ['', `:ic-warn: **صلاحيات ناقصة للبوت:** ${miss.join(' • ')}`] : []),
        '', '**متأكد تبي تفعّلها؟**'].join('\n')),
      SEP(false), row(btn('pr:maxok', ':ic-check: نعم، فعّل القصوى', ButtonStyle.Danger), btn('pr:home', 'تراجع')),
    ]);
  }

  /* ── صفحة حماية واحدة ── */
  function detail(guild, key, note = '') {
    const P0 = cfgOf(guild.id), d = P0.cfg[key], def = DEFS[key];
    const lines = [
      `## :ic-shield: ${def.name}`, def.desc, '',
      ...(P0.max ? [':ic-lock: **الحماية القصوى مفعّلة** — هذه الحماية مقفلة (باند • حد 1 • تراجع تلقائي)، والاستثناءات فقط قابلة للتعديل.', ''] : []),
      `**الحالة:** ${st(d.on)} ${d.on ? 'مفعّلة' : 'معطّلة'}${P0.enabled || key === 'catch' ? '' : '  (الحماية العامة معطّلة)'}`,
      `**العقوبة:** ${key === 'bots' ? 'البوت: باند ثابت • الشخص: ' : ''}${ACTS[d.action]}`,
    ];
    if (def.nums) lines.push(`**الحد:** \`${d.limit}\` خلال \`${d.seconds}\` ثانية`);
    if (key === 'impersonate') lines.push(`**نسبة التشابه:** \`${d.sim}%\``, `**الاسم اللي ينحط للمنتحل:** \`${d.nick}\``);
    if (def.revertLabel) lines.push(`**${def.revertLabel}:** ${st(d.revert)}`);
    for (const [id, label] of def.opts || []) lines.push(`${st(d[id])} ${label}`);
    lines.push(`**الاستثناءات:** أشخاص \`${d.ex.users.length}\` • رتب \`${d.ex.roles.length}\`${core.CH_KEYS.includes(key) ? ` • رومات \`${d.ex.channels.length}\`` : ''}`);
    if (key === 'catch') lines.push(`**الرومات:** ${d.channels.length ? d.channels.map((c) => `<#${c}>`).join(' ') : 'لا شيء — أضف روماً أو أنشئ واحداً'} • **المحظورين:** \`${d.count || 0}\``);
    if (key === 'webhookMsg') lines.push(`**ويب هوك مسموحة:** ${P0.webhookAllow.length ? P0.webhookAllow.map((x) => `\`${x}\``).join(' ') : 'لا شيء'}`);
    if (key === 'danger') lines.push(`**الصلاحيات الخطيرة:** \`${core.dangerNames({ has: (f) => DANGEROUS.includes(f) }).join(', ')}\``);
    const parts = [T(lines.join('\n')), SEP(false),
      row(new StringSelectMenuBuilder().setCustomId(`pr:a:${key}`).setPlaceholder('اختر العقوبة...')
        .addOptions(def.acts.map((a) => ({ label: ACTS[a], value: a, default: d.action === a }))))];
    const b = [tog(`pr:t:${key}`, d.on)];
    if (def.nums || def.numsOnly) b.push(btn(`pr:n:${key}`, ':ic-gear: تعديل الأرقام', ButtonStyle.Primary));
    if (def.revertLabel) b.push(btn(`pr:rv:${key}`, `${d.revert ? ':ic-noentry: إيقاف' : ':ic-check: تفعيل'} التراجع التلقائي`));
    b.push(btn(`pr:ex:${key}`, ':ic-users: الاستثناءات', ButtonStyle.Primary));
    if (key === 'impersonate') b.push(btn('pr:nk:impersonate', ':ic-pencil: اسم العقوبة', ButtonStyle.Primary));
    if (key === 'catch') b.push(btn('pr:hp:catch', ':ic-pin: رومات الحماية', ButtonStyle.Primary));
    if (key === 'webhookMsg') b.push(btn('pr:wl', ':ic-link: الويب هوك المسموحة', ButtonStyle.Primary));
    parts.push(row(...b.slice(0, 5)));
    for (let n = 0; n < (def.opts?.length || 0); n += 5) parts.push(row(...def.opts.slice(n, n + 5).map(([id, label]) => btn(`pr:o:${key}:${id}`, `${d[id] ? ':ic-check:' : ':ic-noentry:'} ${label.split(' (')[0]}`.slice(0, 80)))));
    parts.push(row(btn('pr:home', ':ic-left: رجوع')));
    return shell(parts, note);
  }

  /* ── استثناءات حماية واحدة: أشخاص • رتب • رومات (القوائم تستبدل الحالي، وتحديث فوري بنفس الرسالة) ── */
  function exPanel(guild, key, note = '') {
    const d = cfgOf(guild.id).cfg[key], def = DEFS[key], ex = d.ex, hasCh = core.CH_KEYS.includes(key);
    const roles = ex.roles.filter((r) => guild.roles.cache.has(r)), chans = ex.channels.filter((c) => guild.channels.cache.has(c));
    const lines = [
      `## :ic-users: استثناءات: ${def.name}`,
      'المستثنى ما تنطبق عليه هذه الحماية فقط (باقي الحمايات تبقى شغالة عليه).',
      '',
      `**الأشخاص:** ${ex.users.length ? ex.users.map((u) => `<@${u}>`).join(' ') : 'لا أحد'}`,
      `**الرتب:** ${roles.length ? roles.map((r) => `<@&${r}>`).join(' ') : 'لا شيء'}`,
      ...(hasCh ? [`**الرومات/الكاتيجوري:** ${chans.length ? chans.map((c) => `<#${c}>`).join(' ') : 'لا شيء'}`] : []),
      '-# اختيارك من القوائم يستبدل القائمة الحالية، وإلغاء كل الاختيارات يفرّغها.' + (hasCh ? '' : ' • الرومات غير مطلوبة لهذه الحماية لأنها ما ترتبط بروم.'),
    ];
    const us = new UserSelectMenuBuilder().setCustomId(`pr:xu:${key}`).setPlaceholder('أشخاص مستثنون').setMinValues(0).setMaxValues(25);
    if (ex.users.length) us.setDefaultUsers(ex.users.slice(0, 25));
    const rs = new RoleSelectMenuBuilder().setCustomId(`pr:xr:${key}`).setPlaceholder('رتب مستثناة').setMinValues(0).setMaxValues(25);
    if (roles.length) rs.setDefaultRoles(roles.slice(0, 25));
    const parts = [T(lines.join('\n')), SEP(false), row(us), row(rs)];
    if (hasCh) {
      const cs = new ChannelSelectMenuBuilder().setCustomId(`pr:xc:${key}`).setPlaceholder('رومات/كاتيجوري مستثناة').setMinValues(0).setMaxValues(25);
      if (chans.length) cs.setDefaultChannels(chans.slice(0, 25));
      parts.push(row(cs));
    }
    parts.push(row(btn(`pr:d:${key}`, ':ic-left: رجوع'), btn(`pr:exc:${key}`, ':ic-minus: مسح كل الاستثناءات', ButtonStyle.Danger)));
    return shell(parts, note);
  }

  /* ── رومات حماية المخترقين: اختيار روم موجود أو إنشاء روم جديد ── */
  function trapPanel(guild, note = '') {
    const d = cfgOf(guild.id).cfg.catch, chans = (d.channels || []).filter((c) => guild.channels.cache.has(c));
    const cs = new ChannelSelectMenuBuilder().setCustomId('pr:hs:catch').setPlaceholder('اختر الرومات').setMinValues(0).setMaxValues(10).addChannelTypes(0);
    if (chans.length) cs.setDefaultChannels(chans.slice(0, 10));
    return shell([
      T(['## :ic-pin: رومات حماية المخترقين', 'أي عضو غير موثوق (أو بوت غير موثوق) يرسل بهذه الرومات — ولو نقطة — يُعاقَب حسب إعدادات الحماية.',
        '', `**الرومات:** ${chans.length ? chans.map((c) => `<#${c}>`).join(' ') : 'لا شيء'}`, `**المحظورين:** \`${d.count || 0}\``,
        '-# نصيحة: ضع الروم بأعلى القائمة وسمّه اسماً مغرياً (مثل free-nitro) — بوتات النصب تكتب بأول رومات تلقاها. زر الإنشاء يجهّز الروم ورسالة التحذير وروم اللوق تلقائياً.'].join('\n')),
      SEP(false), row(cs),
      row(btn('pr:hpc:catch', ':ic-plus: إنشاء روم جديد', ButtonStyle.Success), btn('pr:hl:catch', ':ic-clipboard: تجهيز روم اللوق'), btn('pr:d:catch', ':ic-left: رجوع'))]);
  }

  /* ── الأمر ── */
  async function openPanel(msg, c) {
    if (!trust.is(msg.guild, msg.author.id)) return void msg.reply(':ic-noentry: حماية السيرفر لصاحب السيرفر والموثوقين فقط.');
    await msg.reply({ ...(c === '!catch' ? detail(msg.guild, 'catch') : home(msg.guild)), allowedMentions: { repliedUser: false } });
  }
  client.on(Events.MessageCreate, async (msg) => {
    try {
      if (!msg.guild || msg.author.bot) return;
      const c = msg.content.trim().toLowerCase();
      if (c !== '!protection' && c !== '!prot' && c !== '!catch') return;
      await openPanel(msg, c);
    } catch (e) { log('prot-cmd', e.message); }
  });
  // أوامر السلاش: /protection و /catch (نفس شرط الثقة)
  const slashSafe = (c) => (msg) => openPanel(msg, c).catch((e) => log('prot-cmd', e.message));
  ctx.slash?.panel('protection', 'لوحة حماية السيرفر (لصاحب السيرفر والموثوقين)', slashSafe('!protection'));
  ctx.slash?.panel('catch', 'حماية المخترقين: روم الصيد (لصاحب السيرفر والموثوقين)', slashSafe('!catch'));

  /* ── التفاعلات ── */
  const num = (i, id, min, max, def) => { const v = parseInt(i.fields.getTextInputValue(id), 10); return Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : def; };
  const field = (id, label, val) => row(new TextInputBuilder().setCustomId(id).setLabel(label).setStyle(TextInputStyle.Short).setValue(String(val)).setMaxLength(5).setRequired(true));
  const upd = (i, payload) => i.update({ components: payload.components, flags: V2 });

  client.on(Events.InteractionCreate, async (i) => {
    try {
      if (!i.guild || !i.customId?.startsWith('pr:')) return;
      if (!trust.is(i.guild, i.user.id)) return void i.reply({ content: ':ic-noentry: حماية السيرفر لصاحب السيرفر والموثوقين فقط.', flags: EPH });
      const [, kind, key, opt] = i.customId.split(':');
      const g = i.guild, P0 = cfgOf(g.id);
      const d = P0.cfg[key], def = DEFS[key];
      // الحماية القصوى تقفل التعديلات (الاستثناءات + مدة التايم اوت + الويب هوك المسموحة تبقى متاحة)
      if (P0.max && ['master', 'ab', 't', 'rv', 'o', 'n', 'a', 'm'].includes(kind) && (i.isButton() || i.isStringSelectMenu() || i.isModalSubmit())) {
        const note = ':ic-lock: مقفل — الحماية القصوى مفعّلة. أوقفها من اللوحة الرئيسية لتعديل الإعدادات.';
        return void await upd(i, def ? detail(g, key, note) : home(g, note));
      }

      if (i.isModalSubmit()) {
        if (kind === 'm' && def) {
          if (def.nums) { d.limit = num(i, 'limit', 1, 50, d.limit); d.seconds = num(i, 'seconds', 5, 3600, d.seconds); }
          if (key === 'impersonate') d.sim = num(i, 'sim', 60, 100, d.sim);
          save(); return void await upd(i, detail(g, key, ':ic-check: تم الحفظ.'));
        }
        if (kind === 'nk') { const d1 = P0.cfg.impersonate; d1.nick = i.fields.getTextInputValue('v').trim().slice(0, 32) || d1.nick; save(); return void await upd(i, detail(g, 'impersonate', ':ic-check: تم الحفظ.')); }
        if (kind === 'tm') { P0.timeoutMin = num(i, 'v', 1, 40320, P0.timeoutMin); save(); return void await upd(i, home(g, ':ic-check: تم الحفظ.')); }
        if (kind === 'wl') {
          const ids = (s) => s.split(/[\s,،]+/).filter((x) => /^\d{17,20}$/.test(x));
          const add = ids(i.fields.getTextInputValue('add')), rem = ids(i.fields.getTextInputValue('rem'));
          P0.webhookAllow = [...new Set([...P0.webhookAllow, ...add])].filter((x) => !rem.includes(x)).slice(0, 50); save();
          return void await upd(i, detail(g, 'webhookMsg', ':ic-check: تم تحديث القائمة.'));
        }
        return;
      }
      if (i.isUserSelectMenu() || i.isRoleSelectMenu() || i.isChannelSelectMenu()) {
        if (kind === 'hs') {
          const d0 = P0.cfg.catch; d0.channels = [...i.values]; save();
          await i.deferUpdate();
          for (const id of d0.channels) { const ch = g.channels.cache.get(id); if (ch) await core.catcher.refreshWarning(ch, d0); }
          await core.catcher.ensureLog(g);
          return void await i.editReply({ components: trapPanel(g, ':ic-check: تم الحفظ وتجهيز رسالة التحذير وروم اللوق.').components, flags: V2 });
        }
        const f = { xu: 'users', xr: 'roles', xc: 'channels' }[kind];
        if (!f || !d?.ex) return;
        d.ex[f] = [...i.values]; save();
        return void await upd(i, exPanel(g, key, ':ic-check: تم حفظ الاستثناءات.'));
      }
      if (i.isStringSelectMenu()) {
        if (kind === 'sel') return void await upd(i, detail(g, i.values[0]));
        if (kind === 'a' && def) { if (def.acts.includes(i.values[0])) d.action = i.values[0]; save(); return void await upd(i, detail(g, key, ':ic-check: تم تغيير العقوبة.')); }
        return;
      }
      if (!i.isButton()) return;
      if (kind === 'home') return void await upd(i, home(g));
      if (kind === 'max') {
        if (P0.max) { setMax(g.id, false); return void await upd(i, home(g, ':ic-noentry: تم إيقاف الحماية القصوى ورجعت إعداداتك السابقة.')); }
        return void await upd(i, maxConfirm(g));
      }
      if (kind === 'maxok') { setMax(g.id, true); return void await upd(i, home(g, ':ic-lock: تم تفعيل الحماية القصوى — كل الحمايات على باند • الحد 1.')); }
      if (kind === 'master') { P0.enabled = !P0.enabled; save(); return void await upd(i, home(g, P0.enabled ? ':ic-check: تم تفعيل حماية السيرفر.' : ':ic-noentry: تم تعطيل حماية السيرفر.')); }
      if (kind === 'ab') { P0.allowBots = !P0.allowBots; save(); return void await upd(i, home(g)); }
      if (kind === 'tm') return void i.showModal(new ModalBuilder().setCustomId('pr:tm').setTitle('مدة التايم اوت').addComponents(field('v', 'المدة بالدقائق (1-40320)', P0.timeoutMin)));
      if (kind === 'logs') {
        await i.deferUpdate();
        let note;
        try { await setupLogs(g); note = ':ic-check: تم تجهيز لوقات الحماية (واللوقات العامة).'; }
        catch (e) { note = e.message === 'perm' ? ':ic-cross: أحتاج صلاحيتي Manage Channels و Manage Roles.' : `:ic-cross: تعذّر التجهيز: ${e.message}`; }
        return void await i.editReply({ components: home(g, note).components, flags: V2 });
      }
      if (kind === 'wl') {
        return void i.showModal(new ModalBuilder().setCustomId('pr:wl').setTitle('الويب هوك المسموحة').addComponents(
          row(new TextInputBuilder().setCustomId('add').setLabel('آيديات ويب هوك للإضافة (سطر لكل آيدي)').setStyle(TextInputStyle.Paragraph).setRequired(false).setMaxLength(1000)),
          row(new TextInputBuilder().setCustomId('rem').setLabel('آيديات ويب هوك للحذف من القائمة').setStyle(TextInputStyle.Paragraph).setRequired(false).setMaxLength(1000))));
      }
      if (!def) return;
      if (kind === 'nk') return void i.showModal(new ModalBuilder().setCustomId('pr:nk').setTitle('اسم المنتحل').addComponents(
        row(new TextInputBuilder().setCustomId('v').setLabel('الاسم ({num} = رقم مميز)').setStyle(TextInputStyle.Short).setValue(String(d.nick)).setMaxLength(32).setRequired(true))));
      if (kind === 'd') return void await upd(i, detail(g, key));
      if (kind === 'hp') return void await upd(i, trapPanel(g));
      if (kind === 'hpc') {
        await i.deferUpdate();
        try { const ch = await core.catcher.createTrap(g); return void await i.editReply({ components: trapPanel(g, `:ic-check: تم إنشاء <#${ch.id}> وتجهيز اللوق.`).components, flags: V2 }); }
        catch (e) { return void await i.editReply({ components: trapPanel(g, ':ic-cross: تعذّر الإنشاء — أحتاج Manage Channels.').components, flags: V2 }); }
      }
      if (kind === 'hl') {
        await i.deferUpdate();
        const ch = await core.catcher.ensureLog(g);
        return void await i.editReply({ components: trapPanel(g, ch ? `:ic-check: روم اللوق: <#${ch.id}>` : ':ic-cross: تعذّر إنشاء روم اللوق — أحتاج Manage Channels.').components, flags: V2 });
      }
      if (kind === 'ex') return void await upd(i, exPanel(g, key));
      if (kind === 'exc') { d.ex.users = []; d.ex.roles = []; d.ex.channels = []; save(); return void await upd(i, exPanel(g, key, ':ic-check: تم مسح الاستثناءات.')); }
      if (kind === 't') { d.on = !d.on; save(); return void await upd(i, detail(g, key)); }
      if (kind === 'rv') { d.revert = !d.revert; save(); return void await upd(i, detail(g, key)); }
      if (kind === 'o') { d[opt] = !d[opt]; save(); return void await upd(i, detail(g, key)); }
      if (kind === 'n') {
        const f = [];
        if (def.nums) f.push(field('limit', 'الحد (عدد المرات 1-50)', d.limit), field('seconds', 'خلال كم ثانية (5-3600)', d.seconds));
        if (key === 'impersonate') f.push(field('sim', 'نسبة التشابه % (60-100)', d.sim));
        return void i.showModal(new ModalBuilder().setCustomId(`pr:m:${key}`).setTitle(def.name.slice(0, 45)).addComponents(...f));
      }
    } catch (e) { log('prot-ui', e.message); }
  });

  return { home, detail, exPanel, missing };
};
