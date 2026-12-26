'use strict';
/* ═════════════ أوامر السجن (prison.js) ═════════════
 * ملف مستقل: يُحمَّل من cmd.js بسطر واحد.
 *   !prison <@عضو | آيدي | رد> [سبب]  → يسحب كل رتب العضو ويعطيه رتبة «Prison» ولا يرى إلا روم «prison»
 *   !unprison <@عضو | آيدي | رد>       → يفك السجن ويرجّع رتبه
 * مالك البوت الأساسي معرّف في trust.js (BOT_OWNERS) ويتخطى كل الصلاحيات والترتيب.
 * البيانات: data/prison.json
 */
const fs = require('fs');
const path = require('path');
const { ChannelType } = require('discord.js');
const actorctx = require('../modules/actorctx');

const ROLE_NAME = 'Prison';
const CHAN_NAME = 'prison';

module.exports = function initPrison(a) {
  const { readReason, client, DATA_DIR, log, DEFS, RUN, P, Events, card, payload, say, failR, refUser, trust, COLOR, saveLater, hist = { record() {} } } = a;

  const FILE = path.join(DATA_DIR, 'prison.json');
  let db = {};
  try { db = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { db = {}; }
  const G = (gid) => (db[gid] ||= { roleId: null, chanId: null, members: {} });
  const save = () => saveLater('prison', FILE, () => db, 500);
  const isSuper = (id) => trust.isOwner(id);

  Object.assign(DEFS, {
    prison: { cat: 'punish', icon: 'noentry', title: 'سجن عضو', punish: true, desc: 'يسحب كل رتب العضو ويعطيه رتبة السجن، ويخفي عنه كل الرومات إلا روم prison. تنرجع رتبه بعد !unprison. الأسباب الجاهزة وإلزامية السبب من لوحة !cmd.', usage: '!prison <@عضو | آيدي | رد على رسالته> [رقم السبب | سبب]', perm: P.ModerateMembers, permName: 'Timeout Members', cd: 0 },
    unprison: { cat: 'punish', icon: 'check', title: 'فك السجن', desc: 'يفك السجن عن العضو ويرجّع له رتبه السابقة.', usage: '!unprison <@عضو | آيدي | رد على رسالته>', perm: P.ModerateMembers, permName: 'Timeout Members', cd: 0 },
  });

  /* ───────────── تجهيز الرتبة والروم ───────────── */
  async function hideFrom(role, ch) {
    const ow = ch.permissionOverwrites?.cache.get(role.id);
    if (ow?.deny.has(P.ViewChannel)) return;
    await ch.permissionOverwrites.edit(role, { ViewChannel: false }, { reason: 'prison setup' });
  }
  async function ensureSetup(g) {
    const d = G(g.id);
    let role = (d.roleId && g.roles.cache.get(d.roleId)) || g.roles.cache.find((r) => r.name === ROLE_NAME);
    if (!role) role = await g.roles.create({ name: ROLE_NAME, color: 0x6b7280, permissions: [], mentionable: false, reason: 'prison setup' });
    d.roleId = role.id;
    await g.channels.fetch().catch(() => {});
    let pc = (d.chanId && g.channels.cache.get(d.chanId)) || g.channels.cache.find((c) => c.type === ChannelType.GuildText && c.name === CHAN_NAME);
    if (!pc) {
      pc = await g.channels.create({
        name: CHAN_NAME, type: ChannelType.GuildText, reason: 'prison setup',
        permissionOverwrites: [
          { id: g.roles.everyone.id, deny: [P.ViewChannel] },
          { id: role.id, allow: [P.ViewChannel, P.SendMessages, P.ReadMessageHistory] },
          { id: client.user.id, allow: [P.ViewChannel, P.SendMessages, P.ManageChannels] },
        ],
      });
    } else {
      await pc.permissionOverwrites.edit(g.roles.everyone, { ViewChannel: false }, { reason: 'prison setup' }).catch(() => {});
      await pc.permissionOverwrites.edit(role, { ViewChannel: true, SendMessages: true, ReadMessageHistory: true }, { reason: 'prison setup' });
    }
    d.chanId = pc.id;
    for (const ch of g.channels.cache.values()) {
      if (ch.id === pc.id || ch.isThread?.()) continue;
      try { await hideFrom(role, ch); } catch (e) { log('prison-hide', `${ch.id}: ${e.message}`); }
    }
    save();
    return { role, pc };
  }
  // رومات جديدة: تنخفي عن السجناء تلقائياً
  client.on(Events.ChannelCreate, async (ch) => {
    try {
      const d = db[ch.guild?.id];
      if (!d?.roleId || ch.id === d.chanId) return;
      const role = ch.guild.roles.cache.get(d.roleId);
      if (role) await hideFrom(role, ch);
    } catch (e) { log('prison-chan', e.message); }
  });
  /* السجل هو المرجع: المسجون ما معه إلا رتبة السجن لين !unprison (طلع ورجع • انسحبت يدوياً • انعطى رتبة ثانية) */
  async function enforce(m) {
    const d = db[m.guild.id], rec = d?.members?.[m.id];
    const role = d?.roleId && m.guild.roles.cache.get(d.roleId);
    if (!rec || !role?.editable) return;
    const roles = [...m.roles.cache.values()].filter((r) => r.id !== m.guild.id && r.id !== role.id);
    const extra = roles.filter((r) => !r.managed && r.editable).map((r) => r.id);
    if (m.roles.cache.has(role.id) && !extra.length) return;
    rec.roles = [...new Set([...rec.roles, ...extra])]; save(); // ترجع له بعد الفك
    const keep = roles.filter((r) => r.managed || !r.editable).map((r) => r.id);
    await actorctx.system(() => m.roles.set([...keep, role.id], 'prison: still active'));
  }
  const waiting = new Set();
  function later(g, uid, ms) { // مهلة: حتى ما نتعارض مع !unprison وهو ينفّذ
    const k = `${g.id}:${uid}`;
    if (!db[g.id]?.members?.[uid] || waiting.has(k)) return;
    waiting.add(k);
    setTimeout(async () => {
      waiting.delete(k);
      try { const m = g.members.cache.get(uid) || await g.members.fetch(uid).catch(() => null); if (m) await enforce(m); }
      catch (e) { log('prison-keep', e.message); }
    }, ms).unref?.();
  }
  client.on(Events.GuildMemberAdd, async (m) => {
    try { await enforce(m); } catch (e) { log('prison-rejoin', e.message); }
    later(m.guild, m.id, 8000);
  });
  client.on(Events.GuildMemberUpdate, (o, n) => later(n.guild, n.id, 4000));
  const keepAll = () => { for (const [gid, d] of Object.entries(db)) { const g = client.guilds.cache.get(gid); if (g) for (const uid of Object.keys(d.members || {})) if (g.members.cache.has(uid)) later(g, uid, 1000); } };
  setInterval(keepAll, 60000).unref?.();
  client.once(Events.ClientReady, () => { // اللي رجعوا والبوت طافي
    for (const [gid, d] of Object.entries(db)) { const g = client.guilds.cache.get(gid); if (g) for (const uid of Object.keys(d.members || {})) later(g, uid, 3000); }
  });
  const isPrisoned = (gid, uid) => !!db[gid]?.members?.[uid];

  /* ───────────── الهدف ───────────── */
  async function pickTarget(msg, args) {
    const m0 = /^<@!?(\d{17,20})>$/.exec(args[0] || '') || /^(\d{17,20})$/.exec(args[0] || '');
    let id = null, rest = args;
    if (m0) { id = m0[1]; rest = args.slice(1); } else { const ru = await refUser(msg); if (ru) id = ru.id; }
    if (!id) return { err: ':ic-warn: حدد العضو (منشن / آيدي / رد على رسالته).' };
    const member = await msg.guild.members.fetch(id).catch(() => null);
    if (!member) return { err: ':ic-cross: العضو مو موجود بالسيرفر.' };
    return { member, rest };
  }
  function guard(msg, member) {
    const g = msg.guild, sup = isSuper(msg.author.id);
    if (member.id === msg.author.id) return ':ic-cross: ما تقدر تطبقها على نفسك.';
    if (member.id === g.ownerId) return ':ic-cross: ما تقدر على مالك السيرفر.';
    if (member.id === client.user.id) return ':ic-cross: ما أقدر أطبقها على نفسي.';
    if (isSuper(member.id) && !sup) return ':ic-noentry: هذا العضو محمي.';
    if (!sup) {
      if (trust.has(g, member.id) && !trust.is(g, msg.author.id)) return ':ic-noentry: هذا العضو موثوق — محمي من العقوبات.';
      if (msg.author.id !== g.ownerId && msg.member.roles.highest.comparePositionTo(member.roles.highest) <= 0) return ':ic-cross: رتبة العضو أعلى منك أو تساوي رتبتك.';
    }
    if (!member.manageable) return ':ic-cross: رتبة البوت أقل من رتبة العضو (ارفع رتبة البوت).';
    return null;
  }

  /* ───────────── !prison ───────────── */
  RUN.prison = async (msg, args) => {
    const t = await pickTarget(msg, args);
    if (t.err) return void (await failR(msg, t.err));
    const bad = guard(msg, t.member);
    if (bad) return void (await failR(msg, bad));
    const g = msg.guild, d = G(g.id), mem = t.member;
    if (d.members[mem.id]) return void (await failR(msg, ':ic-warn: العضو مسجون أصلاً.'));
    const rr = await readReason(msg, 'prison', t.rest, false);   // نفس نظام أسباب باقي العقوبات (إلزامي/جاهزة)
    if (!rr) return;
    const reason = rr.reason;
    let setup;
    try { setup = await ensureSetup(g); } catch (e) { log('prison-setup', e.message); return void (await failR(msg, ':ic-cross: ما قدرت أجهز السجن — يحتاج البوت Manage Roles + Manage Channels.')); }
    if (setup.role.position >= g.members.me.roles.highest.position) return void (await failR(msg, ':ic-cross: رتبة Prison أعلى من رتبة البوت — حرّك رتبة البوت فوقها.'));
    const keep = [], saved = [];
    for (const r of mem.roles.cache.values()) {
      if (r.id === g.id || r.id === setup.role.id) continue;
      (r.managed || !r.editable ? keep : saved).push(r.id);
    }
    d.members[mem.id] = { roles: saved, reason, by: msg.author.id, t: Date.now() };
    save();
    try { await mem.roles.set([...keep, setup.role.id], `prison by ${msg.author.tag}: ${reason}`.slice(0, 500)); }
    catch (e) { delete d.members[mem.id]; save(); log('prison-set', e.message); return void (await failR(msg, ':ic-cross: فشل سجن العضو — تحقق من صلاحيات ورتبة البوت.')); }
    hist.record(g.id, mem.id, 'prison', msg.author.id, reason, 0);
    if (mem.voice?.channelId) await mem.voice.disconnect('prison').catch(() => {});
    await setup.pc.send({ content: `<@${mem.id}> أنت مسجون.\n**السبب:** ${reason}`, allowedMentions: { users: [mem.id] } }).catch(() => {});
    await say(msg, 'prison', payload(card({
      color: COLOR.bad, title: ':ic-noentry: تم السجن', head: `<@${mem.id}>`, thumb: mem.user.displayAvatarURL({ extension: 'png', size: 128 }),
      lines: [`:ic-scroll: **السبب:** ${reason}`, `:ic-user: **بواسطة:** <@${msg.author.id}>`],
    })));
  };

  /* ───────────── !unprison ───────────── */
  RUN.unprison = async (msg, args) => {
    const t = await pickTarget(msg, args);
    if (t.err) return void (await failR(msg, t.err));
    const g = msg.guild, d = G(g.id), mem = t.member, rec = d.members[mem.id];
    if (!rec) return void (await failR(msg, ':ic-warn: العضو مو مسجون.'));
    if (!isSuper(msg.author.id) && mem.id === msg.author.id) return void (await failR(msg, ':ic-cross: ما تقدر تفك سجنك بنفسك.'));
    const back = rec.roles.filter((id) => { const r = g.roles.cache.get(id); return r && r.editable && !r.managed; });
    const now = mem.roles.cache.filter((r) => r.id !== g.id && r.id !== d.roleId).map((r) => r.id);
    try { await actorctx.system(() => mem.roles.set([...new Set([...now, ...back])], `unprison by ${msg.author.tag}`)); }
    catch (e) { log('prison-unset', e.message); return void (await failR(msg, ':ic-cross: فشل فك السجن — تحقق من صلاحيات ورتبة البوت.')); }
    delete d.members[mem.id]; save();
    await say(msg, 'unprison', payload(card({
      color: COLOR.ok, title: ':ic-check: تم فك السجن', head: `<@${mem.id}>`,
      lines: [`:ic-user: **بواسطة:** <@${msg.author.id}>`, `:ic-tag: **رتب مرجّعة:** ${back.length}`],
    })));
  };

  /* ── فك سجن الكل (يستعملها !unprisonall من admin2.js) ── */
  const countPrisoned = (g) => Object.keys(G(g.id).members || {}).length;
  async function unprisonAll(g, tag) {
    const d = G(g.id);
    let ok = 0, bad = 0, gone = 0;
    for (const [uid, rec] of Object.entries(d.members || {})) {
      const mem = await g.members.fetch(uid).catch(() => null);
      if (!mem) { delete d.members[uid]; gone++; continue; }       // العضو طلع من السيرفر
      const back = (rec.roles || []).filter((id) => { const r = g.roles.cache.get(id); return r && r.editable && !r.managed; });
      const now = mem.roles.cache.filter((r) => r.id !== g.id && r.id !== d.roleId).map((r) => r.id);
      try { await actorctx.system(() => mem.roles.set([...new Set([...now, ...back])], `unprisonall by ${tag}`)); delete d.members[uid]; ok++; }
      catch (e) { log('unprisonall', e.message); bad++; }
      await new Promise((r) => setTimeout(r, 400));
    }
    save();
    return { ok, bad, gone };
  }

  return { isSuper, isPrisoned, countPrisoned, unprisonAll, purge: (gid) => { delete db[gid]; save(); } };
};
