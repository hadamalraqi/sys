'use strict';
/* ═════════════ مسؤولو العقوبات (punishadmins.js) ═════════════
 * لما يكون النظام مفعّل: أي عقوبة طبّقها إداري بالبوت (ميوت • باند • سجن • تايم اوت ...) ما يقدر يفكها إلا:
 *   1) مالك السيرفر والموثوقين  2) مسؤولو هذا النوع (رتب/أشخاص)  3) مسؤولو «عام» (كل الأنواع)  4) الإداري اللي طبّقها
 * أي شخص ثاني (حتى لو أدمن) يتمنع من الفك.
 * التطبيق: cmd.js يستدعي PAX.check(msg, key, args) داخل runCommand (يغطي الكتابة والسلاش) قبل تنفيذ أوامر الفك.
 * المصدر: من طبّق العقوبة = آخر سجل من نفس النوع بـ !history (tools.js).
 * customId: pa:<action>:<userId>[:<arg>]   •   البيانات: data/punishadmins.json
 */
const fs = require('fs');
const path = require('path');
const {
  Events, ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, RoleSelectMenuBuilder, UserSelectMenuBuilder,
  MessageFlags, ContainerBuilder, TextDisplayBuilder, SeparatorBuilder, SeparatorSpacingSize,
} = require('discord.js');

module.exports = function initPunishAdmins({ client, log, trust, DATA_DIR, getHist, idsFrom, refUser }) {
  const FILE = path.join(DATA_DIR, 'punishadmins.json');
  const EPH = MessageFlags.Ephemeral, V2 = MessageFlags.IsComponentsV2;
  const NOPING = { parse: [], repliedUser: false };
  const ACCENT = 0xe8642c;

  /* key = نوع العقوبة بالبوت • hist = أنواع السجل اللي تمثّله • cmds = أوامر فكها • bulk = أوامر الفك الجماعي */
  const TYPES = [
    { key: 'ban', name: 'الباند', ic: 'hammer', hist: ['ban', 'tempban'], cmds: ['unban'] },
    { key: 'mute', name: 'الميوت الكتابي', ic: 'noentry', hist: ['mute'], cmds: ['unmute'] },
    { key: 'vmute', name: 'الميوت الصوتي', ic: 'micoff', hist: ['vmute'], cmds: ['uvmute'] },
    { key: 'vdeaf', name: 'الدفن الصوتي', ic: 'eye', hist: ['vdeaf'], cmds: ['uvdeaf'] },
    { key: 'timeout', name: 'التايم اوت', ic: 'hourglass', hist: ['timeout'], cmds: ['untimeout'] },
    { key: 'prison', name: 'السجن', ic: 'prison', hist: ['prison'], cmds: ['unprison'] },
    { key: 'down', name: 'سحب الصلاحيات', ic: 'lock', hist: ['down'], cmds: ['undown'] },
    { key: 'warn', name: 'التحذيرات', ic: 'warn', hist: ['warn'], cmds: ['clwarn'] },
  ];
  const BY_KEY = Object.fromEntries(TYPES.map((t) => [t.key, t]));
  const TYPE_OF_CMD = {};
  for (const t of TYPES) for (const c of t.cmds) TYPE_OF_CMD[c] = t.key;
  const BULK = { unbanall: ['ban'], unmuteall: ['mute', 'vmute'], unprisonall: ['prison'] };

  /* ───────── التخزين ───────── */
  let db = {};
  try { db = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { db = {}; }
  let saveT = null;
  const save = () => {
    clearTimeout(saveT);
    saveT = setTimeout(() => { try { fs.writeFileSync(FILE + '.tmp', JSON.stringify(db)); fs.renameSync(FILE + '.tmp', FILE); } catch (e) { log('punishadmins-save', e.message); } }, 300);
  };
  const grp = (c, k) => { const o = (k === 'gen' ? c.gen : (c.t[k] ||= {})); o.roles ||= []; o.users ||= []; if (k !== 'gen') o.on ??= true; return o; };
  const cfg = (gid) => {
    const c = (db[gid] ||= {});
    c.on ??= false; c.gen ||= {}; c.t ||= {};
    grp(c, 'gen'); for (const t of TYPES) grp(c, t.key);
    return c;
  };

  /* ───────── أدوات واجهة ───────── */
  const btn = (id, label, style = ButtonStyle.Secondary, dis = false) => new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style).setDisabled(!!dis);
  const row = (...c) => new ActionRowBuilder().addComponents(...c);
  const card = ({ color = ACCENT, title, lines = [], foot, rows = [] }) => {
    const b = new ContainerBuilder().setAccentColor(color);
    b.addTextDisplayComponents(new TextDisplayBuilder().setContent(`## ${title}`.slice(0, 200)));
    b.addSeparatorComponents(new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small));
    const body = lines.filter((x) => x != null).join('\n');
    if (body) b.addTextDisplayComponents(new TextDisplayBuilder().setContent(body.slice(0, 3500)));
    if (foot) b.addTextDisplayComponents(new TextDisplayBuilder().setContent(`-# ${foot}`.slice(0, 500)));
    if (rows.length) { b.addSeparatorComponents(new SeparatorBuilder().setDivider(false).setSpacing(SeparatorSpacingSize.Small)); b.addActionRowComponents(...rows); }
    return b;
  };
  const pay = (b) => ({ components: [b], flags: V2, allowedMentions: NOPING });
  const list = (ids, pre, max = 8) => (ids.length ? ids.slice(0, max).map((x) => `<${pre}${x}>`).join(' ') + (ids.length > max ? ` +${ids.length - max}` : '') : '`بدون`');
  const liveRoles = (g, ids) => ids.filter((id) => g.roles.cache.has(id)).slice(0, 25);

  /* ───────── اللوحة ───────── */
  function home(g, uid, note) {
    const c = cfg(g.id), G0 = c.gen;
    const lines = [
      note ? `${note}\n` : null,
      '• تحديد من يمكنه رفع العقوبات حتى لو لم يكن هو من طبّقها',
      '• المالك والموثوقون يمكنهم رفع جميع العقوبات تلقائياً',
      '• الإداري اللي طبّق العقوبة يقدر يفكها دائماً',
      '-# مسؤولو «عام» يمكنهم رفع أي نوع عقوبة، بلا حاجة لتحديدهم في كل نوع على حدة',
      '',
      `:ic-toggle: **الحالة:** ${c.on ? ':ic-check: مفعّل' : ':ic-noentry: معطّل'}`,
      '',
      `:ic-users: **عام (كل الأنواع)** — الرتب: ${list(G0.roles, '@&')} • الأشخاص: ${list(G0.users, '@')}`,
      ...TYPES.map((t) => { const o = c.t[t.key]; return `:ic-${t.ic}: **${t.name}**${o.on ? '' : ' *(غير مقفولة)*'} — الرتب: ${list(o.roles, '@&')} • الأشخاص: ${list(o.users, '@')}`; }),
    ];
    const sel = new StringSelectMenuBuilder().setCustomId(`pa:pick:${uid}`).setPlaceholder('اختر نوع العقوبة...')
      .addOptions([{ value: 'gen', label: 'عام (كل الأنواع)', description: `${G0.roles.length} رتبة • ${G0.users.length} شخص` },
        ...TYPES.map((t) => ({ value: t.key, label: t.name, description: `${c.t[t.key].roles.length} رتبة • ${c.t[t.key].users.length} شخص${c.t[t.key].on ? '' : ' • غير مقفولة'}` }))]);
    return pay(card({
      title: ':ic-shield: مسؤولو العقوبات', lines,
      rows: [
        row(btn(`pa:tg:${uid}`, c.on ? ':ic-noentry: تعطيل' : ':ic-check: تفعيل', c.on ? ButtonStyle.Danger : ButtonStyle.Success), btn(`pa:close:${uid}`, ':ic-cross: إغلاق')),
        row(sel),
      ],
    }));
  }
  function view(g, uid, key, note) {
    const c = cfg(g.id), gen = key === 'gen', o = gen ? c.gen : c.t[key], T = BY_KEY[key];
    const title = gen ? ':ic-users: عام (كل الأنواع)' : `:ic-${T.ic}: ${T.name}`;
    const lines = [
      note ? `${note}\n` : null,
      ...(gen ? [] : [`**حالة القفل:** ${o.on ? ':ic-check: مفعّل' : ':ic-noentry: غير مقفولة'}`, '']),
      '**المسؤولون (فك/إزالة العقوبة)**',
      `• الرتب: ${list(o.roles, '@&', 15)}`,
      `• الأشخاص: ${list(o.users, '@', 15)}`,
      '',
      gen ? '-# يقدرون يفكون أي نوع عقوبة.' : `-# يقدرون يفكون «${T.name}» فقط (مع مسؤولي «عام»). لو القفل «غير مقفولة» ينطبق عليها الفك العادي من !cmd.`,
    ];
    const rs = new RoleSelectMenuBuilder().setCustomId(`pa:r:${uid}:${key}`).setPlaceholder('اختر الرتب المسؤولة...').setMinValues(0).setMaxValues(25);
    const us = new UserSelectMenuBuilder().setCustomId(`pa:u:${uid}:${key}`).setPlaceholder('اختر الأشخاص المسؤولين...').setMinValues(0).setMaxValues(25);
    const dr = liveRoles(g, o.roles); if (dr.length) rs.setDefaultRoles(...dr);
    if (o.users.length) us.setDefaultUsers(...o.users.slice(0, 25));
    const bs = [];
    if (!gen) bs.push(btn(`pa:tt:${uid}:${key}`, o.on ? ':ic-noentry: تعطيل القفل لهذا النوع' : ':ic-check: تفعيل القفل لهذا النوع', o.on ? ButtonStyle.Danger : ButtonStyle.Success));
    bs.push(btn(`pa:clr:${uid}:${key}`, ':ic-trash: مسح المسؤولين', ButtonStyle.Secondary, !o.roles.length && !o.users.length), btn(`pa:home:${uid}`, ':ic-right: رجوع'));
    return pay(card({ title, lines, rows: [row(rs), row(us), row(...bs)] }));
  }

  client.on(Events.InteractionCreate, async (i) => {
    try {
      if (!i.guild || !i.customId?.startsWith('pa:')) return;
      const [, act, uid, arg] = i.customId.split(':');
      if (i.user.id !== uid) return void i.reply({ content: ':ic-cross: هذي اللوحة لصاحبها فقط.', flags: EPH });
      if (!trust.is(i.guild, i.user.id)) return void i.reply({ content: ':ic-noentry: مسؤولو العقوبات لصاحب السيرفر والموثوقين فقط.', flags: EPH });
      const g = i.guild, c = cfg(g.id), upd = (p) => i.update(p);
      const okKey = (k) => k === 'gen' || BY_KEY[k];

      if (act === 'tg') { c.on = !c.on; save(); return void upd(home(g, uid)); }
      if (act === 'home') return void upd(home(g, uid));
      if (act === 'close') { await i.deferUpdate().catch(() => {}); return void i.deleteReply().catch(() => {}); }
      if (act === 'pick') { const k = i.values[0]; if (!okKey(k)) return; return void upd(view(g, uid, k)); }
      if (!okKey(arg)) return;
      const o = arg === 'gen' ? c.gen : c.t[arg];
      if (act === 'r') { o.roles = [...new Set(i.values)].filter((id) => id !== g.id).slice(0, 25); save(); return void upd(view(g, uid, arg, ':ic-check: تم الحفظ.')); }
      if (act === 'u') { o.users = [...new Set(i.values)].slice(0, 25); save(); return void upd(view(g, uid, arg, ':ic-check: تم الحفظ.')); }
      if (act === 'tt' && arg !== 'gen') { o.on = !o.on; save(); return void upd(view(g, uid, arg)); }
      if (act === 'clr') { o.roles = []; o.users = []; save(); return void upd(view(g, uid, arg, ':ic-trash: تم مسح المسؤولين.')); }
    } catch (e) { log('punishadmins-ui', e.stack || e.message); try { if (!i.replied && !i.deferred) await i.reply({ content: ':ic-cross: صار خطأ.', flags: EPH }); } catch { /* */ } }
  });

  /* ───────── الفحص (يُستدعى من cmd.js قبل تنفيذ أي أمر فك) ─────────
   * يرجع: null = ما يخصه/عادي • { bypass: true } = مسؤول: يتخطى شرط صلاحية الأمر • { deny: 'نص' } = ممنوع */
  const inGrp = (m, o) => !!o && (o.users.includes(m.id) || m.roles.cache.some((r) => o.roles.includes(r.id)));
  async function check(msg, key, args) {
    const g = msg.guild, m = msg.member, c = db[g?.id];
    if (!c?.on || !m) return null;
    const bulk = BULK[key], tk = TYPE_OF_CMD[key];
    if (!bulk && !tk) return null;
    if (trust.is(g, m.id)) return null;
    const cf = cfg(g.id);
    if (bulk) {
      if (inGrp(m, cf.gen) || bulk.some((k) => cf.t[k].on && inGrp(m, cf.t[k]))) return { bypass: true };
      return { deny: ':ic-noentry: الفك الجماعي مقفول — فقط الموثوقون ومسؤولو العقوبات.' };
    }
    const o = cf.t[tk];
    if (!o.on) return null;
    if (inGrp(m, cf.gen) || inGrp(m, o)) return { bypass: true };
    const uid = idsFrom(args)[0] || (await refUser(msg))?.id;
    if (!uid) return null;                                   // الأمر نفسه يعطي خطأ «حدد العضو»
    const T = BY_KEY[tk], entries = (getHist(g.id) || {})[uid] || [];
    let e = null;
    for (let n = entries.length - 1; n >= 0; n--) if (T.hist.includes(entries[n].y)) { e = entries[n]; break; }
    if (!e) return null;                                     // ما في سجل من البوت → نظام الصلاحيات العادي
    if (e.d && e.t + e.d < Date.now()) return null;          // العقوبة انتهت أصلاً
    if (e.by === m.id || e.by === client.user.id) return null; // الإداري اللي طبّقها • أو عقوبة طبّقها البوت نفسه (حماية تلقائية)
    return { deny: `:ic-noentry: هذي العقوبة (${T.name}) مقفولة — يفكها فقط الموثوقون ومسؤولو العقوبات أو من طبّقها (<@${e.by}>).` };
  }

  return {
    home: (g, uid) => home(g, uid),
    check,
    purge: (gid) => { if (db[gid]) { delete db[gid]; save(); } },
    status: (gid) => { const c = db[gid]; const n = c ? [c.gen, ...Object.values(c.t || {})].filter((o) => o?.roles?.length || o?.users?.length).length : 0; return { on: !!c?.on, groups: n }; },
    _test: { TYPES, TYPE_OF_CMD, BULK, cfg, check },
  };
};
