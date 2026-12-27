'use strict';
const LOGLANG = require('./loglang');
/* ═════════════ الرتب المحمية (rolelock.js) ═════════════
 * مجموعات رتب محمية: ما أحد يعطي/يسحب الرتبة إلا «المصرّح لهم» (أعضاء أو رتب) — حتى مالك السيرفر ما يقدر.
 *  - القفل المسبق: أوامر البوت (!role / !temprole / !roleall / الأوامر المخصصة / !rcreate / !myrole ...) وقوائم الرتب (رياكشن/ألوان)
 *    ما تنفّذ إعطاء/سحب رتبة محمية أصلاً إذا اللي طلبها غير مصرّح (البوت يرفض قبل التنفيذ) + لوق
 *  - أي أحد غيرهم يعطي رتبة محمية لعضو يدوياً → البوت يسحبها منه فوراً + لوق
 *  - «حماية السحب» مفعّلة وأحد غير مصرّح سحب الرتبة من عضو → البوت يرجّعها + لوق
 *  - «إضافة الرتب الجديدة تلقائياً» → أي رتبة تنشأ بالسيرفر تنضاف للمجموعة
 *  - المدراء (أعضاء فقط) يعدّلون إعدادات المجموعة عبر !mcol بدون صلاحية حذفها
 * الأوامر: !col (المالك/الموثوقون: إنشاء • تعديل • حذف)   !mcol (المدراء)
 * customId: rl:<action>:<userId>[:<groupId>]   •   البيانات: data/rolelock.json  →  { [guildId]: { groups: [...] } }
 */
const fs = require('fs');
const path = require('path');
const {
  Events, ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, RoleSelectMenuBuilder, UserSelectMenuBuilder,
  ChannelSelectMenuBuilder, ChannelType, AuditLogEvent, MessageFlags, PermissionFlagsBits: P,
  ContainerBuilder, TextDisplayBuilder, SeparatorBuilder, SeparatorSpacingSize, GuildMemberRoleManager,
} = require('discord.js');
const ctx = require('./actorctx');

module.exports = function initRoleLock({ client, log, trust, DATA_DIR, slash, langOf }) {
  const FILE = path.join(DATA_DIR, 'rolelock.json');
  const EPH = MessageFlags.Ephemeral, V2 = MessageFlags.IsComponentsV2;
  const COLOR = 0xe8642c, RED = 0xe74c3c, GREEN = 0x2ecc71;
  const NOPING = { parse: [], repliedUser: false };
  const TXT = [ChannelType.GuildText, ChannelType.GuildAnnouncement];
  const MAX_GROUPS = 25;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const safe = (fn) => (...a) => Promise.resolve(fn(...a)).catch((e) => log('rolelock', e.stack || e.message));

  /* ───────── التخزين ───────── */
  let db = {};
  try { db = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { db = {}; }
  let saveT = null;
  const save = () => {
    clearTimeout(saveT);
    saveT = setTimeout(() => { try { fs.writeFileSync(FILE + '.tmp', JSON.stringify(db)); fs.renameSync(FILE + '.tmp', FILE); } catch (e) { log('rolelock-save', e.message); } }, 300);
  };
  const groupsOf = (gid) => db[gid]?.groups || [];
  const getGroup = (gid, id) => groupsOf(gid).find((x) => x.id === id);
  const genId = () => Math.random().toString(36).slice(2, 8);
  const FIELDS = ['name', 'roles', 'users', 'authRoles', 'managers', 'log', 'protectRemoval', 'autoAdd'];
  const MFIELDS = ['roles', 'users', 'log', 'protectRemoval']; // اللي يقدر المدير يعدّله
  const cloneDraft = (g) => ({ id: g.id, name: g.name, roles: [...g.roles], users: [...g.users], authRoles: [...g.authRoles], managers: [...g.managers], log: g.log || null, protectRemoval: !!g.protectRemoval, autoAdd: !!g.autoAdd });
  const blankDraft = (name) => ({ id: null, name, roles: [], users: [], authRoles: [], managers: [], log: null, protectRemoval: false, autoAdd: false });

  /* ───────── نصوص ───────── */
  const trunc = (s, n) => { s = String(s ?? ''); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
  const rolesTxt = (a, none = '`لا يوجد`') => (a.length ? trunc(a.map((id) => `<@&${id}>`).join(' '), 900) : none);
  const usersTxt = (a, none = '`لا يوجد`') => (a.length ? trunc(a.map((id) => `<@${id}>`).join(' '), 900) : none);
  const chanTxt = (id) => (id ? `<#${id}>` : '`لا يوجد`');
  const onOff = (b) => (b ? '✅ مفعّل' : '⛔ معطّل');
  const MGR_NOTE = 'المدير (عضو فقط وليس رتبة) يقدر يعدّل إعدادات هذه المجموعة عبر `!mcol` (الرتب المحمية • المصرّح لهم • روم اللوق • حماية السحب) — بدون صلاحية حذف المجموعة نفسها. منفصل تماماً عن «المصرّح لهم» (هؤلاء فقط يعطون/يسحبون الرتب المحمية من الأعضاء).';
  const AUTH_NOTE = 'يسمح فقط بإعطاء/سحب الرتب المحمية من الأعضاء (لا يشمل تعديل إعدادات المجموعة — انظر «المدراء» بالخطوة التالية).';

  /* ───────── الصلاحيات ───────── */
  // قفل نهائي: فقط المصرّح لهم (أعضاء/رتب) يعطون ويسحبون الرتب المحمية — حتى مالك السيرفر ومالك البوت ما يُستثنون. (البوت نفسه فقط مستثنى)
  const isMaster = (g, uid) => trust.is(g, uid); // مالك السيرفر • مالك البوت • الموثوقون: يديرون المجموعات
  const isManager = (g, uid, grp) => !!grp && grp.managers.includes(uid);
  async function isAuthorized(g, grp, uid) {
    if (!uid || uid === client.user.id) return true;
    if (grp.users.includes(uid)) return true;
    if (grp.authRoles.length) {
      const m = g.members.cache.get(uid) || await g.members.fetch(uid).catch(() => null);
      if (m && m.roles.cache.some((r) => grp.authRoles.includes(r.id))) return true;
    }
    return false;
  }

  /* ───────── الواجهة: اللوحة الرئيسية + تفاصيل المجموعة ───────── */
  const btn = (id, label, style = ButtonStyle.Secondary, dis = false) => new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style).setDisabled(!!dis);
  const row = (...c) => new ActionRowBuilder().addComponents(...c);
  /* بطاقة V2: عنوان • فاصل • أسطر • (ملاحظة صغيرة) • أزرار/قوائم داخل نفس البطاقة */
  const card = ({ color = COLOR, title, lines = [], foot, rows = [] }) => {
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
  const msgCard = (color, title, text) => pay(card({ color, title, lines: [text] })); // رسالة قصيرة احترافية

  function home(g, uid, note) {
    const G = groupsOf(g.id);
    const rows = [];
    if (G.length) rows.push(row(new StringSelectMenuBuilder().setCustomId(`rl:pick:${uid}`).setPlaceholder('اختر مجموعة للتعديل أو الحذف...')
      .addOptions(G.slice(0, MAX_GROUPS).map((x) => ({ label: trunc(x.name, 100), value: x.id, description: `${x.roles.length} رتبة محمية` })))));
    rows.push(row(btn(`rl:new:${uid}`, '➕ إنشاء مجموعة', ButtonStyle.Primary, G.length >= MAX_GROUPS), btn(`rl:close:${uid}`, 'إغلاق')));
    return pay(card({
      title: '🔒 الرتب المحمية',
      lines: [note ? `${note}\n` : null, G.length ? G.map((x, k) => `**${k + 1}.** ${x.name} — \`${x.roles.length}\` رتبة محمية${x.managers.length ? ` • \`${x.managers.length}\` مدير` : ''}`).join('\n') : 'ما فيه مجموعات بعد. اضغط «إنشاء مجموعة» للبدء.'],
      foot: 'الرتبة المحمية ما يعطيها ولا يسحبها إلا المصرّح لهم فقط (يدوي أو بالأوامر) — حتى المالك. أي أحد غيرهم يُمنع أو يتم التراجع عن فعلته وينكتب باللوق.', rows,
    }));
  }

  function detail(g, grp, uid, confirm = false) {
    const r = confirm
      ? row(btn(`rl:delok:${uid}:${grp.id}`, '🗑️ نعم، احذفها', ButtonStyle.Danger), btn(`rl:pick:${uid}:${grp.id}`, 'تراجع'))
      : row(btn(`rl:edit:${uid}:${grp.id}`, '✏️ تعديل', ButtonStyle.Primary), btn(`rl:del:${uid}:${grp.id}`, '🗑️ حذف', ButtonStyle.Danger), btn(`rl:home:${uid}`, '↩️ رجوع'));
    return pay(card({
      color: confirm ? RED : COLOR, title: `🔒 مجموعة: ${grp.name}`,
      lines: [
        `**الرتب المحمية:** ${rolesTxt(grp.roles)}`, `**المصرّح لهم (أعضاء):** ${usersTxt(grp.users)}`, `**المصرّح لهم (رتب):** ${rolesTxt(grp.authRoles)}`,
        `**المدراء:** ${usersTxt(grp.managers)}`, `**روم اللوق:** ${chanTxt(grp.log)}`, `**حماية السحب:** ${onOff(grp.protectRemoval)}`,
        `**إضافة الرتب الجديدة تلقائياً:** ${onOff(grp.autoAdd)}`,
        ...(confirm ? ['', '⚠️ **متأكد تبي تحذف هذي المجموعة؟** الرتب تبقى بالسيرفر لكن تنفك الحماية عنها.'] : []),
      ], rows: [r],
    }));
  }

  /* ───────── الواجهة: خطوات المعالج (إنشاء / تعديل) ───────── */
  const W = new Map(); // `${gid}:${uid}` → { mode: create|edit|mcol, draft, step, dead, t }
  const wkey = (gid, uid) => `${gid}:${uid}`;
  setInterval(() => { const now = Date.now(); for (const [k, w] of W) if (now - w.t > 20 * 60000) { w.dead = true; W.delete(k); } }, 60000).unref?.();

  function wizLines(w, step, note) {
    const d = w.draft, lim = w.mode === 'mcol';
    const L = [`**الرتب المحمية:** ${rolesTxt(d.roles, '`غير محدد`')}`];
    if (step >= 2) { L.push(`**المصرّح لهم (أعضاء):** ${usersTxt(d.users, '`اختياري`')}`); if (!lim) L.push(`**المصرّح لهم (رتب):** ${rolesTxt(d.authRoles, '`اختياري`')}`); }
    if (step >= 3 && !lim) L.push(`**المدراء:** ${usersTxt(d.managers, '`اختياري`')}`);
    if (step >= 4) { L.push(`**روم اللوق:** ${chanTxt(d.log)}`, `**حماية السحب:** ${onOff(d.protectRemoval)}`); if (!lim) L.push(`**إضافة الرتب الجديدة تلقائياً:** ${onOff(d.autoAdd)}`); }
    if (step === 2) L.push('', AUTH_NOTE);
    if (step === 3) L.push('', MGR_NOTE);
    if (step === 4) L.push('', '-# «حماية السحب»: لو أحد غير مصرّح سحب رتبة محمية من عضو، البوت يرجّعها.');
    if (note) L.unshift(note, '');
    return L;
  }
  const live = (g, ids) => ids.filter((id) => g.roles.cache.has(id)).slice(0, 25);
  function wizComps(g, w, step, uid) {
    const d = w.draft;
    const nav = (n) => row(btn(`rl:n${n}:${uid}`, 'التالي', ButtonStyle.Primary), btn(`rl:cancel:${uid}`, 'إلغاء'));
    if (step === 1) {
      const s = new RoleSelectMenuBuilder().setCustomId(`rl:s1:${uid}`).setPlaceholder('اختر الرتب المحمية...').setMinValues(1).setMaxValues(25);
      const def = live(g, d.roles); if (def.length) s.setDefaultRoles(...def);
      return [row(s), nav(1)];
    }
    if (step === 2) {
      const u = new UserSelectMenuBuilder().setCustomId(`rl:s2u:${uid}`).setPlaceholder('اختر المستخدمين المصرّح لهم...').setMinValues(0).setMaxValues(25);
      const r = new RoleSelectMenuBuilder().setCustomId(`rl:s2r:${uid}`).setPlaceholder('اختر الرتب المصرّح لها...').setMinValues(0).setMaxValues(25);
      if (d.users.length) u.setDefaultUsers(...d.users.slice(0, 25));
      const dr = live(g, d.authRoles); if (dr.length) r.setDefaultRoles(...dr);
      return [row(u), row(r), nav(2)];
    }
    if (step === 3) {
      const u = new UserSelectMenuBuilder().setCustomId(`rl:s3:${uid}`).setPlaceholder('اختر الأعضاء الذين يقدرون يعدّلون هذه المجموعة...').setMinValues(0).setMaxValues(25);
      if (d.managers.length) u.setDefaultUsers(...d.managers.slice(0, 25));
      return [row(u), nav(3)];
    }
    const c = new ChannelSelectMenuBuilder().setCustomId(`rl:s4:${uid}`).setPlaceholder('اختر روم اللوق (اختياري)...').setChannelTypes(TXT).setMinValues(0).setMaxValues(1);
    const ch = d.log && g.channels.cache.get(d.log); if (ch) c.setDefaultChannels(ch.id);
    const tg = [btn(`rl:tr:${uid}`, `حماية السحب: ${d.protectRemoval ? 'مفعّل' : 'معطّل'}`, d.protectRemoval ? ButtonStyle.Success : ButtonStyle.Secondary)];
    if (w.mode !== 'mcol') tg.push(btn(`rl:ta:${uid}`, `إضافة الرتب الجديدة تلقائياً: ${d.autoAdd ? 'مفعّل' : 'معطّل'}`, d.autoAdd ? ButtonStyle.Success : ButtonStyle.Secondary));
    return [row(c), row(...tg), row(btn(`rl:save:${uid}`, 'حفظ', ButtonStyle.Success), btn(`rl:cancel:${uid}`, 'إلغاء'))];
  }
  const wizPayload = (g, w, step, uid, note) => pay(card({
    title: `${w.mode === 'create' ? '🔒 إنشاء مجموعة' : '🔒 تعديل مجموعة'}: ${w.draft.name}`, lines: wizLines(w, step, note),
    foot: step < 4 ? `الخطوة ${step} من 4` : 'الخطوة الأخيرة — راجع ثم اضغط حفظ', rows: wizComps(g, w, step, uid),
  }));

  /* ───────── الأسئلة الكتابية (skip / none / cancel) ───────── */
  const ids = (t) => [...new Set(String(t).match(/\d{17,20}/g) || [])];
  const CANCEL = ['cancel', 'إلغاء', 'الغاء'], SKIP = ['skip', 'تخطي'], NONE = ['none', 'مسح'];
  function promptEmbed(title, cur, body, none) {
    const tail = `\`skip\` للإبقاء${none ? '، `none` للمسح' : ''}، أو \`cancel\` للإلغاء`;
    return card({ title, lines: [`• الحالي: ${cur}`, `${body} ${tail}`] });
  }
  /* يرجع: { end } عند الإلغاء/المهلة • { skip } • { value } */
  async function ask(chan, uid, w, { embed, none, parse }) {
    for (let t = 0; t < 3; t++) {
      if (w.dead) return { end: 'dead' };
      await chan.send(pay(embed));
      const got = await chan.awaitMessages({ filter: (m) => m.author.id === uid, max: 1, time: 120000 }).then((c) => c.first()).catch(() => null);
      if (w.dead) return { end: 'dead' };
      if (!got) return { end: 'timeout' };
      const txt = got.content.trim(), l = txt.toLowerCase();
      if (CANCEL.includes(l)) return { end: 'cancel' };
      if (SKIP.includes(l)) return { skip: true };
      if (none && NONE.includes(l)) return { value: null, none: true };
      const r = await parse(txt);
      if (r.ok) return { value: r.value };
      await chan.send(msgCard(0xf1c40f, '⚠️ إدخال غير صالح', r.err));
    }
    return { end: 'cancel' };
  }
  const parsers = (g) => ({
    name: async (t) => (t.length >= 1 && t.length <= 50 ? { ok: true, value: t } : { ok: false, err: 'الاسم لازم يكون من 1 إلى 50 حرف.' }),
    roles: async (t) => {
      const v = ids(t).filter((id) => { const r = g.roles.cache.get(id); return r && id !== g.id && !r.managed; }).slice(0, 100);
      return v.length ? { ok: true, value: v } : { ok: false, err: 'ما لقيت أي رتبة صالحة (لازم تكون موجودة بالسيرفر وليست رتبة بوت/everyone). منشنها أو الصق آيديها.' };
    },
    users: async (t) => {
      const out = [];
      for (const id of ids(t).slice(0, 50)) if (g.members.cache.has(id) || await client.users.fetch(id).catch(() => null)) out.push(id);
      return out.length ? { ok: true, value: out } : { ok: false, err: 'ما لقيت أي مستخدم صالح. منشنهم أو الصق آيديهم.' };
    },
    log: async (t) => {
      const id = ids(t)[0], ch = id && g.channels.cache.get(id);
      return ch && TXT.includes(ch.type) ? { ok: true, value: ch.id } : { ok: false, err: 'ما لقيت روم كتابي بهذا الآيدي. منشن الروم أو الصق آيديه.' };
    },
  });

  function stepsFor(g, w) {
    const d = w.draft, p = parsers(g);
    const all = [
      { key: 'name', embed: promptEmbed('اسم المجموعة', `\`${d.name}\``, 'اكتب اسماً جديداً،', false), parse: p.name },
      { key: 'roles', embed: promptEmbed('آيديات الرتب المحمية (مفصولة بفاصلة)', `${rolesTxt(d.roles)}`, 'منشن الرتب أو الصق آيديها،', false), parse: p.roles },
      { key: 'users', none: true, embed: promptEmbed('آيديات المستخدمين المصرّح لهم', usersTxt(d.users), 'منشن الأعضاء أو الصق آيديهم (اختياري)،', true), parse: p.users },
      { key: 'authRoles', none: true, embed: promptEmbed('آيديات الرتب المصرّح لها', rolesTxt(d.authRoles), 'منشن الرتب أو الصق آيديها (اختياري)،', true), parse: p.roles },
      { key: 'managers', none: true, embed: promptEmbed('آيديات المدراء (أعضاء) اللي يقدرون يعدّلون هذه المجموعة', usersTxt(d.managers), `${MGR_NOTE}\nمنشن الأعضاء أو الصق آيديهم (اختياري)،`, true), parse: p.users },
      { key: 'log', none: true, embed: promptEmbed('آيدي روم اللوق', chanTxt(d.log), 'منشن الروم أو الصق آيديه (اختياري)،', true), parse: p.log },
    ];
    return w.mode === 'mcol' ? all.filter((s) => ['roles', 'users', 'log'].includes(s.key)) : all;
  }
  const endMsg = { cancel: msgCard(RED, '❌ تم الإلغاء', 'تم إلغاء العملية.'), timeout: msgCard(0xf1c40f, '⌛ انتهت المهلة', 'أُلغيت العملية. اكتب الأمر من جديد.'), dead: null };

  /* يبدأ معالج جديد (يلغي أي معالج قديم لنفس الشخص) */
  function startWizard(g, uid, mode, draft) {
    const k = wkey(g.id, uid), old = W.get(k); if (old) old.dead = true;
    const w = { mode, draft, step: 1, dead: false, t: Date.now() };
    W.set(k, w); return w;
  }
  const finish = (g, uid, w) => { if (W.get(wkey(g.id, uid)) === w) W.delete(wkey(g.id, uid)); };

  /* تعديل بالأسئلة الكتابية ثم لوحة الحفظ (تُستخدم لـ !col ← تعديل و !mcol) */
  async function runTyped(chan, g, uid, w) {
    for (const s of stepsFor(g, w)) {
      const r = await ask(chan, uid, w, s);
      if (r.end) { finish(g, uid, w); const m = endMsg[r.end]; if (m) await chan.send(m); return; }
      if (r.skip) continue;
      w.draft[s.key] = r.none ? (s.key === 'log' ? null : []) : r.value;
    }
    w.step = 4; w.t = Date.now();
    await chan.send(wizPayload(g, w, 4, uid));
  }
  /* إنشاء: اسم كتابي ثم خطوات الأزرار */
  async function runCreate(chan, g, uid) {
    const w = startWizard(g, uid, 'create', blankDraft(''));
    const r = await ask(chan, uid, w, { embed: card({ title: 'اسم المجموعة', lines: ['• اكتب اسم المجموعة الجديدة، أو `cancel` للإلغاء'] }), parse: parsers(g).name });
    if (r.end || r.skip) { finish(g, uid, w); const m = endMsg[r.end || 'cancel']; if (m) await chan.send(m); return; }
    w.draft.name = r.value; w.step = 1; w.t = Date.now();
    await chan.send(wizPayload(g, w, 1, uid));
  }

  /* ───────── الحفظ ───────── */
  function commit(g, uid, w) {
    const d = w.draft;
    if (!d.roles.length) return { err: 'لازم تحدد رتبة محمية وحدة على الأقل.' };
    if (w.mode === 'create') {
      const D = (db[g.id] ||= { groups: [] }); D.groups ||= [];
      if (D.groups.length >= MAX_GROUPS) return { err: `وصلت الحد الأقصى (${MAX_GROUPS} مجموعة).` };
      const grp = { id: genId() }; for (const f of FIELDS) grp[f] = d[f];
      D.groups.push(grp); save(); return { grp };
    }
    const grp = getGroup(g.id, d.id); if (!grp) return { err: 'المجموعة انحذفت أثناء التعديل.' };
    if (w.mode === 'mcol') { if (!isManager(g, uid, grp)) return { err: 'ما عدت مدير لهذه المجموعة.' }; for (const f of MFIELDS) grp[f] = d[f]; }
    else { if (!isMaster(g, uid)) return { err: 'ما عندك صلاحية.' }; for (const f of FIELDS) grp[f] = d[f]; }
    save(); return { grp };
  }
  function permWarn(g) {
    const me = g.members.me, w = [];
    if (!me?.permissions.has(P.ManageRoles)) w.push('Manage Roles');
    if (!me?.permissions.has(P.ViewAuditLog)) w.push('View Audit Log');
    return w.length ? `\n⚠️ البوت ينقصه صلاحية: **${w.join(' • ')}** — بدونها الحماية ما تشتغل.` : '';
  }

  /* ───────── الأوامر ───────── */
  /* يستخدمها أمر الكتابة (!col / !mcol) وأمر السلاش (/col /mcol) بنفس الصلاحيات */
  async function openCommand(msg, cmd) {
    const g = msg.guild, uid = msg.author.id, rep = (p) => msg.reply({ allowedMentions: NOPING, ...(typeof p === 'string' ? pay(card({ color: RED, title: '⛔ غير مسموح', lines: [p] })) : p) });
    if (cmd === '!col') {
      if (!isMaster(g, uid)) return void await rep('⛔ هذا الأمر لصاحب السيرفر والموثوقين فقط.');
      return void await rep(home(g, uid));
    }
    const mine = groupsOf(g.id).filter((x) => isManager(g, uid, x));
    if (!mine.length) return void await rep('⛔ أنت لست مديراً لأي مجموعة محمية. (المالك والموثوقون يستخدمون `!col`)');
    if (mine.length === 1) {
      await rep(msgCard(COLOR, `🔒 تعديل مجموعة: ${mine[0].name}`, 'أجاوب عليك بالأسئلة التالية 👇'));
      return void await runTyped(msg.channel, g, uid, startWizard(g, uid, 'mcol', cloneDraft(mine[0])));
    }
    await rep(pay(card({ title: '🔒 مجموعاتك', lines: ['اختر المجموعة اللي تبي تعدّلها:'],
      rows: [row(new StringSelectMenuBuilder().setCustomId(`rl:mpick:${uid}`).setPlaceholder('اختر مجموعة...').addOptions(mine.slice(0, 25).map((x) => ({ label: trunc(x.name, 100), value: x.id }))))] })));
  }
  client.on(Events.MessageCreate, safe(async (msg) => {
    if (!msg.guild || msg.author.bot) return;
    const cmd = msg.content.trim().toLowerCase();
    if (cmd !== '!col' && cmd !== '!mcol') return;
    await openCommand(msg, cmd);
  }));
  slash?.panel('col', 'لوحة الرتب المحمية (لصاحب السيرفر والموثوقين)', safe((msg) => openCommand(msg, '!col')));
  slash?.panel('mcol', 'تعديل مجموعاتك المحمية (للمدراء)', safe((msg) => openCommand(msg, '!mcol')));

  /* ───────── التفاعلات ───────── */
  client.on(Events.InteractionCreate, safe(async (i) => {
    if (!i.guild || !i.customId?.startsWith('rl:')) return;
    const [, act, uid, gidArg] = i.customId.split(':'), g = i.guild;
    if (i.user.id !== uid) return void await i.reply({ ...msgCard(RED, '🔒 مو لك', 'هذي اللوحة لصاحبها. اكتب `!col` (أو `!mcol`) لفتح لوحتك.'), flags: EPH | V2 });
    const warn = (c) => i.reply({ ...msgCard(0xf1c40f, '⚠️ تنبيه', c), flags: EPH | V2 });
    const gone = msgCard(0xf1c40f, '⌛ انتهت الجلسة', 'اكتب الأمر من جديد.');
    const master = () => isMaster(g, uid);

    /* — لوحة !col — */
    if (act === 'close') return void await i.update(msgCard(COLOR, '🔒 الرتب المحمية', 'تم الإغلاق.'));
    if (['home', 'pick', 'new', 'edit', 'del', 'delok'].includes(act)) {
      if (!master()) return void await warn('⛔ هذي اللوحة لصاحب السيرفر والموثوقين فقط.');
      if (act === 'home') return void await i.update(home(g, uid));
      if (act === 'new') {
        if (groupsOf(g.id).length >= MAX_GROUPS) return void await warn(`وصلت الحد الأقصى (${MAX_GROUPS} مجموعة).`);
        await i.update(msgCard(COLOR, '➕ إنشاء مجموعة جديدة', 'اكتب الاسم بالشات 👇'));
        return void await runCreate(i.channel, g, uid);
      }
      const grp = getGroup(g.id, act === 'pick' && i.isStringSelectMenu() ? i.values[0] : gidArg);
      if (!grp) return void await i.update(home(g, uid, '⚠️ المجموعة غير موجودة.'));
      if (act === 'pick') return void await i.update(detail(g, grp, uid));
      if (act === 'del') return void await i.update(detail(g, grp, uid, true));
      if (act === 'delok') { db[g.id].groups = groupsOf(g.id).filter((x) => x.id !== grp.id); save(); return void await i.update(home(g, uid, `🗑️ تم حذف مجموعة **${grp.name}**.`)); }
      await i.update(msgCard(COLOR, `✏️ تعديل مجموعة: ${grp.name}`, 'أجاوب بالأسئلة التالية 👇'));
      return void await runTyped(i.channel, g, uid, startWizard(g, uid, 'edit', cloneDraft(grp)));
    }
    /* — اختيار مجموعة لـ !mcol — */
    if (act === 'mpick') {
      const grp = getGroup(g.id, i.values?.[0]);
      if (!grp || !isManager(g, uid, grp)) return void await i.update(msgCard(RED, '⛔ غير مسموح', 'ما عدت مدير لهذه المجموعة.'));
      await i.update(msgCard(COLOR, `🔒 تعديل مجموعة: ${grp.name}`, 'أجاوب بالأسئلة التالية 👇'));
      return void await runTyped(i.channel, g, uid, startWizard(g, uid, 'mcol', cloneDraft(grp)));
    }

    /* — خطوات المعالج — */
    const w = W.get(wkey(g.id, uid));
    if (!w || w.dead) return void await i.update(gone);
    w.t = Date.now();
    const d = w.draft;
    const show = (step, note) => { w.step = step; return i.update(wizPayload(g, w, step, uid, note)); };
    if (act === 'cancel') { finish(g, uid, w); return void await i.update(msgCard(RED, '❌ تم الإلغاء', 'تم إلغاء العملية.')); }
    if (act === 's1') {
      const ok = i.values.filter((id) => { const r = g.roles.cache.get(id); return r && id !== g.id && !r.managed; });
      d.roles = ok;
      return void await show(1, ok.length < i.values.length ? '⚠️ تم تجاهل رتب البوتات/everyone (ما تنفع للحماية).' : null);
    }
    if (act === 's2u') { d.users = [...i.values]; return void await show(2); }
    if (act === 's2r') { d.authRoles = i.values.filter((id) => id !== g.id); return void await show(2); }
    if (act === 's3') { d.managers = [...i.values]; return void await show(3); }
    if (act === 's4') { d.log = i.values[0] || null; return void await show(4); }
    if (act === 'tr') { d.protectRemoval = !d.protectRemoval; return void await show(4); }
    if (act === 'ta') { if (w.mode !== 'mcol') d.autoAdd = !d.autoAdd; return void await show(4); }
    if (act === 'n1') { if (!d.roles.length) return void await warn('اختر رتبة محمية وحدة على الأقل أول.'); return void await show(2); }
    if (act === 'n2') return void await show(3);
    if (act === 'n3') return void await show(4);
    if (act === 'save') {
      if (w.mode === 'mcol' ? false : !master()) return void await warn('⛔ ما عندك صلاحية.');
      const r = commit(g, uid, w);
      if (r.err) return void await warn(`⚠️ ${r.err}`);
      finish(g, uid, w);
      const gr = r.grp;
      return void await i.update(pay(card({
        color: GREEN, title: `✅ تم ${w.mode === 'create' ? 'إنشاء' : 'حفظ'} المجموعة: ${gr.name}`,
        lines: [
          `**الرتب المحمية:** ${rolesTxt(gr.roles)}`, `**المصرّح لهم (أعضاء):** ${usersTxt(gr.users)}`, `**المصرّح لهم (رتب):** ${rolesTxt(gr.authRoles)}`,
          `**المدراء:** ${usersTxt(gr.managers)}`, `**روم اللوق:** ${chanTxt(gr.log)}`, `**حماية السحب:** ${onOff(gr.protectRemoval)}`,
          `**إضافة الرتب الجديدة تلقائياً:** ${onOff(gr.autoAdd)}`,
          (gr.users.length || gr.authRoles.length) ? null : '\n🔐 ما حددت مصرّح لهم — **محد** يقدر يعطي أو يسحب هذي الرتب (حتى المالك). أضف مصرّحين من `!col` ← تعديل.',
          permWarn(g) || null,
        ],
      })));
    }
  }));

  /* ───────── الحماية الفعلية ───────── */
  const seen = new Set();
  async function findEntry(g, memberId, roleId, kind, gk) {
    for (let n = 0; n < 4; n++) {
      await sleep(n === 0 ? 400 : 600);
      const logs = await g.fetchAuditLogs({ type: AuditLogEvent.MemberRoleUpdate, limit: 10 }).catch(() => null);
      if (!logs) return null;
      for (const e of logs.entries.values()) {
        if (e.targetId !== memberId || Date.now() - e.createdTimestamp > 20000) continue;
        if (!e.changes?.some((c) => c.key === kind && Array.isArray(c.new) && c.new.some((r) => r.id === roleId))) continue;
        const sk = `${e.id}:${roleId}:${gk}`; if (seen.has(sk)) continue;
        seen.add(sk); if (seen.size > 3000) seen.clear();
        return e;
      }
    }
    return null;
  }
  const LANG = (gid) => langOf?.(gid) || 'ar';
  async function sendLog(g, grp, box) {
    const ch = grp.log && g.channels.cache.get(grp.log);
    if (ch?.isTextBased?.()) await ch.send(pay(LOGLANG(box, LANG(g.id)))).catch((e) => log('rolelock-log', e.message));
  }
  const when = () => `<t:${Math.floor(Date.now() / 1000)}:F> • <t:${Math.floor(Date.now() / 1000)}:R>`;
  const warned = new Map();
  async function warnNoAudit(g, grp) {
    const k = `${g.id}:${grp.id}`; if (Date.now() - (warned.get(k) || 0) < 30 * 60000) return;
    warned.set(k, Date.now());
    await sendLog(g, grp, card({ color: 0xf1c40f, title: '⚠️ تنبيه الرتب المحمية', lines: [`البوت يحتاج صلاحية **View Audit Log** لمعرفة من أعطى/سحب الرتبة. بدونها ما يقدر يحمي مجموعة **${grp.name}**.`] }));
  }

  async function onChange(g, member, grp, rid, kind) {
    if (!g.members.me?.permissions.has(P.ViewAuditLog)) return void await warnNoAudit(g, grp);
    const e = await findEntry(g, member.id, rid, kind, grp.id);
    const ex = e?.executor;
    if (!ex || ex.id === client.user.id) return;
    const add = kind === '$add';
    const who = [`👤 **المنفّذ:** <@${ex.id}> \`${ex.id}\``, `🎯 **العضو:** <@${member.id}> \`${member.id}\``, `🏷️ **الرتبة:** <@&${rid}>`, `📁 **المجموعة:** ${grp.name}`];
    if (await isAuthorized(g, grp, ex.id)) { // تغيير مصرّح: نسجّله فقط
      return void await sendLog(g, grp, card({
        color: GREEN, title: add ? '✅ رتبة محمية أُعطيت (مصرّح)' : '✅ رتبة محمية سُحبت (مصرّح)',
        lines: [...who, `⚙️ **الفعل:** ${add ? 'إعطاء رتبة محمية' : 'سحب رتبة محمية'}`, '🛡️ **الحالة:** مصرّح له — بدون تدخّل من البوت'], foot: when(),
      }));
    }
    const reason = add ? `الرتب المحمية (${grp.name}): إعطاء غير مصرّح` : `الرتب المحمية (${grp.name}): سحب غير مصرّح`;
    let res;
    try { await ctx.system(() => (add ? member.roles.remove(rid, reason) : member.roles.add(rid, reason))); res = 'ok'; }
    catch (x) { res = x.code === 50013 ? 'ما عندي صلاحية — رتبة البوت لازم تكون أعلى من الرتبة المحمية' : String(x.message || x).slice(0, 100); }
    await sendLog(g, grp, card({
      color: res === 'ok' ? RED : 0xf1c40f, title: '🚫 محاولة غير مصرّح بها',
      lines: [...who, `⚙️ **الفعل:** ${add ? 'إعطاء رتبة محمية' : 'سحب رتبة محمية'}`,
        `${res === 'ok' ? '✅' : '❌'} **النتيجة:** ${res === 'ok' ? (add ? 'تم سحب الرتبة من العضو' : 'تمت إعادة الرتبة للعضو') : res}`], foot: when(),
    }));
  }

  /* ───────── القفل المسبق (أوامر البوت + القوائم) ─────────
   * أوامر البوت تنفّذ الإعطاء بحساب البوت، فسجل التدقيق يشوف «البوت» ويتجاهله. الحل: نربط كل أمر/تفاعل بصاحبه (actorctx)
   * ونعترض roles.add / roles.remove / roles.set — لو صاحب الطلب غير مصرّح والرتبة محمية → يُرفض التنفيذ قبل ما يصير. */
  const RoleLockError = (blocked) => {
    const e = new Error(`ROLE_PROTECTED: ${blocked.map((b) => b.rid).join(',')}`);
    e.code = 'ROLE_PROTECTED'; return e;
  };
  const actorSt = () => { const st = ctx.current(); return st && st.actor && st.actor !== client.user.id ? st : null; };
  const resolveIds = (mgr, x) => (x instanceof Map ? [...x.values()] : Array.isArray(x) ? x : [x]).map((r) => mgr.guild.roles.resolveId(r)).filter(Boolean);
  /* يفصل الرتب المسموحة عن الممنوعة. السحب يُمنع فقط للمجموعات المفعّل فيها «حماية السحب». */
  async function guardIds(mgr, st, kind, rids) {
    const g = mgr.guild, G = groupsOf(g.id), ok = [], blocked = [];
    for (const rid of rids) {
      let hit = null;
      for (const grp of G) {
        if (!grp.roles.includes(rid)) continue;
        if (kind === 'remove' && !grp.protectRemoval) continue;
        if (!(await isAuthorized(g, grp, st.actor))) { hit = grp; break; }
      }
      if (hit) blocked.push({ rid, grp: hit }); else ok.push(rid);
    }
    return { ok, blocked };
  }
  async function report(mgr, st, kind, blocked) {
    try {
      const g = mgr.guild, add = kind === 'add';
      st.n = (st.n || 0) + 1;
      if (st.n <= 5) for (const b of blocked) {
        await sendLog(g, b.grp, card({
          color: RED, title: '🚫 تم منع محاولة قبل التنفيذ',
          lines: [`👤 **المنفّذ:** <@${st.actor}> \`${st.actor}\``, `🎯 **العضو:** <@${mgr.member.id}> \`${mgr.member.id}\``, `🏷️ **الرتبة:** <@&${b.rid}>`, `📁 **المجموعة:** ${b.grp.name}`,
            `⚙️ **الفعل:** ${add ? 'إعطاء رتبة محمية' : 'سحب رتبة محمية'}`, '🛡️ **النتيجة:** البوت رفض التنفيذ — المنفّذ غير مصرّح له'], foot: when(),
        }));
      }
      if (!st.notified && st.channel?.send) {
        st.notified = true;
        const names = [...new Set(blocked.map((b) => `<@&${b.rid}>`))].slice(0, 5).join(' ');
        await st.channel.send(msgCard(RED, '⛔ رتبة محمية', `${names} رتبة محمية — ${add ? 'إعطاؤها' : 'سحبها'} للمصرّح لهم فقط. ما تم تنفيذ الطلب.`)).catch(() => {});
      }
    } catch (e) { log('rolelock-report', e.message); }
  }
  const P0 = GuildMemberRoleManager?.prototype;
  if (P0 && !P0.__rlPatched) {
    P0.__rlPatched = true;
    const oAdd = P0.add, oRemove = P0.remove, oSet = P0.set;
    P0.add = async function (roleOrRoles, reason) {
      const st = actorSt(); if (!st) return oAdd.call(this, roleOrRoles, reason);
      const { ok, blocked } = await guardIds(this, st, 'add', resolveIds(this, roleOrRoles));
      if (!blocked.length) return oAdd.call(this, roleOrRoles, reason);
      await report(this, st, 'add', blocked);
      if (!ok.length) throw RoleLockError(blocked);
      return oAdd.call(this, ok, reason);
    };
    P0.remove = async function (roleOrRoles, reason) {
      const st = actorSt(); if (!st) return oRemove.call(this, roleOrRoles, reason);
      const { ok, blocked } = await guardIds(this, st, 'remove', resolveIds(this, roleOrRoles));
      if (!blocked.length) return oRemove.call(this, roleOrRoles, reason);
      await report(this, st, 'remove', blocked);
      if (!ok.length) throw RoleLockError(blocked);
      return oRemove.call(this, ok, reason);
    };
    P0.set = async function (roles, reason) {
      const st = actorSt(); if (!st) return oSet.call(this, roles, reason);
      const want = new Set(resolveIds(this, roles)), cur = new Set(this.cache.keys());
      const addB = await guardIds(this, st, 'add', [...want].filter((id) => !cur.has(id)));
      const remB = await guardIds(this, st, 'remove', [...cur].filter((id) => !want.has(id)));
      if (!addB.blocked.length && !remB.blocked.length) return oSet.call(this, roles, reason);
      for (const b of addB.blocked) want.delete(b.rid);   // رتبة محمية ما تنعطى
      for (const b of remB.blocked) want.add(b.rid);      // رتبة محمية ما تنسحب
      if (addB.blocked.length) await report(this, st, 'add', addB.blocked);
      if (remB.blocked.length) await report(this, st, 'remove', remB.blocked);
      return oSet.call(this, [...want], reason);
    };
  }
  /* نربط كل رسالة/تفاعل بصاحبه — التايمرات وأحداث النظام تشتغل بدون سياق (ما تتأثر) */
  if (!client.__rlCtx) {
    client.__rlCtx = true;
    const origEmit = client.emit;
    client.emit = function (ev, ...args) {
      let st = null;
      if (ev === Events.MessageCreate) { const m = args[0]; if (m?.author && !m.author.bot) st = { actor: m.author.id, channel: m.channel }; }
      else if (ev === Events.InteractionCreate) { const i = args[0]; if (i?.user && !i.user.bot) st = { actor: i.user.id, channel: null }; }
      return st ? ctx.als.run(st, () => origEmit.call(this, ev, ...args)) : origEmit.call(this, ev, ...args);
    };
  }

  client.on(Events.GuildMemberUpdate, safe(async (o, n) => {
    if (o.partial) return;
    const g = n.guild, G = groupsOf(g.id); if (!G.length) return;
    const added = [...n.roles.cache.keys()].filter((id) => !o.roles.cache.has(id));
    const removed = [...o.roles.cache.keys()].filter((id) => !n.roles.cache.has(id));
    if (!added.length && !removed.length) return;
    for (const grp of G) {
      for (const rid of added) if (grp.roles.includes(rid)) await onChange(g, n, grp, rid, '$add');
      if (grp.protectRemoval) for (const rid of removed) if (grp.roles.includes(rid)) await onChange(g, n, grp, rid, '$remove');
    }
  }));

  /* رتبة جديدة → تنضاف تلقائياً للمجموعات المفعّل فيها الخيار */
  client.on(Events.GuildRoleCreate, safe(async (r) => {
    if (r.managed || r.id === r.guild.id) return;
    for (const grp of groupsOf(r.guild.id)) {
      if (!grp.autoAdd || grp.roles.includes(r.id)) continue;
      grp.roles.push(r.id); save();
      await sendLog(r.guild, grp, card({ title: '➕ رتبة جديدة أُضيفت للحماية', lines: [`📁 **المجموعة:** ${grp.name}`, `🏷️ <@&${r.id}> \`${r.name}\``], foot: when() }));
    }
  }));
  /* رتبة محمية انحذفت → نشيلها من المجموعة */
  client.on(Events.GuildRoleDelete, safe(async (r) => {
    for (const grp of groupsOf(r.guild.id)) {
      const had = grp.roles.includes(r.id), a = grp.authRoles.includes(r.id);
      if (!had && !a) continue;
      grp.roles = grp.roles.filter((x) => x !== r.id); grp.authRoles = grp.authRoles.filter((x) => x !== r.id); save();
      await sendLog(r.guild, grp, card({ color: 0xf1c40f, title: '🗑️ رتبة محمية انحذفت', lines: [`📁 **المجموعة:** ${grp.name}`, `🏷️ \`${r.name}\` \`${r.id}\`\n${had ? 'أُزيلت من الرتب المحمية.' : 'أُزيلت من الرتب المصرّح لها.'}${had && !grp.roles.length ? '\n⚠️ المجموعة ما عاد فيها رتب محمية.' : ''}`], foot: when() }));
    }
  }));
  /* روم اللوق انحذف */
  client.on(Events.ChannelDelete, safe(async (ch) => {
    if (!ch.guild) return;
    for (const grp of groupsOf(ch.guild.id)) if (grp.log === ch.id) { grp.log = null; save(); }
  }));

  return {
    home: (g, uid) => home(g, uid),
    purge: (gid) => { if (db[gid]) { delete db[gid]; save(); } },
    status: (gid) => ({ groups: groupsOf(gid).length, roles: groupsOf(gid).reduce((a, x) => a + x.roles.length, 0) }),
  };
};
