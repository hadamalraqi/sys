'use strict';
/* ═════════ أوامر إضافية 2 (extra2.js) ═════════
 * الصوت: move vblock vunblock | الرتب: sound setcolor roleicon allroles
 * الإدارة: perms adminlist | أدوات الاونر (لمالك السيرفر): setavatar setbanner setname owner setstats
 */
const fs = require('fs');
const path = require('path');
const { ActivityType, Events, PermissionFlagsBits: P, Routes } = require('discord.js');

module.exports = function initExtra2(a) {
  const { client, DATA_DIR, DEFS, CATS, RUN, card, payload, say, failR, okR, trust, COLOR, saveLater } = a;
  const FILE = path.join(DATA_DIR, 'extra2.json');
  let db = {};
  try { db = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { db = {}; }
  const G = (gid) => (db[gid] ||= { vblock: {} });
  const save = () => saveLater('extra2', FILE, () => db, 800);
  const idOf = (s) => /^<@!?(\d{17,20})>$/.exec(s || '')?.[1] || /^(\d{17,20})$/.exec(s || '')?.[1] || null;
  const roleOf = (msg, s) => { const id = /^<@&(\d{17,20})>$/.exec(s || '')?.[1] || (/^\d{17,20}$/.test(s || '') ? s : null); return id ? msg.guild.roles.cache.get(id) : null; };
  /* أدوات الاونر = لمالك السيرفر (الأونر شيب) فقط — ومالك البوت الأساسي يمر دائماً */
  const ownerOnly = async (msg) => (msg.author.id === msg.guild.ownerId || trust.isOwner(msg.author.id) ? true : (await failR(msg, ':ic-noentry: هذا الأمر لمالك السيرفر فقط.'), false));
  const reply = (msg, key, title, lines, color = COLOR.ok) => say(msg, key, payload(card({ color, title, lines })));
  const canAct = (msg, m) => m.id !== msg.guild.ownerId && (trust.isOwner(msg.author.id) || msg.author.id === msg.guild.ownerId || msg.member.roles.highest.comparePositionTo(m.roles.highest) > 0);

  Object.assign(DEFS, {
    move: { cat: 'voice', icon: 'fast', title: 'سحب عضو لرومك الصوتي', desc: 'يسحب العضو (اللي بفويس) إلى الروم الصوتي اللي أنت فيه.', usage: '!move <@عضو>', perm: P.MoveMembers, permName: 'Move Members', cd: 2 },
    vblock: { cat: 'voice', icon: 'noentry', title: 'حظر من الفويس', desc: 'يمنع عضو من دخول أي روم صوتي (يُطرد فوراً لو دخل).', usage: '!vblock <@عضو>', perm: P.MoveMembers, permName: 'Move Members', cd: 3 },
    vunblock: { cat: 'voice', icon: 'check', title: 'فك حظر الفويس', desc: 'يفك الحظر عن العضو ويسمح له بدخول الفويس.', usage: '!vunblock <@عضو>', perm: P.MoveMembers, permName: 'Move Members', cd: 3 },
    sound: { cat: 'roles', icon: 'mixer', title: 'رتبة ساوند بورد', desc: 'يعطي العضو رتبة فيها صلاحيات الساوند بورد (تُنشأ تلقائياً).', usage: '!sound <@عضو>', perm: P.ManageRoles, permName: 'Manage Roles', cd: 3 },
    setcolor: { cat: 'roles', icon: 'palette', title: 'تغيير لون رتبة', desc: 'يغيّر لون رتبة معينة بكود HEX.', usage: '!setcolor <@رتبة> <#ff0000>', perm: P.ManageRoles, permName: 'Manage Roles', cd: 3 },
    roleicon: { cat: 'roles', icon: 'image', title: 'أيقونة رتبة', desc: 'يعيّن أيقونة لرتبة (إيموجي، رابط، أو صورة مرفقة). بدونها يحذف الأيقونة. يحتاج السيرفر Boost لفل 2.', usage: '!roleicon <@رتبة> [إيموجي | رابط | صورة]', perm: P.ManageRoles, permName: 'Manage Roles', cd: 5 },
    allroles: { cat: 'roles', icon: 'tag', title: 'كل رتب السيرفر', desc: 'يعرض كل الرتب مع عدد أعضائها.', usage: '!allroles', perm: P.ManageRoles, permName: 'Manage Roles', cd: 5 },
    perms: { cat: 'staff', icon: 'shield', title: 'فحص الصلاحيات الخطيرة', desc: 'يعرض الأعضاء اللي عندهم صلاحيات خطيرة بالسيرفر (Administrator وغيرها) مع تفاصيلها.', usage: '!perms [@عضو]', perm: P.Administrator, permName: 'Administrator', cd: 8 },
    adminlist: { cat: 'staff', icon: 'crown', title: 'قائمة الإداريين', desc: 'يعرض كل الأعضاء اللي معهم Administrator.', usage: '!adminlist', perm: P.Administrator, permName: 'Administrator', cd: 8 },
    setavatar: { cat: 'owner', icon: 'avatar', title: 'أفتار البوت بالسيرفر', desc: 'يعيّن صورة البوت في هذا السيرفر فقط (رابط أو صورة مرفقة) — لمالك السيرفر.', usage: '!setavatar <رابط | صورة>', perm: null, cd: 10 },
    setbanner: { cat: 'owner', icon: 'landscape', title: 'بنر البوت بالسيرفر', desc: 'يعيّن بنر البوت في هذا السيرفر فقط (رابط أو صورة مرفقة) — لمالك السيرفر.', usage: '!setbanner <رابط | صورة>', perm: null, cd: 10 },
    setname: { cat: 'owner', icon: 'pencil', title: 'اسم البوت بالسيرفر', desc: 'يغيّر اسم البوت (النك نيم) في هذا السيرفر فقط — لمالك السيرفر.', usage: '!setname <الاسم>', perm: null, cd: 10 },
    owner: { cat: 'owner', icon: 'crown', title: 'مالك السيرفر', desc: 'يعرض مالك السيرفر (الأونر شيب).', usage: '!owner', perm: null, cd: 5 },
    setstats: { cat: 'owner', icon: 'toggle', title: 'حالة البوت', desc: 'يغيّر حالة ونشاط البوت — لمالك السيرفر.', usage: '!setstats <online|idle|dnd|invisible> [playing|watching|listening|competing] [النص]', perm: null, cd: 5 },
  });
  const add = (cat, keys) => CATS[cat].order.push(...keys);
  CATS.owner = { icon: 'crown', name: 'أدوات الاونر', desc: 'أفتار • بنر • اسم • حالة البوت', order: [] };
  add('voice', ['move', 'vblock', 'vunblock']);
  add('roles', ['sound', 'setcolor', 'roleicon', 'allroles']);
  add('staff', ['perms', 'adminlist']);
  add('owner', ['setavatar', 'setbanner', 'setname', 'owner', 'setstats']);

  /* ─── !move @عضو ← يسحبه لروم الكاتب ─── */
  RUN.move = async (msg, args) => {
    const id = idOf(args[0]) || (msg.reference?.messageId && (await msg.fetchReference().catch(() => null))?.author?.id);
    const to = msg.member.voice?.channel;
    if (!id) return void (await failR(msg, ':ic-warn: **الاستخدام:** `!move <@عضو>`'));
    if (!to) return void (await failR(msg, ':ic-warn: لازم تكون داخل روم صوتي عشان أسحبه لك.'));
    const m = await msg.guild.members.fetch(id).catch(() => null);
    if (!m) return void (await failR(msg, ':ic-cross: العضو مو موجود بالسيرفر.'));
    if (!m.voice?.channelId) return void (await failR(msg, ':ic-warn: العضو مو بفويس.'));
    if (m.voice.channelId === to.id) return void (await failR(msg, ':ic-warn: العضو معك بنفس الروم.'));
    if (!canAct(msg, m) && m.id !== msg.author.id) return void (await failR(msg, ':ic-cross: رتبة العضو أعلى منك أو تساوي رتبتك.'));
    const from = m.voice.channelId;
    try { await m.voice.setChannel(to, `move | by ${msg.author.tag}`); } catch { return void (await failR(msg, ':ic-cross: فشل — يحتاج البوت Move Members ورؤية الروم.')); }
    await reply(msg, 'move', ':ic-fast: تم السحب', [`<@${m.id}>`, `**من:** <#${from}>`, `**إلى:** <#${to.id}>`, `**بواسطة:** <@${msg.author.id}>`]);
  };

  /* ─── vblock / vunblock ─── */
  RUN.vblock = async (msg, args) => {
    const id = idOf(args[0]); if (!id) return void (await failR(msg, ':ic-warn: **الاستخدام:** `!vblock <@عضو>`'));
    const m = await msg.guild.members.fetch(id).catch(() => null);
    if (m && !canAct(msg, m)) return void (await failR(msg, ':ic-cross: رتبة العضو أعلى منك أو تساوي رتبتك.'));
    if (trust.isOwner(id) || id === msg.guild.ownerId) return void (await failR(msg, ':ic-noentry: هذا العضو محمي.'));
    G(msg.guild.id).vblock[id] = { by: msg.author.id, t: Date.now() }; save();
    if (m?.voice?.channelId) await m.voice.disconnect('vblock').catch(() => {});
    await reply(msg, 'vblock', ':ic-noentry: تم حظره من الفويس', [`<@${id}>`, `**بواسطة:** <@${msg.author.id}>`], COLOR.bad);
  };
  RUN.vunblock = async (msg, args) => {
    const id = idOf(args[0]); if (!id) return void (await failR(msg, ':ic-warn: **الاستخدام:** `!vunblock <@عضو>`'));
    const g = G(msg.guild.id);
    if (!g.vblock[id]) return void (await failR(msg, ':ic-warn: العضو مو محظور من الفويس.'));
    delete g.vblock[id]; save();
    await reply(msg, 'vunblock', ':ic-check: تم فك الحظر', [`<@${id}>`, `**بواسطة:** <@${msg.author.id}>`]);
  };
  client.on(Events.VoiceStateUpdate, (o, n) => {
    if (!n.channelId || n.channelId === o.channelId) return;
    if (db[n.guild.id]?.vblock?.[n.id]) n.disconnect('vblock').catch(() => {});
  });

  /* ─── sound ─── */
  RUN.sound = async (msg, args) => {
    const id = idOf(args[0]); if (!id) return void (await failR(msg, ':ic-warn: **الاستخدام:** `!sound <@عضو>`'));
    const g = msg.guild, m = await g.members.fetch(id).catch(() => null);
    if (!m) return void (await failR(msg, ':ic-cross: العضو مو موجود بالسيرفر.'));
    const perms = [P.UseSoundboard, P.UseExternalSounds].filter(Boolean);
    try {
      let r = g.roles.cache.find((x) => x.name === '🔊 Sound');
      if (!r) r = await g.roles.create({ name: '🔊 Sound', permissions: perms, mentionable: false, reason: '!sound' });
      else if (!r.permissions.has(perms)) r = await r.setPermissions(r.permissions.add(...perms), '!sound');
      if (r.position >= g.members.me.roles.highest.position) return void (await failR(msg, ':ic-cross: رتبة البوت أقل من رتبة الساوند.'));
      if (m.roles.cache.has(r.id)) { await m.roles.remove(r, `!sound | ${msg.author.tag}`); return void (await reply(msg, 'sound', ':ic-mixer: تم سحب رتبة الساوند', [`<@${id}>`], COLOR.warn)); }
      await m.roles.add(r, `!sound | ${msg.author.tag}`);
      await reply(msg, 'sound', ':ic-mixer: تم إعطاء رتبة الساوند', [`<@${id}> ← <@&${r.id}>`, '-# أعد الأمر لسحبها']);
    } catch { await failR(msg, ':ic-cross: فشل — يحتاج البوت Manage Roles ورتبة أعلى.'); }
  };

  /* ─── setcolor / roleicon / allroles ─── */
  const editable = (msg, r) => r && !r.managed && r.id !== msg.guild.id && (trust.isOwner(msg.author.id) || msg.author.id === msg.guild.ownerId || r.position < msg.member.roles.highest.position) && r.editable;
  RUN.setcolor = async (msg, args) => {
    const r = roleOf(msg, args[0]), hex = /^#?([0-9a-f]{6})$/i.exec(args[1] || '')?.[1];
    if (!r || !hex) return void (await failR(msg, `:ic-warn: **الاستخدام:** \`${DEFS.setcolor.usage}\``));
    if (!editable(msg, r)) return void (await failR(msg, ':ic-cross: ما أقدر أعدّل هذي الرتبة (أعلى منك أو من البوت).'));
    await r.setColor(`#${hex}`, `setcolor | ${msg.author.tag}`).catch(() => null);
    await reply(msg, 'setcolor', ':ic-palette: تم تغيير اللون', [`<@&${r.id}> ← \`#${hex.toLowerCase()}\``]);
  };
  RUN.roleicon = async (msg, args) => {
    const r = roleOf(msg, args[0]); if (!r) return void (await failR(msg, `:ic-warn: **الاستخدام:** \`${DEFS.roleicon.usage}\``));
    if (!editable(msg, r)) return void (await failR(msg, ':ic-cross: ما أقدر أعدّل هذي الرتبة (أعلى منك أو من البوت).'));
    const src = msg.attachments.first()?.url || args[1];
    try {
      if (!src) await r.setIcon(null);
      else if (/^https?:\/\//.test(src)) await r.setIcon(src);
      else await r.setUnicodeEmoji(src);
    } catch { return void (await failR(msg, ':ic-cross: فشل — الأيقونات تحتاج Boost لفل 2، والإيموجي لازم يكون عادي.')); }
    await reply(msg, 'roleicon', ':ic-image: تم', [src ? `تم تعيين أيقونة <@&${r.id}>` : `تم حذف أيقونة <@&${r.id}>`]);
  };
  RUN.allroles = async (msg) => {
    const rs = [...msg.guild.roles.cache.values()].filter((r) => r.id !== msg.guild.id && !r.managed).sort((x, y) => y.position - x.position);
    const lines = rs.slice(0, 40).map((r) => `<@&${r.id}> — ${r.members.size}`);
    if (rs.length > 40) lines.push(`-# +${rs.length - 40} رتبة أخرى`);
    await reply(msg, 'allroles', `:ic-tag: رتب السيرفر (${rs.length})`, lines.length ? lines : ['لا توجد رتب.']);
  };

  /* ─── perms / adminlist ─── */
  const DANGER = [['Administrator', 'Administrator'], ['ManageGuild', 'Manage Server'], ['ManageRoles', 'Manage Roles'], ['ManageChannels', 'Manage Channels'], ['ManageWebhooks', 'Manage Webhooks'], ['BanMembers', 'Ban Members'], ['KickMembers', 'Kick Members'], ['ModerateMembers', 'Timeout Members'], ['MentionEveryone', 'Mention Everyone'], ['ManageMessages', 'Manage Messages'], ['ManageNicknames', 'Manage Nicknames'], ['ManageGuildExpressions', 'Manage Expressions'], ['ViewAuditLog', 'View Audit Log']];
  const fetchAll = (g) => Promise.race([g.members.fetch(), new Promise((r) => setTimeout(() => r(g.members.cache), 8000))]).catch(() => g.members.cache);
  const dangerOf = (m) => (m.permissions.has(P.Administrator) ? ['Administrator'] : DANGER.filter(([k]) => P[k] && m.permissions.has(P[k])).map((x) => x[1]));
  RUN.perms = async (msg, args) => {
    const g = msg.guild, one = idOf(args[0]);
    if (one) {
      const m = await g.members.fetch(one).catch(() => null);
      if (!m) return void (await failR(msg, ':ic-cross: العضو مو موجود.'));
      const d = dangerOf(m);
      return void (await reply(msg, 'perms', ':ic-shield: فحص الصلاحيات', [`<@${m.id}>`, d.length ? d.map((x) => `• ${x}`).join('\n') : 'لا توجد صلاحيات خطيرة.'], d.length ? COLOR.warn : COLOR.ok));
    }
    const all = await fetchAll(g);
    const list = [...all.values()].filter((m) => !m.user.bot && m.id !== g.ownerId).map((m) => ({ m, d: dangerOf(m) })).filter((x) => x.d.length)
      .sort((x, y) => (y.d[0] === 'Administrator') - (x.d[0] === 'Administrator') || y.d.length - x.d.length);
    const lines = list.slice(0, 20).map((x) => `${x.d[0] === 'Administrator' ? ':ic-warn:' : ':ic-shield:'} <@${x.m.id}>\n-# ${x.d.join(' • ')}`);
    if (list.length > 20) lines.push(`-# +${list.length - 20} عضو آخر`);
    await reply(msg, 'perms', ':ic-shield: أعضاء بصلاحيات خطيرة', lines.length ? lines : ['ما فيه أحد بصلاحيات خطيرة (غير المالك).'], list.length ? COLOR.warn : COLOR.ok);
  };
  RUN.adminlist = async (msg) => {
    const g = msg.guild, all = await fetchAll(g);
    const ad = [...all.values()].filter((m) => !m.user.bot && m.permissions.has(P.Administrator));
    const lines = [`:ic-crown: <@${g.ownerId}> — المالك`, ...ad.filter((m) => m.id !== g.ownerId).slice(0, 40).map((m) => `:ic-shield: <@${m.id}>`)];
    await reply(msg, 'adminlist', `:ic-crown: الإداريين (${ad.length})`, lines);
  };

  /* ─── أدوات الاونر (لمالك السيرفر) ─── */
  const imgSrc = (msg, args) => msg.attachments.first()?.url || (/^https?:\/\//.test(args[0] || '') ? args[0] : null);
  /* تعديل بروفايل البوت داخل هذا السيرفر فقط (أفتار/بنر/نك) — بدون ما يتأثر باقي السيرفرات */
  async function toDataUri(url) {
    const r = await fetch(url); if (!r.ok) throw new Error('تعذّر تحميل الصورة');
    const ct = (r.headers.get('content-type') || '').split(';')[0];
    if (!/^image\/(png|jpe?g|gif|webp)$/.test(ct)) throw new Error('الملف لازم يكون صورة (png/jpg/gif/webp)');
    const buf = Buffer.from(await r.arrayBuffer()); if (buf.length > 10 * 1024 * 1024) throw new Error('الصورة كبيرة (الحد 10MB)');
    return `data:${ct};base64,${buf.toString('base64')}`;
  }
  const guildProfile = (msg, body) => client.rest.patch(Routes.guildMember(msg.guild.id, '@me'), { body, reason: `بواسطة ${msg.author.tag}` });
  RUN.setavatar = async (msg, args) => {
    if (!(await ownerOnly(msg))) return;
    const src = imgSrc(msg, args); if (!src) return void (await failR(msg, `:ic-warn: **الاستخدام:** \`${DEFS.setavatar.usage}\``));
    try { await guildProfile(msg, { avatar: await toDataUri(src) }); await okR(msg); } catch (e) { await failR(msg, `:ic-cross: فشل: ${String(e.message).slice(0, 150)}`); }
  };
  RUN.setbanner = async (msg, args) => {
    if (!(await ownerOnly(msg))) return;
    const src = imgSrc(msg, args); if (!src) return void (await failR(msg, `:ic-warn: **الاستخدام:** \`${DEFS.setbanner.usage}\``));
    try { await guildProfile(msg, { banner: await toDataUri(src) }); await okR(msg); } catch (e) { await failR(msg, `:ic-cross: فشل: ${String(e.message).slice(0, 150)}`); }
  };
  RUN.setname = async (msg, args) => {
    if (!(await ownerOnly(msg))) return;
    const n = args.join(' ').trim(); if (!n || n.length > 32) return void (await failR(msg, ':ic-warn: **الاستخدام:** `!setname <الاسم>` (حتى 32 حرف)'));
    try { await guildProfile(msg, { nick: n }); await okR(msg); } catch (e) { await failR(msg, `:ic-cross: فشل: ${String(e.message).slice(0, 150)}`); }
  };
  RUN.owner = async (msg) => {
    await reply(msg, 'owner', ':ic-crown: مالك السيرفر', [`<@${msg.guild.ownerId}>`]);
  };
  const TYPES = { playing: ActivityType.Playing, watching: ActivityType.Watching, listening: ActivityType.Listening, competing: ActivityType.Competing };
  RUN.setstats = async (msg, args) => {
    if (!(await ownerOnly(msg))) return;
    const st = (args[0] || '').toLowerCase();
    if (!['online', 'idle', 'dnd', 'invisible'].includes(st)) return void (await failR(msg, `:ic-warn: **الاستخدام:** \`${DEFS.setstats.usage}\``));
    const ty = TYPES[(args[1] || '').toLowerCase()], text = args.slice(ty ? 2 : 1).join(' ').slice(0, 100);
    client.user.setPresence({ status: st, activities: text ? [{ name: text, type: ty ?? ActivityType.Playing }] : [] });
    await okR(msg);
  };

  return { count: 14, purge: (gid) => { delete db[gid]; save(); } };
};
