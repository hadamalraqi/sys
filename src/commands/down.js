'use strict';
/* ═════════════ سحب الصلاحيات (down.js) ═════════════
 *  !down <@عضو> [رقم السبب | سبب] [مدة]  ← يسحب رتب الصلاحيات من العضو (بدون مدة = دائمي)
 *  !undown <@عضو>                        ← يرجّع الرتب المسحوبة قبل انتهاء المدة
 *  - الافتراضي: يسحب أي رتبة فيها صلاحيات إدارية/إشرافية (Administrator • Manage ... • Ban/Kick/Timeout • Mention Everyone ...)
 *  - تخصيص: !cmd down ← زر «رتب السحب» ← حتى 30 رتبة (لو حددت رتب يسحب هذي فقط)
 *  - أثناء الـ down: أي رتبة مسحوبة (أو فيها صلاحيات) تنعطى للعضو بأي طريقة (أمر/ديسكورد) البوت يسحبها فوراً
 *  - ينتهي تلقائياً بانتهاء المدة (حتى لو انطفى البوت) وترجع الرتب المحفوظة
 *  - السبب الإلزامي والأسباب الجاهزة من !cmd down أو !reasons • يظهر بسجل العقوبات (!history) وبلوق العقوبات
 * البيانات: data/down.json
 */
const fs = require('fs');
const actorctx = require('../modules/actorctx');
const path = require('path');
const {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, RoleSelectMenuBuilder, StringSelectMenuBuilder, Events, MessageFlags, PermissionFlagsBits: P,
} = require('discord.js');

module.exports = function initDown(a) {
  const { client, DATA_DIR, log, DEFS, RUN, card, payload, say, failR, refUser, trust, COLOR, ts, saveLater, isAdmin, cfgOf, saveCmd, readReason, hist = { record() {} }, MODX } = a;
  const { human } = MODX.reasonTools;
  const MAX_ROLES = 30;

  /* ───────────── التخزين ───────────── */
  const FILE = path.join(DATA_DIR, 'down.json');
  let db = {};   // { gid: { uid: { roles: [ids], until, reason, by, t } } }
  try { db = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { db = {}; }
  const D = (gid) => (db[gid] ||= {});
  const save = () => saveLater('down', FILE, () => db, 500);

  /* ───────────── أي رتبة تُعتبر «فيها صلاحيات» ───────────── */
  const DANGER = ['Administrator', 'ManageGuild', 'ManageRoles', 'ManageChannels', 'ManageMessages', 'ManageNicknames', 'ManageWebhooks', 'ManageThreads',
    'ManageEvents', 'ManageGuildExpressions', 'ManageEmojisAndStickers', 'KickMembers', 'BanMembers', 'ModerateMembers', 'MentionEveryone',
    'MuteMembers', 'DeafenMembers', 'MoveMembers', 'ViewAuditLog'].filter((k) => k in P).map((k) => P[k]);
  const hasPerm = (role) => DANGER.some((b) => role.permissions.has(b));
  const cfgIds = (g) => (cfgOf(g.id, 'down').dwRoles || []).filter((id) => g.roles.cache.has(id));
  // رتب العضو اللي تنسحب: المحددة من !cmd down (لو فيه) وإلا أي رتبة فيها صلاحيات
  function stripSet(g, mem) {
    const ids = cfgIds(g), pool = mem.roles.cache.filter((r) => r.id !== g.id && !r.managed);
    return ids.length ? pool.filter((r) => ids.includes(r.id)) : pool.filter(hasPerm);
  }
  const auditReason = (msg, r) => `${r} | by ${msg.author.tag}`.slice(0, 500);

  /* ───────────── الهدف + الفحوصات ───────────── */
  async function resolveUser(msg, args) {
    const m0 = /^<@!?(\d{17,20})>$/.exec(args[0] || '') || /^(\d{17,20})$/.exec(args[0] || '');
    let id = null, rest = args;
    if (m0) { id = m0[1]; rest = args.slice(1); } else { const ru = await refUser(msg); if (ru) id = ru.id; }
    if (!id) return { err: ':ic-warn: حدد العضو (منشن / آيدي / رد على رسالته).' };
    const user = await client.users.fetch(id).catch(() => null);
    if (!user) return { err: ':ic-cross: ما لقيت العضو.' };
    return { user, rest, member: await msg.guild.members.fetch(id).catch(() => null) };
  }
  function guard(msg, t) {
    const g = msg.guild, sup = trust.isOwner(msg.author.id);
    if (trust.isOwner(t.user.id) && !sup) return ':ic-noentry: هذا العضو مالك البوت — محمي من كل شي.';
    if (t.user.id === msg.author.id) return ':ic-cross: ما تقدر تطبقها على نفسك.';
    if (t.user.id === g.ownerId) return ':ic-cross: ما تقدر على مالك السيرفر.';
    if (t.user.id === client.user.id) return ':ic-cross: ما أقدر أطبقها على نفسي.';
    if (trust.has(g, t.user.id) && !trust.is(g, msg.author.id)) return ':ic-noentry: هذا العضو موثوق — محمي من العقوبات والتعديل.';
    if (!t.member) return ':ic-cross: العضو مو موجود بالسيرفر.';
    if (!sup && msg.author.id !== g.ownerId && msg.member.roles.highest.comparePositionTo(t.member.roles.highest) <= 0) return ':ic-cross: رتبة العضو أعلى منك أو تساوي رتبتك.';
    return null;
  }

  /* ───────────── التعريفات ───────────── */
  const MR = { perm: P.ModerateMembers, permName: 'Timeout Members' };
  Object.assign(DEFS, {
    down: {
      cat: 'punish', icon: 'lock', title: 'سحب صلاحيات (down)', punish: true, ...MR, cd: 0,
      desc: 'يسحب من العضو كل رتبة فيها صلاحيات (أو الرتب اللي تحددها من !cmd down) لمدة محددة، وما أحد يقدر يرجعها له لين تنتهي المدة أو !undown. بدون مدة = دائمي. الأسباب الجاهزة وإلزامية السبب من !cmd.',
      usage: '!down <@عضو | آيدي | رد> [رقم السبب | سبب] [مدة: 10m 2h 1d 1w perm]',
      panelLines: (g) => {
        const ids = cfgIds(g);
        return [`**رتب السحب** | ${ids.length ? `\`${ids.length}\` / ${MAX_ROLES} رتبة محددة` : 'تلقائي: أي رتبة فيها صلاحيات'}`, ...(ids.length ? [`-# ${ids.slice(0, 10).map((x) => `<@&${x}>`).join(' ')}${ids.length > 10 ? ` +${ids.length - 10}` : ''}`] : [])];
      },
      panelRows: (g) => [new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('dwn:roles').setLabel(`:ic-tag: رتب السحب (${cfgIds(g).length}/${MAX_ROLES})`).setStyle(ButtonStyle.Secondary),
      )],
    },
    undown: { cat: 'punish', icon: 'check', title: 'فك سحب الصلاحيات', desc: 'يرجّع للعضو الرتب اللي انسحبت منه بـ !down قبل انتهاء المدة.', usage: '!undown <@عضو | آيدي | رد>', ...MR, cd: 0 },
  });

  /* ───────────── !down ───────────── */
  RUN.down = async (msg, args) => {
    const t = await resolveUser(msg, args);
    if (t.err) return void (await failR(msg, t.err));
    const bad = guard(msg, t);
    if (bad) return void (await failR(msg, bad));
    const g = msg.guild, d = D(g.id), mem = t.member;
    if (d[mem.id]) return void (await failR(msg, ':ic-warn: العضو عليه down أصلاً (استعمل `!undown` لفكه).'));
    const all = stripSet(g, mem), strip = all.filter((r) => r.editable);
    if (!strip.size) {
      return void (await failR(msg, all.size ? ':ic-cross: رتب العضو اللي فيها صلاحيات أعلى من رتبة البوت — ارفع رتبة البوت.' : ':ic-warn: العضو ما عنده رتب فيها صلاحيات (أو ما عنده من رتب السحب المحددة).'));
    }
    const rr = await readReason(msg, 'down', t.rest, true);
    if (!rr) return;
    const until = rr.dur ? Date.now() + rr.dur : 0;
    d[mem.id] = { roles: [...strip.keys()], until, reason: rr.reason, by: msg.author.id, t: Date.now() };
    save();
    try { await mem.roles.remove([...strip.keys()], auditReason(msg, `down: ${rr.reason}`)); }
    catch (e) { delete d[mem.id]; save(); log('down', e.message); return void (await failR(msg, ':ic-cross: فشل سحب الرتب — يحتاج البوت Manage Roles ورتبته فوق الرتب.')); }
    hist.record(g.id, mem.id, 'down', msg.author.id, rr.reason, rr.dur);
    const skipped = all.size - strip.size;
    await say(msg, 'down', payload(card({
      color: COLOR.bad, title: ':ic-lock: تم سحب الصلاحيات', head: `<@${mem.id}>`, thumb: t.user.displayAvatarURL({ extension: 'png', size: 128 }),
      lines: [
        `:ic-scroll: **السبب:** ${rr.reason}`,
        `:ic-hourglass: **المدة:** ${human(rr.dur)}`,
        `:ic-calendar: **ينتهي:** ${until ? `${ts(until)} • ${ts(until, 'R')}` : '**دائمي** (لين `!undown`)'}`,
        `:ic-tag: **الرتب المسحوبة (${strip.size}):** ${[...strip.keys()].slice(0, 15).map((x) => `<@&${x}>`).join(' ')}${strip.size > 15 ? ` +${strip.size - 15}` : ''}`,
        ...(skipped ? [`:ic-warn: **ما قدرت أسحب ${skipped} رتبة** (أعلى من رتبة البوت)`] : []),
        `:ic-user: **بواسطة:** <@${msg.author.id}>`,
      ],
    })));
  };

  /* ───────────── الفك (يدوي أو بانتهاء المدة) ───────────── */
  async function restore(g, uid, rec, why) {
    delete D(g.id)[uid]; save();                         // نحذف السجل أولاً حتى ما تمنع الحماية رجوع الرتب
    const mem = await g.members.fetch(uid).catch(() => null);
    if (!mem) return { back: 0, gone: true };
    const back = rec.roles.filter((id) => { const r = g.roles.cache.get(id); return r && r.editable && !r.managed && !mem.roles.cache.has(id); });
    if (back.length) await actorctx.system(() => mem.roles.add(back, why.slice(0, 500))).catch((e) => log('undown', e.message));  // استعادة رتب كانت مع العضو — ما تتأثر بقفل الرتب المحمية
    return { back: back.length, gone: false };
  }
  RUN.undown = async (msg, args) => {
    const t = await resolveUser(msg, args);
    if (t.err) return void (await failR(msg, t.err));
    const g = msg.guild, rec = D(g.id)[t.user.id];
    if (!rec) return void (await failR(msg, ':ic-warn: العضو ما عليه down.'));
    if (t.user.id === msg.author.id && !trust.is(g, msg.author.id)) return void (await failR(msg, ':ic-cross: ما تقدر تفك الـ down عن نفسك.'));
    const r = await restore(g, t.user.id, rec, `undown | by ${msg.author.tag}`);
    client.emit('punishLogged', g.id, t.user.id, 'undown', msg.author.id, 'فك سحب الصلاحيات يدوياً', 0);
    await say(msg, 'undown', payload(card({
      color: COLOR.ok, title: ':ic-check: تم فك سحب الصلاحيات', head: `<@${t.user.id}>`,
      lines: [`:ic-tag: **رتب مرجّعة:** \`${r.back}\``, ...(r.gone ? [':ic-warn: العضو خارج السيرفر — انحذف السجل.'] : []), `:ic-user: **بواسطة:** <@${msg.author.id}>`],
    })));
  };

  /* ───────────── انتهاء المدة (كل 20 ثانية + عند التشغيل) ───────────── */
  let sweeping = false;
  async function sweep() {
    if (sweeping) return;
    sweeping = true;
    try {
      for (const [gid, d] of Object.entries(db)) {
        const g = client.guilds.cache.get(gid);
        if (!g) continue;
        for (const [uid, rec] of Object.entries(d)) {
          if (!rec.until || rec.until > Date.now() || rec.away) continue;
          if (!(await g.members.fetch(uid).catch(() => null))) { rec.away = true; save(); continue; } // برا السيرفر: ننتظر رجوعه
          await restore(g, uid, rec, 'down expired').catch((e) => log('down-sweep', e.message));
          client.emit('punishLogged', gid, uid, 'undown', client.user.id, 'انتهت مدة سحب الصلاحيات', 0);
        }
      }
    } finally { sweeping = false; }
  }
  client.on(Events.GuildMemberAdd, (m) => { const rec = db[m.guild.id]?.[m.id]; if (rec?.away) { delete rec.away; save(); } });
  const timer = setInterval(sweep, 20000);
  timer.unref?.();
  client.once(Events.ClientReady, () => { sweep().catch(() => {}); });

  /* ───────────── الحماية: ما أحد يرجّع الرتب أثناء الـ down ───────────── */
  client.on(Events.GuildMemberUpdate, async (o, n) => {
    try {
      const rec = db[n.guild.id]?.[n.id];
      if (!rec || o.partial) return;
      const g = n.guild, ids = cfgIds(g);
      const added = n.roles.cache.filter((r) => !o.roles.cache.has(r.id));
      const block = added.filter((r) => r.id !== g.id && !r.managed && r.editable && (rec.roles.includes(r.id) || (ids.length ? ids.includes(r.id) : hasPerm(r))));
      if (!block.size) return;
      await n.roles.remove([...block.keys()], 'down active: عضو عليه سحب صلاحيات');
      log('down', `منعت رجوع ${block.size} رتبة للعضو ${n.id} (عليه down)`);
    } catch (e) { log('down-guard', e.message); }
  });

  /* ═════════════ لوحة «رتب السحب» (زر داخل !cmd down) ═════════════ */
  const V2 = MessageFlags.IsComponentsV2;
  function rolesPanel(g, note) {
    const c = cfgOf(g.id, 'down');
    c.dwRoles = (c.dwRoles || []).filter((id) => g.roles.cache.has(id));
    const list = c.dwRoles;
    const rows = [new ActionRowBuilder().addComponents(new RoleSelectMenuBuilder().setCustomId('dwn:add').setPlaceholder('أضف رتب للسحب (تنضاف للقائمة)...').setMinValues(1).setMaxValues(25))];
    if (list.length) {
      rows.push(new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId('dwn:del').setPlaceholder('احذف رتب من القائمة...').setMinValues(1)
        .setMaxValues(Math.min(25, list.length)).addOptions(list.slice(0, 25).map((id) => ({ label: g.roles.cache.get(id).name.slice(0, 100), value: id })))));
    }
    rows.push(new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('dwn:clr').setLabel(':ic-trash: مسح الكل (رجوع للتلقائي)').setStyle(ButtonStyle.Danger).setDisabled(!list.length)));
    return payload(card({
      color: COLOR.main, title: ':ic-tag: رتب السحب (!down)', head: list.length ? `**${list.length}** / ${MAX_ROLES} رتبة محددة` : 'ما حددت رتب — الوضع التلقائي',
      lines: [
        ...(note ? [note, ''] : []),
        ...(list.length ? list.map((id) => `<@&${id}>`) : ['*الوضع التلقائي: يسحب أي رتبة فيها صلاحيات (إدارة • طرد • باند • تايم اوت • منشن الكل ...).*']),
        '', `-# لو حددت رتب، البوت يسحب هذي الرتب فقط. الحد ${MAX_ROLES} رتبة • الرتب اللي فوق رتبة البوت ما تنسحب`,
      ],
      rows,
    }));
  }
  client.on(Events.InteractionCreate, async (i) => {
    try {
      if (!i.guild || !i.customId?.startsWith('dwn:')) return;
      const g = i.guild;
      if (!(isAdmin(i.member) || trust.is(g, i.user.id))) return void (await i.reply({ content: ':ic-noentry: لصاحب السيرفر والموثوقين والأدمن فقط.', flags: 64 }));
      const c = cfgOf(g.id, 'down');
      c.dwRoles ||= [];
      const id = i.customId;
      if (id === 'dwn:roles') return void (await i.reply({ ...rolesPanel(g), flags: 64 | V2 }));
      let note = '';
      if (id === 'dwn:add') {
        let added = 0, capped = false, skipped = 0;
        for (const rid of i.values) {
          const r = g.roles.cache.get(rid);
          if (!r || r.id === g.id || r.managed) { skipped++; continue; }
          if (c.dwRoles.includes(rid)) continue;
          if (c.dwRoles.length >= MAX_ROLES) { capped = true; break; }
          c.dwRoles.push(rid); added++;
        }
        note = `:ic-check: انضاف \`${added}\`${capped ? ` • وصلت الحد (${MAX_ROLES})` : ''}${skipped ? ` • تجاهلت \`${skipped}\` (رتبة بوت/everyone)` : ''}`;
      } else if (id === 'dwn:del') {
        c.dwRoles = c.dwRoles.filter((x) => !i.values.includes(x));
        note = `:ic-trash: انحذف \`${i.values.length}\` من القائمة.`;
      } else if (id === 'dwn:clr') {
        c.dwRoles = [];
        note = ':ic-trash: تم المسح — رجع الوضع التلقائي.';
      } else return;
      saveCmd();
      await i.update(rolesPanel(g, note));
    } catch (e) { log('down-ui', e.message); }
  });

  return { purge: (gid) => { delete db[gid]; save(); } };
};
