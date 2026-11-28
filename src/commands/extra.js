'use strict';
/* ═════════════ أوامر إضافية (extra.js) ═════════════
 * ملف مستقل: يُحمَّل من cmd.js بسطر واحد. يضيف أوامر لكل الأقسام ويظهر بلوحة !cmd و !help تلقائياً.
 *  إدارة الشات : nuke rename topic pin unpin esnipe clearbots embed poll
 *  الصوت       : vkick vmove vmoveall vdeaf uvdeaf vlimit vlist
 *  المستويات   : setlevel addxp removexp resetlevel xp
 *  العقوبات    : timeout untimeout tempban softban timeouts
 *  الرتب       : roles inrole roleinfo rolecolor rolename rdelete roleall
 *  الترفيه     : 8ball coin dice choose rate ship slap pat rps iq
 * البيانات: data/extra.json (الباند المؤقت فقط)
 */
const fs = require('fs');
const path = require('path');
const { ChannelType, ButtonBuilder, ButtonStyle, ActionRowBuilder, Events, PermissionFlagsBits: P } = require('discord.js');

module.exports = function initExtra(a) {
  const {
    client, DATA_DIR, log, DEFS, CATS, RUN, card, payload, say, notice, failR, okR, refUser, idsFrom, trust, COLOR, ts,
    saveLater, isAdmin, icon = () => '', get, lvCfg, lv, save: saveCfg = () => {}, readReason, hist = { record() {} },
  } = a;
  const row = (...c) => new ActionRowBuilder().addComponents(...c);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const pick = (x) => x[Math.floor(Math.random() * x.length)];
  const rnd = (lo, hi) => lo + Math.floor(Math.random() * (hi - lo + 1));
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const hash = (s) => { let h = 2166136261; for (const ch of String(s)) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
  const bar = (pct, n = 12) => { const f = Math.round((pct / 100) * n); return '▰'.repeat(f) + '▱'.repeat(n - f); };

  /* ───────────── التخزين (باند مؤقت) ───────────── */
  const FILE = path.join(DATA_DIR, 'extra.json');
  let db = {};
  try { db = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { db = {}; }
  const G = (gid) => (db[gid] ||= { tempbans: {} });
  const save = () => saveLater('extra', FILE, () => db, 800);

  /* ───────────── المدد ───────────── */
  const UNITS = { s: 1e3, 'ث': 1e3, m: 6e4, 'د': 6e4, h: 36e5, 'س': 36e5, d: 864e5, 'ي': 864e5, w: 6048e5, 'أ': 6048e5, mo: 2592e6, 'ش': 2592e6 };
  function parseDur(tok) {
    const m = /^(\d{1,6})(mo|s|m|h|d|w|ث|د|س|ي|أ|ش)$/.exec(String(tok || '').toLowerCase());
    return m ? Number(m[1]) * UNITS[m[2]] : undefined;
  }
  function human(ms) {
    const s = Math.round(ms / 1000), d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
    return [d && `${d} يوم`, h && `${h} ساعة`, m && `${m} دقيقة`, (!d && !h && !m && x) && `${x} ثانية`].filter(Boolean).join(' و ') || '1 ثانية';
  }
  const DUR_HELP = '`10m` دقيقة • `2h` ساعة • `1d` يوم • `1w` أسبوع';

  /* ───────────── أدوات ───────────── */
  const auditReason = (msg, r) => `${r} | by ${msg.author.tag}`.slice(0, 500);
  const chOf = (msg, args) => {
    const id = args.map((x) => /^<#(\d{17,20})>$/.exec(x)?.[1]).find(Boolean);
    return (id && msg.guild.channels.cache.get(id)) || null;
  };
  const noMentions = (args) => args.filter((x) => !/^<#\d{17,20}>$/.test(x));
  const avatarOf = (u) => u.displayAvatarURL({ extension: 'png', size: 128, forceStatic: true });
  const isLogChannel = (g, id) => Object.values(get(g.id).logs?.ch || {}).includes(id);

  /* الهدف + فحوصات الرتب (نفس منطق mod.js) */
  async function target(msg, args, { member = true, manage = false, self = false } = {}) {
    let id = null, rest = args;
    const m0 = /^<@!?(\d{17,20})>$/.exec(args[0] || '') || /^(\d{17,20})$/.exec(args[0] || '');
    if (m0) { id = m0[1]; rest = args.slice(1); } else { const ru = await refUser(msg); if (ru) id = ru.id; }
    if (!id) { await failR(msg, ':ic-warn: حدد العضو (منشن / آيدي / رد على رسالته).'); return null; }
    const user = await client.users.fetch(id).catch(() => null);
    if (!user) { await failR(msg, ':ic-cross: ما لقيت العضو.'); return null; }
    const mem = await msg.guild.members.fetch(id).catch(() => null);
    if (member && !mem) { await failR(msg, ':ic-cross: العضو مو موجود بالسيرفر.'); return null; }
    const g = msg.guild, sup = trust.isOwner(msg.author.id);
    let e = null;
    if (trust.isOwner(user.id) && !sup) e = ':ic-noentry: هذا العضو مالك البوت — محمي من كل شي.';
    else if (user.id === msg.author.id && !self) e = ':ic-cross: ما تقدر تطبقها على نفسك.';
    else if (user.id === g.ownerId && user.id !== msg.author.id) e = ':ic-cross: ما تقدر على مالك السيرفر.';
    else if (user.id === client.user.id) e = ':ic-cross: ما أقدر أطبقها على نفسي.';
    else if (trust.has(g, user.id) && !trust.is(g, msg.author.id)) e = ':ic-noentry: هذا العضو موثوق — محمي من العقوبات والتعديل.';
    else if (mem && user.id !== msg.author.id) {
      if (!sup && msg.author.id !== g.ownerId && msg.member.roles.highest.comparePositionTo(mem.roles.highest) <= 0) e = ':ic-cross: رتبة العضو أعلى منك أو تساوي رتبتك.';
      else if (manage && !mem.manageable) e = ':ic-cross: رتبة البوت أقل من رتبة العضو (ارفع رتبة البوت).';
    }
    if (e) { await failR(msg, e); return null; }
    return { user, member: mem, rest };
  }

  /* زر تأكيد (نعم / إلغاء) لصاحب الأمر فقط */
  async function confirm(msg, head, sec = 20) {
    const yes = new ButtonBuilder().setCustomId(`xc:y:${msg.id}`).setLabel(':ic-check: نعم').setStyle(ButtonStyle.Danger);
    const no = new ButtonBuilder().setCustomId(`xc:n:${msg.id}`).setLabel(':ic-cross: إلغاء').setStyle(ButtonStyle.Secondary);
    const sent = await msg.reply(payload(card({ color: COLOR.warn, title: ':ic-warn: تأكيد', head, rows: [row(yes, no)], footer: `ينتهي خلال ${sec} ثانية • لصاحب الأمر فقط` }))).catch(() => null);
    if (!sent) return null;
    try {
      const i = await sent.awaitMessageComponent({ filter: (x) => x.user.id === msg.author.id, time: sec * 1000 });
      await i.deferUpdate().catch(() => {});
      if (i.customId.startsWith('xc:y:')) return sent;
      await sent.delete().catch(() => {});
      await okR(msg);
      return null;
    } catch { await sent.delete().catch(() => {}); return null; }
  }
  const done = (msg, key, color, title, head, lines, thumb) => say(msg, key, payload(card({ color, title, head, lines, thumb })));
  const usage = (msg, key) => failR(msg, `:ic-warn: **الاستخدام:** \`${DEFS[key].usage}\``);

  /* ═════════════ التعريفات ═════════════ */
  const MM = { perm: P.ManageMessages, permName: 'Manage Messages' };
  const MC = { perm: P.ManageChannels, permName: 'Manage Channels' };
  const MR = { perm: P.ManageRoles, permName: 'Manage Roles' };
  const TM = { perm: P.ModerateMembers, permName: 'Timeout Members' };
  Object.assign(DEFS, {
    /* إدارة الشات */
    nuke: { cat: 'chat', icon: 'trash', title: 'تنظيف الروم بالكامل', desc: 'يستنسخ الروم بنفس الصلاحيات والمكان ويحذف القديم (يمسح كل الرسائل). بعد تأكيد. ما ينفع على رومات اللوقات.', usage: '!nuke [#روم]', ...MC, cd: 5 },
    rename: { cat: 'chat', icon: 'pencil', title: 'تغيير اسم روم', desc: 'يغيّر اسم الروم الحالي أو المحدد.', usage: '!rename [#روم] <الاسم الجديد>', ...MC, cd: 3 },
    topic: { cat: 'chat', icon: 'memo', title: 'وصف الروم', desc: 'يعيّن وصف (Topic) الروم النصي. بدون نص يمسح الوصف.', usage: '!topic [#روم] <النص>', ...MC, cd: 3 },
    pin: { cat: 'chat', icon: 'target', title: 'تثبيت رسالة', desc: 'يثبّت الرسالة اللي ترد عليها (أو آخر رسالة بالروم لو ما رديت).', usage: '!pin [رد على الرسالة]', ...MM, cd: 2 },
    unpin: { cat: 'chat', icon: 'minus', title: 'إلغاء تثبيت', desc: 'يلغي تثبيت الرسالة اللي ترد عليها.', usage: '!unpin <رد على الرسالة>', ...MM, cd: 2 },
    esnipe: { cat: 'chat', icon: 'pencil', title: 'آخر رسالة معدّلة', desc: 'يعرض آخر رسالة انعدلت بالروم: قبل التعديل وبعده.', usage: '!esnipe', ...MM, cd: 3 },
    clearbots: { cat: 'chat', icon: 'robot', title: 'حذف رسائل البوتات', desc: 'يحذف رسائل البوتات من آخر عدد من رسائل الروم (الافتراضي 50، الأقصى 100).', usage: '!clearbots [العدد]', ...MM, cd: 3, delReply: true, delSec: 5 },
    embed: { cat: 'chat', icon: 'receipt', title: 'إرسال إعلان (إيمبد)', desc: 'يرسل بطاقة إعلان احترافية بالروم المحدد. افصل العنوان عن النص بـ | ويحذف أمرك.', usage: '!embed [#روم] <العنوان> | <النص>', ...MM, cd: 3 },
    poll: { cat: 'chat', icon: 'chart', title: 'تصويت سريع', desc: 'ينشئ تصويت بتفاعلات أرقام (حتى 9 خيارات). بدون خيارات يصير نعم/لا.', usage: '!poll <السؤال> | <خيار1> | <خيار2> ...', ...MM, cd: 5 },
    /* الصوت */
    vkick: { cat: 'voice', icon: 'kick', title: 'طرد من الفويس', desc: 'يفصل العضو من الروم الصوتي.', punish: true, usage: '!vkick <@عضو | آيدي | رد> [رقم السبب | سبب]', perm: P.MoveMembers, permName: 'Move Members', cd: 2 },
    vmove: { cat: 'voice', icon: 'fast', title: 'نقل عضو صوتياً', desc: 'ينقل عضو (موجود بفويس) إلى روم صوتي ثاني.', usage: '!vmove <@عضو> <#روم صوتي>', perm: P.MoveMembers, permName: 'Move Members', cd: 2 },
    vmoveall: { cat: 'voice', icon: 'fast', title: 'نقل كل اللي بالفويس', desc: 'ينقل كل اللي بالروم الصوتي (رومك الحالي، أو الأول لو حددت اثنين) إلى الروم الثاني.', usage: '!vmoveall [#من] <#إلى>', perm: P.MoveMembers, permName: 'Move Members', cd: 5 },
    vdeaf: { cat: 'voice', icon: 'eye', title: 'دفن صوتي', desc: 'يكتم السماع عن العضو (Server Deafen) وهو بالفويس.', punish: true, usage: '!vdeaf <@عضو | آيدي | رد> [رقم السبب | سبب]', perm: P.DeafenMembers, permName: 'Deafen Members', cd: 2 },
    uvdeaf: { cat: 'voice', icon: 'check', title: 'فك الدفن الصوتي', desc: 'يفك الدفن الصوتي عن العضو.', usage: '!uvdeaf <@عضو | آيدي | رد>', perm: P.DeafenMembers, permName: 'Deafen Members', cd: 2 },
    vlimit: { cat: 'voice', icon: 'users', title: 'حد أعضاء الروم الصوتي', desc: 'يعيّن الحد الأقصى لأعضاء الروم الصوتي (0 = بلا حد). بدون تحديد روم يستخدم رومك الحالي.', usage: '!vlimit <0-99> [#روم صوتي]', ...MC, cd: 3 },
    vlist: { cat: 'voice', icon: 'mic', title: 'مين بالفويس', desc: 'يعرض الرومات الصوتية اللي فيها أعضاء الآن ومن بداخلها.', usage: '!vlist', perm: null, cd: 8 },
    /* المستويات */
    setlevel: { cat: 'levels', icon: 'star', title: 'تعيين لفل', desc: 'يعيّن لفل عضو مباشرة (كتابي افتراضياً أو صوتي) ويعطيه رتب اللفل المستحقة.', usage: '!setlevel <@عضو> <اللفل> [voice]', perm: P.Administrator, permName: 'Administrator', cd: 2 },
    addxp: { cat: 'levels', icon: 'plus', title: 'إضافة XP', desc: 'يضيف خبرة XP لعضو (كتابي افتراضياً أو صوتي).', usage: '!addxp <@عضو> <العدد> [voice]', perm: P.Administrator, permName: 'Administrator', cd: 2 },
    removexp: { cat: 'levels', icon: 'minus', title: 'خصم XP', desc: 'يخصم خبرة XP من عضو (كتابي افتراضياً أو صوتي).', usage: '!removexp <@عضو> <العدد> [voice]', perm: P.Administrator, permName: 'Administrator', cd: 2 },
    resetlevel: { cat: 'levels', icon: 'refresh', title: 'تصفير لفل عضو', desc: 'يصفّر لفل وXP عضو: الكل افتراضياً، أو text / voice فقط.', usage: '!resetlevel <@عضو> [text | voice]', perm: P.Administrator, permName: 'Administrator', cd: 2 },
    xp: { cat: 'levels', icon: 'trend', title: 'لفل عضو', desc: 'يعرض لفل وXP وترتيب أي عضو (كتابي وصوتي). بدون تحديد يعرض لفلك.', usage: '!xp [@عضو | آيدي | رد]', perm: null, cd: 5 },
    /* العقوبات */
    timeout: { cat: 'punish', icon: 'hammer', title: 'تايم اوت', desc: 'تايم اوت رسمي من ديسكورد (يمنع الكتابة والفويس والتفاعل). الحد الأقصى 28 يوم.', punish: true, usage: '!timeout <@عضو> <المدة> [رقم السبب | سبب]', ...TM, cd: 2 },
    untimeout: { cat: 'punish', icon: 'check', title: 'فك التايم اوت', desc: 'يفك التايم اوت عن العضو.', usage: '!untimeout <@عضو | آيدي | رد>', ...TM, cd: 2 },
    tempban: { cat: 'punish', icon: 'noentry', title: 'باند مؤقت', desc: 'يبند العضو لمدة محددة وبعدها ينفك الباند تلقائياً (حتى لو انطفى البوت).', punish: true, usage: '!tempban <@عضو | آيدي> <المدة> [رقم السبب | سبب]', perm: P.BanMembers, permName: 'Ban Members', cd: 2 },
    softban: { cat: 'punish', icon: 'hammer', title: 'سوفت باند', desc: 'يبند العضو ويفكه مباشرة: يمسح رسائله آخر 7 أيام ويطرده بدون ما يبقى مبند.', punish: true, usage: '!softban <@عضو | آيدي> [رقم السبب | سبب]', perm: P.BanMembers, permName: 'Ban Members', cd: 2 },
    timeouts: { cat: 'punish', icon: 'hourglass', title: 'قائمة التايم اوت', desc: 'يعرض الأعضاء اللي عليهم تايم اوت الآن ومتى ينتهي.', usage: '!timeouts', ...TM, cd: 8 },
    /* الرتب */
    roles: { cat: 'roles', icon: 'tag', title: 'قائمة الرتب', desc: 'يعرض رتب السيرفر من الأعلى مع عدد أعضاء كل رتبة.', usage: '!roles', perm: null, cd: 8 },
    inrole: { cat: 'roles', icon: 'users', title: 'أعضاء الرتبة', desc: 'يعرض الأعضاء اللي عندهم رتبة معينة.', usage: '!inrole <@رتبة | آيدي | اسم>', perm: null, cd: 5 },
    roleinfo: { cat: 'roles', icon: 'clipboard', title: 'معلومات رتبة', desc: 'اللون • الترتيب • الأعضاء • المنشن • الصلاحيات المهمة.', usage: '!roleinfo <@رتبة | آيدي | اسم>', perm: null, cd: 5 },
    rolecolor: { cat: 'roles', icon: 'palette', title: 'تغيير لون رتبة', desc: 'يغيّر لون رتبة بكود HEX.', usage: '!rolecolor <@رتبة | اسم> <#لون>', ...MR, cd: 2 },
    rolename: { cat: 'roles', icon: 'pencil', title: 'تغيير اسم رتبة', desc: 'يغيّر اسم رتبة. المنشن أو الآيدي للرتبة، والاسم الجديد بعده.', usage: '!rolename <@رتبة | آيدي> <الاسم الجديد>', ...MR, cd: 2 },
    rdelete: { cat: 'roles', icon: 'trash', title: 'حذف رتبة', desc: 'يحذف رتبة بعد تأكيد.', usage: '!rdelete <@رتبة | آيدي | اسم>', ...MR, cd: 3 },
    roleall: { cat: 'roles', icon: 'sparkles', title: 'رتبة للجميع', desc: 'يعطي رتبة لكل الأعضاء (humans = البشر فقط، bots = البوتات، all = الكل) بعد تأكيد. ما يعطي رتب فيها صلاحيات إدارية.', usage: '!roleall <@رتبة | آيدي> [humans | bots | all]', perm: P.Administrator, permName: 'Administrator', cd: 30 },
    /* الترفيه */
    '8ball': { cat: 'fun', icon: 'sparkles', title: 'الكرة السحرية', desc: 'اسأل الكرة السحرية سؤال (نعم/لا) وتجاوبك.', usage: '!8ball <سؤالك>', perm: null, cd: 5 },
    coin: { cat: 'fun', icon: 'gold', title: 'رمي عملة', desc: 'يرمي عملة: صورة أو كتابة.', usage: '!coin', perm: null, cd: 3 },
    dice: { cat: 'fun', icon: 'puzzle', title: 'رمي نرد', desc: 'يرمي نرد من 1 إلى الرقم اللي تحدده (الافتراضي 6).', usage: '!dice [العدد]', perm: null, cd: 3 },
    choose: { cat: 'fun', icon: 'target', title: 'اختر لي', desc: 'يختار لك خيار من اللي تكتبه. افصل الخيارات بـ | أو ،', usage: '!choose <خيار1> | <خيار2> | ...', perm: null, cd: 3 },
    rate: { cat: 'fun', icon: 'star', title: 'تقييم', desc: 'يقيّم أي شي من 10 (نفس الكلمة تعطي نفس التقييم).', usage: '!rate <أي شي>', perm: null, cd: 4 },
    ship: { cat: 'fun', icon: 'hearts', title: 'نسبة الحب', desc: 'يقيس نسبة التوافق بين عضوين (أو بينك وبين عضو).', usage: '!ship <@عضو> [@عضو ثاني]', perm: null, cd: 5 },
    slap: { cat: 'fun', icon: 'exclaim', title: 'كف', desc: 'يعطي كف لعضو (مزح).', usage: '!slap [@عضو | رد على رسالته]', perm: null, cd: 5 },
    pat: { cat: 'fun', icon: 'teddy', title: 'تربيتة', desc: 'يربّت على راس عضو بحنية.', usage: '!pat [@عضو | رد على رسالته]', perm: null, cd: 5 },
    rps: { cat: 'fun', icon: 'flask', title: 'حجر ورقة مقص', desc: 'العب ضد البوت: حجر / ورقة / مقص.', usage: '!rps <حجر | ورقة | مقص>', perm: null, cd: 3 },
    iq: { cat: 'fun', icon: 'sparkles', title: 'نسبة الذكاء', desc: 'يقيس ذكاءك اليوم (مزح، يتغير كل يوم).', usage: '!iq [@عضو | رد على رسالته]', perm: null, cd: 5 },
  });
  const add = (cat, keys, desc) => { CATS[cat].order.push(...keys); if (desc) CATS[cat].desc = desc; };
  add('chat', ['nuke', 'rename', 'topic', 'pin', 'unpin', 'esnipe', 'clearbots', 'embed', 'poll'], 'حذف • قفل • إخفاء • تنظيف • تثبيت • إعلانات • تصويت');
  add('voice', ['vkick', 'vmove', 'vmoveall', 'vdeaf', 'uvdeaf', 'vlimit', 'vlist'], 'ميوت • دفن • طرد • نقل • حد الروم • الكاميرا');
  add('levels', ['xp', 'setlevel', 'addxp', 'removexp', 'resetlevel'], 'الرانك والتوب • التحكم بلفل وXP الأعضاء');
  add('punish', ['timeout', 'untimeout', 'tempban', 'softban', 'timeouts'], 'ميوت • تايم اوت • تحذير • طرد • باند • سجن');
  add('roles', ['roles', 'inrole', 'roleinfo', 'rolecolor', 'rolename', 'rdelete', 'roleall'], 'إعطاء • سحب • إدارة الرتب • رتب الصلاحيات');
  add('fun', ['8ball', 'coin', 'dice', 'choose', 'rate', 'ship', 'slap', 'pat', 'rps', 'iq'], 'ألعاب وتسلية • حضن • زواج • نسب');

  /* ═════════════ إدارة الشات ═════════════ */
  RUN.nuke = async (msg, args) => {
    const g = msg.guild, ch = chOf(msg, args) || msg.channel;
    if (![ChannelType.GuildText, ChannelType.GuildAnnouncement].includes(ch.type)) return void (await failR(msg, ':ic-cross: الأمر للرومات النصية فقط.'));
    if (isLogChannel(g, ch.id)) return void (await failR(msg, ':ic-noentry: ما أقدر أنظف روم لوقات البوت.'));
    const c = await confirm(msg, `راح أمسح **كل رسائل** <#${ch.id}> بالكامل (استنساخ الروم وحذف القديم). متأكد؟`);
    if (!c) return;
    try {
      const pos = ch.position, cfg = get(g.id);
      const nw = await ch.clone({ reason: auditReason(msg, 'nuke') });
      await nw.setPosition(pos).catch(() => {});
      let touched = false;
      if (cfg.textChannel === ch.id) { cfg.textChannel = nw.id; touched = true; }
      if (cfg.imageChannel === ch.id) { cfg.imageChannel = nw.id; touched = true; }
      if (cfg.leaveChannel === ch.id) { cfg.leaveChannel = nw.id; touched = true; }
      if (touched) saveCfg();
      await ch.delete(auditReason(msg, 'nuke'));
      await c.delete().catch(() => {});
      await nw.send(payload(card({ color: COLOR.bad, title: ':ic-trash: تم تنظيف الروم', head: `بواسطة <@${msg.author.id}>`, thumb: avatarOf(msg.author) }))).catch(() => {});
    } catch (e) { log('nuke', e.message); await c.delete().catch(() => {}); await failR(msg, ':ic-cross: فشل التنظيف — يحتاج البوت Manage Channels.'); }
  };
  RUN.rename = async (msg, args) => {
    const ch = chOf(msg, args) || msg.channel, name = noMentions(args).join(' ').trim();
    if (!name) return void (await usage(msg, 'rename'));
    const old = ch.name;
    try { await ch.setName(name.slice(0, 100), auditReason(msg, 'rename')); } catch { return void (await failR(msg, ':ic-cross: فشل — يحتاج البوت Manage Channels.')); }
    await done(msg, 'rename', COLOR.ok, ':ic-pencil: تم تغيير الاسم', `<#${ch.id}>`, [`**قبل:** \`${old}\``, `**بعد:** \`${ch.name}\``]);
  };
  RUN.topic = async (msg, args) => {
    const ch = chOf(msg, args) || msg.channel, txt = noMentions(args).join(' ').trim();
    if (!ch.setTopic) return void (await failR(msg, ':ic-cross: هذا الروم ما يدعم الوصف.'));
    try { await ch.setTopic(txt.slice(0, 1000) || null, auditReason(msg, 'topic')); } catch { return void (await failR(msg, ':ic-cross: فشل — يحتاج البوت Manage Channels.')); }
    await done(msg, 'topic', COLOR.ok, ':ic-memo: تم تحديث الوصف', `<#${ch.id}>`, [txt ? `> ${txt.slice(0, 500)}` : '*تم مسح الوصف*']);
  };
  RUN.pin = async (msg) => {
    let m = msg.reference?.messageId ? await msg.fetchReference().catch(() => null) : null;
    if (!m) m = (await msg.channel.messages.fetch({ limit: 2 }).catch(() => null))?.filter((x) => x.id !== msg.id).first();
    if (!m) return void (await failR(msg, ':ic-warn: رد على الرسالة اللي تبي تثبتها.'));
    try { await m.pin(auditReason(msg, 'pin')); } catch (e) { return void (await failR(msg, e.code === 30003 ? ':ic-warn: وصل الحد الأقصى للمثبتات (50).' : ':ic-cross: فشل التثبيت — يحتاج البوت صلاحية تثبيت الرسائل.')); }
    await okR(msg);
  };
  RUN.unpin = async (msg) => {
    const m = msg.reference?.messageId ? await msg.fetchReference().catch(() => null) : null;
    if (!m) return void (await failR(msg, ':ic-warn: رد على الرسالة المثبتة.'));
    try { await m.unpin(auditReason(msg, 'unpin')); } catch { return void (await failR(msg, ':ic-cross: فشل — الرسالة مو مثبتة أو ما عندي صلاحية.')); }
    await okR(msg);
  };

  /* esnipe: كاش بسيط للرسائل + آخر تعديل بكل روم */
  const msgCache = new Map(), esnipes = new Map();
  client.on(Events.MessageCreate, (m) => {
    if (!m.guild || m.author?.bot || !m.content) return;
    msgCache.set(m.id, { c: m.content.slice(0, 1000), a: m.author.id });
    if (msgCache.size > 2000) msgCache.delete(msgCache.keys().next().value);
  });
  client.on(Events.MessageUpdate, (o, n) => {
    try {
      if (!n.guild || n.author?.bot) return;
      const prev = msgCache.get(n.id), before = o.partial || o.content == null ? prev?.c : o.content, after = n.content;
      if (after != null) msgCache.set(n.id, { c: after.slice(0, 1000), a: n.author?.id || prev?.a });
      const aid = n.author?.id || prev?.a;
      if (before == null || after == null || before === after || !aid) return;
      esnipes.set(n.channelId, { a: aid, b: before.slice(0, 900), n: after.slice(0, 900), t: Date.now(), url: n.url });
      if (esnipes.size > 500) esnipes.delete(esnipes.keys().next().value);
    } catch (e) { log('esnipe', e.message); }
  });
  RUN.esnipe = async (msg) => {
    const s = esnipes.get(msg.channelId);
    if (!s) return void (await notice(msg, ':ic-warn: ما في رسائل معدّلة بهذا الروم.'));
    const u = await client.users.fetch(s.a).catch(() => null);
    await say(msg, 'esnipe', payload(card({
      color: COLOR.main, title: ':ic-pencil: آخر رسالة معدّلة', thumb: u ? avatarOf(u) : undefined,
      lines: [`:ic-user: **الكاتب:** <@${s.a}>`, `:ic-calendar: **تعدّلت:** ${ts(s.t, 'R')} • [الرسالة](${s.url})`, '', '**قبل:**', ...s.b.split('\n').map((l) => `> ${l}`), '**بعد:**', ...s.n.split('\n').map((l) => `> ${l}`)],
    })));
  };

  RUN.clearbots = async (msg, args) => {
    const n = clamp(parseInt(args[0], 10) || 50, 1, 100);
    const list = (await msg.channel.messages.fetch({ limit: 100 }).catch(() => null))?.filter((m) => m.author.bot && m.id !== msg.id).first(n);
    if (!list?.length) return void (await notice(msg, ':ic-warn: ما لقيت رسائل بوتات بآخر الرسائل.'));
    if (list.length ?? list.size) client.noteBulk?.(msg.channel.id, msg.author.id, [...list.values?.() ?? list]);
    const r = await msg.channel.bulkDelete(list, true).catch(() => null);
    if (!r) return void (await failR(msg, ':ic-cross: فشل الحذف — يحتاج البوت Manage Messages.'));
    await notice(msg, `:ic-check: تم حذف **${r.size}** رسالة بوتات.`, 4, COLOR.ok);
  };
  RUN.embed = async (msg, args, raw) => {
    const ch = chOf(msg, args) || msg.channel;
    const body = raw.replace(/<#\d{17,20}>/, '').trim(), i = body.indexOf('|');
    const title = (i < 0 ? '' : body.slice(0, i)).trim().slice(0, 200), text = (i < 0 ? body : body.slice(i + 1)).trim().slice(0, 3500);
    if (!text) return void (await usage(msg, 'embed'));
    const me = msg.guild.members.me;
    if (!ch.permissionsFor(me)?.has([P.ViewChannel, P.SendMessages])) return void (await failR(msg, `:ic-cross: ما أقدر أرسل بـ <#${ch.id}>.`));
    const p = payload(card({ color: 0xe8642c, title: title || ':ic-sparkles: إعلان', lines: [text], footer: `بواسطة ${msg.author.username}` }));
    await ch.send(p).catch((e) => log('embed', e.message));
    if (ch.id === msg.channelId) msg.delete().catch(() => {}); else await okR(msg);
  };
  const NUM = ['1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣', '6️⃣', '7️⃣', '8️⃣', '9️⃣'];
  RUN.poll = async (msg, args, raw) => {
    const parts = raw.split('|').map((x) => x.trim()).filter(Boolean), q = parts.shift();
    if (!q) return void (await usage(msg, 'poll'));
    const opts = parts.slice(0, 9), yn = !opts.length;
    const lines = yn ? ['✅ نعم', '❌ لا'] : opts.map((o, i) => `${NUM[i]} ${o.slice(0, 200)}`);
    const sent = await msg.channel.send(payload(card({ color: COLOR.main, title: `:ic-chart: ${q.slice(0, 250)}`, lines, footer: `تصويت من ${msg.author.username}` }))).catch(() => null);
    if (!sent) return;
    msg.delete().catch(() => {});
    for (const e of yn ? ['✅', '❌'] : opts.map((_, i) => NUM[i])) await sent.react(e).catch(() => {});
  };

  /* ═════════════ الصوت ═════════════ */
  RUN.vkick = async (msg, args) => {
    const t = await target(msg, args);
    if (!t) return;
    if (!t.member.voice?.channelId) return void (await failR(msg, ':ic-warn: العضو مو بفويس.'));
    const r = await readReason(msg, 'vkick', t.rest, false); if (!r) return;
    const from = t.member.voice.channelId;
    try { await t.member.voice.disconnect(auditReason(msg, r.reason)); } catch { return void (await failR(msg, ':ic-cross: فشل — يحتاج البوت Move Members.')); }
    await done(msg, 'vkick', COLOR.warn, ':ic-kick: تم الطرد من الفويس', `<@${t.user.id}>`, [`:ic-scroll: **السبب:** ${r.reason}`, `:ic-hash: **الروم:** <#${from}>`, `:ic-user: **بواسطة:** <@${msg.author.id}>`], avatarOf(t.user));
  };
  const voiceCh = (g, id) => { const c = g.channels.cache.get(id); return c?.isVoiceBased?.() ? c : null; };
  RUN.vmove = async (msg, args) => {
    const t = await target(msg, args, { self: true });
    if (!t) return;
    const to = chOf(msg, t.rest);
    if (!to || !to.isVoiceBased?.()) return void (await usage(msg, 'vmove'));
    if (!t.member.voice?.channelId) return void (await failR(msg, ':ic-warn: العضو مو بفويس.'));
    const from = t.member.voice.channelId;
    try { await t.member.voice.setChannel(to, auditReason(msg, 'vmove')); } catch { return void (await failR(msg, ':ic-cross: فشل — يحتاج البوت Move Members ورؤية الروم.')); }
    await done(msg, 'vmove', COLOR.ok, ':ic-fast: تم النقل', `<@${t.user.id}>`, [`:ic-hash: **من:** <#${from}>`, `:ic-hash: **إلى:** <#${to.id}>`, `:ic-user: **بواسطة:** <@${msg.author.id}>`], avatarOf(t.user));
  };
  RUN.vmoveall = async (msg, args) => {
    const g = msg.guild, ids = args.map((x) => /^<#(\d{17,20})>$/.exec(x)?.[1]).filter(Boolean);
    const to = voiceCh(g, ids[ids.length - 1]), from = ids.length > 1 ? voiceCh(g, ids[0]) : msg.member.voice?.channel;
    if (!to || !from) return void (await failR(msg, ':ic-warn: ادخل روم صوتي أول (أو حدد الروم المصدر) وحدد الروم الهدف.\n**الاستخدام:** `!vmoveall [#من] <#إلى>`'));
    if (from.id === to.id) return void (await failR(msg, ':ic-cross: الروم المصدر والهدف نفس الشي.'));
    let ok = 0, bad = 0;
    for (const m of [...from.members.values()]) { await m.voice.setChannel(to, auditReason(msg, 'vmoveall')).then(() => ok++).catch(() => bad++); await sleep(150); }
    await done(msg, 'vmoveall', ok ? COLOR.ok : COLOR.warn, ':ic-fast: نقل جماعي', `<#${from.id}> ➜ <#${to.id}>`, [`:ic-check: **نُقل:** \`${ok}\``, ...(bad ? [`:ic-cross: **فشل:** \`${bad}\``] : []), `:ic-user: **بواسطة:** <@${msg.author.id}>`]);
  };
  const deaf = (on) => async (msg, args) => {
    const t = await target(msg, args);
    if (!t) return;
    if (!t.member.voice?.channelId) return void (await failR(msg, ':ic-warn: العضو مو بفويس.'));
    const r = on ? await readReason(msg, 'vdeaf', t.rest, false) : { reason: 'uvdeaf' };
    if (!r) return;
    try { await t.member.voice.setDeaf(on, auditReason(msg, r.reason)); } catch { return void (await failR(msg, ':ic-cross: فشل — يحتاج البوت Deafen Members.')); }
    if (on) hist.record(msg.guild.id, t.user.id, 'vdeaf', msg.author.id, r.reason, 0);
    await done(msg, on ? 'vdeaf' : 'uvdeaf', on ? COLOR.warn : COLOR.ok, on ? ':ic-eye: تم الدفن الصوتي' : ':ic-check: تم فك الدفن الصوتي', `<@${t.user.id}>`, [...(on ? [`:ic-scroll: **السبب:** ${r.reason}`] : []), `:ic-user: **بواسطة:** <@${msg.author.id}>`], avatarOf(t.user));
  };
  RUN.vdeaf = deaf(true); RUN.uvdeaf = deaf(false);
  RUN.vlimit = async (msg, args) => {
    const n = parseInt(args.find((x) => /^\d{1,2}$/.test(x)), 10);
    if (!Number.isFinite(n)) return void (await usage(msg, 'vlimit'));
    const ch = chOf(msg, args) || msg.member.voice?.channel;
    if (!ch?.isVoiceBased?.()) return void (await failR(msg, ':ic-warn: ادخل روم صوتي أو حدده بمنشن.'));
    try { await ch.setUserLimit(clamp(n, 0, 99), auditReason(msg, 'vlimit')); } catch { return void (await failR(msg, ':ic-cross: فشل — يحتاج البوت Manage Channels.')); }
    await done(msg, 'vlimit', COLOR.ok, ':ic-users: تم تعديل الحد', `<#${ch.id}>`, [`**الحد الجديد:** ${n ? `\`${n}\` أعضاء` : 'بلا حد'}`]);
  };
  RUN.vlist = async (msg) => {
    const chs = [...msg.guild.channels.cache.filter((c) => c.isVoiceBased?.() && c.members.size).values()].sort((x, y) => y.members.size - x.members.size);
    if (!chs.length) return void (await notice(msg, ':ic-warn: ما أحد بالفويس الحين.'));
    const total = chs.reduce((s, c) => s + c.members.size, 0);
    const lines = chs.slice(0, 12).map((c) => `:ic-mic: <#${c.id}> — \`${c.members.size}\`\n${[...c.members.values()].slice(0, 10).map((m) => `<@${m.id}>`).join(' ')}${c.members.size > 10 ? ` +${c.members.size - 10}` : ''}`);
    await say(msg, 'vlist', payload(card({ title: ':ic-mic: الفويس الآن', head: `**${total}** عضو بـ **${chs.length}** روم`, lines })));
  };

  /* ═════════════ المستويات ═════════════ */
  const lvType = (x) => (/^(v|voice|صوتي|فويس)$/i.test(x || '') ? 'voice' : 'text');
  const LVN = { text: 'الكتابي', voice: 'الصوتي' };
  const xpFor = (n) => { let s = 0; for (let i = 0; i < n; i++) s += lv.need(i); return s; };
  const lvUserOf = (gid, uid) => lv.user(gid, uid);
  async function lvTarget(msg, args, key) {
    if (!lv) { await failR(msg, ':ic-cross: نظام اللفل غير متوفر.'); return null; }
    const t = await target(msg, args, { self: true });
    if (!t) return null;
    if (t.user.bot) { await failR(msg, ':ic-cross: البوتات ما لها لفل.'); return null; }
    return t;
  }
  async function afterLevel(t, g, type, u) {
    const L0 = lvCfg(get(g.id)), k = type[0];
    lv.save();
    if (t.member) await lv.rewards(t.member, type, lv.info(u[k]).level, L0).catch(() => {});
  }
  const lvCard = (msg, key, t, type, u, extra) => {
    const k = type[0], i = lv.info(u[k]);
    return done(msg, key, COLOR.ok, ':ic-star: تم التعديل', `<@${t.user.id}>`, [`**النوع:** ${LVN[type]}`, `**اللفل الآن:** \`${i.level}\` • **XP:** \`${u[k]}\``, ...(extra || []), `:ic-user: **بواسطة:** <@${msg.author.id}>`], avatarOf(t.user));
  };
  RUN.setlevel = async (msg, args) => {
    const t = await lvTarget(msg, args); if (!t) return;
    const n = parseInt(t.rest[0], 10);
    if (!Number.isFinite(n) || n < 0 || n > 500) return void (await failR(msg, ':ic-warn: اللفل لازم رقم من 0 إلى 500.\n**الاستخدام:** `!setlevel <@عضو> <اللفل> [voice]`'));
    const type = lvType(t.rest[1]), u = lvUserOf(msg.guild.id, t.user.id), k = type[0];
    u[k] = xpFor(n);
    if (type === 'voice') u.vm = Math.round(u.v / (lvCfg(get(msg.guild.id)).voiceXp || 10));
    await afterLevel(t, msg.guild, type, u);
    await lvCard(msg, 'setlevel', t, type, u);
  };
  const xpOp = (sign, key) => async (msg, args) => {
    const t = await lvTarget(msg, args); if (!t) return;
    const n = parseInt(t.rest[0], 10);
    if (!Number.isFinite(n) || n <= 0 || n > 1e7) return void (await failR(msg, `:ic-warn: العدد لازم رقم موجب.\n**الاستخدام:** \`${DEFS[key].usage}\``));
    const type = lvType(t.rest[1]), u = lvUserOf(msg.guild.id, t.user.id), k = type[0];
    u[k] = Math.max(0, (u[k] || 0) + sign * n);
    await afterLevel(t, msg.guild, type, u);
    await lvCard(msg, key, t, type, u, [`**${sign > 0 ? 'أُضيف' : 'خُصم'}:** \`${n}\` XP`]);
  };
  RUN.addxp = xpOp(1, 'addxp'); RUN.removexp = xpOp(-1, 'removexp');
  RUN.resetlevel = async (msg, args) => {
    const t = await lvTarget(msg, args); if (!t) return;
    const w = (t.rest[0] || 'all').toLowerCase(), u = lvUserOf(msg.guild.id, t.user.id);
    const text = w === 'all' || /^(t|text|كتابي)$/.test(w), voice = w === 'all' || /^(v|voice|صوتي)$/.test(w);
    if (!text && !voice) return void (await usage(msg, 'resetlevel'));
    if (text) u.t = 0;
    if (voice) { u.v = 0; u.vm = 0; }
    lv.save();
    await done(msg, 'resetlevel', COLOR.warn, ':ic-refresh: تم التصفير', `<@${t.user.id}>`, [`**المصفّر:** ${text && voice ? 'الكتابي والصوتي' : text ? 'الكتابي' : 'الصوتي'}`, `:ic-user: **بواسطة:** <@${msg.author.id}>`], avatarOf(t.user));
  };
  RUN.xp = async (msg, args) => {
    if (!lv) return void (await failR(msg, ':ic-cross: نظام اللفل غير متوفر.'));
    const id = idsFrom(args)[0] || (await refUser(msg))?.id || msg.author.id;
    const user = await client.users.fetch(id).catch(() => null);
    if (!user || user.bot) return void (await failR(msg, ':ic-cross: ما لقيت العضو.'));
    const all = lv.db[msg.guild.id] || {}, u = all[id] || { t: 0, v: 0 };
    const mem = await msg.guild.members.fetch(id).catch(() => null);
    const sec = (type) => {
      const k = type[0], i = lv.info(u[k] || 0), rk = 1 + Object.values(all).filter((o) => (o[k] || 0) > (u[k] || 0)).length;
      return `${type === 'voice' ? ':ic-mic:' : ':ic-chat:'} **${LVN[type]}** — لفل \`${i.level}\` • #${rk}\n${bar((i.cur / i.need) * 100)} \`${i.cur}/${i.need}\` XP`;
    };
    await say(msg, 'xp', payload(card({ title: `:ic-star: لفل ${mem?.displayName || user.username}`, thumb: avatarOf(user), lines: [sec('text'), '', sec('voice')] })));
  };

  /* ═════════════ العقوبات ═════════════ */
  RUN.timeout = async (msg, args) => {
    const t = await target(msg, args, { manage: false }); if (!t) return;
    if (!t.member.moderatable) return void (await failR(msg, ':ic-cross: ما أقدر أعطيه تايم اوت (رتبة البوت أقل أو ناقص Moderate Members).'));
    const r = await readReason(msg, 'timeout', t.rest, true); if (!r) return;
    if (!r.dur) return void (await failR(msg, `:ic-warn: حدد المدة: ${DUR_HELP}\n**الاستخدام:** \`${DEFS.timeout.usage}\``));
    const ms = Math.min(r.dur, 28 * 864e5 - 6e4), reason = r.reason;
    try { await t.member.timeout(ms, auditReason(msg, reason)); } catch { return void (await failR(msg, ':ic-cross: فشل التايم اوت — تحقق من صلاحيات ورتبة البوت.')); }
    const u = Date.now() + ms;
    hist.record(msg.guild.id, t.user.id, 'timeout', msg.author.id, reason, ms);
    await done(msg, 'timeout', COLOR.warn, ':ic-hourglass: تايم اوت', `<@${t.user.id}>`, [`:ic-scroll: **السبب:** ${reason}`, `:ic-hourglass: **المدة:** ${human(ms)}`, `:ic-calendar: **ينتهي:** ${ts(u)} • ${ts(u, 'R')}`, `:ic-user: **بواسطة:** <@${msg.author.id}>`], avatarOf(t.user));
  };
  RUN.untimeout = async (msg, args) => {
    const t = await target(msg, args); if (!t) return;
    if (!t.member.isCommunicationDisabled()) return void (await failR(msg, ':ic-warn: العضو ما عليه تايم اوت.'));
    try { await t.member.timeout(null, auditReason(msg, 'untimeout')); } catch { return void (await failR(msg, ':ic-cross: فشل — تحقق من صلاحيات ورتبة البوت.')); }
    await done(msg, 'untimeout', COLOR.ok, ':ic-check: تم فك التايم اوت', `<@${t.user.id}>`, [`:ic-user: **بواسطة:** <@${msg.author.id}>`], avatarOf(t.user));
  };
  const dmTry = (user, text) => user.send({ content: text }).then(() => true).catch(() => false);
  RUN.tempban = async (msg, args) => {
    const t = await target(msg, args, { member: false }); if (!t) return;
    if (t.member && !t.member.bannable) return void (await failR(msg, ':ic-cross: ما أقدر أبند هذا العضو (رتبة البوت أقل أو ناقص Ban Members).'));
    const r = await readReason(msg, 'tempban', t.rest, true); if (!r) return;
    const d = r.dur;
    if (!d) return void (await failR(msg, `:ic-warn: حدد مدة الباند: ${DUR_HELP}\n**الاستخدام:** \`${DEFS.tempban.usage}\``));
    const g = msg.guild, reason = r.reason;
    if (await g.bans.fetch(t.user.id).catch(() => null)) return void (await failR(msg, ':ic-warn: العضو مبند من قبل.'));
    const dm = t.member ? await dmTry(t.user, `:ic-hammer: تم حظرك مؤقتاً من **${g.name}** لمدة ${human(d)}\n**السبب:** ${reason}`) : false;
    try { await g.members.ban(t.user.id, { reason: auditReason(msg, `tempban ${human(d)}: ${reason}`) }); } catch { return void (await failR(msg, ':ic-cross: فشل الباند — تحقق من صلاحيات ورتبة البوت.')); }
    const u = Date.now() + d;
    G(g.id).tempbans[t.user.id] = u; save();
    hist.record(g.id, t.user.id, 'tempban', msg.author.id, reason, d);
    await done(msg, 'tempban', COLOR.bad, ':ic-noentry: باند مؤقت', `<@${t.user.id}> • \`${t.user.id}\``, [`:ic-scroll: **السبب:** ${reason}`, `:ic-hourglass: **المدة:** ${human(d)}`, `:ic-calendar: **ينفك:** ${ts(u)} • ${ts(u, 'R')}`, `:ic-user: **بواسطة:** <@${msg.author.id}>`, t.member ? (dm ? ':ic-check: وصلته رسالة خاصة.' : ':ic-noentry: خاصه مغلق.') : ':ic-warn: العضو خارج السيرفر (باند بالآيدي).'], avatarOf(t.user));
  };
  async function sweepTempbans() {
    const now = Date.now();
    for (const [gid, d] of Object.entries(db)) {
      const g = client.guilds.cache.get(gid);
      if (!g) continue;
      for (const [uid, until] of Object.entries(d.tempbans || {})) {
        if (until > now) continue;
        try { await g.members.unban(uid, 'Tempban expired'); } catch (e) { if (e.code !== 10026 && e.code !== 10013) continue; } // 10026 = مو مبند (انفك يدوياً)
        delete d.tempbans[uid]; save();
      }
    }
  }
  client.once(Events.ClientReady, () => { sweepTempbans().catch(() => {}); });
  setInterval(() => sweepTempbans().catch((e) => log('tempban', e.message)), 30000).unref?.();
  RUN.softban = async (msg, args) => {
    const t = await target(msg, args, { member: false }); if (!t) return;
    if (t.member && !t.member.bannable) return void (await failR(msg, ':ic-cross: ما أقدر أبند هذا العضو (رتبة البوت أقل أو ناقص Ban Members).'));
    const r = await readReason(msg, 'softban', t.rest, false); if (!r) return;
    const g = msg.guild, reason = r.reason;
    if (await g.bans.fetch(t.user.id).catch(() => null)) return void (await failR(msg, ':ic-warn: العضو مبند أصلاً.'));
    try {
      await g.members.ban(t.user.id, { deleteMessageSeconds: 604800, reason: auditReason(msg, `softban: ${reason}`) });
      await g.members.unban(t.user.id, 'softban');
    } catch { return void (await failR(msg, ':ic-cross: فشل السوفت باند — تحقق من صلاحيات ورتبة البوت.')); }
    hist.record(g.id, t.user.id, 'softban', msg.author.id, reason, 0);
    await done(msg, 'softban', COLOR.warn, ':ic-hammer: سوفت باند', `<@${t.user.id}>`, [`:ic-scroll: **السبب:** ${reason}`, ':ic-trash: تم مسح رسائله (آخر 7 أيام) وطرده.', `:ic-user: **بواسطة:** <@${msg.author.id}>`], avatarOf(t.user));
  };
  RUN.timeouts = async (msg) => {
    const g = msg.guild;
    if (g.memberCount <= 5000) await g.members.fetch().catch(() => {});
    const list = [...g.members.cache.filter((m) => m.isCommunicationDisabled()).values()].sort((x, y) => x.communicationDisabledUntilTimestamp - y.communicationDisabledUntilTimestamp);
    if (!list.length) return void (await notice(msg, ':ic-check: ما أحد عليه تايم اوت الحين.', 5, COLOR.ok));
    await say(msg, 'timeouts', payload(card({ color: COLOR.warn, title: ':ic-hourglass: التايم اوت الحالي', head: `**${list.length}** عضو`, lines: list.slice(0, 25).map((m) => `<@${m.id}> — ينتهي ${ts(m.communicationDisabledUntilTimestamp, 'R')}`) })));
  };

  /* ═════════════ الرتب ═════════════ */
  function findRole(g, args) {
    const txt = args.join(' ').trim();
    if (!txt) return null;
    const id = /^<@&(\d{17,20})>$/.exec(args[0])?.[1] || (/^\d{17,20}$/.test(args[0]) ? args[0] : null);
    if (id) return g.roles.cache.get(id) || null;
    const low = txt.toLowerCase();
    return g.roles.cache.find((r) => r.name.toLowerCase() === low) || g.roles.cache.find((r) => r.name.toLowerCase().includes(low)) || null;
  }
  const DANGER = ['Administrator', 'ManageGuild', 'ManageRoles', 'ManageChannels', 'BanMembers', 'KickMembers', 'ManageWebhooks', 'ManageMessages', 'MentionEveryone', 'ModerateMembers'];
  const dangerOf = (r) => DANGER.filter((k) => r.permissions.has(P[k]));
  /* هل المنفذ يقدر يتحكم بالرتبة (أقل من رتبته) + البوت يقدر عليها */
  function roleGuard(msg, role) {
    const g = msg.guild, sup = trust.isOwner(msg.author.id) || msg.author.id === g.ownerId;
    if (role.id === g.id) return ':ic-cross: ما تقدر تعدّل رتبة @everyone.';
    if (role.managed) return ':ic-cross: هذي رتبة بوت/بوست (مُدارة) ما تنعدّل.';
    if (!sup && role.position >= msg.member.roles.highest.position) return ':ic-cross: هذي الرتبة أعلى منك أو تساوي رتبتك.';
    if (!role.editable) return ':ic-cross: رتبة البوت أقل من هذي الرتبة (ارفع رتبة البوت).';
    return null;
  }
  const needRole = async (msg, args, key) => {
    const r = findRole(msg.guild, args);
    if (!r) { await failR(msg, `:ic-warn: ما لقيت الرتبة.\n**الاستخدام:** \`${DEFS[key].usage}\``); return null; }
    return r;
  };
  RUN.roles = async (msg) => {
    const g = msg.guild;
    if (g.memberCount <= 3000) await g.members.fetch().catch(() => {});
    const list = [...g.roles.cache.filter((r) => r.id !== g.id).sort((x, y) => y.position - x.position).values()];
    const lines = list.slice(0, 30).map((r) => `<@&${r.id}> — \`${r.members.size}\``);
    await say(msg, 'roles', payload(card({ title: ':ic-tag: رتب السيرفر', head: `**${list.length}** رتبة${list.length > 30 ? ' (أعلى 30)' : ''}`, lines: lines.length ? lines : ['*لا رتب*'] })));
  };
  RUN.inrole = async (msg, args) => {
    const r = await needRole(msg, args, 'inrole'); if (!r) return;
    if (msg.guild.memberCount <= 5000) await msg.guild.members.fetch().catch(() => {});
    const ms = [...r.members.values()];
    await say(msg, 'inrole', payload(card({ color: r.color || COLOR.main, title: ':ic-users: أعضاء الرتبة', head: `<@&${r.id}> — **${ms.length}** عضو`, lines: [ms.length ? ms.slice(0, 40).map((m) => `<@${m.id}>`).join(' ') + (ms.length > 40 ? ` +${ms.length - 40}` : '') : '*لا أحد*'] })));
  };
  RUN.roleinfo = async (msg, args) => {
    const r = await needRole(msg, args, 'roleinfo'); if (!r) return;
    if (msg.guild.memberCount <= 5000) await msg.guild.members.fetch().catch(() => {});
    const d = dangerOf(r);
    await say(msg, 'roleinfo', payload(card({
      color: r.color || COLOR.main, title: ':ic-clipboard: معلومات الرتبة', head: `<@&${r.id}> • \`${r.id}\``,
      lines: [`:ic-tag: **الاسم:** ${r.name}`, `:ic-palette: **اللون:** \`${r.hexColor}\``, `:ic-trend: **الترتيب:** \`${r.position}\``, `:ic-users: **الأعضاء:** \`${r.members.size}\``,
        `:ic-bell: **منشن:** ${r.mentionable ? 'نعم' : 'لا'} • **منفصلة بالقائمة:** ${r.hoist ? 'نعم' : 'لا'} • **مُدارة:** ${r.managed ? 'نعم' : 'لا'}`,
        `:ic-calendar: **أنشئت:** ${ts(r.createdTimestamp)} • ${ts(r.createdTimestamp, 'R')}`,
        `:ic-shield: **صلاحيات مهمة:** ${d.length ? d.map((x) => `\`${x}\``).join(' ') : '`لا يوجد`'}`],
    })));
  };
  RUN.rolecolor = async (msg, args) => {
    const hex = args.find((x) => /^#?[0-9a-f]{6}$/i.test(x));
    if (!hex) return void (await usage(msg, 'rolecolor'));
    const r = await needRole(msg, args.filter((x) => x !== hex), 'rolecolor'); if (!r) return;
    const e = roleGuard(msg, r); if (e) return void (await failR(msg, e));
    const old = r.hexColor;
    try { await r.setColor(`#${hex.replace('#', '')}`, auditReason(msg, 'rolecolor')); } catch { return void (await failR(msg, ':ic-cross: فشل تغيير اللون.')); }
    await done(msg, 'rolecolor', r.color || COLOR.ok, ':ic-palette: تم تغيير اللون', `<@&${r.id}>`, [`**قبل:** \`${old}\``, `**بعد:** \`${r.hexColor}\``]);
  };
  RUN.rolename = async (msg, args) => {
    const m = /^<@&(\d{17,20})>$/.exec(args[0] || '') || /^(\d{17,20})$/.exec(args[0] || '');
    const r = m ? msg.guild.roles.cache.get(m[1]) : null, name = args.slice(1).join(' ').trim().slice(0, 100);
    if (!r || !name) return void (await usage(msg, 'rolename'));
    const e = roleGuard(msg, r); if (e) return void (await failR(msg, e));
    const old = r.name;
    try { await r.setName(name, auditReason(msg, 'rolename')); } catch { return void (await failR(msg, ':ic-cross: فشل تغيير الاسم.')); }
    await done(msg, 'rolename', COLOR.ok, ':ic-pencil: تم تغيير الاسم', `<@&${r.id}>`, [`**قبل:** \`${old}\``, `**بعد:** \`${r.name}\``]);
  };
  RUN.rdelete = async (msg, args) => {
    const r = await needRole(msg, args, 'rdelete'); if (!r) return;
    const e = roleGuard(msg, r); if (e) return void (await failR(msg, e));
    const c = await confirm(msg, `راح أحذف الرتبة **${r.name}** (\`${r.members.size}\` عضو). متأكد؟`);
    if (!c) return;
    const name = r.name;
    try { await r.delete(auditReason(msg, 'rdelete')); } catch { await c.delete().catch(() => {}); return void (await failR(msg, ':ic-cross: فشل الحذف.')); }
    await c.delete().catch(() => {});
    await done(msg, 'rdelete', COLOR.bad, ':ic-trash: تم حذف الرتبة', `\`${name}\``, [`:ic-user: **بواسطة:** <@${msg.author.id}>`]);
  };
  const busyAll = new Set();
  RUN.roleall = async (msg, args) => {
    const g = msg.guild, mode = (args.find((x) => /^(humans|bots|all)$/i.test(x)) || 'humans').toLowerCase();
    const r = await needRole(msg, args.filter((x) => !/^(humans|bots|all)$/i.test(x)), 'roleall'); if (!r) return;
    const e = roleGuard(msg, r); if (e) return void (await failR(msg, e));
    const d = dangerOf(r);
    if (d.length) return void (await failR(msg, `:ic-noentry: ما أعطي رتبة فيها صلاحيات خطيرة لكل الأعضاء: ${d.map((x) => `\`${x}\``).join(' ')}`));
    if (busyAll.has(g.id)) return void (await failR(msg, ':ic-hourglass: في عملية roleall شغّالة الحين، انتظر تخلص.'));
    await g.members.fetch().catch(() => {});
    const todo = [...g.members.cache.filter((m) => !m.roles.cache.has(r.id) && (mode === 'all' || (mode === 'bots' ? m.user.bot : !m.user.bot))).values()];
    if (!todo.length) return void (await failR(msg, ':ic-warn: كل الأعضاء المطلوبين عندهم الرتبة أصلاً.'));
    const c = await confirm(msg, `راح أعطي <@&${r.id}> لـ **${todo.length}** عضو (${mode === 'all' ? 'الكل' : mode === 'bots' ? 'البوتات' : 'البشر'}). يأخذ حوالي ${human(todo.length * 450)}. متأكد؟`, 25);
    if (!c) return;
    busyAll.add(g.id);
    await c.edit(payload(card({ color: COLOR.warn, title: ':ic-hourglass: جاري التنفيذ...', head: `أعطي <@&${r.id}> لـ ${todo.length} عضو` }))).catch(() => {});
    let ok = 0, bad = 0;
    try { for (const m of todo) { await m.roles.add(r, auditReason(msg, 'roleall')).then(() => ok++).catch(() => bad++); await sleep(450); } } finally { busyAll.delete(g.id); }
    await c.delete().catch(() => {});
    if (ok) await okR(msg);   // إعطاء → صح أخضر
    await done(msg, 'roleall', ok ? COLOR.ok : COLOR.bad, ':ic-check: انتهى roleall', `<@&${r.id}>`, [`:ic-check: **نجح:** \`${ok}\``, ...(bad ? [`:ic-cross: **فشل:** \`${bad}\``] : []), `:ic-user: **بواسطة:** <@${msg.author.id}>`]);
  };

  /* ═════════════ الترفيه ═════════════ */
  const mention = async (msg, args) => {
    const id = idsFrom(args)[0] || (await refUser(msg))?.id;
    return id || null;
  };
  const BALL = {
    yes: ['أكيد :ic-check:', 'إي نعم، لا تشك', 'مضمونة 100%', 'الأمور تبشّر بالخير', 'بدون أدنى شك', 'نعم وبقوة'],
    maybe: ['مدري، اسأل بعدين', 'الغيب عند الله', 'يمكن، يمكن لا', 'ركّز واسأل مرة ثانية', 'الوضع ضبابي هسه'],
    no: ['لا والله', 'ولا بالأحلام', 'مصادري تقول لا', 'لا تعتمد عليها', 'احلم', 'لا :ic-cross:'],
  };
  RUN['8ball'] = async (msg, args) => {
    if (!args.length) return void (await usage(msg, '8ball'));
    const k = pick(['yes', 'yes', 'maybe', 'no', 'no']);
    await say(msg, '8ball', payload(card({ color: k === 'yes' ? COLOR.ok : k === 'no' ? COLOR.bad : COLOR.warn, title: ':ic-sparkles: الكرة السحرية', lines: [`**السؤال:** ${args.join(' ').slice(0, 300)}`, `**الجواب:** ${pick(BALL[k])}`] })));
  };
  RUN.coin = async (msg) => say(msg, 'coin', payload(card({ color: 0xe8c47a, title: ':ic-gold: رمي عملة', head: `طلعت **${Math.random() < 0.5 ? 'صورة' : 'كتابة'}**` })));
  RUN.dice = async (msg, args) => {
    const n = clamp(parseInt(args[0], 10) || 6, 2, 1000);
    await say(msg, 'dice', payload(card({ title: ':ic-puzzle: رمي نرد', head: `النرد (1-${n}) طلع **${rnd(1, n)}**` })));
  };
  RUN.choose = async (msg, args, raw) => {
    const opts = raw.split(/[|،,]| أو /).map((x) => x.trim()).filter(Boolean).slice(0, 25);
    if (opts.length < 2) return void (await usage(msg, 'choose'));
    await say(msg, 'choose', payload(card({ title: ':ic-target: اخترت لك', head: `**${pick(opts)}**`, lines: [`-# من بين ${opts.length} خيارات`] })));
  };
  RUN.rate = async (msg, args, raw) => {
    if (!raw) return void (await usage(msg, 'rate'));
    const n = hash(raw.toLowerCase()) % 11;
    await say(msg, 'rate', payload(card({ color: n >= 7 ? COLOR.ok : n >= 4 ? COLOR.warn : COLOR.bad, title: ':ic-star: التقييم', head: `**${raw.slice(0, 100)}**`, lines: [`${bar(n * 10, 10)} **${n}/10**`] })));
  };
  RUN.ship = async (msg, args) => {
    const ids = [...new Set(idsFrom(args))];
    if (!ids.length && msg.reference?.messageId) { const u = await refUser(msg); if (u) ids.push(u.id); }
    if (!ids.length) return void (await usage(msg, 'ship'));
    const a1 = ids.length > 1 ? ids[0] : msg.author.id, b1 = ids.length > 1 ? ids[1] : ids[0];
    const pct = hash([a1, b1].sort().join(':')) % 101;
    const note = pct >= 90 ? 'توأم روح :ic-hearts:' : pct >= 70 ? 'توافق حلو' : pct >= 45 ? 'مو سيئ، يحتاج مجهود' : pct >= 20 ? 'ضعيف شوي' : 'لا تتعب نفسك';
    await say(msg, 'ship', payload(card({ color: 0xff6fa5, title: ':ic-hearts: نسبة الحب', head: `<@${a1}> :ic-heart: <@${b1}>`, lines: [`${bar(pct)} **${pct}%**`, note] })));
  };
  const SLAPS = [(a, b) => `${a} عطى ${b} كف يصحّي الأموات!`, (a, b) => `${a} طبّ كف على ${b} وانسمع بالحي كله`, (a, b) => `${a} ضرب ${b} بالنعال! :ic-exclaim:`, (a, b) => `${a} عطى ${b} كف على الخفيف (مزح)`];
  const PATS = [(a, b) => `${a} ربّت على راس ${b} بحنية`, (a, b) => `${a} مسح على راس ${b} وقال له أحسنت`, (a, b) => `${a} عطى ${b} تربيتة دافية`];
  RUN.slap = async (msg, args) => {
    const id = (await mention(msg, args)) || msg.author.id, a1 = `<@${msg.author.id}>`, b1 = `<@${id}>`;
    await say(msg, 'slap', payload(card({ color: 0xe67e22, title: ':ic-exclaim: كف', head: id === msg.author.id ? `${a1} عطى نفسه كف! شنو السالفة؟` : pick(SLAPS)(a1, b1) })));
  };
  RUN.pat = async (msg, args) => {
    const id = (await mention(msg, args)) || msg.author.id, a1 = `<@${msg.author.id}>`, b1 = `<@${id}>`;
    await say(msg, 'pat', payload(card({ color: 0xffb3c6, title: ':ic-teddy: تربيتة', head: id === msg.author.id ? `${a1} ربّت على راسه بنفسه :ic-teddy:` : pick(PATS)(a1, b1) })));
  };
  const RPS = { حجر: ['حجر', '🪨'], ورقة: ['ورقة', '📄'], مقص: ['مقص', '✂️'], rock: ['حجر', '🪨'], paper: ['ورقة', '📄'], scissors: ['مقص', '✂️'] };
  const BEATS = { حجر: 'مقص', مقص: 'ورقة', ورقة: 'حجر' };
  RUN.rps = async (msg, args) => {
    const me = RPS[(args[0] || '').toLowerCase()];
    if (!me) return void (await usage(msg, 'rps'));
    const bot = pick(['حجر', 'ورقة', 'مقص']), emoji = (n) => Object.values(RPS).find((x) => x[0] === n)[1];
    const res = me[0] === bot ? 'تعادل' : BEATS[me[0]] === bot ? 'فزت :ic-trophy:' : 'خسرت، البوت فاز';
    await say(msg, 'rps', payload(card({ color: me[0] === bot ? COLOR.warn : BEATS[me[0]] === bot ? COLOR.ok : COLOR.bad, title: ':ic-flask: حجر ورقة مقص', lines: [`**أنت:** ${emoji(me[0])} ${me[0]}`, `**البوت:** ${emoji(bot)} ${bot}`, `**النتيجة:** ${res}`] })));
  };
  RUN.iq = async (msg, args) => {
    const id = (await mention(msg, args)) || msg.author.id, day = new Date().toISOString().slice(0, 10);
    const n = 40 + (hash(`${id}:${day}`) % 121);
    const note = n >= 140 ? 'عبقري، آينشتاين يتعلم منك' : n >= 110 ? 'ذكي' : n >= 80 ? 'عادي ومرتاح' : n >= 60 ? 'يحتاج قهوة' : 'الوضع صعب';
    await say(msg, 'iq', payload(card({ color: 0x5865f2, title: ':ic-sparkles: نسبة الذكاء', head: `<@${id}>`, lines: [`${bar(((n - 40) / 120) * 100)} **${n}**`, `${note}\n-# مزح — يتغير كل يوم`] })));
  };

  return { count: 0, purge: (gid) => { delete db[gid]; save(); } };
};
