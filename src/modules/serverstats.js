'use strict';
/* ═════════════ إحصائيات السيرفر (!admin ← إحصائيات السيرفر) ═════════════
 * كاتيجوري مخفية للإدارة فيها رومات صوتية، كل روم يعرض رقم ويتحدث تلقائياً.
 * ديسكورد يسمح بتغيير اسم الروم مرتين فقط كل 10 دقائق:
 * نفحص كل دقيقة، ونغيّر الاسم إذا الرقم تغيّر ومرت 5 دقائق على آخر تغيير.
 */
const {
  Events, ChannelType, PermissionFlagsBits: P, MessageFlags, ContainerBuilder, TextDisplayBuilder,
  SeparatorBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder,
  ModalBuilder, TextInputBuilder, TextInputStyle,
} = require('discord.js');

const ITEMS = {
  voice:    { ar: 'الرومات الصوتية', en: 'Voice channels', def: '🔊 Voice : {count}' },
  channels: { ar: 'عدد القنوات', en: 'Channels', def: '📁 Channel : {count}' },
  online:   { ar: 'المتصلين', en: 'Online', def: '🟢 Online : {count}' },
  members:  { ar: 'الأعضاء', en: 'Members', def: '👥 Members : {count}' },
  vc:       { ar: 'المتصلين صوتي (أعضاء)', en: 'In voice (humans)', def: '🎙️ In Voice : {count}' },
  bots:     { ar: 'البوتات', en: 'Bots', def: '🤖 Bots : {count}' },
};
const KEYS = Object.keys(ITEMS);
const VARS = ['count', ...KEYS, 'all', 'boosts', 'server'];
const WINDOW = 10 * 60000, GAP = 5 * 60000 - 5000;

module.exports = function initServerStats({ client, log, get, save, trust, langOf }) {
  const renames = new Map(); // channelId → أوقات آخر التغييرات
  const names = new Map();   // channelId → آخر اسم حطه البوت
  const chains = new Map();  // guildId → طابور (يمنع تكرار إنشاء الرومات)
  const fetched = new Map(); // guildId → آخر جلب للأعضاء
  const errors = new Map();  // guildId → آخر خطأ

  function cfg(gid) {
    const c = get(gid);
    const s = (c.sstats ||= { on: false, cat: null, items: {} });
    for (const k of KEYS) s.items[k] ||= { on: true, name: ITEMS[k].def, ch: null };
    return s;
  }
  const ownIds = (s) => new Set(KEYS.map((k) => s.items[k].ch).filter(Boolean));

  function counts(g) {
    const own = ownIds(cfg(g.id));
    const chans = [...g.channels.cache.values()].filter((c) => !own.has(c.id) && c.type !== ChannelType.GuildCategory && !c.isThread());
    const all = [...g.members.cache.values()];
    const bots = all.filter((m) => m.user.bot).length;
    return {
      voice: chans.filter((c) => c.type === ChannelType.GuildVoice || c.type === ChannelType.GuildStageVoice).length,
      channels: chans.length,
      online: process.env.NO_PRESENCE ? '—' : all.filter((m) => !m.user.bot && (g.presences.cache.get(m.id)?.status || 'offline') !== 'offline').length,
      members: Math.max(0, g.memberCount - bots),
      vc: [...g.voiceStates.cache.values()].filter((v) => v.channelId && !g.members.cache.get(v.id)?.user.bot).length,
      bots,
      all: g.memberCount,
      boosts: g.premiumSubscriptionCount || 0,
      server: g.name,
    };
  }
  const render = (tpl, key, n) => tpl.replace(/\{(\w+)\}/g, (m, v) => (v === 'count' ? String(n[key]) : VARS.includes(v) ? String(n[v]) : m)).slice(0, 100);

  function overwrites(g) {
    const me = g.members.me;
    const admins = [...g.roles.cache.values()]
      .filter((r) => r.id !== g.id && !r.managed && (r.permissions.has(P.Administrator) || r.permissions.has(P.ManageGuild)))
      .sort((a, b) => b.position - a.position).slice(0, 25);
    return [
      { id: g.id, deny: [P.ViewChannel, P.Connect] },
      { id: me.id, allow: [P.ViewChannel, P.Connect, P.ManageChannels] },
      ...admins.map((r) => ({ id: r.id, allow: [P.ViewChannel] })),
    ];
  }

  function rename(ch, name, force) {
    if (ch.name === name) return;
    const now = Date.now(), hist = (renames.get(ch.id) || []).filter((t) => now - t < WINDOW);
    if (hist.length >= 2 || (!force && hist.length && now - hist.at(-1) < GAP)) return;
    renames.set(ch.id, [...hist, now]); names.set(ch.id, name);
    ch.setName(name, 'Server stats').catch((e) => log('sstats-rename', e.message)); // بدون await حتى ما يعلّق الباقي
  }

  async function remove(g, id) {
    const ch = id && g.channels.cache.get(id);
    if (ch) await ch.delete('Server stats off');
  }

  async function run(g, force) {
    const s = cfg(g.id);
    if (!s.on) {
      for (const k of KEYS) { await remove(g, s.items[k].ch); s.items[k].ch = null; }
      const cat = s.cat && g.channels.cache.get(s.cat);
      if (cat && !g.channels.cache.some((c) => c.parentId === cat.id)) await cat.delete('Server stats off');
      s.cat = null; save(); errors.delete(g.id);
      return;
    }
    if (!g.members.me?.permissions.has(P.ManageChannels)) throw new Error('البوت يحتاج صلاحية Manage Channels');
    if (g.members.cache.size < g.memberCount && Date.now() - (fetched.get(g.id) || 0) > WINDOW) {
      fetched.set(g.id, Date.now());
      await g.members.fetch().catch((e) => log('sstats-fetch', e.message));
    }
    let cat = s.cat && g.channels.cache.get(s.cat);
    if (!cat) {
      cat = await g.channels.create({ name: '📊 Server Stats', type: ChannelType.GuildCategory, permissionOverwrites: overwrites(g), position: 0, reason: 'Server stats' });
      s.cat = cat.id; save();
    }
    for (const k of KEYS) {
      const it = s.items[k];
      let ch = it.ch && g.channels.cache.get(it.ch);
      if (!it.on) { if (ch) await remove(g, it.ch); if (it.ch) { it.ch = null; save(); } continue; }
      const name = render(it.name, k, counts(g));
      if (!ch) {
        ch = await g.channels.create({ name, type: ChannelType.GuildVoice, parent: cat.id, permissionOverwrites: overwrites(g), reason: 'Server stats' });
        it.ch = ch.id; names.set(ch.id, name); save();
      } else { names.set(ch.id, names.get(ch.id) ?? ch.name); rename(ch, name, force); }
    }
    errors.delete(g.id);
  }
  function sync(g, force = false) {
    const p = (chains.get(g.id) || Promise.resolve())
      .then(() => run(g, force))
      .catch((e) => { errors.set(g.id, e.message); log('sstats', e.message); });
    chains.set(g.id, p);
    return p;
  }

  /* ───────── اللوحة ───────── */
  const row = (...c) => new ActionRowBuilder().addComponents(...c);
  const T = (t) => new TextDisplayBuilder().setContent(t);
  function home(g, note) {
    const s = cfg(g.id), n = counts(g), en = langOf(g.id) === 'en', L = (a, e) => (en ? e : a);
    const label = (k) => ITEMS[k][en ? 'en' : 'ar'];
    const lines = KEYS.map((k) => `${s.items[k].on ? ':ic-check:' : ':ic-noentry:'} **${label(k)}** — \`${render(s.items[k].name, k, n).replace(/`/g, "'")}\``);
    const box = new ContainerBuilder().setAccentColor(0xe8642c);
    if (note) box.addTextDisplayComponents(T(note));
    box.addTextDisplayComponents(T(`## :ic-chart: ${L('إحصائيات السيرفر', 'Server Stats')}\n${L('الحالة', 'Status')}: **${s.on ? L('مفعّلة', 'On') : L('معطّلة', 'Off')}**`))
      .addSeparatorComponents(new SeparatorBuilder())
      .addTextDisplayComponents(T(lines.join('\n')))
      .addTextDisplayComponents(T(`-# ${L('المتغيرات', 'Variables')}: ${VARS.map((v) => `\`{${v}}\``).join(' ')}\n-# ${L('الأرقام تتحدث تلقائياً • ديسكورد يحدد تغيير الاسم، فكل روم يتغير مرة كل 5 دقائق تقريباً', 'Auto updates • Discord limits renames, so each channel changes about every 5 minutes')}`));
    if (errors.has(g.id)) box.addTextDisplayComponents(T(`:ic-warn: ${errors.get(g.id)}`));
    box.addActionRowComponents(row(new StringSelectMenuBuilder().setCustomId('ss:pick').setPlaceholder(L('اختر الإحصائيات المفعّلة', 'Choose enabled stats'))
      .setMinValues(0).setMaxValues(KEYS.length)
      .addOptions(KEYS.map((k) => ({ label: label(k), value: k, default: s.items[k].on })))))
      .addActionRowComponents(row(new StringSelectMenuBuilder().setCustomId('ss:name').setPlaceholder(L('تغيير اسم روم', 'Rename a channel'))
        .addOptions(KEYS.map((k) => ({ label: label(k), value: k })))))
      .addActionRowComponents(row(
        new ButtonBuilder().setCustomId('ss:toggle').setLabel(s.on ? L('تعطيل', 'Disable') : L('تفعيل', 'Enable')).setStyle(s.on ? ButtonStyle.Danger : ButtonStyle.Success),
        new ButtonBuilder().setCustomId('ss:refresh').setLabel(L('تحديث', 'Refresh')).setStyle(ButtonStyle.Secondary)));
    return { components: [box], flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } };
  }

  client.on(Events.InteractionCreate, async (i) => {
    try {
      if (!i.guild || !i.customId?.startsWith('ss:')) return;
      if (!trust.is(i.guild, i.user.id)) return void await i.reply({ content: ':ic-noentry: إحصائيات السيرفر لصاحب السيرفر والموثوقين فقط.', flags: MessageFlags.Ephemeral });
      const g = i.guild, s = cfg(g.id), [, act, key] = i.customId.split(':');
      if (act === 'name') {
        const k = i.values[0];
        return void await i.showModal(new ModalBuilder().setCustomId(`ss:save:${k}`).setTitle(ITEMS[k].ar.slice(0, 45)).addComponents(row(
          new TextInputBuilder().setCustomId('v').setLabel('اسم الروم ({count} = الرقم)').setStyle(TextInputStyle.Short)
            .setValue(s.items[k].name).setMaxLength(90).setRequired(true))));
      }
      await i.deferUpdate();
      if (act === 'toggle') s.on = !s.on;
      if (act === 'pick') for (const k of KEYS) s.items[k].on = i.values.includes(k);
      if (act === 'save' && ITEMS[key]) s.items[key].name = i.fields.getTextInputValue('v').trim() || ITEMS[key].def;
      save();
      await sync(g, true);
      await i.editReply(home(g));
    } catch (e) { log('sstats-ui', e.message); }
  });

  const tick = () => { for (const g of client.guilds.cache.values()) if (get(g.id).sstats?.on) sync(g); };
  client.once(Events.ClientReady, () => setTimeout(tick, 10000));
  setInterval(tick, 60000).unref();

  return {
    home, sync,
    status: (gid) => { const s = cfg(gid); return { on: s.on, n: KEYS.filter((k) => s.items[k].on).length }; },
    botRenamed: (id, name) => names.get(id) === name,
  };
};
