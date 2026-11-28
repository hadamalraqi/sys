'use strict';
/* ═════════════ أوامر السلاش (slash.js) ═════════════
 * كل أمر بالبوت يعمل أيضاً كأمر سلاش، وبنفس الصلاحيات تماماً: ما فيه فحص صلاحيات مكرر هنا.
 * السلاش يبني «رسالة وهمية» (shim) تشبه رسالة الكتابة، ويمرّرها لنفس البوابة (gate) ونفس دوال التنفيذ (RUN)
 * اللي تستخدمها أوامر ! — فأي تغيير بصلاحيات !cmd (مسموح/ممنوع/روم/انتظار/موثوقين) ينطبق على السلاش مباشرة.
 *
 * الشكل: ديسكورد يحدّ أوامر السلاش بـ 100 أمر، والبوت فيه أكثر من 130 أمراً، لذلك تُجمَّع بأقسامها:
 *   /punish ban • /chat clear • /roles arole • /voice vmove ...  (القسم = أمر، الأمر = أمر فرعي)
 * + أوامر اللوحات (/admin /welcome /cmd ...) تسجّلها الملفات الثانية عبر S.panel().
 *
 * التسجيل تلقائي عند تشغيل البوت (ويُتخطى إذا ما تغيّرت الأوامر). لو ما ظهرت الأوامر بسيرفر: أعد دعوة البوت برابط فيه
 * Scopes: bot + applications.commands (من Developer Portal ← OAuth2 ← URL Generator).
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { Collection, Events, MessageFlags, ApplicationCommandOptionType: OT, InteractionContextType, ApplicationIntegrationType } = require('discord.js');

const MAX_CMD_SIZE = 6000;   // حد ديسكورد 8000 حرف لكل أمر (أسماء + أوصاف + خيارات) — نترك هامش أمان
const MAX_SUBS = 25;         // حد ديسكورد للأوامر الفرعية بالأمر الواحد
const EPHEMERAL = MessageFlags.Ephemeral ?? 64;
const ACK_SEC = 6;           // الرد المؤقت («تم») يختفي بعد كم ثانية

/* ───────────── خيارات كل أمر ─────────────
 * تُستخرج تلقائياً من سطر الاستخدام (usage) بالترتيب الذي يقرأه الأمر:  <@عضو> [السبب] [#روم] ...
 * ما لا يُستخرج صح تلقائياً يُعرَّف يدوياً هنا (OVERRIDES). نوع الخانة: user • role • channel • text • attachment • ref
 *   s(name, desc, type, required, extra)  —  extra: { choices: [..] }  أو  { join: '|' } (لدمج خانات بفاصل)
 */
const s = (name, desc, type = 'text', required = false, extra = {}) => ({ name, desc, type, required, ...extra });
const MEMBER = s('member', 'العضو', 'user', true);
const MEMBER_OPT = s('member', 'العضو (اختياري)', 'user');
const CHANNEL_OPT = s('channel', 'الروم (اختياري)', 'channel');
const ID = s('id', 'آيدي الحساب (لو العضو مو بالسيرفر)', 'text');
const REASON = s('reason', 'رقم السبب أو السبب', 'text');
const OVERRIDES = {
  /* الباند يقبل عضواً من القائمة أو آيدي حساب خارج السيرفر */
  ban: [MEMBER_OPT, ID, REASON],
  softban: [MEMBER_OPT, ID, REASON],
  tempban: [MEMBER_OPT, ID, s('duration', 'المدة (مثل 1d)', 'text', true), REASON],
  unban: [MEMBER_OPT, s('id', 'آيدي المحظور', 'text'), REASON],
  addxp: [MEMBER, s('amount', 'العدد', 'text', true), s('type', 'نوع اللفل (بدونه كتابي)', 'text', false, { choices: ['voice'] })],
  removexp: [MEMBER, s('amount', 'العدد', 'text', true), s('type', 'نوع اللفل (بدونه كتابي)', 'text', false, { choices: ['voice'] })],
  setlevel: [MEMBER, s('level', 'اللفل', 'text', true), s('type', 'نوع اللفل (بدونه كتابي)', 'text', false, { choices: ['voice'] })],
  resetlevel: [MEMBER, s('type', 'نوع اللفل (بدونه الكل)', 'text', false, { choices: ['text', 'voice'] })],
  roleall: [s('role', 'الرتبة', 'role', true), s('target', 'لمن تُعطى', 'text', false, { choices: ['humans', 'bots', 'all'] })],
  rps: [s('choice', 'اختيارك', 'text', true, { choices: ['حجر', 'ورقة', 'مقص'] })],
  suggestion: [s('action', 'الإجراء', 'text', true, { choices: ['accept', 'deny'] }), s('number', 'رقم الاقتراح', 'text', true), REASON],
  radmins: [s('action', 'الإجراء', 'text', true, { choices: ['add', 'remove', 'list'] }), s('member', 'العضو (لـ add / remove)', 'user')],
  history: [s('action', 'امسح سجل عضو (أدمن فقط)', 'text', false, { choices: ['clear'] }), MEMBER_OPT],
  greet: [s('action', 'الإجراء (بدونه يفتح اللوحة)', 'text', false, { choices: ['on', 'off', 'time'] }), s('seconds', 'الثواني 5-30 (لـ time)', 'text')],
  autodel: [s('duration', 'المدة (مثل 30s) أو off أو list', 'text'), CHANNEL_OPT],
  lcreate: [s('mode', 'off لإلغاء اللوق (بدونه يعرض الحالي)', 'text', false, { choices: ['off'] }), s('channel', 'روم اللوق', 'channel')],
  setsuggest: [s('mode', 'auto • off', 'text', false, { choices: ['auto', 'off'] }), CHANNEL_OPT],
  clwarn: [MEMBER, s('which', 'رقم التحذير أو all', 'text')],
  slowmode: [s('time', '10s • 5m • 1h • off (بدونه يعرض الحالي)', 'text'), CHANNEL_OPT],
  setpic: [s('list', 'اعرض القائمة', 'text', false, { choices: ['list'] }), CHANNEL_OPT],
  autoline: [s('list', 'اعرض القائمة', 'text', false, { choices: ['list'] }), CHANNEL_OPT],
  setline: [s('image', 'صورة الخط', 'attachment'), s('link', 'رابط صورة أو off لحذف الخط', 'text')],
  addemojis: [s('emojis', 'إيموجي / رابط / آيدي (أكثر من واحد بمسافة)', 'text'), s('name', 'الاسم', 'text'), s('image', 'صورة بدل الإيموجي', 'attachment')],
  choose: [s('text', 'خيار1 | خيار2 | ...', 'text', true)],
  poll: [s('text', 'السؤال | خيار1 | خيار2 ...', 'text', true)],
  embed: [CHANNEL_OPT, s('text', 'العنوان | النص', 'text', true)],
  say: [CHANNEL_OPT, s('message', 'الرسالة', 'text', true)],
  topic: [CHANNEL_OPT, s('text', 'النص', 'text', true)],
  rename: [CHANNEL_OPT, s('name', 'الاسم الجديد', 'text', true)],
  vmove: [MEMBER, s('channel', 'الروم الصوتي', 'channel', true)],
  vmoveall: [s('from', 'من روم (اختياري)', 'channel'), s('to', 'إلى روم', 'channel', true)],
  vlimit: [s('limit', 'العدد 0-99 (0 = بدون حد)', 'text', true), s('channel', 'الروم الصوتي (اختياري)', 'channel')],
  temprole: [s('action', 'الإجراء (بدونه = إعطاء رتبة مؤقتة)', 'text', false, { choices: ['remove', 'list', 'default'] }), MEMBER_OPT, s('role', 'الرتبة', 'role'), s('duration', 'المدة (مثل 1d) أو off', 'text')],
  rcreate: [MEMBER_OPT, s('name', 'الاسم', 'text'), s('color', 'اللون (مثل #ff0000)', 'text')],
  pin: [s('message_id', 'آيدي الرسالة', 'ref', true)],
  unpin: [s('message_id', 'آيدي الرسالة', 'ref', true)],
  gstart: [s('duration', 'المدة (مثل 1h)', 'text', true), s('winners', 'عدد الفائزين', 'text', true), s('prize', 'الجائزة', 'text', true), s('role', 'رتبة مطلوبة', 'role')],
  greroll: [s('message_id', 'آيدي رسالة القيف اواي', 'text'), s('winners', 'عدد الفائزين', 'text')],
  ccreate: [s('type', 'نوع الروم (بدونه كتابي)', 'text', false, { choices: ['text', 'voice', 'category', 'stage', 'forum', 'news'] }), s('category', 'التصنيف (اختياري)', 'channel'), s('name', 'الاسم (أكثر من اسم بفاصل |)', 'text', true)],
  cdelete: [s('channel', 'الروم', 'channel', true), s('channel2', 'روم إضافي', 'channel'), s('channel3', 'روم إضافي', 'channel')],
  cclone: [CHANNEL_OPT, s('name', 'الاسم الجديد (اختياري)', 'text'), s('all', 'للتصنيف: انسخ الرومات اللي داخله', 'text', false, { choices: ['all'] })],
  cmove: [s('channel', 'الروم', 'channel', true), s('category', 'التصنيف الجديد', 'channel'), s('action', 'أو: ترتيب / إخراج من التصنيف', 'text', false, { choices: ['none', 'up', 'down', 'top', 'bottom'] }), s('amount', 'العدد (لـ up / down)', 'text'), s('sync', 'مزامنة صلاحيات التصنيف', 'text', false, { choices: ['sync'] })],
  emptychannels: [s('days', 'عدد الأيام (افتراضي 30)', 'text')],
  emptyroles: [s('exclude', 'رتبة لاستثنائها', 'role'), s('exclude2', 'رتبة لاستثنائها', 'role'), s('exclude3', 'رتبة لاستثنائها', 'role')],
  vmuteall: [s('channel', 'الروم الصوتي (اختياري)', 'channel')],
  vunmuteall: [],
  vkickall: [s('channel', 'الروم الصوتي (اختياري)', 'channel')],
  vsummon: [s('role', 'الرتبة', 'role', true)],
  vlock: [s('channel', 'الروم الصوتي (اختياري)', 'channel')],
  vunlock: [s('channel', 'الروم الصوتي (اختياري)', 'channel')],
  rolestrip: [s('role', 'الرتبة', 'role', true)],
  norole: [s('type', 'بدونه البشر فقط', 'text', false, { choices: ['bots', 'all'] })],
  nickreset: [MEMBER],
  nickresetall: [],
  dehoist: [MEMBER_OPT],
};

/* ───────────── استخراج الخيارات من usage ───────────── */
const NAME_HINTS = [
  [/آيدي الرسالة/, 'message_id', 'آيدي الرسالة'], [/سبب/, 'reason', 'السبب'], [/مدة/, 'duration', 'المدة'], [/رتب أخرى/, 'more_roles', 'رتب إضافية (منشن / آيدي)'],
  [/#لون/, 'color', 'اللون (مثل #ff0000)'], [/رابط|إيموجي/, 'link', 'الرابط'], [/الرسالة|الاقتراح|السؤال|النص|أي شي/, 'text', 'النص'],
  [/الاسم/, 'name', 'الاسم'], [/العدد|رقم/, 'count', 'العدد'], [/آيدي/, 'id', 'الآيدي'],
];
const REPLY_HINT = /^\s*(رد|بالرد)/;

function classify(g) {
  const t = g.trim();
  if (!t || REPLY_HINT.test(t) || /^رد\b/.test(t)) return null;
  if (/#لون/.test(t)) return { type: 'text', hint: '#لون' };
  if (/رتب أخرى/.test(t)) return { type: 'text', hint: 'رتب أخرى' };
  if (/@رتبة|رتبة/.test(t) && /@|آيدي|اسم/.test(t)) return { type: 'role' };
  if (/#/.test(t)) return { type: 'channel' };
  if (/@عضو|@\s*$|^@$/.test(t) || (/آيدي/.test(t) && !/الرسالة|رسالة/.test(t) && !/رتبة/.test(t))) return { type: 'user' };
  return { type: 'text', hint: t };
}

function parseUsage(key, usage) {
  const raw = String(usage || '').replace(/\([^)]*\)/g, ' ').split('•')[0];
  const body = raw.replace(new RegExp(`^\\s*!?${key}\\b`, 'i'), '');
  const slots = [], used = new Map();
  const uniq = (n) => { const c = (used.get(n) || 0) + 1; used.set(n, c); return c === 1 ? n : `${n}${c}`; };
  const re = /([<[])([^>\]]*)[>\]]/g;
  let m;
  while ((m = re.exec(body))) {
    const required = m[1] === '<', c = classify(m[2]);
    if (!c) continue;
    if (c.type === 'user') slots.push(s(uniq('member'), 'العضو', 'user', required));
    else if (c.type === 'role') slots.push(s(uniq('role'), 'الرتبة', 'role', required));
    else if (c.type === 'channel') slots.push(s(uniq('channel'), 'الروم', 'channel', required));
    else {
      if (/رتب أخرى/.test(c.hint)) { slots.push(s(uniq('role'), 'رتبة إضافية', 'role'), s(uniq('role'), 'رتبة إضافية', 'role')); continue; }
      const h = NAME_HINTS.find(([r]) => r.test(c.hint)) || [null, 'text', c.hint];
      slots.push(s(uniq(h[1]), String(h[2]).slice(0, 80), 'text', required));
    }
  }
  return slots;
}

/* خانات الأمر النهائية (بالترتيب الذي تُركَّب به الوسائط) */
function specOf(key, def) {
  if (key in OVERRIDES) return OVERRIDES[key];
  return parseUsage(key, def.usage);
}

/* ديسكورد: الخيارات الإلزامية أولاً */
const orderForDiscord = (slots) => [...slots.filter((x) => x.required), ...slots.filter((x) => !x.required)];
const OPT_TYPE = { user: OT.User, role: OT.Role, channel: OT.Channel, attachment: OT.Attachment, text: OT.String, ref: OT.String };

function optionJson(x) {
  const o = { name: x.name, description: (x.desc || x.name).slice(0, 100), type: OPT_TYPE[x.type], required: !!x.required };
  if (x.choices) o.choices = x.choices.map((c) => ({ name: c, value: c }));
  if ((x.type === 'text' || x.type === 'ref') && !x.choices) o.maxLength = 1000;
  return o;
}
const sizeOf = (c) => JSON.stringify(c, (k, v) => (['name', 'description', 'value'].includes(k) || typeof v === 'object' ? v : undefined)).length;

/* ───────────── تركيب الوسائط من خيارات السلاش ───────────── */
function composeArgs(slots, opts) {
  const parts = [], users = [], roles = [], channels = [], attachments = [];
  let ref = null;
  for (const x of slots) {
    if (x.type === 'user') { const u = opts.getUser(x.name); if (u) { parts.push(`<@${u.id}>`); users.push(u); } }
    else if (x.type === 'role') { const r = opts.getRole(x.name); if (r) { parts.push(`<@&${r.id}>`); roles.push(r); } }
    else if (x.type === 'channel') { const c = opts.getChannel(x.name); if (c) { parts.push(`<#${c.id}>`); channels.push(c); } }
    else if (x.type === 'attachment') { const a = opts.getAttachment(x.name); if (a) attachments.push(a); }
    else if (x.type === 'ref') { const v = (opts.getString(x.name) || '').trim(); if (v) ref = v; }
    else { const v = (opts.getString(x.name) || '').trim(); if (v) parts.push(v); }
  }
  return { raw: parts.join(' '), users, roles, channels, attachments, ref };
}

/* ───────────── الرسالة الوهمية ───────────── */
function makeMsg(i, content, extra = {}) {
  const { users = [], roles = [], channels = [], attachments = [], ref = null } = extra;
  let sentFirst = false, deleted = false, reacted = null, replied = false;
  const clean = (p) => {
    const o = typeof p === 'string' ? { content: p } : { ...p };
    delete o.reply; delete o.failIfNotExists;
    if (typeof o.flags === 'number') { o.flags &= ~EPHEMERAL; if (!o.flags) delete o.flags; }
    return o;
  };
  const msg = {
    id: i.id, guild: i.guild, guildId: i.guildId, channel: i.channel, channelId: i.channelId, member: i.member, author: i.user,
    content, createdTimestamp: i.createdTimestamp, createdAt: i.createdAt, url: i.channel?.url || null, system: false, webhookId: null, partial: false,
    attachments: new Collection(attachments.map((a) => [a.id, a])),
    mentions: {
      users: new Collection(users.map((u) => [u.id, u])),
      members: new Collection(users.map((u) => [u.id, i.guild.members.cache.get(u.id)]).filter(([, m]) => m)),
      roles: new Collection(roles.map((r) => [r.id, r])),
      channels: new Collection(channels.map((c) => [c.id, c])),
      everyone: false, has: () => false, repliedUser: null,
    },
    reference: ref ? { messageId: ref, channelId: i.channelId, guildId: i.guildId } : null,
    interaction: i, isSlash: true,
    fetchReference: async () => (ref ? i.channel.messages.fetch(ref).catch(() => null) : null),
    async reply(p) {
      const o = clean(p);
      replied = true;
      if (!sentFirst) { sentFirst = true; return i.editReply(o); }
      return i.followUp(o);
    },
    react(e) { reacted = e; return Promise.resolve(); },
    delete() { deleted = true; return Promise.resolve(); },
    /* يُستدعى بعد انتهاء الأمر: لو الأمر ما ردّ برسالة (يكتفي بإيموجي أو يحذف أمره) نغلق «يفكر...» بدون ما نتركها معلّقة */
    async _finish() {
      if (sentFirst) return;
      sentFirst = true;
      const quiet = () => i.deleteReply().catch(() => {});
      if (deleted && !reacted) return void (await quiet());
      const text = reacted ? `${typeof reacted === 'string' ? reacted : ''} تم.` : ':information_source: ما صار شي — الأمر قد يكون معطّلاً أو غير مسموح لك هنا.';
      await i.editReply({ content: text, allowedMentions: { parse: [] } }).catch(() => {});
      setTimeout(quiet, ACK_SEC * 1000).unref?.();
    },
    get _replied() { return replied; },
  };
  return msg;
}

/* ───────────── السجل ───────────── */
module.exports = function initSlash({ client, log = () => {}, DATA_DIR }) {
  const handlers = new Map();   // اسم الأمر → async (msg, interaction) => void
  const panels = [];            // أوامر اللوحات: { name, description }
  const groupsSrc = [];         // مصادر الأوامر المجمّعة (تُبنى عند التسجيل)
  const REG = new Map();        // `${cmd}/${sub}` → { key, slots }

  /* أمر لوحة (admin / welcome / ...): fn تستقبل الرسالة الوهمية وتتصرف مثل معالج !admin بالضبط */
  function panel(name, description, fn, options = []) {
    if (handlers.has(name)) return;
    handlers.set(name, (msg, i) => fn(msg, i));
    panels.push({ name, description: String(description).slice(0, 100), options });
  }

  /* الأوامر المجمّعة من DEFS: run(msg, key, raw, args) هي نفس بوابة !  (gate + RUN) */
  function groups({ DEFS, CATS, run, skip = () => false }) { groupsSrc.push({ DEFS, CATS, run, skip }); }

  function buildCommands() {
    const out = [], taken = new Set(panels.map((p) => p.name));
    for (const p of panels) out.push({ name: p.name, description: p.description, options: p.options, contexts: [InteractionContextType.Guild], integrationTypes: [ApplicationIntegrationType.GuildInstall] });
    for (const { DEFS, CATS, run, skip } of groupsSrc) {
      const byCat = {};
      for (const [key, d] of Object.entries(DEFS)) { if (skip(key, d)) continue; (byCat[d.cat] ||= []).push(key); }
      for (const [cat, keys] of Object.entries(byCat)) {
        let cur = null, n = 0;
        const flush = () => { if (cur?.options.length) out.push(cur); cur = null; };
        const start = () => {
          n += 1;
          let name = String(cat).toLowerCase().replace(/[^a-z0-9_-]/g, '') || 'cmds';
          if (n > 1) name += n;
          while (taken.has(name)) name += 'x';
          taken.add(name);
          cur = { name, description: String(CATS[cat]?.name || cat).slice(0, 100), options: [], contexts: [InteractionContextType.Guild], integrationTypes: [ApplicationIntegrationType.GuildInstall] };
          handlers.set(name, async (msg, i) => {
            const sub = i.options.getSubcommand(), r = REG.get(`${i.commandName}/${sub}`);
            if (!r) return void (await msg.reply(':warning: الأمر غير معروف، أعد تشغيل ديسكورد لتحديث القائمة.'));
            const a = composeArgs(r.slots, i.options);
            msg.content = `!${r.key}${a.raw ? ` ${a.raw}` : ''}`;
            for (const u of a.users) msg.mentions.users.set(u.id, u);
            for (const u of a.users) { const m = i.guild.members.cache.get(u.id) || await i.guild.members.fetch(u.id).catch(() => null); if (m) msg.mentions.members.set(u.id, m); }
            for (const x of a.attachments) msg.attachments.set(x.id, x);
            if (a.ref) { msg.reference = { messageId: a.ref, channelId: i.channelId, guildId: i.guildId }; msg.fetchReference = async () => i.channel.messages.fetch(a.ref).catch(() => null); }
            await run(msg, r.key, a.raw, a.raw ? a.raw.split(/\s+/) : []);
          });
        };
        start();
        for (const key of keys) {
          const slots = specOf(key, DEFS[key]);
          const sub = { type: OT.Subcommand, name: key, description: String(DEFS[key].title || key).slice(0, 100), options: orderForDiscord(slots).map(optionJson) };
          if (cur.options.length >= MAX_SUBS || sizeOf(cur) + sizeOf(sub) > MAX_CMD_SIZE) { flush(); start(); }
          cur.options.push(sub);
          REG.set(`${cur.name}/${key}`, { key, slots });
        }
        flush();
      }
    }
    return out;
  }

  async function install() {
    try {
      const cmds = buildCommands();
      // ما نعيد التسجيل إذا الأوامر نفسها (يوفّر طلبات ديسكورد عند كل إعادة تشغيل)
      const hash = crypto.createHash('sha1').update(JSON.stringify(cmds)).digest('hex'), file = DATA_DIR ? path.join(DATA_DIR, 'slash-hash.json') : null;
      let last = {};
      try { last = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* أول تشغيل */ }
      if (last.hash === hash && last.app === client.application.id) return void log('slash', `الأوامر محدّثة (${cmds.length})`);
      await client.application.commands.set(cmds);
      try { if (file) fs.writeFileSync(file, JSON.stringify({ hash, app: client.application.id })); } catch { /* غير مهم */ }
      log('slash', `تم تسجيل ${cmds.length} أمر سلاش`);
    } catch (e) { log('slash-register', e.stack || e.message); }
  }
  if (client.isReady?.()) install(); else client.once(Events.ClientReady, install);

  client.on(Events.InteractionCreate, async (i) => {
    try {
      if (!i.isChatInputCommand?.()) return;
      const h = handlers.get(i.commandName);
      if (!h) return;
      if (!i.guild || !i.member) return void i.reply({ content: ':warning: أوامر البوت تعمل داخل السيرفرات فقط.', flags: EPHEMERAL }).catch(() => {});
      await i.deferReply();                                   // لازم قبل أي شي: ديسكورد يعطينا 3 ثواني فقط
      const msg = makeMsg(i, `!${i.commandName}`);
      try { await h(msg, i); }
      catch (e) { log('slash', `${i.commandName}: ${e.stack || e.message}`); if (!msg._replied) await msg.reply(':x: صار خطأ أثناء تنفيذ الأمر.').catch(() => {}); }
      finally { await msg._finish(); }
    } catch (e) { log('slash-dispatch', e.message); }
  });

  return { panel, groups, buildCommands, makeMsg, REG };
};
module.exports.parseUsage = parseUsage;
module.exports.specOf = specOf;
module.exports.composeArgs = composeArgs;
module.exports.makeMsg = makeMsg;
