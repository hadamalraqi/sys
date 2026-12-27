'use strict';
/* ═════════════ حماية الأوفلاين والمتصفح (presenceguard.js) ═════════════
 * أي عضو معه رتبة فيها Administrator:
 *   • أوفلاين (أو مخفي — البوت ما يفرّق بينهم) → تنسحب الرتبة، وترجع لما يصير أونلاين
 *   • فاتح ديسكورد من متصفح → تنسحب لين يسكر المتصفح
 * الأمر: !presence (أو /presence) لمالك السيرفر والموثوقين • البيانات: data/presenceguard.json
 */
const fs = require('fs');
const path = require('path');
const { Events, MessageFlags, PermissionFlagsBits: P, ContainerBuilder, TextDisplayBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, UserSelectMenuBuilder } = require('discord.js');
const actorctx = require('./actorctx');

const OFFLINE_WAIT = 60000; // مهلة قبل السحب (حتى ما تنسحب بسبب قطعة نت)

module.exports = function initPresenceGuard({ client, DATA_DIR, log, trust, slash, sendLog, card, who, avatarURL, langOf, get }) {
  const FILE = path.join(DATA_DIR, 'presenceguard.json');
  const HAS_PRESENCE = !process.env.NO_PRESENCE;
  let db = {};
  try { db = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch {}
  /* حفظ فوري: لو انطفى البوت لازم ما تضيع الرتب المسحوبة */
  const save = () => { try { fs.writeFileSync(FILE + '.tmp', JSON.stringify(db)); fs.renameSync(FILE + '.tmp', FILE); } catch (e) { log('presence-save', e.message); } };
  const cfg = (gid) => { const c = (db[gid] ||= {}); c.offline ??= false; c.web ??= false; c.ex ||= []; c.stash ||= {}; return c; };
  const T = (gid, ar, en) => (langOf(gid) === 'en' ? en : ar);

  const own = new Map();   // تغييرات سوّاها هذا النظام (حتى ما يتكرر لوقها)
  const locks = new Map(); // ترتيب العمليات لكل عضو
  const timers = new Map();
  const synced = new Set(); // سيرفرات وصلتنا حالات أعضائها (قبلها ما نعتبر أحد أوفلاين)
  const lock = (k, fn) => { const p = (locks.get(k) || Promise.resolve()).then(fn).catch((e) => log('presence', e.message)); locks.set(k, p); p.then(() => { if (locks.get(k) === p) locks.delete(k); }); return p; };

  /* عضو عليه سجن أو سحب صلاحيات (!down): ما نرجّع له شي لين تنفك العقوبة */
  function punished(gid, uid) {
    for (const [file, pick] of [['prison.json', (d) => d?.[gid]?.members?.[uid]], ['down.json', (d) => d?.[gid]?.[uid]]]) {
      try { if (pick(JSON.parse(fs.readFileSync(path.join(DATA_DIR, file), 'utf8')))) return true; } catch {}
    }
    return false;
  }
  const exempt = (m) => m.user.bot || m.id === m.guild.ownerId || trust.isOwner(m.id) || cfg(m.guild.id).ex.includes(m.id);
  function reason(m) {
    const c = cfg(m.guild.id), p = m.presence;
    if (!HAS_PRESENCE || exempt(m)) return null;
    if (c.offline && (!p || p.status === 'offline')) return 'offline';
    if (c.web && p?.clientStatus?.web) return 'web';
    return null;
  }

  async function report(m, ids, why) {
    const g = m.guild, c = get(g.id);
    const key = c.logs.on.pDanger && c.logs.ch.pDanger ? 'pDanger' : 'roles';
    const why2 = why === 'web' ? T(g.id, 'فاتح من متصفح', 'Signed in from a browser') : why === 'offline' ? T(g.id, 'أوفلاين', 'Offline') : T(g.id, 'رجع بشكل آمن', 'Back on a safe client');
    await sendLog(g, key, card({
      color: why ? 0xe74c3c : 0x2ecc71, thumb: avatarURL(m.user), head: who(m.user),
      title: `:ic-shield: ${why ? T(g.id, 'تم سحب رتب الإدارة مؤقتاً', 'Admin roles removed temporarily') : T(g.id, 'تم إرجاع رتب الإدارة', 'Admin roles restored')}`,
      lines: [`:ic-medal: ${ids.map((r) => `<@&${r}>`).join(' ')}`, `:ic-target: ${why2}`],
      footer: `<t:${Math.floor(Date.now() / 1000)}:f>`,
    })).catch(() => {});
  }

  const evaluate = (m, force = false) => lock(`${m.guild.id}:${m.id}`, async () => {
    const g = m.guild, c = cfg(g.id), why = force ? null : reason(m), had = c.stash[m.id];
    if (why) {
      const take = m.roles.cache.filter((r) => r.id !== g.id && !r.managed && r.editable && r.permissions.has(P.Administrator)).map((r) => r.id);
      if (!take.length) return;
      c.stash[m.id] = { roles: [...new Set([...(had?.roles || []), ...take])], why, t: Date.now() }; save();
      own.set(`${g.id}:${m.id}`, Date.now());
      try { await actorctx.system(() => m.roles.remove(take, `Kfo sys: admin ${why}`)); }
      catch (e) { if (had) c.stash[m.id] = had; else delete c.stash[m.id]; save(); throw e; }
      await report(m, take, why);
    } else if (had) {
      if (punished(g.id, m.id)) return;
      const back = had.roles.filter((id) => g.roles.cache.get(id)?.editable);
      own.set(`${g.id}:${m.id}`, Date.now());
      if (back.length) await actorctx.system(() => m.roles.add(back, 'Kfo sys: admin roles restored'));
      const left = had.roles.filter((id) => !back.includes(id) && g.roles.cache.has(id)); // رتب صارت أعلى من البوت
      if (left.length) had.roles = left; else delete c.stash[m.id];
      save();
      if (back.length) await report(m, back, null);
    }
  });

  function schedule(m) {
    const k = `${m.guild.id}:${m.id}`, c = cfg(m.guild.id);
    if (!synced.has(m.guild.id) || (!c.offline && !c.web && !c.stash[m.id])) return;
    const why = reason(m), wait = why === 'offline' ? OFFLINE_WAIT : why === 'web' ? 1000 : 5000;
    const prev = timers.get(k);
    if (prev?.why === why) return; // لا نعيد العدّاد على نفس الحالة
    clearTimeout(prev?.t);
    timers.set(k, { why, t: setTimeout(() => { timers.delete(k); const fresh = m.guild.members.cache.get(m.id); if (fresh && synced.has(m.guild.id)) evaluate(fresh); }, wait) });
  }

  const isAdminMember = (m) => m.roles.cache.some((r) => r.permissions.has(P.Administrator));
  async function sweep(g, fetch = false) {
    const c = cfg(g.id);
    if (!c.offline && !c.web && !Object.keys(c.stash).length) return;
    if (fetch || !synced.has(g.id)) {
      synced.delete(g.id);
      g.presences.cache.clear(); // حالات قديمة من قبل الانقطاع
      try { await g.members.fetch({ withPresences: HAS_PRESENCE }); } catch (e) { return void log('presence-fetch', e.message); }
      synced.add(g.id);
    }
    for (const m of g.members.cache.values()) if (c.stash[m.id] || isAdminMember(m)) schedule(m);
  }

  client.on(Events.PresenceUpdate, (o, n) => { if (n.member) schedule(n.member); });
  client.on(Events.GuildMemberUpdate, (o, n) => { if (!o.partial && n.roles.cache.size > o.roles.cache.size) schedule(n); }); // انعطى رتبة إدارة وهو أوفلاين/متصفح
  client.on(Events.GuildMemberRemove, (m) => { const c = db[m.guild.id]; if (c?.stash?.[m.id]) { delete c.stash[m.id]; save(); } }); // المطرود ما ترجع له
  let booted = false, again = null;
  client.once(Events.ClientReady, async () => { for (const g of client.guilds.cache.values()) await sweep(g, true); booted = true; });
  client.on(Events.ShardReady, () => { if (!booted) return; clearTimeout(again); again = setTimeout(async () => { for (const g of client.guilds.cache.values()) await sweep(g, true); }, 35000); });
  setInterval(() => { if (client.isReady()) for (const g of client.guilds.cache.values()) sweep(g); }, 5 * 60000).unref();

  /* ── اللوحة ── */
  const row = (...x) => new ActionRowBuilder().addComponents(...x);
  const btn = (id, label, style = ButtonStyle.Secondary) => new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style);
  function panel(g, note = '') {
    const c = cfg(g.id), s = (v) => (v ? ':ic-check:' : ':ic-noentry:'), id = g.id;
    const box = new ContainerBuilder().setAccentColor(0xe74c3c).addTextDisplayComponents(new TextDisplayBuilder().setContent([
      note, `## :ic-shield: ${T(id, 'حماية الأوفلاين والمتصفح', 'Offline & browser protection')}`,
      T(id, 'تنسحب رتب Administrator مؤقتاً وترجع تلقائياً.', 'Administrator roles are removed temporarily and restored automatically.'),
      `${s(c.offline)} **${T(id, 'حماية الأوفلاين', 'Offline protection')}**`, `${s(c.web)} **${T(id, 'حماية المتصفح', 'Browser protection')}**`,
      `**${T(id, 'رتبهم مسحوبة الآن', 'Currently removed')}:** ${Object.keys(c.stash).map((u) => `<@${u}>`).join(' ').slice(0, 1000) || '—'}`,
      `**${T(id, 'المستثنين', 'Exempt')}:** ${c.ex.map((u) => `<@${u}>`).join(' ') || '—'}`,
      HAS_PRESENCE ? '' : `:ic-warn: ${T(id, 'فعّل Presence Intent من Discord Developer Portal ثم أعد تشغيل البوت.', 'Enable the Presence Intent in the Discord Developer Portal, then restart the bot.')}`,
      `-# ${T(id, 'رتبة البوت لازم تكون فوق رتب الإدارة. المالك والبوتات مستثنين دائماً.', 'The bot role must be above admin roles. The owner and bots are always exempt.')}`,
    ].filter(Boolean).join('\n')));
    const us = new UserSelectMenuBuilder().setCustomId('pg:ex').setPlaceholder(T(id, 'المستثنين', 'Exempt members')).setMinValues(0).setMaxValues(25);
    if (c.ex.length) us.setDefaultUsers(c.ex.slice(0, 25));
    box.addActionRowComponents(row(btn('pg:offline', T(id, 'الأوفلاين', 'Offline'), c.offline ? ButtonStyle.Success : ButtonStyle.Secondary).setDisabled(!HAS_PRESENCE),
      btn('pg:web', T(id, 'المتصفح', 'Browser'), c.web ? ButtonStyle.Success : ButtonStyle.Secondary).setDisabled(!HAS_PRESENCE),
      btn('pg:restore', T(id, 'إيقاف وإرجاع الكل', 'Stop & restore all'), ButtonStyle.Danger)), row(us));
    return { components: [box], flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } };
  }
  const deny = (gid) => T(gid, ':ic-noentry: لمالك السيرفر والموثوقين فقط.', ':ic-noentry: Server owner and trusted users only.');
  async function open(msg) {
    if (!trust.is(msg.guild, msg.author.id)) return void msg.reply(deny(msg.guild.id));
    await msg.reply(panel(msg.guild));
  }
  client.on(Events.MessageCreate, (msg) => { if (msg.guild && !msg.author.bot && msg.content.trim().toLowerCase() === '!presence') open(msg).catch((e) => log('presence-cmd', e.message)); });
  slash?.panel('presence', 'حماية الأوفلاين والمتصفح (لصاحب السيرفر والموثوقين)', (msg) => open(msg).catch((e) => log('presence-cmd', e.message)));

  client.on(Events.InteractionCreate, async (i) => {
    try {
      if (!i.guild || !i.customId?.startsWith('pg:')) return;
      if (!trust.is(i.guild, i.user.id)) return void i.reply({ content: deny(i.guild.id), flags: MessageFlags.Ephemeral });
      const g = i.guild, c = cfg(g.id), act = i.customId.slice(3);
      if (act === 'open') { const view = panel(g); return void await i.reply({ ...view, flags: view.flags | MessageFlags.Ephemeral }); } // من لوحة الحماية
      await i.deferUpdate();
      if (act === 'offline' || act === 'web') { c[act] = !c[act]; save(); await sweep(g, true); }
      else if (act === 'ex') {
        c.ex = [...i.values]; save();
        for (const uid of c.ex) if (c.stash[uid]) { const m = await g.members.fetch(uid).catch(() => null); if (m) await evaluate(m, true); }
        await sweep(g);
      } else if (act === 'restore') {
        c.offline = false; c.web = false; save();
        for (const uid of Object.keys(c.stash)) { const m = await g.members.fetch(uid).catch(() => null); if (m) await evaluate(m, true); }
      }
      await i.editReply({ components: panel(g).components, flags: MessageFlags.IsComponentsV2 });
    } catch (e) { log('presence-ui', e.message); }
  });

  return {
    has: (gid, uid) => !!db[gid]?.stash?.[uid],
    isOwnChange: (gid, uid) => Date.now() - (own.get(`${gid}:${uid}`) || 0) < 15000,
    purge: (gid) => { delete db[gid]; save(); },
  };
};
