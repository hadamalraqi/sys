'use strict';
/* ═════════════ رتب الألوان (colors.js) ═════════════
 * نظام رتب ألوان مخصصة للأعضاء (!admin ← رتب الألوان  •  !colors)
 *  - قوالب جاهزة (10 / 15 / 24 لون): البوت ينشئ الرتب تلقائياً ويرفعها تحت رتبة البوت مباشرة
 *  - إعداد مخصص: إضافة لون جديد (اسم + HEX) أو رتبة موجودة • ترتيب • تعديل • حذف
 *  - صورة الرسالة: خلفية + رسم تلقائي (مربعات مرقّمة) | صورة جاهزة بلا رسم | بلا صورة
 *  - القائمة: نص القائمة • رسالة النجاح ({color} {number} {hex} {role} {user}) • إزالة الألوان الأخرى • حذف رسائل الشات
 *  - البيانات: guilds.json ← c.col  •  الصور: data/colors/
 * قائمة الأعضاء العامة customId = cl:pick  •  لوحات التحكم تبدأ بـ w:cl: والمودالات w:modal:cl_*
 */
const fs = require('fs');
const path = require('path');
const {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, ChannelSelectMenuBuilder, RoleSelectMenuBuilder,
  ModalBuilder, TextInputBuilder, TextInputStyle, ChannelType, ContainerBuilder, TextDisplayBuilder, SeparatorBuilder,
  SeparatorSpacingSize, MediaGalleryBuilder, MediaGalleryItemBuilder, AttachmentBuilder, MessageFlags, PermissionFlagsBits: P, Events,
} = require('discord.js');
const { createCanvas, loadImage } = require('@napi-rs/canvas');

module.exports = function initColors({ client, log, raw, save, DATA_DIR, fetchBuf, enqueue }) {
  const EPH = MessageFlags.Ephemeral;
  const V2F = MessageFlags.IsComponentsV2;
  const DIR = path.join(DATA_DIR, 'colors');
  try { fs.mkdirSync(DIR, { recursive: true }); } catch {}
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const MAX_COLORS = 25, MAX_IMG = 8 * 1048576;
  const TXT = [ChannelType.GuildText, ChannelType.GuildAnnouncement];

  /* ───────── أدوات الواجهة (V2) ───────── */
  const row = (...x) => new ActionRowBuilder().addComponents(...x);
  const T = (t) => new TextDisplayBuilder().setContent(String(t).slice(0, 3500));
  const SEP = (d = true) => new SeparatorBuilder().setDivider(d).setSpacing(SeparatorSpacingSize.Small);
  const BOX = () => new ContainerBuilder().setAccentColor(0xffffff);
  const btn = (id, label, style = ButtonStyle.Secondary, dis = false) => new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style).setDisabled(!!dis);
  const gal = (name) => new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL(`attachment://${name}`));
  const trunc = (s, n) => { s = String(s ?? ''); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
  const stOn = (b) => (b ? ':ic-check:' : ':ic-noentry:');
  const out = (box, files = []) => ({ components: [box], files, attachments: [], flags: V2F, allowedMentions: { parse: [] } });
  const textInput = (id, label, { style = TextInputStyle.Short, max = 100, value, required = true, ph } = {}) => {
    const t = new TextInputBuilder().setCustomId(id).setLabel(label).setStyle(style).setMaxLength(max).setRequired(required);
    if (value) t.setValue(String(value).slice(0, max));
    if (ph) t.setPlaceholder(ph);
    return row(t);
  };
  function head(title, sub, stat, note) {
    const b = BOX();
    if (note) b.addTextDisplayComponents(T(note)).addSeparatorComponents(SEP(false));
    b.addTextDisplayComponents(T(`## ${title}`)).addSeparatorComponents(SEP()).addTextDisplayComponents(T(`${sub}${stat ? `\n-# ${stat}` : ''}`));
    return b;
  }
  const backBtn = (to = 'home') => btn(`w:cl:go:${to}`, ':ic-left: رجوع');

  /* ───────── البيانات ───────── */
  const colCfg = (c) => {
    const C = (c.col ||= {});
    C.enabled ??= false; C.ch ??= null; C.imgMode ??= 'auto';
    C.ph ??= 'اختر لونك...';
    C.ok ??= ':ic-check: تم تغيير لونك إلى **{color}**!';
    C.removeOthers ??= true;
    C.autoDel ||= { on: false, sec: 10 };
    C.colors ||= []; C.dirty ??= false;
    return C;
  };
  const touch = (C) => { if (C.mid) C.dirty = true; };
  const nm = (e, k) => e.n || String(k + 1);
  const bgFile = (gid) => path.join(DIR, `${gid}-bg.png`);
  const readyFile = (gid, ext) => path.join(DIR, `${gid}-ready.${ext}`);
  const rmReady = (gid) => { for (const x of ['png', 'jpg', 'webp', 'gif']) fs.rmSync(readyFile(gid, x), { force: true }); };
  const bgBuf = (gid) => { try { return fs.readFileSync(bgFile(gid)); } catch { return null; } };
  const readyBuf = (gid, C) => { try { return C.ready ? fs.readFileSync(readyFile(gid, C.ready)) : null; } catch { return null; } };

  /* ───────── الألوان ───────── */
  const parseHex = (s) => {
    let h = String(s || '').trim().replace(/^#/, '');
    if (/^[0-9a-f]{3}$/i.test(h)) h = h.split('').map((x) => x + x).join('');
    return /^[0-9a-f]{6}$/i.test(h) ? '#' + h.toUpperCase() : null;
  };
  // ديسكورد يعتبر اللون 0 = «بدون لون»، فالأسود الصافي نحوّله لأقرب أسود يظهر فعلاً
  const roleInt = (hex) => { const v = parseInt(hex.slice(1), 16); return v === 0 ? 0x010101 : v; };
  const hex2rgb = (h) => [1, 3, 5].map((k) => parseInt(h.slice(k, k + 2), 16));
  const lum = (h) => { const [r, g, b] = hex2rgb(h); return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255; };
  function hsl(h, s, l) {
    s /= 100; l /= 100;
    const k = (n) => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
    const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
    return '#' + [f(0), f(8), f(4)].map((x) => Math.round(x * 255).toString(16).padStart(2, '0')).join('').toUpperCase();
  }

  /* ───────── القوالب الجاهزة ───────── */
  const CLASSIC = ['#D3D3D3', '#808080', '#000000', '#000080', '#44107A', '#6FC37F', '#F4C23D', '#CC3344', '#5CCBCF', '#4F6BDB',
    '#2B1414', '#F8C8DC', '#4A4AE0', '#14283C', '#9B6BC0', '#3F5F35', '#9BB03A', '#E0362A', '#2E90FA', '#0A21D8',
    '#111111', '#5A2A2A', '#3A5050', '#B03A80', '#B8602F'];
  const HAND10 = {
    pastel: ['#F8D0DC', '#FCECC0', '#CCE4CC', '#BCE0F4', '#D0C8E8', '#F8CCC0', '#F0C0D4', '#B8D8D8', '#DCC0E4', '#DDE8C8'],
    dark: ['#1E1E30', '#1A2038', '#1A3260', '#30203A', '#222222', '#3C1006', '#1F4A1A', '#30305A', '#26403A', '#2A1E1C'],
    neon: ['#7CFC3C', '#E8334A', '#5CEAF2', '#F02C9C', '#F8F840', '#F0662C', '#A820F0', '#6EF7C4', '#F030F0', '#9DF2FF'],
  };
  const KINDS = { classic: 'كلاسيكي متنوع', pastel: 'باستيل فاتح', dark: 'غامق وعميق', neon: 'نيون زاهي' };
  const SL = { pastel: [60, 85], dark: [45, 22], neon: [100, 55] };
  const palette = (kind, n) => {
    if (kind === 'classic') return CLASSIC.slice(0, n);
    if (n === 10) return HAND10[kind];
    return Array.from({ length: n }, (_, i) => hsl((i * 360 / n + 8) % 360, SL[kind][0], SL[kind][1]));
  };
  const TPLS = [10, 15, 24].flatMap((n) => Object.keys(KINDS).map((k) => ({ id: `${k}${n}`, kind: k, n, name: KINDS[k], hex: palette(k, n) })));

  /* ───────── الرسم ───────── */
  const NUMF = '"FyDejaVuB", "FyTajawalXB", sans-serif';
  const ARF = '"FyTajawalXB", "FyDejaVuB", sans-serif';

  // شبكة مربعات الألوان المرقّمة (10 بالصف، والصف الأخير يتوسّط) — بدون خلفية = شفافة
  async function renderGrid(hexes, bg) {
    const n = hexes.length, cols = Math.min(n, 10), rows = Math.ceil(n / 10);
    let img = null;
    if (bg) { try { img = await loadImage(bg); } catch {} }
    let W, H, cell, gap, pad;
    if (img) {
      const k = Math.min(1, 1600 / Math.max(img.width, img.height));
      W = Math.max(200, Math.round(img.width * k)); H = Math.max(120, Math.round(img.height * k));
      pad = Math.round(Math.min(W, H) * 0.06);
      cell = Math.floor(Math.min(120, (W - 2 * pad) / (cols + (cols - 1) * 0.18), (H - 2 * pad) / (rows + (rows - 1) * 0.18)));
      cell = Math.max(24, cell); gap = Math.round(cell * 0.18);
    } else { cell = 88; gap = 16; pad = 36; W = cols * cell + (cols - 1) * gap + pad * 2; H = rows * cell + (rows - 1) * gap + pad * 2; }
    let cv, x;
    if (img) { cv = createCanvas(W, H); x = cv.getContext('2d'); x.drawImage(img, 0, 0, W, H); }
    else ({ cv, x } = require('./kfobg').frame(W, H));
    const gridH = rows * cell + (rows - 1) * gap, y0 = Math.round((H - gridH) / 2);
    x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = `${Math.round(cell * 0.42)}px ${NUMF}`;
    hexes.forEach((hx, i) => {
      const r = Math.floor(i / 10), inRow = r === rows - 1 ? n - r * 10 : 10;
      const rowW = inRow * cell + (inRow - 1) * gap, px = Math.round((W - rowW) / 2) + (i % 10) * (cell + gap), py = y0 + r * (cell + gap);
      x.beginPath(); x.roundRect(px, py, cell, cell, cell * 0.16); x.fillStyle = hx; x.fill();
      x.lineWidth = 2; x.strokeStyle = 'rgba(255,255,255,0.22)'; x.stroke();
      const light = lum(hx) > 0.6;
      x.lineWidth = Math.max(2, cell * 0.06); x.strokeStyle = light ? 'rgba(255,255,255,0.55)' : 'rgba(0,0,0,0.45)';
      x.fillStyle = light ? '#111111' : '#FFFFFF';
      x.strokeText(String(i + 1), px + cell / 2, py + cell / 2 + 2); x.fillText(String(i + 1), px + cell / 2, py + cell / 2 + 2);
    });
    return cv.encode('png');
  }
  // معاينة قائمة القوالب (بطاقة لكل قالب: العنوان يمين + دوائر الألوان، اللون 1 أقصى اليمين)
  async function renderTplList(list) {
    const W = 1000, px = 36, d = 44, g = 14, perMax = Math.floor((W - 2 * px + g) / (d + g));
    const cards = list.map((t) => { const rows = Math.ceil(t.n / perMax); return { t, rows, per: Math.ceil(t.n / rows), h: 28 + 36 + 16 + rows * d + (rows - 1) * g + 28 }; });
    const H = cards.reduce((s, c) => s + c.h + 16, 0);
    const { cv, x } = require('./kfobg').frame(W, H);
    let y = 0;
    for (const c of cards) {
      x.beginPath(); x.roundRect(0, y, W, c.h, 28); x.fillStyle = '#000000'; x.fill(); x.lineWidth = 2; x.strokeStyle = '#333333'; x.stroke();
      x.textBaseline = 'middle'; x.textAlign = 'right'; x.fillStyle = '#ffffff'; x.font = `32px ${ARF}`; x.fillText(c.t.name, W - px, y + 28 + 18);
      x.textAlign = 'left'; x.fillStyle = '#999999'; x.font = `24px ${ARF}`; x.fillText(`${c.t.n} ألوان`, px, y + 28 + 18);
      c.t.hex.forEach((hx, i) => {
        const r = Math.floor(i / c.per), j = i % c.per;
        const cx = W - px - d / 2 - j * (d + g), cy = y + 28 + 36 + 16 + d / 2 + r * (d + g);
        x.beginPath(); x.arc(cx, cy, d / 2, 0, Math.PI * 2); x.fillStyle = hx; x.fill(); x.lineWidth = 2; x.strokeStyle = 'rgba(255,255,255,0.18)'; x.stroke();
      });
      y += c.h + 16;
    }
    return cv.encode('png');
  }
  async function renderSwatch(hx, num) {
    const cv = createCanvas(220, 120), x = cv.getContext('2d');
    x.beginPath(); x.roundRect(4, 4, 212, 112, 22); x.fillStyle = hx; x.fill(); x.lineWidth = 3; x.strokeStyle = 'rgba(255,255,255,0.25)'; x.stroke();
    x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = `54px ${NUMF}`; x.fillStyle = lum(hx) > 0.6 ? '#111111' : '#FFFFFF'; x.fillText(String(num), 110, 64);
    return cv.encode('png');
  }

  /* ───────── فحص الأمان ───────── */
  const DANGER = [P.Administrator, P.ManageGuild, P.ManageRoles, P.ManageChannels, P.ManageWebhooks, P.BanMembers, P.KickMembers,
    P.ManageMessages, P.ModerateMembers, P.MentionEveryone, P.ManageNicknames, P.ViewAuditLog, P.ManageGuildExpressions, P.MoveMembers, P.MuteMembers, P.DeafenMembers].filter(Boolean);
  function roleProblem(guild, role) {
    if (!role) return 'الرتبة غير موجودة (انحذفت؟)';
    if (role.id === guild.id) return 'ما تنفع رتبة @everyone';
    if (role.managed) return 'هذي رتبة بوت/تكامل ما تنعطى يدوياً';
    if (DANGER.some((f) => role.permissions.has(f))) return 'فيها صلاحيات إدارية/خطيرة — ممنوعة كرتبة لون (أمان السيرفر)';
    const me = guild.members.me;
    if (!me?.permissions.has(P.ManageRoles)) return 'البوت يحتاج صلاحية Manage Roles';
    if (me.roles.highest.comparePositionTo(role) <= 0) return 'رتبة البوت لازم تكون أعلى من هذي الرتبة';
    return null;
  }
  const PN = new Map([[P.ViewChannel, 'View Channel'], [P.SendMessages, 'Send Messages'], [P.AttachFiles, 'Attach Files'], [P.ManageMessages, 'Manage Messages']]);
  function issues(guild, C) {
    const a = [], me = guild.members.me;
    if (!me?.permissions.has(P.ManageRoles)) a.push('البوت يحتاج صلاحية **Manage Roles**.');
    if (C.ch) {
      const ch = guild.channels.cache.get(C.ch);
      if (!ch) a.push('قناة الألوان محذوفة — اختر قناة جديدة.');
      else {
        const pm = ch.permissionsFor(me), need = [P.ViewChannel, P.SendMessages];
        if (C.imgMode !== 'none') need.push(P.AttachFiles);
        const miss = need.filter((f) => !pm?.has(f)).map((f) => PN.get(f));
        if (miss.length) a.push(`ينقص البوت في <#${C.ch}>: **${miss.join(' • ')}**`);
        if (C.autoDel.on && !pm?.has(P.ManageMessages)) a.push(`حذف رسائل الشات يحتاج **Manage Messages** في <#${C.ch}>.`);
      }
    }
    const bad = C.colors.filter((e) => roleProblem(guild, guild.roles.cache.get(e.r))).length;
    if (bad) a.push(`\`${bad}\` لون فيه مشكلة بالرتبة (ارفع رتبة البوت فوقها أو أعد إنشاءها).`);
    if (C.dirty) a.push('فيه تغييرات لم تُنشر — اضغط «تحديث الرسالة».');
    return a;
  }

  /* ───────── اللوحات ───────── */
  const IM = { auto: 'خلفية + رسم تلقائي', ready: 'صورة جاهزة (بلا رسم)', none: 'بلا صورة' };
  const SECS = [[5, '5 ثواني'], [10, '10 ثواني'], [30, '30 ثانية'], [60, 'دقيقة'], [300, '5 دقائق'], [600, '10 دقائق']];
  const secLabel = (s) => (SECS.find((x) => x[0] === s) || [s, `${s} ثانية`])[1];
  const msgLink = (g, C) => (C.mid && C.mch ? `https://discord.com/channels/${g.id}/${C.mch}/${C.mid}` : null);

  function vHome(guild, C, note) {
    const n = C.colors.length, b = head(':ic-palette: رتب الألوان', 'نظام رتب ألوان مخصصة للأعضاء', `الألوان | \`${n}/${MAX_COLORS}\``, note);
    const link = msgLink(guild, C);
    const lines = [
      `${stOn(C.enabled)} **النظام** — ${C.enabled ? 'مفعّل' : 'معطّل'}`,
      `:ic-hash: **القناة** — ${C.ch ? `<#${C.ch}>` : 'لم تُحدَّد بعد'}`,
      `:ic-image: **الصورة** — ${IM[C.imgMode]}`,
      `:ic-medal: **الألوان** — \`${n}\` لون • الإزالة التلقائية للأخرى: ${C.removeOthers ? 'نعم' : 'لا'}`,
      `:ic-sendmail: **الرسالة** — ${link ? `[منشورة](${link})${C.dirty ? ' (تحتاج تحديث)' : ''}` : 'لم تُرسل بعد'}`,
    ];
    b.addSeparatorComponents(SEP(false)).addTextDisplayComponents(T(lines.join('\n')));
    const al = issues(guild, C);
    if (al.length) b.addTextDisplayComponents(T(`:ic-warn: **تنبيهات**\n${al.join('\n').slice(0, 900)}`));
    const ch = new ChannelSelectMenuBuilder().setCustomId('w:cl:ch').setPlaceholder('قناة رتب الألوان (اختر قناة)').setChannelTypes(TXT);
    if (C.ch && guild.channels.cache.has(C.ch)) ch.setDefaultChannels(C.ch);
    b.addActionRowComponents(row(
      btn('w:cl:tog', C.enabled ? ':ic-noentry: تعطيل' : ':ic-check: تفعيل', C.enabled ? ButtonStyle.Danger : ButtonStyle.Success),
      btn('w:cl:pub', C.mid ? ':ic-refresh: تحديث الرسالة' : ':ic-sendmail: إرسال رسالة الألوان', ButtonStyle.Primary, !C.ch || !n)))
      .addActionRowComponents(row(ch))
      .addActionRowComponents(row(
        btn('w:cl:go:tpl:10', ':ic-palette: قوالب جاهزة', ButtonStyle.Primary),
        btn('w:cl:go:col', `:ic-medal: الألوان (${n})`),
        btn('w:cl:go:img', ':ic-image: الصورة'),
        btn('w:cl:go:msg', ':ic-scroll: القائمة والرسائل')));
    return out(b);
  }

  async function vTpl(C, filter, note) {
    const list = TPLS.filter((t) => filter === 'all' || t.n === Number(filter));
    const b = head(':ic-palette: قوالب جاهزة', 'اختر قالباً وسيُنشئ البوت رتب الألوان تلقائياً', `القوالب | \`${list.length}\``, note);
    const png = await enqueue(() => renderTplList(list));
    b.addMediaGalleryComponents(gal('tpl.png'))
      .addActionRowComponents(row(...['10', '15', '24', 'all'].map((f) => btn(`w:cl:go:tpl:${f}`, f === 'all' ? 'الكل' : `${f} ألوان`, f === filter ? ButtonStyle.Primary : ButtonStyle.Secondary))))
      .addActionRowComponents(row(new StringSelectMenuBuilder().setCustomId('w:cl:tpick').setPlaceholder('اختر قالباً...')
        .addOptions(list.map((t) => ({ label: `${t.name} · ${t.n} ألوان`, value: t.id, description: `ينشئ ${t.n} رتبة` })))))
      .addActionRowComponents(row(backBtn()));
    return out(b, [new AttachmentBuilder(png, { name: 'tpl.png' })]);
  }

  async function vTplConfirm(C, tid) {
    const t = TPLS.find((x) => x.id === tid);
    if (!t) return vTpl(C, '10', ':ic-warn: القالب غير موجود.');
    const png = await enqueue(() => renderGrid(t.hex));
    const b = head(`:ic-palette: ${t.name}`, `${t.n} ألوان • سيُنشئ البوت \`${t.n}\` رتبة بأسماء مرقّمة ويرفعها تحت رتبته مباشرة`, null);
    if (C.colors.length) b.addTextDisplayComponents(T(`:ic-warn: **سيتم استبدال الألوان الحالية** (\`${C.colors.length}\`) — الرتب التي أنشأها البوت سابقاً ستُحذف، والرتب الموجودة التي أضفتها تبقى كما هي لكن تُزال من القائمة.`));
    b.addMediaGalleryComponents(gal('tplc.png'))
      .addActionRowComponents(row(btn(`w:cl:tpla:${t.id}`, ':ic-check: استخدام القالب', ButtonStyle.Success), btn(`w:cl:go:tpl:${t.n}`, ':ic-left: رجوع')));
    return out(b, [new AttachmentBuilder(png, { name: 'tplc.png' })]);
  }

  async function vCol(guild, C, note) {
    const n = C.colors.length, b = head(':ic-medal: رتب الألوان', 'الألوان التي يختار منها الأعضاء', `الألوان | \`${n}/${MAX_COLORS}\``, note);
    const files = [];
    if (n) {
      syncHex(guild, C);
      const png = await enqueue(() => renderGrid(C.colors.map((e) => e.h), C.imgMode === 'auto' ? bgBuf(guild.id) : null));
      files.push(new AttachmentBuilder(png, { name: 'cols.png' }));
      b.addMediaGalleryComponents(gal('cols.png'));
      b.addTextDisplayComponents(T(C.colors.map((e, k) => `\`${k + 1}\` — ${guild.roles.cache.has(e.r) ? `<@&${e.r}>` : ':ic-warn: رتبة محذوفة'} • \`${e.h}\`${e.n ? ` • ${trunc(e.n, 30)}` : ''}`).join('\n')));
    } else b.addTextDisplayComponents(T('لا توجد ألوان بعد — استخدم «قوالب جاهزة» أو أضف لوناً بنفسك.'));
    b.addActionRowComponents(row(
      btn('w:cl:cadd', ':ic-plus: إضافة لون', ButtonStyle.Primary, n >= MAX_COLORS),
      btn('w:cl:go:crole', ':ic-medal: إضافة رتبة موجودة', ButtonStyle.Secondary, n >= MAX_COLORS),
      btn('w:cl:go:tpl:10', ':ic-palette: القوالب'),
      btn('w:cl:go:cclr', ':ic-trash: مسح الكل', ButtonStyle.Danger, !n)));
    if (n) b.addActionRowComponents(row(new StringSelectMenuBuilder().setCustomId('w:cl:cpick').setPlaceholder('اختر لوناً لتعديله أو حذفه')
      .addOptions(C.colors.map((e, k) => ({ label: `${k + 1}  ·  ${e.h}`, value: e.r, ...(e.n ? { description: trunc(e.n, 90) } : {}) })))));
    b.addActionRowComponents(row(backBtn()));
    return out(b, files);
  }

  function vCroleAdd() {
    const b = head(':ic-medal: إضافة رتبة موجودة', 'اختر رتبة من رتب السيرفر لتصير لوناً في القائمة (لونها الحالي هو الذي يظهر)', null);
    b.addActionRowComponents(row(new RoleSelectMenuBuilder().setCustomId('w:cl:rsel').setPlaceholder('اختر رتبة...')))
      .addActionRowComponents(row(backBtn('col')));
    return out(b);
  }

  async function vCe(guild, C, rid, note) {
    const k = C.colors.findIndex((e) => e.r === rid);
    if (k < 0) return vCol(guild, C, ':ic-warn: اللون غير موجود.');
    const e = C.colors[k];
    syncHex(guild, C);
    const png = await enqueue(() => renderSwatch(e.h, k + 1));
    const b = head(`:ic-medal: اللون ${k + 1}`, [
      `${guild.roles.cache.has(e.r) ? `<@&${e.r}>` : ':ic-warn: الرتبة محذوفة'} • \`${e.h}\``,
      `**الاسم:** ${e.n || `${k + 1} (تلقائي)`} • ${e.own ? 'رتبة أنشأها البوت' : 'رتبة موجودة مسبقاً'}`,
    ].join('\n'), null, note);
    b.addMediaGalleryComponents(gal('sw.png'))
      .addActionRowComponents(row(
        btn(`w:cl:cedit:${rid}`, ':ic-pencil: تعديل', ButtonStyle.Primary),
        btn(`w:cl:cup:${rid}`, ':ic-up:', ButtonStyle.Secondary, k === 0),
        btn(`w:cl:cdn:${rid}`, ':ic-down:', ButtonStyle.Secondary, k === C.colors.length - 1),
        btn(`w:cl:cdel:${rid}`, ':ic-trash: حذف', ButtonStyle.Danger),
        backBtn('col')));
    return out(b, [new AttachmentBuilder(png, { name: 'sw.png' })]);
  }

  function vClear(C) {
    const b = head(':ic-trash: مسح كل الألوان', `سيتم مسح \`${C.colors.length}\` لون من القائمة، وحذف الرتب التي أنشأها البوت. الرتب الموجودة مسبقاً تبقى كما هي.`, null);
    b.addActionRowComponents(row(btn('w:cl:cclry', ':ic-trash: نعم، امسح الكل', ButtonStyle.Danger), backBtn('col')));
    return out(b);
  }

  async function vImg(guild, C, note) {
    const b = head(':ic-image: صورة الرسالة', 'اختر شكل الصورة التي تظهر مع قائمة الألوان', `الوضع الحالي | ${IM[C.imgMode]}`, note);
    const files = [];
    const hasBg = fs.existsSync(bgFile(guild.id)), rb = readyBuf(guild.id, C);
    if (C.imgMode === 'auto') {
      b.addTextDisplayComponents(T(`**خلفية القالب:** ${hasBg ? `:ic-check: مرفوعة (${C.bgW}×${C.bgH})` : 'لا توجد (الصورة شفافة)'}\n-# PNG • JPG • WEBP • GIF — حتى 8MB • البوت يرسم مربعات الألوان فوقها تلقائياً`));
      if (C.colors.length) {
        const png = await enqueue(() => renderGrid(C.colors.map((e) => e.h), bgBuf(guild.id)));
        files.push(new AttachmentBuilder(png, { name: 'prev.png' })); b.addMediaGalleryComponents(gal('prev.png'));
      }
    } else if (C.imgMode === 'ready') {
      b.addTextDisplayComponents(T(`**الصورة الجاهزة:** ${rb ? ':ic-check: مرفوعة' : 'لم تُرفع بعد'}\n-# تُرسل كما هي تماماً بدون أي رسم • حتى 8MB`));
      if (rb) { files.push(new AttachmentBuilder(rb, { name: `prev.${C.ready}` })); b.addMediaGalleryComponents(gal(`prev.${C.ready}`)); }
    } else b.addTextDisplayComponents(T('ستُرسل **قائمة الاختيار فقط** بدون أي صورة.'));
    b.addActionRowComponents(row(new StringSelectMenuBuilder().setCustomId('w:cl:mode').setPlaceholder('شكل الصورة').addOptions([
      { label: ':ic-palette: خلفية + رسم تلقائي', value: 'auto', description: 'البوت يرسم مربعات الألوان تلقائياً', default: C.imgMode === 'auto' },
      { label: ':ic-image: صورة جاهزة (بلا رسم)', value: 'ready', description: 'تُرسل كما هي تماماً، بلا أي رسم', default: C.imgMode === 'ready' },
      { label: ':ic-noentry: بلا صورة', value: 'none', description: 'فقط قائمة الاختيار، بلا أي صورة إطلاقاً', default: C.imgMode === 'none' },
    ])))
      .addActionRowComponents(row(
        btn('w:cl:up:bg', ':ic-landscape: رفع خلفية', ButtonStyle.Primary, C.imgMode !== 'auto'),
        btn('w:cl:up:ready', ':ic-image: رفع صورة جاهزة', ButtonStyle.Primary, C.imgMode !== 'ready'),
        btn('w:cl:imgdel', ':ic-trash: حذف الصورة', ButtonStyle.Danger, C.imgMode === 'auto' ? !hasBg : C.imgMode === 'ready' ? !rb : true),
        backBtn()));
    return out(b, files);
  }
  const vWait = (kind) => out(head(':ic-hourglass: بانتظار الصورة', `أرسل ${kind === 'bg' ? 'صورة الخلفية' : 'الصورة الجاهزة'} الآن في هذه القناة (خلال 60 ثانية)\n-# PNG • JPG • WEBP • GIF — حتى 8MB • رسالتك تنحذف تلقائياً`, null));

  function vMsg(C, note) {
    const b = head(':ic-scroll: القائمة والرسائل', 'نص القائمة ورسالة النجاح وسلوك الاختيار', null, note);
    b.addSeparatorComponents(SEP(false)).addTextDisplayComponents(T([
      `**نص القائمة:** ${trunc(C.ph, 100)}`,
      `**رسالة النجاح:** ${trunc(C.ok, 300)}`,
      '-# المتغيرات: `{color}` اسم اللون • `{number}` رقمه • `{hex}` كوده • `{role}` الرتبة • `{user}` العضو',
      `${stOn(C.removeOthers)} **إزالة الألوان الأخرى** — ${C.removeOthers ? 'عند الاختيار تُزال باقي رتب الألوان' : 'يقدر العضو يجمع أكثر من لون'}`,
      `${stOn(C.autoDel.on)} **حذف رسائل الشات** — ${C.autoDel.on ? `تُحذف رسائل القناة بعد ${secLabel(C.autoDel.sec)}` : 'معطّل'}`,
    ].join('\n')))
      .addActionRowComponents(row(
        btn('w:cl:ttxt', ':ic-pencil: تعديل النصوص', ButtonStyle.Primary),
        btn('w:cl:rem', C.removeOthers ? ':ic-noentry: السماح بأكثر من لون' : ':ic-check: إزالة الألوان الأخرى'),
        btn('w:cl:adel', C.autoDel.on ? ':ic-noentry: إيقاف حذف الرسائل' : ':ic-trash: حذف رسائل الشات')));
    if (C.autoDel.on) b.addActionRowComponents(row(new StringSelectMenuBuilder().setCustomId('w:cl:asec').setPlaceholder('مدة الحذف')
      .addOptions(SECS.map(([s, l]) => ({ label: l, value: String(s), default: C.autoDel.sec === s })))));
    b.addActionRowComponents(row(backBtn()));
    return out(b);
  }

  async function panel(guild, c, view = 'home', arg = null, note = '') {
    const C = colCfg(c);
    if (view === 'tpl') return vTpl(C, arg || '10', note);
    if (view === 'tplc') return vTplConfirm(C, arg);
    if (view === 'col') return vCol(guild, C, note);
    if (view === 'crole') return vCroleAdd();
    if (view === 'ce') return vCe(guild, C, arg, note);
    if (view === 'cclr') return vClear(C);
    if (view === 'img') return vImg(guild, C, note);
    if (view === 'msg') return vMsg(C, note);
    return vHome(guild, C, note);
  }

  /* ───────── العمليات ───────── */
  // يزامن كود اللون مع لون الرتبة الحقيقي (لو انغيّر من إعدادات السيرفر)
  function syncHex(guild, C) {
    for (const e of C.colors) {
      const r = guild.roles.cache.get(e.r);
      if (r && r.color !== 0 && r.color !== roleInt(e.h)) e.h = r.hexColor.toUpperCase();
    }
  }
  // رفع الرتب الجديدة تحت رتبة البوت مباشرة (عشان لونها يظهر فوق باقي الألوان)
  async function raise(guild, roles) {
    try {
      const top = guild.members.me.roles.highest.position;
      if (top <= 1 || !roles.length) return false;
      await guild.roles.setPositions(roles.map((r, j) => ({ role: r.id, position: Math.max(1, top - 1 - j) })));
      return true;
    } catch (e) { log('colors-pos', e.message); return false; }
  }
  const makeRole = (guild, name, hex, why) => guild.roles.create({ name, color: roleInt(hex), permissions: [], hoist: false, mentionable: false, reason: why });
  async function dropRole(guild, e, why) {
    if (!e.own) return;
    await guild.roles.cache.get(e.r)?.delete(why).catch((x) => log('colors-del', x.message));
  }
  // الرتب الافتراضية الاسم (رقم) تتبع ترتيبها بعد الحذف/النقل — بالخلفية
  async function renumber(guild, C) {
    for (const [k, e] of C.colors.entries()) {
      if (!e.own || e.n) continue;
      const r = guild.roles.cache.get(e.r);
      if (r && r.name !== String(k + 1)) { await r.setName(String(k + 1), 'رتب الألوان: إعادة ترقيم').catch(() => {}); await sleep(700); }
    }
  }

  async function applyTemplate(guild, C, t) {
    const me = guild.members.me;
    if (!me.permissions.has(P.ManageRoles)) return { err: 'البوت يحتاج صلاحية **Manage Roles**.' };
    const old = C.colors.slice(), ownOld = old.filter((e) => e.own).length;
    if (guild.roles.cache.size - ownOld + t.n > 250) return { err: 'ما يكفي مكان برتب السيرفر (الحد الأقصى 250 رتبة).' };
    for (const e of old) await dropRole(guild, e, 'رتب الألوان: استبدال القالب');
    C.colors = [];
    const made = [];
    let err = null;
    for (const [j, hx] of t.hex.entries()) {
      try {
        const r = await makeRole(guild, String(j + 1), hx, `رتب الألوان: قالب ${t.name}`);
        made.push(r); C.colors.push({ r: r.id, n: '', h: hx, own: true });
      } catch (e) { err = e.code === 50013 ? 'ما عندي صلاحية إنشاء الرتب.' : `تعذّر إنشاء اللون ${j + 1}: ${e.message}`; break; }
      await sleep(350);
    }
    const raised = await raise(guild, made);
    C.tpl = t.id; touch(C); save();
    return { made: made.length, raised, err };
  }

  async function saveImage(gid, C, kind, att) {
    const ext = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' }[String(att.contentType || '').split(';')[0]];
    if (!ext) throw new Error('الملف ليس صورة. أرسل PNG أو JPG أو WEBP أو GIF.');
    if (att.size > MAX_IMG) throw new Error('حجم الصورة أكبر من 8MB.');
    const buf = await fetchBuf(att.url, 60000);
    const img = await loadImage(buf);
    if (img.width * img.height > 36e6) throw new Error('أبعاد الصورة ضخمة جداً.');
    const k = Math.min(1, 2000 / Math.max(img.width, img.height));
    const w = Math.round(img.width * k), h = Math.round(img.height * k);
    const resized = async () => { const cv = createCanvas(w, h); cv.getContext('2d').drawImage(img, 0, 0, w, h); return cv.encode('png'); };
    if (kind === 'bg') {
      fs.writeFileSync(bgFile(gid), await resized()); C.bg = true; C.bgW = w; C.bgH = h;
    } else {
      rmReady(gid);
      if (ext === 'gif' || ext === 'webp' || k === 1) { fs.writeFileSync(readyFile(gid, ext), buf); C.ready = ext; }
      else { fs.writeFileSync(readyFile(gid, 'png'), await resized()); C.ready = 'png'; }
    }
    touch(C); save();
    return kind === 'bg' ? `:ic-check: تم حفظ الخلفية (${w}×${h}).` : ':ic-check: تم حفظ الصورة الجاهزة.';
  }

  // رسالة الأعضاء: صورة + قائمة الاختيار
  async function buildMessage(guild, C) {
    syncHex(guild, C);
    const files = [];
    if (C.imgMode === 'auto') {
      const png = await enqueue(() => renderGrid(C.colors.map((e) => e.h), bgBuf(guild.id)));
      files.push(new AttachmentBuilder(png, { name: 'colors.png' }));
    } else if (C.imgMode === 'ready') files.push(new AttachmentBuilder(readyBuf(guild.id, C), { name: `colors.${C.ready}` }));
    const sel = new StringSelectMenuBuilder().setCustomId('cl:pick').setPlaceholder(trunc(C.ph || 'اختر لونك...', 150))
      .addOptions(C.colors.map((e, k) => ({ label: String(k + 1), value: e.r, ...(e.n ? { description: trunc(e.n, 90) } : {}) })));
    return { content: '', files, attachments: [], components: [row(sel)], allowedMentions: { parse: [] } };
  }
  async function publish(guild, C) {
    if (!C.ch) return { err: 'حدد قناة رتب الألوان أولاً.' };
    if (!C.colors.length) return { err: 'أضف ألواناً أولاً.' };
    const ch = guild.channels.cache.get(C.ch);
    if (!ch?.isTextBased?.()) return { err: 'القناة غير موجودة أو انحذفت.' };
    const pm = ch.permissionsFor(guild.members.me), need = [P.ViewChannel, P.SendMessages];
    if (C.imgMode !== 'none') need.push(P.AttachFiles);
    const miss = need.filter((f) => !pm?.has(f)).map((f) => PN.get(f));
    if (miss.length) return { err: `البوت ينقصه في <#${ch.id}>: **${miss.join(' • ')}**` };
    if (C.imgMode === 'ready' && !readyBuf(guild.id, C)) return { err: 'ارفع الصورة الجاهزة أولاً (من قسم «الصورة») أو غيّر الوضع.' };
    const bad = C.colors.map((e) => roleProblem(guild, guild.roles.cache.get(e.r))).filter(Boolean);
    if (bad.length) return { err: `مشكلة بالرتب: ${bad[0]}${bad.length > 1 ? ` (+${bad.length - 1})` : ''}` };
    const payload = await buildMessage(guild, C);
    try {
      let msg = null;
      if (C.mid && C.mch) {
        const oldCh = guild.channels.cache.get(C.mch);
        const old = await oldCh?.messages?.fetch(C.mid).catch(() => null);
        if (old && old.author.id === client.user.id) {
          if (oldCh.id === ch.id) msg = await old.edit(payload);
          else await old.delete().catch(() => {});
        }
      }
      if (!msg) msg = await ch.send(payload);
      C.mid = msg.id; C.mch = ch.id; C.dirty = false; save();
      return { msg, edited: msg.editedTimestamp != null };
    } catch (e) { return { err: e.code === 50013 || e.code === 50001 ? 'ما عندي صلاحية كافية بهذي القناة.' : `تعذّر الإرسال: ${e.message}` }; }
  }

  /* ───────── معالج لوحة التحكم ───────── */
  const isMsg = (i) => !!(i.isMessageComponent?.() || i.isFromMessage?.());
  async function show(i, c, view, arg, note) {
    if (!i.deferred && !i.replied) await (isMsg(i) ? i.deferUpdate() : i.deferReply({ flags: EPH }));
    await i.editReply(await panel(i.guild, c, view, arg, note));
  }

  async function handle(i, c, parts) {
    const C = colCfg(c), g = i.guild;
    if (i.isModalSubmit()) return handleModal(i, c, C, parts);
    const act = parts[2], a = parts[3], b = parts[4];

    if (act === 'go') return show(i, c, a, b);
    if (act === 'tog') { C.enabled = !C.enabled; save(); return show(i, c, 'home'); }
    if (act === 'ch') { C.ch = i.values[0]; touch(C); save(); return show(i, c, 'home'); }
    if (act === 'pub') {
      await i.deferUpdate();
      const r = await publish(g, C);
      return void await i.editReply(await panel(g, c, 'home', null, r.err ? `:ic-cross: ${r.err}` : `:ic-check: ${r.edited ? 'تم تحديث' : 'تم إرسال'} رسالة الألوان في <#${C.mch}>.`));
    }

    /* القوالب */
    if (act === 'tpick') return show(i, c, 'tplc', i.values[0]);
    if (act === 'tpla') {
      const t = TPLS.find((x) => x.id === a);
      if (!t) return show(i, c, 'tpl', '10', ':ic-warn: القالب غير موجود.');
      await i.deferUpdate();
      await i.editReply(out(head(':ic-hourglass: جاري إنشاء الرتب...', `إنشاء \`${t.n}\` رتبة ورفعها — قد يستغرق حوالي ${Math.ceil(t.n * 0.5)} ثانية`, null)));
      const r = await applyTemplate(g, C, t);
      const note = r.err && !r.made ? `:ic-cross: ${r.err}`
        : `${r.err ? `:ic-warn: ${r.err}\n` : ''}:ic-check: تم إنشاء \`${r.made}\` رتبة من قالب **${t.name}**${r.raised ? '' : '\n:ic-warn: ما قدرت أرفع الرتب — ارفعها يدوياً فوق باقي الرتب الملونة وتحت رتبة البوت'}.\nالخطوة التالية: اختر القناة ثم «إرسال رسالة الألوان» من الرئيسية.`;
      return void await i.editReply(await panel(g, c, 'col', null, note));
    }

    /* الألوان */
    if (act === 'cadd') {
      if (C.colors.length >= MAX_COLORS) return void await i.reply({ content: ':ic-warn: وصلت الحد الأقصى (25 لون).', flags: EPH });
      return void await i.showModal(new ModalBuilder().setCustomId('w:modal:cl_add').setTitle('إضافة لون جديد').addComponents(
        textInput('n', 'الاسم (اتركه فارغاً للرقم التلقائي)', { max: 32, required: false }),
        textInput('h', 'كود اللون HEX مثل #E8642C', { max: 7, ph: '#E8642C' })));
    }
    if (act === 'rsel') {
      const role = g.roles.cache.get(i.values[0]);
      if (C.colors.length >= MAX_COLORS) return show(i, c, 'col', null, ':ic-warn: وصلت الحد الأقصى (25 لون).');
      if (C.colors.some((e) => e.r === role?.id)) return show(i, c, 'col', null, ':ic-warn: هذي الرتبة مضافة من قبل.');
      const pr = roleProblem(g, role);
      if (pr) return show(i, c, 'col', null, `:ic-cross: ${role ? `<@&${role.id}>: ` : ''}${pr}`);
      C.colors.push({ r: role.id, n: '', h: role.color ? role.hexColor.toUpperCase() : '#99AAB5', own: false }); touch(C); save();
      return show(i, c, 'col', null, `:ic-check: تمت إضافة <@&${role.id}> كلون رقم ${C.colors.length}.`);
    }
    if (act === 'cpick') return show(i, c, 'ce', i.values[0]);
    if (act === 'cedit') {
      const e = C.colors.find((x) => x.r === a); if (!e) return show(i, c, 'col', null, ':ic-warn: اللون غير موجود.');
      return void await i.showModal(new ModalBuilder().setCustomId(`w:modal:cl_edit:${a}`).setTitle('تعديل اللون').addComponents(
        textInput('n', 'الاسم (اتركه فارغاً للرقم التلقائي)', { max: 32, required: false, value: e.n }),
        textInput('h', 'كود اللون HEX', { max: 7, value: e.h })));
    }
    if (act === 'cup' || act === 'cdn') {
      const k = C.colors.findIndex((x) => x.r === a), t = act === 'cup' ? k - 1 : k + 1;
      if (k >= 0 && t >= 0 && t < C.colors.length) { [C.colors[k], C.colors[t]] = [C.colors[t], C.colors[k]]; touch(C); save(); renumber(g, C).catch(() => {}); }
      return show(i, c, 'ce', a);
    }
    if (act === 'cdel') {
      const k = C.colors.findIndex((x) => x.r === a);
      if (k >= 0) { const [e] = C.colors.splice(k, 1); touch(C); save(); await i.deferUpdate(); await dropRole(g, e, 'رتب الألوان: حذف لون'); renumber(g, C).catch(() => {}); }
      return show(i, c, 'col', null, ':ic-check: تم حذف اللون.');
    }
    if (act === 'cclry') {
      await i.deferUpdate();
      const old = C.colors; C.colors = []; C.tpl = null; touch(C); save();
      for (const e of old) { await dropRole(g, e, 'رتب الألوان: مسح الكل'); if (e.own) await sleep(300); }
      return void await i.editReply(await panel(g, c, 'col', null, ':ic-check: تم مسح كل الألوان.'));
    }

    /* الصورة */
    if (act === 'mode') { C.imgMode = i.values[0]; touch(C); save(); return show(i, c, 'img'); }
    if (act === 'imgdel') {
      if (C.imgMode === 'auto') { fs.rmSync(bgFile(g.id), { force: true }); C.bg = false; }
      else if (C.imgMode === 'ready') { rmReady(g.id); C.ready = null; }
      touch(C); save();
      return show(i, c, 'img', null, ':ic-check: تم حذف الصورة.');
    }
    if (act === 'up') {
      await i.deferUpdate();
      await i.editReply(vWait(a));
      const ch = i.channel || await g.channels.fetch(i.channelId).catch(() => null);
      const got = await ch?.awaitMessages({ filter: (m) => m.author.id === i.user.id && m.attachments.size > 0, max: 1, time: 60000 }).catch(() => null);
      const m = got?.first();
      if (!m) return void await i.editReply(await panel(g, c, 'img', null, ':ic-hourglass: انتهى الوقت — لم تصل صورة.'));
      let note;
      try { note = await saveImage(g.id, C, a, m.attachments.first()); } catch (e) { note = `:ic-cross: ${e.message}`; }
      m.delete().catch(() => {});
      return void await i.editReply(await panel(g, c, 'img', null, note));
    }

    /* القائمة والرسائل */
    if (act === 'ttxt') {
      return void await i.showModal(new ModalBuilder().setCustomId('w:modal:cl_txt').setTitle('نصوص رتب الألوان').addComponents(
        textInput('ph', 'نص القائمة', { max: 100, value: C.ph }),
        textInput('ok', 'رسالة النجاح ({color} {number} {hex} {role} {user})', { style: TextInputStyle.Paragraph, max: 300, value: C.ok })));
    }
    if (act === 'rem') { C.removeOthers = !C.removeOthers; save(); return show(i, c, 'msg'); }
    if (act === 'adel') { C.autoDel.on = !C.autoDel.on; save(); return show(i, c, 'msg'); }
    if (act === 'asec') { C.autoDel.sec = Number(i.values[0]) || 10; save(); return show(i, c, 'msg'); }
  }

  async function handleModal(i, c, C, parts) {
    const g = i.guild, id = parts[2];
    if (id === 'cl_txt') {
      C.ph = i.fields.getTextInputValue('ph').trim() || 'اختر لونك...';
      C.ok = i.fields.getTextInputValue('ok').trim() || ':ic-check: تم تغيير لونك إلى **{color}**!';
      touch(C); save();
      return show(i, c, 'msg', null, ':ic-check: تم حفظ النصوص.');
    }
    const name = i.fields.getTextInputValue('n').trim(), hex = parseHex(i.fields.getTextInputValue('h'));
    if (!hex) return void await i.reply({ content: ':ic-cross: كود لون غير صحيح — مثال: `#E8642C`', flags: EPH });
    if (id === 'cl_add') {
      if (C.colors.length >= MAX_COLORS) return void await i.reply({ content: ':ic-warn: وصلت الحد الأقصى (25 لون).', flags: EPH });
      if (!g.members.me.permissions.has(P.ManageRoles)) return void await i.reply({ content: ':ic-cross: البوت يحتاج صلاحية **Manage Roles**.', flags: EPH });
      await i.deferUpdate();
      try {
        const r = await makeRole(g, name || String(C.colors.length + 1), hex, 'رتب الألوان: لون جديد');
        C.colors.push({ r: r.id, n: name, h: hex, own: true }); touch(C); save();
        const raised = await raise(g, [r]);
        return void await i.editReply(await panel(g, c, 'col', null, `:ic-check: تمت إضافة <@&${r.id}> كلون رقم ${C.colors.length}.${raised ? '' : '\n:ic-warn: ارفع الرتبة يدوياً فوق باقي الرتب الملونة وتحت رتبة البوت.'}`));
      } catch (e) { return void await i.editReply(await panel(g, c, 'col', null, `:ic-cross: تعذّر إنشاء الرتبة: ${e.message}`)); }
    }
    if (id === 'cl_edit') {
      const rid = parts[3], e = C.colors.find((x) => x.r === rid);
      if (!e) return void await i.reply({ content: ':ic-warn: اللون غير موجود.', flags: EPH });
      await i.deferUpdate();
      const k = C.colors.indexOf(e), role = g.roles.cache.get(rid), hexChanged = hex !== e.h;
      e.n = name; e.h = hex;
      if (role && !roleProblem(g, role)) {
        const patch = {};
        if (hexChanged) patch.color = roleInt(hex);
        if (e.own) patch.name = name || String(k + 1);
        if (Object.keys(patch).length) await role.edit({ ...patch, reason: 'رتب الألوان: تعديل لون' }).catch((x) => log('colors-edit', x.message));
      }
      touch(C); save();
      return void await i.editReply(await panel(g, c, 'ce', rid, ':ic-check: تم الحفظ.'));
    }
  }

  /* ───────── قائمة الأعضاء (عامة) ───────── */
  const cool = new Map();
  client.on(Events.InteractionCreate, async (i) => {
    if (!i.guild || i.customId !== 'cl:pick' || !i.isStringSelectMenu()) return;
    try {
      const c = raw(i.guild.id), C = c?.col && colCfg(c);
      if (!C) return void await i.reply({ content: ':ic-warn: نظام الألوان غير مهيأ.', flags: EPH });
      if (!C.enabled) return void await i.reply({ content: ':ic-noentry: نظام رتب الألوان معطّل حالياً.', flags: EPH });
      const key = `${i.guild.id}:${i.user.id}`, now = Date.now();
      if (now - (cool.get(key) || 0) < 1500) return void await i.reply({ content: ':ic-hourglass: لحظة، جاري معالجة طلبك السابق...', flags: EPH });
      cool.set(key, now);
      const rid = i.values[0], k = C.colors.findIndex((e) => e.r === rid), e = C.colors[k];
      if (!e) return void await i.reply({ content: ':ic-warn: هذا اللون لم يعد متاحاً — اطلب من الإدارة تحديث الرسالة.', flags: EPH });
      const role = i.guild.roles.cache.get(rid), pr = roleProblem(i.guild, role);
      if (pr) return void await i.reply({ content: `:ic-warn: تعذّر إعطاء هذا اللون (${pr}). بلّغ الإدارة.`, flags: EPH });
      await i.deferReply({ flags: EPH });
      const member = i.member?.roles?.cache ? i.member : await i.guild.members.fetch(i.user.id);
      const rem = C.removeOthers ? C.colors.filter((x) => x.r !== rid && member.roles.cache.has(x.r)).map((x) => x.r) : [];
      if (rem.length) await member.roles.remove(rem, 'رتب الألوان: تغيير اللون');
      if (!member.roles.cache.has(rid)) await member.roles.add(rid, 'رتب الألوان: اختيار لون');
      const text = String(C.ok || '').replace(/\{(color|number|hex|role|user)\}/g, (_, v) =>
        ({ color: nm(e, k), number: String(k + 1), hex: e.h, role: `<@&${rid}>`, user: `<@${member.id}>` })[v]);
      await i.editReply({ content: text || ':ic-check: تم.', allowedMentions: { parse: [] } });
    } catch (e) {
      log('colors-pick', e.message);
      const msg = { content: e.code === 50013 ? ':ic-cross: ما عندي صلاحية أعطيك هذا اللون (رتبة البوت لازم تكون أعلى).' : ':ic-cross: حدث خطأ، حاول مرة أخرى.', flags: EPH };
      try { if (i.deferred || i.replied) await i.editReply({ content: msg.content }); else await i.reply(msg); } catch {}
    }
  });

  // حذف رسائل الشات تلقائياً في قناة الألوان
  client.on(Events.MessageCreate, (msg) => {
    try {
      if (!msg.guildId) return;
      const C = raw(msg.guildId)?.col;
      if (!C?.enabled || !C.autoDel?.on || msg.channelId !== C.ch || msg.id === C.mid) return;
      setTimeout(() => { if (msg.id !== C.mid && !msg.pinned) msg.delete().catch(() => {}); }, Math.max(1, C.autoDel.sec || 10) * 1000).unref?.();
    } catch (e) { log('colors-autodel', e.message); }
  });
  // لو انحذفت رتبة لون أو رسالة اللوحة
  client.on(Events.GuildRoleDelete, (r) => {
    const C = raw(r.guild.id)?.col, k = C?.colors?.findIndex((e) => e.r === r.id);
    if (k >= 0) { C.colors.splice(k, 1); touch(C); save(); }
  });
  client.on(Events.MessageDelete, (m) => {
    const C = m.guildId && raw(m.guildId)?.col;
    if (C?.mid && C.mid === m.id) { C.mid = null; C.mch = null; C.dirty = false; save(); }
  });

  return {
    purge(gid) { try { for (const f of fs.readdirSync(DIR)) if (f.startsWith(`${gid}-`)) fs.rmSync(path.join(DIR, f), { force: true }); } catch (e) { log('colors-purge', e.message); } },
    handle,
    home: (guild, c) => panel(guild, c, 'home'),
    status(c) { const C = colCfg(c); return { on: C.enabled, colors: C.colors.length, pub: !!C.mid }; },
  };
};
