'use strict';
/* ═════════════ رتب التفاعلات + الرياكشن التلقائي (reactions.js) ═════════════
 * 1) رتب التفاعلات (!admin ← رتب التفاعلات): لوحات (أزرار • قائمة منسدلة • رياكشن) تعطي/تسحب رتب
 *    - لكل لوحة: قناة • نوع • نمط الاختيار (رتب متعددة / رتبة واحدة) • رسالة جديدة أو موجودة • رتب (إيموجي + اسم + وصف) • معاينة
 *    - البيانات: guilds.json ← c.rr = { enabled, panels: [...] }
 * 2) الرياكشن التلقائي (!admin ← الرياكشن التلقائي): روم + إيموجيات (من السيرفر أو عادية) تُضاف تلقائياً على كل رسالة جديدة
 *    - البيانات: guilds.json ← c.axr = { enabled, rules: [...] }
 * الأزرار/القوائم/الريأكشن العامة (الأعضاء يضغطونها) customId يبدأ بـ rr:  •  لوحات التحكم تبدأ بـ w:rr: و w:xr:
 */
const {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, ChannelSelectMenuBuilder, RoleSelectMenuBuilder,
  ModalBuilder, TextInputBuilder, TextInputStyle, ChannelType, ContainerBuilder, TextDisplayBuilder, SeparatorBuilder,
  SeparatorSpacingSize, MessageFlags, PermissionFlagsBits: P, Events,
} = require('discord.js');

module.exports = function initReactions({ client, log, get, save, raw }) {
  const EPH = MessageFlags.Ephemeral;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const TXT = [ChannelType.GuildText, ChannelType.GuildAnnouncement];
  const MAX_PANELS = 25, MAX_AX_RULES = 25, MAX_AX_EMOJIS = 5;

  /* ───────── أدوات الواجهة (V2) ───────── */
  const row = (...c) => new ActionRowBuilder().addComponents(...c);
  const T = (t) => new TextDisplayBuilder().setContent(String(t).slice(0, 3500));
  const SEP = (d = true) => new SeparatorBuilder().setDivider(d).setSpacing(SeparatorSpacingSize.Small);
  const BOX = () => new ContainerBuilder().setAccentColor(0xe8642c);
  const V2 = (box) => ({ components: [box], flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } });
  const btn = (id, label, style = ButtonStyle.Secondary, dis = false) => new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style).setDisabled(!!dis);
  const trunc = (s, n) => { s = String(s ?? ''); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
  const newId = (list) => { let id; do id = Math.random().toString(36).slice(2, 6); while (list.some((x) => x.id === id)); return id; };
  const quote = (s, n = 600) => trunc(s, n).split('\n').map((l) => '> ' + l).join('\n');
  const textInput = (id, label, { style = TextInputStyle.Short, max = 100, value, required = true, ph } = {}) => {
    const t = new TextInputBuilder().setCustomId(id).setLabel(label).setStyle(style).setMaxLength(max).setRequired(required);
    if (value) t.setValue(String(value).slice(0, max));
    if (ph) t.setPlaceholder(ph);
    return row(t);
  };

  /* ───────── البيانات ───────── */
  const rrCfg = (c) => { const R = (c.rr ||= {}); R.enabled ??= true; R.panels ||= []; return R; };
  const axCfg = (c) => { const A = (c.axr ||= {}); A.enabled ??= true; A.rules ||= []; return A; };

  /* ───────── الإيموجي ───────── */
  const CUSTOM_RE = /^<(a?):(\w{2,32}):(\d{17,20})>$/;
  const seg = new Intl.Segmenter('en', { granularity: 'grapheme' });
  const isEmojiG = (g) => /\p{Extended_Pictographic}|\p{Regional_Indicator}|^[#*0-9]️?⃣$/u.test(g);
  const nm = (s) => String(s).replace(/️/g, '');
  const ekey = (e) => (e.id ? e.id : nm(e.name));
  const emoStr = (e) => (!e ? '' : e.id ? `<${e.animated ? 'a' : ''}:${e.name}:${e.id}>` : e.name);
  const emoReact = (e) => (e.id ? `${e.name}:${e.id}` : e.name);
  const sameEmoji = (a, b) => ekey(a) === ekey(b);
  // يقرأ إيموجيات من نص: عادي • <:name:id> (يلصقه من أي مكان) • :name: (من إيموجيات السيرفر)
  // الكاش ما يتحدث لحاله بدون intent الإيموجيات، فنجلب من ديسكورد عند أي إيموجي ما لقيناه (إيموجي مرفوع حديثاً)
  const emojiSync = new Map();
  const refreshEmojis = (guild) => guild.emojis.fetch().catch(() => null);
  async function parseEmojis(text, guild) {
    const res = [], bad = [];
    let refreshed = false;
    const lookup = async (fn) => {
      let e = fn();
      if (!e && !refreshed) { refreshed = true; await refreshEmojis(guild); e = fn(); }
      return e;
    };
    for (const p of String(text || '').split(/(<a?:\w{2,32}:\d{17,20}>|:\w{2,32}:)/)) {
      if (!p) continue;
      let m;
      if ((m = CUSTOM_RE.exec(p))) {
        const e = await lookup(() => guild.emojis.cache.get(m[3]) || client.emojis.cache.get(m[3]));
        if (e) res.push({ id: e.id, name: e.name, animated: !!e.animated }); else bad.push(p);
      } else if (/^:\w{2,32}:$/.test(p)) {
        const n = p.slice(1, -1).toLowerCase(), e = await lookup(() => guild.emojis.cache.find((x) => x.name.toLowerCase() === n));
        if (e) res.push({ id: e.id, name: e.name, animated: !!e.animated }); else bad.push(p);
      } else {
        for (const { segment: g } of seg.segment(p)) {
          if (!g.trim() || /^[\s,،;|]+$/.test(g)) continue;
          if (isEmojiG(g)) res.push({ name: g }); else bad.push(g);
        }
      }
    }
    const seen = new Set();
    return { list: res.filter((e) => !seen.has(ekey(e)) && seen.add(ekey(e))), bad };
  }

  // ينتظر العضو يرسل الإيموجي بالشات (بدون ما يكتب :name:) — يرجع { list, bad } أو null عند انتهاء الوقت
  async function askEmoji(i, prompt) {
    await i.update(prompt);
    const ch = i.channel || await i.guild.channels.fetch(i.channelId).catch(() => null);
    const got = await ch?.awaitMessages({ filter: (m) => m.author.id === i.user.id, max: 1, time: 60000 }).catch(() => null);
    const m = got?.first();
    if (!m) return null;
    const res = await parseEmojis(m.content, i.guild);
    m.delete().catch(() => {});
    return res;
  }
  const askView = (title, hint) => V2(BOX().addTextDisplayComponents(T(`## :ic-sparkles: ${title}\n:ic-hourglass: **أرسل الإيموجي الآن بالشات** (خلال 60 ثانية)\n${hint}\n-# ارسله عادي: إيموجي السيرفر أو أي إيموجي عادي — بدون ما تكتب :name:. رسالتك تنحذف تلقائياً.`)));

  /* ───────── الرتب: فحص الأمان ───────── */
  const DANGER = [P.Administrator, P.ManageGuild, P.ManageRoles, P.ManageChannels, P.ManageWebhooks, P.BanMembers, P.KickMembers,
    P.ManageMessages, P.ModerateMembers, P.MentionEveryone, P.ManageNicknames, P.ViewAuditLog, P.ManageGuildExpressions, P.MoveMembers, P.MuteMembers, P.DeafenMembers].filter(Boolean);
  function roleProblem(guild, role) {
    if (!role) return 'الرتبة غير موجودة (انحذفت؟)';
    if (role.id === guild.id) return 'ما تنفع رتبة @everyone';
    if (role.managed) return 'هذي رتبة بوت/تكامل ما تنعطى يدوياً';
    if (DANGER.some((f) => role.permissions.has(f))) return 'هذي رتبة فيها صلاحيات إدارية/خطيرة — ممنوع تنعطى بلوحة تفاعل (أمان السيرفر)';
    const me = guild.members.me;
    if (!me?.permissions.has(P.ManageRoles)) return 'البوت يحتاج صلاحية Manage Roles';
    if (me.roles.highest.comparePositionTo(role) <= 0) return 'رتبة البوت لازم تكون أعلى من هذي الرتبة';
    return null;
  }
  const PN = new Map([[P.ViewChannel, 'View Channel'], [P.SendMessages, 'Send Messages'], [P.ReadMessageHistory, 'Read Message History'], [P.AddReactions, 'Add Reactions'], [P.ManageRoles, 'Manage Roles'], [P.UseExternalEmojis, 'Use External Emojis']]);
  const missingPerms = (guild, chId, flags) => {
    const ch = guild.channels.cache.get(chId); if (!ch) return ['الروم غير موجود'];
    const pm = ch.permissionsFor?.(guild.members.me); if (!pm) return [];
    return flags.filter((f) => !pm.has(f)).map((f) => PN.get(f));
  };

  /* ═══════════════════════════════════════════════════════════
   *  1) رتب التفاعلات — واجهة اللوحة
   * ═══════════════════════════════════════════════════════════ */
  const TN = { buttons: 'أزرار', menu: 'قائمة منسدلة', reactions: 'تفاعلات' };
  const MN = { multi: 'رتب متعددة', single: 'رتبة واحدة' };
  const CN = { primary: 'أزرق', secondary: 'رمادي', success: 'أخضر', danger: 'أحمر' };
  const STY = { primary: ButtonStyle.Primary, secondary: ButtonStyle.Secondary, success: ButtonStyle.Success, danger: ButtonStyle.Danger };
  const maxRoles = (p) => (p.type === 'reactions' ? 20 : 25);
  const findPanel = (c, id) => rrCfg(c).panels.find((x) => x.id === id);

  function missingOf(p) {
    const m = [];
    if (!p.ch) m.push('القناة');
    if (!p.roles.length) m.push('الرتب');
    if (p.msgMode === 'existing' && !p.msgId) m.push('الرسالة');
    if (p.msgMode !== 'existing' && p.type === 'reactions' && !p.content?.trim()) m.push('محتوى الرسالة');
    if (p.type === 'reactions' && p.roles.some((r) => !r.emoji)) m.push('إيموجي الرتب');
    return m;
  }

  function rrHome(c, guild, note = '') {
    const R = rrCfg(c), b = BOX();
    if (note) b.addTextDisplayComponents(T(note)).addSeparatorComponents(SEP(false));
    b.addTextDisplayComponents(T('## :ic-tag: رتب التفاعلات')).addSeparatorComponents(SEP())
      .addTextDisplayComponents(T(`نظام رتب تفاعلية بالأزرار والقوائم والإيموجيات\n-# اللوحات | \`${R.panels.length}/${MAX_PANELS}\``));
    const lines = [`${R.enabled ? ':ic-check:' : ':ic-noentry:'} **النظام** — ${R.enabled ? 'مفعّل' : 'معطّل'}`];
    for (const p of R.panels) lines.push(`${p.pub ? ':ic-check:' : ':ic-hourglass:'} **${trunc(p.name, 30)}** — ${TN[p.type]} • ${MN[p.mode]} • ${p.ch ? `<#${p.ch}>` : 'بدون قناة'} • \`${p.roles.length}\` رتبة${p.pub ? '' : ' (مسودة)'}`);
    if (!R.panels.length) lines.push('لا توجد لوحات بعد — اضغط «إنشاء لوحة».');
    b.addSeparatorComponents(SEP(false)).addTextDisplayComponents(T(lines.join('\n').slice(0, 2500)));
    if (guild && !guild.members.me?.permissions.has(P.ManageRoles)) b.addTextDisplayComponents(T(':ic-warn: **تنبيه:** البوت يحتاج صلاحية **Manage Roles** عشان يعطي الرتب.'));
    b.addActionRowComponents(row(
      btn('w:rr:tog', R.enabled ? ':ic-noentry: تعطيل' : ':ic-check: تفعيل', R.enabled ? ButtonStyle.Danger : ButtonStyle.Success),
      btn('w:rr:new', ':ic-plus: إنشاء لوحة', ButtonStyle.Primary, R.panels.length >= MAX_PANELS)));
    if (R.panels.length) b.addActionRowComponents(row(new StringSelectMenuBuilder().setCustomId('w:rr:pick').setPlaceholder('اختر لوحة لتعديلها أو حذفها')
      .addOptions(R.panels.slice(0, 25).map((p) => ({ label: trunc(p.name, 90), value: p.id, description: `${TN[p.type]} • ${p.roles.length} رتبة • ${p.pub ? 'منشورة' : 'مسودة'}` })))));
    b.addSeparatorComponents(SEP(false)).addTextDisplayComponents(T('**كيف يعمل النظام؟**\n1. أنشئ لوحة جديدة واختر القناة والرتب\n2. اختر نوع التفاعل: أزرار أو قائمة منسدلة أو إيموجي\n3. احفظ اللوحة لتُرسل للقناة ويختار الأعضاء رتبهم'));
    return V2(b);
  }

  const tabsRow = (p, tab) => row(...[['setup', 'الإعداد'], ['msg', 'الرسالة'], ['roles', `الرتب (${p.roles.length})`], ['prev', 'المعاينة']]
    .map(([k, l]) => btn(`w:rr:t:${p.id}:${k}`, l, tab === k ? ButtonStyle.Primary : ButtonStyle.Secondary)));

  function tabSetup(b, p) {
    const ch = new ChannelSelectMenuBuilder().setCustomId(`w:rr:ch:${p.id}`).setPlaceholder('القناة (اللي تنرسل فيها اللوحة)').setChannelTypes(TXT);
    if (p.ch) ch.setDefaultChannels(p.ch);
    b.addTextDisplayComponents(T(`:ic-hash: **القناة:** ${p.ch ? `<#${p.ch}>` : '`لم تُحدد`'}`)).addActionRowComponents(row(ch));
    b.addTextDisplayComponents(T('**نوع التفاعل**')).addActionRowComponents(row(new StringSelectMenuBuilder().setCustomId(`w:rr:type:${p.id}`).setPlaceholder('نوع التفاعل').addOptions([
      { label: ':ic-puzzle: أزرار', value: 'buttons', description: 'أزرار قابلة للنقر', default: p.type === 'buttons' },
      { label: ':ic-scroll: قائمة منسدلة', value: 'menu', description: 'قائمة اختيار', default: p.type === 'menu' },
      { label: ':ic-sparkles: تفاعلات', value: 'reactions', description: 'إيموجي تفاعل (ريأكشن على الرسالة)', default: p.type === 'reactions' },
    ])));
    b.addTextDisplayComponents(T('**نمط الاختيار**')).addActionRowComponents(row(new StringSelectMenuBuilder().setCustomId(`w:rr:mode:${p.id}`).setPlaceholder('نمط الاختيار').addOptions([
      { label: 'رتب متعددة', value: 'multi', description: 'يمكن اختيار عدة رتب من هذه اللوحة', default: p.mode === 'multi' },
      { label: 'رتبة واحدة', value: 'single', description: 'يمكن اختيار رتبة واحدة فقط من هذه اللوحة', default: p.mode === 'single' },
    ])));
    if (p.type === 'buttons') {
      b.addTextDisplayComponents(T('**لون الأزرار**')).addActionRowComponents(row(new StringSelectMenuBuilder().setCustomId(`w:rr:color:${p.id}`).setPlaceholder('لون الأزرار')
        .addOptions(Object.entries(CN).map(([k, l]) => ({ label: l, value: k, default: p.color === k })))));
    } else if (p.type === 'menu') {
      b.addTextDisplayComponents(T(`**نص القائمة:** ${trunc(p.ph, 100)}`)).addActionRowComponents(row(btn(`w:rr:ph:${p.id}`, ':ic-pencil: تعديل نص القائمة')));
    } else b.addTextDisplayComponents(T('-# البوت يضيف إيموجي كل رتبة تحت الرسالة، والعضو يضغط الإيموجي ياخذ الرتبة ويشيله يسحبها. (كل رتبة لازم لها إيموجي)'));
  }
  function tabMsg(b, p) {
    b.addActionRowComponents(row(
      btn(`w:rr:mm:${p.id}:new`, ':ic-sendmail: رسالة جديدة', p.msgMode === 'new' ? ButtonStyle.Primary : ButtonStyle.Secondary),
      btn(`w:rr:mm:${p.id}:existing`, ':ic-inbox: رسالة موجودة', p.msgMode === 'existing' ? ButtonStyle.Primary : ButtonStyle.Secondary)));
    if (p.msgMode === 'new') {
      b.addTextDisplayComponents(T(`**محتوى الرسالة**\n${p.content?.trim() ? quote(p.content) : '> *لم يتم تعيين محتوى* (اختياري للأزرار والقائمة)'}\n-# يرسل البوت رسالة جديدة بهذا المحتوى مع المكونات`))
        .addActionRowComponents(row(btn(`w:rr:cont:${p.id}`, ':ic-pencil: تعديل المحتوى', ButtonStyle.Primary)));
    } else {
      b.addTextDisplayComponents(T(`**الرسالة الموجودة:** ${p.msgId ? `\`${p.msgId}\`${p.ch ? ` في <#${p.ch}>` : ''}` : '`لم تُحدد`'}\n-# ${p.type === 'reactions' ? 'يضيف البوت الإيموجيات على الرسالة (أي رسالة).' : 'لازم تكون رسالة أرسلها البوت نفسه (يضيف عليها الأزرار/القائمة).'}`))
        .addActionRowComponents(row(btn(`w:rr:mid:${p.id}`, ':ic-link: تحديد الرسالة', ButtonStyle.Primary)));
    }
  }
  function tabRoles(b, p) {
    const max = maxRoles(p);
    b.addTextDisplayComponents(T(`**الرتب** — \`${p.roles.length}/${max}\``));
    b.addActionRowComponents(row(btn(`w:rr:ra:${p.id}`, ':ic-plus: إضافة رتبة', ButtonStyle.Primary, p.roles.length >= max)));
    if (!p.roles.length) { b.addTextDisplayComponents(T('لم تتم إضافة أي رتب بعد')); return; }
    b.addTextDisplayComponents(T(p.roles.map((r, i) => `**${i + 1}.** ${emoStr(r.emoji)} <@&${r.r}> — ${trunc(r.label, 40)}${r.desc ? ` • *${trunc(r.desc, 40)}*` : ''}`).join('\n').slice(0, 2500)));
    b.addActionRowComponents(row(new StringSelectMenuBuilder().setCustomId(`w:rr:rp:${p.id}`).setPlaceholder('اختر رتبة لتعديلها أو حذفها')
      .addOptions(p.roles.slice(0, 25).map((r, i) => ({ label: trunc(`${i + 1}. ${r.label}`, 90), value: r.r, ...(r.emoji ? { emoji: r.emoji } : {}) })))));
  }
  // الرسالة اللي تنرسل فعلياً للقناة (disabled = للمعاينة)
  function buildPublic(p, disabled = false) {
    const out = { allowedMentions: { parse: [] }, components: [] };
    if (p.msgMode !== 'existing' && p.content?.trim()) out.content = p.content;
    if (p.type === 'buttons') {
      for (let i = 0; i < p.roles.length; i += 5) {
        out.components.push(row(...p.roles.slice(i, i + 5).map((r) => {
          const bb = new ButtonBuilder().setCustomId(`rr:b:${p.id}:${r.r}`).setStyle(STY[p.color] || ButtonStyle.Primary).setLabel(trunc(r.label, 80)).setDisabled(disabled);
          if (r.emoji) bb.setEmoji(r.emoji);
          return bb;
        })));
      }
    } else if (p.type === 'menu') {
      const sm = new StringSelectMenuBuilder().setCustomId(`rr:m:${p.id}`).setPlaceholder(trunc(p.ph || 'اختر رتبتك...', 150)).setMinValues(0)
        .setMaxValues(p.mode === 'single' ? 1 : Math.min(25, p.roles.length)).setDisabled(disabled)
        .addOptions(p.roles.slice(0, 25).map((r) => ({ label: trunc(r.label, 100), value: r.r, ...(r.desc ? { description: trunc(r.desc, 100) } : {}), ...(r.emoji ? { emoji: r.emoji } : {}) })));
      out.components.push(row(sm));
    }
    return out;
  }
  function tabPrev(b, p) {
    if (!p.roles.length) { b.addTextDisplayComponents(T('-# أضف رتب لعرض المعاينة')); return; }
    b.addTextDisplayComponents(T(p.msgMode === 'existing' ? '-# ستُضاف المكونات على الرسالة الموجودة (محتواها ما يتغير)' : (p.content?.trim() ? p.content.slice(0, 1500) : '-# (بدون محتوى نصي)')));
    if (p.type === 'reactions') b.addTextDisplayComponents(T(p.roles.map((r) => `${emoStr(r.emoji) || ':ic-warn:'} ← <@&${r.r}>`).join('\n').slice(0, 1500)));
    else for (const r of buildPublic(p, true).components) b.addActionRowComponents(r);
    b.addTextDisplayComponents(T(`-# ${TN[p.type]} • ${MN[p.mode]}`));
  }
  function editor(c, p, tab = 'setup', note = '') {
    const b = BOX();
    if (note) b.addTextDisplayComponents(T(note)).addSeparatorComponents(SEP(false));
    b.addTextDisplayComponents(T(`## :ic-tag: ${trunc(p.name, 60)}\n-# ${p.pub ? `منشورة في <#${p.pch}> — [الرسالة](https://discord.com/channels/${p.gid}/${p.pch}/${p.mid})` : 'مسودة — لم تُنشر بعد'}`))
      .addActionRowComponents(tabsRow(p, tab)).addSeparatorComponents(SEP(false));
    ({ setup: tabSetup, msg: tabMsg, roles: tabRoles, prev: tabPrev }[tab] || tabSetup)(b, p);
    const miss = missingOf(p);
    b.addSeparatorComponents(SEP(false));
    if (miss.length) b.addTextDisplayComponents(T(`-# ينقصك: ${miss.join('، ')}`));
    b.addActionRowComponents(row(
      btn(`w:rr:save:${p.id}`, p.pub ? ':ic-check: حفظ وتحديث' : ':ic-check: حفظ اللوحة', ButtonStyle.Success, !!miss.length),
      btn('w:rr:home', ':ic-left: رجوع'),
      btn(`w:rr:delc:${p.id}`, ':ic-trash: حذف', ButtonStyle.Danger)));
    return V2(b);
  }
  function roleAddView(p, note = '') {
    const b = BOX();
    if (note) b.addTextDisplayComponents(T(note)).addSeparatorComponents(SEP(false));
    b.addTextDisplayComponents(T(`## :ic-plus: إضافة رتبة\nاختر الرتبة اللي تبي تضيفها للوحة **${trunc(p.name, 40)}**\n-# رتبة البوت لازم تكون أعلى منها، وما تنفع الرتب الإدارية`))
      .addActionRowComponents(row(new RoleSelectMenuBuilder().setCustomId(`w:rr:rrole:${p.id}`).setPlaceholder('اختر رتبة...')))
      .addActionRowComponents(row(btn(`w:rr:t:${p.id}:roles`, ':ic-left: رجوع')));
    return V2(b);
  }
  function roleItem(p, rid, note = '') {
    const i = p.roles.findIndex((x) => x.r === rid), r = p.roles[i], b = BOX();
    if (note) b.addTextDisplayComponents(T(note)).addSeparatorComponents(SEP(false));
    b.addTextDisplayComponents(T(`## ${emoStr(r.emoji)} ${trunc(r.label, 60)}\n**الرتبة:** <@&${r.r}>\n**الاسم:** ${r.label}\n**الإيموجي:** ${emoStr(r.emoji) || '`بدون`'}\n**الوصف:** ${r.desc || '`بدون`'}\n-# الترتيب ${i + 1} من ${p.roles.length}`))
      .addActionRowComponents(row(
        btn(`w:rr:redit:${p.id}:${r.r}`, ':ic-pencil: تعديل', ButtonStyle.Primary),
        btn(`w:rr:rup:${p.id}:${r.r}`, ':ic-up:', ButtonStyle.Secondary, i === 0),
        btn(`w:rr:rdown:${p.id}:${r.r}`, ':ic-down:', ButtonStyle.Secondary, i === p.roles.length - 1),
        btn(`w:rr:rdel:${p.id}:${r.r}`, ':ic-trash: حذف', ButtonStyle.Danger),
        btn(`w:rr:t:${p.id}:roles`, ':ic-left: رجوع')))
      .addActionRowComponents(row(btn(`w:rr:remoji:${p.id}:${r.r}`, ':ic-sparkles: تعيين الإيموجي (أرسله بالشات)', ButtonStyle.Success)));
    return V2(b);
  }
  function confirmDel(p) {
    const b = BOX().addTextDisplayComponents(T(`## :ic-warn: حذف اللوحة\nتأكيد حذف **${trunc(p.name, 40)}**؟${p.pub ? '\nراح تنحذف/تتنظف رسالة اللوحة المنشورة.' : ''}`))
      .addActionRowComponents(row(btn(`w:rr:delok:${p.id}`, ':ic-trash: نعم، احذف', ButtonStyle.Danger), btn(`w:rr:t:${p.id}:setup`, ':ic-left: إلغاء')));
    return V2(b);
  }

  /* ───────── نشر اللوحة ───────── */
  const fetchMsg = async (guild, chId, mid) => {
    const ch = guild.channels.cache.get(chId) || await guild.channels.fetch(chId).catch(() => null);
    return ch?.isTextBased?.() ? ch.messages.fetch(mid).catch(() => null) : null;
  };
  async function clearBotReactions(msg, keep = new Set()) {
    for (const r of msg.reactions.cache.values()) {
      if (r.me && !keep.has(ekey(r.emoji))) await r.users.remove(client.user.id).catch(() => {});
    }
  }
  async function syncReactions(msg, p) {
    const want = p.roles.map((r) => r.emoji).filter(Boolean), keep = new Set(want.map(ekey)), fails = [];
    await clearBotReactions(msg, keep);
    for (const e of want) {
      if ([...msg.reactions.cache.values()].some((r) => r.me && ekey(r.emoji) === ekey(e))) continue;
      try { await msg.react(emoReact(e)); } catch (err) { fails.push(`${emoStr(e)} (${err.code === 10014 ? 'إيموجي غير موجود' : err.message})`); }
      await sleep(350);
    }
    return fails;
  }
  async function detach(guild, p, msg) {
    if (!msg) return;
    try {
      if (p.own) return void await msg.delete().catch(() => {});
      if (msg.author.id === client.user.id && msg.components?.length) await msg.edit({ components: [] }).catch(() => {});
      await clearBotReactions(msg);
    } catch {}
  }
  async function publish(guild, p) {
    const ch = guild.channels.cache.get(p.ch) || await guild.channels.fetch(p.ch).catch(() => null);
    if (!ch?.isTextBased?.()) return { err: 'القناة غير موجودة أو انحذفت.' };
    const need = [P.ViewChannel, P.SendMessages, P.ReadMessageHistory, ...(p.type === 'reactions' ? [P.AddReactions] : [])];
    const miss = missingPerms(guild, ch.id, need);
    if (miss.length) return { err: `البوت ينقصه في <#${ch.id}>: **${miss.join(' • ')}**` };
    for (const r of p.roles) { const pr = roleProblem(guild, guild.roles.cache.get(r.r)); if (pr) return { err: `<@&${r.r}>: ${pr}` }; }
    const old = p.mid ? await fetchMsg(guild, p.pch, p.mid) : null;
    const pay = buildPublic(p);
    let msg, warn = [];
    try {
      if (p.msgMode === 'existing') {
        msg = await ch.messages.fetch(p.msgId).catch(() => null);
        if (!msg) return { err: 'ما لقيت الرسالة الموجودة (تأكد من الآيدي والقناة).' };
        if (p.type !== 'reactions' && msg.author.id !== client.user.id) return { err: 'لازم تكون رسالة أرسلها البوت نفسه عشان يضيف عليها الأزرار/القائمة.' };
        if (old && old.id !== msg.id) await detach(guild, p, old);
        if (p.type === 'reactions') {
          if (msg.author.id === client.user.id && msg.components?.length) await msg.edit({ components: [] });
          warn = await syncReactions(msg, p);
        } else { await msg.edit({ components: pay.components }); await clearBotReactions(msg); }
        p.own = old && old.id === msg.id ? p.own : false;
      } else if (old && old.channelId === ch.id && p.own) {
        msg = old;
        await msg.edit({ content: p.content?.trim() || null, components: pay.components });
        if (p.type === 'reactions') warn = await syncReactions(msg, p); else await clearBotReactions(msg);
      } else {
        if (old) await detach(guild, p, old);
        msg = await ch.send(pay);
        p.own = true;
        if (p.type === 'reactions') warn = await syncReactions(msg, p);
      }
    } catch (e) { return { err: e.code === 50013 || e.code === 50001 ? 'ما عندي صلاحية كافية بهذي القناة/الرسالة.' : `تعذّر النشر: ${e.message}` }; }
    p.pub = true; p.mid = msg.id; p.pch = ch.id; p.gid = guild.id; p.ptype = p.type; save();
    return { msg, warn };
  }
  async function unpublish(guild, p) { if (p.pub && p.mid) await detach(guild, p, await fetchMsg(guild, p.pch, p.mid)); p.pub = false; p.mid = null; }

  /* ═══════════════════════════════════════════════════════════
   *  2) الرياكشن التلقائي — واجهة اللوحة
   * ═══════════════════════════════════════════════════════════ */
  const FLT = { all: 'كل الرسائل', media: 'رسائل فيها صور/ملفات/روابط فقط', text: 'رسائل نصية فقط' };
  const FLT_NEXT = { all: 'media', media: 'text', text: 'all' };
  const AX_PERMS = [P.ViewChannel, P.AddReactions, P.ReadMessageHistory];
  const findRule = (c, id) => axCfg(c).rules.find((x) => x.id === id);

  function xrHome(c, guild, note = '') {
    const A = axCfg(c), b = BOX();
    if (note) b.addTextDisplayComponents(T(note)).addSeparatorComponents(SEP(false));
    b.addTextDisplayComponents(T('## :ic-sparkles: الرياكشن التلقائي')).addSeparatorComponents(SEP())
      .addTextDisplayComponents(T(`البوت يضيف إيموجيات تلقائياً على كل رسالة جديدة بروم معيّن\n-# الرومات | \`${A.rules.length}/${MAX_AX_RULES}\``));
    const lines = [`${A.enabled ? ':ic-check:' : ':ic-noentry:'} **النظام** — ${A.enabled ? 'مفعّل' : 'معطّل'}`];
    for (const r of A.rules) {
      const warn = guild ? missingPerms(guild, r.ch, AX_PERMS).length : 0;
      lines.push(`${r.on && r.em.length ? ':ic-check:' : ':ic-noentry:'} <#${r.ch}> — ${r.em.map(emoStr).join(' ') || '*بدون إيموجي*'}${warn ? ' :ic-warn:' : ''}${r.err ? ' :ic-cross:' : ''}`);
    }
    if (!A.rules.length) lines.push('لا توجد رومات بعد — اختر روم من القائمة بالأسفل.');
    b.addSeparatorComponents(SEP(false)).addTextDisplayComponents(T(lines.join('\n').slice(0, 2500)));
    b.addActionRowComponents(row(btn('w:xr:tog', A.enabled ? ':ic-noentry: تعطيل' : ':ic-check: تفعيل', A.enabled ? ButtonStyle.Danger : ButtonStyle.Success)));
    b.addTextDisplayComponents(T('**إضافة روم جديد**')).addActionRowComponents(row(new ChannelSelectMenuBuilder().setCustomId('w:xr:addch').setPlaceholder('اختر الروم...').setChannelTypes(TXT)));
    if (A.rules.length) b.addActionRowComponents(row(new StringSelectMenuBuilder().setCustomId('w:xr:pick').setPlaceholder('اختر روم لتعديله أو حذفه')
      .addOptions(A.rules.slice(0, 25).map((r) => ({ label: trunc(guild?.channels.cache.get(r.ch)?.name ? `#${guild.channels.cache.get(r.ch).name}` : r.ch, 90), value: r.id, description: trunc(`${FLT[r.f]} • ${r.em.length} إيموجي`, 100) })))));
    b.addSeparatorComponents(SEP(false)).addTextDisplayComponents(T('**كيف يعمل؟**\n1. اختر الروم\n2. أضف الإيموجيات: من إيموجيات السيرفر (قائمة) أو أرسل أي إيموجي بالشات\n3. كل رسالة جديدة بالروم ياخذ عليها البوت الإيموجيات بالترتيب'));
    return V2(b);
  }
  function xrRule(c, guild, r, page = 0, note = '') {
    const b = BOX();
    if (note) b.addTextDisplayComponents(T(note)).addSeparatorComponents(SEP(false));
    const warn = [...missingPerms(guild, r.ch, AX_PERMS).map((x) => `البوت ينقصه بالروم: **${x}**`), ...(r.err ? [r.err] : [])];
    b.addTextDisplayComponents(T(`## :ic-sparkles: رياكشن تلقائي — <#${r.ch}>`)).addSeparatorComponents(SEP())
      .addTextDisplayComponents(T([
        `${r.on ? ':ic-check:' : ':ic-noentry:'} **الحالة** — ${r.on ? 'مفعّل' : 'معطّل'}`,
        `:ic-search: **الفلتر** — ${FLT[r.f]}`,
        `:ic-robot: **رسائل البوتات** — ${r.bots ? 'يتفاعل عليها' : 'يتجاهلها'}`,
        `:ic-sparkles: **الإيموجيات (${r.em.length}/${MAX_AX_EMOJIS})** — ${r.em.map(emoStr).join(' ') || '`لم تُضف بعد`'}`,
      ].join('\n')));
    if (warn.length) b.addTextDisplayComponents(T(`:ic-warn: ${warn.join('\n:ic-warn: ')}`));
    b.addActionRowComponents(row(
      btn(`w:xr:rtog:${r.id}`, r.on ? ':ic-noentry: تعطيل' : ':ic-check: تفعيل', r.on ? ButtonStyle.Danger : ButtonStyle.Success),
      btn(`w:xr:flt:${r.id}`, ':ic-search: تغيير الفلتر'),
      btn(`w:xr:bots:${r.id}`, r.bots ? ':ic-robot: تجاهل البوتات' : ':ic-robot: تفاعل مع البوتات')));
    b.addActionRowComponents(row(
      btn(`w:xr:nadd:${r.id}`, ':ic-plus: إضافة إيموجي (أرسله بالشات)', ButtonStyle.Primary, r.em.length >= MAX_AX_EMOJIS),
      btn(`w:xr:clr:${r.id}`, ':ic-refresh: مسح الإيموجيات', ButtonStyle.Secondary, !r.em.length),
      btn(`w:xr:del:${r.id}`, ':ic-trash: حذف الروم', ButtonStyle.Danger),
      btn('w:xr:home', ':ic-left: رجوع')));
    const all = [...guild.emojis.cache.values()].sort((a, z) => a.name.localeCompare(z.name)), pages = Math.max(1, Math.ceil(all.length / 25)), pg = Math.min(Math.max(0, page), pages - 1);
    const room = MAX_AX_EMOJIS - r.em.length;
    if (!all.length) b.addTextDisplayComponents(T('-# السيرفر ما فيه إيموجيات مخصصة — تقدر ترسل إيموجي عادي بزر «إضافة إيموجي».'));
    else if (room <= 0) b.addTextDisplayComponents(T(`-# وصلت الحد (${MAX_AX_EMOJIS} إيموجيات) — احذف إيموجي لإضافة غيره.`));
    else {
      const slice = all.slice(pg * 25, pg * 25 + 25);
      b.addTextDisplayComponents(T(`**إيموجيات السيرفر** (${all.length})`)).addActionRowComponents(row(new StringSelectMenuBuilder().setCustomId(`w:xr:se:${r.id}:${pg}`)
        .setPlaceholder(`اختر إيموجي من السيرفر${pages > 1 ? ` — صفحة ${pg + 1}/${pages}` : ''}`).setMinValues(1).setMaxValues(Math.min(room, slice.length))
        .addOptions(slice.map((e) => ({ label: trunc(e.name, 90), value: e.id, emoji: { id: e.id, name: e.name, animated: !!e.animated } })))));
      if (pages > 1) b.addActionRowComponents(row(btn(`w:xr:pg:${r.id}:${pg - 1}`, ':ic-right: السابق', ButtonStyle.Secondary, pg === 0), btn(`w:xr:pg:${r.id}:${pg + 1}`, ':ic-left: التالي', ButtonStyle.Secondary, pg >= pages - 1)));
    }
    if (r.em.length) b.addActionRowComponents(row(new StringSelectMenuBuilder().setCustomId(`w:xr:rem:${r.id}`).setPlaceholder('حذف إيموجي من القائمة')
      .addOptions(r.em.map((e) => ({ label: trunc(e.id ? e.name : `إيموجي ${e.name}`, 90), value: ekey(e), emoji: e.id ? { id: e.id, name: e.name, animated: !!e.animated } : { name: e.name } })))));
    return V2(b);
  }

  /* ═══════════════════════════════════════════════════════════
   *  معالج لوحة التحكم (w:rr:* • w:xr:* • المودالات)
   * ═══════════════════════════════════════════════════════════ */
  async function handle(i, c, parts) {
    if (i.isModalSubmit()) return handleModal(i, c, parts);
    return parts[1] === 'rr' ? handleRR(i, c, parts) : handleXR(i, c, parts);
  }

  async function handleRR(i, c, parts) {
    const R = rrCfg(c), g = i.guild, act = parts[2], a = parts[3], b = parts[4];
    if (act === 'home') return void await i.update(rrHome(c, g));
    if (act === 'tog') { R.enabled = !R.enabled; save(); return void await i.update(rrHome(c, g)); }
    if (act === 'new') {
      if (R.panels.length >= MAX_PANELS) return void await i.update(rrHome(c, g, `:ic-warn: وصلت الحد (${MAX_PANELS} لوحة).`));
      return void await i.showModal(new ModalBuilder().setCustomId('w:modal:rrnew').setTitle('إنشاء لوحة').addComponents(
        textInput('n', 'اسم اللوحة', { max: 60, value: `لوحة ${R.panels.length + 1}` })));
    }
    if (act === 'pick') {
      const p = findPanel(c, i.values[0]);
      return void await i.update(p ? editor(c, p) : rrHome(c, g, ':ic-warn: اللوحة غير موجودة.'));
    }
    const p = findPanel(c, a);
    if (!p) return void await i.update(rrHome(c, g, ':ic-warn: اللوحة غير موجودة.'));
    switch (act) {
      case 't': return void await i.update(editor(c, p, b || 'setup'));
      case 'ch': p.ch = i.values[0]; save(); return void await i.update(editor(c, p, 'setup', p.pub && p.pch !== p.ch ? ':ic-warn: غيّرت القناة — اضغط «حفظ وتحديث» وراح تنتقل اللوحة للقناة الجديدة.' : ''));
      case 'type': {
        const t = i.values[0];
        if (t === 'reactions' && p.roles.length > 20) return void await i.update(editor(c, p, 'setup', ':ic-warn: نوع «تفاعلات» يسمح بـ 20 رتبة كحد أقصى — احذف رتب أولاً.'));
        p.type = t; save(); return void await i.update(editor(c, p, 'setup'));
      }
      case 'mode': p.mode = i.values[0] === 'single' ? 'single' : 'multi'; save(); return void await i.update(editor(c, p, 'setup'));
      case 'color': if (CN[i.values[0]]) p.color = i.values[0]; save(); return void await i.update(editor(c, p, 'setup'));
      case 'ph': return void await i.showModal(new ModalBuilder().setCustomId(`w:modal:rrph:${p.id}`).setTitle('نص القائمة').addComponents(textInput('v', 'النص الظاهر بالقائمة', { max: 100, value: p.ph })));
      case 'mm': p.msgMode = b === 'existing' ? 'existing' : 'new'; save(); return void await i.update(editor(c, p, 'msg'));
      case 'cont': return void await i.showModal(new ModalBuilder().setCustomId(`w:modal:rrcont:${p.id}`).setTitle('محتوى الرسالة').addComponents(
        textInput('v', 'محتوى الرسالة', { style: TextInputStyle.Paragraph, max: 2000, value: p.content, required: p.type === 'reactions' })));
      case 'mid': return void await i.showModal(new ModalBuilder().setCustomId(`w:modal:rrmid:${p.id}`).setTitle('تحديد الرسالة').addComponents(
        textInput('v', 'آيدي الرسالة أو رابطها', { max: 200, ph: 'انسخ رابط الرسالة من ديسكورد' })));
      case 'ra': return void await i.update(roleAddView(p));
      case 'rrole': {
        const role = g.roles.cache.get(i.values[0]), pr = roleProblem(g, role);
        if (pr) return void await i.update(roleAddView(p, `:ic-warn: ${pr}`));
        if (p.roles.some((x) => x.r === role.id)) return void await i.update(roleAddView(p, ':ic-warn: هذي الرتبة مضافة بالفعل.'));
        return void await i.showModal(roleModal(`w:modal:rradd:${p.id}:${role.id}`, 'إضافة رتبة', p, { label: role.name }));
      }
      case 'rp': return void await i.update(p.roles.some((x) => x.r === i.values[0]) ? roleItem(p, i.values[0]) : editor(c, p, 'roles', ':ic-warn: الرتبة غير موجودة.'));
      case 'redit': { const r = p.roles.find((x) => x.r === b); return void (r ? await i.showModal(roleModal(`w:modal:rredit:${p.id}:${r.r}`, 'تعديل الرتبة', p, r)) : await i.update(editor(c, p, 'roles'))); }
      case 'rup': case 'rdown': {
        const k = p.roles.findIndex((x) => x.r === b), to = act === 'rup' ? k - 1 : k + 1;
        if (k >= 0 && to >= 0 && to < p.roles.length) { [p.roles[k], p.roles[to]] = [p.roles[to], p.roles[k]]; save(); }
        return void await i.update(k >= 0 ? roleItem(p, b) : editor(c, p, 'roles'));
      }
      case 'remoji': {
        const r = p.roles.find((x) => x.r === b); if (!r) return void await i.update(editor(c, p, 'roles'));
        const res = await askEmoji(i, askView(`إيموجي الرتبة ${trunc(r.label, 40)}`, 'ترسل إيموجي واحد لهذي الرتبة.'));
        let note;
        if (!res) note = ':ic-hourglass: انتهى الوقت — اضغط الزر مرة ثانية.';
        else if (!res.list.length) note = ':ic-cross: ما لقيت إيموجي بالرسالة (الإيموجي المخصص لازم يكون من سيرفر البوت فيه).';
        else if (p.roles.some((x) => x.r !== r.r && x.emoji && sameEmoji(x.emoji, res.list[0]))) note = ':ic-cross: هذا الإيموجي مستخدم لرتبة ثانية بنفس اللوحة.';
        else { r.emoji = res.list[0]; save(); note = `:ic-check: تم تعيين الإيموجي ${emoStr(r.emoji)}`; }
        return void await i.editReply(roleItem(p, r.r, note));
      }
      case 'rdel': p.roles = p.roles.filter((x) => x.r !== b); save(); return void await i.update(editor(c, p, 'roles', ':ic-check: تم حذف الرتبة.'));
      case 'delc': return void await i.update(confirmDel(p));
      case 'delok': await i.deferUpdate(); await unpublish(g, p).catch((e) => log('rr-unpublish', e.message)); R.panels = R.panels.filter((x) => x !== p); save(); return void await i.editReply(rrHome(c, g, ':ic-check: تم حذف اللوحة.'));
      case 'save': {
        const miss = missingOf(p);
        if (miss.length) return void await i.update(editor(c, p, 'setup', `:ic-warn: ينقصك: ${miss.join('، ')}`));
        await i.deferUpdate();
        const res = await publish(g, p);
        if (res.err) return void await i.editReply(editor(c, p, 'setup', `:ic-cross: ${res.err}`));
        R.enabled = true; save();
        const note = `:ic-check: تم نشر اللوحة في <#${p.pch}> — ${res.msg.url}${res.warn.length ? `\n:ic-warn: تعذّرت بعض الإيموجيات: ${res.warn.join(' • ')}` : ''}`;
        return void await i.editReply(editor(c, p, 'prev', note));
      }
    }
  }

  const roleModal = (id, title, p, r = {}) => new ModalBuilder().setCustomId(id).setTitle(title).addComponents(
    textInput('l', 'اسم الرتبة الظاهر', { max: 80, value: r.label }),
    textInput('e', 'الإيموجي (اختياري)', { max: 100, value: r.emoji ? emoStr(r.emoji) : '', required: false, ph: 'اتركه فاضي وعيّنه بعدها بإرسال الإيموجي بالشات' }),
    ...(p.type === 'menu' ? [textInput('d', 'الوصف (اختياري)', { max: 100, value: r.desc, required: false })] : []));

  async function handleModal(i, c, parts) {
    const g = i.guild, act = parts[2], a = parts[3], b = parts[4], f = (k) => { try { return i.fields.getTextInputValue(k); } catch { return ''; } };
    if (act === 'rrnew') {
      const R = rrCfg(c);
      if (R.panels.length >= MAX_PANELS) return void await i.update(rrHome(c, g, `:ic-warn: وصلت الحد (${MAX_PANELS} لوحة).`));
      const p = { id: newId(R.panels), name: f('n').trim() || `لوحة ${R.panels.length + 1}`, ch: null, type: 'buttons', mode: 'multi', color: 'primary', ph: 'اختر رتبتك...',
        msgMode: 'new', content: '', msgId: null, roles: [], pub: false, mid: null, pch: null, own: false, gid: g.id };
      R.panels.push(p); save();
      return void await i.update(editor(c, p));
    }
    if (act === 'xradd') {
      const r = findRule(c, a); if (!r) return void await i.update(xrHome(c, g, ':ic-warn: الروم غير موجود.'));
      const { list, bad } = await parseEmojis(f('v'), g);
      let added = 0;
      for (const e of list) if (r.em.length < MAX_AX_EMOJIS && !r.em.some((x) => sameEmoji(x, e))) { r.em.push(e); added++; }
      r.err = null; save();
      const note = [added ? `:ic-check: تمت إضافة ${added} إيموجي.` : ':ic-warn: ما انضاف شي.', bad.length ? `:ic-warn: ما فهمت/ما أقدر أستخدم: ${bad.slice(0, 5).map((x) => `\`${x}\``).join(' ')} (الإيموجي المخصص لازم يكون من سيرفر البوت فيه)` : ''].filter(Boolean).join('\n');
      return void await i.update(xrRule(c, g, r, 0, note));
    }
    const p = findPanel(c, a);
    if (!p) return void await i.update(rrHome(c, g, ':ic-warn: اللوحة غير موجودة.'));
    if (act === 'rrph') { p.ph = f('v').trim() || 'اختر رتبتك...'; save(); return void await i.update(editor(c, p, 'setup', ':ic-check: تم.')); }
    if (act === 'rrcont') { p.content = f('v').trim(); save(); return void await i.update(editor(c, p, 'msg', ':ic-check: تم حفظ المحتوى.')); }
    if (act === 'rrmid') {
      const raw0 = f('v').trim(), m = /channels\/(\d+)\/(\d+)\/(\d+)/.exec(raw0);
      let chId = p.ch, mid = m ? m[3] : (/^\d{17,20}$/.test(raw0) ? raw0 : null);
      if (m) { if (m[1] !== g.id) return void await i.update(editor(c, p, 'msg', ':ic-cross: الرابط من سيرفر ثاني.')); chId = m[2]; }
      if (!mid) return void await i.update(editor(c, p, 'msg', ':ic-cross: ما فهمت الآيدي/الرابط.'));
      if (!chId) return void await i.update(editor(c, p, 'msg', ':ic-warn: حدد القناة أولاً (تبويب الإعداد) أو استخدم رابط الرسالة.'));
      const msg = await fetchMsg(g, chId, mid);
      if (!msg) return void await i.update(editor(c, p, 'msg', ':ic-cross: ما لقيت الرسالة (تأكد من الآيدي وإن البوت يشوف القناة).'));
      if (p.type !== 'reactions' && msg.author.id !== client.user.id) return void await i.update(editor(c, p, 'msg', ':ic-cross: لازم تكون رسالة أرسلها البوت نفسه (الأزرار/القائمة ما تنضاف على رسائل غيره). للرسائل العادية استخدم نوع «تفاعلات».'));
      p.msgId = mid; p.ch = chId; save();
      return void await i.update(editor(c, p, 'msg', `:ic-check: تم تحديد الرسالة — ${msg.url}`));
    }
    if (act === 'rradd' || act === 'rredit') {
      const role = g.roles.cache.get(b), pr = roleProblem(g, role);
      if (pr) return void await i.update(editor(c, p, 'roles', `:ic-cross: ${pr}`));
      const label = f('l').trim() || role.name, { list } = await parseEmojis(f('e'), g), emoji = list[0] || null, desc = f('d').trim();
      if (emoji && p.roles.some((x) => x.r !== b && x.emoji && sameEmoji(x.emoji, emoji))) return void await i.update(editor(c, p, 'roles', ':ic-cross: هذا الإيموجي مستخدم لرتبة ثانية بنفس اللوحة.'));
      if (act === 'rradd') {
        if (p.roles.length >= maxRoles(p)) return void await i.update(editor(c, p, 'roles', ':ic-warn: وصلت الحد الأقصى للرتب.'));
        if (p.roles.some((x) => x.r === b)) return void await i.update(editor(c, p, 'roles', ':ic-warn: هذي الرتبة مضافة بالفعل.'));
        p.roles.push({ r: b, label, emoji, desc }); save();
        if (!emoji) return void await i.update(roleItem(p, b, ':ic-check: تمت إضافة الرتبة.\n:ic-sparkles: عيّن إيموجيها بزر «تعيين الإيموجي» وأرسله بالشات.'));
        return void await i.update(editor(c, p, 'roles', ':ic-check: تمت إضافة الرتبة.'));
      }
      const r = p.roles.find((x) => x.r === b); if (!r) return void await i.update(editor(c, p, 'roles'));
      Object.assign(r, { label, emoji, desc }); save();
      return void await i.update(roleItem(p, b, ':ic-check: تم التعديل.'));
    }
  }

  async function handleXR(i, c, parts) {
    const A = axCfg(c), g = i.guild, act = parts[2], a = parts[3], b = parts[4];
    if (act === 'home') return void await i.update(xrHome(c, g));
    if (act === 'tog') { A.enabled = !A.enabled; save(); return void await i.update(xrHome(c, g)); }
    if (act !== 'nadd' && Date.now() - (emojiSync.get(g.id) || 0) > 30000) { emojiSync.set(g.id, Date.now()); await refreshEmojis(g); } // تحديث قائمة إيموجيات السيرفر
    if (act === 'addch') {
      const chId = i.values[0]; let r = A.rules.find((x) => x.ch === chId);
      if (!r) {
        if (A.rules.length >= MAX_AX_RULES) return void await i.update(xrHome(c, g, `:ic-warn: وصلت الحد (${MAX_AX_RULES} روم).`));
        r = { id: newId(A.rules), ch: chId, em: [], f: 'all', bots: false, on: true, err: null }; A.rules.push(r); save();
      }
      return void await i.update(xrRule(c, g, r, 0, r.em.length ? '' : ':ic-sparkles: أضف الإيموجيات من القائمة أو بزر «إيموجي عادي».'));
    }
    if (act === 'pick') { const r = findRule(c, i.values[0]); return void await i.update(r ? xrRule(c, g, r) : xrHome(c, g, ':ic-warn: الروم غير موجود.')); }
    const r = findRule(c, a);
    if (!r) return void await i.update(xrHome(c, g, ':ic-warn: الروم غير موجود.'));
    switch (act) {
      case 'rtog': r.on = !r.on; break;
      case 'flt': r.f = FLT_NEXT[r.f] || 'all'; break;
      case 'bots': r.bots = !r.bots; break;
      case 'clr': r.em = []; break;
      case 'del': A.rules = A.rules.filter((x) => x !== r); save(); return void await i.update(xrHome(c, g, ':ic-check: تم حذف الروم من الرياكشن التلقائي.'));
      case 'pg': return void await i.update(xrRule(c, g, r, parseInt(b, 10) || 0));
      case 'nadd': {
        const res = await askEmoji(i, askView('إضافة إيموجي', `يضاف على كل رسالة جديدة بـ <#${r.ch}> (الحد ${MAX_AX_EMOJIS}). تقدر ترسل أكثر من إيموجي بنفس الرسالة.`));
        let note;
        if (!res) note = ':ic-hourglass: انتهى الوقت — اضغط الزر مرة ثانية.';
        else {
          let added = 0;
          for (const e of res.list) if (r.em.length < MAX_AX_EMOJIS && !r.em.some((x) => sameEmoji(x, e))) { r.em.push(e); added++; }
          if (added) { r.err = null; save(); }
          note = [added ? `:ic-check: تمت إضافة ${added} إيموجي.` : ':ic-warn: ما انضاف شي.', res.bad.length ? ':ic-warn: جزء من الرسالة ما كان إيموجي أو ما يقدر البوت يستخدمه (المخصص لازم يكون من سيرفر البوت فيه).' : ''].filter(Boolean).join('\n');
        }
        return void await i.editReply(xrRule(c, g, r, 0, note));
      }
      case 'se': {
        for (const id of i.values) { const e = g.emojis.cache.get(id); if (e && r.em.length < MAX_AX_EMOJIS && !r.em.some((x) => x.id === id)) r.em.push({ id: e.id, name: e.name, animated: !!e.animated }); }
        r.err = null; save(); return void await i.update(xrRule(c, g, r, parseInt(b, 10) || 0, ':ic-check: تمت الإضافة.'));
      }
      case 'rem': r.em = r.em.filter((e) => !i.values.includes(ekey(e))); break;
      default: return;
    }
    save(); return void await i.update(xrRule(c, g, r));
  }

  /* ═══════════════════════════════════════════════════════════
   *  التشغيل الفعلي: أزرار/قوائم/ريأكشن الأعضاء + الرياكشن التلقائي
   * ═══════════════════════════════════════════════════════════ */
  const busy = new Set();
  client.on(Events.InteractionCreate, async (i) => {
    if (!i.guild || !i.customId?.startsWith('rr:') || !(i.isButton() || i.isStringSelectMenu())) return;
    const key = `${i.guild.id}:${i.user.id}`;
    let locked = false;
    try {
      const [, t, pid, rid] = i.customId.split(':');
      const R = raw(i.guild.id)?.rr, p = R?.panels?.find((x) => x.id === pid && x.pub);
      if (!p) return void await i.reply({ content: ':ic-warn: هذي اللوحة غير موجودة أو تم حذفها.', flags: EPH });
      if (!R.enabled) return void await i.reply({ content: ':ic-noentry: نظام رتب التفاعلات معطّل حالياً.', flags: EPH });
      if (busy.has(key)) return void await i.reply({ content: ':ic-hourglass: لحظة، جاري معالجة طلبك السابق...', flags: EPH });
      busy.add(key); locked = true;
      await i.deferReply({ flags: EPH });
      const ids = p.roles.map((r) => r.r), has = (id) => i.member.roles.cache.has(id);
      let add = [], rem = [];
      if (t === 'b') {
        if (!ids.includes(rid)) return void await i.editReply(':ic-warn: هذي الرتبة انشالت من اللوحة.');
        if (has(rid)) rem = [rid];
        else { add = [rid]; if (p.mode === 'single') rem = ids.filter((x) => x !== rid && has(x)); }
      } else {
        const sel = i.values.filter((v) => ids.includes(v));
        if (p.mode === 'single' && sel.length === 1 && has(sel[0])) rem = [sel[0]];
        else { add = sel.filter((x) => !has(x)); rem = ids.filter((x) => !sel.includes(x) && has(x)); }
      }
      const bad = [];
      add = add.filter((id) => { const pr = roleProblem(i.guild, i.guild.roles.cache.get(id)); if (pr) bad.push(`<@&${id}>: ${pr}`); return !pr; });
      if (rem.length) await i.member.roles.remove(rem, `رتب التفاعلات: ${p.name}`);
      if (add.length) await i.member.roles.add(add, `رتب التفاعلات: ${p.name}`);
      const out = [...add.map((x) => `:ic-check: تمت إضافة <@&${x}>`), ...rem.map((x) => `:ic-minus: تمت إزالة <@&${x}>`), ...bad.map((x) => `:ic-warn: ${x}`)];
      await i.editReply({ content: out.join('\n') || ':ic-check: لا تغيير.', allowedMentions: { parse: [] } });
    } catch (e) {
      log('rr-click', e.message);
      const msg = e.code === 50013 ? ':ic-cross: ما أقدر أعطيك الرتبة (صلاحيات/ترتيب رتب البوت). نبّه الإدارة.' : ':ic-cross: صار خطأ، جرّب مرة ثانية.';
      try { if (i.deferred || i.replied) await i.editReply({ content: msg }); else await i.reply({ content: msg, flags: EPH }); } catch {}
    } finally { if (locked) busy.delete(key); }
  });

  // رياكشن رتب (النوع «تفاعلات»)
  async function onReaction(reaction, user, added) {
    if (user.bot) return;
    if (reaction.partial) await reaction.fetch().catch(() => null);
    const msg = reaction.message, gid = msg.guildId; if (!gid) return;
    const R = raw(gid)?.rr; if (!R?.enabled) return;
    const p = R.panels?.find((x) => x.pub && x.type === 'reactions' && x.mid === msg.id); if (!p) return;
    const role = p.roles.find((r) => r.emoji && sameEmoji(r.emoji, reaction.emoji.id ? { id: reaction.emoji.id } : { name: reaction.emoji.name })); if (!role) return;
    const g = client.guilds.cache.get(gid), member = await g.members.fetch(user.id).catch(() => null); if (!member) return;
    const ids = p.roles.map((r) => r.r);
    try {
      if (!added) { if (member.roles.cache.has(role.r)) await member.roles.remove(role.r, `رتب التفاعلات: ${p.name}`); return; }
      if (roleProblem(g, g.roles.cache.get(role.r))) return void await reaction.users.remove(user.id).catch(() => {});
      if (p.mode === 'single') {
        const others = ids.filter((x) => x !== role.r && member.roles.cache.has(x));
        if (others.length) await member.roles.remove(others, `رتب التفاعلات: ${p.name}`);
        for (const o of p.roles) {
          if (o.r === role.r || !o.emoji) continue;
          msg.reactions.cache.find((x) => ekey(x.emoji) === ekey(o.emoji))?.users.remove(user.id).catch(() => {});
        }
      }
      if (!member.roles.cache.has(role.r)) await member.roles.add(role.r, `رتب التفاعلات: ${p.name}`);
    } catch (e) { log('rr-react', e.message); }
  }
  client.on(Events.MessageReactionAdd, (r, u) => onReaction(r, u, true).catch((e) => log('rr-react', e.message)));
  client.on(Events.MessageReactionRemove, (r, u) => onReaction(r, u, false).catch((e) => log('rr-react', e.message)));
  // لو انحذفت رسالة اللوحة يدوياً: تتحول مسودة (تنقدر تنشر من جديد)
  client.on(Events.MessageDelete, (m) => {
    const R = m.guildId && raw(m.guildId)?.rr; if (!R?.panels) return;
    const p = R.panels.find((x) => x.pub && x.mid === m.id);
    if (p) { p.pub = false; p.mid = null; save(); }
  });

  // الرياكشن التلقائي
  const AX_ERR = { 10014: 'إيموجي غير صالح أو ما يقدر البوت يستخدمه (لازم يكون من سيرفر البوت فيه)', 90001: 'العضو حاظر البوت (تجاهلها)', 50013: 'البوت ينقصه صلاحية Add Reactions', 50001: 'البوت ما يقدر يشوف الروم', 30010: 'الرسالة وصلت الحد الأقصى من الريأكشنات' };
  async function autoReact(msg) {
    if (!msg.guildId || msg.system || msg.author?.id === client.user.id) return;
    const A = raw(msg.guildId)?.axr; if (!A?.enabled || !A.rules?.length) return;
    const parent = msg.channel?.isThread?.() ? msg.channel.parentId : null;
    const r = A.rules.find((x) => x.on && x.em?.length && (x.ch === msg.channelId || (parent && x.ch === parent))); if (!r) return;
    if (msg.author?.bot && !r.bots) return;
    const hasMedia = msg.attachments.size || msg.stickers?.size || msg.embeds.length || /https?:\/\/\S+/i.test(msg.content || '');
    if (r.f === 'media' && !hasMedia) return;
    if (r.f === 'text' && (hasMedia || !msg.content?.trim())) return;
    const pm = msg.channel.permissionsFor?.(msg.guild.members.me);
    if (pm && !pm.has([P.AddReactions, P.ReadMessageHistory])) { if (r.err !== AX_ERR[50013]) { r.err = AX_ERR[50013]; save(); } return; }
    let err = null;
    for (const e of r.em) {
      try { await msg.react(emoReact(e)); } catch (x) {
        if (x.code === 10008) return;                                 // الرسالة انحذفت
        if (x.code !== 90001) err = AX_ERR[x.code] ? `${AX_ERR[x.code]} — ${emoStr(e)}` : `${x.message} — ${emoStr(e)}`;
        if (x.code === 50013 || x.code === 50001 || x.code === 30010) break;
      }
      await sleep(250);
    }
    if ((err || null) !== (r.err || null)) { r.err = err; save(); }
  }
  client.on(Events.MessageCreate, (msg) => { autoReact(msg).catch((e) => log('autoreact', e.message)); });

  return {
    handle,
    home: (kind, guild, c) => (kind === 'rr' ? rrHome(c, guild) : xrHome(c, guild)),
    status(c) { const R = rrCfg(c), A = axCfg(c); return { rr: { on: R.enabled, panels: R.panels.length, pub: R.panels.filter((p) => p.pub).length }, xr: { on: A.enabled, rules: A.rules.filter((r) => r.on && r.em.length).length } }; },
  };
};
