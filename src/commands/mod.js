'use strict';
/* ═════════════ نظام العقوبات — الجزء 1 (mod.js) ═════════════
 * يُحمَّل من cmd.js بسطر واحد. يضيف قسم «العقوبات» للوحة !cmd.
 * الأوامر: mute • unmute • vmute • uvmute • warn • clwarn • warnings (أو warings)
 *          ban • unban • kick • setnick
 *          arole • rrole • roletoggle • rcreate • lcreate • myrole (الرتب + الرتب الخاصة، البيانات: data/myroles.json)
 * لكل أمر عقوبة (mute / vmute / warn) خيارات من لوحة !cmd:
 *   - السبب إلزامي: تفعيل/تعطيل
 *   - الأسباب: قائمة جاهزة (سبب | مدة) — تُستخدم بالرقم: !mute @عضو 2
 * المدة: 10m دقيقة • 2h ساعة • 1d يوم • 1w أسبوع • 1mo شهر • perm نهائي
 * البيانات: data/mod.json
 */
const fs = require('fs');
const path = require('path');
const { ContainerBuilder, TextDisplayBuilder, SeparatorBuilder, SeparatorSpacingSize, MessageFlags, ChannelSelectMenuBuilder, ChannelType } = require('discord.js');

const actorctx = require('../modules/actorctx');

module.exports = function initMod(a) {
  const {
    client, DATA_DIR, log, DEFS, CATS, RUN, P, Events, cfgOf, card, payload, notice, say, failR, refUser, isAdmin,
    COLOR, ts, saveLater, row, ButtonBuilder, ButtonStyle, ModalBuilder, textInput, StringSelectMenuBuilder, UserSelectMenuBuilder, trust, radmins, icon = () => '', hist = { record() {} }, okR = async () => {}, yelR = async () => {},
  } = a;

  /* ───────────── التخزين ───────────── */
  const FILE = path.join(DATA_DIR, 'mod.json');
  let db = {};
  try { db = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { db = {}; }
  const G = (gid) => (db[gid] ||= { mutedRole: null, mutes: {}, vmutes: {}, warns: {} });
  const save = () => saveLater('mod', FILE, () => db, 800);

  /* ───────────── المدد ───────────── */
  const UNITS = { s: 1e3, 'ث': 1e3, m: 6e4, 'د': 6e4, h: 36e5, 'س': 36e5, d: 864e5, 'ي': 864e5, w: 6048e5, 'أ': 6048e5, mo: 2592e6, 'ش': 2592e6 };
  const MAXDUR = 365 * 864e5;
  // يرجع: رقم (مللي ثانية) • 0 = نهائي • undefined = ليست مدة
  function parseDur(tok) {
    if (!tok) return undefined;
    const t = String(tok).toLowerCase();
    if (/^(perm|permanent|forever|نهائي|دائم)$/.test(t)) return 0;
    const m = /^(\d{1,6})(mo|s|m|h|d|w|ث|د|س|ي|أ|ش)$/.exec(t);
    if (!m) return undefined;
    const ms = Number(m[1]) * UNITS[m[2]];
    return ms > 0 ? Math.min(ms, MAXDUR) : undefined;
  }
  function compact(ms) {
    if (!ms) return 'perm';
    for (const [u, v] of [['mo', 2592e6], ['w', 6048e5], ['d', 864e5], ['h', 36e5], ['m', 6e4], ['s', 1e3]]) if (ms % v === 0) return `${ms / v}${u}`;
    return `${Math.round(ms / 6e4)}m`;
  }
  function human(ms) {
    if (!ms) return 'نهائي';
    const s = Math.round(ms / 1000), d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
    return [d && `${d} يوم`, h && `${h} ساعة`, m && `${m} دقيقة`, (!d && !h && !m && x) && `${x} ثانية`].filter(Boolean).join(' و ') || '1 ثانية';
  }
  const until = (u) => (u ? `${ts(u)} • ${ts(u, 'R')}` : '**نهائي** (لين فك الميوت يدوياً)');

  /* ───────────── السبب + المدة ───────────── */
  // toks = كلمات بعد العضو. يدعم: رقم سبب جاهز • أو سبب حر مع مدة بأوله/آخره
  function resolveReason(c, toks, withDur) {
    const list = c.reasons || [];
    toks = [...toks];
    if (toks.length && /^\d{1,2}$/.test(toks[0]) && list[Number(toks[0]) - 1]) {
      const r = list[Number(toks[0]) - 1];
      const d2 = withDur ? parseDur(toks[1]) : undefined;
      return { reason: r.t, dur: withDur ? (d2 !== undefined ? d2 : r.d || 0) : 0, durSet: d2 !== undefined, preset: true };
    }
    let dur;
    if (withDur) {
      if (parseDur(toks[0]) !== undefined) dur = parseDur(toks.shift());
      else if (toks.length && parseDur(toks[toks.length - 1]) !== undefined) dur = parseDur(toks.pop());
    }
    return { reason: toks.join(' ').trim().slice(0, 300), dur: dur !== undefined ? dur : (withDur ? (c.defDur || 0) : 0), durSet: dur !== undefined, preset: false };  // بدون مدة مكتوبة → «المدة الافتراضية» من !cmd
  }
  function reasonsHelp(c) {
    const list = c.reasons || [];
    return list.length ? `\n${list.slice(0, 15).map((r, i) => `\`${i + 1}\` ${r.t} — ${human(r.d)}`).join('\n')}` : '';
  }
  /* قائمة اختيار السبب (سلكت منيو) — تظهر لما يوجد أسباب جاهزة ولم يكتب المستخدم سبباً.
   *  - «السبب إلزامي» مفعّل: ما في خيار تخطي • معطّل: زر «بدون سبب» • «سبب مخصص» ممنوع: النص المكتوب يُتجاهل وتظهر القائمة
   *  - لما ينتهي الوقت: القائمة تنقلب لبطاقة «انتهى الوقت» بدون أي مكونات ثم تُحذف تلقائياً */
  const MENU_SEC = 60, EXPIRED_SEC = 6;
  const DUR_CMDS = new Set(['mute', 'vmute', 'down', 'timeout', 'tempban']);   // الأوامر اللي تقبل مدة
  const durTxt = (ms) => (ms ? human(ms) : 'دائم');
  const targetOf = async (msg) => {
    const m = /<@!?(\d{17,20})>/.exec(msg.content || '') || /(?:^|\s)(\d{17,20})(?:\s|$)/.exec(msg.content || '');
    return m ? m[1] : (await refUser(msg).catch(() => null))?.id || null;
  };
  async function askReason(msg, key, c, withDur, canSkip) {
    const list = (c.reasons || []).slice(0, 25), uid = msg.author.id, nonce = `${msg.id}`;
    const tid = await targetOf(msg), endAt = Math.floor((Date.now() + MENU_SEC * 1000) / 1000);
    const menu = new StringSelectMenuBuilder().setCustomId(`mrsn:pick:${nonce}`).setPlaceholder(`اختر سبب ${key}`)
      .addOptions(list.map((r, i) => {
        const o = { label: String(r.t).slice(0, 100), value: String(i) };
        if (withDur) o.description = `المدة: ${durTxt(r.d)}`;
        return o;
      }));
    const btns = [];
    if (canSkip) btns.push(new ButtonBuilder().setCustomId(`mrsn:skip:${nonce}`).setLabel(':ic-check: بدون سبب').setStyle(ButtonStyle.Secondary));
    btns.push(new ButtonBuilder().setCustomId(`mrsn:no:${nonce}`).setLabel(':ic-cross: إلغاء').setStyle(ButtonStyle.Secondary));
    const view = () => payload(card({
      color: COLOR.warn, title: `:ic-scroll: اختر سبب ${key}`, head: tid ? `الهدف: <@${tid}>` : undefined,
      rows: [row(menu), row(...btns)],
      footer: `ينتهي <t:${endAt}:R> • الاختيار لصاحب الأمر فقط${c.allowCustom === false ? '' : ' • أو اكتب السبب مع الأمر'}`,
    }));
    const sent = await msg.reply(view()).catch(() => msg.channel.send(view()).catch(() => null));
    if (!sent) return null;
    return new Promise((resolve) => {
      let done = false;
      const col = sent.createMessageComponentCollector({ time: MENU_SEC * 1000 });
      col.on('collect', async (i) => {
        try {
          if (i.user.id !== uid) return void (await i.reply({ content: ':ic-cross: هذي القائمة لصاحب الأمر فقط.', flags: 64 }));
          done = true;
          await i.deferUpdate().catch(() => {});
          col.stop('done');
          if (i.isStringSelectMenu()) resolve(list[Number(i.values[0])] || null);
          else resolve(i.customId.startsWith('mrsn:skip') ? { skip: true } : null);
        } catch { done = true; col.stop('err'); resolve(null); }
      });
      col.on('end', async () => {
        if (done) return void sent.delete().catch(() => {});
        // انتهى الوقت: تختفي قائمة الأسباب وتنكتب «انتهى الوقت» ثم تُحذف الرسالة
        await sent.edit(payload(card({ color: COLOR.off, title: ':ic-hourglass: انتهى الوقت', head: `انتهت مهلة اختيار سبب **${key}** — أعد كتابة الأمر.` }))).catch(() => {});
        const t = setTimeout(() => sent.delete().catch(() => {}), EXPIRED_SEC * 1000); t.unref?.();
        resolve(null);
      });
    });
  }
  async function readReason(msg, key, toks, withDur) {
    const c = cfgOf(msg.guild.id, key), r = resolveReason(c, toks, withDur), presets = (c.reasons || []).length > 0;
    if (!r.preset && r.reason && c.allowCustom === false && presets) r.reason = '';       // السبب المخصص ممنوع → تجاهل النص
    if (!r.reason && presets) {
      const pick = await askReason(msg, key, c, withDur, !c.reqReason);
      if (!pick) { { const X = icon('cross') || '❌'; if (!msg.reactions?.cache?.has(X.split(':').pop())) await msg.react(X).catch(() => {}); } return null; }
      if (pick.skip) return { reason: 'بدون سبب', dur: withDur ? (r.durSet ? r.dur : c.defDur || 0) : 0, preset: false };
      return { reason: pick.t, dur: withDur ? (r.durSet ? r.dur : pick.d || 0) : 0, preset: true };
    }
    if (!r.reason && c.reqReason) {
      await failR(msg, `:ic-warn: السبب إلزامي لهذا الأمر.\n**الاستخدام:** \`${DEFS[key].usage}\`\n-# الأدمن: أضف أسباباً جاهزة من \`!cmd ${key}\` لتظهر قائمة اختيار.`);
      return null;
    }
    if (!r.reason) r.reason = 'بدون سبب';
    return r;
  }

  /* ───────────── الهدف + فحوصات الرتب ───────────── */
  async function pickTarget(msg, args, needMember = true) {
    let id = null, rest = args;
    const m0 = /^<@!?(\d{17,20})>$/.exec(args[0] || '') || /^(\d{17,20})$/.exec(args[0] || '');
    if (m0) { id = m0[1]; rest = args.slice(1); } else { const ru = await refUser(msg); if (ru) id = ru.id; }
    if (!id) return { err: ':ic-warn: حدد العضو (منشن / آيدي / رد على رسالته).' };
    const user = await client.users.fetch(id).catch(() => null);
    if (!user) return { err: ':ic-cross: ما لقيت العضو.' };
    const member = await msg.guild.members.fetch(id).catch(() => null);
    if (needMember && !member) return { err: ':ic-cross: العضو مو موجود بالسيرفر.' };
    return { user, member, rest };
  }
  function guard(msg, t, needManage) {
    const g = msg.guild;
    const sup = trust.isOwner(msg.author.id);
    if (trust.isOwner(t.user.id) && !sup) return ':ic-noentry: هذا العضو مالك البوت — محمي من كل شي.';
    if (t.user.id === msg.author.id) return ':ic-cross: ما تقدر تطبقها على نفسك.';
    if (t.user.id === g.ownerId) return ':ic-cross: ما تقدر على مالك السيرفر.';
    if (t.user.id === client.user.id) return ':ic-cross: ما أقدر أطبقها على نفسي.';
    if (trust.has(g, t.user.id) && !trust.is(g, msg.author.id)) return ':ic-noentry: هذا العضو موثوق — محمي من العقوبات والتعديل.';
    if (t.member) {
      if (!sup && msg.author.id !== g.ownerId && msg.member.roles.highest.comparePositionTo(t.member.roles.highest) <= 0) return ':ic-cross: رتبة العضو أعلى منك أو تساوي رتبتك.';
      if (needManage && !t.member.manageable) return ':ic-cross: رتبة البوت أقل من رتبة العضو (ارفع رتبة البوت).';
    }
    return null;
  }
  async function prep(msg, args, needMember, needManage) {
    const t = await pickTarget(msg, args, needMember);
    if (t.err) { await failR(msg, t.err); return null; }
    const e = guard(msg, t, needManage);
    if (e) { await failR(msg, e); return null; }
    return t;
  }
  const auditReason = (msg, reason) => `${reason} | by ${msg.author.tag}`.slice(0, 500);

  /* ───────────── رتبة Muted ───────────── */
  const DENY = ['SendMessages', 'SendMessagesInThreads', 'AddReactions', 'CreatePublicThreads', 'CreatePrivateThreads', 'SendVoiceMessages'].filter((k) => k in P);
  const DENY_OBJ = Object.fromEntries(DENY.map((k) => [k, false]));
  async function syncChannels(g, role) {
    let n = 0;
    for (const ch of g.channels.cache.values()) {
      if (!ch.permissionOverwrites || ch.isThread?.()) continue;
      const ow = ch.permissionOverwrites.cache.get(role.id);
      if (ow && DENY.every((k) => ow.deny.has(P[k]))) continue;
      await ch.permissionOverwrites.edit(role, DENY_OBJ, { reason: 'Muted role setup' }).then(() => n++).catch(() => {});
    }
    return n;
  }
  async function ensureMutedRole(g) {
    const d = G(g.id);
    let role = (d.mutedRole && g.roles.cache.get(d.mutedRole)) || g.roles.cache.find((r) => r.name === 'Muted');
    if (!role) role = await g.roles.create({ name: 'Muted', color: 0x6b7280, permissions: [], reason: 'Mute system' });
    if (d.mutedRole !== role.id) { d.mutedRole = role.id; save(); }
    await syncChannels(g, role);
    return role;
  }
  client.on(Events.ChannelCreate, async (ch) => {
    try {
      const rid = db[ch.guild?.id]?.mutedRole, role = rid && ch.guild.roles.cache.get(rid);
      if (role && ch.permissionOverwrites && !ch.isThread?.()) await ch.permissionOverwrites.edit(role, DENY_OBJ, { reason: 'Muted role setup' });
    } catch { /* ignore */ }
  });

  /* ───────────── تنفيذ الفك (يدوي أو بانتهاء المدة) ───────────── */
  async function doUnmute(g, uid, why) {
    const d = G(g.id), rid = d.mutedRole;
    delete d.mutes[uid]; save();
    const mem = await g.members.fetch(uid).catch(() => null);
    if (mem && rid && mem.roles.cache.has(rid)) await mem.roles.remove(rid, why).catch(() => {});
    return !!mem;
  }
  async function doUvmute(g, uid) {
    const d = G(g.id);
    delete d.vmutes[uid]; save();
    const mem = await g.members.fetch(uid).catch(() => null);
    if (mem?.voice?.channelId && mem.voice.serverMute) await mem.voice.setMute(false, 'vmute ended').catch(() => {});
  }
  let sweeping = false;
  async function sweep() {
    if (sweeping) return;
    sweeping = true;
    try {
      for (const [gid, d] of Object.entries(db)) {
        const g = client.guilds.cache.get(gid);
        if (!g) continue;
        for (const [uid, m] of Object.entries(d.mutes || {})) if (m.until && m.until <= Date.now()) await doUnmute(g, uid, 'Mute expired').catch((e) => log('mod-sweep', e.message));
        for (const [uid, m] of Object.entries(d.vmutes || {})) if (m.until && m.until <= Date.now()) await doUvmute(g, uid).catch((e) => log('mod-sweep', e.message));
      }
    } finally { sweeping = false; }
  }
  const timer = setInterval(sweep, 20000);
  timer.unref?.();
  client.once(Events.ClientReady, () => { sweep().catch(() => {}); });

  /* الميوت الكتابي يبقى لين تنتهي مدته: يرجع بعد الخروج والدخول أو لو انسحبت الرتبة يدوياً */
  const muteActive = (gid, uid) => { const r = db[gid]?.mutes?.[uid]; return !!r && (!r.until || r.until > Date.now()); };
  async function keepMute(g, uid) {
    try {
      if (!muteActive(g.id, uid)) return;
      const m = g.members.cache.get(uid) || await g.members.fetch(uid).catch(() => null);
      if (!m) return;
      const role = g.roles.cache.get(db[g.id].mutedRole) || await ensureMutedRole(g);
      if (!m.roles.cache.has(role.id)) await actorctx.system(() => m.roles.add(role, 'mute still active'));
    } catch (e) { log('mute-keep', e.message); }
  }
  client.on(Events.GuildMemberAdd, (m) => { keepMute(m.guild, m.id); setTimeout(() => keepMute(m.guild, m.id), 8000).unref?.(); });
  client.on(Events.GuildMemberUpdate, (o, n) => { if (muteActive(n.guild.id, n.id)) setTimeout(() => keepMute(n.guild, n.id), 4000).unref?.(); });
  const keepMutes = (all) => { for (const [gid, d] of Object.entries(db)) { const g = client.guilds.cache.get(gid); if (g) for (const uid of Object.keys(d.mutes || {})) if (all || g.members.cache.has(uid)) keepMute(g, uid); } };
  setInterval(() => keepMutes(false), 60000).unref?.();
  client.once(Events.ClientReady, () => keepMutes(true));

  // الميوت الصوتي: يُطبَّق عند الدخول لروم صوتي لو كان العضو مسجّل عليه vmute
  client.on(Events.VoiceStateUpdate, async (oldS, newS) => {
    try {
      if (!newS.channelId || newS.member?.user?.bot) return;
      const r = db[newS.guild.id]?.vmutes?.[newS.id];
      if (r && (!r.until || r.until > Date.now()) && !newS.serverMute) await newS.setMute(true, 'vmute active');
    } catch { /* ignore */ }
  });

  /* ═════════════ تعريف الأوامر ═════════════ */
  Object.assign(DEFS, {
    mute: { cat: 'punish', icon: 'noentry', title: 'ميوت كتابي', punish: true, desc: 'يسوي رتبة Muted (أول مرة) ويمنعها من الكتابة بكل الرومات، ويعطيها للعضو. بمدة أو نهائي. الأسباب الجاهزة من لوحة !cmd.', usage: '!mute <@عضو> [رقم السبب | سبب] [مدة: 10m 2h 1d 1w 1mo perm]', perm: P.ModerateMembers, permName: 'Timeout Members', cd: 0 },
    unmute: { cat: 'punish', icon: 'check', title: 'فك الميوت الكتابي', desc: 'يشيل رتبة Muted من العضو.', usage: '!unmute <@عضو>', perm: P.ModerateMembers, permName: 'Timeout Members', cd: 0 },
    vmute: { cat: 'voice', icon: 'eye', title: 'ميوت صوتي', punish: true, desc: 'يمنع العضو من الكلام بالرومات الصوتية (ميوت سيرفر). إذا مو بفويس يتطبق أول ما يدخل. بمدة أو نهائي.', usage: '!vmute <@عضو> [رقم السبب | سبب] [مدة]', perm: P.MuteMembers, permName: 'Mute Members', cd: 0 },
    uvmute: { cat: 'voice', icon: 'check', title: 'فك الميوت الصوتي', alt: ['!unvmute'], desc: 'يفك الميوت الصوتي عن العضو.', usage: '!uvmute <@عضو>', perm: P.MuteMembers, permName: 'Mute Members', cd: 0 },
    warn: { cat: 'punish', icon: 'warn', title: 'تحذير', punish: true, desc: 'يعطي العضو تحذير ويحفظه بالسجل، ويرسل له رسالة خاصة (إذا خاصه مفتوح).', usage: '!warn <@عضو> [رقم السبب | سبب]', perm: P.ModerateMembers, permName: 'Timeout Members', cd: 0 },
    ban: { cat: 'punish', icon: 'noentry', title: 'باند', punish: true, desc: 'يحظر العضو من السيرفر (حتى لو مو موجود بالسيرفر بالآيدي) ويرسل له رسالة خاصة قبلها إن أمكن. الأسباب الجاهزة من لوحة !cmd.', usage: '!ban <@عضو | آيدي> [رقم السبب | سبب]', perm: P.BanMembers, permName: 'Ban Members', cd: 0 },
    unban: { cat: 'punish', icon: 'check', title: 'فك الباند', desc: 'يفك الحظر عن شخص (بالآيدي أو المنشن).', usage: '!unban <آيدي | @> [سبب]', perm: P.BanMembers, permName: 'Ban Members', cd: 0 },
    kick: { cat: 'punish', icon: 'noentry', title: 'طرد', punish: true, desc: 'يطرد العضو من السيرفر (يقدر يرجع بدعوة) ويرسل له رسالة خاصة قبلها إن أمكن. الأسباب الجاهزة من لوحة !cmd.', usage: '!kick <@عضو> [رقم السبب | سبب]', perm: P.KickMembers, permName: 'Kick Members', cd: 0 },
    arole: { cat: 'roles', icon: 'plus', title: 'إعطاء رتبة', desc: 'يعطي العضو رتبة أو أكثر (منشن/آيدي/اسم، وافصل الأسماء بفاصلة). الرتب اللي عنده تتخطى.', usage: '!arole <@عضو> <@رتبة | آيدي | اسم> [رتب أخرى...]', perm: P.ManageRoles, permName: 'Manage Roles', cd: 0 },
    rrole: { cat: 'roles', icon: 'minus', title: 'سحب رتبة', desc: 'يسحب من العضو رتبة أو أكثر. الرتب اللي ما عنده تتخطى.', usage: '!rrole <@عضو> <@رتبة | آيدي | اسم> [رتب أخرى...]', perm: P.ManageRoles, permName: 'Manage Roles', cd: 0 },
    roletoggle: { cat: 'roles', icon: 'tag', title: 'تبديل رتب', alt: ['!rt'], desc: 'يعطي العضو الرتبة إذا ما عنده، ويسحبها إذا عنده (يدعم أكثر من رتبة بنفس الأمر).', usage: '!roletoggle <@عضو> <@رتبة | آيدي | اسم> [رتب أخرى...]', perm: P.ManageRoles, permName: 'Manage Roles', cd: 0 },
    rcreate: { cat: 'roles', icon: 'tag', title: 'إنشاء رتبة خاصة', desc: 'يصنع رتبة خاصة للعضو (رتبة وحدة لكل عضو) ويعطيها له، يعدّلها بعدها من !myrole. مقفول: فقط اللي ينضافون بـ !radmins add @عضو (والموثوقين/المالك) يقدرون يستعملونه. من عنده Manage Roles يقدر يسوي رتبة لعضو ثاني.', usage: '!rcreate [الاسم] [اللون]  •  !rcreate @عضو [الاسم] [اللون]', perm: null, radminOnly: true, cd: 30 },
    lcreate: { cat: 'roles', icon: 'rolelog', title: 'روم لوق الرتب الخاصة', desc: 'يعيّن الروم اللي يوصله لوق احترافي (إمبد) كل ما انعملت رتبة خاصة بـ !rcreate: من أنشأها • لمن • الرتبة • الوقت. نفس الأمر مع off يلغي اللوق.', usage: '!lcreate #روم  •  !lcreate off  •  !lcreate (يعرض الحالي)', perm: P.ManageChannels, permName: 'Manage Channels', cd: 3 },
    greet: { cat: 'chat', icon: 'wave', title: 'ترحيب المنشن', desc: 'لما يدخل عضو جديد، البوت يمنشنه بالرومات اللي تختارها (لين 5 رومات) وبعد الوقت اللي تحدده (من 5 لين 30 ثانية) يحذف الرسالة. فيه تفعيل وتعطيل.', usage: '!greet  •  !greet on  •  !greet off  •  !greet time <5-30>', perm: P.ManageGuild, permName: 'Manage Server', cd: 3 },
    myrole: { cat: 'roles', icon: 'gear', title: 'رتبتي الخاصة', desc: 'لوحة تحكم رتبتك الخاصة: الاسم • اللون • الأيقونة (تحتاج بوست مستوى 2) • إعطاء الرتبة لأعضاء أو سحبها منهم • حذف الرتبة.', usage: '!myrole', perm: null, cd: 5 },
    setnick: { cat: 'staff', icon: 'pencil', title: 'تغيير الاسم', alt: ['!nick'], desc: 'يغيّر اسم العضو (النك نيم) بالسيرفر. اكتب reset لإرجاع الاسم الأصلي.', usage: '!setnick <@عضو> <الاسم الجديد | reset>', perm: P.ManageNicknames, permName: 'Manage Nicknames', cd: 0 },
    trust: { cat: 'staff', icon: 'crown', title: 'إعطاء ثقة', trustOnly: true, desc: 'يعطي العضو ثقة: يُعفى من كل حمايات البوت، ويفتح لوحتي !admin و !cmd ويعدّل الأوامر، ومحمي من أوامر العقوبات. فقط صاحب السيرفر أو الموثوقين يقدرون يستعملونه.', usage: '!trust <@عضو | آيدي>', perm: null, cd: 0 },
    untrust: { cat: 'staff', icon: 'crown', title: 'سحب الثقة', trustOnly: true, desc: 'يسحب الثقة من عضو. صاحب السيرفر ما ينسحب منه شي (موثوق دائماً).', usage: '!untrust <@عضو | آيدي>', perm: null, cd: 0 },
    radmins: { cat: 'staff', icon: 'crown', title: 'مسموحين الرتب الخاصة', trustOnly: true, desc: 'يدير قائمة اللي يقدرون يستعملون !rcreate (إنشاء رتبة خاصة). فقط صاحب السيرفر أو الموثوقين يقدرون يستعملونه.', usage: '!radmins add @عضو  •  !radmins remove @عضو  •  !radmins list', perm: null, cd: 0 },
    trustlist: { cat: 'staff', icon: 'crown', title: 'قائمة الموثوقين', trustOnly: true, desc: 'يعرض كل الموثوقين بالسيرفر ومن أعطاهم الثقة.', usage: '!trustlist', perm: null, cd: 3 },
    clwarn: { cat: 'punish', icon: 'trash', title: 'حذف تحذير', desc: 'يحذف تحذير من العضو: برقمه من !warnings، أو all لكل التحذيرات. بدون رقم يحذف آخر تحذير.', usage: '!clwarn <@عضو> [رقم | all]', perm: P.ModerateMembers, permName: 'Timeout Members', cd: 0 },
    warnings: { cat: 'punish', icon: 'scroll', title: 'عرض التحذيرات', alt: ['!warings'], desc: 'يعرض تحذيرات عضو (أو تحذيراتك إذا ما حددت أحد).', usage: '!warnings [@عضو]', perm: P.ModerateMembers, permName: 'Timeout Members', cd: 3 },
  });

  /* ── mute ── */
  RUN.mute = async (msg, args) => {
    const t = await prep(msg, args, true, true);
    if (!t) return;
    const r = await readReason(msg, 'mute', t.rest, true);
    if (!r) return;
    const g = msg.guild;
    let role;
    try { role = await ensureMutedRole(g); } catch { return void (await failR(msg, ':ic-cross: ما قدرت أجهز رتبة Muted — يحتاج البوت Manage Roles + Manage Channels.')); }
    if (role.position >= g.members.me.roles.highest.position) return void (await failR(msg, ':ic-cross: رتبة Muted أعلى من رتبة البوت — حرّك رتبة البوت فوقها.'));
    try { await t.member.roles.add(role, auditReason(msg, r.reason)); } catch { return void (await failR(msg, ':ic-cross: فشل إعطاء الرتبة — تحقق من صلاحيات ورتبة البوت.')); }
    const u = r.dur ? Date.now() + r.dur : 0;
    G(g.id).mutes[t.user.id] = { until: u, reason: r.reason, by: msg.author.id, t: Date.now() }; save();
    hist.record(g.id, t.user.id, 'mute', msg.author.id, r.reason, r.dur);
    await say(msg, 'mute', payload(card({
      color: COLOR.warn, title: ':ic-noentry: ميوت كتابي', head: `<@${t.user.id}>`, thumb: t.user.displayAvatarURL({ extension: 'png', size: 128 }),
      lines: [`:ic-scroll: **السبب:** ${r.reason}`, `:ic-hourglass: **المدة:** ${human(r.dur)}`, `:ic-calendar: **ينتهي:** ${until(u)}`, `:ic-user: **بواسطة:** <@${msg.author.id}>`],
    })));
  };
  RUN.unmute = async (msg, args) => {
    const t = await pickTarget(msg, args, false);
    if (t.err) return void (await failR(msg, t.err));
    const g = msg.guild, d = G(g.id), mem = t.member;
    const has = d.mutes[t.user.id] || (mem && d.mutedRole && mem.roles.cache.has(d.mutedRole));
    if (!has) return void (await failR(msg, ':ic-warn: العضو مو ميوت.'));
    await doUnmute(g, t.user.id, auditReason(msg, 'unmute'));
    await say(msg, 'unmute', payload(card({ color: COLOR.ok, title: ':ic-check: تم فك الميوت', head: `<@${t.user.id}>`, lines: [`:ic-user: **بواسطة:** <@${msg.author.id}>`] })));
  };

  /* ── vmute ── */
  RUN.vmute = async (msg, args) => {
    const t = await prep(msg, args, true, false);
    if (!t) return;
    const r = await readReason(msg, 'vmute', t.rest, true);
    if (!r) return;
    const g = msg.guild, u = r.dur ? Date.now() + r.dur : 0, v = t.member.voice;
    let applied = false;
    if (v?.channelId) {
      try { await v.setMute(true, auditReason(msg, r.reason)); applied = true; } catch { return void (await failR(msg, ':ic-cross: فشل — يحتاج البوت صلاحية Mute Members.')); }
    }
    G(g.id).vmutes[t.user.id] = { until: u, reason: r.reason, by: msg.author.id, t: Date.now() }; save();
    hist.record(g.id, t.user.id, 'vmute', msg.author.id, r.reason, r.dur);
    await say(msg, 'vmute', payload(card({
      color: COLOR.warn, title: ':ic-eye: ميوت صوتي', head: `<@${t.user.id}>`, thumb: t.user.displayAvatarURL({ extension: 'png', size: 128 }),
      lines: [`:ic-scroll: **السبب:** ${r.reason}`, `:ic-hourglass: **المدة:** ${human(r.dur)}`, `:ic-calendar: **ينتهي:** ${until(u)}`,
        applied ? ':ic-check: تم تطبيقه الآن.' : ':ic-warn: العضو مو بفويس — يتطبق أول ما يدخل.', `:ic-user: **بواسطة:** <@${msg.author.id}>`],
    })));
  };
  RUN.uvmute = async (msg, args) => {
    const t = await pickTarget(msg, args, false);
    if (t.err) return void (await failR(msg, t.err));
    const g = msg.guild;
    if (!G(g.id).vmutes[t.user.id] && !t.member?.voice?.serverMute) return void (await failR(msg, ':ic-warn: العضو ما عليه ميوت صوتي.'));
    await doUvmute(g, t.user.id);
    await say(msg, 'uvmute', payload(card({ color: COLOR.ok, title: ':ic-check: تم فك الميوت الصوتي', head: `<@${t.user.id}>`, lines: [`:ic-user: **بواسطة:** <@${msg.author.id}>`] })));
  };

  /* ── ban / unban / kick ── */
  const dmTry = (user, text) => user.send({ content: text }).then(() => true).catch(() => false);
  RUN.ban = async (msg, args) => {
    const t = await prep(msg, args, false, false);
    if (!t) return;
    if (t.member && !t.member.bannable) return void (await failR(msg, ':ic-cross: ما أقدر أبند هذا العضو (رتبة البوت أقل منه أو ناقص صلاحية Ban Members).'));
    const r = await readReason(msg, 'ban', t.rest, false);
    if (!r) return;
    const g = msg.guild;
    if (await g.bans.fetch(t.user.id).catch(() => null)) return void (await failR(msg, ':ic-warn: العضو مبند من قبل.'));
    const dm = t.member ? await dmTry(t.user, `:ic-hammer: تم حظرك من **${g.name}**\n**السبب:** ${r.reason}`) : false;
    try { await g.members.ban(t.user.id, { reason: auditReason(msg, r.reason) }); }
    catch { return void (await failR(msg, ':ic-cross: فشل الباند — تحقق من صلاحيات ورتبة البوت.')); }
    hist.record(g.id, t.user.id, 'ban', msg.author.id, r.reason, 0);
    await say(msg, 'ban', payload(card({
      color: COLOR.bad, title: ':ic-noentry: تم الباند', head: `<@${t.user.id}> • \`${t.user.id}\``, thumb: t.user.displayAvatarURL({ extension: 'png', size: 128 }),
      lines: [`:ic-scroll: **السبب:** ${r.reason}`, `:ic-user: **بواسطة:** <@${msg.author.id}>`, t.member ? (dm ? ':ic-check: وصلته رسالة خاصة.' : ':ic-noentry: خاصه مغلق (ما وصلته رسالة).') : ':ic-warn: العضو خارج السيرفر (باند بالآيدي).'],
    })));
  };
  RUN.unban = async (msg, args) => {
    const t = await pickTarget(msg, args, false);
    if (t.err) return void (await failR(msg, t.err));
    const g = msg.guild;
    if (!(await g.bans.fetch(t.user.id).catch(() => null))) return void (await failR(msg, ':ic-warn: هذا الشخص مو مبند.'));
    const reason = t.rest.join(' ').trim().slice(0, 300) || 'بدون سبب';
    try { await g.members.unban(t.user.id, auditReason(msg, reason)); }
    catch { return void (await failR(msg, ':ic-cross: فشل فك الباند — يحتاج البوت صلاحية Ban Members.')); }
    await say(msg, 'unban', payload(card({
      color: COLOR.ok, title: ':ic-check: تم فك الباند', head: `<@${t.user.id}> • \`${t.user.id}\``, thumb: t.user.displayAvatarURL({ extension: 'png', size: 128 }),
      lines: [`:ic-scroll: **السبب:** ${reason}`, `:ic-user: **بواسطة:** <@${msg.author.id}>`],
    })));
  };
  RUN.kick = async (msg, args) => {
    const t = await prep(msg, args, true, false);
    if (!t) return;
    if (!t.member.kickable) return void (await failR(msg, ':ic-cross: ما أقدر أطرد هذا العضو (رتبة البوت أقل منه أو ناقص صلاحية Kick Members).'));
    const r = await readReason(msg, 'kick', t.rest, false);
    if (!r) return;
    const g = msg.guild;
    const dm = await dmTry(t.user, `:ic-kick: تم طردك من **${g.name}**\n**السبب:** ${r.reason}`);
    try { await t.member.kick(auditReason(msg, r.reason)); }
    catch { return void (await failR(msg, ':ic-cross: فشل الطرد — تحقق من صلاحيات ورتبة البوت.')); }
    hist.record(g.id, t.user.id, 'kick', msg.author.id, r.reason, 0);
    await say(msg, 'kick', payload(card({
      color: COLOR.warn, title: ':ic-noentry: تم الطرد', head: `<@${t.user.id}> • \`${t.user.id}\``, thumb: t.user.displayAvatarURL({ extension: 'png', size: 128 }),
      lines: [`:ic-scroll: **السبب:** ${r.reason}`, `:ic-user: **بواسطة:** <@${msg.author.id}>`, dm ? ':ic-check: وصلته رسالة خاصة.' : ':ic-noentry: خاصه مغلق (ما وصلته رسالة).'],
    })));
  };

  /* ── roletoggle / setnick (يسمح بتطبيقها على النفس) ── */
  async function prepSelfOk(msg, args) {
    const t = await pickTarget(msg, args, true);
    if (t.err) { await failR(msg, t.err); return null; }
    if (t.user.id === msg.author.id) {
      if (!t.member.manageable) { await failR(msg, ':ic-cross: رتبة البوت أقل من رتبتك (أو أنت مالك السيرفر) — ما أقدر أعدّل عليك.'); return null; }
      return t;
    }
    const e = guard(msg, t, true);
    if (e) { await failR(msg, e); return null; }
    return t;
  }
  function parseRoles(g, toks) {
    const found = new Map(), unknown = [], names = [];
    for (const tk of toks) {
      const m = /^<@&(\d{17,20})>$/.exec(tk) || /^(\d{17,20})$/.exec(tk);
      if (m) { const r = g.roles.cache.get(m[1]); if (r) found.set(r.id, r); else unknown.push(tk); } else names.push(tk);
    }
    for (const part of names.join(' ').split(/[,،\n]/).map((x) => x.trim()).filter(Boolean)) {
      const low = part.toLowerCase();
      const r = g.roles.cache.find((x) => x.name.toLowerCase() === low) || g.roles.cache.find((x) => x.name.toLowerCase().includes(low));
      if (r) found.set(r.id, r); else unknown.push(part);
    }
    return { roles: [...found.values()].slice(0, 10), unknown };
  }
  const ROLE_MODES = {
    add: { title: ':ic-plus: إعطاء رتبة', color: () => COLOR.ok }, remove: { title: ':ic-minus: سحب رتبة', color: () => COLOR.warn }, toggle: { title: ':ic-tag: تبديل الرتب', color: () => COLOR.ok },
  };
  async function roleOp(msg, args, mode, key) {
    const t = await prepSelfOk(msg, args);
    if (!t) return;
    const g = msg.guild, { roles, unknown } = parseRoles(g, t.rest);
    if (!roles.length) return void (await failR(msg, `:ic-warn: حدد رتبة (منشن / آيدي / اسم).\n**الاستخدام:** \`${DEFS[key].usage}\`${unknown.length ? `\n-# ما لقيت: ${unknown.slice(0, 5).map((x) => `\`${x}\``).join(' ')}` : ''}`));
    const add = [], remove = [], skip = [];
    const botTop = g.members.me.roles.highest.position, myTop = msg.member.roles.highest.position;
    for (const r of roles) {
      const has = t.member.roles.cache.has(r.id);
      if (r.id === g.id) skip.push(`${r.name} — رتبة everyone`);
      else if (r.managed) skip.push(`<@&${r.id}> — رتبة بوت/نظام`);
      else if (r.position >= botTop) skip.push(`<@&${r.id}> — أعلى من رتبة البوت`);
      else if (msg.author.id !== g.ownerId && r.position >= myTop) skip.push(`<@&${r.id}> — أعلى من رتبتك أو تساويها`);
      else if (mode === 'add') (has ? skip.push(`<@&${r.id}> — عنده الرتبة من قبل`) : add.push(r));
      else if (mode === 'remove') (has ? remove.push(r) : skip.push(`<@&${r.id}> — ما عنده الرتبة`));
      else (has ? remove : add).push(r);
    }
    const why = auditReason(msg, key);
    try {
      if (add.length) await t.member.roles.add(add, why);
      if (remove.length) await t.member.roles.remove(remove, why);
    } catch { return void (await failR(msg, ':ic-cross: فشل تعديل الرتب — تحقق من صلاحيات ورتبة البوت.')); }
    if (!add.length && !remove.length) return void (await failR(msg, `:ic-cross: ما قدرت أطبق أي رتبة:\n${skip.join('\n')}`));
    if (add.length) await okR(msg);       // إعطاء رتبة → صح أخضر
    if (remove.length) await yelR(msg);   // سحب رتبة → صح أصفر
    await say(msg, key, payload(card({
      color: ROLE_MODES[mode].color(), title: ROLE_MODES[mode].title, head: `<@${t.user.id}>`, thumb: t.user.displayAvatarURL({ extension: 'png', size: 128 }),
      lines: [
        ...(add.length ? [`:ic-plus: **أُعطي:** ${add.map((r) => `<@&${r.id}>`).join(' ')}`] : []),
        ...(remove.length ? [`:ic-minus: **سُحب:** ${remove.map((r) => `<@&${r.id}>`).join(' ')}`] : []),
        ...(skip.length ? [`:ic-warn: **تم تخطي:**`, ...skip.map((x) => `-# ${x}`)] : []),
        ...(unknown.length ? [`-# ما لقيت: ${unknown.slice(0, 5).map((x) => `\`${x}\``).join(' ')}`] : []),
        `:ic-user: **بواسطة:** <@${msg.author.id}>`,
      ],
    })));
  }
  RUN.arole = (msg, args) => roleOp(msg, args, 'add', 'arole');
  RUN.rrole = (msg, args) => roleOp(msg, args, 'remove', 'rrole');
  RUN.roletoggle = (msg, args) => roleOp(msg, args, 'toggle', 'roletoggle');

  RUN.setnick = async (msg, args) => {
    const t = await prepSelfOk(msg, args);
    if (!t) return;
    const txt = t.rest.join(' ').trim(), reset = /^(reset|ريست|مسح|حذف)$/i.test(txt);
    if (!txt) return void (await failR(msg, `:ic-warn: اكتب الاسم الجديد أو \`reset\`.\n**الاستخدام:** \`${DEFS.setnick.usage}\``));
    if (!reset && txt.length > 32) return void (await failR(msg, ':ic-warn: الاسم أطول من 32 حرف (حد ديسكورد).'));
    const old = t.member.displayName, nick = reset ? null : txt;
    try { await t.member.setNickname(nick, auditReason(msg, 'setnick')); }
    catch { return void (await failR(msg, ':ic-cross: فشل تغيير الاسم — تحقق من صلاحية Manage Nicknames ورتبة البوت.')); }
    await say(msg, 'setnick', payload(card({
      color: COLOR.ok, title: ':ic-pencil: تم تغيير الاسم', head: `<@${t.user.id}>`, thumb: t.user.displayAvatarURL({ extension: 'png', size: 128 }),
      lines: [`:ic-minus: **قبل:** ${old}`, `:ic-plus: **بعد:** ${reset ? `${t.user.globalName || t.user.username} (الأصلي)` : nick}`, `:ic-user: **بواسطة:** <@${msg.author.id}>`],
    })));
  };

  /* ── trust / untrust / trustlist ── */
  RUN.trust = async (msg, args) => {
    const t = await pickTarget(msg, args, true);
    if (t.err) return void (await failR(msg, t.err));
    const g = msg.guild;
    if (t.user.id === g.ownerId) return void (await failR(msg, ':ic-warn: مالك السيرفر موثوق دائماً.'));
    if (trust.has(g, t.user.id)) return void (await failR(msg, `:ic-warn: ${t.user.bot ? 'البوت' : 'العضو'} موثوق من قبل.`));
    trust.add(g, t.user.id, msg.author.id);
    await say(msg, 'trust', payload(card({
      color: COLOR.ok, title: ':ic-crown: تم إعطاء الثقة', head: `<@${t.user.id}>`, thumb: t.user.displayAvatarURL({ extension: 'png', size: 128 }),
      lines: [':ic-check: معفى من حمايات البوت • يفتح لوحتي `!admin` و `!cmd` • محمي من العقوبات', `:ic-user: **بواسطة:** <@${msg.author.id}>`],
    })));
  };
  RUN.untrust = async (msg, args) => {
    const t = await pickTarget(msg, args, false);
    if (t.err) return void (await failR(msg, t.err));
    const g = msg.guild;
    if (t.user.id === g.ownerId) return void (await failR(msg, ':ic-cross: ما تقدر تسحب الثقة من مالك السيرفر.'));
    if (!trust.remove(g, t.user.id)) return void (await failR(msg, ':ic-warn: العضو مو موثوق.'));
    await say(msg, 'untrust', payload(card({
      color: COLOR.warn, title: ':ic-crown: تم سحب الثقة', head: `<@${t.user.id}>`, thumb: t.user.displayAvatarURL({ extension: 'png', size: 128 }),
      lines: [`:ic-user: **بواسطة:** <@${msg.author.id}>`],
    })));
  };
  /* ── radmins add | remove | list ── */
  RUN.radmins = async (msg, args) => {
    const g = msg.guild, sub = String(args[0] || '').toLowerCase();
    if (sub === 'list' || sub === 'ls' || sub === 'قائمة') {
      const list = radmins.list(g).sort((x, y) => x.t - y.t);
      const lines = list.length ? list.slice(0, 25).map((x) => `:ic-user: <@${x.id}> — بواسطة <@${x.by}> ${ts(x.t, 'R')}`) : ['لا أحد بعد — أضف عضو بـ `!radmins add @عضو`'];
      if (list.length > 25) lines.push(`-# +${list.length - 25} آخرين`);
      return void (await say(msg, 'radmins', payload(card({ color: COLOR.main, title: ':ic-tag: مسموحين !rcreate', head: `-# العدد: \`${list.length}\` (مع الموثوقين والمالك دائماً)`, lines }))));
    }
    if (sub !== 'add' && sub !== 'remove' && sub !== 'rem' && sub !== 'إضافة' && sub !== 'حذف') return void (await failR(msg, ':ic-warn: الاستخدام: `!radmins add @عضو` • `!radmins remove @عضو` • `!radmins list`'));
    const t = await pickTarget(msg, args.slice(1), false);
    if (t.err) return void (await failR(msg, t.err));
    const adding = sub === 'add' || sub === 'إضافة';
    if (adding) {
      if (t.user.bot) return void (await failR(msg, ':ic-cross: ما ينضاف بوت.'));
      if (radmins.has(g, t.user.id)) return void (await failR(msg, ':ic-warn: العضو مضاف من قبل.'));
      radmins.add(g, t.user.id, msg.author.id);
    } else if (!radmins.remove(g, t.user.id)) return void (await failR(msg, ':ic-warn: العضو مو بالقائمة.'));
    await say(msg, 'radmins', payload(card({
      color: adding ? COLOR.ok : COLOR.warn, title: adding ? ':ic-check: تمت الإضافة لـ radmins' : ':ic-minus: تم الحذف من radmins', head: `<@${t.user.id}>`, thumb: t.user.displayAvatarURL({ extension: 'png', size: 128 }),
      lines: [adding ? ':ic-tag: يقدر يستعمل `!rcreate` الحين' : ':ic-noentry: ما يقدر يسوي رتب بـ `!rcreate` بعد الحين (رتبته الحالية تبقى)', `:ic-user: **بواسطة:** <@${msg.author.id}>`],
    })));
  };
  RUN.trustlist = async (msg) => {
    const g = msg.guild, list = trust.list(g).sort((a, b) => a.t - b.t);
    const lines = [`:ic-crown: <@${g.ownerId}> — **مالك السيرفر**`, ...list.slice(0, 25).map((x) => `:ic-user: <@${x.id}> — بواسطة <@${x.by}> ${ts(x.t, 'R')}`)];
    if (list.length > 25) lines.push(`-# +${list.length - 25} آخرين`);
    await say(msg, 'trustlist', payload(card({ color: COLOR.main, title: ':ic-crown: الموثوقين', head: `-# العدد: \`${list.length + 1}\` (مع المالك)`, lines })));
  };

  /* ═════════ الرتب الخاصة: !rcreate • !myrole ═════════ */
  const PR_FILE = path.join(DATA_DIR, 'myroles.json');
  let pr = {};
  try { pr = JSON.parse(fs.readFileSync(PR_FILE, 'utf8')); } catch { pr = {}; }
  const prSave = () => saveLater('myroles', PR_FILE, () => pr, 800);
  const PR_MAX_SHARED = 25;
  const COLOR_NAMES = {
    red: 'e74c3c', 'أحمر': 'e74c3c', blue: '3498db', 'أزرق': '3498db', green: '2ecc71', 'أخضر': '2ecc71', yellow: 'f1c40f', 'أصفر': 'f1c40f', purple: '9b59b6', 'بنفسجي': '9b59b6',
    pink: 'ff7eb9', 'وردي': 'ff7eb9', orange: 'e67e22', 'برتقالي': 'e67e22', black: '010101', 'أسود': '010101', white: 'ffffff', 'أبيض': 'ffffff', gray: '95a5a6', 'رمادي': '95a5a6',
    cyan: '1abc9c', 'سماوي': '1abc9c', gold: 'e8c47a', 'ذهبي': 'e8c47a', brown: '8d5a3b', 'بني': '8d5a3b',
  };
  function parseColor(str) {                       // → رقم اللون • 0 = بدون لون • null = غير صالح
    const v = String(str || '').trim().toLowerCase();
    if (/^(default|reset|none|حذف|بدون)$/.test(v)) return 0;
    let h = COLOR_NAMES[v] || v.replace(/^#|^0x/, '');
    if (/^[0-9a-f]{3}$/.test(h)) h = h.split('').map((x) => x + x).join('');
    return /^[0-9a-f]{6}$/.test(h) ? (parseInt(h, 16) || 0x010101) : null;
  }
  const hexOf = (n) => (n ? `#${n.toString(16).padStart(6, '0')}` : 'بدون لون');
  const cleanRoleName = (x) => String(x || '').replace(/[@\u0000-\u001f​-‏‪-‮]/g, '').replace(/\s+/g, ' ').trim().slice(0, 100);
  const nameTaken = (g, name, exceptId) => g.roles.cache.some((r) => r.id !== exceptId && r.name.toLowerCase() === name.toLowerCase());
  function myRoleOf(g, uid) {
    const rec = pr[g.id]?.[uid];
    if (!rec) return null;
    const role = g.roles.cache.get(rec.role);
    if (!role) { delete pr[g.id][uid]; prSave(); return null; }
    return { rec, role };
  }
  client.on(Events.GuildMemberRemove, async (m) => {          // العضو طلع ← تنحذف رتبته الخاصة
    try {
      const rec = pr[m.guild.id]?.[m.id];
      if (!rec) return;
      await m.guild.roles.cache.get(rec.role)?.delete('personal role: owner left').catch(() => {});
      delete pr[m.guild.id][m.id]; prSave();
    } catch (e) { log('myrole-leave', e.message); }
  });
  client.on(Events.GuildRoleDelete, (r) => {                  // انحذفت الرتبة يدوياً ← ننظف السجل
    const d = pr[r.guild.id]; if (!d) return;
    for (const [uid, rec] of Object.entries(d)) if (rec.role === r.id) { delete d[uid]; prSave(); }
  });

  /* ── لوق إنشاء الرتب الخاصة: !lcreate  •  البيانات: data/rlog.json ── */
  const RL_FILE = path.join(DATA_DIR, 'rlog.json');
  let rlDb = {};
  try { rlDb = JSON.parse(fs.readFileSync(RL_FILE, 'utf8')); } catch { rlDb = {}; }
  const rlSave = () => saveLater('rlog', RL_FILE, () => rlDb, 500);
  async function sendRoleLog(g, { by, to, role }) {
    try {
      const chId = rlDb[g.id]; if (!chId) return;
      const ch = g.channels.cache.get(chId) || await g.channels.fetch(chId).catch(() => null);
      if (!ch?.isTextBased?.() || !ch.permissionsFor(g.members.me)?.has([P.ViewChannel, P.SendMessages])) return;
      const T = (x) => new TextDisplayBuilder().setContent(x);
      const box = new ContainerBuilder().setAccentColor(role.color || 0xb03896)
        .addTextDisplayComponents(T('# :ic-rolelog: رتبة خاصة جديدة'))
        .addSeparatorComponents(new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small))
        .addTextDisplayComponents(T([
          `**تم الإنشاء بواسطة** | <@${by.id}> \`${by.id}\``,
          `**إلى** | <@${to.id}> \`${to.id}\``,
          `**الرتبة** | <@&${role.id}> \`${role.name}\``,
          `**الوقت** | ${ts(Date.now())} • ${ts(Date.now(), 'R')}`,
        ].join('\n')))
        .addSeparatorComponents(new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small))
        .addTextDisplayComponents(T('-# سجل انشاء الرتب الخاصة'));
      await ch.send({ components: [require('../modules/loglang')(box, a.lang?.(g.id) || 'ar')], flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } });
    } catch (e) { log('rlog', e.message); }
  }
  RUN.lcreate = async (msg, args) => {
    const g = msg.guild, cur = rlDb[g.id];
    const a0 = (args[0] || '').toLowerCase();
    if (!args.length) return void (await say(msg, 'lcreate', payload(card({ title: ':ic-rolelog: لوق الرتب الخاصة', head: cur ? `الروم الحالي: <#${cur}>` : 'ما فيه روم معيّن.', lines: ['`!lcreate #روم` للتعيين • `!lcreate off` للإلغاء'] }))));
    if (/^(off|إلغاء|الغاء|حذف|reset|none)$/.test(a0)) {
      delete rlDb[g.id]; rlSave();
      return void (await say(msg, 'lcreate', payload(card({ color: COLOR.off, title: ':ic-rolelog: تم إلغاء لوق الرتب الخاصة', head: 'ما راح ينرسل لوق بعد الحين.' }))));
    }
    const id = /^<#(\d{17,20})>$/.exec(args[0])?.[1] || (/^\d{17,20}$/.test(args[0]) ? args[0] : null);
    const ch = (id && (g.channels.cache.get(id) || await g.channels.fetch(id).catch(() => null))) || (msg.mentions?.channels?.first?.() ?? null);
    if (!ch?.isTextBased?.() || ch.isThread?.() || ch.isVoiceBased?.()) return void (await failR(msg, ':ic-warn: اكتب روم كتابي صالح: `!lcreate #روم`'));
    if (!ch.permissionsFor(g.members.me)?.has([P.ViewChannel, P.SendMessages, P.EmbedLinks])) return void (await failR(msg, ':ic-cross: البوت ما يقدر يرسل بهذا الروم (يحتاج View + Send + Embed Links).'));
    rlDb[g.id] = ch.id; rlSave();
    await say(msg, 'lcreate', payload(card({ color: COLOR.ok, title: ':ic-rolelog: تم تعيين لوق الرتب الخاصة', head: `${ch} ← كل رتبة خاصة تنعمل بـ \`!rcreate\` تتوثّق هنا.`, lines: [`:ic-user: **بواسطة:** <@${msg.author.id}>`] })));
  };

  /* ═════════ ترحيب المنشن: !greet ═════════
   * عضو جديد ← البوت يمنشنه بالرومات المحددة (حد أقصى 5) ← يحذف الرسالة بعد 5–30 ثانية
   * البيانات: data/greet.json  { [guildId]: { on, channels: [], sec } } */
  const GR_FILE = path.join(DATA_DIR, 'greet.json');
  let gr = {};
  try { gr = JSON.parse(fs.readFileSync(GR_FILE, 'utf8')); } catch { gr = {}; }
  const grSave = () => saveLater('greet', GR_FILE, () => gr, 500);
  const GR_MAX_CH = 5, GR_MIN_SEC = 5, GR_MAX_SEC = 30;
  const grOf = (gid) => (gr[gid] ||= { on: false, channels: [], sec: 10 });
  const grClamp = (n) => Math.min(GR_MAX_SEC, Math.max(GR_MIN_SEC, Math.round(Number(n)) || 10));

  client.on(Events.GuildMemberAdd, async (m) => {
    try {
      if (m.user.bot) return;
      const c = gr[m.guild.id];
      if (!c?.on || !c.channels?.length) return;
      const g = m.guild, me = g.members.me, ms = grClamp(c.sec) * 1000;
      for (const id of c.channels.slice(0, GR_MAX_CH)) {
        const ch = g.channels.cache.get(id) || await g.channels.fetch(id).catch(() => null);
        if (!ch?.isTextBased?.() || ch.isThread?.() || !ch.permissionsFor(me)?.has([P.ViewChannel, P.SendMessages])) continue;
        ch.send({ content: `<@${m.id}>`, allowedMentions: { users: [m.id] } })
          .then((sent) => setTimeout(() => sent.delete().catch(() => {}), ms))
          .catch(() => {});
      }
    } catch (e) { log('greet', e.message); }
  });

  function greetPanel(g, note) {
    const c = grOf(g.id);
    const chans = c.channels.filter((id) => g.channels.cache.has(id));
    const sel = new ChannelSelectMenuBuilder().setCustomId('gr:ch').setPlaceholder('اختر الرومات (لين 5)')
      .setChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement).setMinValues(0).setMaxValues(GR_MAX_CH);
    if (chans.length) sel.setDefaultChannels(chans);
    const times = new StringSelectMenuBuilder().setCustomId('gr:sec').setPlaceholder(`مدة الحذف: ${grClamp(c.sec)} ثانية`)
      .addOptions([5, 10, 15, 20, 25, 30].map((n) => ({ label: `${n} ثانية`, value: String(n), default: n === grClamp(c.sec) })));
    const tog = new ButtonBuilder().setCustomId('gr:toggle').setLabel(c.on ? 'تعطيل' : 'تفعيل').setStyle(c.on ? ButtonStyle.Danger : ButtonStyle.Success);
    return payload(card({
      color: c.on ? COLOR.ok : COLOR.off, title: ':ic-wave: ترحيب المنشن', head: note || '-# منشن للعضو الجديد بالرومات المحددة ثم يتحذف تلقائياً',
      lines: [`**الحالة:** ${c.on ? ':ic-check: مفعّل' : ':ic-noentry: معطّل'}`, `**الرومات (${chans.length}/${GR_MAX_CH}):** ${chans.length ? chans.map((id) => `<#${id}>`).join(' ') : 'ما فيه'}`, `**يحذف بعد:** \`${grClamp(c.sec)}\` ثانية`],
      rows: [row(sel), row(times), row(tog)],
      footer: 'ينتهي خلال 5 دقائق',
    }));
  }
  RUN.greet = async (msg, args) => {
    const g = msg.guild, c = grOf(g.id), a0 = (args[0] || '').toLowerCase();
    if (/^(on|تفعيل)$/.test(a0) || /^(off|تعطيل)$/.test(a0)) {
      const on = /^(on|تفعيل)$/.test(a0);
      if (on && !c.channels.length) return void (await failR(msg, ':ic-warn: حدد روم واحد على الأقل من لوحة `!greet` أول.'));
      c.on = on; grSave();
      return void (await say(msg, 'greet', payload(card({ color: on ? COLOR.ok : COLOR.off, title: ':ic-wave: ترحيب المنشن', head: on ? ':ic-check: تم التفعيل.' : ':ic-noentry: تم التعطيل.' }))));
    }
    if (/^(time|وقت|مدة)$/.test(a0)) {
      const n = Number(args[1]);
      if (!Number.isFinite(n) || n < GR_MIN_SEC || n > GR_MAX_SEC) return void (await failR(msg, `:ic-warn: الوقت من ${GR_MIN_SEC} لين ${GR_MAX_SEC} ثانية. مثال: \`!greet time 10\``));
      c.sec = Math.round(n); grSave();
      return void (await say(msg, 'greet', payload(card({ color: COLOR.ok, title: ':ic-wave: ترحيب المنشن', head: `:ic-check: الرسالة تنحذف بعد **${c.sec}** ثانية.` }))));
    }
    const sent = await msg.reply(greetPanel(g)).catch(() => msg.channel.send(greetPanel(g)).catch(() => null));
    if (!sent) return;
    const col = sent.createMessageComponentCollector({ time: 5 * 60 * 1000 });
    col.on('end', () => sent.edit(payload(card({ color: COLOR.off, title: ':ic-wave: ترحيب المنشن', head: ':ic-hourglass: انتهت اللوحة — اكتب `!greet` من جديد.' }))).catch(() => {}));
    col.on('collect', async (i) => {
      try {
        if (i.user.id !== msg.author.id) return void (await i.reply({ content: ':ic-cross: هذي اللوحة لمن كتب الأمر فقط.', flags: 64 }));
        const c2 = grOf(g.id);
        if (i.customId === 'gr:ch') {
          const me = g.members.me, bad = [];
          c2.channels = i.values.slice(0, GR_MAX_CH).filter((id) => {
            const ch = g.channels.cache.get(id);
            const ok = ch?.permissionsFor(me)?.has([P.ViewChannel, P.SendMessages]);
            if (!ok) bad.push(`<#${id}>`);
            return ok;
          });
          if (!c2.channels.length) c2.on = false;
          grSave(); await i.update(greetPanel(g, bad.length ? `:ic-warn: البوت ما يقدر يرسل في: ${bad.join(' ')}` : ':ic-check: تم حفظ الرومات.'));
        } else if (i.customId === 'gr:sec') {
          c2.sec = grClamp(i.values[0]); grSave(); await i.update(greetPanel(g, ':ic-check: تم حفظ الوقت.'));
        } else if (i.customId === 'gr:toggle') {
          if (!c2.on && !c2.channels.length) return void (await i.update(greetPanel(g, ':ic-warn: اختر روم واحد على الأقل قبل التفعيل.')));
          c2.on = !c2.on; grSave(); await i.update(greetPanel(g, c2.on ? ':ic-check: تم التفعيل.' : ':ic-noentry: تم التعطيل.'));
        }
      } catch (e) { log('greet-panel', e.message); }
    });
  };

  RUN.rcreate = async (msg, args) => {
    const g = msg.guild, me = g.members.me;
    if (!me.permissions.has(P.ManageRoles)) return void (await failR(msg, ':ic-cross: البوت يحتاج صلاحية Manage Roles.'));
    let target = msg.member, rest = args;
    const m0 = /^<@!?(\d{17,20})>$/.exec(args[0] || '') || /^(\d{17,20})$/.exec(args[0] || '');
    if (m0) {
      rest = args.slice(1);
      if (m0[1] !== msg.author.id) {
        if (!(msg.member.permissions.has(P.ManageRoles) || isAdmin(msg.member) || trust.is(g, msg.author.id))) return void (await failR(msg, ':ic-cross: إنشاء رتبة لعضو ثاني يحتاج صلاحية Manage Roles.'));
        target = await g.members.fetch(m0[1]).catch(() => null);
        if (!target) return void (await failR(msg, ':ic-cross: العضو مو موجود بالسيرفر.'));
        if (target.user.bot) return void (await failR(msg, ':ic-cross: ما تنعمل رتبة خاصة للبوتات.'));
      }
    }
    if (myRoleOf(g, target.id)) return void (await failR(msg, `:ic-warn: ${target.id === msg.author.id ? 'عندك' : 'عنده'} رتبة خاصة من قبل — عدّلها بـ \`!myrole\`.`));
    let color = 0;
    if (rest.length > 1) { const c = parseColor(rest[rest.length - 1]); if (c) { color = c; rest = rest.slice(0, -1); } }
    const name = cleanRoleName(rest.join(' ')) || cleanRoleName(target.displayName) || 'My Role';
    if (nameTaken(g, name, null)) return void (await failR(msg, `:ic-warn: فيه رتبة بنفس الاسم **${name}** — اختر اسم ثاني.`));
    if (g.roles.cache.size >= 245) return void (await failR(msg, ':ic-cross: السيرفر وصل الحد الأقصى للرتب.'));
    let role;
    try { role = await g.roles.create({ name, color, permissions: [], mentionable: false, hoist: false, reason: auditReason(msg, 'rcreate') }); }
    catch { return void (await failR(msg, ':ic-cross: فشل إنشاء الرتبة — تحقق من صلاحيات البوت.')); }
    // الرتبة تبقى بآخر السيرفر (تحت كل الرتب) مثل أي رتبة جديدة — الرفع يدوي
    try { await target.roles.add(role, auditReason(msg, 'rcreate')); }
    catch { await role.delete().catch(() => {}); return void (await failR(msg, ':ic-cross: فشل إعطاء الرتبة — رتبة البوت لازم تكون أعلى من رتبة العضو.')); }
    (pr[g.id] ||= {})[target.id] = { role: role.id, shared: [] }; prSave();
    sendRoleLog(g, { by: msg.author, to: target.user, role });
    await say(msg, 'rcreate', payload(card({
      color: color || COLOR.ok, title: ':ic-tag: تم إنشاء الرتبة الخاصة', head: `<@${target.id}> ← <@&${role.id}>`, thumb: target.user.displayAvatarURL({ extension: 'png', size: 128 }),
      lines: [`**الاسم:** ${role.name}`, `**اللون:** \`${hexOf(color)}\``, '-# عدّل الاسم واللون والأيقونة وأعطها لأصحابك من `!myrole`'],
    })));
  };

  function myPanel(g, role, rec, note, confirmDel) {
    const hasIcon = !!(role.icon || role.unicodeEmoji), canIcon = g.features.includes('ROLE_ICONS');
    const btn = (id, label, st = ButtonStyle.Secondary) => new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(st);
    return payload(card({
      color: role.color || COLOR.main, title: ':ic-tag: رتبتك الخاصة', head: `<@&${role.id}>${note ? `\n${note}` : ''}`,
      lines: [`**الاسم:** ${role.name}`, `**اللون:** \`${hexOf(role.color)}\``, `**الأيقونة:** ${hasIcon ? ':ic-check: موجودة' : (canIcon ? 'ما فيه' : 'غير متاحة (السيرفر يحتاج بوست مستوى 2)')}`, `**أعطيتها لـ:** \`${rec.shared.length}/${PR_MAX_SHARED}\` عضو`],
      rows: [row(btn('mr:name', ':ic-pencil: الاسم', ButtonStyle.Primary), btn('mr:color', ':ic-palette: اللون', ButtonStyle.Primary), btn('mr:icon', ':ic-image: الأيقونة', ButtonStyle.Primary), btn('mr:del', confirmDel ? ':ic-warn: اضغط للتأكيد' : ':ic-trash: حذف', ButtonStyle.Danger)),
        row(new UserSelectMenuBuilder().setCustomId('mr:give').setPlaceholder('إعطاء الرتبة لأعضاء...').setMinValues(1).setMaxValues(5)),
        row(new UserSelectMenuBuilder().setCustomId('mr:take').setPlaceholder('سحب الرتبة من أعضاء...').setMinValues(1).setMaxValues(5))],
      footer: 'ينتهي خلال 5 دقائق • لصاحب الرتبة فقط',
    }));
  }
  const ICON_MAX = 256 * 1024;
  async function pickIcon(m2) {                          // → { image: Buffer } | { emoji } | { clear: true } | { err }
    const txt = (m2.content || '').trim(), att = m2.attachments.first();
    if (/^(حذف|مسح|reset|none|clear)$/i.test(txt)) return { clear: true };
    let url = null;
    if (att) { if (!/^image\//.test(att.contentType || '')) return { err: 'الملف لازم يكون صورة.' }; if (att.size > ICON_MAX) return { err: 'الصورة أكبر من 256KB (حد ديسكورد).' }; url = att.url; }
    else {
      const ce = /<a?:\w+:(\d{17,20})>/.exec(txt);
      if (ce) url = `https://cdn.discordapp.com/emojis/${ce[1]}.png?size=128`;
      else { const em = /\p{Extended_Pictographic}(?:️|‍\p{Extended_Pictographic})*/u.exec(txt); if (em) return { emoji: em[0] }; return { err: 'أرسل صورة أو إيموجي، أو اكتب «حذف».' }; }
    }
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(7000) });
      const buf = Buffer.from(await r.arrayBuffer());
      if (!r.ok || buf.length > ICON_MAX) return { err: 'تعذّر تحميل الصورة أو حجمها أكبر من 256KB.' };
      return { image: buf };
    } catch { return { err: 'تعذّر تحميل الصورة.' }; }
  }
  RUN.myrole = async (msg) => {
    const g = msg.guild, uid = msg.author.id;
    const cur = myRoleOf(g, uid);
    if (!cur) return void (await failR(msg, ':ic-warn: ما عندك رتبة خاصة — أنشئها بـ `!rcreate <الاسم> [اللون]`.'));
    const get = () => myRoleOf(g, uid);
    let confirmDel = false;
    const sent = await msg.reply(myPanel(g, cur.role, cur.rec, '', false)).catch(() => msg.channel.send(myPanel(g, cur.role, cur.rec, '', false)).catch(() => null));
    if (!sent) return;
    const nonce = sent.id;
    const refresh = async (note = '') => { const x = get(); if (!x) return; await sent.edit(myPanel(g, x.role, x.rec, note, confirmDel)).catch(() => {}); };
    const col = sent.createMessageComponentCollector({ time: 5 * 60 * 1000 });
    col.on('end', () => sent.delete().catch(() => {}));
    const modal = async (i, id, title, label, val, max) => {
      await i.showModal(new ModalBuilder().setCustomId(`${id}:${nonce}`).setTitle(title).addComponents(textInput('v', label, val, true, false, max)));
      return i.awaitModalSubmit({ time: 120000, filter: (x) => x.user.id === uid && x.customId === `${id}:${nonce}` }).catch(() => null);
    };
    col.on('collect', async (i) => {
      try {
        if (i.user.id !== uid) return void (await i.reply({ content: ':ic-cross: هذي اللوحة لصاحب الرتبة فقط.', flags: 64 }));
        const x = get();
        if (!x) { col.stop('gone'); return void (await i.deferUpdate().catch(() => {})); }
        const { role, rec } = x, id = i.customId;
        if (id !== 'mr:del') confirmDel = false;
        if (id === 'mr:name') {
          const sub = await modal(i, 'mr:namem', 'اسم الرتبة', 'الاسم الجديد', role.name, 100); if (!sub) return;
          const name = cleanRoleName(sub.fields.getTextInputValue('v'));
          if (!name) return void (await sub.reply({ content: ':ic-warn: اسم غير صالح.', flags: 64 }));
          if (nameTaken(g, name, role.id)) return void (await sub.reply({ content: ':ic-warn: فيه رتبة بنفس الاسم.', flags: 64 }));
          await role.setName(name, `myrole by ${msg.author.tag}`).catch(() => null);
          await sub.deferUpdate().catch(() => {}); return void (await refresh(':ic-check: تم تغيير الاسم.'));
        }
        if (id === 'mr:color') {
          const sub = await modal(i, 'mr:colorm', 'لون الرتبة', 'اللون: #ff5599 أو red / أحمر / reset', role.color ? hexOf(role.color) : '', 20); if (!sub) return;
          const c = parseColor(sub.fields.getTextInputValue('v'));
          if (c === null) return void (await sub.reply({ content: ':ic-warn: لون غير صالح. مثال: `#ff5599` أو `red` أو `أحمر`.', flags: 64 }));
          await role.setColor(c, `myrole by ${msg.author.tag}`).catch(() => null);
          await sub.deferUpdate().catch(() => {}); return void (await refresh(':ic-check: تم تغيير اللون.'));
        }
        if (id === 'mr:icon') {
          if (!g.features.includes('ROLE_ICONS')) return void (await i.reply({ content: ':ic-warn: أيقونات الرتب تحتاج بوست السيرفر لمستوى 2.', flags: 64 }));
          await i.deferUpdate().catch(() => {});
          await refresh(':ic-image: أرسل **صورة** أو **إيموجي** خلال 60 ثانية (أو اكتب «حذف»).');
          const got = await msg.channel.awaitMessages({ filter: (m2) => m2.author.id === uid, max: 1, time: 60000 }).catch(() => null);
          const m2 = got?.first();
          if (!m2) return void (await refresh(':ic-hourglass: انتهى الوقت.'));
          const r = await pickIcon(m2); m2.delete().catch(() => {});
          if (r.err) return void (await refresh(`:ic-warn: ${r.err}`));
          try {
            if (r.clear) await role.edit({ icon: null, unicodeEmoji: null, reason: `myrole by ${msg.author.tag}` });
            else if (r.emoji) await role.edit({ unicodeEmoji: r.emoji, reason: `myrole by ${msg.author.tag}` });
            else await role.setIcon(r.image, `myrole by ${msg.author.tag}`);
          } catch { return void (await refresh(':ic-cross: فشل تغيير الأيقونة.')); }
          return void (await refresh(r.clear ? ':ic-check: تم حذف الأيقونة.' : ':ic-check: تم تغيير الأيقونة.'));
        }
        if (id === 'mr:give' || id === 'mr:take') {
          await i.deferUpdate().catch(() => {});
          const give = id === 'mr:give', ok = [], bad = [];
          for (const mid of i.values) {
            if (mid === uid) { bad.push(`<@${mid}> (أنت)`); continue; }
            const mem = await g.members.fetch(mid).catch(() => null);
            if (!mem || mem.user.bot) { bad.push(`<@${mid}>`); continue; }
            if (give) {
              if (!rec.shared.includes(mid) && rec.shared.length >= PR_MAX_SHARED) { bad.push(`<@${mid}> (وصلت الحد)`); continue; }
              if (mem.roles.cache.has(role.id)) { if (!rec.shared.includes(mid)) rec.shared.push(mid); bad.push(`<@${mid}> (عنده)`); continue; }
              try { await mem.roles.add(role, `myrole by ${msg.author.tag}`); if (!rec.shared.includes(mid)) rec.shared.push(mid); ok.push(`<@${mid}>`); } catch { bad.push(`<@${mid}>`); }
            } else {
              try { await mem.roles.remove(role, `myrole by ${msg.author.tag}`); rec.shared = rec.shared.filter((q) => q !== mid); ok.push(`<@${mid}>`); } catch { bad.push(`<@${mid}>`); }
            }
          }
          prSave();
          return void (await refresh(`${ok.length ? `:ic-check: ${give ? 'أُعطيت' : 'سُحبت'} لـ ${ok.join(' ')}` : ''}${bad.length ? `\n:ic-warn: تخطي: ${bad.join(' ')}` : ''}`.trim()));
        }
        if (id === 'mr:del') {
          await i.deferUpdate().catch(() => {});
          if (!confirmDel) { confirmDel = true; return void (await refresh(':ic-warn: اضغط الزر مرة ثانية لحذف الرتبة نهائياً.')); }
          await role.delete(`myrole by ${msg.author.tag}`).catch(() => {});
          delete pr[g.id][uid]; prSave(); col.stop('deleted');
          return void (await msg.channel.send({ content: `:ic-check: <@${uid}> تم حذف رتبتك الخاصة.`, allowedMentions: { parse: [] } }).catch(() => {}));
        }
      } catch (e) { log('myrole', e.message); }
    });
  };

  /* ── warn / clwarn / warnings ── */
  const warnsOf = (gid, uid) => (G(gid).warns[uid] ||= []);
  RUN.warn = async (msg, args) => {
    const t = await prep(msg, args, false, false);
    if (!t) return;
    const r = await readReason(msg, 'warn', t.rest, false);
    if (!r) return;
    const g = msg.guild, list = warnsOf(g.id, t.user.id);
    list.push({ r: r.reason, by: msg.author.id, t: Date.now() });
    if (list.length > 50) list.shift();
    save();
    hist.record(g.id, t.user.id, 'warn', msg.author.id, r.reason, 0);
    const dm = await t.user.send({ content: `:ic-warn: تم تحذيرك في **${g.name}**\n**السبب:** ${r.reason}\n**عدد تحذيراتك:** ${list.length}` }).then(() => true).catch(() => false);
    await say(msg, 'warn', payload(card({
      color: COLOR.warn, title: ':ic-warn: تحذير', head: `<@${t.user.id}>`, thumb: t.user.displayAvatarURL({ extension: 'png', size: 128 }),
      lines: [`:ic-scroll: **السبب:** ${r.reason}`, `:ic-hash: **رقم التحذير:** \`${list.length}\``, `:ic-user: **بواسطة:** <@${msg.author.id}>`, dm ? ':ic-check: وصلته رسالة خاصة.' : ':ic-noentry: خاصه مغلق (ما وصلته رسالة).'],
    })));
  };
  RUN.clwarn = async (msg, args) => {
    const t = await pickTarget(msg, args, false);
    if (t.err) return void (await failR(msg, t.err));
    const list = warnsOf(msg.guild.id, t.user.id), what = (t.rest[0] || '').toLowerCase();
    if (!list.length) return void (await failR(msg, ':ic-warn: ما عنده تحذيرات.'));
    let removed;
    if (what === 'all' || what === 'الكل') { removed = list.length; list.length = 0; }
    else {
      const n = what ? parseInt(what, 10) : list.length;
      if (!n || n < 1 || n > list.length) return void (await failR(msg, `:ic-warn: رقم غير صحيح (عنده ${list.length} تحذير). شوف \`!warnings\`.`));
      list.splice(n - 1, 1); removed = 1;
    }
    if (!list.length) delete G(msg.guild.id).warns[t.user.id];
    save();
    await say(msg, 'clwarn', payload(card({ color: COLOR.ok, title: ':ic-check: تم حذف التحذير', head: `<@${t.user.id}>`, lines: [`:ic-trash: **المحذوف:** \`${removed}\``, `:ic-hash: **المتبقي:** \`${list.length}\``, `:ic-user: **بواسطة:** <@${msg.author.id}>`] })));
  };
  RUN.warnings = async (msg, args) => {
    const t = await pickTarget(msg, args, false).then((x) => (x.err ? { user: msg.author } : x));
    const list = G(msg.guild.id).warns[t.user.id] || [];
    const lines = list.length
      ? list.slice(-15).map((w, i, arr) => `\`${list.length - arr.length + i + 1}\` ${w.r} — <@${w.by}> ${ts(w.t, 'R')}`)
      : ['لا توجد تحذيرات.'];
    if (list.length > 15) lines.unshift(`-# عرض آخر 15 من ${list.length}`);
    await say(msg, 'warnings', payload(card({
      color: list.length ? COLOR.warn : COLOR.ok, title: ':ic-scroll: تحذيرات العضو', head: `<@${t.user.id}> • \`${list.length}\``,
      thumb: t.user.displayAvatarURL({ extension: 'png', size: 128 }), lines,
    })));
  };

  /* ═════════════ خيارات اللوحة (!cmd) ═════════════ */
  function parseReasons(text) {
    const out = [];
    for (const line of String(text).split('\n')) {
      const s = line.trim();
      if (!s) continue;
      const i = s.lastIndexOf('|');
      let t = s, d = 0;
      if (i > 0) {
        const p = parseDur(s.slice(i + 1).trim());
        if (p !== undefined) { t = s.slice(0, i).trim(); d = p; }
      }
      t = t.replace(/^\d+[.)\-]\s*/, '').slice(0, 80);
      if (t) out.push({ t, d });
      if (out.length >= 25) break;
    }
    return out;
  }
  const reasonsText = (c) => (c.reasons || []).map((r) => `${r.t} | ${compact(r.d)}`).join('\n');

  const MODX = {
    kinds: new Set(['mrq', 'mcu', 'mdd', 'mrs', 'mra', 'mre', 'mrx']),         // أزرار/قوائم اللوحة اللي تعالجها هذي الدالة
    modalKinds: new Set(['rsn', 'rad', 'ddur']),
    lines(key, c) {
      if (!DEFS[key]?.punish) return [];
      const list = c.reasons || [], dur = DUR_CMDS.has(key);
      return [
        '',
        `**إلزام كتابة سبب:** ${c.reqReason ? 'مفعّل' : 'معطّل'}`,
        `**السماح بسبب مخصص:** ${c.allowCustom === false ? 'ممنوع' : 'مسموح'}`,
        ...(dur ? [`**المدة الافتراضية للعقوبة:** ${durTxt(c.defDur)}`] : []),
        '',
        '**الأسباب الجاهزة**',
        ...(list.length
          ? [...list.slice(0, 8).map((r, i) => `**#${i + 1}** ${r.t}${dur ? ` — \`${durTxt(r.d)}\`` : ''}`), ...(list.length > 8 ? [`-# +${list.length - 8} أسباب`] : [])]
          : ['لا توجد أسباب جاهزة بعد']),
      ];
    },
    rows(key, c) {
      if (!DEFS[key]?.punish) return [];
      const b = (id, label, on) => new ButtonBuilder().setCustomId(`cmdx:${id}:${key}`).setLabel(label).setStyle(on ? ButtonStyle.Success : ButtonStyle.Secondary);
      return [row(
        b('mrq', 'إلزام السبب', c.reqReason), b('mcu', 'السبب المخصص', c.allowCustom !== false),
        ...(DUR_CMDS.has(key) ? [b('mdd', 'المدة الافتراضية', false)] : []), b('mrs', 'الأسباب', false),
      )];
    },
    reasonsPanel(key, c, note) {
      const list = c.reasons || [], dur = DUR_CMDS.has(key);
      const rows = [];
      if (list.length) {
        rows.push(row(new StringSelectMenuBuilder().setCustomId(`cmdx:mrx:${key}`).setPlaceholder('اختر سبباً لحذفه...')
          .addOptions(list.slice(0, 25).map((r, i) => {
            const o = { label: `#${i + 1} ${String(r.t).slice(0, 90)}`, value: String(i) };
            if (dur) o.description = `المدة: ${durTxt(r.d)}`;
            return o;
          }))));
      }
      rows.push(row(
        new ButtonBuilder().setCustomId(`cmdx:mra:${key}`).setLabel(':ic-plus: إضافة سبب').setStyle(ButtonStyle.Success).setDisabled(list.length >= 25),
        new ButtonBuilder().setCustomId(`cmdx:mre:${key}`).setLabel(':ic-pencil: تعديل الكل').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId(`cmdx:pick2:${key}`).setLabel(':ic-left: رجوع').setStyle(ButtonStyle.Secondary),
      ));
      return payload(card({
        title: `:ic-memo: الأسباب الجاهزة — \`${key}\``, head: note,
        lines: list.length ? list.map((r, i) => `**#${i + 1}** ${r.t}${dur ? ` — \`${durTxt(r.d)}\`` : ''}`) : ['لا توجد أسباب جاهزة بعد — اضغط «إضافة سبب».'],
        rows, footer: `${list.length}/25 • تظهر للمنفّذ كقائمة اختيار لما يستعمل الأمر بدون سبب${dur ? ' • السبب الجاهز له مدته الخاصة' : ''}`,
      }));
    },
    // يرجع true إذا عالج التفاعل
    async onButton(i, kind, key, c, saveCmd, refresh) {
      if (!DEFS[key]?.punish || !MODX.kinds.has(kind)) return false;
      if (kind === 'mrq') { c.reqReason = !c.reqReason; saveCmd(); await i.update(refresh()); return true; }
      if (kind === 'mcu') { c.allowCustom = c.allowCustom === false; saveCmd(); await i.update(refresh()); return true; }
      if (kind === 'mrs') { await i.update(MODX.reasonsPanel(key, c)); return true; }
      if (kind === 'mrx') {
        const idx = Number(i.values?.[0]), r = (c.reasons || [])[idx];
        if (r) { c.reasons.splice(idx, 1); saveCmd(); }
        await i.update(MODX.reasonsPanel(key, c, r ? `:ic-trash: تم حذف السبب «${String(r.t).slice(0, 40)}».` : undefined));
        return true;
      }
      if (kind === 'mdd') {
        await i.showModal(new ModalBuilder().setCustomId(`cmdx:m:ddur:${key}`).setTitle('المدة الافتراضية')
          .addComponents(textInput('d', 'المدة (permanent, 5m, 2h, 3d...)', c.defDur ? compact(c.defDur) : 'permanent', true, false, 12)));
        return true;
      }
      if (kind === 'mra') {
        if ((c.reasons || []).length >= 25) { await i.update(MODX.reasonsPanel(key, c, ':ic-warn: وصلت الحد الأقصى (25 سبب).')); return true; }
        const fields = [textInput('t', 'نص السبب', '', true, false, 80)];
        if (DUR_CMDS.has(key)) fields.push(textInput('d', 'المدة (permanent, 5m, 2h, 3d...)', 'permanent', false, false, 12));
        await i.showModal(new ModalBuilder().setCustomId(`cmdx:m:rad:${key}`).setTitle('إضافة سبب').addComponents(...fields));
        return true;
      }
      if (kind === 'mre') {
        await i.showModal(new ModalBuilder().setCustomId(`cmdx:m:rsn:${key}`).setTitle(`أسباب ${key}`)
          .addComponents(textInput('v', DUR_CMDS.has(key) ? 'كل سطر: السبب | المدة (مثال: سبام | 1h)' : 'كل سطر: سبب', reasonsText(c), false, true, 3000)));
        return true;
      }
      return false;
    },
    // نتيجة نافذة: { note, view: 'reasons' | 'panel' }
    onModal(kind, key, c, fields) {
      if (kind === 'rsn') { c.reasons = parseReasons(fields.getTextInputValue('v')); return { note: `:ic-check: تم حفظ ${c.reasons.length} سبب.`, view: 'reasons' }; }
      if (kind === 'rad') {
        const t = fields.getTextInputValue('t').replace(/\s+/g, ' ').trim().slice(0, 80);
        if (!t) return { note: ':ic-warn: نص السبب فارغ.', view: 'reasons' };
        let d = 0;
        if (DUR_CMDS.has(key)) {
          const raw = (fields.getTextInputValue('d') || '').trim();
          if (raw) { const p = parseDur(raw); if (p === undefined) return { note: ':ic-warn: مدة غير صالحة — استعمل `permanent` أو `5m` `2h` `3d`.', view: 'reasons' }; d = p; }
        }
        (c.reasons ||= []).push({ t, d });
        return { note: `:ic-check: تمت إضافة السبب #${c.reasons.length}.`, view: 'reasons' };
      }
      if (kind === 'ddur') {
        const p = parseDur(fields.getTextInputValue('d').trim());
        if (p === undefined) return { note: ':ic-warn: مدة غير صالحة — استعمل `permanent` أو `5m` `2h` `3d`.', view: 'panel' };
        c.defDur = p;
        return { note: `:ic-check: المدة الافتراضية: ${durTxt(p)}.`, view: 'panel' };
      }
      return { note: undefined, view: 'panel' };
    },
  };
  /* ── فك الكل (يستعملها !unmuteall من admin2.js) ── */
  const sleepM = (ms) => new Promise((r) => setTimeout(r, ms));
  const muteIds = (g) => {
    const d = G(g.id), ids = new Set(Object.keys(d.mutes || {}));
    const role = d.mutedRole && g.roles.cache.get(d.mutedRole);
    if (role) for (const id of role.members.keys()) ids.add(id);
    return { text: [...ids], voice: Object.keys(d.vmutes || {}) };
  };
  const countMuted = (g) => { const m = muteIds(g); return { text: m.text.length, voice: m.voice.length }; };
  async function unmuteAll(g, why) {
    const m = muteIds(g);
    let text = 0, voice = 0;
    for (const uid of m.text) { await doUnmute(g, uid, why); text++; await sleepM(300); }
    for (const uid of m.voice) { await doUvmute(g, uid); voice++; await sleepM(300); }
    return { text, voice };
  }
  return { ...MODX, readReason, countMuted, unmuteAll, reasonTools: { parseReasons, reasonsText, human, compact }, purge: (gid) => { delete db[gid]; save(); }, _test: { RUN, readReason, parseDur, compact, human, resolveReason, parseReasons, reasonsText, G, db } };
};
