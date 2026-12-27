'use strict';
/* ═════════════ نظام الأوامر (!cmd) ═════════════
 * ملف مستقل: يُحمَّل من index.js بسطر واحد (CMD = require('./cmd')(ctx)).
 * - لوحة !cmd بإيمبد V2 + سلكت منيو أقسام → أوامر → إعدادات كل أمر
 * - أوامر: avatar banner invite topinvite userinfo serverinfo ping + (top/rank الموجودين) + clear slowmode lock unlock hide unhide
 * - لإضافة أمر جديد: أضف عنصراً في DEFS + دالة تنفيذ في RUN + أضف مفتاحه في CATS.
 */
const fs = require('fs');
const path = require('path');
const TRACE = require('../modules/cmdtrace'); // يسجّل من كتب الأمر حتى تظهر اللوقات «عبر الأمر @فلان»
const {
  Events, ActionRowBuilder, StringSelectMenuBuilder, UserSelectMenuBuilder, RoleSelectMenuBuilder, ChannelSelectMenuBuilder,
  ButtonBuilder, ButtonStyle, ModalBuilder, TextInputBuilder, TextInputStyle, ChannelType, MessageFlags,
  ContainerBuilder, TextDisplayBuilder, SectionBuilder, ThumbnailBuilder, SeparatorBuilder, SeparatorSpacingSize,
  MediaGalleryBuilder, MediaGalleryItemBuilder, AttachmentBuilder, PermissionFlagsBits: P,
} = require('discord.js');

module.exports = function initCmd(ctx) {
  const { client, DATA_DIR, log, get, lvCfg, panels = {}, trust, icon = () => '', profile, ach, stats, slash, lvRun, lang = () => 'ar' } = ctx;
  const V2 = MessageFlags.IsComponentsV2;
  TRACE.install(client); // يربط تغييرات الأعضاء بصاحب الأمر (للوقات)
  const NOPING = { parse: [], repliedUser: false };
  const row = (...c) => new ActionRowBuilder().addComponents(...c);
  const T = (s) => new TextDisplayBuilder().setContent(s);
  const SEP = (div = true) => new SeparatorBuilder().setDivider(div).setSpacing(SeparatorSpacingSize.Small);
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const COLOR = { main: 0x5865f2, ok: 0x2ecc71, bad: 0xe74c3c, warn: 0xf1c40f, off: 0x6b7280 };
  const ts = (ms, f = 'F') => `<t:${Math.floor(ms / 1000)}:${f}>`;
  const RESERVED = ['!welcome', '!admin', '!stats', '!automod', '!cmd'];

  /* ───────────── التخزين ───────────── */
  const CMD_FILE = path.join(DATA_DIR, 'cmds.json');
  const INV_FILE = path.join(DATA_DIR, 'invites.json');
  const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return {}; } };
  let cdb = readJson(CMD_FILE);   // { gid: { cmds: {key: cfg}, locks: {} } }
  let idb = readJson(INV_FILE);   // { gid: { base: {inviterId: n}, m: {memberId: {i,c,t,f,l}} } }
  const savers = {};
  function saveLater(name, file, getData, ms) {
    if (savers[name]) return;
    savers[name] = setTimeout(() => {
      delete savers[name];
      try { fs.writeFileSync(file + '.tmp', JSON.stringify(getData())); fs.renameSync(file + '.tmp', file); } catch (e) { log('cmd-save', e.message); }
    }, ms);
    savers[name].unref?.();
  }
  const AFK_FILE = path.join(DATA_DIR, 'afk.json');
  let afkDb = readJson(AFK_FILE); // { gid: { uid: { t, r, m: [{f,c,u,t,x}] } } }
  const amCache = new Map();      // gid → Map(alias → key)
  const saveCmd = () => { amCache.clear(); saveLater('cmd', CMD_FILE, () => cdb, 500); };
  const saveAfk = () => saveLater('afk', AFK_FILE, () => afkDb, 1500);
  const saveInv = () => saveLater('inv', INV_FILE, () => idb, 5000);

  /* ───────────── تعريف الأوامر ───────────── */
  // perm: صلاحية ديسكورد الافتراضية لو ما تم تحديد أشخاص/رتب مسموحة (null = للجميع)
  const DEFS = {
    avatar: { cat: 'general', icon: 'avatar', title: 'عرض الأفتار', desc: 'يعرض صورة حساب الشخص (أو صورتك) مع زر «عرض» يفتح الصورة/الـGIF بحجم كامل.', usage: '!avatar [@عضو | آيدي | رد على رسالته]', perm: null, cd: 3 },
    banner: { cat: 'general', icon: 'landscape', title: 'عرض البنر', desc: 'يعرض بنر حساب الشخص (أو بنرك) مع زر «عرض» يفتح الصورة/الـGIF بحجم كامل.', usage: '!banner [@عضو | آيدي | رد على رسالته]', perm: null, cd: 3 },
    userinfo: { cat: 'general', icon: 'user', title: 'معلومات عضو', desc: 'عمر الحساب • الاسم • اليوزر • تاريخ دخول ديسكورد • تاريخ دخول السيرفر.', usage: '!userinfo [@عضو | آيدي | رد على رسالته]', perm: null, cd: 3 },
    serverinfo: { cat: 'general', icon: 'chart', title: 'معلومات السيرفر', desc: 'الاسم • الاختصار • الأعضاء • الأونلاين • المالك • مدة وتاريخ الإنشاء.', usage: '!serverinfo', perm: null, cd: 5 },
    ping: { cat: 'general', icon: 'fast', title: 'سرعة البوت', desc: 'يعرض سرعة استجابة البوت الحالية (WebSocket + الرد).', usage: '!ping', perm: null, cd: 5 },
    help: { cat: 'general', icon: 'scroll', title: 'قائمة الأوامر', desc: 'لوحة V2 بالروم فيها أقسام الأوامر بأزرار وصول سريع (حسب صلاحياتك) + تفاصيل كل أمر، وبلغة البوت (عربي/English). للموثوقين: أزرار فتح اللوحات.', usage: '!help', perm: null, cd: 10, delReply: true, delSec: 300 },
    stats: { cat: 'general', icon: 'chart', title: 'إحصائيات العضو', desc: 'بطاقة إحصائياتك: رسائل وفويس (يوم/أسبوع/شهر) + اللفل + تاريخ الدخول + الدعوات + الترتيب، مع زر «تخصيص» للألوان والخلفية. تقدر تذكر عضو آخر.', usage: '!stats [@عضو | آيدي]', perm: null, cd: 5 },
    serverstats: { cat: 'general', icon: 'chart', title: 'إحصائيات السيرفر', desc: 'بطاقة إحصائيات السيرفر: الأعضاء والفويس الآن + الرسائل والدخول والخروج والفويس (يوم/أسبوع/شهر) + أنشط كاتب وصوتي.', usage: '!serverstats', perm: null, cd: 10 },
    afk: { cat: 'general', icon: 'hourglass', title: 'وضع AFK', desc: 'يخليك بحالة AFK لين تكتب أول رسالة، وبعدها يبلّغك بمدة غيابك والرسائل اللي جتك (منشن).', usage: '!afk [السبب]', perm: null, cd: 5 },
    funny: { cat: 'fun', icon: 'party', title: 'قائمة الترفيه', desc: 'يعرض بالروم قائمة أوامر الترفيه المتاحة لك (حضن • بوسة • زواج • ألعاب...) ويشوفها الجميع.', usage: '!funny', perm: null, cd: 10 },
    kiss: { cat: 'fun', icon: 'party', title: 'بوسة', desc: 'يعطي بوسة لعضو (بالمنشن) أو لك، بكلمات عشوائية.', usage: '!kiss [@عضو | رد على رسالته]', perm: null, cd: 5 },
    photo: { cat: 'roles', icon: 'image', title: 'رتبة صلاحية الصور', desc: 'ينشئ رتبة فيها صلاحية إرسال الصور والملفات وتضمين الروابط (إن لم تكن موجودة) ويعطيها للعضو. نفس الأمر مرة ثانية يسحبها.', usage: '!photo <@عضو | آيدي | رد على رسالته>', perm: P.ManageRoles, permName: 'Manage Roles', cd: 2 },
    live: { cat: 'voice', icon: 'satellite', title: 'رتبة الكاميرا والشير سكرين', desc: 'ينشئ رتبة فيها صلاحية فتح الكاميرا ومشاركة الشاشة (Video/Stream) ويعطيها للعضو. نفس الأمر مرة ثانية يسحبها.', usage: '!live <@عضو | آيدي | رد على رسالته>', perm: P.ManageRoles, permName: 'Manage Roles', cd: 2 },
    here: { cat: 'roles', icon: 'bell', title: 'رتبة صلاحية المنشن', desc: 'ينشئ رتبة فيها صلاحية منشن @everyone و @here والرتب ويعطيها للعضو. نفس الأمر مرة ثانية يسحبها.', usage: '!here <@عضو | آيدي | رد على رسالته>', perm: P.ManageRoles, permName: 'Manage Roles', cd: 2 },
    bans: { cat: 'punish', icon: 'noentry', title: 'قائمة المتبندين', desc: 'يعرض المتبندين من السيرفر مع سبب البان، بصفحات (10 بكل صفحة).', usage: '!bans', perm: P.BanMembers, permName: 'Ban Members', cd: 5 },
    setpic: { cat: 'chat', icon: 'landscape', title: 'روم الصور فقط', desc: 'يعيّن روماً للصور والمقاطع فقط: أي رسالة بدون صورة/فيديو تُحذف تلقائياً (الصورة أو المقطع مسموح معه كلام). نفس الأمر على الروم يلغيه.', usage: '!setpic [#روم | list]', perm: P.ManageChannels, permName: 'Manage Channels', cd: 0 },
    setline: { cat: 'chat', icon: 'pencil', title: 'تعيين صورة الخط', desc: 'يعيّن صورة الخط التلقائي: ارفق صورة، أو رد على صورة، أو ضع رابطاً. بدون شيء يعرض الخط الحالي، و off يحذفه.', usage: '!setline [صورة | رابط | رد على صورة | off]', perm: P.ManageChannels, permName: 'Manage Channels', cd: 3 },
    autoline: { cat: 'chat', icon: 'toggle', title: 'الخط التلقائي', desc: 'يفعّل/يوقف إرسال الخط تلقائياً بعد الرسائل في روم (الحالي أو المحدد). يحتاج !setline أولاً.', usage: '!autoline [#روم | list]', perm: P.ManageChannels, permName: 'Manage Channels', cd: 0 },
    hug: { cat: 'fun', icon: 'wave', title: 'حضن', desc: 'يحضن عضواً (بالمنشن أو الرد) أو نفسك، بطرق وعبارات عشوائية.', usage: '!hug [@عضو | رد على رسالته]', perm: null, cd: 5 },
    marriage: { cat: 'fun', icon: 'star', title: 'زواج', desc: 'يرسل طلب زواج لعضو، ولا يتم الزواج إلا إذا وافق بالزر. بدون عضو يعرض حالتك.', usage: '!marriage [@عضو | رد على رسالته]', perm: null, cd: 10 },
    divorce: { cat: 'fun', icon: 'cross', title: 'طلاق', desc: 'ينهي زواجك الحالي.', usage: '!divorce', perm: null, cd: 10 },
    invite: { cat: 'invites', icon: 'ticket', title: 'تفاصيل الدعوات', desc: 'روابط الشخص • كم دخل من كل رابط • الإجمالي • الباقين • الخارجين • الحسابات الوهمية.', usage: '!invite [@عضو | آيدي | رد على رسالته]', perm: null, cd: 5 },
    topinvite: { cat: 'invites', icon: 'crown', title: 'أفضل 10 داعين', desc: 'ترتيب أفضل 10 أعضاء بعدد الدعوات الكامل.', usage: '!topinvite', perm: null, cd: 8 },
    top: { cat: 'levels', icon: 'trend', title: 'توب المستوى', desc: 'صورة متصدرين اللفل (كتابي/صوتي). اسم الأمر وروم الاستخدام من «نظام اللفل» بلوحة !welcome.', usage: '!top', perm: null, cd: 5, native: true },
    rank: { cat: 'levels', icon: 'star', title: 'رانك المستوى', desc: 'بطاقة لفلك الكتابي والصوتي. اسم الأمر وروم الاستخدام من «نظام اللفل» بلوحة !welcome.', usage: '!rank', perm: null, cd: 5, native: true },
    profile: { cat: 'levels', icon: 'user', title: 'البروفايل', desc: 'بطاقة بروفايل طولية: صورتك + البنر + اللفل الكتابي والصوتي + حالة الزواج. زر «تخصيص» تحتها: ألوان/تدريج/خطوط/صورة خلفية + صورة البروفايل والبنر (أو الرجوع لأفتار وبنر ديسكورد). بدون عضو يعرض بروفايلك.', usage: '!profile [@عضو | آيدي | رد على رسالته]', perm: null, cd: 5 },
    achievements: { cat: 'levels', icon: 'star', title: 'الإنجازات', desc: 'لوحة إنجازات عالمية (٦٩ إنجاز: رسائل • صوت • مستوى • يومية • اجتماعي • بروفايل • كوين • خاص). الإنجازات والنقاط موحّدة لكل السيرفرات، وتستلم مكافأتك بزر «استلام المكافآت».', usage: '!achievements', perm: null, cd: 5 },
    gtop: { cat: 'levels', icon: 'chart', title: 'التوب العالمي', desc: 'أعلى ١٠ أعضاء بالنقاط (مجموع مكافآت الإنجازات) على مستوى كل السيرفرات، مع ترتيبك ونقاطك.', usage: '!gtop', perm: null, cd: 8 },
    clear: { cat: 'chat', icon: 'trash', title: 'حذف رسائل', desc: 'يحذف عدداً من آخر رسائل الروم (حتى 100). بدون رقم يحذف 100 رسالة. ويمكن تحديد عضو لحذف رسائله فقط. الرسائل الأقدم من 14 يوم لا تُحذف (قيد ديسكورد).', usage: '!clear [العدد] [@عضو]  (بدون رقم = 100)', perm: P.ManageMessages, permName: 'Manage Messages', cd: 0, delReply: true, delSec: 5 },
    slowmode: { cat: 'chat', icon: 'hourglass', title: 'الوضع البطيء', desc: 'يفعّل أو يلغي الوضع البطيء. الوحدات: s ث • m د • h س. بدون قيمة يعرض الحالي.', usage: '!slowmode <10s | 5m | 1h | off> [#روم]', perm: P.ManageChannels, permName: 'Manage Channels', cd: 0 },
    lock: { cat: 'chat', icon: 'noentry', title: 'قفل الشات', desc: 'يمنع @everyone من الكتابة في الروم (أو الدخول إن كان صوتياً).', usage: '!lock [#روم]', perm: P.ManageChannels, permName: 'Manage Channels', cd: 0 },
    unlock: { cat: 'chat', icon: 'check', title: 'فتح الشات', desc: 'يرجّع صلاحية الكتابة لـ @everyone في الروم.', usage: '!unlock [#روم]', perm: P.ManageChannels, permName: 'Manage Channels', cd: 0 },
    hide: { cat: 'chat', icon: 'eye', title: 'إخفاء الروم', desc: 'يخفي الروم عن @everyone.', usage: '!hide [#روم]', perm: P.ManageChannels, permName: 'Manage Channels', cd: 0 },
    unhide: { cat: 'chat', icon: 'eye', title: 'إظهار الروم', desc: 'يرجّع ظهور الروم لـ @everyone.', usage: '!unhide [#روم]', perm: P.ManageChannels, permName: 'Manage Channels', cd: 0 },
    snipe: { cat: 'chat', icon: 'target', title: 'آخر رسالة محذوفة', desc: 'يعرض آخر رسالة انحذفت بالروم: الكاتب + وقت الكتابة + وقت الحذف.', usage: '!snipe', perm: P.ManageMessages, permName: 'Manage Messages', cd: 3 },
    say: { cat: 'staff', icon: 'chat', title: 'إرسال رسالة بدلك', desc: 'البوت يرسل رسالتك بالروم المحدد (أو الحالي) ويحذف أمرك (بالرد على رسالة: يرد عليها). المنشن الجماعي يحتاج صلاحية Mention Everyone.', usage: '!say [#روم] <الرسالة>', perm: P.ManageMessages, permName: 'Manage Messages', cd: 0 },
    dm: { cat: 'staff', icon: 'mail', title: 'رسالة خاصة لعضو', desc: 'يرسل إيمبد لخاص العضو، وبآخره اسم المرسل.', usage: '!dm <@عضو | آيدي> <الرسالة> • أو بالرد على رسالته: !dm <الرسالة>', perm: P.ModerateMembers, permName: 'Timeout Members', cd: 5 },
    bots: { cat: 'staff', icon: 'robot', title: 'بوتات السيرفر', desc: 'يعرض البوتات اللي عندها صلاحيات قوية فقط (Administrator، Manage Server، Ban ...).', usage: '!bots', perm: P.ManageGuild, permName: 'Manage Server', cd: 10 },
    lockall: { cat: 'lockdown', icon: 'noentry', title: 'قفل كل الرومات', desc: 'يقفل كل رومات الكتابة المفتوحة لـ @everyone (بعد تأكيد).', usage: '!lockall', perm: P.Administrator, permName: 'Administrator', cd: 0 },
    unlockall: { cat: 'lockdown', icon: 'check', title: 'فتح الرومات المقفولة', desc: 'يفتح فقط الرومات اللي قفلها !lockall.', usage: '!unlockall', perm: P.Administrator, permName: 'Administrator', cd: 0 },
    hideall: { cat: 'lockdown', icon: 'eye', title: 'إخفاء كل الرومات', desc: 'يخفي كل الرومات الظاهرة لـ @everyone (بعد تأكيد).', usage: '!hideall', perm: P.Administrator, permName: 'Administrator', cd: 0 },
    unhideall: { cat: 'lockdown', icon: 'eye', title: 'إظهار الرومات المخفية', desc: 'يُظهر فقط الرومات اللي أخفاها !hideall.', usage: '!unhideall', perm: P.Administrator, permName: 'Administrator', cd: 0 },
  };
  /* الأقسام: مرتّبة من العام للإدارة. order = ترتيب الأوامر داخل القسم (هذا ما يظهر بلوحة !cmd وبـ !help) */
  const CATS = {
    general: { icon: 'users', name: 'الأوامر العامة', desc: 'معلومات وأدوات يستخدمها الجميع', order: ['help', 'ping', 'avatar', 'banner', 'userinfo', 'serverinfo', 'stats', 'serverstats', 'afk'] },
    fun: { icon: 'party', name: 'الترفيه', desc: 'حضن • بوسة • زواج • طلاق', order: ['funny', 'hug', 'kiss', 'marriage', 'divorce'] },
    levels: { icon: 'star', name: 'المستويات', desc: 'الرانك والتوب والبروفايل والإنجازات', order: ['rank', 'top', 'profile', 'achievements', 'gtop'] },
    invites: { icon: 'ticket', name: 'الدعوات', desc: 'تفاصيل الدعوات وأفضل الداعين', order: ['invite', 'topinvite'] },
    chat: { icon: 'chat', name: 'إدارة الشات', desc: 'حذف • قفل • إخفاء • وضع بطيء • روم الصور', order: ['clear', 'slowmode', 'lock', 'unlock', 'hide', 'unhide', 'snipe', 'setpic', 'setline', 'autoline', 'greet'] },
    voice: { icon: 'mic', name: 'الصوت', desc: 'ميوت صوتي وصلاحية الكاميرا والشير', order: ['vmute', 'uvmute', 'live'] },
    punish: { icon: 'hammer', name: 'العقوبات', desc: 'ميوت • تحذير • طرد • باند • سجن', order: ['mute', 'unmute', 'warn', 'warnings', 'clwarn', 'kick', 'ban', 'unban', 'bans', 'prison', 'unprison', 'unbanall', 'unmuteall', 'unprisonall', 'down', 'undown', 'reasons'] },
    roles: { icon: 'tag', name: 'الرتب', desc: 'إعطاء • سحب • رتبة خاصة • رتب الصلاحيات', order: ['arole', 'rrole', 'roletoggle', 'rcreate', 'lcreate', 'myrole', 'photo', 'here'] },
    staff: { icon: 'crown', name: 'الإدارة العليا', desc: 'الثقة • الأسماء • الرسائل • البوتات', order: ['trust', 'untrust', 'trustlist', 'radmins', 'setnick', 'say', 'dm', 'bots', 'addemojis'] },
    lockdown: { icon: 'warn', name: 'أوامر الطوارئ', desc: 'قفل وإخفاء كل الرومات دفعة وحدة', order: ['lockall', 'unlockall', 'hideall', 'unhideall'] },
  };
  const keysOf = (cat) => {
    const o = CATS[cat]?.order || [], pos = (k) => { const n = o.indexOf(k); return n < 0 ? 999 : n; };
    return Object.keys(DEFS).filter((k) => DEFS[k].cat === cat).sort((x, y) => pos(x) - pos(y));
  };

  /* ───────────── الإعدادات لكل أمر ───────────── */
  const cfgDefault = (d) => ({ on: true, allowU: [], allowR: [], allowC: [], grantU: [], grantR: [], denyU: [], denyR: [], denyC: [], alias: [], delReply: !!d.delReply, delSec: d.delSec || 8, cd: d.cd || 0, reqReason: false, allowCustom: true, defDur: 0, reasons: [] });
  const guildDb = (gid) => (cdb[gid] ||= { cmds: {}, locks: {}, fakeDays: 7 });
  const stripBang = (x) => String(x).toLowerCase().replace(/^!+/, '');
  const cfgOf = (gid, key) => {
    const g = guildDb(gid);
    const c = (g.cmds[key] = { ...cfgDefault(DEFS[key]), ...(g.cmds[key] || {}) });
    c.alias = [...new Set((c.alias || []).map(stripBang).filter(Boolean))];
    return c;
  };
  const baseName = (gid, key) => (DEFS[key].native ? String(lvCfg(get(gid)).cmd[key].name || `!${key}`).toLowerCase() : `!${key}`);
  // الاختصارات: تعمل مع ! وبدونها. الاسم الأصلي للأمر يعمل فقط مع !
  function aliasMap(gid) {
    let m = amCache.get(gid);
    if (m) return m;
    m = new Map();
    for (const [k, c] of Object.entries(guildDb(gid).cmds)) if (DEFS[k]) for (const a of c.alias || []) m.set(stripBang(a), k);
    amCache.set(gid, m);
    return m;
  }
  function resolveTok(gid, tok) {
    const am = aliasMap(gid);
    if (tok[0] === '!') {
      for (const k of Object.keys(DEFS)) if (baseName(gid, k) === tok || DEFS[k].alt?.includes(tok)) return k;
      return am.get(tok.slice(1)) || null;
    }
    for (const k of Object.keys(DEFS)) if (DEFS[k].native && baseName(gid, k) === tok) return k;
    return am.get(tok) || null;
  }
  const allTaken = (gid, exceptKey) => {
    const s = new Set(['welcome', 'admin', 'stats', 'automod', 'cmd', 'reply']);
    for (const k of Object.keys(DEFS)) if (k !== exceptKey) { s.add(stripBang(baseName(gid, k))); cfgOf(gid, k).alias.forEach((a) => s.add(a)); }
    return s;
  };

  /* ───────────── أدوات عامة ───────────── */
  const isAdmin = (m) => !!m?.permissions?.has(P.Administrator) || !!(m?.id && trust.isOwner(m.id));
  const isTrusted = (m) => !!m?.guild && trust.is(m.guild, m.id);
  /* radmins: المسموح لهم بأوامر مقفولة (مثل !rcreate) — يديرها الموثوقين بـ !radmins add|remove|list  •  data/radmins.json */
  const RAD_FILE = path.join(DATA_DIR, 'radmins.json');
  let radDb = {};
  try { radDb = JSON.parse(fs.readFileSync(RAD_FILE, 'utf8')); } catch { radDb = {}; }
  const radSave = () => saveLater('radmins', RAD_FILE, () => radDb, 500);
  const radmins = {
    has: (g, uid) => !!radDb[g.id]?.[uid],
    add(g, uid, by) { (radDb[g.id] ||= {})[uid] = { by, t: Date.now() }; radSave(); },
    remove(g, uid) { if (!radDb[g.id]?.[uid]) return false; delete radDb[g.id][uid]; radSave(); return true; },
    list: (g) => Object.entries(radDb[g.id] || {}).map(([id, v]) => ({ id, ...v })),
  };
  const radOk = (m, d) => !d.radminOnly || isTrusted(m) || radmins.has(m.guild, m.id);
  const inList = (list, ch) => !!ch && (list.includes(ch.id) || (ch.parentId && list.includes(ch.parentId)) || (ch.parent?.parentId && list.includes(ch.parent.parentId)));
  const del = (m, sec) => { const t = setTimeout(() => m?.delete().catch(() => {}), sec * 1000); t.unref?.(); };
  function ageText(ms) {
    const days = Math.max(0, Math.floor(ms / 864e5)), y = Math.floor(days / 365), mo = Math.floor((days % 365) / 30), d = (days % 365) % 30;
    const parts = [y && `${y} سنة`, mo && `${mo} شهر`, (d || !(y || mo)) && `${d} يوم`].filter(Boolean);
    return parts.join(' و ');
  }
  const mentionList = (ids, kind) => (ids.length
    ? ids.slice(0, 5).map((x) => (kind === 'u' ? `<@${x}>` : kind === 'r' ? `<@&${x}>` : `<#${x}>`)).join(' ') + (ids.length > 5 ? ` +${ids.length - 5}` : '')
    : '`لا يوجد`');

  function card({ color = COLOR.main, title, head, thumb, lines = [], footer, image, rows = [] }) {
    const box = new ContainerBuilder().setAccentColor(color);
    const top = T(`## ${title}${head ? `\n${head}` : ''}`);
    if (thumb) box.addSectionComponents(new SectionBuilder().addTextDisplayComponents(top).setThumbnailAccessory(new ThumbnailBuilder().setURL(thumb)));
    else box.addTextDisplayComponents(top);
    if (lines.length) box.addSeparatorComponents(SEP()).addTextDisplayComponents(T(lines.join('\n')));
    if (image) box.addMediaGalleryComponents(new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL(image)));
    for (const r of rows) box.addActionRowComponents(r);
    if (footer) box.addSeparatorComponents(SEP(false)).addTextDisplayComponents(T(`-# ${footer}`));
    return box;
  }
  const payload = (...boxes) => ({ components: boxes, flags: V2, allowedMentions: NOPING });

  async function notice(msg, text, sec = 6, color = COLOR.warn) {
    const p = payload(new ContainerBuilder().setAccentColor(color).addTextDisplayComponents(T(text)));
    const sent = await msg.reply(p).catch(() => msg.channel.send(p).catch(() => null));
    if (sent) del(sent, sec);
    return sent;
  }
  async function say(msg, key, p, viaChannel = false) {
    const sent = await (viaChannel ? msg.channel.send(p) : msg.reply(p).catch(() => msg.channel.send(p))).catch(() => null);
    const c = cfgOf(msg.guild.id, key);
    if (sent && c.delReply) del(sent, c.delSec);
    return sent;
  }
  const cdMap = new Map();
  /* بوابة الصلاحيات: تُستخدم لكل الأوامر (وأوامر top/rank من ملف index.js) */
  async function gate(msg, key, opts = {}) {
    const d = DEFS[key], c = cfgOf(msg.guild.id, key), m = msg.member, ch = msg.channel;
    if (!c.on) return false;
    if (d.trustOnly && !isTrusted(m)) { await failR(msg, ':ic-noentry: هذا الأمر لصاحب السيرفر والموثوقين فقط.'); return false; }
    if (!radOk(m, d)) { await failR(msg, ':ic-noentry: هذا الأمر مقفول — فقط اللي ينضافون بـ `!radmins` يقدرون يستعملونه.'); return false; }
    if (isAdmin(m) || isTrusted(m)) return true;
    if (c.denyU.includes(m.id) || m.roles.cache.some((r) => c.denyR.includes(r.id)) || inList(c.denyC, ch)) {
      await failR(msg, ':ic-noentry: لا يمكنك استخدام هذا الأمر هنا.'); return false;
    }
    if (c.allowC.length && !inList(c.allowC, ch)) {
      await failR(msg, `:ic-warn: استخدم هذا الأمر في: ${mentionList(c.allowC, 'c')}`); return false;
    }
    const restricted = c.allowU.length || c.allowR.length;
    const granted = c.grantU.includes(m.id) || m.roles.cache.some((r) => c.grantR.includes(r.id));
    const ok = opts.mgr || granted || (restricted ? (c.allowU.includes(m.id) || m.roles.cache.some((r) => c.allowR.includes(r.id))) : (!d.perm || m.permissions.has(d.perm))); // opts.mgr = مسؤول عقوبات (punishadmins.js)
    if (!ok) { await failR(msg, ':ic-cross: ليس لديك صلاحية لاستخدام هذا الأمر.'); return false; }
    if (c.cd > 0) {
      const k = `${msg.guild.id}:${key}:${m.id}`, left = (cdMap.get(k) || 0) + c.cd * 1000 - Date.now();
      if (left > 0) { await notice(msg, `:ic-hourglass: انتظر **${Math.ceil(left / 1000)}** ثانية.`, 3); return false; }
      cdMap.set(k, Date.now());
      if (cdMap.size > 5000) for (const [x, t] of cdMap) if (Date.now() - t > 3600e3) cdMap.delete(x);
    }
    return true;
  }
  const idsFrom = (args) => args.map((a) => /^<@!?(\d{17,20})>$/.exec(a)?.[1] || (/^\d{17,20}$/.test(a) ? a : null)).filter(Boolean);
  /* ردّ المستخدم بإيموجي: ✅ نجاح • ❌ فشل (+ سبب قصير يُحذف تلقائياً إذا REASON_ON_FAIL) */
  const REASON_ON_FAIL = true;
  const react = (msg, e) => msg.react(e).catch(() => {});
  const okR = (msg) => react(msg, icon('check') || '✅');
  const yelR = (msg) => react(msg, icon('checky') || '🟡');   // صح أصفر: سحب رتبة/صلاحية (الأخضر okR = إعطاء)
  const failR = async (msg, text) => { await react(msg, icon('cross') || '❌'); if (REASON_ON_FAIL && text) await notice(msg, text, 6, COLOR.bad); };
  async function refUser(msg) {            // صاحب الرسالة اللي ردّ عليها الأمر
    if (!msg.reference?.messageId) return null;
    const r = await msg.fetchReference().catch(() => null);
    return r?.author || null;
  }
  async function targetUser(msg, args) {   // منشن/آيدي ← رد على رسالة ← صاحب الأمر
    const id = idsFrom(args)[0];
    const u = id ? await client.users.fetch(id).catch(() => null) : null;
    return u || (await refUser(msg)) || msg.author;
  }
  function targetChannel(msg, args) {
    const id = args.map((a) => /^<#(\d{17,20})>$/.exec(a)?.[1]).find(Boolean);
    return (id && msg.guild.channels.cache.get(id)) || msg.channel;
  }

  function canUse(m, key) {
    const c = cfgOf(m.guild.id, key), d = DEFS[key];
    if (!c.on) return false;
    if (d.trustOnly && !isTrusted(m)) return false;
    if (!radOk(m, d)) return false;
    if (isAdmin(m) || isTrusted(m)) return true;
    if (c.denyU.includes(m.id) || m.roles.cache.some((r) => c.denyR.includes(r.id))) return false;
    if (c.allowU.length || c.allowR.length) return c.allowU.includes(m.id) || m.roles.cache.some((r) => c.allowR.includes(r.id));
    return !d.perm || m.permissions.has(d.perm);
  }
  function parse(msg) {
    const m = /^(\S+)(?:\s+([\s\S]*))?$/.exec(msg.content.trim());
    if (!m) return null;
    const tok = m[1].toLowerCase(), raw = (m[2] || '').trim();
    if (tok[0] !== '!' && !aliasMap(msg.guild.id).size) return null;
    return { tok, raw, args: raw ? raw.split(/\s+/) : [], key: resolveTok(msg.guild.id, tok) };
  }
  const ignoreDel = new Set(); // رسائل حذفها البوت بنفسه (لا تظهر بـ snipe)
  const markDel = (id) => { ignoreDel.add(id); setTimeout(() => ignoreDel.delete(id), 30000).unref?.(); };
  const dhms = (ms) => {
    const s = Math.max(1, Math.round(ms / 1000)), d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
    return [d && `${d} يوم`, h && `${h} ساعة`, m && `${m} دقيقة`, (!d && !h && x) && `${x} ثانية`].filter(Boolean).join(' و ') || '1 ثانية';
  };

  /* ═════════════ تنفيذ الأوامر ═════════════ */
  const RUN = {};

  /* ── avatar / banner ── */
  const imgExt = (hash) => (hash?.startsWith('a_') ? 'gif' : 'png');
  RUN.avatar = async (msg, args) => {
    const u = await targetUser(msg, args), mem = await msg.guild.members.fetch(u.id).catch(() => null);
    const url = u.displayAvatarURL({ extension: imgExt(u.avatar), size: 4096, forceStatic: false });
    const btns = [new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(url).setLabel(':ic-link: عرض')];
    if (mem?.avatar) btns.push(new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(mem.displayAvatarURL({ extension: imgExt(mem.avatar), size: 4096 })).setLabel(':ic-link: عرض (السيرفر)'));
    await say(msg, 'avatar', payload(card({ title: `:ic-avatar: أفتار ${mem?.displayName || u.globalName || u.username}`, head: `-# طلب بواسطة <@${msg.author.id}>`, image: url, rows: [row(...btns)] })));
  };
  RUN.banner = async (msg, args) => {
    const u = await (await targetUser(msg, args)).fetch(true).catch(() => null);
    if (!u) return void (await notice(msg, ':ic-cross: ما قدرت أجيب بيانات الحساب.', 5, COLOR.bad));
    const url = u.bannerURL({ extension: imgExt(u.banner), size: 4096, forceStatic: false });
    if (!url) return void (await say(msg, 'banner', payload(card({ color: u.accentColor || COLOR.off, title: ':ic-landscape: البنر', head: `<@${u.id}> ما عنده بنر.`, footer: u.accentColor ? 'لون الحساب مستخدم كلون للبطاقة' : undefined }))));
    await say(msg, 'banner', payload(card({ color: u.accentColor || COLOR.main, title: `:ic-landscape: بنر ${u.globalName || u.username}`, head: `-# طلب بواسطة <@${msg.author.id}>`, image: url, rows: [row(new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(url).setLabel(':ic-link: عرض'))] })));
  };

  /* ── userinfo / serverinfo / ping ── */
  RUN.userinfo = async (msg, args) => {
    const u0 = await targetUser(msg, args), u = await u0.fetch().catch(() => u0);
    const mem = await msg.guild.members.fetch(u.id).catch(() => null), created = u.createdTimestamp;
    await say(msg, 'userinfo', payload(card({
      color: u.accentColor || COLOR.main, title: ':ic-user: معلومات العضو', head: `<@${u.id}>`, thumb: u.displayAvatarURL({ extension: 'png', size: 256, forceStatic: true }),
      lines: [
        `:ic-calendar: **عمر الحساب:** ${ageText(Date.now() - created)}`,
        `:ic-user: **اسم الحساب:** ${mem?.displayName || u.globalName || u.username}`,
        `:ic-tag: **يوزر الحساب:** \`@${u.username}\``,
        `:ic-hash: **الآيدي:** \`${u.id}\``,
        `:ic-wave: **دخل ديسكورد:** ${ts(created)} • ${ts(created, 'R')}`,
        `:ic-inbox: **دخل السيرفر:** ${mem?.joinedTimestamp ? `${ts(mem.joinedTimestamp)} • ${ts(mem.joinedTimestamp, 'R')}` : 'غير موجود بالسيرفر'}`,
      ],
    })));
  };
  RUN.serverinfo = async (msg) => {
    const g = msg.guild;
    const fg = await client.guilds.fetch({ guild: g.id, withCounts: true, force: true }).catch(() => g);
    const owner = await g.fetchOwner().catch(() => null), created = g.createdTimestamp;
    await say(msg, 'serverinfo', payload(card({
      title: ':ic-chart: معلومات السيرفر', head: `**${g.name}**`, thumb: g.iconURL({ extension: 'png', size: 256 }) || client.user.displayAvatarURL({ extension: 'png', size: 256 }),
      lines: [
        `:ic-tag: **الاسم:** ${g.name}`,
        `:ic-hash: **الاختصار:** \`${g.nameAcronym || '—'}\``,
        `:ic-users: **عدد الأعضاء:** \`${fg.approximateMemberCount ?? g.memberCount}\``,
        `:ic-satellite: **الأونلاين:** \`${fg.approximatePresenceCount ?? '—'}\``,
        `:ic-crown: **المالك:** ${owner ? `<@${owner.id}>` : `<@${g.ownerId}>`}`,
        `:ic-calendar: **مدة الإنشاء:** ${ageText(Date.now() - created)}`,
        `:ic-scroll: **تاريخ الإنشاء:** ${ts(created)} • ${ts(created, 'R')}`,
      ],
      footer: `ID ${g.id}`,
    })));
  };
  RUN.ping = async (msg) => {
    const t0 = Date.now();
    const sent = await msg.reply(payload(card({ title: ':ic-fast: Pong', head: ':ic-hourglass: جاري القياس...' }))).catch(() => null);
    if (!sent) return;
    const rt = sent.createdTimestamp - msg.createdTimestamp, ws = Math.round(client.ws.ping);
    const col = rt < 300 ? COLOR.ok : rt < 800 ? COLOR.warn : COLOR.bad;
    await sent.edit(payload(card({ color: col, title: ':ic-fast: Pong', lines: [`:ic-satellite: **WebSocket:** \`${ws >= 0 ? ws : '—'}ms\``, `:ic-chat: **استجابة الرسائل:** \`${rt}ms\``, `:ic-gear: **زمن المعالجة:** \`${Date.now() - t0}ms\``] }))).catch(() => {});
    const c = cfgOf(msg.guild.id, 'ping'); if (c.delReply) del(sent, c.delSec);
  };

  /* ── الدعوات: تسجيل + عرض ── */
  async function ensureBase(g) {
    const d = (idb[g.id] ||= { base: null, m: {} });
    if (d.base) return;
    if (!g.members.me?.permissions.has(P.ManageGuild)) return;
    const col = await g.invites.fetch().catch(() => null);
    if (!col) return;
    d.base = {};
    for (const i of col.values()) if (i.inviter) d.base[i.inviter.id] = (d.base[i.inviter.id] || 0) + (i.uses || 0);
    saveInv();
  }
  function recordJoin(m, inv) {
    if (!m?.guild || m.user?.bot) return;
    const d = (idb[m.guild.id] ||= { base: null, m: {} }), fakeDays = guildDb(m.guild.id).fakeDays || 7;
    d.m[m.id] = { i: inv?.user?.id || null, c: inv?.code || null, t: Date.now(), f: Date.now() - m.user.createdTimestamp < fakeDays * 864e5 ? 1 : 0, l: 0 };
    saveInv();
  }
  function recordLeave(m) {
    const r = idb[m.guild?.id]?.m?.[m.id];
    if (r) { r.l = 1; saveInv(); }
  }
  function invStats(gid, uid) {
    const d = idb[gid] || { base: {}, m: {} };
    const recs = Object.values(d.m).filter((r) => r.i === uid), base = d.base?.[uid] || 0;
    const fake = recs.filter((r) => r.f).length, left = recs.filter((r) => !r.f && r.l).length, stay = recs.filter((r) => !r.f && !r.l).length;
    return { total: base + recs.length, base, fake, left, stay, recs };
  }
  const invLine = (s) => `:ic-check: \`${s.stay}\` باقي • :ic-outbox: \`${s.left}\` خرج • :ic-flask: \`${s.fake}\` وهمي`;
  RUN.invite = async (msg, args) => {
    const g = msg.guild, u = await targetUser(msg, args), s = invStats(g.id, u.id);
    let links = null;
    if (g.members.me?.permissions.has(P.ManageGuild)) {
      const col = await g.invites.fetch().catch(() => null);
      if (col) links = [...col.values()].filter((i) => i.inviter?.id === u.id);
    }
    const byCode = {};
    for (const r of s.recs) if (r.c) { const x = (byCode[r.c] ||= { stay: 0, left: 0, fake: 0 }); r.f ? x.fake++ : r.l ? x.left++ : x.stay++; }
    const lines = [
      `:ic-ticket: **إجمالي الدعوات:** \`${s.total}\``,
      invLine(s),
      s.base ? `-# منها \`${s.base}\` قبل تفعيل التتبع (بدون تفصيل)` : null,
    ].filter(Boolean);
    const linkLines = [];
    if (links === null) linkLines.push('-# البوت يحتاج صلاحية Manage Server لعرض الروابط.');
    else if (!links.length) linkLines.push('لا توجد روابط فعّالة لهذا الشخص.');
    else {
      for (const i of links.slice(0, 8)) {
        const x = byCode[i.code];
        linkLines.push(`:ic-link: \`${i.code}\` ${i.channelId ? `<#${i.channelId}>` : ''} • **${i.uses || 0}** استخدام${x ? ` — :ic-check:${x.stay} :ic-cross:${x.left} :ic-mask:${x.fake}` : ''}${i.expiresTimestamp ? ` • ينتهي ${ts(i.expiresTimestamp, 'R')}` : ''}`);
      }
      if (links.length > 8) linkLines.push(`-# +${links.length - 8} روابط أخرى`);
    }
    const box = card({ color: COLOR.main, title: ':ic-ticket: تفاصيل الدعوات', head: `<@${u.id}>`, thumb: u.displayAvatarURL({ extension: 'png', size: 256, forceStatic: true }), lines });
    box.addSeparatorComponents(SEP()).addTextDisplayComponents(T(`**:ic-link: الروابط التي أنشأها${links ? ` (${links.length})` : ''}**\n${linkLines.join('\n')}`))
      .addSeparatorComponents(SEP(false)).addTextDisplayComponents(T(`-# الوهمي = حساب أقل من ${guildDb(g.id).fakeDays} أيام عند الدخول • التفصيل يبدأ من تفعيل التتبع`));
    await say(msg, 'invite', payload(box));
  };
  RUN.topinvite = async (msg) => {
    const g = msg.guild, d = idb[g.id] || { base: {}, m: {} };
    const ids = new Set([...Object.keys(d.base || {}), ...Object.values(d.m).map((r) => r.i).filter(Boolean)]);
    const all = [...ids].map((id) => ({ id, ...invStats(g.id, id) })).filter((x) => x.total > 0).sort((a, b) => b.total - a.total);
    const medal = [':ic-gold:', ':ic-silver:', ':ic-bronze:'];
    const lines = all.slice(0, 10).map((x, n) => `${medal[n] || `**${n + 1}.**`} <@${x.id}> — **${x.total}** دعوة\n-# :ic-check: ${x.stay} • :ic-cross: ${x.left} • :ic-mask: ${x.fake}`);
    const mine = all.findIndex((x) => x.id === msg.author.id);
    await say(msg, 'topinvite', payload(card({
      title: ':ic-crown: أفضل 10 داعين', head: `**${g.name}**`, thumb: g.iconURL({ extension: 'png', size: 256 }) || undefined,
      lines: lines.length ? lines : ['لا توجد دعوات مسجّلة بعد.'],
      footer: mine >= 10 ? `ترتيبك: #${mine + 1} • ${all[mine].total} دعوة` : mine >= 0 ? `ترتيبك: #${mine + 1}` : 'ما عندك دعوات بعد',
    })));
  };

  /* ── clear ── */
  RUN.clear = async (msg, args) => {
    const ch = msg.channel;
    if (!ch.permissionsFor(msg.guild.members.me)?.has([P.ManageMessages, P.ReadMessageHistory])) return void (await failR(msg, ':ic-cross: البوت يحتاج Manage Messages و Read Message History في هذا الروم.'));
    const uid = idsFrom(args)[0], num = args.find((a) => /^\d{1,4}$/.test(a));
    // بدون رقم = 100 رسالة. لو كتب شي غريب (مو رقم ولا عضو) نعرض الاستخدام بدل ما نحذف بالغلط
    const stray = args.filter((a) => !/^\d{1,4}$/.test(a) && !/^<@!?\d{17,20}>$/.test(a) && !/^\d{17,20}$/.test(a));
    if (stray.length) return void (await failR(msg, `:ic-warn: الاستخدام: \`${DEFS.clear.usage}\``));
    const n = num ? clamp(Number(num), 1, 100) : 100;
    const gone = () => setTimeout(() => { markDel(msg.id); msg.delete().catch(() => {}); }, 2500).unref?.();
    try {
      let list = await ch.messages.fetch({ limit: uid ? 100 : n + 1 });
      list = list.filter((m) => m.id !== msg.id && !m.pinned && (!uid || m.author.id === uid));
      const arr = [...list.values()].slice(0, n);
      arr.forEach((m) => markDel(m.id));
      if (arr.length) client.noteBulk?.(ch.id, msg.author.id, arr);
      const done = arr.length ? await ch.bulkDelete(arr, true) : null;
      if (done?.size) { await okR(msg); gone(); }
      else { await failR(msg, ':ic-warn: ما في رسائل قابلة للحذف (الأقدم من 14 يوم أو المثبّتة لا تُحذف).'); gone(); }
    } catch (e) { log('clear', e.message); await failR(msg, ':ic-cross: فشل الحذف — تأكد من صلاحيات البوت.'); }
  };

  /* ── slowmode ── */
  const parseDur = (s) => {
    s = String(s).toLowerCase();
    if (/^(off|0|reset|stop|ايقاف|إيقاف|اغلاق|إلغاء|الغاء)$/.test(s)) return 0;
    const m = /^(\d+)(s|sec|m|min|h|hr|ث|د|س)?$/.exec(s);
    if (!m) return null;
    const mul = { m: 60, min: 60, 'د': 60, h: 3600, hr: 3600, 'س': 3600 }[m[2]] || 1;
    return Number(m[1]) * mul;
  };
  const durText = (sec) => (sec % 3600 === 0 ? `${sec / 3600} ساعة` : sec % 60 === 0 ? `${sec / 60} دقيقة` : `${sec} ثانية`);
  RUN.slowmode = async (msg, args) => {
    const ch = targetChannel(msg, args), val = args.find((a) => !/^<#\d+>$/.test(a));
    if (!ch.setRateLimitPerUser) return void (await failR(msg, ':ic-cross: هذا الروم لا يدعم الوضع البطيء.'));
    if (val === undefined) return void (await say(msg, 'slowmode', payload(card({ title: ':ic-hourglass: الوضع البطيء', head: `${ch}: ${ch.rateLimitPerUser ? `**${durText(ch.rateLimitPerUser)}**` : 'معطّل'}`, footer: `الاستخدام: ${DEFS.slowmode.usage}` }))));
    const sec = parseDur(val);
    if (sec === null || sec > 21600) return void (await failR(msg, `:ic-warn: قيمة غير صحيحة (الحد الأقصى 6 ساعات).\nالاستخدام: \`${DEFS.slowmode.usage}\``));
    try { await ch.setRateLimitPerUser(sec, `slowmode by ${msg.author.tag}`); await okR(msg); }
    catch (e) { await failR(msg, ':ic-cross: فشل — يحتاج البوت صلاحية Manage Channels.'); }
  };

  /* ── lock / unlock / hide / unhide ── */
  async function toggleOverwrite(g, ch, kind, apply, reason) {
    const ev = g.roles.everyone, locks = (guildDb(g.id).locks ||= {}), k = `${kind}:${ch.id}`;
    const perms = kind === 'hide' ? ['ViewChannel'] : ch.isVoiceBased?.() ? ['Connect'] : ['SendMessages', 'SendMessagesInThreads'];
    if (apply) {
      const ow = ch.permissionOverwrites.cache.get(ev.id);
      if (!locks[k]) locks[k] = Object.fromEntries(perms.map((p) => [p, ow?.allow.has(P[p]) ? true : null])); // نرجّع فقط «سماح صريح» سابق
      await ch.permissionOverwrites.edit(ev, Object.fromEntries(perms.map((p) => [p, false])), { reason });
    } else {
      const prev = locks[k] || {};
      await ch.permissionOverwrites.edit(ev, Object.fromEntries(perms.map((p) => [p, prev[p] ?? null])), { reason });
      delete locks[k];
    }
    saveCmd();
  }
  const OWC = {
    lock: { apply: true, kind: 'lock', color: COLOR.warn, icon: ':ic-noentry:', text: (ch) => `تم قفل ${ch}.` },
    unlock: { apply: false, kind: 'lock', color: COLOR.ok, icon: ':ic-check:', text: (ch) => `تم فتح ${ch}.` },
    hide: { apply: true, kind: 'hide', color: COLOR.warn, icon: ':ic-eye:', text: (ch) => `تم إخفاء ${ch}.` },
    unhide: { apply: false, kind: 'hide', color: COLOR.ok, icon: ':ic-eye:', text: (ch) => `تم إظهار ${ch}.` },
  };
  for (const key of Object.keys(OWC)) {
    RUN[key] = async (msg, args) => {
      const o = OWC[key], ch = targetChannel(msg, args), g = msg.guild;
      if (!ch.permissionOverwrites) return void (await failR(msg, ':ic-cross: هذا النوع من الرومات غير مدعوم.'));
      if (!g.members.me?.permissions.has([P.ManageChannels, P.ManageRoles])) return void (await failR(msg, ':ic-cross: البوت يحتاج Manage Channels و Manage Roles.'));
      try { await toggleOverwrite(g, ch, o.kind, o.apply, `${key} by ${msg.author.tag}`); await okR(msg); }
      catch (e) { log(key, e.message); await failR(msg, ':ic-cross: فشل التنفيذ — تحقق من صلاحيات البوت وترتيب رتبته.'); }
    };
  }

  /* ── help: لوحة V2 بالروم (وصول سريع بالأزرار) — الكود الكامل بملف help.js ── */
  const HELP = require('./help')({
    client, log, CATS, DEFS, keysOf, canUse, cfgOf, baseName, isAdmin, isTrusted, lang,
    panels: { admin: panels.admin, welcome: panels.welcome, prot: panels.prot, cmd: (g) => homePanel(g) },
  });
  RUN.help = (msg) => HELP.open(msg, say);
  const catName = HELP.catName, cmdTitleOf = HELP.cmdTitle; // أسماء الأقسام/الأوامر حسب لغة البوت (تُستخدم بلوحة !cmd)

  /* ── funny: قائمة أوامر الترفيه (علنية بالروم) ── */
  RUN.funny = async (msg) => {
    const g = msg.guild, m = msg.member;
    const ks = keysOf('fun').filter((k) => k !== 'funny' && canUse(m, k));
    const lines = ks.map((k) => { const al = cfgOf(g.id, k).alias; return `:ic-${DEFS[k].icon}: \`${DEFS[k].usage}\`${al.length ? ` / ${al.map((a) => `\`${a}\``).join(' ')}` : ''}\n-# ${DEFS[k].title}`; });
    await say(msg, 'funny', payload(card({ color: COLOR.main, title: ':ic-party: أوامر الترفيه', head: `**${g.name}**`, thumb: g.iconURL({ extension: 'png', size: 256 }) || undefined,
      lines: lines.length ? lines : ['لا توجد أوامر ترفيه متاحة لك.'], footer: 'الاختصارات تعمل مع ! وبدونها' })));
  };

  /* ── say / dm ── */
  RUN.say = async (msg, args, raw) => {
    const g = msg.guild, cm = /^<#(\d{17,20})>\s*/.exec(raw);
    const ch = cm ? g.channels.cache.get(cm[1]) : msg.channel, text = (cm ? raw.slice(cm[0].length) : raw).trim();
    if (!ch?.isTextBased?.() || !ch.send) return void (await failR(msg, ':ic-cross: روم غير صالح.'));
    if (!text && !msg.attachments.size) return void (await failR(msg, `:ic-warn: الاستخدام: \`${DEFS.say.usage}\``));
    const need = [P.ViewChannel, P.SendMessages];
    if (!ch.permissionsFor(g.members.me)?.has(need)) return void (await failR(msg, `:ic-cross: البوت ما يقدر يكتب في ${ch}.`));
    if (!isAdmin(msg.member) && !ch.permissionsFor(msg.member)?.has(need)) return void (await failR(msg, `:ic-cross: ما عندك صلاحية الكتابة في ${ch}.`));
    const parse_ = ['users', 'roles']; if (msg.member.permissions.has(P.MentionEveryone)) parse_.push('everyone');
    const same = ch.id === msg.channel.id;
    try {
      const files = [...msg.attachments.values()].slice(0, 10).map((a) => ({ attachment: a.url, name: a.name }));
      const o = { content: text.slice(0, 2000) || undefined, files, allowedMentions: { parse: parse_ } };
      if (same && msg.reference?.messageId) o.reply = { messageReference: msg.reference.messageId, failIfNotExists: false }; // رد على نفس الرسالة اللي رديت عليها
      await ch.send(o);
    } catch (e) { return void (await failR(msg, ':ic-cross: فشل الإرسال.')); }
    markDel(msg.id);
    if (same) return void (await msg.delete().catch(() => {}));
    await okR(msg); setTimeout(() => msg.delete().catch(() => {}), 2000).unref?.();
  };
  RUN.dm = async (msg, args, raw) => {
    let id = idsFrom([args[0] || ''])[0], text;
    if (id) text = raw.replace(/^\S+\s*/, '').trim();
    else { id = (await refUser(msg))?.id; text = raw.trim(); }        // بالرد على رسالة: كل النص هو الرسالة
    if (!id || !text) return void (await failR(msg, `:ic-warn: الاستخدام: \`${DEFS.dm.usage}\``));
    const mem = await msg.guild.members.fetch(id).catch(() => null);
    if (!mem || mem.user.bot) return void (await failR(msg, ':ic-cross: العضو غير موجود بالسيرفر أو هو بوت.'));
    const box = card({ title: `:ic-mail: رسالة من ${msg.guild.name}`, thumb: msg.guild.iconURL({ extension: 'png', size: 256 }) || undefined, lines: [text.slice(0, 3500)], footer: `المرسل <@${msg.author.id}> • @${msg.author.username}` });
    try { await mem.send({ components: [box], flags: V2, allowedMentions: { users: [msg.author.id] } }); await okR(msg); }
    catch (e) { await failR(msg, e.dmGuard ? ':ic-warn: ما أرسلت الرسالة: وصلنا حد الأمان للخاص، جرّب لاحقاً.' : ':ic-cross: خاص العضو مغلق — ما قدرت أرسل له.'); }
  };

  /* ── kiss ── */
  const KISS_WORDS = ['اموااح', 'محح', 'moahhh', 'm77', 'مواااح', 'muuuah', 'أمواااح', 'محححح', 'mwah', 'موووح'];
  const KISS_EMO = [':ic-kiss:', ':ic-heart:', ':ic-hearts:', ':ic-sparkles:'];
  const pick = (a) => a[Math.floor(Math.random() * a.length)];
  RUN.kiss = async (msg, args) => {
    const id = (await targetUser(msg, args)).id, self = id === msg.author.id;
    await say(msg, 'kiss', payload(card({ color: 0xff6fa5, title: `${pick(KISS_EMO)} ${pick(KISS_WORDS)}`, head: self ? `<@${msg.author.id}> يبوس نفسه!` : `<@${msg.author.id}> يبوس <@${id}>` })));
  };

  /* ── bots ── */
  const STRONG = [['Administrator', 'Administrator'], ['ManageGuild', 'Manage Server'], ['ManageRoles', 'Manage Roles'], ['ManageChannels', 'Manage Channels'], ['ManageWebhooks', 'Manage Webhooks'],
    ['BanMembers', 'Ban Members'], ['KickMembers', 'Kick Members'], ['ModerateMembers', 'Timeout Members'], ['ManageMessages', 'Manage Messages'], ['MentionEveryone', 'Mention Everyone'], ['ViewAuditLog', 'View Audit Log']];
  RUN.bots = async (msg) => {
    const g = msg.guild;
    const all = await Promise.race([g.members.fetch(), new Promise((r) => setTimeout(() => r(g.members.cache), 8000))]).catch(() => g.members.cache);
    const bots = [...all.values()].filter((m) => m.user.bot).map((m) => ({ m, perms: m.permissions.has(P.Administrator) ? ['Administrator'] : STRONG.filter(([k]) => m.permissions.has(P[k])).map((x) => x[1]) }));
    const strong = bots.filter((x) => x.perms.length).sort((a, b) => (b.perms[0] === 'Administrator') - (a.perms[0] === 'Administrator') || b.perms.length - a.perms.length);
    const lines = strong.slice(0, 18).map((x) => `${x.perms[0] === 'Administrator' ? ':ic-warn:' : ':ic-robot:'} <@${x.m.id}> \`${x.m.user.username}\`\n-# ${x.perms.join(' • ')}`);
    if (strong.length > 18) lines.push(`-# +${strong.length - 18} بوتات أخرى`);
    await say(msg, 'bots', payload(card({ title: ':ic-robot: بوتات السيرفر', head: `بصلاحيات قوية فقط`, thumb: g.iconURL({ extension: 'png', size: 256 }) || undefined, lines: lines.length ? lines : ['لا توجد بوتات بصلاحيات قوية.'], footer: `${bots.length} بوت • ${bots.length - strong.length} بدون صلاحيات قوية` })));
  };

  /* ── AFK ── */
  RUN.afk = async (msg, args, raw) => {
    const g = (afkDb[msg.guild.id] ||= {}), reason = raw.slice(0, 100) || 'بدون سبب';
    g[msg.author.id] = { t: Date.now(), r: reason, m: [] }; saveAfk();
    await okR(msg);
  };
  const afkCd = new Map();
  setInterval(() => { const n = Date.now(); for (const [k, t] of afkCd) if (n - t > 15000) afkCd.delete(k); }, 60000).unref?.();
  client.on(Events.MessageCreate, async (msg) => {
    try {
      if (!msg.guild || msg.author.bot || !msg.content && !msg.attachments.size) return;
      const gdb = afkDb[msg.guild.id];
      if (!gdb || !Object.keys(gdb).length) return;
      const p = msg.content ? parse(msg) : null;
      const me = gdb[msg.author.id];
      if (me && p?.key !== 'afk') {
        delete gdb[msg.author.id]; saveAfk();
        const lines = [`:ic-hourglass: **مدة الغياب:** ${dhms(Date.now() - me.t)}`, `:ic-scroll: **السبب:** ${me.r}`];
        if (me.m.length) {
          lines.push(`\n**:ic-bell: رسائل وصلتك (${me.m.length}):**`);
          for (const x of me.m.slice(-10)) lines.push(`<@${x.f}> في <#${x.c}> ${ts(x.t, 'R')} — [القفز](${x.u})${x.x ? `\n-# ${x.x.replace(/\n/g, ' ')}` : ''}`);
          if (me.m.length > 10) lines.push(`-# +${me.m.length - 10} رسالة أقدم`);
        } else lines.push('\nما جاك أحد بالمنشن.');
        await say(msg, 'afk', payload(card({ color: COLOR.ok, title: ':ic-wave: أهلاً بعودتك', head: `<@${msg.author.id}>`, lines })));
      }
      for (const [uid, u] of msg.mentions.users) {
        const a = gdb[uid];
        if (!a || uid === msg.author.id) continue;
        a.m.push({ f: msg.author.id, c: msg.channelId, u: msg.url, t: Date.now(), x: (msg.content || '').slice(0, 80) });
        if (a.m.length > 25) a.m.shift();
        saveAfk();
        const k = `${msg.guild.id}:${uid}:${msg.channelId}`;
        if (Date.now() - (afkCd.get(k) || 0) < 15000) continue;
        afkCd.set(k, Date.now());
        await notice(msg, `:ic-hourglass: <@${uid}> غير متواجد (AFK) منذ ${dhms(Date.now() - a.t)}\n**السبب:** ${a.r}`, 8);
      }
    } catch (e) { log('afk', e.message); }
  });

  /* ── snipe ── */
  const msgCache = new Map(), snipes = new Map();
  client.on(Events.MessageCreate, (msg) => {
    if (!msg.guild || msg.author?.bot || (!msg.content && !msg.attachments.size)) return;
    msgCache.set(msg.id, { a: msg.author.id, c: (msg.content || '').slice(0, 1000), att: [...msg.attachments.values()].slice(0, 5).map((x) => x.url), ct: msg.createdTimestamp });
    if (msgCache.size > 5000) msgCache.delete(msgCache.keys().next().value);
  });
  client.on(Events.MessageDelete, (msg) => {
    try {
      if (!msg.guild || ignoreDel.has(msg.id) || msg.author?.bot) return;
      const r = msgCache.get(msg.id); msgCache.delete(msg.id);
      const a = msg.author?.id || r?.a, c = msg.content ?? r?.c ?? '', att = msg.attachments?.size ? [...msg.attachments.values()].map((x) => x.url) : (r?.att || []);
      if (!a || (!c && !att.length)) return;
      snipes.set(msg.channelId, { a, c: String(c).slice(0, 1000), att: att.slice(0, 5), t: Date.now(), ct: msg.createdTimestamp || r?.ct });
      if (snipes.size > 500) snipes.delete(snipes.keys().next().value);
    } catch (e) { log('snipe', e.message); }
  });
  RUN.snipe = async (msg) => {
    const s = snipes.get(msg.channelId);
    if (!s) return void (await notice(msg, ':ic-warn: ما في رسائل محذوفة بهذا الروم.'));
    const u = await client.users.fetch(s.a).catch(() => null);
    const lines = [`:ic-user: **الكاتب:** <@${s.a}>${u ? ` • \`@${u.username}\`` : ''}`, `:ic-calendar: **حُذفت:** ${ts(s.t, 'R')} • ${ts(s.t)}`];
    if (s.ct) lines.push(`:ic-scroll: **كُتبت:** ${ts(s.ct, 'R')}`);
    if (s.c) lines.push('', ...s.c.split('\n').map((l) => `> ${l}`));
    if (s.att.length) lines.push('', ...s.att.map((x, i) => `:ic-image: [مرفق ${i + 1}](${x})`));
    await say(msg, 'snipe', payload(card({ color: COLOR.warn, title: ':ic-target: آخر رسالة محذوفة', thumb: u?.displayAvatarURL({ extension: 'png', size: 256, forceStatic: true }), lines })));
  };

  /* ── أوامر الكل: lockall / unlockall / hideall / unhideall (بتأكيد) ── */
  const BULK = {
    lockall: { kind: 'lock', apply: true, verb: 'قفل', icon: ':ic-noentry:' }, unlockall: { kind: 'lock', apply: false, verb: 'فتح', icon: ':ic-check:' },
    hideall: { kind: 'hide', apply: true, verb: 'إخفاء', icon: ':ic-eye:' }, unhideall: { kind: 'hide', apply: false, verb: 'إظهار', icon: ':ic-eye:' },
  };
  function bulkTargets(g, action) {
    const B = BULK[action], bulk = (guildDb(g.id).bulk ||= { hide: [], lock: [] }), ev = g.roles.everyone;
    if (!B.apply) return bulk[B.kind].filter((id) => g.channels.cache.has(id));
    return [...g.channels.cache.values()].filter((ch) => {
      if (!ch.permissionOverwrites || ch.isThread?.() || ch.type === ChannelType.GuildCategory) return false;
      const p = ch.permissionsFor(ev);
      if (!p?.has(P.ViewChannel)) return false;
      if (B.kind === 'hide') return true;
      return (ch.type === ChannelType.GuildText || ch.type === ChannelType.GuildAnnouncement) && p.has(P.SendMessages);
    }).map((ch) => ch.id);
  }
  async function runBulk(g, action, user) {
    const B = BULK[action], bulk = (guildDb(g.id).bulk ||= { hide: [], lock: [] }), ids = bulkTargets(g, action), done = [];
    let fail = 0;
    for (const id of ids) {
      const ch = g.channels.cache.get(id); if (!ch) continue;
      try { await toggleOverwrite(g, ch, B.kind, B.apply, `${action} by ${user.tag}`); done.push(id); } catch { fail++; }
    }
    bulk[B.kind] = B.apply ? [...new Set([...bulk[B.kind], ...done])] : bulk[B.kind].filter((id) => !done.includes(id));
    saveCmd();
    return { ok: done.length, fail, total: ids.length };
  }
  for (const action of Object.keys(BULK)) {
    RUN[action] = async (msg) => {
      const g = msg.guild, B = BULK[action];
      if (!g.members.me?.permissions.has([P.ManageChannels, P.ManageRoles])) return void (await notice(msg, ':ic-cross: البوت يحتاج Manage Channels و Manage Roles.', 6, COLOR.bad));
      const n = bulkTargets(g, action).length;
      if (!n) return void (await notice(msg, B.apply ? ':ic-warn: ما في رومات مناسبة للتنفيذ.' : ':ic-warn: لا توجد رومات مسجّلة من الأمر المعاكس لإرجاعها.'));
      await msg.reply(payload(card({
        color: COLOR.warn, title: `${B.icon} تأكيد: ${DEFS[action].title}`, head: `سيتم **${B.verb}** \`${n}\` روم. هل أنت متأكد؟`, footer: 'التأكيد لك فقط • ينتهي خلال 5 دقائق',
        rows: [row(new ButtonBuilder().setCustomId(`cmdx:cf:${action}:${msg.author.id}:${Date.now()}`).setLabel(':ic-check: تأكيد').setStyle(ButtonStyle.Danger),
          new ButtonBuilder().setCustomId(`cmdx:cx:${msg.author.id}`).setLabel(':ic-cross: إلغاء').setStyle(ButtonStyle.Secondary))],
      }))).catch(() => {});
    };
  }

  /* ═════════════ أوامر جديدة: رتب الصلاحيات • bans • setpic • setline • autoline • hug • marriage ═════════════ */
  const FX_FILE = path.join(DATA_DIR, 'fx.json');
  const LINE_DIR = path.join(DATA_DIR, 'lines');
  try { fs.mkdirSync(LINE_DIR, { recursive: true }); } catch {}
  let fx = readJson(FX_FILE);   // { gid: { roles:{key:id}, pic:[chId], auto:[chId], line:'file', marry:{uid:{p,t}} } }
  const saveFx = () => saveLater('fx', FX_FILE, () => fx, 800);
  const fxg = (gid) => { const f = (fx[gid] ||= {}); f.roles ||= {}; f.pic ||= []; f.auto ||= []; f.marry ||= {}; return f; };
  const OFF_RE = /^(off|reset|ايقاف|إيقاف|الغاء|إلغاء|حذف|مسح)$/i;
  const fetchMember = (g, id) => g.members.fetch(id).catch(() => null);

  /* ── !photo / !live / !here : رتب صلاحيات (تُنشأ تلقائياً وتُعطى/تُسحب) ── */
  const PERM_ROLES = {
    photo: { name: '📷 Photo', perms: [P.AttachFiles, P.EmbedLinks], color: 0x57c7ff, icon: ':ic-image:', label: 'صلاحية الصور' },
    live: { name: '🎥 Live', perms: [P.Stream], color: 0xe74c3c, icon: ':ic-satellite:', label: 'صلاحية الكاميرا والشير سكرين' },
    here: { name: '📢 Mention', perms: [P.MentionEveryone], color: 0xf1c40f, icon: ':ic-bell:', label: 'صلاحية المنشن (@everyone/@here)' },
  };
  async function ensureRole(g, key) {
    const f = fxg(g.id), R = PERM_ROLES[key];
    let role = f.roles[key] && g.roles.cache.get(f.roles[key]);
    if (!role) role = g.roles.cache.find((r) => r.name === R.name && !r.managed);
    if (!role) role = await g.roles.create({ name: R.name, permissions: R.perms, color: R.color, mentionable: false, reason: `!${key} (إنشاء تلقائي)` });
    else if (!role.permissions.has(R.perms)) role = await role.setPermissions(role.permissions.add(...R.perms), `!${key}`);
    if (f.roles[key] !== role.id) { f.roles[key] = role.id; saveFx(); }
    return role;
  }
  for (const key of Object.keys(PERM_ROLES)) {
    RUN[key] = async (msg, args) => {
      const g = msg.guild, R = PERM_ROLES[key], me = g.members.me;
      if (!me?.permissions.has(P.ManageRoles)) return void (await failR(msg, ':ic-cross: البوت يحتاج صلاحية Manage Roles.'));
      let ids = idsFrom(args);
      if (!ids.length) { const r = await refUser(msg); if (r) ids = [r.id]; }
      if (!ids.length) return void (await failR(msg, `:ic-warn: الاستخدام: \`${DEFS[key].usage}\``));
      ids = [...new Set(ids)].slice(0, 10);
      let role;
      try { role = await ensureRole(g, key); } catch (e) { log(key, e.message); return void (await failR(msg, ':ic-cross: ما قدرت أنشئ الرتبة — تأكد من صلاحيات البوت.')); }
      if (role.position >= me.roles.highest.position) return void (await failR(msg, `:ic-cross: رتبة ${role} أعلى من رتبة البوت. ارفع رتبة البوت فوقها.`));
      if (!isAdmin(msg.member) && !isTrusted(msg.member) && g.ownerId !== msg.author.id && role.position >= msg.member.roles.highest.position) return void (await failR(msg, ':ic-cross: رتبة الصلاحية أعلى من رتبتك.'));
      const added = [], removed = [], failed = [];
      for (const id of ids) {
        const mem = await fetchMember(g, id);
        if (!mem) { failed.push(id); continue; }
        try {
          if (mem.roles.cache.has(role.id)) { await mem.roles.remove(role, `!${key} by ${msg.author.tag}`); removed.push(id); }
          else { await mem.roles.add(role, `!${key} by ${msg.author.tag}`); added.push(id); }
        } catch (e) { failed.push(id); }
      }
      if (added.length) await okR(msg);     // إعطاء → صح أخضر
      if (removed.length) await yelR(msg);  // سحب → صح أصفر
      if (!added.length && !removed.length) await failR(msg);
      const fmt = (a) => a.map((x) => `<@${x}>`).join(' ');
      const lines = [added.length && `:ic-check: تم **إعطاء** <@&${role.id}> لـ ${fmt(added)}`, removed.length && `:ic-trash: تم **سحب** <@&${role.id}> من ${fmt(removed)}`, failed.length && `:ic-cross: فشل: ${fmt(failed)}`].filter(Boolean);
      await say(msg, key, payload(card({ color: failed.length && !added.length && !removed.length ? COLOR.bad : R.color, title: `${R.icon} ${R.label}`, lines, footer: 'نفس الأمر مرة ثانية على الشخص يسحب الرتبة منه' })));
    };
  }

  /* ── !bans : قائمة المتبندين (صفحات) ── */
  const banCache = new Map();
  const BAN_PER = 10;
  function bansPanel(cid, owner, page) {
    const d = banCache.get(cid), pages = Math.max(1, Math.ceil(d.list.length / BAN_PER));
    page = clamp(page, 0, pages - 1);
    const lines = d.list.slice(page * BAN_PER, page * BAN_PER + BAN_PER).map((b, n) => `**${page * BAN_PER + n + 1}.** <@${b.id}> \`${b.name}\`\n-# ${b.reason}`);
    return payload(card({
      color: COLOR.bad, title: ':ic-noentry: قائمة المتبندين', head: `**${d.gname}** • العدد: \`${d.list.length}\``, lines: lines.length ? lines : ['لا يوجد أحد متبند.'], footer: `صفحة ${page + 1}/${pages}`,
      rows: [row(new ButtonBuilder().setCustomId(`fx:bp:${owner}:${cid}:${page - 1}`).setLabel(':ic-left: السابق').setStyle(ButtonStyle.Secondary).setDisabled(page <= 0),
        new ButtonBuilder().setCustomId(`fx:bp:${owner}:${cid}:${page + 1}`).setLabel('التالي :ic-right:').setStyle(ButtonStyle.Secondary).setDisabled(page >= pages - 1))],
    }));
  }
  RUN.bans = async (msg) => {
    const g = msg.guild;
    if (!g.members.me?.permissions.has(P.BanMembers)) return void (await failR(msg, ':ic-cross: البوت يحتاج صلاحية Ban Members.'));
    const list = []; let after;
    try {
      for (let n = 0; n < 5; n++) {
        const col = await g.bans.fetch({ limit: 1000, after, cache: false });
        for (const b of col.values()) list.push({ id: b.user.id, name: b.user.username, reason: (b.reason || 'بدون سبب').replace(/\n/g, ' ').slice(0, 80) });
        if (col.size < 1000) break;
        after = col.last().user.id;
      }
    } catch (e) { log('bans', e.message); return void (await failR(msg, ':ic-cross: ما قدرت أجيب قائمة البانات.')); }
    banCache.set(msg.id, { list, gname: g.name, exp: Date.now() + 600e3 });
    for (const [k, v] of banCache) if (v.exp < Date.now()) banCache.delete(k);
    await say(msg, 'bans', bansPanel(msg.id, msg.author.id, 0));
  };

  /* ── !setpic : روم صور ومقاطع فقط (الكلام لحاله يُحذف، ومع الصورة مسموح) ── */
  const isMediaAtt = (a) => /^(image|video)\//.test(a.contentType || '') || /\.(png|jpe?g|gif|webp|avif|heic|bmp|mp4|mov|webm|mkv|m4v)$/i.test(a.name || '');
  RUN.setpic = async (msg, args) => {
    const g = msg.guild, f = fxg(g.id);
    if (/^(list|قائمة)$/i.test(args[0] || '')) return void (await say(msg, 'setpic', payload(card({ title: ':ic-landscape: رومات الصور فقط', lines: [f.pic.length ? f.pic.map((x) => `<#${x}>`).join('\n') : 'لا يوجد.'] }))));
    const ch = targetChannel(msg, args);
    if (!ch.isTextBased?.() || ch.isThread?.() || ch.isVoiceBased?.()) return void (await failR(msg, ':ic-cross: اختر روم كتابي.'));
    if (f.pic.includes(ch.id)) {
      f.pic = f.pic.filter((x) => x !== ch.id); saveFx(); await okR(msg);
      return void (await say(msg, 'setpic', payload(card({ color: COLOR.off, title: ':ic-landscape: تم إلغاء روم الصور', head: `${ch} رجع روم عادي.` }))));
    }
    if (!ch.permissionsFor(g.members.me)?.has([P.ViewChannel, P.ManageMessages])) return void (await failR(msg, `:ic-cross: البوت يحتاج Manage Messages في ${ch}.`));
    f.pic.push(ch.id); saveFx(); await okR(msg);
    await say(msg, 'setpic', payload(card({ color: COLOR.ok, title: ':ic-landscape: تم تعيين روم الصور', head: `${ch} صار **صور ومقاطع فقط** — الرسالة لازم يكون فيها صورة أو مقطع (يجوز معها كلام)، والكلام لحاله يُحذف.`, footer: 'نفس الأمر على الروم مرة ثانية يلغيه • !setpic list للعرض' })));
  };
  const picWarn = new Map();
  async function enforcePic(msg) {
    if (msg.attachments.size && [...msg.attachments.values()].every(isMediaAtt)) return false;   // صورة/مقطع مسموح — حتى لو معها كلام
    const p = msg.content ? parse(msg) : null;
    if (p?.key === 'setpic' && msg.member && canUse(msg.member, 'setpic')) return false;   // يسمح بإلغاء الأمر نفسه
    markDel(msg.id);
    await msg.delete().catch(() => {});
    const k = `${msg.channelId}:${msg.author.id}`;
    if (Date.now() - (picWarn.get(k) || 0) > 8000) {
      picWarn.set(k, Date.now());
      if (picWarn.size > 2000) picWarn.clear();
      const w = await msg.channel.send({ content: `<@${msg.author.id}> :ic-noentry: هذا الروم للصور والمقاطع فقط — لازم ترفق صورة أو مقطع (الكلام مسموح معهم).`, allowedMentions: { users: [msg.author.id] } }).catch(() => null);
      if (w) del(w, 4);
    }
    return true;
  }

  /* ── !setline / !autoline : خط تلقائي ── */
  const isImgAtt = (a) => /^image\/(png|jpeg|gif|webp)$/.test(a.contentType || '') || /\.(png|jpe?g|gif|webp)$/i.test(a.name || '');
  async function pickImage(msg, args) {
    const a = [...msg.attachments.values()].find(isImgAtt);
    if (a) return a.url;
    const u = args.find((x) => /^https?:\/\//i.test(x));
    if (u) return u;
    if (msg.reference?.messageId) {
      const r = await msg.fetchReference().catch(() => null);
      const ra = r && [...r.attachments.values()].find(isImgAtt);
      if (ra) return ra.url;
      const em = r?.embeds.find((e) => e.image?.url || e.thumbnail?.url);
      if (em) return em.image?.url || em.thumbnail.url;
    }
    return null;
  }
  async function saveLine(gid, url) {
    const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
    if (!res.ok) throw new Error('http');
    const type = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    const ext = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp' }[type];
    if (!ext) throw new Error('type');
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > 8 * 1024 * 1024) throw new Error('size');
    for (const x of fs.readdirSync(LINE_DIR)) if (x.startsWith(`${gid}.`)) fs.unlinkSync(path.join(LINE_DIR, x));
    const name = `${gid}.${ext}`;
    fs.writeFileSync(path.join(LINE_DIR, name), buf);
    return name;
  }
  const linePath = (gid) => { const n = fx[gid]?.line; const p = n && path.join(LINE_DIR, n); return p && fs.existsSync(p) ? p : null; };
  RUN.setline = async (msg, args) => {
    const g = msg.guild, f = fxg(g.id);
    if (OFF_RE.test(args[0] || '')) {
      for (const x of fs.readdirSync(LINE_DIR)) if (x.startsWith(`${g.id}.`)) fs.unlinkSync(path.join(LINE_DIR, x));
      delete f.line; f.auto = []; saveFx(); return void (await okR(msg));
    }
    const url = await pickImage(msg, args);
    if (!url) {
      const cur = linePath(g.id);
      if (cur) return void (await msg.reply({ content: ':ic-image: الخط الحالي:', files: [new AttachmentBuilder(cur)], allowedMentions: NOPING }).catch(() => {}));
      return void (await failR(msg, `:ic-warn: ارفق صورة مع الأمر أو رد على صورة أو ضع رابط.\nالاستخدام: \`${DEFS.setline.usage}\``));
    }
    try { f.line = await saveLine(g.id, url); saveFx(); }
    catch (e) { return void (await failR(msg, e.message === 'size' ? ':ic-cross: الصورة أكبر من 8MB.' : e.message === 'type' ? ':ic-cross: الملف مو صورة (png/jpg/gif/webp).' : ':ic-cross: ما قدرت أحمّل الصورة.')); }
    await okR(msg);
    await msg.channel.send({ content: ':ic-check: تم تعيين الخط. فعّله بروم عبر `!autoline #روم`', files: [new AttachmentBuilder(linePath(g.id))], allowedMentions: NOPING }).catch(() => {});
  };
  RUN.autoline = async (msg, args) => {
    const g = msg.guild, f = fxg(g.id);
    if (/^(list|قائمة)$/i.test(args[0] || '')) return void (await say(msg, 'autoline', payload(card({ title: ':ic-toggle: رومات الخط التلقائي', lines: [f.auto.length ? f.auto.map((x) => `<#${x}>`).join('\n') : 'لا يوجد.'] }))));
    const ch = targetChannel(msg, args);
    if (!ch.isTextBased?.() || ch.isThread?.() || ch.isVoiceBased?.()) return void (await failR(msg, ':ic-cross: اختر روم كتابي.'));
    if (f.auto.includes(ch.id)) {
      f.auto = f.auto.filter((x) => x !== ch.id); saveFx(); await okR(msg);
      return void (await say(msg, 'autoline', payload(card({ color: COLOR.off, title: ':ic-toggle: تم إيقاف الخط التلقائي', head: `${ch}` }))));
    }
    if (!linePath(g.id)) return void (await failR(msg, ':ic-warn: عيّن صورة الخط أولاً بـ `!setline`.'));
    if (!ch.permissionsFor(g.members.me)?.has([P.ViewChannel, P.SendMessages, P.AttachFiles])) return void (await failR(msg, `:ic-cross: البوت يحتاج Send Messages و Attach Files في ${ch}.`));
    f.auto.push(ch.id); saveFx(); await okR(msg);
    await say(msg, 'autoline', payload(card({ color: COLOR.ok, title: ':ic-toggle: تم تفعيل الخط التلقائي', head: `${ch} — البوت يرسل الخط بعد الرسائل.`, footer: 'نفس الأمر على الروم مرة ثانية يوقفه • !autoline list للعرض' })));
  };
  const lineTimers = new Map();
  function scheduleLine(msg) {
    const k = msg.channelId;
    if (lineTimers.has(k)) return;                      // رسائل متتالية = خط واحد بعدها
    const p = linePath(msg.guild.id); if (!p) return;
    const t = setTimeout(async () => {
      lineTimers.delete(k);
      try { await msg.channel.send({ files: [new AttachmentBuilder(p)], allowedMentions: NOPING }); } catch (e) { log('autoline', e.message); }
    }, 800);
    t.unref?.(); lineTimers.set(k, t);
  }
  client.on(Events.MessageCreate, async (msg) => {
    try {
      if (!msg.guild || msg.author.bot || msg.system) return;
      const f = fx[msg.guild.id]; if (!f) return;
      if (f.pic?.includes(msg.channelId) && (await enforcePic(msg))) return;
      if (f.auto?.includes(msg.channelId)) scheduleLine(msg);
    } catch (e) { log('fx-msg', e.message); }
  });

  /* ── !hug ── */
  const HUGS = [
    (a, b) => `${a} ضم ${b} بحضن كبير وما يفلته :ic-hug:`, (a, b) => `${a} ركض لـ ${b} وحضنه بقوة :ic-hearts:`, (a, b) => `${a} حضن ${b} من ورا مفاجأة! :ic-hug:`,
    (a, b) => `${a} لف ذراعينه حول ${b} بحضن دافي :ic-coffee:`, (a, b) => `${a} حضن ${b} وقاله: وحشتني! :ic-whiteheart:`, (a, b) => `${a} عطى ${b} حضن الدب الكبير :ic-teddy:`,
    (a, b) => `${a} ضم ${b} ومسح على راسه بحنان :ic-heart:`, (a, b) => `${a} نط على ${b} وحضنه حضن ما ينتسى :ic-whiteheart:`, (a, b) => `${a} حضن ${b} وهمس: لا تحزن، أنا هنا :ic-heart:`,
    (a, b) => `${a} سحب ${b} وحضنه وقال: تعال بس! :ic-heart:`, (a, b) => `${a} حضن ${b} حضن طويل لين نسوا الدنيا :ic-sparkles:`, (a, b) => `${a} فتح ذراعينه و${b} رمى نفسه بحضنه :ic-hug:`,
  ];
  const HUG_SELF = (a) => `${a} حضن نفسه... محد يبي يحضنه؟ :ic-whiteheart:`;
  RUN.hug = async (msg, args) => {
    const id = (await targetUser(msg, args)).id, a = `<@${msg.author.id}>`, b = `<@${id}>`;
    await say(msg, 'hug', payload(card({ color: 0xffb3c6, title: pick([':ic-hug: حضن', ':ic-hug: حضن دافي', ':ic-hearts: حضنة', ':ic-teddy: حضن']), head: id === msg.author.id ? HUG_SELF(a) : pick(HUGS)(a, b) })));
  };

  /* ── !marriage / !divorce ── */
  const marryOf = (gid, uid) => fx[gid]?.marry?.[uid] || null;
  RUN.marriage = async (msg, args) => {
    const g = msg.guild, f = fxg(g.id), me = msg.author.id;
    const tid = idsFrom(args)[0] || (await refUser(msg))?.id;
    if (!tid) {
      const m = marryOf(g.id, me);
      return void (await say(msg, 'marriage', payload(card({ color: m ? 0xff6fa5 : COLOR.off, title: ':ic-star: حالتك الاجتماعية', head: m ? `متزوج من <@${m.p}> منذ ${ts(m.t, 'R')} :ic-ring:` : `أعزب/عزباء.\nللزواج: \`${DEFS.marriage.usage}\`` }))));
    }
    if (tid === me) return void (await failR(msg, ':ic-cross: ما تقدر تتزوج نفسك!'));
    const mem = await fetchMember(g, tid);
    if (!mem || mem.user.bot) return void (await failR(msg, ':ic-cross: العضو غير موجود بالسيرفر أو هو بوت.'));
    const mine = marryOf(g.id, me), his = marryOf(g.id, tid);
    if (mine) return void (await failR(msg, `:ic-warn: انت متزوج من <@${mine.p}> أصلاً! استخدم \`!divorce\` أول.`));
    if (his) return void (await failR(msg, `:ic-warn: <@${tid}> متزوج من <@${his.p}>.`));
    const stamp = Date.now();
    await msg.reply({
      ...payload(card({
        color: 0xff6fa5, title: ':ic-ring: طلب زواج', head: `<@${tid}>، <@${me}> يطلب إيدك! هل توافق؟`, footer: 'الموافقة لك فقط • ينتهي الطلب خلال 5 دقائق',
        rows: [row(new ButtonBuilder().setCustomId(`fx:my:${me}:${tid}:${stamp}`).setLabel(':ic-ring: أوافق').setStyle(ButtonStyle.Success),
          new ButtonBuilder().setCustomId(`fx:mn:${me}:${tid}:${stamp}`).setLabel(':ic-cross: أرفض').setStyle(ButtonStyle.Danger))],
      })),
      allowedMentions: { users: [tid], repliedUser: false },
    }).catch(() => {});
  };
  /* ── !stats / !serverstats (الرسم والبيانات من index.js • الصلاحيات والاختصارات من !cmd) ── */
  RUN.stats = async (msg) => { if (stats) await stats(msg, false); };
  RUN.serverstats = async (msg) => { if (stats) await stats(msg, true); };
  /* ── !profile ── */
  RUN.profile = async (msg, args) => {
    if (!profile) return void (await failR(msg, ':ic-cross: نظام البروفايل غير محمّل.'));
    const u = await targetUser(msg, args);
    const mem = u.id === msg.author.id ? msg.member : await fetchMember(msg.guild, u.id);
    if (!mem) return void (await failR(msg, ':ic-cross: العضو غير موجود بالسيرفر.'));
    if (mem.user.bot) return void (await failR(msg, ':ic-cross: البوتات ما لها بروفايل.'));
    try {
      const sent = await profile.send(msg, mem);
      const c = cfgOf(msg.guild.id, 'profile');
      if (sent && c.delReply) del(sent, c.delSec);
    } catch (e) { log('profile', e.stack || e.message); await failR(msg, ':ic-cross: ما قدرت أرسم البروفايل، حاول مرة ثانية.'); }
  };
  RUN.achievements = async (msg) => {
    if (!ach) return void (await failR(msg, ':ic-cross: نظام الإنجازات غير محمّل.'));
    try { await ach.send(msg); } catch (e) { log('achievements', e.stack || e.message); await failR(msg, ':ic-cross: ما قدرت أفتح الإنجازات، حاول مرة ثانية.'); }
  };
  RUN.gtop = async (msg) => {
    if (!ach) return void (await failR(msg, ':ic-cross: نظام الإنجازات غير محمّل.'));
    try { await ach.sendTop(msg); } catch (e) { log('gtop', e.stack || e.message); await failR(msg, ':ic-cross: ما قدرت أرسم التوب العالمي، حاول مرة ثانية.'); }
  };
  RUN.divorce = async (msg) => {
    const g = msg.guild, f = fxg(g.id), m = marryOf(g.id, msg.author.id);
    if (!m) return void (await failR(msg, ':ic-warn: انت مو متزوج.'));
    delete f.marry[msg.author.id]; delete f.marry[m.p]; saveFx();
    await say(msg, 'divorce', payload(card({ color: COLOR.off, title: ':ic-brokenheart: طلاق', head: `<@${msg.author.id}> طلّق <@${m.p}>.` })));
  };
  client.on(Events.InteractionCreate, async (i) => {
    try {
      if (!i.guild || !i.isButton() || !i.customId.startsWith('fx:')) return;
      const [, kind, a, b, c] = i.customId.split(':');
      if (kind === 'bp') {                              // صفحات !bans (لصاحب الأمر فقط)
        if (i.user.id !== a) return void i.reply({ content: ':ic-cross: هذه القائمة ليست لك.', flags: 64 });
        if (!banCache.has(b)) return void i.update(payload(card({ color: COLOR.off, title: ':ic-hourglass: انتهت القائمة', head: 'أعد كتابة `!bans`.' })));
        return void i.update(bansPanel(b, a, parseInt(c, 10) || 0));
      }
      if (kind !== 'my' && kind !== 'mn') return;
      // a = الخاطب • b = المطلوب • c = وقت الطلب
      if (kind === 'mn' && i.user.id !== a && i.user.id !== b) return void i.reply({ content: ':ic-cross: هذا الطلب ليس لك.', flags: 64 });
      if (kind === 'my' && i.user.id !== b) return void i.reply({ content: ':ic-cross: فقط الشخص المطلوب يقدر يوافق.', flags: 64 });
      if (Date.now() - Number(c) > 300000) return void i.update(payload(card({ color: COLOR.off, title: ':ic-hourglass: انتهى طلب الزواج' })));
      if (kind === 'mn') return void i.update({ ...payload(card({ color: COLOR.off, title: ':ic-brokenheart: تم رفض الطلب', head: i.user.id === b ? `<@${b}> رفض طلب <@${a}>.` : `<@${a}> سحب طلبه.` })), allowedMentions: NOPING });
      const f = fxg(i.guild.id);
      if (f.marry[a] || f.marry[b]) return void i.update(payload(card({ color: COLOR.off, title: ':ic-warn: ما تقدر تكمل', head: 'أحدكم تزوج بالفعل.' })));
      const t = Date.now(); f.marry[a] = { p: b, t }; f.marry[b] = { p: a, t }; saveFx();
      await i.update({ ...payload(card({ color: 0xff6fa5, title: ':ic-ring: مبروووك! :ic-party:', head: `<@${a}> :ic-hearts: <@${b}>\nصرتوا متزوجين رسمياً!` })), allowedMentions: NOPING });
    } catch (e) { log('fx-ui', e.stack || e.message); if (!i.replied && !i.deferred) i.reply({ content: ':ic-cross: صار خطأ، حاول مرة ثانية.', flags: 64 }).catch(() => {}); }
  });

  /* ═════════════ لوحة !cmd ═════════════ */
  const stIcon = (on) => (on ? ':ic-check:' : ':ic-noentry:');
  /* نصوص لوحة !cmd (عربي / إنجليزي حسب لغة البوت بالسيرفر) */
  const CMS = {
    ar: {
      title: 'لوحة الأوامر', sub: 'تحكم بصلاحيات وإعدادات كل أمر في البوت', ph: 'اختر قسم الأوامر...', n: (x) => `${x} أمر`, off: (x) => `${x} معطّل`,
      stat: (a, b, c) => `الأوامر | \`${a}\` • الأقسام | \`${b}\` • المعطّلة | \`${c}\``, hint: 'اختر أمراً من القائمة الثانية لفتح إعداداته',
      pick: 'اختر أمراً للتعديل...', back: 'رجوع للأقسام', foot: 'اختر قسماً من القائمة أو اكتب !cmd ثم اسم الأمر مباشرة',
    },
    en: {
      title: 'Commands Panel', sub: 'Control permissions and settings for every bot command', ph: 'Select a category...', n: (x) => `${x} command${x === 1 ? '' : 's'}`, off: (x) => `${x} disabled`,
      stat: (a, b, c) => `Commands | \`${a}\` • Categories | \`${b}\` • Disabled | \`${c}\``, hint: 'Pick a command from the second menu to open its settings',
      pick: 'Select a command to edit...', back: 'Back to categories', foot: 'Pick a category or type !cmd followed by a command name',
    },
  };
  const cms = (gid) => CMS[lang(gid) === 'en' ? 'en' : 'ar'];
  function homePanel(guild) {
    const s = cms(guild.id), cats = Object.keys(CATS).filter((c) => keysOf(c).length);
    const total = cats.reduce((n, c) => n + keysOf(c).length, 0), off = cats.reduce((n, c) => n + keysOf(c).filter((k) => !cfgOf(guild.id, k).on).length, 0);
    return payload(card({
      title: `:ic-gear: ${s.title}`, head: `-# ${s.sub}\n${s.stat(total, cats.length, off)}`, thumb: client.user.displayAvatarURL({ extension: 'png', size: 256 }),
      footer: s.foot, rows: [catSelect(undefined, guild.id)],
    }));
  }
  /* قائمة الأقسام: الاسم + عدد الأوامر (والمعطّل منها إن وُجد) */
  const catSelect = (cur, gid) => {
    const en = lang(gid) === 'en', s = cms(gid);
    return row(new StringSelectMenuBuilder().setCustomId('cmdx:cat').setPlaceholder(s.ph)
      .addOptions(Object.keys(CATS).filter((v) => keysOf(v).length).map((value) => {
        const ks = keysOf(value), off = ks.filter((k) => !cfgOf(gid, k).on).length;
        return { value, label: `:ic-${CATS[value].icon}: ${catName(value, en)}`.slice(0, 100), description: `${s.n(ks.length)}${off ? ` • ${s.off(off)}` : ''}`, default: value === cur };
      })));
  };
  /* صفحات قائمة الأوامر: 23 أمر بالصفحة + خيارات «الصفحة السابقة/التالية» (حد ديسكورد 25 خيار) */
  const PAGE = 23;
  const pageOfKey = (cat, key) => Math.max(0, Math.floor(keysOf(cat).indexOf(key) / PAGE));
  const protTag = (k) => (DEFS[k].trustOnly ? ' · محمي' : '');
  function catPanel(guild, cat, page = 0) {
    const en = lang(guild.id) === 'en', s = cms(guild.id), all = keysOf(cat), pages = Math.max(1, Math.ceil(all.length / PAGE));
    page = clamp(Number(page) || 0, 0, pages - 1);
    const ks = all.slice(page * PAGE, page * PAGE + PAGE);
    const opts = ks.map((k) => ({ value: k, label: `:ic-${DEFS[k].icon}: ${k}${protTag(k)}`.slice(0, 100), description: cmdTitleOf(k, en).slice(0, 100) }));
    if (page > 0) opts.unshift({ value: `__pg:${cat}:${page - 1}`, label: en ? '← Previous page' : '← الصفحة السابقة' });
    if (page < pages - 1) opts.push({ value: `__pg:${cat}:${page + 1}`, label: en ? 'Next page →' : '→ الصفحة التالية' });
    return payload(card({
      title: `:ic-${CATS[cat].icon}: ${catName(cat, en)}${pages > 1 ? ` · ${en ? 'Page' : 'صفحة'} ${page + 1}/${pages}` : ''}`, head: `${HELP.catDesc(cat, en)}\n-# ${s.hint}`,
      rows: [catSelect(cat, guild.id), row(new StringSelectMenuBuilder().setCustomId(`cmdx:pick:${cat}`).setPlaceholder(s.pick).addOptions(opts)),
      row(new ButtonBuilder().setCustomId('cmdx:back:home').setLabel(`:ic-left: ${s.back}`).setStyle(ButtonStyle.Secondary))],
    }));
  }
  const SETTINGS = [
    ['allowU', ':ic-user: الأشخاص المسموحين', 'اختر أشخاصاً يسمح لهم باستخدام الأمر'],
    ['allowR', ':ic-tag: الرتب المسموحة', 'اختر رتباً يسمح لها باستخدام الأمر'],
    ['allowC', ':ic-hash: القنوات المسموحة', 'الأمر يعمل فقط بهذه القنوات/التصنيفات'],
    ['denyU', ':ic-noentry: الأشخاص الممنوعين', 'أشخاص ممنوعون من الأمر'],
    ['denyR', ':ic-noentry: الرتب الممنوعة', 'رتب ممنوعة من الأمر'],
    ['denyC', ':ic-noentry: القنوات الممنوعة', 'الأمر لا يعمل بهذه القنوات/التصنيفات'],
    ['alias', ':ic-pencil: الاختصارات', 'أسماء بديلة تعمل مع ! وبدونها'],
    ['nums', ':ic-hourglass: فترة الانتظار وحذف الرد', 'الثواني للانتظار ولحذف رد البوت'],
  ];
  /* ───────────── لوحة إعدادات الأمر (أزرار) ─────────────
   * الرأس: اسم الأمر + حالته بزر تفعيل/تعطيل • ملخص • أزرار: الرتب/الأشخاص/القنوات (لوحة مسموح+ممنوع لكل واحدة)
   * فترة الانتظار • حذف الرد • الاختصارات • (للعقوبات: إلزام السبب • السبب المخصص • المدة الافتراضية • الأسباب) • إعادة التعيين • رجوع */
  const accTxt = (ids, kind, dflt) => (ids.length ? mentionList(ids, kind) : dflt);
  function cmdPanel(guild, key, note) {
    const d = DEFS[key], c = cfgOf(guild.id, key), name = baseName(guild.id, key);
    const B = (id, label, style = ButtonStyle.Secondary) => new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style);
    const access = (c.allowU.length || c.allowR.length) ? 'محصور بالأشخاص/الرتب المسموحة' : d.perm ? `من يملك صلاحية \`${d.permName}\`` : 'الجميع';
    const lines = [
      `**الرتب** — مسموح: ${accTxt(c.allowR, 'r', d.perm ? `حسب صلاحية \`${d.permName}\`` : 'الكل')} | ممنوع: ${accTxt(c.denyR, 'r', 'بدون')}`,
      `**الأشخاص** — مصرّح: ${accTxt(c.allowU, 'u', 'بدون')} | ممنوع: ${accTxt(c.denyU, 'u', 'بدون')}`,
      `**القنوات** — مسموح: ${accTxt(c.allowC, 'c', 'الكل')} | ممنوع: ${accTxt(c.denyC, 'c', 'بدون')}`,
      '',
      `**فترة الانتظار:** ${c.cd ? `${c.cd} ثانية` : 'بدون'}`,
      `**حذف الرد تلقائياً:** ${c.delReply ? `مفعّل (بعد ${c.delSec} ثانية)` : 'معطّل'}`,
      `**الاختصارات:** ${c.alias.length ? c.alias.map((x) => `\`${x}\``).join(' ') : 'بدون'}`,
      ...(d.panelLines ? ['', ...d.panelLines(guild, c)] : []),
      ...MODX.lines(key, c),
    ];
    const box = new ContainerBuilder().setAccentColor(c.on ? COLOR.main : COLOR.off);
    box.addSectionComponents(new SectionBuilder().addTextDisplayComponents(T(`## :ic-gear: إعدادات الأمر \`${key}\`\n-# ${d.desc}`))
      .setThumbnailAccessory(new ThumbnailBuilder().setURL(client.user.displayAvatarURL({ extension: 'png', size: 128 }))))
      .addTextDisplayComponents(T(`**الاستخدام:** \`${name}${d.usage.replace(/^!\S+/, '')}\`\n**من يقدر يستخدمه:** ${access}`))
      .addSeparatorComponents(SEP())
      .addSectionComponents(new SectionBuilder().addTextDisplayComponents(T(`**حالة الأمر**\n${c.on ? 'مفعّل' : 'معطّل'}`))
        .setButtonAccessory(B(`cmdx:tog:${key}`, c.on ? 'تعطيل' : 'تفعيل', c.on ? ButtonStyle.Danger : ButtonStyle.Success)))
      .addTextDisplayComponents(T(lines.join('\n')))
      .addSeparatorComponents(SEP(false)).addTextDisplayComponents(T(`-# ${note || 'الممنوع يغلب المسموح • الأدمن والموثوق يتخطون كل القيود • تحديد أشخاص/رتب مسموحة يحصر الأمر عليهم'}`))
      .addActionRowComponents(row(B(`cmdx:grp:${key}:roles`, 'الرتب'), B(`cmdx:grp:${key}:users`, 'الأشخاص'), B(`cmdx:grp:${key}:chans`, 'القنوات'), B(`cmdx:ref:${key}`, 'تحديث')))
      .addActionRowComponents(row(B(`cmdx:cdm:${key}`, 'فترة الانتظار'), B(`cmdx:del:${key}`, c.delReply ? 'إيقاف حذف الرد' : 'تفعيل حذف الرد', c.delReply ? ButtonStyle.Primary : ButtonStyle.Secondary), B(`cmdx:alm:${key}`, 'الاختصارات')))
      .addActionRowComponents(...MODX.rows(key, c), ...(d.panelRows ? d.panelRows(guild, c) : []))
      .addActionRowComponents(row(B(`cmdx:rst:${key}`, 'إعادة التعيين', ButtonStyle.Danger),
        B(`cmdx:back:${d.cat}:${pageOfKey(d.cat, key)}`, ':ic-left: رجوع')));
    return payload(box);
  }
  function resetConfirm(key) {
    return payload(card({
      color: COLOR.bad, title: `:ic-warn: إعادة تعيين \`${key}\``,
      head: 'يرجّع كل إعدادات الأمر للافتراضي: الصلاحيات • القنوات • الاختصارات • الانتظار • حذف الرد' + (DEFS[key]?.punish ? ' • الأسباب الجاهزة' : '') + '.\nهذا الإجراء ما ينعكس.',
      rows: [row(new ButtonBuilder().setCustomId(`cmdx:rstok:${key}`).setLabel('تأكيد الإعادة').setStyle(ButtonStyle.Danger),
        new ButtonBuilder().setCustomId(`cmdx:pick2:${key}`).setLabel('تراجع').setStyle(ButtonStyle.Secondary))],
    }));
  }
  const ENT = {
    allowU: ['u', 'الأشخاص المسموحين'], allowR: ['r', 'الرتب المسموحة'], allowC: ['c', 'القنوات المسموحة'],
    denyU: ['u', 'الأشخاص الممنوعين'], denyR: ['r', 'الرتب الممنوعة'], denyC: ['c', 'القنوات الممنوعة'],
  };
  function entPanel(guild, key, what) {
    const [kind, label] = ENT[what], cur = cfgOf(guild.id, key)[what].slice(0, 25), id = `cmdx:ent:${key}:${what}`;
    let menu;
    if (kind === 'u') { menu = new UserSelectMenuBuilder().setCustomId(id).setPlaceholder('اختر الأشخاص...'); if (cur.length) menu.setDefaultUsers(...cur); }
    else if (kind === 'r') { menu = new RoleSelectMenuBuilder().setCustomId(id).setPlaceholder('اختر الرتب...'); if (cur.length) menu.setDefaultRoles(...cur); }
    else {
      menu = new ChannelSelectMenuBuilder().setCustomId(id).setPlaceholder('اختر القنوات/التصنيفات...')
        .setChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.GuildVoice, ChannelType.GuildStageVoice, ChannelType.GuildCategory);
      if (cur.length) menu.setDefaultChannels(...cur);
    }
    menu.setMinValues(0).setMaxValues(25);
    return payload(card({
      title: `:ic-gear: أمر \`${key}\``, head: `**${label}**\n-# اختر حتى 25 • لإزالة الكل اضغط «مسح الكل»`, lines: [`الحالي: ${mentionList(cfgOf(guild.id, key)[what], kind)}`],
      rows: [row(menu), row(new ButtonBuilder().setCustomId(`cmdx:clr:${key}:${what}`).setLabel(':ic-trash: مسح الكل').setStyle(ButtonStyle.Danger),
        new ButtonBuilder().setCustomId(`cmdx:pick2:${key}`).setLabel(':ic-left: رجوع').setStyle(ButtonStyle.Secondary))],
    }));
  }

  /* لوحة مجموعة (رتب/أشخاص/قنوات): قائمتان — مسموح وممنوع — بنفس الصفحة */
  const GROUPS = {
    roles: { kind: 'r', allow: 'allowR', deny: 'denyR', name: 'الرتب', a: 'الرتب المسموحة', d: 'الرتب الممنوعة' },
    users: { kind: 'u', allow: 'allowU', deny: 'denyU', name: 'الأشخاص', a: 'الأشخاص المصرّح لهم', d: 'الأشخاص الممنوعون' },
    chans: { kind: 'c', allow: 'allowC', deny: 'denyC', name: 'القنوات', a: 'القنوات المسموحة', d: 'القنوات الممنوعة' },
  };
  const grpOf = (what) => Object.keys(GROUPS).find((k) => GROUPS[k].allow === what || GROUPS[k].deny === what);
  function pickMenu(guild, id, kind, cur, ph) {
    let m;
    if (kind === 'u') { m = new UserSelectMenuBuilder().setCustomId(id).setPlaceholder(ph); const x = cur.slice(0, 25); if (x.length) m.setDefaultUsers(...x); }
    else if (kind === 'r') { m = new RoleSelectMenuBuilder().setCustomId(id).setPlaceholder(ph); const x = cur.filter((r) => guild.roles.cache.has(r)).slice(0, 25); if (x.length) m.setDefaultRoles(...x); }
    else {
      m = new ChannelSelectMenuBuilder().setCustomId(id).setPlaceholder(ph)
        .setChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.GuildVoice, ChannelType.GuildStageVoice, ChannelType.GuildCategory);
      const x = cur.filter((r) => guild.channels.cache.has(r)).slice(0, 25); if (x.length) m.setDefaultChannels(...x);
    }
    return m.setMinValues(0).setMaxValues(25);
  }
  function grpPanel(guild, key, grp, note) {
    const G0 = GROUPS[grp], c = cfgOf(guild.id, key), d = DEFS[key];
    const hint = grp === 'chans' ? 'المسموحة: الأمر يشتغل فيها فقط • الممنوعة: ما يشتغل فيها'
      : `المسموحون: الأمر يُحصر عليهم${d.perm ? ` بدل صلاحية \`${d.permName}\`` : ''} • الممنوعون: ما يقدرون يستعملونه`;
    return payload(card({
      title: `:ic-gear: أمر \`${key}\` — ${G0.name}`, head: note,
      lines: [`**${G0.a}:** ${mentionList(c[G0.allow], G0.kind)}`, `**${G0.d}:** ${mentionList(c[G0.deny], G0.kind)}`, '', `-# ${hint}`, '-# الممنوع يغلب المسموح • اختر حتى 25 من كل قائمة • أزل الاختيار لمسحها'],
      rows: [
        row(pickMenu(guild, `cmdx:ent:${key}:${G0.allow}`, G0.kind, c[G0.allow], `${G0.a}...`)),
        row(pickMenu(guild, `cmdx:ent:${key}:${G0.deny}`, G0.kind, c[G0.deny], `${G0.d}...`)),
        row(new ButtonBuilder().setCustomId(`cmdx:clr:${key}:${G0.allow}`).setLabel('مسح المسموح').setStyle(ButtonStyle.Secondary).setDisabled(!c[G0.allow].length),
          new ButtonBuilder().setCustomId(`cmdx:clr:${key}:${G0.deny}`).setLabel('مسح الممنوع').setStyle(ButtonStyle.Secondary).setDisabled(!c[G0.deny].length),
          new ButtonBuilder().setCustomId(`cmdx:pick2:${key}`).setLabel(':ic-left: رجوع').setStyle(ButtonStyle.Secondary)),
      ],
    }));
  }

  /* ═════════════ التفاعلات ═════════════ */
  function parseAliases(gid, key, raw) {
    const taken = allTaken(gid, key), out = [], bad = [];
    for (const w0 of String(raw).split(/[\s,،\n]+/).map((x) => x.trim()).filter(Boolean)) {
      const w = stripBang(w0);
      if (!w || w.length > 20 || !/^[\p{L}\p{N}_-]+$/u.test(w) || taken.has(w)) { bad.push(w0); continue; }
      if (!out.includes(w)) out.push(w);
    }
    return { out: out.slice(0, 10), bad };
  }
  const textInput = (id, label, val, required, long, max = 400) => {
    const t = new TextInputBuilder().setCustomId(id).setLabel(label)
    .setStyle(long ? TextInputStyle.Paragraph : TextInputStyle.Short).setRequired(required).setMaxLength(max);
    if (val !== undefined && val !== null && String(val) !== '') t.setValue(String(val));
    return row(t);
  };

  /* ── سجل العقوبات: كائن مشترك تملأه tools.js (الأوامر تستدعي HIST.record بعد كل عقوبة) ── */
  const HIST = { record() {} };

  /* ── نظام العقوبات (mod.js) ── */
  const MODX = require('./mod')({
    lang,
    client, DATA_DIR, log, DEFS, CATS, RUN, P, Events, cfgOf, card, payload, notice, say, failR, refUser, isAdmin,
    COLOR, ts, saveLater, row, ButtonBuilder, ButtonStyle, ModalBuilder, textInput, StringSelectMenuBuilder, UserSelectMenuBuilder, trust, icon, radmins, lang, hist: HIST, okR, yelR,
  });

  /* ── أوامر السجن (prison.js) ── */
  const PRX = require('./prison')({ readReason: MODX.readReason, client, DATA_DIR, log, DEFS, RUN, P, Events, card, payload, say, failR, refUser, trust, COLOR, saveLater, hist: HIST });

  /* ── أوامر إضافية (extra.js): شات • صوت • لفل • عقوبات • رتب • ترفيه ── */
  const EXX = require('./extra')({ client, DATA_DIR, log, DEFS, CATS, RUN, card, payload, say, notice, failR, okR, refUser, idsFrom, trust, COLOR, ts, saveLater, isAdmin, icon, get, lvCfg, lv: ctx.lv, save: ctx.save, readReason: MODX.readReason, hist: HIST });
  require('./access')({ client, DEFS, CATS, RUN, card, payload, say, failR, okR, COLOR, cfgOf, saveCmd, resolveTok });
  require('./extra2')({ client, DATA_DIR, log, DEFS, CATS, RUN, card, payload, say, notice, failR, okR, refUser, idsFrom, trust, COLOR, ts, saveLater, isAdmin, icon, get });

  /* ── القيف اواي (giveaway.js) ── */
  const GWX = require('./giveaway')({ client, DATA_DIR, log, DEFS, CATS, RUN, card, payload, say, failR, okR, COLOR, ts, saveLater });

  /* ── أدوات إضافية (tools.js): سجل العقوبات • روم الاقتراحات • رتب مؤقتة • حذف تلقائي ── */
  const TLX = require('./tools')({ client, DATA_DIR, log, DEFS, CATS, RUN, card, payload, say, notice, failR, okR, yelR, refUser, idsFrom, trust, COLOR, ts, saveLater, isAdmin, markDel, hist: HIST });

  /* ── سحب الصلاحيات (down.js): !down • !undown ── */
  const DWX = require('./down')({ client, DATA_DIR, log, DEFS, RUN, card, payload, say, failR, refUser, trust, COLOR, ts, saveLater, isAdmin, cfgOf, saveCmd, readReason: MODX.readReason, hist: HIST, MODX });

  /* ── أوامر إدارية جديدة (admin2.js): unbanall • unmuteall • unprisonall • reasons • addemojis ── */
  const A2X = require('./admin2')({ client, log, DEFS, RUN, P, cfgOf, saveCmd, card, payload, say, failR, okR, COLOR, row, ModalBuilder, textInput, StringSelectMenuBuilder, trust, isAdmin, MODX, PRX });

  /* ── سجلات العقوبات (punishlogs.js): لكل عقوبة أمر سجل ── */
  CATS.punishlogs = { icon: 'clipboard', name: 'سجلات العقوبات', desc: 'سجل خاص لكل عقوبة + سجل العضو الكامل', order: [] };
  const PLX = require('./punishlogs')({ client, log, DEFS, RUN, card, payload, say, failR, refUser, idsFrom, COLOR, ts, getHist: TLX.getHist });

  /* ── مسؤولو العقوبات (modules/punishadmins.js): من يقدر يفك العقوبات ── */
  const PAX = require('../modules/punishadmins')({ client, log, trust, DATA_DIR, getHist: TLX.getHist, idsFrom, refUser });

  /* ── !rooms (rooms.js): الإداريين الغير موجودين بالفويس ── */
  const RMX = require('./rooms')({ client, log, DEFS, RUN, cfgOf, saveCmd, card, payload, say, notice, failR, COLOR, trust, isAdmin });

  /* ── أدوات الرومات والرتب والأسماء (serverkit.js): ccreate cdelete cclone cmove emptychannels emptyroles nickreset nickresetall dehoist ── */
  require('./serverkit')({ client, DATA_DIR, log, DEFS, RUN, card, payload, say, failR, refUser, trust, COLOR, get, saveLater });

  /* ═════════════ ترتيب أقسام !cmd (آخر خطوة بعد تحميل كل الملفات) ═════════════
   * - الأوامر العامة: معلومات وأدوات للجميع
   * - أوامر اللفلات: الرانك • التوب • البروفايل • ستات • XP
   * - العقوبات: كل العقوبات على الأعضاء فقط (كتابي/صوتي/تايم اوت/طرد/باند/سجن/سحب صلاحيات + فكها)
   * - سجلات العقوبات: سجل لكل عقوبة + !history + قوائم المتبندين/التايم اوت/التحذيرات
   * - أوامر الطوارئ والجماعية: اللي تأثر على السيرفر كله (قفل/إخفاء/فك جماعي)
   */
  const SECTIONS = {
    chat: {
      icon: 'chat', name: 'الشات', desc: 'حذف • قفل • إخفاء • وضع بطيء • خط تلقائي • رسائل',
      keys: ['afk', 'autoline', 'autodel', 'clear', 'clearbots', 'dm', 'embed', 'esnipe', 'greet', 'here', 'hide', 'hideall', 'lock', 'lockall', 'nuke', 'photo', 'pin', 'poll', 'rename', 'say', 'setline', 'setpic', 'setsuggest', 'slowmode', 'snipe', 'suggestion', 'topic', 'unhide', 'unhideall', 'unlock', 'unlockall', 'unpin'],
    },
    voice: {
      icon: 'mic', name: 'الفويس', desc: 'ميوت • دفن • طرد • نقل • حد الروم • الكاميرا • الإداريين بالفويس',
      keys: ['deaflog', 'live', 'move', 'rooms', 'uvdeaf', 'uvmute', 'vblock', 'vdeaf', 'vkick', 'vkickall', 'vlimit', 'vlist', 'vlock', 'vmove', 'vmoveall', 'vmute', 'vmuteall', 'vmutelog', 'vsummon', 'vunblock', 'vunlock', 'vunmuteall'],
    },
    channels: {
      icon: 'hash', name: 'الرومات', desc: 'إنشاء • حذف • نسخ • نقل • الرومات الخاملة',
      keys: ['cclone', 'ccreate', 'cdelete', 'cmove', 'emptychannels'],
    },
    roles: {
      icon: 'tag', name: 'الرولات', desc: 'إعطاء • سحب • إنشاء • رتب خاصة ومؤقتة • معلومات الرتب',
      keys: ['arole', 'emptyroles', 'inrole', 'norole', 'rdelete', 'rolecolor', 'roleall', 'roleinfo', 'rolename', 'roles', 'rolestrip', 'roletoggle', 'rrole', 'sound', 'temprole'],
    },
    privroles: {
      icon: 'palette', name: 'الرتب الخاصة', desc: 'رتبة خاصة للعضو • لوق الرتب الخاصة • لون وأيقونة الرتبة • عرض كل الرتب',
      keys: ['allroles', 'lcreate', 'myrole', 'rcreate', 'roleicon', 'setcolor'],
    },
    names: {
      icon: 'pencil', name: 'الأسماء', desc: 'تغيير النك • إرجاع النكات • إزالة رموز الرفع',
      keys: ['dehoist', 'nickreset', 'nickresetall', 'setnick'],
    },
    mod: {
      icon: 'hammer', name: 'الإدارة', desc: 'عقوبات • سجلات • فك جماعي • قيف اواي • أدوات المشرفين',
      keys: ['addemojis', 'adminlist', 'ban', 'banlog', 'bans', 'bots', 'clwarn', 'down', 'downlog', 'gcancel', 'gend', 'gentries', 'glist', 'greroll', 'gstart', 'history', 'kick', 'kicklog', 'mute', 'mutelog', 'prison', 'prisonlog', 'reasons', 'softban', 'softbanlog', 'tempban', 'tempbanlog', 'timeout', 'timeoutlog', 'timeouts', 'unban', 'unbanall', 'undown', 'unmute', 'unmuteall', 'unprison', 'unprisonall', 'untimeout', 'warn', 'warnings', 'warnlog'],
    },
    protection: {
      icon: 'lock', name: 'الحماية', desc: 'الموثوقين • مدراء الأوامر المقفولة',
      keys: ['radmins', 'trust', 'trustlist', 'untrust'],
    },
    basic: {
      icon: 'gear', name: 'الأساسية', desc: 'أوامر أساسية ومعلومات للجميع',
      keys: ['allow', 'avatar', 'banner', 'deny', 'help', 'perms', 'ping', 'serverinfo', 'suggest', 'userinfo'],
    },
    stats: {
      icon: 'chart', name: 'الإحصائيات', desc: 'الرانك • التوب • البروفايل • الإنجازات • الستات • XP • الدعوات',
      keys: ['achievements', 'addxp', 'gtop', 'invite', 'profile', 'rank', 'removexp', 'resetlevel', 'serverstats', 'setlevel', 'stats', 'top', 'topinvite', 'xp'],
    },
    fun: {
      icon: 'party', name: 'الترفيه', desc: 'حضن • بوسة • زواج • ألعاب • نسب',
      keys: ['8ball', 'choose', 'coin', 'dice', 'divorce', 'funny', 'hug', 'iq', 'kiss', 'marriage', 'pat', 'rate', 'rps', 'ship', 'slap'],
    },
    owner: {
      icon: 'crown', name: 'أدوات الاونر', desc: 'أفتار • بنر • اسم • حالة البوت • مالك السيرفر',
      keys: ['owner', 'setavatar', 'setbanner', 'setname', 'setstats'],
    },
  };
  {
    const old = { ...CATS };
    for (const k of Object.keys(CATS)) delete CATS[k];
    const placed = new Set();
    for (const [cat, sec] of Object.entries(SECTIONS)) {
      const keys = sec.keys.filter((k) => DEFS[k] && !placed.has(k));
      keys.forEach((k) => { DEFS[k].cat = cat; placed.add(k); });
      CATS[cat] = { icon: sec.icon, name: sec.name, desc: sec.desc, order: keys };
    }
    // أي أمر جديد مستقبلاً (ما ذُكر فوق) يروح لقسم «الأساسية» بآخر القائمة
    for (const k of Object.keys(DEFS)) if (!placed.has(k)) { DEFS[k].cat = 'basic'; CATS.basic.order.push(k); }
    void old;
  }

  client.on(Events.InteractionCreate, async (i) => {
    try {
      if (!i.guild || !i.customId?.startsWith('cmdx:')) return;
      const cp = i.customId.split(':');
      if (cp[1] === 'cx' || cp[1] === 'cf') {          // تأكيد/إلغاء الأوامر الجماعية (لصاحب الأمر فقط)
        const owner = cp[1] === 'cx' ? cp[2] : cp[3];
        if (i.user.id !== owner) return void i.reply({ content: ':ic-cross: هذا التأكيد ليس لك.', flags: 64 });
        if (cp[1] === 'cx') return void i.update(payload(card({ color: COLOR.off, title: ':ic-cross: تم الإلغاء' })));
        if (!BULK[cp[2]]) return;
        if (Date.now() - Number(cp[4]) > 300000) return void i.update(payload(card({ color: COLOR.off, title: ':ic-hourglass: انتهت صلاحية التأكيد', head: 'أعد كتابة الأمر.' })));
        await i.update(payload(card({ color: COLOR.warn, title: `${BULK[cp[2]].icon} ${DEFS[cp[2]].title}`, head: ':ic-hourglass: جاري التنفيذ...' })));
        const r = await runBulk(i.guild, cp[2], i.user);
        return void (await i.editReply(payload(card({ color: r.fail ? COLOR.warn : COLOR.ok, title: `${BULK[cp[2]].icon} ${DEFS[cp[2]].title}`, head: `تم **${BULK[cp[2]].verb}** \`${r.ok}\` من \`${r.total}\` روم.${r.fail ? `\n:ic-warn: فشل \`${r.fail}\` (تحقق من صلاحيات البوت وترتيب رتبته).` : ''}` }))));
      }
      if (!trust.is(i.guild, i.user.id)) return void i.reply({ content: ':ic-noentry: لوحة الأوامر لصاحب السيرفر والموثوقين فقط.', flags: 64 });
      const g = i.guild, [, kind, a, b] = i.customId.split(':');
      const upd = (p) => i.update(p);

      if (i.isModalSubmit()) {
        const key = b, c = cfgOf(g.id, key);
        if (!DEFS[key]) return;
        let note, view = 'panel';
        if (a === 'alias') {
          const { out, bad } = parseAliases(g.id, key, i.fields.getTextInputValue('v'));
          c.alias = out; note = `:ic-check: تم حفظ الاختصارات.${bad.length ? ` تم تجاهل: ${bad.map((x) => `\`${x}\``).join(' ')} (مستخدمة/غير صالحة)` : ''}`;
        } else if (MODX.modalKinds.has(a)) {
          const r = MODX.onModal(a, key, c, i.fields); note = r.note; view = r.view;
        } else if (a === 'cd') {
          c.cd = clamp(parseInt(i.fields.getTextInputValue('cd'), 10) || 0, 0, 3600); note = ':ic-check: تم حفظ فترة الانتظار.';
        } else if (a === 'del') {
          c.delSec = clamp(parseInt(i.fields.getTextInputValue('ds'), 10) || 8, 1, 300); c.delReply = true; note = `:ic-check: سيُحذف رد البوت بعد ${c.delSec} ثانية.`;
        } else {
          c.cd = clamp(parseInt(i.fields.getTextInputValue('cd'), 10) || 0, 0, 3600);
          c.delSec = clamp(parseInt(i.fields.getTextInputValue('ds'), 10) || 8, 1, 300);
          note = ':ic-check: تم حفظ الأرقام.';
        }
        saveCmd();
        const out = view === 'reasons' ? MODX.reasonsPanel(key, c, note) : cmdPanel(g, key, note);
        return void (i.isFromMessage() ? i.update(out) : i.reply({ ...out, flags: 64 | V2 }));
      }

      if (kind === 'cat') return void upd(catPanel(g, i.values[0]));
      if (kind === 'pick') {
        if (i.values[0].startsWith('__pg:')) { const [, pc, pn] = i.values[0].split(':'); return void upd(catPanel(g, CATS[pc] ? pc : a, Number(pn))); }
        return void upd(cmdPanel(g, i.values[0]));
      }
      if (kind === 'back') return void upd(a === 'home' ? homePanel(g) : catPanel(g, a, Number(b) || 0));
      if (!DEFS[a]) return;
      const key = a, c = cfgOf(g.id, key);

      if (kind === 'pick2') return void upd(cmdPanel(g, key));
      if (MODX.kinds.has(kind)) { if (await MODX.onButton(i, kind, key, c, saveCmd, () => cmdPanel(g, key))) return; }
      if (kind === 'grp') return void upd(GROUPS[b] ? grpPanel(g, key, b) : cmdPanel(g, key));
      if (kind === 'ref') return void upd(cmdPanel(g, key, ':ic-refresh: تم التحديث.'));
      if (kind === 'cdm') return void i.showModal(new ModalBuilder().setCustomId(`cmdx:m:cd:${key}`).setTitle(`فترة انتظار ${key}`)
        .addComponents(textInput('cd', 'فترة الانتظار بالثواني (0 = بدون)', c.cd, true, false, 4)));
      if (kind === 'alm') return void i.showModal(new ModalBuilder().setCustomId(`cmdx:m:alias:${key}`).setTitle(`اختصارات ${key}`)
        .addComponents(textInput('v', 'اختصارات تعمل مع ! وبدونها (سطر لكل واحد)', c.alias.join('\n'), false, true, 300)));
      if (kind === 'rst') return void upd(resetConfirm(key));
      if (kind === 'rstok') { delete guildDb(g.id).cmds[key]; saveCmd(); return void upd(cmdPanel(g, key, ':ic-check: رجعت الإعدادات الافتراضية.')); }
      if (kind === 'set') {
        const what = i.values[0];
        if (ENT[what]) return void upd(entPanel(g, key, what));
        if (what === 'alias') return void i.showModal(new ModalBuilder().setCustomId(`cmdx:m:alias:${key}`).setTitle(`اختصارات ${key}`)
          .addComponents(textInput('v', 'اختصارات تعمل مع ! وبدونها (سطر لكل واحد)', c.alias.join('\n'), false, true, 300)));
        if (what === 'nums') return void i.showModal(new ModalBuilder().setCustomId(`cmdx:m:nums:${key}`).setTitle(`أرقام ${key}`)
          .addComponents(textInput('cd', 'فترة الانتظار بالثواني (0 = بدون)', c.cd, true, false, 4), textInput('ds', 'حذف رد البوت بعد كم ثانية', c.delSec, true, false, 3)));
        return;
      }
      if (kind === 'ent') {
        if (!ENT[b]) return;
        c[b] = [...i.values]; saveCmd();
        return void upd(grpPanel(g, key, grpOf(b), ':ic-check: تم الحفظ.'));
      }
      if (kind === 'clr') { if (!ENT[b]) return; c[b] = []; saveCmd(); return void upd(grpPanel(g, key, grpOf(b), ':ic-check: تم المسح.')); }
      if (kind === 'tog') { c.on = !c.on; saveCmd(); return void upd(cmdPanel(g, key)); }
      if (kind === 'del') {
        if (c.delReply) { c.delReply = false; saveCmd(); return void upd(cmdPanel(g, key)); }
        return void i.showModal(new ModalBuilder().setCustomId(`cmdx:m:del:${key}`).setTitle(`حذف رد ${key}`)
          .addComponents(textInput('ds', 'يُحذف رد البوت بعد كم ثانية', c.delSec, true, false, 3)));
      }
    } catch (e) {
      log('cmd-ui', e.stack || e.message);
      if (!i.replied && !i.deferred) i.reply({ content: ':ic-cross: صار خطأ، حاول مرة ثانية.', flags: 64 }).catch(() => {});
    }
  });

  /* لوحات !cmd / !automod / !reply — يستخدمها أمر الكتابة وأمر السلاش بنفس الصلاحيات */
  async function openPanel(msg, tok, args) {
    const gid = msg.guild.id;
    if (tok === '!automod' && !isTrusted(msg.member)) return void (await notice(msg, ':ic-noentry: لوحة الحماية التلقائية لصاحب السيرفر والموثوقين فقط.', 5, COLOR.bad));
    if (tok === '!cmd' && !isTrusted(msg.member)) return void (await notice(msg, ':ic-noentry: لوحة الأوامر لصاحب السيرفر والموثوقين فقط.', 5, COLOR.bad));
    if (!isAdmin(msg.member) && !isTrusted(msg.member)) return void (await notice(msg, ':ic-cross: هذا الأمر للمشرفين (Administrator) فقط.', 5, COLOR.bad));
    if (tok === '!automod') return void (await msg.reply({ ...panels.automod(get(gid)), allowedMentions: NOPING }));
    if (tok === '!reply') { lvCfg(get(gid)); return void (await msg.reply({ ...panels.reply(get(gid)), allowedMentions: NOPING })); }
    if (args[0]) {
      const a0 = args[0].toLowerCase(), k = DEFS[stripBang(a0)] ? stripBang(a0) : (resolveTok(gid, a0) || resolveTok(gid, `!${a0}`));
      if (!k) return void (await notice(msg, `:ic-warn: ما لقيت أمر باسم \`${args[0]}\`. اكتب \`!cmd\` لعرض الأقسام.`));
      return void (await msg.reply(cmdPanel(msg.guild, k)));
    }
    return void (await msg.reply(homePanel(msg.guild)));
  }
  /* تنفيذ أمر عادي: نفس البوابة (الصلاحيات • المنع • الروم • الانتظار) ثم نفس دالة التنفيذ — للكتابة وللسلاش */
  async function runCommand(msg, key, args, raw) {
    if (DEFS[key].native) return void (await lvRun?.(msg, key));  // top/rank: منطقهم بملف index.js
    const lk = await PAX.check(msg, key, args).catch((e) => { log('punishadmins', e.message); return null; }); // مسؤولو العقوبات: قفل فك العقوبات
    if (!(await gate(msg, key, { mgr: !!lk?.bypass }))) return;
    if (lk?.deny) return void (await failR(msg, lk.deny));
    await TRACE.run({ actor: msg.author.id, cmd: key }, () => RUN[key](msg, args, raw));
  }

  /* ═════════════ استقبال الرسائل ═════════════ */
  client.on(Events.MessageCreate, async (msg) => {
    try {
      if (!msg.guild || msg.author.bot || !msg.member || !msg.content) return;
      const p = parse(msg);
      if (!p) return;
      const { tok, args, raw, key } = p;
      if (tok === '!cmd' || tok === '!automod' || tok === '!reply') return void (await openPanel(msg, tok, args));
      if (!key || DEFS[key].native) return;          // top/rank يعالجها ملف index.js عبر CMD.keyOf + CMD.gate
      await runCommand(msg, key, args, raw);
    } catch (e) { log('cmd', e.stack || e.message); }
  });

  /* ═════════════ أوامر السلاش ═════════════
   * الأوامر العادية: مجمّعة بأقسامها (/punish ban ...) وتمر على runCommand نفسه.
   * اللوحات: /cmd /automod /reply — لنفس شروط !cmd و !automod و !reply. */
  if (slash) {
    slash.groups({ DEFS, CATS, run: (msg, key, raw, args) => runCommand(msg, key, args, raw) });
    const one = (name, tok, desc, options) => slash.panel(name, desc, (msg, i) => openPanel(msg, tok, tok === '!cmd' && i?.options?.getString('command') ? [i.options.getString('command')] : []), options);
    one('cmd', '!cmd', 'لوحة تخصيص الأوامر وصلاحياتها (لصاحب السيرفر والموثوقين)', [{ type: 3, name: 'command', description: 'اسم أمر لفتح إعداداته مباشرة (اختياري)', required: false }]);
    one('automod', '!automod', 'لوحة الحماية التلقائية AutoMod (لصاحب السيرفر والموثوقين)');
    one('reply', '!reply', 'لوحة الردود التلقائية (للمشرفين)');
  }

  /* تهيئة الدعوات (لقطة أولية لعدد الاستخدامات السابقة) */
  client.once(Events.ClientReady, () => { client.guilds.cache.forEach((g) => ensureBase(g).catch(() => {})); });
  client.on(Events.GuildCreate, (g) => ensureBase(g).catch(() => {}));

  return {
    isPrisoned: (gid, uid) => PRX.isPrisoned(gid, uid),
    recordJoin, recordLeave, gate, invStats, marryOf, // marryOf: يستخدمه profile.js لعرض الزواج
    count: () => Object.keys(DEFS).length,
    // حذف بيانات سيرفر كامل (من الإعدادات العامة)
    purge(gid) {
      delete cdb[gid]; saveCmd(); delete idb[gid]; saveInv(); delete afkDb[gid]; saveAfk(); delete radDb[gid]; radSave();
      for (const m of [MODX, PRX, EXX, TLX, GWX]) { try { m?.purge?.(gid); } catch (e) { log('purge', e.message); } }
    },
    // يرجع 'rank' أو 'top' إذا كانت الرسالة تطابق اسم الأمر (مع !) أو اختصاراته (مع ! أو بدونها)
    keyOf(msg) {
      const t = msg.content.trim().toLowerCase();
      if (/\s/.test(t)) return null;
      const k = resolveTok(msg.guild.id, t);
      return k === 'rank' || k === 'top' ? k : null;
    },
    homePanel,
    punishAdmins: PAX,
    _test: { RUN, CATS, keysOf, cfgOf, parseDur, parseAliases, ageText, invStats, idb, cdb, DEFS, cmdPanel, homePanel, catPanel, entPanel, resolveTok, aliasMap, parse, canUse, dhms, bulkTargets },
  };
};
