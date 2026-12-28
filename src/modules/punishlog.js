'use strict';
/* ═════════════ توثيق العقوبات (punishlog.js) ═════════════
 * كل عقوبة تتنفذ بالبوت (باند • طرد • تحذير • ميوت • تايم اوت • سجن ...) تنتوثّق تلقائياً بقناة مخصصة.
 *  - بدون أي صور (لا تاخذ مساحة): إمبد جاهز، أو رسالة عادية بقالب تعدّله بنفسك
 *  - المتغيرات: {type} {member} {admin} {time} {reason}
 *  - اختياري: «آخر 5 رسائل» للعضو كنص صغير (تُحفظ بالذاكرة فقط، لا ملفات ولا صور)
 *  - قناة لكل نوع عقوبة + قناة موحّدة (تُستخدم لأي نوع ما له قناة)
 * الربط: tools.js يرسل الحدث client.emit('punishLogged', gid, uid, type, by, reason, durMs)
 * customId: pl:<action>:<userId>[:<arg>]   •   البيانات: data/punishlog.json (إعدادات فقط)
 */
const fs = require('fs');
const path = require('path');
const {
  Events, ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, ChannelSelectMenuBuilder,
  ModalBuilder, TextInputBuilder, TextInputStyle, ChannelType, EmbedBuilder, AttachmentBuilder, AuditLogEvent, MessageFlags,
  PermissionFlagsBits: P, ContainerBuilder, TextDisplayBuilder, SeparatorBuilder, SeparatorSpacingSize,
} = require('discord.js');

module.exports = function initPunishLog({ client, log, trust, DATA_DIR, langOf = () => 'ar' }) {
  const FILE = path.join(DATA_DIR, 'punishlog.json');
  const EPH = MessageFlags.Ephemeral, V2 = MessageFlags.IsComponentsV2;
  const NOPING = { parse: [], repliedUser: false };
  const ACCENT = 0xffffff;

  /* ───────── الأنواع ───────── */
  // نوع العقوبة بالبوت (hist type) ← الفئة (قناة)
  const CAT_OF = { ban: 'ban', tempban: 'ban', softban: 'ban', kick: 'kick', warn: 'warn', mute: 'mute', vmute: 'mute', vdeaf: 'mute', timeout: 'mute', prison: 'prison', down: 'down', undown: 'down' };
  const CATS = {
    all: [':ic-pin:', 'قناة موحّدة (لكل الأنواع بدون قناة خاصة)'],
    ban: [':ic-hammer:', 'الباند'], kick: [':ic-kick:', 'الطرد'], warn: [':ic-warn:', 'التحذير'], mute: [':ic-chatoff:', 'الميوت والتايم اوت'], prison: [':ic-prison:', 'السجن'], down: [':ic-lock:', 'سحب الصلاحيات (down)'],
  };
  const TYPE_NAME = {
    ban: 'باند', tempban: 'باند مؤقت', softban: 'سوفت باند', kick: 'طرد', warn: 'تحذير',
    mute: 'ميوت كتابي', vmute: 'ميوت صوتي', vdeaf: 'دفن صوتي', timeout: 'تايم اوت', prison: 'سجن', down: 'سحب صلاحيات', undown: 'فك سحب الصلاحيات',
  };
  const CAT_COLOR = { ban: 0x3a3a3a, kick: 0x999999, warn: 0x999999, mute: 0xffffff, prison: 0x999999, down: 0xffffff };
  const DEFAULT_TPL = '🔖 **{type}**\n👤 {member}\n🛡️ بواسطة {admin}\n⏱️ {time}\n📝 {reason}';
  const VARS = ['{type}', '{member}', '{admin}', '{time}', '{reason}', '{id}', '{username}', '{adminname}', '{server}', '{date}'];
  const TPL_MAX = 1000;

  /* ───────── الصور (اختيارية لكل نوع) ───────── */
  const IMG_OF = { ban: 'ban', tempban: 'ban', softban: 'ban', kick: 'kick', warn: 'warn', mute: 'mute', timeout: 'mute', prison: 'prison', vmute: 'vmute', vdeaf: 'vdeaf' };
  const IMGS = {
    ban: [':ic-hammer:', 'الباند', 'آخر 5 رسائل'], kick: [':ic-kick:', 'الطرد', 'آخر 5 رسائل'], warn: [':ic-warn:', 'التحذير', 'آخر 5 رسائل'],
    mute: [':ic-chatoff:', 'الميوت الكتابي والتايم اوت', 'آخر 5 رسائل'], prison: [':ic-prison:', 'السجن', 'آخر 5 رسائل'],
    vmute: [':ic-micoff:', 'الميوت الصوتي', 'أعضاء الروم + المعاقب بالأحمر'], vdeaf: [':ic-grave:', 'الدفن الصوتي', 'أعضاء الروم + المعاقب بالأحمر'],
  };
  const VOICE_IMG = new Set(['vmute', 'vdeaf']);
  const AR_LABEL = { ban: 'باند', tempban: 'باند مؤقت', softban: 'سوفت باند', kick: 'طرد', warn: 'تحذير', mute: 'ميوت كتابي', timeout: 'تايم اوت', prison: 'سجن', vmute: 'ميوت صوتي', vdeaf: 'دفن صوتي' };
  const EN_TYPE = { ban: 'Ban', tempban: 'Temporary Ban', softban: 'Softban', kick: 'Kick', warn: 'Warning', mute: 'Text Mute', vmute: 'Voice Mute', vdeaf: 'Voice Deafen', timeout: 'Timeout', prison: 'Prison', down: 'Permissions Removed', undown: 'Permissions Restored' };
  const isEn = (gid) => !!gid && langOf(gid) === 'en';
  let IMG = null;
  try { IMG = require('./punishimg'); } catch (e) { log('punishlog', `الصور معطّلة (canvas): ${e.message}`); }
  const anyTextImg = (c) => Object.entries(c.img || {}).some(([k, v]) => v && !VOICE_IMG.has(k));

  /* ───────── التخزين (إعدادات فقط) ───────── */
  let db = {};
  try { db = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { db = {}; }
  let saveT = null;
  const save = () => {
    clearTimeout(saveT);
    saveT = setTimeout(() => { try { fs.writeFileSync(FILE + '.tmp', JSON.stringify(db)); fs.renameSync(FILE + '.tmp', FILE); } catch (e) { log('punishlog-save', e.message); } }, 300);
  };
  const cfg = (gid) => {
    const c = (db[gid] ||= {});
    c.on ??= false; c.mode ??= 'embed'; c.tpl ??= DEFAULT_TPL; c.proof ??= false; c.ch ||= {}; c.img ||= {}; c.tpls ||= {};
    if (c.tpl !== DEFAULT_TPL) { c.tpls.all ||= { title: '', body: c.tpl }; c.tpl = DEFAULT_TPL; } // القالب القديم يصير القالب العام
    // الرومات متعيّنة والنظام ما انطفى باليد → لازم يكون شغّال (كان يبقى «معطّل» ويسكت)
    if (!c.on && !c.userOff && Object.values(c.ch).some(Boolean)) { c.on = true; save(); }
    return c;
  };
  for (const gid of Object.keys(db)) cfg(gid); // ترتيب الإعدادات القديمة عند التشغيل

  /* ───────── أدوات ───────── */
  const trunc = (s, n) => { s = String(s ?? ''); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
  const oneLine = (s, n) => trunc(String(s || '').replace(/\s+/g, ' ').replace(/`/g, "'").trim(), n);
  function human(ms, en) {
    if (!ms) return en ? 'No duration' : 'بدون مدة';
    const s = Math.round(ms / 1000), d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
    return [d && `${d} ${en ? 'd' : 'يوم'}`, h && `${h} ${en ? 'h' : 'ساعة'}`, m && `${m} ${en ? 'min' : 'دقيقة'}`, (!d && !h && !m && x) && `${x} ${en ? 's' : 'ثانية'}`].filter(Boolean).join(en ? ' ' : ' و ') || (en ? '1 s' : '1 ثانية');
  }
  const btn = (id, label, style = ButtonStyle.Secondary, dis = false) => new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style).setDisabled(!!dis);
  const row = (...c) => new ActionRowBuilder().addComponents(...c);
  const card = ({ color = ACCENT, title, lines = [], foot, rows = [] }) => {
    const b = new ContainerBuilder().setAccentColor(color);
    b.addTextDisplayComponents(new TextDisplayBuilder().setContent(`## ${trunc(title, 200)}`));
    b.addSeparatorComponents(new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small));
    const body = lines.filter((x) => x != null).join('\n');
    if (body) b.addTextDisplayComponents(new TextDisplayBuilder().setContent(body.slice(0, 3500)));
    if (foot) b.addTextDisplayComponents(new TextDisplayBuilder().setContent(`-# ${foot}`.slice(0, 500)));
    if (rows.length) { b.addSeparatorComponents(new SeparatorBuilder().setDivider(false).setSpacing(SeparatorSpacingSize.Small)); b.addActionRowComponents(...rows); }
    return b;
  };
  const pay = (b) => ({ components: [b], flags: V2, allowedMentions: NOPING });

  /* ───────── آخر رسائل العضو (ذاكرة فقط، بدون صور) ───────── */
  const RECENT = new Map();            // `${gid}:${uid}` → [{ c: channelName, x: text, t }]
  const RECENT_MAX_USERS = 1500, KEEP = 5, TTL = 6 * 3600e3;
  client.on(Events.MessageCreate, (m) => {
    try {
      if (!m.guild || m.author?.bot || m.webhookId) return;
      const c = db[m.guild.id];
      if (!c?.on || !(c.proof || anyTextImg(c))) return;
      const text = oneLine(m.content, 110) || (m.attachments?.size ? '[مرفق]' : '');
      if (!text) return;
      const key = `${m.guild.id}:${m.author.id}`;
      const arr = RECENT.get(key) || [];
      arr.push({ c: m.channel?.name || '?', x: text, t: Date.now() });
      if (arr.length > KEEP) arr.shift();
      RECENT.delete(key); RECENT.set(key, arr);                      // تحريك للأحدث
      if (RECENT.size > RECENT_MAX_USERS) RECENT.delete(RECENT.keys().next().value);
    } catch { /* تجاهل */ }
  });
  setInterval(() => {
    const now = Date.now();
    for (const [k, a] of RECENT) if (!a.length || now - a[a.length - 1].t > TTL) RECENT.delete(k);
  }, 30 * 60000).unref?.();
  const proofLines = (gid, uid) => (RECENT.get(`${gid}:${uid}`) || []).slice(-KEEP).reverse().map((e) => `> #${e.c} • ${e.x}`);

  /* ───────── بناء الرسالة ───────── */
  const fill = (tpl, v) => String(tpl).replace(/\{(type|member|admin|time|reason|id|username|adminname|server|date)\}/g, (_, k) => v[k]);
  function build(c, { type, user, by, reason, dur, gid, hasImg }) {
    const cat = CAT_OF[type] || 'warn', en = isEn(gid);
    const v = {
      type: (en ? EN_TYPE : TYPE_NAME)[type] || type,
      member: `<@${user.id}> \`${oneLine(user.username || user.tag || user.id, 40)}\``,
      admin: `<@${by}>`,
      time: human(dur, en),
      reason: oneLine(reason, 300) || (en ? 'No reason' : 'بدون سبب'),
      id: user.id,
      username: oneLine(user.username || user.id, 40),
      adminname: oneLine(client.users?.cache.get(by)?.username || by, 40),
      server: client.guilds?.cache.get(gid)?.name || '',
      date: `<t:${Math.floor(Date.now() / 1000)}:f>`,
    };
    const custom = c.tpls?.[cat] || c.tpls?.all || null;
    const proof = c.proof && gid && !hasImg ? proofLines(gid, user.id) : [];
    if (c.mode === 'text') {
      let body = fill(custom?.body || (en ? DEFAULT_TPL.replace('بواسطة', 'By') : DEFAULT_TPL), v);
      if (custom?.title) body = `**${fill(custom.title, v)}**\n${body}`;
      if (proof.length) body += `\n**${en ? `Member's last ${proof.length} messages` : `آخر ${proof.length} رسائل للعضو`}:**\n${proof.join('\n')}`;
      return { content: trunc(body, 1990), allowedMentions: NOPING };
    }
    if (custom) {
      const x = new EmbedBuilder().setColor(CAT_COLOR[cat] || ACCENT)
        .setTitle(trunc(fill(custom.title || `${CATS[cat]?.[0] || '📌'} {type}`, v), 256))
        .setDescription(trunc(fill(custom.body, v), 4000)).setFooter({ text: `ID: ${user.id}` }).setTimestamp();
      try { const a = user.displayAvatarURL?.({ extension: 'png', size: 128 }); if (a) x.setThumbnail(a); } catch { /* */ }
      if (proof.length) x.addFields({ name: en ? `Last ${proof.length} messages` : `آخر ${proof.length} رسائل`, value: trunc(proof.join('\n'), 1020) });
      return { embeds: [x], allowedMentions: NOPING };
    }
    const e = new EmbedBuilder().setColor(CAT_COLOR[cat] || ACCENT).setTitle(`${CATS[cat]?.[0] || '📌'} ${v.type}`)
      .setDescription(`${v.member}\n\n> ${v.reason}`)
      .addFields({ name: en ? 'Moderator' : 'المشرف', value: v.admin, inline: true }, { name: en ? 'Duration' : 'المدة', value: v.time, inline: true })
      .setFooter({ text: `ID: ${user.id}` }).setTimestamp();
    try { const a = user.displayAvatarURL?.({ extension: 'png', size: 128 }); if (a) e.setThumbnail(a); } catch { /* */ }
    if (proof.length) e.addFields({ name: en ? `Last ${proof.length} messages` : `آخر ${proof.length} رسائل`, value: trunc(proof.join('\n'), 1020) });
    return { embeds: [e], allowedMentions: NOPING };
  }

  /* ───────── توليد الصورة ───────── */
  async function makeImage(g, c, type, uid, user, dur, sample) {
    const key = IMG_OF[type];
    if (!IMG || !key || !c.img?.[key]) return null;
    try {
      const av = (u) => { try { return u.displayAvatarURL({ extension: 'png', size: 128, forceStatic: true }); } catch { return null; } };
      if (VOICE_IMG.has(key)) {
        const mem = sample ? null : (g.members.cache.get(uid) || await g.members.fetch(uid).catch(() => null));
        const vc = sample ? null : mem?.voice?.channel;
        if (!vc) return null;
        const members = [...vc.members.values()].map((m) => ({ id: m.id, name: m.displayName || m.user.username, avatarURL: av(m.user) }));
        return await IMG.voiceProof({ en: isEn(g.id), kind: key, color: CAT_COLOR[CAT_OF[type]] || ACCENT, channelName: vc.name, label: (isEn(g.id) ? EN_TYPE : AR_LABEL)[type], dur: dur ? human(dur, isEn(g.id)) : '', target: { id: uid }, members });
      }
      const msgs = sample ? sample : (RECENT.get(`${g.id}:${uid}`) || []);
      if (!msgs.length) return null;
      return await IMG.textProof({ color: CAT_COLOR[CAT_OF[type]] || ACCENT, user: { username: user.username || user.id, avatarURL: av(user) }, label: (isEn(g.id) ? EN_TYPE : AR_LABEL)[type], dur: dur ? human(dur, isEn(g.id)) : '', msgs, en: isEn(g.id) });
    } catch (e) { log('punishlog-img', e.message); return null; }
  }
  function attach(msg, buf) {
    msg.files = [new AttachmentBuilder(buf, { name: 'proof.jpg' })];
    if (msg.embeds?.[0]) msg.embeds[0].setImage('attachment://proof.jpg');
    return msg;
  }

  /* ───────── الإرسال ───────── */
  const chanFor = (c, type) => c.ch[CAT_OF[type]] || c.ch.all || null;
  const ERR = new Map();               // gid → آخر سبب فشل إرسال
  const STAMP = new Map();             // `${gid}:${uid}:${type}` → وقت آخر توثيق (لمنع التكرار)
  /* يرجع { ch, perms } إذا أقدر أرسل بالقناة، وإلا { err } */
  async function target(g, cid) {
    const ch = g.channels.cache.get(cid) || await g.channels.fetch(cid).catch(() => null);
    if (!ch?.isTextBased?.()) return { err: `القناة <#${cid}> ما موجودة أو ما أقدر أشوفها` };
    const me = g.members.me || await g.members.fetchMe().catch(() => null);
    const perms = me && ch.permissionsFor(me);
    const need = ch.isThread?.() ? P.SendMessagesInThreads : P.SendMessages;
    if (!perms?.has(P.ViewChannel) || !perms.has(need)) return { err: `ناقصني View Channel أو Send Messages بقناة <#${cid}>` };
    return { ch, perms };
  }
  async function onPunish(gid, uid, type, by, reason, dur) {
    if (!db[gid]) return;
    const c = cfg(gid);
    if (!c.on) return;
    STAMP.set(`${gid}:${uid}:${type}`, Date.now());
    if (STAMP.size > 500) STAMP.delete(STAMP.keys().next().value);
    const fail = (why) => { ERR.set(gid, why); log('punishlog', `${gid}: ${why}`); };
    const cid = chanFor(c, type);
    if (!cid) return void fail(`ما في قناة لعقوبة «${TYPE_NAME[type] || type}» ولا قناة موحّدة`);
    const g = client.guilds.cache.get(gid);
    if (!g) return;
    const t = await target(g, cid);
    if (t.err) return void fail(t.err);
    const user = client.users.cache.get(uid) || await client.users.fetch(uid).catch(() => null) || { id: uid, username: uid };
    const buf = t.perms.has(P.AttachFiles) ? await makeImage(g, c, type, uid, user, dur) : null;
    // بدون Embed Links نرسلها رسالة عادية بدل ما تضيع
    const view = c.mode === 'embed' && !t.perms.has(P.EmbedLinks) ? { ...c, mode: 'text' } : c;
    const make = (img) => { const m = build(view, { type, user, by, reason, dur, gid, hasImg: !!img }); if (img) attach(m, img); return m; };
    try {
      await t.ch.send(make(buf)).catch((e) => { if (!buf) throw e; log('punishlog-img-send', e.message); return t.ch.send(make(null)); });
      ERR.delete(gid);
    } catch (e) { fail(`فشل الإرسال بقناة <#${cid}>: ${oneLine(e.message, 150)}`); }
  }
  /* زر «اختبار الإرسال»: رسالة تجربة حقيقية لكل قناة محددة */
  async function testSend(g, c) {
    const ids = [...new Set(Object.values(c.ch).filter(Boolean))];
    if (!ids.length) return ':ic-warn: حدد قناة أول.';
    const out = [];
    for (const cid of ids) {
      const t = await target(g, cid);
      if (t.err) { out.push(`:ic-cross: ${t.err}`); continue; }
      try {
        await t.ch.send({ content: ':ic-check: رسالة اختبار — أرشفة العقوبات توصل لهذي القناة.', allowedMentions: NOPING });
        out.push(`:ic-check: <#${cid}>${c.mode === 'embed' && !t.perms.has(P.EmbedLinks) ? ' (ناقص Embed Links — راح ترسل كنص)' : ''}`);
      } catch (e) { out.push(`:ic-cross: <#${cid}>: ${oneLine(e.message, 120)}`); }
    }
    if (!c.on) out.push(':ic-warn: النظام معطّل — اضغط «تفعيل» حتى توثّق العقوبات.');
    return out.join('\n');
  }
  client.on('punishLogged', (...a) => { onPunish(...a).catch((e) => log('punishlog', e.stack || e.message)); });

  /* ───────── العقوبات اليدوية (من ديسكورد مباشرة): ميوت صوتي • دفن • تايم اوت ───────── */
  const AUDIT_KEY = { vmute: 'mute', vdeaf: 'deaf', timeout: 'communication_disabled_until' };
  async function manual(g, uid, type) {
    const c = db[g.id];
    if (!c?.on) return;
    await new Promise((r) => setTimeout(r, 1500));                 // ننتظر دخول السجل
    if (Date.now() - (STAMP.get(`${g.id}:${uid}:${type}`) || 0) < 15000) return;   // وثّقه أمر البوت
    const logs = await g.fetchAuditLogs({ type: AuditLogEvent.MemberUpdate, limit: 8 }).catch(() => null);
    const e = logs?.entries.find((x) => x.target?.id === uid && Date.now() - x.createdTimestamp < 15000
      && x.changes?.some((ch) => ch.key === AUDIT_KEY[type] && ch.new));
    if (!e?.executor || e.executor.bot && e.executor.id === uid) return;
    if (e.executor.id === client.user.id) await new Promise((r) => setTimeout(r, 2500)); // نعطي أمر البوت وقت يوثّق
    let dur = 0;
    if (type === 'timeout') { const t = e.changes.find((ch) => ch.key === AUDIT_KEY.timeout)?.new; dur = Math.max(0, new Date(t).getTime() - Date.now()); }
    if (Date.now() - (STAMP.get(`${g.id}:${uid}:${type}`) || 0) < 15000) return;
    await onPunish(g.id, uid, type, e.executor.id, e.reason || 'بدون سبب', dur);
  }
  client.on(Events.GuildAuditLogEntryCreate, async (entry, g) => {
    try {
      const type = entry.action === AuditLogEvent.MemberBanAdd ? 'ban' : entry.action === AuditLogEvent.MemberKick ? 'kick' : null;
      const uid = entry.targetId;
      if (!type || !uid || !db[g.id]?.on) return;
      await new Promise((r) => setTimeout(r, 4000)); // أوامر البوت توثّق نفسها خلال هالوقت
      const same = type === 'ban' ? ['ban', 'tempban', 'softban'] : ['kick'];
      if (same.some((t) => Date.now() - (STAMP.get(`${g.id}:${uid}:${t}`) || 0) < 20000)) return;
      await onPunish(g.id, uid, type, entry.executorId, entry.reason || 'بدون سبب', 0);
    } catch (e) { log('punishlog-audit', e.message); }
  });
  client.on(Events.VoiceStateUpdate, (o, n) => {
    try {
      if (!n.guild || !db[n.guild.id]?.on || n.member?.user?.bot) return;
      if (!o.serverMute && n.serverMute) manual(n.guild, n.id, 'vmute').catch((e) => log('punishlog-manual', e.message));
      if (!o.serverDeaf && n.serverDeaf) manual(n.guild, n.id, 'vdeaf').catch((e) => log('punishlog-manual', e.message));
    } catch (e) { log('punishlog-vs', e.message); }
  });
  client.on(Events.GuildMemberUpdate, (o, n) => {
    try {
      if (!db[n.guild.id]?.on || n.user?.bot) return;
      const a = n.communicationDisabledUntilTimestamp;
      if (a && a > Date.now() && a !== o.communicationDisabledUntilTimestamp) manual(n.guild, n.id, 'timeout').catch((e) => log('punishlog-manual', e.message));
    } catch (e) { log('punishlog-mu', e.message); }
  });

  /* ───────── اللوحة ───────── */
  function chanState(g, id) {
    if (!id) return '`غير محدد`';
    const ch = g.channels.cache.get(id);
    if (!ch) return `<#${id}> :ic-warn: محذوفة`;
    const p = ch.permissionsFor(g.members.me);
    return p?.has(P.SendMessages) && p.has(P.ViewChannel) ? `<#${id}>` : `<#${id}> :ic-warn: ما أقدر أكتب فيها`;
  }
  function home(g, uid, note) {
    const c = cfg(g.id);
    const lines = [
      note ? `${note}\n` : null,
      `:ic-toggle: **الحالة:** ${c.on ? ':ic-check: مفعّل' : ':ic-noentry: معطّل'}`,
      `:ic-receipt: **الشكل:** ${c.mode === 'embed' ? 'إمبد' : 'رسالة عادية'}`,
      `:ic-pencil: **رسائل مخصصة:** ${Object.keys(c.tpls).map((k) => CATS[k]?.[0]).join(' ') || 'ماكو (الافتراضي)'}`,
      `:ic-chat: **آخر 5 رسائل للعضو (نص):** ${c.proof ? ':ic-check: مفعّل' : ':ic-noentry: معطّل'}`,
      `:ic-timeline: **الصور:** ${IMG ? (Object.keys(IMGS).filter((k) => c.img[k]).map((k) => IMGS[k][0]).join(' ') || ':ic-noentry: معطّلة') : ':ic-warn: غير متاحة (canvas)'}`,
      '',
      ...Object.keys(CATS).map((k) => `${CATS[k][0]} **${CATS[k][1].split(' (')[0]}:** ${chanState(g, c.ch[k])}`),
    ];
    if (ERR.has(g.id)) lines.push('', `:ic-warn: **آخر خطأ:** ${ERR.get(g.id)}`);
    if (!g.members.me?.permissions.has(P.ViewAuditLog)) lines.push('', ':ic-warn: أحتاج صلاحية View Audit Log حتى أوثّق العقوبات اليدوية.');
    if (c.on && !Object.values(c.ch).some(Boolean)) lines.push('', ':ic-warn: ما حددت أي قناة — ما راح يُرسل شي.');
    const rows = [
      row(
        btn(`pl:tg:${uid}`, c.on ? ':ic-noentry: تعطيل' : ':ic-check: تفعيل', c.on ? ButtonStyle.Danger : ButtonStyle.Success),
        btn(`pl:md:${uid}`, c.mode === 'embed' ? ':ic-chat: حوّل لرسالة عادية' : ':ic-receipt: حوّل لإمبد', ButtonStyle.Primary),
        btn(`pl:pf:${uid}`, c.proof ? ':ic-cross: إيقاف آخر الرسائل' : ':ic-timeline: تفعيل آخر الرسائل'),
        btn(`pl:img:${uid}`, ':ic-image: الصور', ButtonStyle.Primary, !IMG),
      ),
      row(new StringSelectMenuBuilder().setCustomId(`pl:pick:${uid}`).setPlaceholder('اختر نوع العقوبة لتحديد قناتها...')
        .addOptions(Object.entries(CATS).map(([value, [e, label]]) => ({ value, label: `${e} ${trunc(label, 90)}`, description: c.ch[value] ? 'محدّدة' : 'غير محدّدة' })))),
      row(
        btn(`pl:tpls:${uid}`, ':ic-pencil: تخصيص الرسائل', ButtonStyle.Primary),
        btn(`pl:prev:${uid}`, ':ic-eye: معاينة'),
        btn(`pl:test:${uid}`, ':ic-flask: اختبار الإرسال', ButtonStyle.Success),
        btn(`pl:rst:${uid}`, ':ic-refresh: تصفير كل الرسائل', ButtonStyle.Secondary, !Object.keys(c.tpls).length),
        btn(`pl:close:${uid}`, ':ic-cross: إغلاق'),
      ),
    ];
    return pay(card({
      title: ':ic-archive: أرشفة العقوبات', lines, rows,
      foot: `المتغيرات: ${VARS.join(' ')}`,
    }));
  }
  function tplView(g, uid, note) {
    const c = cfg(g.id);
    const label = (k) => (k === 'all' ? 'القالب العام (لكل الأنواع)' : CATS[k][1]);
    const opts = (keys) => keys.map((k) => ({ value: k, label: `${CATS[k][0]} ${label(k)}` }));
    const rows = [row(new StringSelectMenuBuilder().setCustomId(`pl:tplpick:${uid}`).setPlaceholder('اختر الرسالة اللي تعدلها...').addOptions(opts(Object.keys(CATS))))];
    const done = Object.keys(c.tpls).filter((k) => CATS[k]);
    if (done.length) rows.push(row(new StringSelectMenuBuilder().setCustomId(`pl:tplrst:${uid}`).setPlaceholder('إرجاع رسالة للافتراضي...').addOptions(opts(done))));
    rows.push(row(btn(`pl:home:${uid}`, ':ic-right: رجوع')));
    return pay(card({
      title: ':ic-pencil: تخصيص الرسائل', rows,
      lines: [note ? `${note}\n` : null, ...Object.keys(CATS).map((k) => `${CATS[k][0]} **${label(k)}:** ${c.tpls[k] ? ':ic-check: مخصصة' : 'افتراضية'}`), '', '-# تشتغل بالإمبد وبالرسالة العادية. رسالة النوع أولاً، وإذا ماكو فالقالب العام.'],
      foot: `المتغيرات: ${VARS.join(' ')}`,
    }));
  }
  function sampleMsg(g, c, user, key) {
    const type = key === 'all' ? 'ban' : key === 'mute' ? 'timeout' : key;
    const m = build(c, { type, user, by: user.id, reason: 'سبب تجريبي', dur: 0, gid: g.id, hasImg: false });
    return { ...m, flags: EPH };
  }
  function imgView(g, uid, note) {
    const c = cfg(g.id);
    const sel = new StringSelectMenuBuilder().setCustomId(`pl:imgs:${uid}`).setPlaceholder('اختر العقوبات اللي تطلع لها صورة...')
      .setMinValues(0).setMaxValues(Object.keys(IMGS).length)
      .addOptions(Object.entries(IMGS).map(([value, [emoji, label, description]]) => ({ value, label: `${emoji} ${label}`, description, default: !!c.img[value] })));
    return pay(card({
      title: ':ic-image: صور التوثيق',
      lines: [note ? `${note}\n` : null, ...Object.entries(IMGS).map(([k, [e, l, d]]) => `${e} **${l}:** ${c.img[k] ? ':ic-check: صورة' : ':ic-noentry: بدون'} — ${d}`), '', '-# اللي ما تختاره يطلع بدون صورة. الصور بصيغة JPEG خفيفة.'],
      rows: [row(sel), row(btn(`pl:home:${uid}`, ':ic-right: رجوع'))],
    }));
  }
  function chanView(g, uid, key, note) {
    const c = cfg(g.id), cur = c.ch[key];
    const sel = new ChannelSelectMenuBuilder().setCustomId(`pl:chan:${uid}:${key}`).setPlaceholder('اختر القناة...')
      .setChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement).setMinValues(1).setMaxValues(1);
    if (cur && g.channels.cache.has(cur)) sel.setDefaultChannels(cur);
    return pay(card({
      title: `${CATS[key][0]} قناة: ${CATS[key][1].split(' (')[0]}`,
      lines: [note ? `${note}\n` : null, `**الحالية:** ${chanState(g, cur)}`, key === 'all' ? '-# تُستخدم لأي نوع عقوبة ما له قناة خاصة.' : '-# إذا ما حددت قناة لهذا النوع تُستخدم القناة الموحّدة (إن وُجدت).'],
      rows: [row(sel), row(btn(`pl:clr:${uid}:${key}`, ':ic-trash: إزالة القناة', ButtonStyle.Danger, !cur), btn(`pl:home:${uid}`, ':ic-right: رجوع'))],
    }));
  }

  /* ───────── التفاعلات ───────── */
  client.on(Events.InteractionCreate, async (i) => {
    try {
      if (!i.guild || !i.customId?.startsWith('pl:')) return;
      const [, act, uid, arg] = i.customId.split(':');
      if (i.user.id !== uid) return void i.reply({ content: ':ic-cross: هذي اللوحة لصاحبها فقط.', flags: EPH });
      if (!trust.is(i.guild, i.user.id)) return void i.reply({ content: ':ic-noentry: أرشفة العقوبات لصاحب السيرفر والموثوقين فقط.', flags: EPH });
      const g = i.guild, c = cfg(g.id);
      const upd = (p) => i.update(p);

      if (i.isModalSubmit()) {
        if (act !== 'modal' || !CATS[arg]) return;
        const body = i.fields.getTextInputValue('tpl').trim(), title = i.fields.getTextInputValue('title').trim();
        if (!body) return void i.reply({ content: ':ic-cross: الرسالة فارغة.', flags: EPH });
        c.tpls[arg] = { title: title.slice(0, 200), body: body.slice(0, TPL_MAX) }; save();
        if (i.isFromMessage?.()) await upd(tplView(g, uid, ':ic-check: تم الحفظ، وهذي المعاينة.'));
        else await i.reply({ content: ':ic-check: تم الحفظ.', flags: EPH });
        return void await i.followUp(sampleMsg(g, c, i.user, arg));
      }
      if (act === 'tg') { c.on = !c.on; c.userOff = !c.on; save(); return void upd(home(g, uid)); }
      if (act === 'test') { await i.deferUpdate(); const r = await testSend(g, c); return void await i.editReply(home(g, uid, r)); }
      if (act === 'md') { c.mode = c.mode === 'embed' ? 'text' : 'embed'; save(); return void upd(home(g, uid)); }
      if (act === 'pf') { c.proof = !c.proof; if (!c.proof) for (const k of RECENT.keys()) if (k.startsWith(`${g.id}:`)) RECENT.delete(k); save(); return void upd(home(g, uid)); }
      if (act === 'home') return void upd(home(g, uid));
      if (act === 'img') return void upd(imgView(g, uid));
      if (act === 'imgs') { c.img = {}; for (const k of i.values) if (IMGS[k]) c.img[k] = true; save(); return void upd(imgView(g, uid, ':ic-check: تم الحفظ.')); }
      if (act === 'close') { await i.deferUpdate().catch(() => {}); return void i.deleteReply().catch(() => {}); }
      if (act === 'pick') { const k = i.values[0]; if (!CATS[k]) return; return void upd(chanView(g, uid, k)); }
      if (act === 'chan') {
        if (!CATS[arg]) return;
        const ch = i.channels?.first?.() || g.channels.cache.get(i.values[0]);
        const p = ch?.permissionsFor?.(g.members.me);
        if (!ch || !p?.has(P.ViewChannel) || !p.has(P.SendMessages)) return void upd(chanView(g, uid, arg, ':ic-warn: ما أقدر أكتب بهذي القناة — عطني View + Send Messages (+ Embed Links للإمبد).'));
        c.ch[arg] = ch.id; c.on = true; c.userOff = false; ERR.delete(g.id); save();
        return void upd(chanView(g, uid, arg, ':ic-check: تم الحفظ، والأرشفة مفعّلة.'));
      }
      if (act === 'clr') { if (!CATS[arg]) return; delete c.ch[arg]; save(); return void upd(chanView(g, uid, arg, ':ic-trash: تمت إزالة القناة.')); }
      if (act === 'tpls') return void upd(tplView(g, uid));
      if (act === 'tplrst') { delete c.tpls[i.values[0]]; save(); return void upd(tplView(g, uid, ':ic-refresh: رجعت للافتراضي.')); }
      if (act === 'tplpick') {
        const k = i.values[0]; if (!CATS[k]) return;
        const cur = c.tpls[k] || c.tpls.all || { title: '', body: DEFAULT_TPL };
        const title = new TextInputBuilder().setCustomId('title').setLabel('العنوان (اختياري)').setStyle(TextInputStyle.Short).setRequired(false).setMaxLength(200);
        if (cur.title) title.setValue(cur.title);
        return void await i.showModal(new ModalBuilder().setCustomId(`pl:modal:${uid}:${k}`).setTitle('تخصيص رسالة العقوبة').addComponents(
          row(title),
          row(new TextInputBuilder().setCustomId('tpl').setLabel('نص الرسالة').setStyle(TextInputStyle.Paragraph).setRequired(true).setMaxLength(TPL_MAX).setValue(trunc(cur.body, TPL_MAX))),
        ));
      }
      if (act === 'rst') { c.tpls = {}; save(); return void upd(home(g, uid, ':ic-refresh: رجعت كل الرسائل للافتراضي.')); }
      if (act === 'prev') {
        await i.deferUpdate();
        const now = Date.now();
        const sample = [{ c: 'chat', x: 'رسالة تجريبية رقم 1', t: now - 120000 }, { c: 'chat', x: 'رسالة تجريبية رقم 2', t: now - 60000 }, { c: 'general', x: 'رسالة تجريبية رقم 3', t: now - 5000 }];
        const buf = c.img.ban && IMG ? await makeImage(g, c, 'ban', i.user.id, i.user, 0, sample) : null;
        const m = build(c, { type: 'ban', user: i.user, by: i.user.id, reason: 'سبب تجريبي', dur: 0, gid: g.id, hasImg: !!buf });
        if (buf) attach(m, buf);
        return void await i.followUp({ ...m, flags: EPH });
      }
    } catch (e) { log('punishlog-ui', e.stack || e.message); try { if (!i.replied && !i.deferred) await i.reply({ content: ':ic-cross: صار خطأ.', flags: EPH }); } catch { /* */ } }
  });

  client.on(Events.ChannelDelete, (ch) => {
    const c = db[ch.guild?.id]; if (!c) return;
    let ch2 = false;
    for (const k of Object.keys(c.ch)) if (c.ch[k] === ch.id) { delete c.ch[k]; ch2 = true; }
    if (ch2) save();
  });

  return {
    home: (g, uid) => home(g, uid),
    purge: (gid) => { if (db[gid]) { delete db[gid]; save(); } for (const k of RECENT.keys()) if (k.startsWith(`${gid}:`)) RECENT.delete(k); },
    status: (gid) => { const c = db[gid]; return { on: !!c?.on, chans: c ? Object.values(c.ch).filter(Boolean).length : 0 }; },
    _test: { build, fill, human, CAT_OF, chanFor, cfg, DEFAULT_TPL },
  };
};
