'use strict';
/* ═════════════ الإعدادات العامة (general.js) — !admin ← الإعدادات العامة ═════════════
 *  • بيرفكس البوت (لكل سيرفر)       • لغة البوت en / ar (لكل سيرفر)
 *  • اسم البوت • صورة البوت • بانر البوت — خاصة بهذا السيرفر فقط (ملف البوت داخل السيرفر)، رفع صورة أو رابط
 *  • تثبيت البوت بروم صوتي (يرجع تلقائياً لو انفصل)   • حذف بيانات السيرفر (مالك السيرفر فقط + تأكيد باسم السيرفر)
 * البيرفكس: مستمع مبكر يحوّل «<بيرفكس>أمر» إلى «!أمر» قبل بقية المعالجات، ويعطّل «!» القديم. للطوارئ: «@البوت admin» يفتح اللوحة دائماً.
 * البيانات: data/general.json → { [guildId]: { prefix, lang, vc: { on, ch }, av, bn } }  (av/bn = هاش صورة/بانر البوت بهذا السيرفر)
 * customId: gs:<act>[:arg]  (كل اللوحات مخفية Ephemeral)
 */
const fs = require('fs');
const path = require('path');
const {
  Events, ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, ChannelSelectMenuBuilder, ChannelType,
  ModalBuilder, TextInputBuilder, TextInputStyle, ContainerBuilder, TextDisplayBuilder, SeparatorBuilder, SeparatorSpacingSize,
  SectionBuilder, ThumbnailBuilder, MessageFlags, Routes, PermissionFlagsBits: P,
} = require('discord.js');

module.exports = function initGeneral({ client, log, DATA_DIR, deps }) {
  const FILE = path.join(DATA_DIR, 'general.json');
  const EPH = MessageFlags.Ephemeral, V2 = MessageFlags.IsComponentsV2;
  const COLOR = 0xe8642c, RED = 0xe74c3c, GREEN = 0x2ecc71, YELLOW = 0xf1c40f;
  const MAX_IMG = 10 * 1048576;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const safe = (fn) => (...a) => Promise.resolve(fn(...a)).catch((e) => log('general', e.stack || e.message));

  /* ───────── التخزين ───────── */
  let db = {};
  try { db = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { db = {}; }
  let saveT = null;
  const save = () => {
    clearTimeout(saveT);
    saveT = setTimeout(() => { try { fs.writeFileSync(FILE + '.tmp', JSON.stringify(db)); fs.renameSync(FILE + '.tmp', FILE); } catch (e) { log('general-save', e.message); } }, 300);
  };
  const cfg = (gid) => { const c = (db[gid] ||= {}); c.prefix ||= '!'; c.lang = c.lang === 'en' ? 'en' : 'ar'; c.vc ||= { on: false, ch: null }; c.vcClean ||= { on: false, minutes: 60, chs: [], last: 0 }; return c; };
  const prefixOf = (gid) => db[gid]?.prefix || '!';
  const langOf = (gid) => (db[gid]?.lang === 'en' ? 'en' : 'ar');
  const T = (gid, ar, en) => (langOf(gid) === 'en' ? en : ar);

  /* ───────── البيرفكس: يشتغل قبل أي معالج رسائل ثاني ───────── */
  const CMD_WORDS = /^(admin|welcome|stats|cmd|colors|col|mcol|automod|protection)\b/i;
  client.on(Events.MessageCreate, (msg) => {
    try {
      if (!msg.guild || msg.author?.bot || typeof msg.content !== 'string' || !msg.content) return;
      const c = msg.content, me = client.user?.id;
      if (me) { // طريق الطوارئ: @البوت admin
        const m = c.match(/^<@!?(\d+)>\s+(\S.*)$/s);
        if (m && m[1] === me && CMD_WORDS.test(m[2])) { msg.content = '!' + m[2]; return; }
      }
      const p = prefixOf(msg.guild.id);
      if (p === '!') return;
      if (c.startsWith(p) && c.length > p.length && !/\s/.test(c[p.length])) msg.content = '!' + c.slice(p.length);
      else if (c.startsWith('!')) msg.content = '\u200b' + c; // «!» القديم ما عاد يشتغل
    } catch { /* لا نكسر بقية المعالجات */ }
  });

  /* ───────── منشن البوت لحاله → بطاقة V2 صغيرة: أهلاً + البيرفكس + أمر لوحة الأدمن ───────── */
  const mentionCd = new Map();
  client.on(Events.MessageCreate, safe(async (msg) => {
    const me = client.user?.id;
    if (!me || !msg.guild || msg.author?.bot || typeof msg.content !== 'string') return;
    if (!new RegExp(`^<@!?${me}>$`).test(msg.content.trim())) return;   // المنشن فقط بدون كلام
    const k = `${msg.guild.id}:${msg.author.id}`;
    if (Date.now() - (mentionCd.get(k) || 0) < 5000) return;
    mentionCd.set(k, Date.now()); if (mentionCd.size > 1000) mentionCd.clear();
    const id = msg.guild.id, p = prefixOf(id);
    const box = new ContainerBuilder().setAccentColor(COLOR)
      .addTextDisplayComponents(new TextDisplayBuilder().setContent(`## ${T(id, 'أهلاً', 'Hello')}`))
      .addSeparatorComponents(new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small))
      .addTextDisplayComponents(new TextDisplayBuilder().setContent([
        `**${T(id, 'بيرفكس البوت', 'Bot prefix')}:** \`${p}\``,
        `**${T(id, 'لعرض لوحة الأدمن', 'Admin panel')}:** \`${p}admin\``,
      ].join('\n')));
    await msg.reply({ components: [box], flags: V2, allowedMentions: { parse: [], repliedUser: false } });
  }));

  /* ───────── تثبيت الصوت ───────── */
  let V = null;
  try { V = require('@discordjs/voice'); } catch { V = null; }
  const joining = new Set();
  async function joinVc(g) {
    const s = db[g.id]?.vc;
    if (!s?.on || !s.ch) return { ok: false, err: 'off' };
    if (!V) return { ok: false, err: 'nopkg' };
    const ch = g.channels.cache.get(s.ch), me = g.members.me;
    if (!ch?.isVoiceBased?.()) return { ok: false, err: 'nochan' };
    if (!ch.permissionsFor(me)?.has([P.ViewChannel, P.Connect])) return { ok: false, err: 'perm' };
    let c = V.getVoiceConnection(g.id);
    if (c && c.state.status !== V.VoiceConnectionStatus.Destroyed && c.joinConfig.channelId === ch.id && me.voice.channelId === ch.id) return { ok: true };
    if (joining.has(g.id)) return { ok: false, err: 'busy' };
    joining.add(g.id);
    try {
      c?.destroy();
      c = V.joinVoiceChannel({ channelId: ch.id, guildId: g.id, adapterCreator: g.voiceAdapterCreator, selfDeaf: true, selfMute: false });
      c.on('error', (e) => log('voice', e.message));
      c.on(V.VoiceConnectionStatus.Disconnected, async () => {
        try { await Promise.race([V.entersState(c, V.VoiceConnectionStatus.Signalling, 5000), V.entersState(c, V.VoiceConnectionStatus.Connecting, 5000)]); }
        catch { try { c.destroy(); } catch { /* موجود */ } }
      });
      await V.entersState(c, V.VoiceConnectionStatus.Ready, 20000);
      return { ok: true };
    } catch (e) { try { c?.destroy(); } catch { /* */ } return { ok: false, err: 'timeout' }; }
    finally { joining.delete(g.id); }
  }
  const leaveVc = (gid) => { try { V?.getVoiceConnection(gid)?.destroy(); } catch { /* */ } };
  async function rejoinAll() {
    for (const [gid, c] of Object.entries(db)) {
      if (!c.vc?.on) continue;
      const g = client.guilds.cache.get(gid); if (!g || client.licensed?.(gid) === false) continue;
      if (g.members.me?.voice.channelId === c.vc.ch) continue;
      const r = await joinVc(g); if (!r.ok && r.err !== 'busy') log('voice-rejoin', gid, r.err);
    }
  }
  client.on(Events.ClientReady, () => setTimeout(() => rejoinAll().catch((e) => log('voice', e.message)), 5000));
  const wd = setInterval(() => rejoinAll().catch((e) => log('voice', e.message)), 60000); wd.unref?.();
  client.on(Events.VoiceStateUpdate, safe(async (o, n) => { // انفصل/انسحب البوت: يرجع بعد 3 ثواني
    if (n.id !== client.user?.id || n.channelId) return;
    const s = db[n.guild.id]?.vc; if (!s?.on) return;
    await sleep(3000); await joinVc(n.guild);
  }));

  /* ───────── واجهة V2 ───────── */
  const Tx = (t) => new TextDisplayBuilder().setContent(String(t).slice(0, 3500));
  const SEP = (d = true) => new SeparatorBuilder().setDivider(d).setSpacing(SeparatorSpacingSize.Small);
  const row = (...c) => new ActionRowBuilder().addComponents(...c);
  const btn = (id, label, style = ButtonStyle.Secondary, dis = false) => new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style).setDisabled(!!dis);
  const pay = (b) => ({ components: [b], flags: V2, allowedMentions: { parse: [] } });
  const ver = () => deps.ver?.() || 'Fyora studio';
  function card({ color = COLOR, title, lines = [], rows = [], thumb }) {
    const b = new ContainerBuilder().setAccentColor(color);
    b.addTextDisplayComponents(Tx(`## ${title}`)).addSeparatorComponents(SEP());
    const body = lines.filter((x) => x != null).join('\n');
    if (thumb && body) b.addSectionComponents(new SectionBuilder().addTextDisplayComponents(Tx(body)).setThumbnailAccessory(new ThumbnailBuilder().setURL(thumb)));
    else if (body) b.addTextDisplayComponents(Tx(body));
    if (rows.length) b.addSeparatorComponents(SEP(false)).addActionRowComponents(...rows);
    b.addSeparatorComponents(SEP(false)).addTextDisplayComponents(Tx(`-# ${ver()}`));
    return b;
  }
  const msgCard = (color, title, text, rows = []) => pay(card({ color, title, lines: [text], rows }));
  const backRow = (gid) => row(btn('gs:home', T(gid, '↩️ رجوع', '↩️ Back')));

  /* ───────── الصلاحيات ───────── */
  const trust = () => deps.trust;
  const canManage = (g, uid) => !!trust()?.is(g, uid);                        // المالك + الموثوقون
  const canProfile = (g, uid) => canManage(g, uid);                           // اسم/صورة/بانر: داخل هذا السيرفر فقط
  const isGuildOwner = (g, uid) => g.ownerId === uid;
  const deny = (gid, what) => msgCard(RED, T(gid, '⛔ غير مسموح', '⛔ Not allowed'), what);

  const cdn = (g, kind, hash) => `https://cdn.discordapp.com/guilds/${g.id}/users/${client.user.id}/${kind}s/${hash}.${hash.startsWith('a_') ? 'gif' : 'png'}?size=512`;
  const avatarOf = (g) => { const h = db[g.id]?.av; return h ? cdn(g, 'avatar', h) : (g.members.me?.displayAvatarURL({ extension: 'png', size: 256 }) || client.user?.displayAvatarURL({ extension: 'png', size: 256 })); };
  const bannerOf = (g) => { const h = db[g.id]?.bn; return h ? cdn(g, 'banner', h) : null; };

  /* ───────── اللوحة الرئيسية ───────── */
  const voiceTxt = (g, c) => {
    if (!c.vc.on) return T(g.id, '⛔ معطّل', '⛔ Off');
    const here = g.members.me?.voice.channelId === c.vc.ch;
    return `${here ? '✅' : '⏳'} <#${c.vc.ch}>${here ? '' : T(g.id, ' (جاري الاتصال)', ' (connecting)')}`;
  };
  function home(g, uid, note) {
    const c = cfg(g.id), id = g.id, u = client.user;
    const lines = [
      note ? `${note}\n` : null,
      `**${T(id, 'البيرفكس', 'Prefix')}:** \`${c.prefix}\``,
      `**${T(id, 'اللغة', 'Language')}:** ${c.lang === 'en' ? 'English' : 'العربية'}`,
      `**${T(id, 'اسم البوت بالسيرفر', 'Bot name here')}:** ${g.members.me?.displayName || u?.username || '—'}`,
      `**${T(id, 'الصوت', 'Voice')}:** ${voiceTxt(g, c)}`,
      `**${T(id, 'تنظيف شات الفويس', 'Voice chat cleaner')}:** ${c.vcClean.on ? `✅ ${T(id, 'كل', 'every')} ${minTxt(id, c.vcClean.minutes)}` : T(id, '⛔ معطّل', '⛔ Off')}`,
      '',
      `-# ${T(id, 'اختر إعداد لتعديله من القائمة 👇', 'Select a setting to modify below 👇')}`,
    ];
    const O = (value, ar, en, dAr, dEn, emoji) => ({ value, label: `${emoji} ${T(id, ar, en)}`, description: T(id, dAr, dEn) });
    const menu = new StringSelectMenuBuilder().setCustomId('gs:menu').setPlaceholder(T(id, 'اختر إعداداً لتعديله...', 'Select a setting to modify...')).addOptions(
      O('prefix', 'تغيير البيرفكس', 'Change Prefix', 'بادئة الأوامر لهذا السيرفر', 'Command prefix for this server', ':ic-pencil:'),
      O('lang', 'تغيير اللغة', 'Change Language', 'العربية / English', 'العربية / English', ':ic-chat:'),
      O('name', 'اسم البوت', 'Bot Name', 'اسم البوت بهذا السيرفر فقط', 'Bot name in this server only', ':ic-robot:'),
      O('avatar', 'صورة البوت', 'Bot Avatar', 'بهذا السيرفر فقط • رفع أو رابط', 'This server only • upload or URL', ':ic-image:'),
      O('banner', 'بانر البوت', 'Bot Banner', 'بهذا السيرفر فقط • رفع أو رابط', 'This server only • upload or URL', ':ic-landscape:'),
      O('voice', 'تثبيت في فويس', 'Voice Pin', 'يبقى البوت في روم صوتي', 'Keep the bot in a voice channel', ':ic-mic:'),
      O('vclean', 'تنظيف شات الفويس', 'Voice Chat Cleaner', 'حذف رسائل الرومات الصوتية كل فترة', 'Periodically delete voice-channel chat', ':ic-trash:'),
      O('purge', 'حذف بيانات السيرفر', 'Delete Server Data', 'صاحب السيرفر فقط', 'Server owner only', ':ic-trash:'),
      O('refresh', 'تحديث', 'Refresh', 'إعادة تحميل اللوحة', 'Reload this panel', ':ic-refresh:'),
    );
    return pay(card({ title: T(id, ':ic-gear: الإعدادات العامة', ':ic-gear: General Settings'), lines, rows: [row(menu)], thumb: avatarOf(g) }));
  }
  /* يُستدعى من قائمة !admin */
  async function open(i) {
    if (!canManage(i.guild, i.user.id)) return void await i.reply({ ...deny(i.guild.id, T(i.guild.id, 'الإعدادات العامة لصاحب السيرفر والموثوقين فقط.', 'General settings are for the server owner and trusted members only.')), flags: EPH | V2 });
    return void await i.reply({ ...home(i.guild, i.user.id), flags: EPH | V2 });
  }

  /* ───────── البطاقات الفرعية ───────── */
  function langCard(g) {
    const id = g.id, cur = langOf(id);
    return pay(card({ title: T(id, ':ic-chat: لغة البوت', ':ic-chat: Bot Language'),
      lines: [T(id, `اللغة الحالية: **${cur === 'en' ? 'English' : 'العربية'}**`, `Current language: **${cur === 'en' ? 'English' : 'العربية'}**`),
        `-# ${T(id, 'تشمل اللوحات الجديدة (!admin • الإعدادات العامة).', 'Applies to the new panels (!admin • General Settings).')}`],
      rows: [row(btn('gs:lang:ar', 'العربية', cur === 'ar' ? ButtonStyle.Success : ButtonStyle.Secondary), btn('gs:lang:en', 'English', cur === 'en' ? ButtonStyle.Success : ButtonStyle.Secondary)), backRow(id)] }));
  }
  const KIND = { avatar: ['الصورة', 'Avatar', ':ic-image:'], banner: ['البانر', 'Banner', ':ic-landscape:'] };
  function imgCard(g, kind, note) {
    const id = g.id, [ar, en, ic] = KIND[kind];
    const cur = kind === 'avatar' ? avatarOf(g) : bannerOf(g);
    return pay(card({ title: `${ic} ${T(id, `${ar} البوت`, `Bot ${en}`)}`,
      lines: [note ? `${note}\n` : null, T(id, 'اختر طريقة التغيير:', 'Choose how to change it:'), `-# ${T(id, 'يتغيّر بهذا السيرفر فقط • السيرفرات الثانية ما تتأثر • ديسكورد يحدّد عدد التغييرات بالساعة', 'Changes apply to this server only • other servers are unaffected • Discord rate-limits profile changes')}`],
      rows: [row(btn(`gs:up:${kind}`, T(id, '📤 رفع صورة', '📤 Upload'), ButtonStyle.Primary), btn(`gs:url:${kind}`, T(id, '🔗 رابط', '🔗 URL'), ButtonStyle.Primary), btn(`gs:rm:${kind}`, T(id, '🗑️ حذف', '🗑️ Remove'), ButtonStyle.Danger)), backRow(id)],
      thumb: cur || undefined }));
  }
  function voiceCard(g, note) {
    const id = g.id, c = cfg(id), ch = c.vc.ch && g.channels.cache.get(c.vc.ch);
    const sel = new ChannelSelectMenuBuilder().setCustomId('gs:vch').setPlaceholder(T(id, 'اختر الروم الصوتي...', 'Select a voice channel...'))
      .setChannelTypes([ChannelType.GuildVoice, ChannelType.GuildStageVoice]).setMinValues(1).setMaxValues(1);
    if (ch) sel.setDefaultChannels(ch.id);
    return pay(card({ color: c.vc.on ? GREEN : COLOR, title: T(id, ':ic-mic: تثبيت في فويس', ':ic-mic: Voice Pin'),
      lines: [note ? `${note}\n` : null, `**${T(id, 'الحالة', 'Status')}:** ${voiceTxt(g, c)}`, `**${T(id, 'الروم', 'Channel')}:** ${ch ? `<#${ch.id}>` : '`—`'}`,
        V ? null : `⚠️ ${T(id, 'الحزمة غير مثبتة. شغّل: `npm i @discordjs/voice libsodium-wrappers` ثم أعد تشغيل البوت.', 'Voice package missing. Run: `npm i @discordjs/voice libsodium-wrappers` then restart the bot.')}`,
        `-# ${T(id, 'لو انفصل البوت أو انسحب يرجع تلقائياً.', 'If the bot gets disconnected it rejoins automatically.')}`],
      rows: [row(sel), row(btn('gs:vtoggle', c.vc.on ? T(id, '⏹️ إيقاف التثبيت', '⏹️ Stop') : T(id, '▶️ تفعيل التثبيت', '▶️ Enable'), c.vc.on ? ButtonStyle.Danger : ButtonStyle.Success), btn('gs:home', T(id, '↩️ رجوع', '↩️ Back')))] }));
  }
  /* ───────── تنظيف رسائل الرومات الصوتية ───────── */
  const MINS = [5, 15, 30, 60, 180, 360, 720, 1440];
  const minTxt = (gid, m) => (m % 60 === 0 ? (m / 60 === 24 ? T(gid, 'يوم', 'day') : `${m / 60} ${T(gid, 'ساعة', 'h')}`) : `${m} ${T(gid, 'دقيقة', 'min')}`);
  const cleaning = new Set(); const cleanBusy = new Set();
  const isCleaning = (chId) => cleaning.has(chId);
  async function cleanGuild(g) { // يحذف كل 100 رسالة لكل روم (دفعات) — الأقدم من 14 يوم ما يقدر ديسكورد يحذفها جماعياً
    const s = cfg(g.id).vcClean, me = g.members.me; let total = 0;
    const targets = s.chs.length ? s.chs.map((id) => g.channels.cache.get(id)) : [...g.channels.cache.values()];
    for (const ch of targets) {
      if (!ch?.isVoiceBased?.() || !ch.isTextBased?.() || !ch.permissionsFor(me)?.has([P.ViewChannel, P.ReadMessageHistory, P.ManageMessages])) continue;
      cleaning.add(ch.id);
      try {
        for (let k = 0; k < 10; k++) {
          const list = await ch.messages.fetch({ limit: 100 }).catch(() => null);
          const del = list?.filter((m) => !m.pinned);
          if (!del?.size) break;
          const done = await ch.bulkDelete(del, true).catch(() => null);
          total += done?.size || 0;
          if (!done || done.size < del.size || list.size < 100) break;
          await sleep(1200);
        }
      } catch (e) { log('vclean', e.message); }
      finally { setTimeout(() => cleaning.delete(ch.id), 20000).unref?.(); }
    }
    return total;
  }
  setInterval(async () => {
    for (const [gid, c] of Object.entries(db)) {
      const s = c.vcClean; if (!s?.on || cleanBusy.has(gid)) continue;
      if (Date.now() - (s.last || 0) < Math.max(5, s.minutes || 60) * 60000) continue;
      const g = client.guilds.cache.get(gid); if (!g) continue;
      s.last = Date.now(); save(); cleanBusy.add(gid);
      try { await cleanGuild(g); } catch (e) { log('vclean', e.message); } finally { cleanBusy.delete(gid); }
    }
  }, 30000).unref?.();
  function vcleanCard(g, note) {
    const id = g.id, s = cfg(id).vcClean;
    const sel = new ChannelSelectMenuBuilder().setCustomId('gs:vcc').setPlaceholder(T(id, 'الرومات الصوتية (فاضي = كلها)', 'Voice channels (empty = all)'))
      .setChannelTypes([ChannelType.GuildVoice, ChannelType.GuildStageVoice]).setMinValues(0).setMaxValues(25);
    const ex = s.chs.filter((x) => g.channels.cache.has(x)); if (ex.length) sel.setDefaultChannels(ex);
    const iv = new StringSelectMenuBuilder().setCustomId('gs:vci').setPlaceholder(T(id, 'الفترة بين كل تنظيف', 'Interval between cleanups'))
      .addOptions(MINS.map((m) => ({ value: String(m), label: `${T(id, 'كل', 'Every')} ${minTxt(id, m)}`, default: s.minutes === m })));
    return pay(card({ color: s.on ? GREEN : COLOR, title: T(id, ':ic-trash: تنظيف شات الفويس', ':ic-trash: Voice Chat Cleaner'),
      lines: [note ? `${note}\n` : null,
        `**${T(id, 'الحالة', 'Status')}:** ${s.on ? '✅' : '⛔'}`,
        `**${T(id, 'الفترة', 'Interval')}:** ${minTxt(id, s.minutes)}`,
        `**${T(id, 'الرومات', 'Channels')}:** ${ex.length ? ex.map((x) => `<#${x}>`).join(' ') : T(id, 'كل الرومات الصوتية', 'All voice channels')}`,
        `-# ${T(id, 'يحذف رسائل شات الفويس بدفعات 100 رسالة لكل روم. ما يحذف المثبّت، والأقدم من 14 يوم ما يقدر ديسكورد يحذفه جماعياً. يحتاج البوت Manage Messages.', 'Deletes voice-chat messages in batches of 100 per channel. Pinned messages are kept; messages older than 14 days cannot be bulk-deleted. Needs Manage Messages.')}`],
      rows: [row(sel), row(iv), row(btn('gs:vct', s.on ? T(id, '⏹️ تعطيل', '⏹️ Disable') : T(id, '▶️ تفعيل', '▶️ Enable'), s.on ? ButtonStyle.Danger : ButtonStyle.Success), btn('gs:vcn', T(id, '🧹 نظّف الآن', '🧹 Clean now'), ButtonStyle.Primary), btn('gs:home', T(id, '↩️ رجوع', '↩️ Back')))] }));
  }
  const PURGE_LIST = {
    ar: ['إعدادات الترحيب والمغادرة والرتب التلقائية واللوقات والردود التلقائية', 'رتب التفاعلات • الرياكشن التلقائي • رتب الألوان (الإعدادات)', 'اللفل والإحصاءات وخلفية الترحيب', 'حماية السيرفر • الرتب المحمية • الموثوقون', 'إعدادات الأوامر • العقوبات • السجن • الأدوات المساعدة', 'الإعدادات العامة (بيرفكس / لغة / تثبيت الصوت)'],
    en: ['Welcome / leave / auto-roles / logs / auto-replies settings', 'Reaction roles • Auto-react • Color roles (settings)', 'Levels, stats and the welcome background', 'Server protection • Protected roles • Trusted list', 'Command settings • Moderation • Prison • Tools data', 'General settings (prefix / language / voice pin)'],
  };
  function purgeCard(g) {
    const id = g.id, l = PURGE_LIST[langOf(id)];
    return pay(card({ color: RED, title: T(id, ':ic-warn: حذف بيانات السيرفر', ':ic-warn: Delete Server Data'),
      lines: [T(id, '**راح ينحذف نهائياً:**', '**This will be permanently deleted:**'), ...l.map((x) => `• ${x}`), '',
        T(id, 'ما ينحذف: الرتب والرومات والرسائل الموجودة بالسيرفر نفسه — فقط بيانات البوت.', 'Not deleted: roles, channels and messages on Discord — only the bot data.'),
        `-# ${T(id, 'لصاحب السيرفر فقط • ولا يمكن التراجع', 'Server owner only • cannot be undone')}`],
      rows: [row(btn('gs:purge', T(id, '🗑️ متابعة للتأكيد', '🗑️ Continue'), ButtonStyle.Danger), btn('gs:home', T(id, '↩️ إلغاء', '↩️ Cancel')))] }));
  }

  /* ───────── الصور: تحقق وتحميل ───────── */
  const PRIV = /^(localhost|.*\.local|.*\.internal|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|0\.|\[?::1\]?$|\[?f[cd][0-9a-f]{2}:)/i;
  async function grab(url) {
    let u; try { u = new URL(String(url).trim()); } catch { throw new Error('URL'); }
    if (!/^https?:$/.test(u.protocol) || PRIV.test(u.hostname)) throw new Error('URL');
    const r = await fetch(u, { signal: AbortSignal.timeout(20000), redirect: 'follow' });
    if (!r.ok) throw new Error('HTTP');
    if (!/^image\/(png|jpe?g|gif|webp)/i.test(r.headers.get('content-type') || '')) throw new Error('TYPE');
    if (Number(r.headers.get('content-length')) > MAX_IMG) throw new Error('SIZE');
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > MAX_IMG) throw new Error('SIZE');
    return buf;
  }
  const errTxt = (gid, e) => ({
    URL: T(gid, 'الرابط غير صالح (لازم http/https لصورة عامة).', 'Invalid URL (must be a public http/https image).'),
    HTTP: T(gid, 'ما قدرت أحمّل الرابط.', 'Could not download that URL.'),
    TYPE: T(gid, 'الملف مو صورة (PNG / JPG / GIF / WEBP).', 'That is not an image (PNG / JPG / GIF / WEBP).'),
    SIZE: T(gid, 'الصورة أكبر من 10MB.', 'The image is larger than 10MB.'),
  }[e.message] || `${T(gid, 'رفض ديسكورد الطلب', 'Discord rejected the request')}: ${String(e.message || e).slice(0, 200)}`);
  const mimeOf = (b) => (b[0] === 0x89 && b[1] === 0x50 ? 'image/png' : b[0] === 0xff && b[1] === 0xd8 ? 'image/jpeg' : b.slice(0, 3).toString() === 'GIF' ? 'image/gif' : b.slice(8, 12).toString() === 'WEBP' ? 'image/webp' : null);
  /* ملف البوت داخل سيرفر واحد: PATCH /guilds/{id}/members/@me (nick • avatar • banner) */
  async function patchMe(g, body) { return client.rest.patch(Routes.guildMember(g.id, '@me'), { body }); }
  async function applyImage(g, kind, buf) {
    let uri = null;
    if (buf) { const m = mimeOf(buf); if (!m) throw new Error('TYPE'); uri = `data:${m};base64,${buf.toString('base64')}`; }
    const res = await patchMe(g, { [kind]: uri });
    const c = cfg(g.id); c[kind === 'avatar' ? 'av' : 'bn'] = res?.[kind] || null; save();
  }
  /* يطبّق الصورة ثم يرجع بطاقة النتيجة */
  async function runApply(g, kind, getBuf) {
    const id = g.id, [ar, en] = KIND[kind];
    try {
      await applyImage(g, kind, getBuf ? await getBuf() : null);
      return imgCard(g, kind, `✅ ${T(id, `تم تحديث ${ar} البوت بهذا السيرفر.`, `Bot ${en.toLowerCase()} updated for this server.`)}`);
    } catch (e) { return imgCard(g, kind, `❌ ${errTxt(id, e)}`); }
  }

  /* ───────── التفاعلات ───────── */
  const textModal = (cid, title, label, { value, ph, min = 1, max = 100, required = true } = {}) => new ModalBuilder().setCustomId(cid).setTitle(title).addComponents(row(
    new TextInputBuilder().setCustomId('v').setLabel(label).setStyle(TextInputStyle.Short).setMinLength(min).setMaxLength(max).setRequired(required)
      .setValue(String(value ?? '').slice(0, max)).setPlaceholder(String(ph ?? '').slice(0, 100))));
  const PREFIX_RX = /^[^\s\p{L}\p{N}`@#<>:]{1,3}$/u;
  const show = (i, p) => (i.isFromMessage?.() || i.isMessageComponent?.() ? i.update(p) : i.reply({ ...p, flags: EPH | V2 }));

  client.on(Events.InteractionCreate, safe(async (i) => {
    if (!i.guild || !i.customId?.startsWith('gs:')) return;
    const g = i.guild, id = g.id, uid = i.user.id;
    if (!canManage(g, uid)) return void await i.reply({ ...deny(id, T(id, 'الإعدادات العامة لصاحب السيرفر والموثوقين فقط.', 'General settings are for the server owner and trusted members only.')), flags: EPH | V2 });
    const [, act, arg] = i.customId.split(':');
    const needProfile = () => i.reply({ ...deny(id, T(id, 'غير مسموح.', 'Not allowed.')), flags: EPH | V2 });

    /* — القائمة — */
    if (act === 'menu') {
      const v = i.values[0];
      if (v === 'refresh') return void await i.update(home(g, uid));
      if (v === 'prefix') return void await i.showModal(textModal('gs:m:prefix', T(id, 'تغيير البيرفكس', 'Change Prefix'), T(id, 'البيرفكس الجديد (1-3 رموز)', 'New prefix (1-3 symbols)'), { value: cfg(id).prefix, ph: '! . $ ?', max: 3 }));
      if (v === 'lang') return void await i.update(langCard(g));
      if (v === 'name') { if (!canProfile(g, uid)) return void await needProfile(); return void await i.showModal(textModal('gs:m:name', T(id, 'اسم البوت', 'Bot Name'), T(id, 'الاسم بهذا السيرفر (فاضي = الأصلي)', 'Name in this server (empty = original)'), { value: g.members.me?.displayName || '', ph: T(id, 'فاضي = الاسم الأصلي', 'Empty = original name'), min: 0, max: 32, required: false })); }
      if (v === 'avatar' || v === 'banner') { if (!canProfile(g, uid)) return void await needProfile(); return void await i.update(imgCard(g, v)); }
      if (v === 'voice') return void await i.update(voiceCard(g));
      if (v === 'vclean') return void await i.update(vcleanCard(g));
      if (v === 'purge') {
        if (!isGuildOwner(g, uid)) return void await i.reply({ ...deny(id, T(id, 'حذف بيانات السيرفر لصاحب السيرفر فقط.', 'Deleting server data is for the server owner only.')), flags: EPH | V2 });
        return void await i.update(purgeCard(g));
      }
    }
    if (act === 'home') return void await i.update(home(g, uid));

    /* — اللغة — */
    if (act === 'lang' && (arg === 'ar' || arg === 'en')) { cfg(id).lang = arg; save(); return void await i.update(home(g, uid, `✅ ${T(id, 'تم تغيير اللغة.', 'Language updated.')}`)); }

    /* — صورة/بانر — */
    if (['up', 'url', 'rm'].includes(act) && KIND[arg]) {
      if (!canProfile(g, uid)) return void await needProfile();
      if (act === 'url') return void await i.showModal(textModal(`gs:m:${arg}`, T(id, `رابط ${KIND[arg][0]} البوت`, `Bot ${KIND[arg][1]} URL`), T(id, 'رابط الصورة (https)', 'Image URL (https)'), { ph: 'https://…/image.png', max: 400 }));
      if (act === 'rm') { await i.deferUpdate(); return void await i.editReply(await runApply(g, arg, null)); }
      /* رفع */
      await i.update(msgCard(COLOR, T(id, '📤 ارفع الصورة', '📤 Upload the image'), T(id, 'أرسل الصورة كمرفق في هذا الشات خلال **90 ثانية**.\n-# PNG / JPG / GIF / WEBP حتى 10MB', 'Send the image as an attachment in this channel within **90 seconds**.\n-# PNG / JPG / GIF / WEBP up to 10MB')));
      const got = await i.channel.awaitMessages({ filter: (m) => m.author.id === uid && m.attachments.size > 0, max: 1, time: 90000 }).then((c) => c.first()).catch(() => null);
      if (!got) return void await i.editReply(imgCard(g, arg, `⌛ ${T(id, 'انتهت المهلة.', 'Timed out.')}`)).catch(() => {});
      const att = got.attachments.first();
      const res = await runApply(g, arg, async () => {
        if (!att.contentType?.startsWith('image/')) throw new Error('TYPE');
        if (att.size > MAX_IMG) throw new Error('SIZE');
        const r = await fetch(att.url, { signal: AbortSignal.timeout(20000) }); if (!r.ok) throw new Error('HTTP');
        return Buffer.from(await r.arrayBuffer());
      });
      got.delete().catch(() => {});
      return void await i.editReply(res).catch(() => {});
    }

    /* — صوت — */
    if (act === 'vch') {
      const c = cfg(id); c.vc.ch = i.values[0]; save();
      await i.deferUpdate();
      const r = c.vc.on ? await joinVc(g) : { ok: true };
      return void await i.editReply(voiceCard(g, r.ok ? null : `❌ ${voiceErr(id, r.err)}`));
    }
    if (act === 'vtoggle') {
      const c = cfg(id);
      if (!c.vc.on && !c.vc.ch) return void await i.update(voiceCard(g, `⚠️ ${T(id, 'اختر الروم الصوتي أول.', 'Pick a voice channel first.')}`));
      await i.deferUpdate();
      c.vc.on = !c.vc.on; save();
      if (!c.vc.on) { leaveVc(id); return void await i.editReply(voiceCard(g, `✅ ${T(id, 'تم إيقاف التثبيت.', 'Voice pin stopped.')}`)); }
      const r = await joinVc(g);
      if (!r.ok) { c.vc.on = false; save(); }
      return void await i.editReply(voiceCard(g, r.ok ? `✅ ${T(id, 'تم التثبيت.', 'Pinned.')}` : `❌ ${voiceErr(id, r.err)}`));
    }

    /* — تنظيف الفويس — */
    if (act === 'vct') { const s = cfg(id).vcClean; s.on = !s.on; s.last = Date.now(); save(); return void await i.update(vcleanCard(g, `✅ ${s.on ? T(id, 'تم التفعيل.', 'Enabled.') : T(id, 'تم التعطيل.', 'Disabled.')}`)); }
    if (act === 'vci') { const s = cfg(id).vcClean; const m = Number(i.values[0]); if (MINS.includes(m)) { s.minutes = m; s.last = Date.now(); save(); } return void await i.update(vcleanCard(g)); }
    if (act === 'vcc') { cfg(id).vcClean.chs = [...i.values]; save(); return void await i.update(vcleanCard(g)); }
    if (act === 'vcn') {
      await i.deferUpdate();
      if (cleanBusy.has(id)) return void await i.editReply(vcleanCard(g, `⏳ ${T(id, 'التنظيف شغال الحين.', 'A cleanup is already running.')}`));
      cleanBusy.add(id); let n = 0;
      try { n = await cleanGuild(g); } finally { cleanBusy.delete(id); }
      return void await i.editReply(vcleanCard(g, `✅ ${T(id, `تم حذف ${n} رسالة.`, `Deleted ${n} message(s).`)}`));
    }

    /* — حذف البيانات — */
    if (act === 'purge') {
      if (!isGuildOwner(g, uid)) return void await i.reply({ ...deny(id, T(id, 'لصاحب السيرفر فقط.', 'Server owner only.')), flags: EPH | V2 });
      return void await i.showModal(textModal('gs:m:purge', T(id, 'تأكيد الحذف', 'Confirm deletion'), T(id, 'اكتب اسم السيرفر بالضبط للتأكيد', 'Type the exact server name to confirm'), { ph: g.name, max: 100 }));
    }

    /* — المودالات — */
    if (i.isModalSubmit?.() && act === 'm') {
      const v = i.fields.getTextInputValue('v').trim();
      if (arg === 'prefix') {
        if (!PREFIX_RX.test(v)) return void await show(i, home(g, uid, `❌ ${T(id, 'بيرفكس غير صالح: من 1 إلى 3 رموز (بدون حروف/أرقام/مسافات/@ # : ` < >).', 'Invalid prefix: 1-3 symbols (no letters/digits/spaces/@ # : ` < >).')}`));
        cfg(id).prefix = v; save();
        return void await show(i, home(g, uid, `✅ ${T(id, `تم. الأوامر الحين بـ \`${v}\` (مثال: \`${v}admin\`). للطوارئ: \`@${client.user.username} admin\``, `Done. Commands now use \`${v}\` (e.g. \`${v}admin\`). Emergency: \`@${client.user.username} admin\``)}`));
      }
      if (arg === 'name') {
        if (!canProfile(g, uid)) return void await needProfile();
        await i.deferUpdate();
        try { await patchMe(g, { nick: v || null }); return void await i.editReply(home(g, uid, `✅ ${T(id, 'تم تغيير اسم البوت بهذا السيرفر.', 'Bot name updated for this server.')}`)); }
        catch (e) { return void await i.editReply(home(g, uid, `❌ ${errTxt(id, e)}`)); }
      }
      if (KIND[arg]) {
        if (!canProfile(g, uid)) return void await needProfile();
        await i.deferUpdate();
        return void await i.editReply(await runApply(g, arg, () => grab(v)));
      }
      if (arg === 'purge') {
        if (!isGuildOwner(g, uid)) return void await i.reply({ ...deny(id, T(id, 'لصاحب السيرفر فقط.', 'Server owner only.')), flags: EPH | V2 });
        if (v !== g.name) return void await show(i, msgCard(RED, T(id, '❌ الاسم غير مطابق', '❌ Name does not match'), T(id, 'ما انحذف شي. اكتب اسم السيرفر بالضبط.', 'Nothing was deleted. Type the exact server name.'), [backRow(id)]));
        await i.deferUpdate();
        const done = await deps.purge?.(id).catch((e) => { log('purge', e.message); return null; });
        return void await i.editReply(msgCard(done ? GREEN : RED, done ? T(id, '✅ تم حذف بيانات السيرفر', '✅ Server data deleted') : T(id, '❌ فشل الحذف', '❌ Deletion failed'),
          done ? done.map((x) => `• ${x}`).join('\n') : T(id, 'صار خطأ، شوف اللوق.', 'An error occurred, check the logs.')));
      }
    }
  }));
  const voiceErr = (gid, e) => ({
    nopkg: T(gid, 'حزمة الصوت غير مثبتة (`npm i @discordjs/voice libsodium-wrappers`).', 'Voice package missing (`npm i @discordjs/voice libsodium-wrappers`).'),
    nochan: T(gid, 'الروم الصوتي غير موجود.', 'The voice channel no longer exists.'),
    perm: T(gid, 'البوت ما عنده صلاحية View Channel + Connect بهذا الروم.', 'The bot needs View Channel + Connect in that channel.'),
    timeout: T(gid, 'تعذّر الاتصال بالروم (مهلة).', 'Could not connect (timeout).'),
    busy: T(gid, 'جاري الاتصال، انتظر شوي.', 'Already connecting, please wait.'),
  }[e] || String(e));

  /* ───────── حذف بيانات هذا الموديول ───────── */
  function purge(gid) { leaveVc(gid); if (db[gid]) { delete db[gid]; save(); } }

  return { prefixOf, langOf, T, open, home, langCard, canManage, purge, joinVc, isCleaning, cleanGuild };
};
