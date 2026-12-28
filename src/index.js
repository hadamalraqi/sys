'use strict';
try { require('dotenv').config(); } catch {}
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const {
  Client, GatewayIntentBits, Events, EmbedBuilder, AttachmentBuilder, ActionRowBuilder,
  StringSelectMenuBuilder, ChannelSelectMenuBuilder, RoleSelectMenuBuilder, ButtonBuilder,
  ButtonStyle, ModalBuilder, TextInputBuilder, TextInputStyle, ChannelType, ActivityType, AuditLogEvent, Partials, MessagePayload,
  PermissionsBitField, UserSelectMenuBuilder, ContainerBuilder, TextDisplayBuilder, SectionBuilder, ThumbnailBuilder, SeparatorBuilder, SeparatorSpacingSize,
  MediaGalleryBuilder, MediaGalleryItemBuilder, MessageFlags, FileBuilder,
  PermissionFlagsBits: P,
} = require('discord.js');
const { createCanvas, loadImage, GlobalFonts } = require('@napi-rs/canvas');

/* ───────────── إعدادات عامة ───────────── */
const W = 1000, H = 400;
const EPHEMERAL = 64;
/* مجلد البيانات: على Railway ركّب Volume (يُكتشف تلقائياً عبر RAILWAY_VOLUME_MOUNT_PATH) أو حدّد DATA_DIR يدوياً — وإلا يبقى data/ جنب الكود */
const BUNDLED_DATA = path.join(__dirname, '..', 'data');
const DATA_DIR = process.env.DATA_DIR || process.env.RAILWAY_VOLUME_MOUNT_PATH || BUNDLED_DATA;
fs.mkdirSync(DATA_DIR, { recursive: true });
/* PostgreSQL: استرجاع البيانات قبل ما تقرأها أي وحدة (لو فشل الاتصال يتوقف البوت حتى ما تنكتب بيانات فارغة فوق المحفوظة) */
const PGS = require('./modules/pgstore');
if (PGS.urlOf()) {
  try {
    require('child_process').execFileSync(process.execPath, [path.join(__dirname, 'modules', 'pgstore.js'), DATA_DIR, path.resolve(DATA_DIR) !== path.resolve(BUNDLED_DATA) ? '1' : '0'], { stdio: 'inherit', timeout: 180000 });
  } catch { console.error('[storage] تعذّر استرجاع البيانات من PostgreSQL — تأكد من DATABASE_URL'); process.exit(1); }
}
console.log(`[storage] المجلد: ${DATA_DIR} • Volume: ${process.env.RAILWAY_VOLUME_MOUNT_PATH ? 'نعم' : 'لا'} • PostgreSQL: ${PGS.urlOf() ? 'نعم' : 'لا'}`);
if (path.resolve(DATA_DIR) !== path.resolve(BUNDLED_DATA) && !fs.existsSync(path.join(DATA_DIR, 'guilds.json')) && fs.existsSync(BUNDLED_DATA)) {
  try { fs.cpSync(BUNDLED_DATA, DATA_DIR, { recursive: true }); console.error('[welcome] أول تشغيل على الـ Volume: نُسخت البيانات الموجودة إلى', DATA_DIR); } catch (e) { console.error('[welcome] seed-data', e.message); }
}
require('./modules/dmguard')({ DATA_DIR, log: (...a) => console.error('[welcome]', ...a) }); // حدود أمان للرسائل الخاصة
const BG_DIR = path.join(DATA_DIR, 'bg');
fs.mkdirSync(BG_DIR, { recursive: true });

// خط اختياري: ضع ملف .ttf أو .otf داخل مجلد fonts (مفيد للأسماء العربية)
let FONT = 'sans-serif';
try {
  const dir = path.join(__dirname, '..', 'assets', 'fonts');
  const f = fs.existsSync(dir) && fs.readdirSync(dir).find((n) => /\.(ttf|otf)$/i.test(n));
  if (f) { GlobalFonts.registerFromPath(path.join(dir, f), 'Main'); FONT = 'Main, sans-serif'; }
} catch {}

let PROT = null; // حماية السيرفر (modules/protection) — تُحمَّل في آخر الملف
let CMD = null; // نظام !cmd (ملف cmd.js) — يُحمَّل في آخر الملف
let RX = null;  // رتب التفاعلات + الرياكشن التلقائي (modules/reactions.js) — يُحمَّل في آخر الملف
let RL = null;  // الرتب المحمية (modules/rolelock.js) — تُحمَّل في آخر الملف
let PG = null;  // حماية الأوفلاين والمتصفح (modules/presenceguard.js)
let SSTATS = null; // إحصائيات السيرفر (modules/serverstats.js)
let PLG = null; // توثيق العقوبات (modules/punishlog.js) — يُحمَّل في آخر الملف
let RC = null;  // رتب الألوان (modules/colors.js) — يُحمَّل في آخر الملف
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.error('[welcome]', ...a);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const timeout = (p, ms) => Promise.race([p, new Promise((_, r) => setTimeout(() => r(new Error('timeout')), ms))]);

/* ───────────── التخزين (JSON آمن) ───────────── */
const DB_FILE = path.join(DATA_DIR, 'guilds.json');
let db = {};
try { db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8')); } catch {}
let saveTimer;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try { fs.writeFileSync(DB_FILE + '.tmp', JSON.stringify(db)); fs.renameSync(DB_FILE + '.tmp', DB_FILE); }
    catch (e) { log('save', e.message); }
  }, 400);
}
// الترحيب الأساسي الجاهز (assets/default.png) والدائرة السوداء مكان صورة العضو
const TPL = { w: 1138, h: 682, avatar: { x: 59, y: 43, size: 448, shape: 'circle' } };
const TPL_FILE = path.join(__dirname, '..', 'assets', 'default.png');
let tplImg = null;
const tplLayout = () => ({
  avatar: { ...TPL.avatar },
  name: { x: 283, y: 535, size: 44, color: '#2B2118' },
});
const MAX_SIDE = 3000; // أقصى طول لضلع الخلفية (فقط لحماية الذاكرة)
const layoutFor = (w, h) => {
  const s = Math.round(Math.min(w, h) * 0.45);
  return {
    avatar: { x: Math.round((w - s) / 2), y: Math.round(h * 0.1), size: s, shape: 'circle' },
    name: { x: Math.round(w / 2), y: Math.round(h * 0.725), size: Math.round(h * 0.105), color: '#FFFFFF' },
  };
};
const dims = (c) => (c.bg ? [c.bgW || W, c.bgH || H] : [TPL.w, TPL.h]);
const layoutOf = (c) => (c.bg ? layoutFor(...dims(c)) : tplLayout());
const defaults = () => ({
  v: 3,
  enabled: false,
  mode: 'image_text',        // image | image_text | text
  order: 'together',         // together | image_first
  messageType: 'text',       // text | embed
  message: '**hello {mention}**\n-# It came from {inviter}',
  textChannel: null,
  imageChannel: null,        // null = نفس قناة الكلام
  autoRole: null,
  botRole: null,
  bg: false,
  bgW: W,
  bgH: H,
  showName: false,
  dmMode: 'off',            // off | text | image | image_text
  dmMessage: 'مرحباً {user} في **{server}** :ic-wave:',
  leaveOn: false,
  leaveMessage: '**{username}** غادر السيرفر 👋',
  leaveChannel: null,
  protect: { enabled: false, joins: 6, seconds: 10, minutes: 10, action: 'kick', timeoutMin: 60 },
  age: { enabled: false, days: 7, action: 'alert', role: null, timeoutMin: 60 },
  mod: {
    enabled: true, notice: true, timeoutMin: 10, roles: [], users: [], channels: [], words: [], scamHashes: [],
    rules: {
      links: { on: true, action: 'delete' }, invites: { on: true, action: 'delete_timeout' }, words: { on: true, action: 'delete' },
      spam: { on: true, action: 'delete_timeout' }, scam: { on: true, action: 'delete_timeout' }, mentions: { on: true, action: 'delete_timeout' },
      repeat: { on: true, action: 'delete' },
    },
    spam: { msgs: 5, seconds: 6, emojis: 12, stickers: 4, media: 5 },
    mentions: { max: 5, total: 10, seconds: 10 },
    repeat: { chars: 15, units: 8 },
  },
  logs: { category: null, ch: {}, on: {} },
  ...tplLayout(),
});
function get(gid) {
  const d = defaults();
  const raw = db[gid], ver = raw?.v || 0;
  // نفس الكائن دائماً (تعديل في مكانه): أي لوحة تنتظر وقتاً طويلاً (رفع صورة مثلاً) تبقى تكتب على النسخة الحية
  const c = raw ? Object.assign(raw, { ...d, ...raw }) : (db[gid] = d);
  if (raw && ver < 3) {
    if (ver < 2) c.message = c.message.replaceAll('{user}', '{mention}');
    if (!c.bg) { Object.assign(c, tplLayout()); c.showName = false; } // الترحيب الأساسي الجديد
    if (/^مرحباً \{mention\} في \*\*\{server\}\*\*/.test(c.message)) c.message = d.message;
    c.v = 3; save();
  }
  c.avatar = { ...d.avatar, ...c.avatar };
  c.name = { ...d.name, ...c.name };
  c.logs = { category: null, ch: {}, on: {}, ...(c.logs || {}) };
  c.protect = { ...d.protect, ...c.protect };
  c.age = { ...d.age, ...c.age };
  const m0 = c.mod || {};
  c.mod = { ...d.mod, ...m0,
    rules: Object.fromEntries(Object.entries(d.mod.rules).map(([k, v]) => [k, { ...v, ...(m0.rules?.[k] || {}), ex: { users: [], roles: [], channels: [], ...(m0.rules?.[k]?.ex || {}) } }])),
    spam: { ...d.mod.spam, ...m0.spam }, mentions: { ...d.mod.mentions, ...m0.mentions }, repeat: { ...d.mod.repeat, ...m0.repeat } };
  if (!c.modV) { c.mod.enabled = true; c.mod.rules.links.on = true; c.modV = 1; save(); } // تفعيل الحماية الصارمة مرة واحدة
  c.lvl = c.lvl || {}; c.ar = c.ar || { enabled: false, list: [] };
  return c;
}
const bgPath = (gid) => path.join(BG_DIR, `${gid}.png`);
const bgCache = new Map();

/* ───────────── رسم صورة الترحيب ───────────── */
const MAX_BG_BYTES = 20 * 1024 * 1024;   // أقصى حجم لصورة الخلفية (20MB)
const MAX_BG_PIXELS = 36e6;              // حماية الذاكرة (مثلاً 6000×6000)
async function fetchBuf(url, ms = 5000) {
  const r = await fetch(url, { signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw new Error('fetch ' + r.status);
  return Buffer.from(await r.arrayBuffer());
}
function shapePath(x, a) {
  x.beginPath();
  if (a.shape === 'circle') x.arc(a.x + a.size / 2, a.y + a.size / 2, a.size / 2, 0, Math.PI * 2);
  else if (a.shape === 'rounded') x.roundRect(a.x, a.y, a.size, a.size, a.size * 0.2);
  else x.rect(a.x, a.y, a.size, a.size);
  x.closePath();
}
async function render(cfg, gid, user, maxW = 0) {
  const [w, h] = dims(cfg);
  const sc = maxW ? Math.min(1, maxW / w) : 1; // المعاينة فقط تُصغَّر، الصورة النهائية بمقاسها الكامل
  const canvas = createCanvas(Math.round(w * sc), Math.round(h * sc));
  const x = canvas.getContext('2d');
  x.scale(sc, sc);
  // الخلفية الافتراضية: PNG شفاف كامل
  if (cfg.bg) {
    if (fs.existsSync(bgPath(gid))) {
      let img = bgCache.get(gid);
      if (!img) { img = await loadImage(fs.readFileSync(bgPath(gid))); bgCache.set(gid, img); }
      x.drawImage(img, 0, 0, w, h); // بمقاسها الأصلي بدون قص أو تمديد
    }
  } else {
    try { tplImg ??= await loadImage(fs.readFileSync(TPL_FILE)); x.drawImage(tplImg, 0, 0, w, h); }
    catch (e) { log('template', e.message); }
  }
  const a = cfg.avatar;
  const av = await loadImage(await fetchBuf(user.displayAvatarURL({ extension: 'png', size: 512, forceStatic: true })));
  x.save(); shapePath(x, a); x.clip(); x.drawImage(av, a.x, a.y, a.size, a.size); x.restore();
  if (cfg.bg) { x.lineWidth = Math.max(3, Math.round(a.size / 36)); x.strokeStyle = '#FFFFFF'; shapePath(x, a); x.stroke(); }

  if (cfg.showName) {
    const n = cfg.name;
    let size = n.size;
    x.textAlign = 'center'; x.textBaseline = 'middle';
    x.font = `bold ${size}px ${FONT}`;
    while (x.measureText(user.username).width > w - 40 && size > 12) { size -= 2; x.font = `bold ${size}px ${FONT}`; }
    x.shadowColor = 'rgba(0,0,0,.6)'; x.shadowBlur = 6; x.shadowOffsetY = 2;
    x.fillStyle = n.color;
    x.fillText(user.username, n.x, n.y);
  }
  return canvas.encode('png');
}
async function saveBackground(gid, buf) {
  const img = await loadImage(buf);
  const k = Math.min(1, MAX_SIDE / Math.max(img.width, img.height));
  const w = Math.round(img.width * k), h = Math.round(img.height * k);
  const c = createCanvas(w, h);
  c.getContext('2d').drawImage(img, 0, 0, w, h); // نفس المقاس بالضبط
  fs.writeFileSync(bgPath(gid), await c.encode('png'));
  bgCache.delete(gid);
  return [w, h];
}

/* طابور رسم (يمنع الكراش عند الدخول السريع) */
let active = 0; const waiting = [];
function enqueue(fn) {
  return new Promise((res, rej) => {
    const run = async () => {
      active++;
      try { res(await fn()); } catch (e) { rej(e); }
      finally { active--; const n = waiting.shift(); if (n) n(); }
    };
    active < 2 ? run() : waiting.push(run);
  });
}

/* ───────────── حماية الضغط (لود) ───────────── */
let lagUntil = 0, lastTick = Date.now();
setInterval(() => {
  const now = Date.now(), lag = now - lastTick - 500;
  lastTick = now;
  if (lag > 300) lagUntil = now + 8000; // البوت ثقيل → نص فقط لمدة 8 ثواني
}, 500).unref();
const MAX_RSS = (Number(process.env.MAX_RSS_MB) || 450) * 1048576;
const isOverloaded = () => Date.now() < lagUntil || process.memoryUsage().rss > MAX_RSS;
const RAPID_JOINS = 5, HEAVY_JOINS = 20, RAID_JOINS = 60; // خلال 10 ثواني لكل سيرفر

/* ───────────── الرتبة التلقائية (طابور + إعادة محاولة) ───────────── */
const roleJobs = [];
let roleActive = 0;
function queueRole(member) { roleJobs.push(member); pumpRoles(); }
function pumpRoles() {
  while (roleActive < 3 && roleJobs.length) {
    const m = roleJobs.shift();
    roleActive++;
    giveRole(m).catch((e) => log('role', e.message)).finally(() => { roleActive--; setTimeout(pumpRoles, 200); });
  }
}
const autoMarks = new Map(); // رتب أعطاها البوت (حتى لا تتكرر في لوق الرتب)
function markAuto(gid, mid, rid) {
  const k = `${gid}:${mid}:${rid}`;
  autoMarks.set(k, Date.now() + 20000);
  if (autoMarks.size > 500) for (const [x, t] of autoMarks) if (t < Date.now()) autoMarks.delete(x);
  return k;
}
async function giveRole(member) {
  const g = member.guild, c = get(g.id);
  const rid = member.user.bot ? c.botRole : c.autoRole;
  if (!rid) return;
  const out = (ok, reason, detail) => logRole(member, rid, ok, reason, detail).catch((e) => log('log', e.message));
  let last = null;
  for (let n = 0; n < 5; n++) {
    const role = g.roles.cache.get(rid) || await g.roles.fetch(rid).catch(() => null);
    if (!role) return out(false, 'missing_role');
    if (!g.members.me?.permissions.has(P.ManageRoles)) return out(false, 'no_perm');
    if (!role.editable) return out(false, 'hierarchy');
    const key = markAuto(g.id, member.id, rid);
    try {
      const m = n === 0 ? member : await g.members.fetch(member.id);
      if (m.roles.cache.has(rid)) { autoMarks.delete(key); return; }
      await m.roles.add(role, 'الرتبة التلقائية');
      return out(true);
    } catch (e) {
      autoMarks.delete(key); last = e;
      if (e.code === 50013) return out(false, 'hierarchy');
      if (e.code === 10007 && n >= 2) return out(false, 'left');
      await sleep(1000 * 2 ** n); // 1s 2s 4s 8s
    }
  }
  out(false, 'failed', last?.message);
}

/* ───────────── إرسال الترحيب ───────────── */
const joins = new Map();
function vars(m, inv) {
  const g = m.guild, u = m.user, now = Math.floor(Date.now() / 1000);
  const created = Math.floor(u.createdTimestamp / 1000);
  return {
    mention: `<@${m.id}>`, user: m.displayName, username: u.username, id: m.id,
    server: g.name, server_id: g.id, position: g.memberCount, count: g.memberCount,
    inviter: inv?.user ? `<@${inv.user.id}>` : 'غير معروف',
    inviter_name: inv?.user ? inv.user.username : 'غير معروف',
    invites: inv?.total ?? 0,
    created: `<t:${created}:R>`, created_date: `<t:${created}:D>`,
    joined: `<t:${now}:F>`, date: `<t:${now}:D>`, boosts: g.premiumSubscriptionCount ?? 0,
  };
}
const fmt = (t, m, inv) => { const v = vars(m, inv); return t.replace(/\{(\w+)\}/g, (s, k) => (k in v ? String(v[k]) : s)); };
const VARS_TEXT = [
  '**المتغيرات المتاحة:**',
  '`{mention}` منشن العضو', '`{user}` اسم العضو (المعروض)', '`{username}` اليوزر نيم فقط', '`{id}` آيدي العضو',
  '`{position}` رقم العضو في السيرفر', '`{count}` عدد أعضاء السيرفر', '`{server}` اسم السيرفر', '`{server_id}` آيدي السيرفر',
  '`{inviter}` منشن اللي دعا العضو (أو اللي أضاف البوت)', '`{inviter_name}` اسم الداعي (أو اللي أضاف البوت)', '`{invites}` عدد دعوات الداعي',
  '`{created}` عمر الحساب (منذ ...)', '`{created_date}` تاريخ إنشاء الحساب', '`{joined}` وقت الدخول', '`{date}` تاريخ اليوم', '`{boosts}` عدد بوستات السيرفر',
].join('\n');

async function pick(g, id) {
  const me = g.members.me;
  const ok = (ch) => ch && ch.isTextBased() && ch.permissionsFor(me)?.has([P.ViewChannel, P.SendMessages]);
  let ch = id ? await g.channels.fetch(id).catch(() => null) : null;
  if (ok(ch)) return ch;
  ch = g.systemChannel; // إصلاح تلقائي: قناة بديلة
  return ok(ch) ? ch : null;
}
function textPayload(c, m, file, inv) {
  const text = fmt(c.message, m, inv);
  if (c.messageType === 'embed') { // إيمبد V2
    const box = new ContainerBuilder().setAccentColor(0x5865f2);
    const td = new TextDisplayBuilder().setContent(text);
    if (file) {
      box.addTextDisplayComponents(td)
        .addMediaGalleryComponents(new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL('attachment://welcome.png')));
    } else {
      box.addSectionComponents(new SectionBuilder().addTextDisplayComponents(td)
        .setThumbnailAccessory(new ThumbnailBuilder().setURL(m.user.displayAvatarURL({ extension: 'png', size: 256, forceStatic: true }))));
    }
    return { components: [box], flags: MessageFlags.IsComponentsV2, files: file ? [file] : [], rawEmoji: true };
  }
  return { content: text, files: file ? [file] : [], rawEmoji: true };
}
async function sendWelcome(member, test = false) {
  const g = member.guild, c = get(g.id);
  const now = Date.now();
  const arr = (joins.get(g.id) || []).filter((t) => now - t < 10000);
  if (!test) arr.push(now);
  joins.set(g.id, arr);
  const rapid = arr.length >= RAPID_JOINS || waiting.length > 3 || isOverloaded(); // دخول سريع/ضغط → نص فقط
  const raid = arr.length >= RAID_JOINS;    // هجوم دخول: بدون رسالة ترحيب (الرتبة تبقى شغالة)

  let inv = null; // الداعي (محاولة، يحتاج صلاحية Manage Server)
  if (test) inv = { user: member.user, total: 5 };
  else if (!member.user.bot) inv = rapid ? (scheduleReload(g), null) : await findInviter(g);
  let botBy = null; // البوت: «الداعي» = الشخص اللي أضافه (من سجل التدقيق) → {inviter} / {inviter_name} بالترحيب
  if (!test && member.user.bot) { botBy = rapid ? null : ((await auditFind(g, AuditLogEvent.BotAdd, member.id))?.executor || null); inv = botBy ? { user: botBy, total: 0 } : null; }
  let fallback = false;
  if (!member.user.bot && !inv?.user) { // الداعي غير معروف → مالك السيرفر
    const owner = await g.fetchOwner().catch(() => null);
    if (owner) { inv = { user: owner.user, total: 0 }; fallback = true; }
  }
  if (!test && !member.user.bot) CMD?.recordJoin(member, fallback ? null : inv); // تسجيل الدعوة لأمر !invite
  if (!test) (member.user.bot ? logBotAdded(member, botBy) : logMemberJoin(member, inv, fallback)).catch((e) => log('log', e.message));
  if (!test && !c.enabled) return;   // الترحيب يشمل البوتات أيضاً (صورة + رسالة) — الخاص (DM) فقط يُستثنى لأن البوت ما يستقبل رسائل
  if (raid && !test) return;

  const tCh = await pick(g, c.textChannel);
  const iCh = c.imageChannel ? await pick(g, c.imageChannel) : tCh;

  let buf = null, file = null;
  if (c.mode !== 'text' && !rapid) {
    try {
      buf = await enqueue(() => timeout(render(c, g.id, member.user), 8000));
      file = new AttachmentBuilder(buf, { name: 'welcome.png' });
    } catch (e) { log('render', e.message); }
  }
  const am = { allowedMentions: { users: [member.id] } };
  const sendT = () => (tCh || iCh).send({ ...textPayload(c, member, null, inv), ...am });
  const sendI = () => (iCh || tCh).send({ files: [file] });

  const sendChannels = async () => {
    if (!tCh && !iCh) return log('no channel in', g.id);
    try {
      if (!file || c.mode === 'text') return await sendT();
      if (c.mode === 'image') return await sendI();
      const same = iCh && tCh && iCh.id === tCh.id;
      if (same && c.order === 'together') return await tCh.send({ ...textPayload(c, member, file, inv), ...am });
      if (c.order === 'together') return void (await Promise.allSettled([sendI(), sendT()]));
      await sendI(); await sendT();
    } catch (e) { log('send', e.message); }
  };
  await sendChannels(); // رسالة الترحيب بالخاص متوقفة: ديسكورد يعتبرها سبام
}

/* ───────────── لوحة التحكم ───────────── */
const L = {
  mode: { image: 'صورة فقط', image_text: 'صورة مع كلام', text: 'كلام فقط' },
  order: { together: 'الصورة مع الكلام معاً', image_first: 'الصورة قبل الكلام' },
  type: { text: 'نص عادي', embed: 'إيمبد V2' },
  dm: { off: 'معطّلة', text: 'رسالة كتابية', image: 'صورة الترحيب', image_text: 'صورة مع نص' },
};
const CHOICES = {
  dm: { key: 'dmMode', ph: 'رسالة الخاص (DM)', opts: [['off', ':ic-noentry: تعطيل'], ['text', ':ic-memo: رسالة كتابية (النص اللي تحدده)'], ['image', ':ic-image: نفس صورة الترحيب'], ['image_text', ':ic-image: الصورة مع النص']] },
  mode: { key: 'mode', ph: 'محتوى الترحيب', opts: [['image', ':ic-image: صورة فقط'], ['image_text', ':ic-image: صورة مع كلام'], ['text', ':ic-chat: كلام فقط']] },
  type: { key: 'messageType', ph: 'شكل رسالة الكلام', opts: [['text', ':ic-memo: نص عادي'], ['embed', ':ic-receipt: إيمبد V2 احترافي']] },
  order: { key: 'order', ph: 'ترتيب الإرسال', opts: [['together', ':ic-link: الصورة مع الكلام معاً'], ['image_first', ':ic-fast: الصورة قبل الكلام']] },
};
const panelRefs = new Map();
const steps = new Map();
const chMention = (id) => (id ? `<#${id}>` : 'تلقائي (قناة النظام)');

function problems(g, c) {
  const p = [], me = g.members.me;
  for (const [label, id] of [['الكلام', c.textChannel], ['الصورة', c.imageChannel]]) {
    if (!id) continue;
    const ch = g.channels.cache.get(id);
    if (!ch) p.push(`قناة ${label} محذوفة، سأستخدم قناة النظام`);
    else if (!ch.permissionsFor(me).has([P.ViewChannel, P.SendMessages, P.AttachFiles])) p.push(`ليس لدي صلاحيات كافية في <#${id}>`);
  }
  if (c.enabled && !c.textChannel && !g.systemChannel) p.push('حدد قناة الترحيب');
  for (const id of [c.autoRole, c.botRole]) {
    const r = id && g.roles.cache.get(id);
    if (r && !r.editable) p.push(`لا أستطيع إعطاء <@&${id}> (ارفع رتبة البوت فوقها)`);
  }
  return p;
}
const MENU = [
  ['toggle', ':ic-toggle: تفعيل/تعطيل الترحيب', 'تشغيل الترحيب أو إيقافه'],
  ['channels', ':ic-hash: قنوات الترحيب', 'قناة الكلام وقناة الصورة'],
  ['message', ':ic-scroll: رسالة الترحيب', 'عدّل النص والمتغيرات'],
  ['type', ':ic-receipt: شكل الرسالة', 'نص أو إيمبد'],
  ['mode', ':ic-image: محتوى الترحيب', 'صورة / صورة مع كلام / كلام فقط'],
  ['order', ':ic-fast: ترتيب الإرسال', 'الصورة قبل الكلام أو معاً'],
  ['bg', ':ic-landscape: رفع صورة الخلفية', 'يُحفظ مقاسها الأصلي بدون قص'],
  ['avatar', ':ic-avatar: الصورة الرمزية', 'الحجم والموضع والشكل'],
  ['showname', ':ic-eye: إظهار اسم المستخدم', 'إظهار أو إخفاء اليوزر في الصورة'],
  ['dm', ':ic-mail: رسالة الخاص (DM)', 'نص / صورة الترحيب / تعطيل'],
  ['prot', ':ic-shield: حماية السيرفر', 'ضد التخريب • البوتات • الويب هوك • التقليد • إعدادات السيرفر'],
  ['automod', ':ic-robot: الحماية التلقائية (AutoMod)', 'روابط • دعوات • كلمات • سبام • نصب • منشن • تكرار'],
  ['protect', ':ic-fast: حماية هجمات الدخول (Raid)', 'حد الدخول والإجراء (طرد/باند/تايم اوت)'],
  ['age', ':ic-calendar: عمر الحسابات', 'تفعيل/تعطيل والإجراء للحسابات الجديدة'],
  ['leave', ':ic-outbox: رسالة المغادرة', 'تفعيل/تعطيل وتعيين الرسالة'],
  ['name', ':ic-pencil: اسم المستخدم', 'اللون والحجم والموضع'],
  ['role', ':ic-medal: الرتب التلقائية', 'رتبة للأعضاء ورتبة للبوتات'],
  ['logs', ':ic-clipboard: اللوقات', 'تجهيز لوقات السيرفر تلقائياً'],
  ['vars', ':ic-vars: المتغيرات', 'قائمة المتغيرات المتاحة للرسالة'],
  ['stats', ':ic-chart: إحصاءات السيرفر', 'دخول ومغادرة ورسائل (يومي/أسبوعي/شهري)'],
  ['test', ':ic-flask: ترحيب تجريبي', 'معاينة حقيقية بالإعدادات الحالية'],
];
function editorRows(target, step) {
  const sel = new StringSelectMenuBuilder().setCustomId(`w:ed:${target}:step`).setPlaceholder(`${step}px`)
    .addOptions([1, 5, 10, 20, 50, 100].map((n) => ({ label: `${n}px`, value: String(n), default: n === step })));
  const b = (act, emoji, style = ButtonStyle.Secondary) =>
    new ButtonBuilder().setCustomId(`w:ed:${target}:${act}`).setLabel(emoji).setStyle(style);
  return [
    new ActionRowBuilder().addComponents(sel),
    new ActionRowBuilder().addComponents(b('up', ':ic-up:'), b('down', ':ic-down:'), b('left', ':ic-left:'), b('right', ':ic-right:')),
    new ActionRowBuilder().addComponents(
      b('plus', ':ic-plus:'), b('minus', ':ic-minus:'),
      target === 'avatar' ? b('shape', ':ic-image:') : b('color', ':ic-palette:'),
      b('reset', ':ic-refresh:', ButtonStyle.Danger),
      new ButtonBuilder().setCustomId(`w:ed:${target}:done`).setLabel('تم').setStyle(ButtonStyle.Success),
    ),
  ];
}
async function panelPayload(guild, user, view = 'main', step = 10) {
  const c = get(guild.id);
  let file = null;
  try { file = new AttachmentBuilder(await render(c, guild.id, user, 1000), { name: 'preview.png' }); } catch (e) { log('preview', e.message); }
  const e = new EmbedBuilder().setColor(0xe8642c);
  let components;
  if (view === 'main') {
    const pr = problems(guild, c);
    const lc = Object.keys(LOG_TYPES).filter((k) => c.logs.on[k] && c.logs.ch[k]).length, lz = c.lvl || {};
    e.setTitle(':ic-gear: لوحة التحكم').setDescription('اختر القسم من القائمة بالأسفل :ic-down:').addFields(
      { name: ':ic-wave: الترحيب', value: [`${c.enabled ? ':ic-check: مفعّل' : ':ic-noentry: معطّل'} • ${L.mode[c.mode]}`, `قناة: ${chMention(c.textChannel)}`, `المغادرة: ${c.leaveOn ? 'مفعّلة' : 'معطّلة'} • الخاص: ${L.dm[c.dmMode]}`].join('\n'), inline: true },
      { name: ':ic-shield: الحماية', value: [`الدخول: ${c.protect.enabled ? 'مفعّلة' : 'معطّلة'}`, `العمر: ${c.age.enabled ? `${c.age.days} يوم` : 'معطّل'}`, `AutoMod: ${c.mod.enabled ? 'مفعّل' : 'معطّل'}`].join('\n'), inline: true },
      { name: ':ic-star: التفاعل', value: [`لفل كتابي: ${lz.text?.on === false ? 'معطّل' : 'مفعّل'}`, `لفل صوتي: ${lz.voice?.on === false ? 'معطّل' : 'مفعّل'}`, `ردود تلقائية: ${c.ar?.enabled ? `مفعّلة (${c.ar.list.length})` : 'معطّلة'}`, `لوقات: ${lc}/${Object.keys(LOG_TYPES).length}`].join('\n'), inline: true });
    if (pr.length) e.addFields({ name: ':ic-warn: تنبيهات', value: pr.join('\n').slice(0, 1000) });
    components = [new ActionRowBuilder().addComponents(
      new StringSelectMenuBuilder().setCustomId('w:menu').setPlaceholder('اختر القسم...')
        .addOptions(MAIN_MENU.map(([value, label, description]) => ({ value, label, description }))),
    )];
  } else {
    const o = c[view];
    e.setTitle(view === 'avatar' ? ':ic-avatar: تعديل الصورة الرمزية' : ':ic-pencil: تعديل اسم المستخدم').setDescription([
      `**الموضع:** X=${o.x} , Y=${o.y}`,
      `**الحجم:** ${o.size}px`,
      `**مقاس الصورة:** ${dims(c).join('×')}`,
      view === 'avatar' ? `**الشكل:** ${o.shape}` : `**اللون:** ${o.color}`,
    ].join('\n'));
    components = editorRows(view, step);
  }
  if (file) e.setImage('attachment://preview.png');
  return { embeds: [e], components, files: file ? [file] : [], attachments: [] };
}
async function refreshMain() {} // اللوحات الجديدة (V2) ثابتة ولا تحتاج تحديث تلقائي
function applyEdit(c, target, act, step) {
  const o = c[target], [w, h] = dims(c);
  const d = target === 'avatar' ? step : Math.max(1, Math.round(step / 5));
  if (act === 'up') o.y -= step; else if (act === 'down') o.y += step;
  else if (act === 'left') o.x -= step; else if (act === 'right') o.x += step;
  else if (act === 'plus') o.size += d; else if (act === 'minus') o.size -= d;
  else if (act === 'shape') { const s = ['circle', 'rounded', 'square']; o.shape = s[(s.indexOf(o.shape) + 1) % 3]; }
  else if (act === 'reset') Object.assign(o, layoutOf(c)[target]);
  o.x = clamp(o.x, 0, w); o.y = clamp(o.y, 0, h);
  o.size = target === 'avatar' ? clamp(o.size, 20, Math.max(w, h)) : clamp(o.size, 8, Math.max(120, Math.round(h * 0.5)));
}

/* ───────────── الإحصاءات ───────────── */
const TZ_OFFSET = Number(process.env.TZ_OFFSET ?? 3); // توقيت اليوم (UTC+3 افتراضياً)
const STATS_FILE = path.join(DATA_DIR, 'stats.json');
let stats = {};
try { stats = JSON.parse(fs.readFileSync(STATS_FILE, 'utf8')); } catch {}
let statsTimer = null;
function saveStats() {
  if (statsTimer) return;
  statsTimer = setTimeout(() => {
    statsTimer = null;
    try { fs.writeFileSync(STATS_FILE + '.tmp', JSON.stringify(stats)); fs.renameSync(STATS_FILE + '.tmp', STATS_FILE); }
    catch (e) { log('stats', e.message); }
  }, 10000);
}
const dayKey = (t = Date.now()) => new Date(t + TZ_OFFSET * 3600e3).toISOString().slice(0, 10);
function bump(gid, f) { // j دخول | l مغادرة | m رسائل
  const s = (stats[gid] ??= {}), k = dayKey();
  if (!s[k]) {
    s[k] = { j: 0, l: 0, m: 0, v: 0 };
    const keys = Object.keys(s).sort();
    if (keys.length > 35) keys.slice(0, keys.length - 35).forEach((x) => delete s[x]);
  }
  s[k][f] = (s[k][f] || 0) + 1; saveStats();
}
function sumDays(gid, days) {
  const s = stats[gid] || {}, r = { j: 0, l: 0, m: 0, v: 0 };
  for (let n = 0; n < days; n++) {
    const d = s[dayKey(Date.now() - n * 864e5)];
    if (d) { r.j += d.j; r.l += d.l; r.m += d.m; r.v += d.v || 0; }
  }
  return r;
}
const ACT = require('./modules/activity')({ DATA_DIR, log, dayKey }); // رسائل/فويس كل عضو يومياً (!stats)
function statsCard(g) {
  const t = sumDays(g.id, 1), w = sumDays(g.id, 7), m = sumDays(g.id, 30);
  const f = (k) => `اليوم \`${t[k]}\` · الأسبوع \`${w[k]}\` · الشهر \`${m[k]}\``;
  return card({
    color: 0x5865f2, title: ':ic-chart: إحصاءات السيرفر',
    thumb: g.iconURL({ extension: 'png', size: 256 }) || iconURL('chart'),
    head: `**${g.name}**\n:ic-users: \`${g.memberCount}\` عضو الآن`,
    lines: [`:ic-inbox: **دخلوا** — ${f('j')}`, `:ic-outbox: **غادروا** — ${f('l')}`, `:ic-chat: **الرسائل** — ${f('m')}`],
    footer: `الأسبوع = آخر 7 أيام • الشهر = آخر 30 يوم • تبدأ من إضافة البوت • UTC${TZ_OFFSET >= 0 ? '+' : ''}${TZ_OFFSET}`,
  });
}

/* ───────────── تتبع الدعوات ───────────── */
const inviteCache = new Map();
const snap = (col) => new Map(col.map((i) => [i.code, { uses: i.uses || 0, max: i.maxUses || 0, user: i.inviter }]));
async function loadInvites(g) {
  try {
    if (!g.members.me?.permissions.has(P.ManageGuild)) return;
    inviteCache.set(g.id, snap(await g.invites.fetch()));
  } catch {}
}
const reloadTimers = new Map();
function scheduleReload(g) {
  if (reloadTimers.has(g.id)) return;
  reloadTimers.set(g.id, setTimeout(() => { reloadTimers.delete(g.id); loadInvites(g); }, 5000));
}
async function _find(g) {
  if (!g.members.me?.permissions.has(P.ManageGuild)) return null;
  const old = inviteCache.get(g.id) || new Map();
  const cur = await timeout(g.invites.fetch(), 3000);
  let used = null;
  for (const i of cur.values()) {
    if ((i.uses || 0) > (old.get(i.code)?.uses ?? 0)) { used = { user: i.inviter, code: i.code }; break; }
  }
  if (!used) { // دعوة استُنفدت واختفت
    for (const [code, o] of old) {
      if (!cur.has(code) && o.max > 0 && o.uses + 1 >= o.max) { used = { user: o.user, code }; break; }
    }
  }
  inviteCache.set(g.id, snap(cur));
  if (!used?.user) return null;
  const total = cur.filter((i) => i.inviter?.id === used.user.id).reduce((a, i) => a + (i.uses || 0), 0);
  return { user: used.user, total, code: used.code };
}
let inviteChain = Promise.resolve();
function findInviter(g) {
  const p = inviteChain.then(() => timeout(_find(g), 4000));
  inviteChain = p.catch(() => {});
  return p.catch(() => null);
}

/* ───────────── لوق دخول البوت لسيرفر جديد ───────────── */
const LOG_CHANNEL = process.env.LOG_CHANNEL || null; // فاضي = لا يرسل شي
const STREAM_URL = process.env.STREAM_URL || 'https://www.twitch.tv/kfo'; // لازم رابط Twitch أو YouTube

async function guildLink(g) {
  if (g.vanityURLCode) return `https://discord.gg/${g.vanityURLCode}`;
  const me = g.members.me;
  const ch = [g.systemChannel, ...g.channels.cache.filter((c) => c.type === ChannelType.GuildText).values()]
    .find((c) => c && c.permissionsFor(me)?.has(P.CreateInstantInvite));
  if (!ch) return 'غير متاح (ما عندي صلاحية Create Invite)';
  const inv = await ch.createInvite({ maxAge: 0, maxUses: 0, unique: false, reason: 'رابط السيرفر لسجل البوت' }).catch(() => null);
  return inv ? inv.url : 'غير متاح';
}
async function whoAdded(g) {
  if (!g.members.me?.permissions.has(P.ViewAuditLog)) return null;
  await sleep(1500); // الأوديت لوق يتأخر ثواني
  const logs = await g.fetchAuditLogs({ type: AuditLogEvent.BotAdd, limit: 5 }).catch(() => null);
  const e = logs?.entries.find((x) => x.targetId === client.user.id);
  return e?.executor || null;
}
async function logGuildJoin(g) {
  if (!LOG_CHANNEL) return;
  const ch = await client.channels.fetch(LOG_CHANNEL).catch(() => null);
  if (!ch) return log('log channel not found');
  const [owner, adder, link] = await Promise.all([g.fetchOwner().catch(() => null), whoAdded(g), guildLink(g)]);
  const e = card({
    color: 0x57f287, title: ':ic-check: تمت إضافة البوت لسيرفر جديد',
    thumb: g.iconURL({ extension: 'png', size: 256 }) || iconURL('check'),
    head: `**${g.name}**\n-# ID \`${g.id}\``,
    lines: [
      `:ic-link: **الرابط** — ${link}`,
      `:ic-plus: **اللي أضاف البوت** — ${adder ? `<@${adder.id}> \`${adder.id}\`` : 'غير معروف (يحتاج صلاحية View Audit Log)'}`,
      `:ic-crown: **المالك** — ${owner ? `<@${owner.id}> \`${owner.id}\`` : `<@${g.ownerId}>`}`,
      `:ic-users: **الأعضاء** — \`${g.memberCount}\``,
      `:ic-trend: **مجموع السيرفرات** — \`${client.guilds.cache.size}\``,
    ],
    footer: ts(Date.now(), 'f'),
  });
  await ch.send({ components: [e], flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } });
}

/* ───────────── نظام اللوقات ───────────── */
const LOGLANG = require('./modules/loglang');
const LOG_TYPES = {
  memberJoin: { name: 'log-member-join', label: ':ic-inbox: دخول الأعضاء' },
  memberLeave: { name: 'log-member-leave', label: ':ic-outbox: مغادرة الأعضاء' },
  botJoin: { name: 'log-bot-join', label: ':ic-robot: إضافة البوتات' },
  botLeave: { name: 'log-bot-leave', label: ':ic-trash: إزالة البوتات' },
  invites: { name: 'log-invites', label: ':ic-ticket: الدعوات' },
  roles: { name: 'log-member-role-update', label: ':ic-medal: الرتب' },
  ban: { name: 'log-ban', label: ':ic-noentry: باند / فك باند' },
  kick: { name: 'log-kick', label: ':ic-outbox: الطرد' },
  timeout: { name: 'log-timeout', label: ':ic-hourglass: التايم اوت' },
  protect: { name: 'log-raid-protection', label: ':ic-shield: حماية الدخول' },
  ageCheck: { name: 'log-account-age', label: ':ic-calendar: عمر الحسابات' },
  msgDelete: { name: 'log-message-delete', label: ':ic-trash: مسح الرسائل والصور' },
  msgEdit: { name: 'log-message-edit', label: ':ic-pencil: تعديل الرسائل' },
  roleCreate: { name: 'log-role-create', label: ':ic-plus: إنشاء رتبة' },
  roleEdit: { name: 'log-role-edit', label: ':ic-gear: تعديل رتبة' },
  roleDelete: { name: 'log-role-delete', label: ':ic-minus: حذف رتبة' },
  rolePerms: { name: 'log-role-permissions', label: ':ic-crown: صلاحيات الرتب' },
  channelCreate: { name: 'log-channel-create', label: ':ic-hash: إنشاء رومات' },
  channelDelete: { name: 'log-channel-delete', label: ':ic-cross: حذف رومات' },
  channelEdit: { name: 'log-channel-edit', label: ':ic-tools: تعديل رومات' },
  voiceMute: { name: 'log-voice-mute', label: ':ic-bell: ميوت صوتي' },
  voiceMove: { name: 'log-voice-move', label: ':ic-fast: تنقل صوتي' },
  voiceDeafen: { name: 'log-voice-deafen', label: ':ic-eye: دفن صوتي' },
  automod: { name: 'log-automod', label: ':ic-robot: الحماية التلقائية (AutoMod)' },
  emojis: { name: 'log-emojis', label: ':ic-party: الإيموجي (إضافة / تعديل / حذف)' },
  stickers: { name: 'log-stickers', label: ':ic-image: الستيكرات (إضافة / تعديل / حذف)' },
};
const LOG_KEYS = Object.keys(LOG_TYPES), LOG_SPLIT = Math.ceil(LOG_KEYS.length / 2);   // السلكت منيو أقصاها 25 خيار → قائمتين
const LOG_MENUS = [LOG_KEYS.slice(0, LOG_SPLIT), LOG_KEYS.slice(LOG_SPLIT)];
const LOG_COLOR = 0x5865f2;
const EXTRA_LOG_TYPES = {}; // لوقات حماية السيرفر (تُسجَّل من modules/protection) — خارج قائمة التبديل لأن السلكت منيو أقصاها 25
const allLogTypes = () => ({ ...LOG_TYPES, ...EXTRA_LOG_TYPES });

async function setupLogs(g) {
  const me = g.members.me, c = get(g.id);
  if (!me.permissions.has([P.ManageChannels, P.ManageRoles])) throw new Error('perm');
  // قنوات خاصة: مخفية عن الجميع، ويراها المشرفون والبوت
  const overwrites = [
    { id: g.id, deny: [P.ViewChannel] },
    { id: me.id, allow: [P.ViewChannel, P.SendMessages, P.EmbedLinks, P.ReadMessageHistory] },
  ];
  let cat = c.logs.category && g.channels.cache.get(c.logs.category);
  if (!cat || cat.type !== ChannelType.GuildCategory) {
    setupBusy.add(g.id);
    cat = await g.channels.create({ name: ':ic-clipboard: LOGS', type: ChannelType.GuildCategory, permissionOverwrites: overwrites, reason: 'تجهيز اللوقات' });
    c.logs.category = cat.id;
  }
  setupBusy.add(g.id);
  try {
  for (const [k, t] of Object.entries(allLogTypes())) {
    let ch = c.logs.ch[k] && g.channels.cache.get(c.logs.ch[k]);
    if (!ch) {
      ch = await g.channels.create({ name: t.name, type: ChannelType.GuildText, parent: cat.id, permissionOverwrites: overwrites, reason: 'تجهيز اللوقات' });
      c.logs.ch[k] = ch.id;
    }
    c.logs.on[k] = true;
  }
  } finally { setTimeout(() => setupBusy.delete(g.id), 5000); }
  save();
}
function logsPanel(c, note = '') {
  // سطور مضغوطة: إيموجي عادي للحالة وبدون رمز :ic- (كل رمز يتحول لإيموجي مخصص أطول بكثير ويتخطى حد 4000 حرف)
  const plain = (l) => String(l).replace(/^:ic-[a-z0-9]+:\s*/, '');
  const ln = (obj) => Object.entries(obj).map(([k, t]) =>
    `${c.logs.on[k] && c.logs.ch[k] ? '✅' : '⛔'} ${plain(t.label)} — ${c.logs.ch[k] ? `<#${c.logs.ch[k]}>` : 'غير مجهّز'}`);
  const n = logsCount(c);
  const lines = [`**اللوقات العامة**`, ...ln(LOG_TYPES), ...(Object.keys(EXTRA_LOG_TYPES).length ? ['', '**لوقات حماية السيرفر**', ...ln(EXTRA_LOG_TYPES)] : [])];
  return {
    content: note || '',
    embeds: [new EmbedBuilder().setColor(0xe8642c).setTitle(`:ic-clipboard: اللوقات • ${n.on}/${n.total} مفعّلة`)
      .setDescription([...lines, '', 'اضغط «تجهيز» لإنشاء كل القنوات (العامة + الحماية) وتفعيلها تلقائياً، أو اختر الأنواع العامة المفعّلة من القائمة.'].join('\n'))],
    components: [
      ...LOG_MENUS.map((keys, n) => row(new StringSelectMenuBuilder().setCustomId(n ? 'w:logs:toggle2' : 'w:logs:toggle').setPlaceholder(`الأنواع المفعّلة (${n + 1}/${LOG_MENUS.length})`).setMinValues(0).setMaxValues(keys.length)
        .addOptions(keys.map((value) => ({ label: LOG_TYPES[value].label, value, default: !!(c.logs.on[value] && c.logs.ch[value]) }))))),
      row(new ButtonBuilder().setCustomId('w:logs:setup').setLabel(':ic-tools: تجهيز اللوقات تلقائياً').setStyle(ButtonStyle.Success)),
    ],
  };
}
async function sendLog(g, key, box, files) {
  const c = get(g.id);
  if (!c.logs.on[key] || !c.logs.ch[key]) return;
  const ch = g.channels.cache.get(c.logs.ch[key]) || await g.channels.fetch(c.logs.ch[key]).catch((e) => (e.code === 10003 ? 'gone' : null));
  if (ch === 'gone') { delete c.logs.ch[key]; c.logs.on[key] = false; save(); return; } // إصلاح تلقائي
  if (!ch) return;
  await ch.send({ components: [LOGLANG(box, GS.langOf(g.id))], flags: MessageFlags.IsComponentsV2, files: files || [], allowedMentions: { parse: [] } }).catch((e) => log('logsend', e.message));
}
async function auditFind(g, type, targetId, wait = true) {
  if (!g.members.me?.permissions.has(P.ViewAuditLog)) return null;
  if (wait) await sleep(1500);
  const logs = await g.fetchAuditLogs({ type, limit: 6 }).catch(() => null);
  return logs?.entries.find((e) => e.targetId === targetId && Date.now() - e.createdTimestamp < 20000) || null;
}
const ts = (ms, f = 'F') => `<t:${Math.floor(ms / 1000)}:${f}>`;
const uline = (u) => (u ? `<@${u.id}> \`${u.id}\`` : 'Unknown');
function dur(ms) {
  const m = Math.floor(ms / 6e4), h = Math.floor(ms / 36e5), d = Math.floor(ms / 864e5);
  if (m < 60) return `${Math.max(m, 0)} minutes`;
  if (h < 48) return `${h} hours`;
  if (d < 14) return `${d} days`;
  if (d < 60) return `${Math.floor(d / 7)} weeks`;
  return `${Math.floor(d / 30)} months`;
}
/* ── بطاقات V2 الاحترافية ── */
const LC = { join: 0x2ecc71, leave: 0xe74c3c, botJoin: 0x5865f2, botLeave: 0xe67e22, invite: 0x9b59b6, inviteDel: 0xe74c3c, roleAdd: 0xf1c40f, roleDel: 0xe67e22, roleFail: 0xe74c3c };
const iconURL = (key) => { const c = iconCache.get(key); return c ? `https://cdn.discordapp.com/emojis/${c.id}.${c.animated ? 'gif' : 'png'}?size=256&quality=lossless` : null; };
const avatarURL = (u) => u.displayAvatarURL({ extension: 'png', size: 256, forceStatic: true });
function card({ color, title, head, thumb, lines, footer }) {
  const box = new ContainerBuilder().setAccentColor(color);
  const top = new TextDisplayBuilder().setContent(`## ${title}\n${head}`);
  if (thumb) box.addSectionComponents(new SectionBuilder().addTextDisplayComponents(top).setThumbnailAccessory(new ThumbnailBuilder().setURL(thumb)));
  else box.addTextDisplayComponents(top);
  box.addSeparatorComponents(new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small))
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(lines.join('\n')));
  if (footer) {
    box.addSeparatorComponents(new SeparatorBuilder().setDivider(false).setSpacing(SeparatorSpacingSize.Small))
      .addTextDisplayComponents(new TextDisplayBuilder().setContent(`-# ${footer}`));
  }
  return box;
}
const who = (u) => `<@${u.id}> · \`${u.username}\`\n-# ID \`${u.id}\``;

async function logMemberJoin(m, inv, fallback) {
  const g = m.guild, u = m.user;
  await sendLog(g, 'memberJoin', card({
    color: LC.join, title: ':ic-inbox: New Member Joined', thumb: avatarURL(u), head: who(u),
    lines: [
      `:ic-calendar: **Account Created** — ${ts(u.createdTimestamp)} (${ts(u.createdTimestamp, 'R')})`,
      `:ic-hourglass: **Account Age** — \`${Math.floor((Date.now() - u.createdTimestamp) / 864e5)}\` days`,
      `:ic-users: **Member Count** — \`${g.memberCount}\``,
      `:ic-ticket: **Invite** — \`${fallback ? 'Server Owner (Fallback)' : inv?.code || 'Unknown'}\``,
      `:ic-sendmail: **Invited By** — ${uline(inv?.user)}`,
    ],
    footer: `Member #${g.memberCount} • ${ts(Date.now(), 'f')}`,
  }));
}
async function logMemberLeft(m) {
  const g = m.guild, u = m.user;
  if (!u) return;
  const known = !m.partial && m.joinedTimestamp;
  const roles = !m.partial ? m.roles.cache.filter((r) => r.id !== g.id).map((r) => `<@&${r.id}>`) : null;
  await sendLog(g, 'memberLeave', card({
    color: LC.leave, title: ':ic-outbox: Member Left', thumb: avatarURL(u), head: who(u),
    lines: [
      `:ic-calendar: **Joined At** — ${known ? ts(m.joinedTimestamp) : 'Unknown'}`,
      `:ic-hourglass: **Time in Server** — \`${known ? dur(Date.now() - m.joinedTimestamp) : 'Unknown'}\``,
      `:ic-users: **Member Count** — \`${g.memberCount}\``,
      `:ic-medal: **Roles** — ${roles === null ? 'Unknown' : roles.length ? roles.slice(0, 15).join(' ') + (roles.length > 15 ? ` +${roles.length - 15}` : '') : '`None`'}`,
    ],
    footer: `Current count: ${g.memberCount} members • ${ts(Date.now(), 'f')}`,
  }));
}
async function logBotAdded(m, byKnown) {
  const g = m.guild, u = m.user;
  const by = byKnown || (await auditFind(g, AuditLogEvent.BotAdd, u.id))?.executor;
  await sendLog(g, 'botJoin', card({
    color: LC.botJoin, title: ':ic-robot: Bot Added', thumb: iconURL('robot') || avatarURL(u), head: who(u),
    lines: [
      `:ic-calendar: **Account Created** — ${ts(u.createdTimestamp, 'R')}`,
      `:ic-user: **Added By** — ${uline(by)}`,
    ],
    footer: ts(Date.now(), 'f'),
  }));
}
async function logBotRemoved(m) {
  const g = m.guild, u = m.user;
  await sleep(1500);
  const kick = await auditFind(g, AuditLogEvent.MemberKick, u.id, false);
  const ban = kick ? null : await auditFind(g, AuditLogEvent.MemberBanAdd, u.id, false);
  const by = (kick || ban)?.executor;
  await sendLog(g, 'botLeave', card({
    color: LC.botLeave, title: ':ic-trash: Bot Removed', thumb: iconURL('trash') || avatarURL(u), head: who(u),
    lines: [
      `:ic-gear: **Method** — \`${kick ? 'Kicked' : ban ? 'Banned' : 'Left'}\``,
      ...(by ? [`:ic-user: **Removed By** — ${uline(by)}`] : []),
    ],
    footer: ts(Date.now(), 'f'),
  }));
}
async function logInvite(inv, created) {
  const g = client.guilds.cache.get(inv.guild?.id);
  if (!g) return;
  const by = inv.inviter;
  const age = !inv.maxAge ? 'Never' : `${Math.round(inv.maxAge / 3600)}h`;
  const lines = [
    `:ic-link: **Code** — \`${inv.code}\``,
    `:ic-target: **Channel** — ${inv.channelId ? `<#${inv.channelId}>` : 'Unknown'}`,
  ];
  if (created) lines.push(
    `:ic-user: **Created By** — ${uline(by)}`,
    `:ic-hourglass: **Max Age** — \`${age}\``,
    `:ic-clipboard: **Max Uses** — \`${inv.maxUses ? inv.maxUses : 'Unlimited'}\``,
    `:ic-gear: **Temporary** — \`${inv.temporary ? 'Yes' : 'No'}\``);
  await sendLog(g, 'invites', card({
    color: created ? LC.invite : LC.inviteDel, title: created ? ':ic-ticket: Invite Created' : ':ic-trash: Invite Deleted',
    thumb: iconURL(created ? 'ticket' : 'trash'),
    head: created ? 'A new invite link was created' : 'An invite link was deleted', lines, footer: ts(Date.now(), 'f'),
  }));
}

/* ── لوق الرتب ── */
const ROLE_REASONS = {
  missing_role: ['Auto role was not found (it may have been deleted)', 'Choose a new auto role from the !welcome panel'],
  no_perm: ['The bot is missing the Manage Roles permission', 'Give the bot the Manage Roles permission'],
  hierarchy: ["The role is above the bot's highest role, or it is a managed role", 'Move the bot role above the auto role'],
  left: ['The member left before the role could be assigned', null],
  failed: ['Discord API error after 5 attempts', 'Check the bot permissions and try again'],
};
const roleThrottle = new Map();
const logBusy = (g) => (joins.get(g.id) || []).filter((t) => Date.now() - t < 10000).length >= HEAVY_JOINS;
async function logRole(member, rid, ok, reason, detail) {
  const g = member.guild, u = member.user, c = get(g.id);
  if (!c.logs.on.roles || !c.logs.ch.roles) return;
  if (logBusy(g)) { // ضغط دخول: نموذج واحد لكل سبب كل دقيقة
    const k = `${g.id}:${ok ? 'ok' : reason}`;
    if (Date.now() - (roleThrottle.get(k) || 0) < 60000) return;
    roleThrottle.set(k, Date.now());
  }
  const role = `<@&${rid}> \`${rid}\``;
  if (ok) {
    return sendLog(g, 'roles', card({
      color: LC.roleAdd, title: ':ic-medal: Role Added', thumb: iconURL('medal'), head: who(u),
      lines: [`:ic-medal: **Role** — ${role}`, `:ic-gear: **Added By** — ${uline(client.user)}`], footer: ts(Date.now(), 'f'),
    }));
  }
  const [why, fix] = ROLE_REASONS[reason] || ROLE_REASONS.failed;
  await sendLog(g, 'roles', card({
    color: LC.roleFail, title: ':ic-warn: Role Not Added', thumb: iconURL('warn'), head: who(u),
    lines: [
      `:ic-medal: **Role** — ${rid ? role : 'Not set'}`,
      `:ic-cross: **Reason** — ${why}${detail ? ` (\`${String(detail).slice(0, 120)}\`)` : ''}`,
      ...(fix ? [`:ic-tools: **How to fix** — ${fix}`] : []),
    ],
    footer: ts(Date.now(), 'f'),
  }));
}
async function logRoleDiff(o, n) {
  if (o.partial || !n.guild || PG?.isOwnChange(n.guild.id, n.id)) return;
  const g = n.guild, c = get(g.id);
  if (!c.logs.on.roles || !c.logs.ch.roles || logBusy(g)) return;
  const added = n.roles.cache.filter((r) => !o.roles.cache.has(r.id));
  const removed = o.roles.cache.filter((r) => !n.roles.cache.has(r.id));
  if (!added.size && !removed.size) return;
  let entries = null;
  if (g.members.me?.permissions.has(P.ViewAuditLog)) {
    await sleep(1500);
    entries = (await g.fetchAuditLogs({ type: AuditLogEvent.MemberRoleUpdate, limit: 10 }).catch(() => null))?.entries;
  }
  const by = (rid, key) => entries?.find((e) => e.targetId === n.id && Date.now() - e.createdTimestamp < 20000
    && e.changes?.some((ch) => ch.key === key && ch.new?.some((r) => r.id === rid)))?.executor;
  // لو المنفّذ البوت → شخص كتب أمر (!arole / !prison / !roleall ...) فنعرض اسمه + الأمر + السبب
  const viaOf = (ex, rid) => (ex?.id === client.user.id ? TRACE.findRole(g.id, n.id, rid) : null);
  for (const [rid, r] of added) {
    if ((autoMarks.get(`${g.id}:${n.id}:${rid}`) || 0) > Date.now()) continue; // سجّلها البوت بنفسه
    const e = by(rid, '$add'), mk = viaOf(e, rid);
    await sendLog(g, 'roles', card({
      color: LC.roleAdd, title: ':ic-medal: Role Added', thumb: iconURL('medal'), head: who(n.user),
      lines: [`:ic-medal: **Role** — <@&${rid}> \`${rid}\``, `:ic-gear: **Added By** — ${mk ? viaTxt(mk) : e ? uline(e) : 'Unknown'}`, ...(mk?.reason ? [reasonLine(mk.reason)] : [])],
      footer: ts(Date.now(), 'f'),
    }));
  }
  for (const [rid] of removed) {
    const e = by(rid, '$remove'), mk = viaOf(e, rid);
    await sendLog(g, 'roles', card({
      color: LC.roleDel, title: ':ic-trash: Role Removed', thumb: iconURL('trash'), head: who(n.user),
      lines: [`:ic-medal: **Role** — <@&${rid}> \`${rid}\``, `:ic-gear: **Removed By** — ${mk ? viaTxt(mk) : e ? uline(e) : 'Unknown'}`, ...(mk?.reason ? [reasonLine(mk.reason)] : [])],
      footer: ts(Date.now(), 'f'),
    }));
  }
}

/* ───────────── الأيقونات المخصصة (Application Emojis) ───────────── */
// في الكود تُكتب الأيقونة هكذا :ic-اسم: وتتحول تلقائياً لأيقونة مخصصة (متحركة أو ثابتة)
const ICON_DIR = path.join(__dirname, '..', 'assets', 'icons');
const K2U = new Map();            // اسم الأيقونة → إيموجي احتياطي (فقط لو تعذّر رفع الأيقونة)
const iconCache = new Map();      // اسم الأيقونة → { id, name, animated }
try {
  const j = JSON.parse(fs.readFileSync(path.join(ICON_DIR, 'icons.json'), 'utf8'));
  for (const [k, u] of Object.entries(j.icons)) K2U.set(k, u);
} catch (e) { log('icons.json', e.message); }
const TOKEN = /:ic-([a-z0-9]+):/g;
const LEAD = /^:ic-([a-z0-9]+):\s*/;

const ICON_CACHE_FILE = path.join(DATA_DIR, 'icons-cache.json');
// كاش محفوظ بالقرص: عند إعادة التشغيل الأيقونات تشتغل فوراً حتى قبل ما تخلص المزامنة مع ديسكورد
try { for (const [k, v] of Object.entries(JSON.parse(fs.readFileSync(ICON_CACHE_FILE, 'utf8')))) if (v?.id && v?.name) iconCache.set(k, v); } catch {}
let iconSaveT = null;
const saveIconCache = () => { clearTimeout(iconSaveT); iconSaveT = setTimeout(() => { try { fs.mkdirSync(DATA_DIR, { recursive: true }); fs.writeFileSync(ICON_CACHE_FILE, JSON.stringify(Object.fromEntries(iconCache))); } catch (e) { log('icons-cache', e.message); } }, 300); };
let iconRateLogged = false;

async function syncIcons() {
  const em = client.application?.emojis;
  if (!em?.fetch) return log('application emojis غير مدعومة (حدّث discord.js إلى 14.17 أو أحدث)');
  if (!iconRateLogged && client.rest?.on) { iconRateLogged = true; client.rest.on('rateLimited', (i) => console.log(`[rate-limit] ${i.method} ${i.route} — انتظار ${Math.round(i.timeToReset / 1000)}ث`)); }
  let existing;
  try { existing = [...(await em.fetch()).values()]; } catch (err) { return log('icons: تعذّر جلب إيموجيات التطبيق', err.message); }
  const alive = new Set(existing.map((x) => x.id));
  for (const [k, v] of [...iconCache]) if (!alive.has(v.id)) iconCache.delete(k); // إيموجي انحذف من ديسكورد
  // ملف واحد لكل اسم: لو في png و gif بنفس الاسم يُستخدم الـ png (الثابت)
  const files = new Map();
  for (const f of fs.readdirSync(ICON_DIR)) {
    const m = f.match(/^(.+)\.(png|gif)$/);
    if (m && (!files.has(m[1]) || m[2] === 'png')) files.set(m[1], f);
  }
  // المرحلة 1 (بدون أي رفع، فورية): كل أيقونة موجودة أصلاً بديسكورد تُفعّل حالاً (النسخة الحالية، وإلا أي نسخة قديمة منها)
  const todo = [];
  for (const [key, f] of files) {
    try {
      const file = path.join(ICON_DIR, f);
      const hash = crypto.createHash('sha1').update(fs.readFileSync(file)).digest('hex').slice(0, 6);
      const name = `k_${key}_${hash}`, rx = new RegExp(`^k_${key}_[0-9a-f]{6}$`);
      const exact = existing.find((x) => x.name === name), any = exact || existing.find((x) => rx.test(x.name));
      if (any) iconCache.set(key, { id: any.id, name: any.name, animated: any.animated ?? f.endsWith('.gif') });
      if (!exact) todo.push({ key, f, file, name, rx });
    } catch (err) { log('icon', key, err.message); }
  }
  // تنظيف: أي أيقونة مخصصة قديمة (k_اسم_هاش) ما لها ملف حالياً تُحذف من ديسكورد (تقليل العدد) وترجع للإيموجي الاحتياطي
  for (const x of [...existing]) {
    const m = x.name.match(/^k_([a-z0-9]+)_[0-9a-f]{6}$/);
    if (m && !files.has(m[1])) {
      try { await x.delete(); existing.splice(existing.indexOf(x), 1); if (iconCache.get(m[1])?.id === x.id) iconCache.delete(m[1]); console.log(`[icons] حُذفت أيقونة قديمة: ${m[1]}`); } catch (err) { log('icon-clean', m[1], err.message); }
      await sleep(600);
    }
  }
  saveIconCache();
  console.log(`[icons] جاهزة فوراً: ${iconCache.size}/${files.size} • تحتاج رفع: ${todo.length}`);
  // المرحلة 2: رفع الناقص بهدوء (النسخة القديمة تنحذف فقط بعد نجاح رفع الجديدة)
  let ok = 0; const failed = [];
  for (const t of todo) {
    try {
      const e = await em.create({ attachment: t.file, name: t.name });
      existing.push(e);
      iconCache.set(t.key, { id: e.id, name: e.name, animated: e.animated ?? t.f.endsWith('.gif') });
      saveIconCache(); ok++;
      console.log(`[icons] رُفعت: ${t.key} (${ok}/${todo.length})`);
      for (const old of existing.filter((x) => x.id !== e.id && t.rx.test(x.name))) { await old.delete().catch(() => {}); existing.splice(existing.indexOf(old), 1); }
    } catch (err) { failed.push(t.key); log('emoji', t.key, err.message); }
    await sleep(1200);
  }
  console.log(`[icons] انتهت المزامنة: ${iconCache.size}/${files.size} جاهزة${failed.length ? ` • فشل: ${failed.join(', ')}` : ''}`);
}

const iconObj = (key) => {
  const c = iconCache.get(key);
  return c ? { id: c.id, name: c.name, animated: c.animated } : K2U.has(key) ? { name: K2U.get(key) } : null;
};
// للريأكشنات (msg.react) نحتاج name:id بدل النص — يرجع الاحتياطي (يونيكود) لو الأيقونة لسا ما اترفعت
const iconReact = (key) => { const c = iconCache.get(key); return c ? `${c.name}:${c.id}` : (K2U.get(key) || ''); };
function convText(str) {
  if (typeof str !== 'string' || !str.includes(':ic-')) return str;
  return str.split(/(`[^`]*`)/).map((part, i) => (i % 2 ? part : part.replace(TOKEN, (m, k) => {
    const c = iconCache.get(k);
    return c ? `<${c.animated ? 'a' : ''}:${c.name}:${c.id}>` : (K2U.get(k) || '');
  }))).join('');
}
function convComp(c) {
  if (!c || typeof c !== 'object') return;
  if (c.type === 10 && typeof c.content === 'string') c.content = convText(c.content); // TextDisplay (V2)
  if (c.accessory) convComp(c.accessory);
  if (typeof c.label === 'string' && c.label.includes(':ic-')) {
    const m = c.label.match(LEAD);
    if (m && !(c.emoji && (c.emoji.id || c.emoji.name))) {
      const e = iconObj(m[1]);
      if (e) { c.emoji = e; c.label = c.label.slice(m[0].length); }
    }
    c.label = c.label.replace(TOKEN, (x, k) => K2U.get(k) || '');
    if (!c.label && !c.emoji) c.label = '•';
    if (c.label === '') delete c.label;
  }
  (c.options || []).forEach(convComp); (c.components || []).forEach(convComp);
}
function emojify(b) {
  if (!b || typeof b !== 'object') return b;
  b.content = convText(b.content);
  for (const e of b.embeds || []) {
    e.title = convText(e.title); e.description = convText(e.description);
    for (const f of e.fields || []) { f.name = convText(f.name); f.value = convText(f.value); }
  }
  (b.components || []).forEach(convComp);
  return b;
}
// نقطة واحدة: كل رسائل البوت تمر من هنا (إلا رسائل الترحيب/الخاص اللي كتبها العضو)
const _resolveBody = MessagePayload.prototype.resolveBody;
MessagePayload.prototype.resolveBody = function () {
  const had = !!this.body;
  _resolveBody.call(this);
  if (!had && !this.options?.rawEmoji) { try { emojify(this.body); } catch (e) { log('emojify', e.message); } }
  return this;
};

/* ───────────── البوت ───────────── */
const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent, GatewayIntentBits.GuildInvites, GatewayIntentBits.GuildModeration, GatewayIntentBits.GuildVoiceStates, GatewayIntentBits.GuildMessageReactions, GatewayIntentBits.GuildExpressions, ...(process.env.NO_PRESENCE ? [] : [GatewayIntentBits.GuildPresences])],
  partials: [Partials.GuildMember, Partials.User, Partials.Message, Partials.Channel, Partials.Reaction], // عشان تظهر مغادرة الأعضاء غير المخزّنين
});
client.setMaxListeners(0); // البوت فيه معالجات كثيرة للرسائل والتفاعلات (بدون تحذير MaxListeners)
/* تحديث اللوحات بنفس الرسالة (!admin • !welcome): لازم يُسجَّل قبل أي معالج تفاعلات */
const INPLACE = require('./modules/inplace')(client);
/* الإعدادات العامة: لازم تُسجَّل قبل أي معالج رسائل (تحويل البيرفكس) — تعبّأ بقية التبعيات لاحقاً */
const GSD = {};
const GS = require('./modules/general')({ client, log, DATA_DIR, deps: GSD });
client.once(Events.ClientReady, () => {
  console.log(`[ready] ${client.user.tag} جاهز`);
  client.user.setPresence({
    status: 'dnd',
    activities: [{ name: '!admin | Kfo sys', type: ActivityType.Streaming, url: STREAM_URL }],
  });
  client.guilds.cache.forEach(loadInvites);
  syncIcons().catch((e) => log('icons', e.message));
});
client.on(Events.GuildCreate, (g) => { loadInvites(g); logGuildJoin(g).catch((e) => log('guildlog', e.message)); });
client.on(Events.InviteCreate, (inv) => {
  const m = inviteCache.get(inv.guild?.id); if (m) m.set(inv.code, { uses: inv.uses || 0, max: inv.maxUses || 0, user: inv.inviter });
  logInvite(inv, true).catch((e) => log('log', e.message));
});
client.on(Events.InviteDelete, (inv) => logInvite(inv, false).catch((e) => log('log', e.message)));
client.on(Events.GuildMemberRemove, (m) => {
  if (!m.user?.bot) CMD?.recordLeave(m);
  if (!m.user?.bot) bump(m.guild.id, 'l');
  (m.user?.bot ? logBotRemoved(m) : logMemberLeft(m)).catch((e) => log('log', e.message));
  if (!m.user?.bot) logKick(m).catch((e) => log('log', e.message));
  sendLeave(m).catch((e) => log('leave', e.message));
});
client.on(Events.GuildMemberAdd, async (m) => {
  try { if (!m.user.bot) bump(m.guild.id, 'j'); } catch {}
  let removed = null;
  try { removed = (await protectJoin(m)) || (await checkAge(m)); } catch (e) { log('protect', e.message); }
  if (removed) return void logMemberJoin(m, null, false).catch((e) => log('log', e.message));
  if (!CMD?.isPrisoned?.(m.guild.id, m.id)) queueRole(m); // المسجون ما ياخذ الرتبة التلقائية
  // الرتبة أولاً ومستقلة عن الترحيب
  sendWelcome(m).catch((e) => log('join', e.message));
});
// عضو اجتاز شاشة القبول (pending) → تأكد من الرتبة
client.on(Events.GuildMemberUpdate, (o, n) => {
  if (o.pending && !n.pending && !CMD?.isPrisoned?.(n.guild.id, n.id)) queueRole(n);
  logRoleDiff(o, n).catch((e) => log('log', e.message));
  logTimeoutDiff(o, n).catch((e) => log('log', e.message));
});

// إصلاح تلقائي عند حذف قناة/رتبة
client.on(Events.ChannelDelete, (ch) => {
  if (!ch.guild) return; logChannelDelete(ch).catch((e) => log('log', e.message)); const c = get(ch.guild.id);
  if (c.textChannel === ch.id) c.textChannel = null;
  if (c.imageChannel === ch.id) c.imageChannel = null;
  for (const k of Object.keys(allLogTypes())) if (c.logs.ch[k] === ch.id) { delete c.logs.ch[k]; c.logs.on[k] = false; }
  if (c.logs.category === ch.id) c.logs.category = null;
  save();
});
client.on(Events.GuildRoleDelete, (r) => {
  logRoleDelete(r).catch((e) => log('log', e.message));
  const c = get(r.guild.id);
  if (c.autoRole === r.id) c.autoRole = null;
  if (c.botRole === r.id) c.botRole = null; save();
});

/* لوحات !colors / !welcome / !admin — يستخدمها أمر الكتابة وأمر السلاش (/colors /welcome /admin) بنفس الصلاحيات */
async function openColors(msg) {
  if (!msg.member.permissions.has(P.Administrator) && !TRUST.is(msg.guild, msg.author.id)) return void msg.reply(':ic-cross: هذا الأمر للمشرفين (Administrator) فقط.');
  return void msg.reply({ ...(await RC.home(msg.guild, get(msg.guild.id))), allowedMentions: { repliedUser: false } });
}
async function openMainPanel(msg, cmd) {
  const trusted = TRUST.is(msg.guild, msg.author.id);
  if (cmd === '!admin' && !trusted) return void msg.reply(':ic-noentry: لوحة الأدمن لصاحب السيرفر والموثوقين فقط.');
  if (!msg.member.permissions.has(P.Administrator) && !trusted) return void msg.reply(':ic-cross: هذا الأمر للمشرفين (Administrator) فقط.');
  const body = cmd === '!admin' ? adminPanel(msg.guild) : await welcomePanel(msg.guild, msg.author);
  const sent = await msg.reply({ ...body, allowedMentions: { repliedUser: false } });
  INPLACE.track(sent.id, cmd === '!admin' ? (g) => adminPanel(g) : (g, u) => welcomePanel(g, u)); // الأقسام تتحدث بنفس الرسالة
}

client.on(Events.MessageCreate, async (msg) => {
  try {
    if (msg.guild && msg.author.id !== client.user.id) storeMsg(msg);
    if (msg.author.bot || !msg.guild) return;
    bump(msg.guild.id, 'm'); ACT.msg(msg.guild.id, msg.author.id);
    cacheImages(msg).catch((e) => log('imgcache', e.message));
    const cmd = msg.content.trim().toLowerCase();
    if (cmd === '!colors') return void (await openColors(msg));
    if (cmd === '!language' || cmd === '!lang') return void (GS.canManage(msg.guild, msg.author.id) ? await msg.reply({ ...GS.langCard(msg.guild), allowedMentions: { repliedUser: false } }) : await msg.reply(':ic-noentry: تغيير اللغة لصاحب السيرفر والموثوقين فقط.'));
    if (cmd === '!punishmentlog' || cmd === '!plog') return void (TRUST.is(msg.guild, msg.author.id) && PLG ? await msg.reply({ ...PLG.home(msg.guild, msg.author.id), allowedMentions: { repliedUser: false } }) : await msg.reply(':ic-noentry: توثيق العقوبات لصاحب السيرفر والموثوقين فقط.'));
    if (cmd === '!welcome' || cmd === '!admin') await openMainPanel(msg, cmd);
  } catch (e) { log('cmd', e.message); }
});

const row = (...c) => new ActionRowBuilder().addComponents(...c);

client.on(Events.InteractionCreate, async (i) => {
  try {
    if (i.customId === 'cs:open') return void (await PF.handle(i));   // أزرار تخصيص قديمة تفتح اللوحة الجديدة
    if (i.customId?.startsWith('cs:')) return void (await CS.handle(i)); // تخصيص البطاقات (cardstyle.js)
    if (i.customId?.startsWith('pf:')) return void (await PF.handle(i)); // تخصيص البروفايل (profile.js)
    if (i.customId?.startsWith('ach:')) return void (await ACH.handle(i)); // لوحة الإنجازات (achievements.js)
    /* تبديل التوب صوتي/كتابي */
    if (i.isButton?.() && i.customId?.startsWith('lvtop:')) {
      const [, type, uid] = i.customId.split(':');
      if (!i.guild) return;
      if (i.user.id !== uid) return void i.reply({ content: 'هذا التوب مو لك، اكتب أمر التوب بنفسك.', flags: EPHEMERAL });
      await i.deferUpdate();
      const L0 = lvCfg(get(i.guild.id));
      const png = await enqueue(() => renderTop(i.guild, type === 'v' ? 'v' : 't', uid, L0));
      return void await i.editReply({ files: [new AttachmentBuilder(png, { name: `top-${type}.png` })], attachments: [], components: [lvTopRow(type === 'v' ? 'v' : 't', uid)] });
    }
    if (!i.guild || !i.customId?.startsWith('w:')) return;
    const trusted = TRUST.is(i.guild, i.user.id);
    if (!i.memberPermissions?.has(P.Administrator) && !trusted)
      return void i.reply({ content: ':ic-cross: للمشرفين (Administrator) فقط.', flags: EPHEMERAL });
    if (!trusted && (i.customId.startsWith('w:am:') || i.customId.startsWith('w:modal:am'))) return void i.reply({ content: ':ic-noentry: لوحة الحماية التلقائية لصاحب السيرفر والموثوقين فقط.', flags: EPHEMERAL });
    if ((i.customId === 'w:amenu' || i.customId.startsWith('w:aq:')) && !trusted) return void i.reply({ content: ':ic-noentry: لوحة الأدمن لصاحب السيرفر والموثوقين فقط.', flags: EPHEMERAL });
    const c = get(i.guild.id);
    if (i.customId === 'w:home') { // رجوع للوحة الرئيسية بنفس الرسالة
      const ent = INPLACE.get(i.message?.id);
      await i.deferUpdate(); // رسم المعاينة ممكن ياخذ أكثر من مهلة 3 ثواني
      return void (await i.editReply(ent ? await ent.home(i.guild, i.user) : adminPanel(i.guild)));
    }
    const [, kind, a, b2] = i.customId.split(':');
    const redraw = async (view = 'main') => {
      if (view === 'main') { // اللوحة الرئيسية V2 ثابتة: نكتفي بتأكيد مخفي بدل إعادة رسمها
        if (INPLACE.has(i.message?.id)) return void (await i.update({ content: ':ic-check: تم الحفظ.' })); // لوحة متتبَّعة: تأكيد بنفس الرسالة
        if (i.isButton?.() && i.message?.flags?.has(MessageFlags.Ephemeral)) return void (await i.update({ content: ':ic-check: تم الحفظ.', embeds: [], components: [], files: [], attachments: [] }));
        return void (await i.reply({ content: ':ic-check: تم الحفظ.', flags: EPHEMERAL }));
      }
      await i.deferUpdate();
      await i.editReply(await panelPayload(i.guild, i.user, view, steps.get(i.message?.id) ?? 10));
    };

    /* القائمة الرئيسية */
    if (i.customId === 'w:menu' || i.customId === 'w:amenu' || i.customId.startsWith('w:aq:')) {
      const v = i.customId.startsWith('w:aq:') ? i.customId.slice(5) : i.values[0]; // زر وصول سريع = نفس خيار القائمة
      const eph = i.message?.flags?.has(MessageFlags.Ephemeral) || INPLACE.has(i.message?.id);
      if (v === 'automod' && !trusted) return void i.reply({ content: ':ic-noentry: لوحة الحماية التلقائية لصاحب السيرفر والموثوقين فقط.', flags: EPHEMERAL });
      if (v === 'general') return void await GS.open(i);
      if (v === 'sstats') return void await i.reply(trusted && SSTATS ? { ...SSTATS.home(i.guild), flags: EPHEMERAL | MessageFlags.IsComponentsV2 } : { content: ':ic-noentry: إحصائيات السيرفر لصاحب السيرفر والموثوقين فقط.', flags: EPHEMERAL });
      if (v === 'plog') return void i.reply(trusted && PLG ? { ...PLG.home(i.guild, i.user.id), flags: EPHEMERAL | MessageFlags.IsComponentsV2 } : { content: ':ic-noentry: توثيق العقوبات لصاحب السيرفر والموثوقين فقط.', flags: EPHEMERAL });
      if (v === 'padm') return void i.reply(trusted && CMD?.punishAdmins ? { ...CMD.punishAdmins.home(i.guild, i.user.id), flags: EPHEMERAL | MessageFlags.IsComponentsV2 } : { content: ':ic-noentry: مسؤولو العقوبات لصاحب السيرفر والموثوقين فقط.', flags: EPHEMERAL });
      if (v === 'rolelock') return void i.reply(trusted ? { ...RL.home(i.guild, i.user.id), flags: EPHEMERAL | MessageFlags.IsComponentsV2 } : { content: ':ic-noentry: الرتب المحمية لصاحب السيرفر والموثوقين فقط.', flags: EPHEMERAL });
      if (v === 'cmds' && !trusted) return void i.reply({ content: ':ic-noentry: لوحة الأوامر لصاحب السيرفر والموثوقين فقط.', flags: EPHEMERAL });
      if (v === 'cmds') return void i.reply({ ...CMD.homePanel(i.guild), flags: EPHEMERAL | MessageFlags.IsComponentsV2 });
      if (v === 'prot') return void i.reply(trusted && PROT ? { ...PROT.home(i.guild), flags: EPHEMERAL | MessageFlags.IsComponentsV2 } : { content: ':ic-noentry: حماية السيرفر لصاحب السيرفر والموثوقين فقط.', flags: EPHEMERAL });
      if (CATS[v]) return void i.reply({ ...catPanel(v, '', i.guild), flags: EPHEMERAL | MessageFlags.IsComponentsV2 });
      if (v === 'rr' || v === 'xr') return void i.reply({ ...RX.home(v, i.guild, c), flags: EPHEMERAL | MessageFlags.IsComponentsV2 });
      if (v === 'colors') { await i.deferReply({ flags: EPHEMERAL }); return void (await i.editReply({ ...(await RC.home(i.guild, c)), flags: MessageFlags.IsComponentsV2 })); }
      if (v === 'level' || v === 'ar') { lvCfg(c); const p0 = EXTRA_PANELS[v](c); return void i.reply({ ...p0, flags: (p0.flags || 0) | EPHEMERAL }); }
      if (eph && (v === 'toggle' || v === 'showname')) {
        if (v === 'toggle') c.enabled = !c.enabled; else c.showName = !c.showName; save();
        await i.update(catPanel('cat_welcome', ':ic-check: تم.', i.guild)); return void refreshMain(i.guild, i.user);
      }
      if (v === 'avatar' || v === 'name') { await i.deferReply({ flags: EPHEMERAL }); return void i.editReply(await panelPayload(i.guild, i.user, v, 10)); }
      if (v === 'toggle') { c.enabled = !c.enabled; save(); return void i.reply({ content: `:ic-check: الترحيب الآن **${c.enabled ? 'مفعّل' : 'معطّل'}**.`, flags: EPHEMERAL }); }
      if (v === 'showname') { c.showName = !c.showName; save(); return void i.reply({ content: `:ic-check: اسم المستخدم بالصورة الآن **${c.showName ? 'ظاهر' : 'مخفي'}**.`, flags: EPHEMERAL }); }
      if (v === 'dm') return void i.reply({ content: ':ic-noentry: رسالة الترحيب بالخاص متوقفة حتى ما ينحظر البوت من ديسكورد.', flags: EPHEMERAL });
      if (CHOICES[v]) {
        const ch = CHOICES[v];
        const comps = [row(new StringSelectMenuBuilder().setCustomId(`w:set:${v}`)
          .setPlaceholder(ch.ph).addOptions(ch.opts.map(([value, label]) => ({ value, label, default: c[ch.key] === value }))))];
        return void i.reply({ flags: EPHEMERAL, components: comps });
      }
      if (v === 'message') {
        return void i.showModal(new ModalBuilder().setCustomId('w:modal:msg').setTitle('رسالة الترحيب').addComponents(row(
          new TextInputBuilder().setCustomId('v').setLabel('نص الترحيب (المتغيرات من قائمة المتغيرات)')
            .setStyle(TextInputStyle.Paragraph).setValue(c.message.slice(0, 1500)).setMaxLength(1500).setRequired(true))));
      }
      if (v === 'channels') {
        const types = [ChannelType.GuildText, ChannelType.GuildAnnouncement];
        return void i.reply({ flags: EPHEMERAL, content: 'اختر القنوات:', components: [
          row(new ChannelSelectMenuBuilder().setCustomId('w:ch:text').setPlaceholder('قناة الكلام').setChannelTypes(types)),
          row(new ChannelSelectMenuBuilder().setCustomId('w:ch:image').setPlaceholder('قناة الصورة').setChannelTypes(types)),
          row(new ButtonBuilder().setCustomId('w:ch:same').setLabel('توحيد القناتين').setStyle(ButtonStyle.Secondary)),
        ] });
      }
      if (v === 'role') {
        return void i.reply({ flags: EPHEMERAL, content: 'اختر الرتب التلقائية:', components: [
          row(new RoleSelectMenuBuilder().setCustomId('w:role:member').setPlaceholder('رتبة الأعضاء')),
          row(new RoleSelectMenuBuilder().setCustomId('w:role:bot').setPlaceholder('رتبة البوتات')),
          row(new ButtonBuilder().setCustomId('w:role:clear').setLabel('إزالة الرتب').setStyle(ButtonStyle.Danger)),
        ] });
      }
      if (EXTRA_PANELS[v]) { const p0 = EXTRA_PANELS[v](c); return void i.reply({ ...p0, flags: (p0.flags || 0) | EPHEMERAL }); }
      if (v === 'logs') return void i.reply({ ...logsPanel(c), flags: EPHEMERAL });
      if (v === 'vars') return void i.reply({ content: VARS_TEXT, flags: EPHEMERAL });
      if (v === 'stats') return void i.reply({ components: [statsCard(i.guild)], flags: EPHEMERAL | MessageFlags.IsComponentsV2 });
      if (v === 'test') {
        await i.deferReply({ flags: EPHEMERAL });
        await sendWelcome(i.member, true);
        return void i.editReply(':ic-check: تم إرسال الترحيب التجريبي.');
      }
      if (v === 'bg') {
        await i.reply({ flags: EPHEMERAL, content: ':ic-landscape: أرسل صورة الخلفية الآن في هذه القناة (خلال 60 ثانية). ستُستخدم بمقاسها الأصلي بدون قص أو تمديد. (الحد الأقصى 20MB)',
          components: [row(new ButtonBuilder().setCustomId('w:bg:reset').setLabel('رجوع للخلفية الافتراضية').setStyle(ButtonStyle.Danger))] });
        const got = await i.channel.awaitMessages({ filter: (m) => m.author.id === i.user.id && m.attachments.size > 0, max: 1, time: 60000 }).catch(() => null);
        const m = got?.first();
        if (!m) return;
        const att = m.attachments.first();
        try {
          if (!att.contentType?.startsWith('image/')) throw new Error('type');
          if (att.size > MAX_BG_BYTES) throw new Error('size');
          if (att.width && att.height && att.width * att.height > MAX_BG_PIXELS) throw new Error('pixels');
          await i.editReply({ content: ':ic-hourglass: جاري معالجة الصورة...', components: [] }).catch(() => {});
          const [bw, bh] = await saveBackground(i.guild.id, await fetchBuf(att.url, 60000));
          c.bg = true; c.bgW = bw; c.bgH = bh;
          Object.assign(c, layoutFor(bw, bh)); // المواضع تتوافق مع المقاس الجديد
          c.showName = true;
          save();
          await i.editReply({ content: `:ic-check: تم! مقاس الصورة ${bw}×${bh} محفوظ كما هو بدون قص. رجّعت الصورة الرمزية والاسم للمنتصف، عدّلهم من القائمة (والاسم تقدر تخفيه من «إظهار اسم المستخدم»).`, components: [] });
          m.delete().catch(() => {});
          refreshMain(i.guild, i.user);
        } catch (e) {
          const msg = {
            type: ':ic-cross: الملف ليس صورة. أرسل PNG أو JPG أو WEBP.',
            size: `:ic-cross: الصورة أكبر من ${MAX_BG_BYTES / 1048576}MB.`,
            pixels: ':ic-cross: أبعاد الصورة كبيرة جداً (الحد الأقصى حوالي 6000×6000).',
          }[e.message] || ':ic-cross: تعذّر قراءة الصورة، جرّب صورة ثانية أو صيغة PNG/JPG.';
          i.editReply({ content: msg, components: [] }).catch(() => {});
        }
        return;
      }
    }

    if (kind === 'logs') {
      if (a === 'toggle' || a === 'toggle2') {
        for (const k of LOG_MENUS[a === 'toggle2' ? 1 : 0]) c.logs.on[k] = i.values.includes(k) && !!c.logs.ch[k];
        save();
        await i.update(logsPanel(c));
        return void refreshMain(i.guild, i.user);
      }
      await i.deferUpdate();
      let note = '';
      try { await setupLogs(i.guild); note = ':ic-check: تم تجهيز اللوقات وتفعيلها.'; }
      catch (e) { note = e.message === 'perm' ? ':ic-cross: أحتاج صلاحيتي Manage Channels و Manage Roles لإنشاء القنوات الخاصة.' : ':ic-cross: تعذّر التجهيز: ' + e.message; }
      await i.editReply(logsPanel(c, note));
      return void refreshMain(i.guild, i.user);
    }
    if (kind === 'dmtext') {
      return void i.showModal(new ModalBuilder().setCustomId('w:modal:dm').setTitle('رسالة الخاص (DM)').addComponents(row(
        new TextInputBuilder().setCustomId('v').setLabel('النص (يدعم المتغيرات)')
          .setStyle(TextInputStyle.Paragraph).setValue(c.dmMessage.slice(0, 1500)).setMaxLength(1500).setRequired(true))));
    }

    /* خيارات مؤقتة */
    if (kind === 'set') {
      c[CHOICES[a].key] = i.values[0]; save();
      await i.update({ content: ':ic-check: تم الحفظ.', components: [] });
      return void refreshMain(i.guild, i.user);
    }
    if (kind === 'ch') {
      if (a === 'text') c.textChannel = i.values[0];
      else if (a === 'image') c.imageChannel = i.values[0];
      else c.imageChannel = null;
      save();
      await i.update({ content: ':ic-check: تم الحفظ.' });
      return void refreshMain(i.guild, i.user);
    }
    if (kind === 'role') {
      if (a === 'clear') { c.autoRole = c.botRole = null; }
      else {
        const role = i.guild.roles.cache.get(i.values[0]);
        if (!role || role.managed || role.id === i.guild.id || !role.editable)
          return void i.update({ content: ':ic-warn: لا أستطيع إعطاء هذه الرتبة. ارفع رتبة البوت فوقها وتأكد أنها ليست رتبة بوت.' });
        if (a === 'member') c.autoRole = role.id; else c.botRole = role.id;
      }
      save();
      await i.update({ content: ':ic-check: تم الحفظ.' });
      return void refreshMain(i.guild, i.user);
    }
    if (kind === 'bg') {
      c.bg = false; Object.assign(c, tplLayout()); c.showName = false; save(); bgCache.delete(i.guild.id);
      fs.rmSync(bgPath(i.guild.id), { force: true });
      await i.update({ content: ':ic-check: رجعت الخلفية الافتراضية.', components: [] });
      return void refreshMain(i.guild, i.user);
    }

    if (kind === 'rr' || kind === 'xr') return void (await RX.handle(i, c, i.customId.split(':')));
    if (kind === 'cl') return void (await RC.handle(i, c, i.customId.split(':')));
    if (kind === 'lv' || kind === 'ar') return void (await handleLA(i, c, kind, a, b2, i.customId.split(':')[4]));
    if (kind === 'am') return void (await handleAM(i, c, 'comp', a, b2));
    if (kind === 'prot' || kind === 'age' || kind === 'leave') return void (await handleExtra(i, c, kind, a));

    /* المودالات */
    if (i.isModalSubmit()) {
      if (a.startsWith('cl_')) return void (await RC.handle(i, c, i.customId.split(':')));
      if (a.startsWith('rr') || a.startsWith('xr')) return void (await RX.handle(i, c, i.customId.split(':')));
      if (a.startsWith('lv') || a === 'aradd' || a === 'aredit') return void (await handleLA(i, c, 'modal', a, b2));
      if (a.startsWith('am')) return void (await handleAM(i, c, 'modal', a));
      if (a === 'prot' || a === 'age' || a === 'leavemsg') return void (await handleExtra(i, c, 'modal', a));
      if (a === 'dm') {
        c.dmMessage = i.fields.getTextInputValue('v'); save();
        await i.update({ content: ':ic-check: تم حفظ نص رسالة الخاص.' });
        return void refreshMain(i.guild, i.user);
      }
      if (a === 'msg') { c.message = i.fields.getTextInputValue('v'); save(); return redraw(); }
      if (a === 'color') {
        const v = i.fields.getTextInputValue('v').trim();
        if (!/^#?[0-9a-f]{6}$/i.test(v)) return void i.reply({ content: ':ic-cross: كود لون غير صحيح.', flags: EPHEMERAL });
        c.name.color = '#' + v.replace('#', '').toUpperCase(); save();
        return redraw('name');
      }
    }

    /* محرر الصورة/الاسم */
    if (kind === 'ed') {
      const target = a, act = b2;
      if (act === 'color') {
        return void i.showModal(new ModalBuilder().setCustomId('w:modal:color').setTitle('لون اسم المستخدم').addComponents(row(
          new TextInputBuilder().setCustomId('v').setLabel('كود اللون مثل #D8D2DC').setStyle(TextInputStyle.Short)
            .setValue(c.name.color).setMinLength(6).setMaxLength(7).setRequired(true))));
      }
      if (act === 'done') return redraw();
      if (act === 'step') steps.set(i.message.id, Number(i.values[0]));
      else { applyEdit(c, target, act, steps.get(i.message.id) ?? 10); save(); }
      return redraw(target);
    }
  } catch (e) {
    log('interaction', e.message);
    try {
      const msg = { content: ':ic-cross: حدث خطأ، حاول مرة أخرى.', flags: EPHEMERAL };
      if (i.deferred || i.replied) await i.followUp(msg); else await i.reply(msg);
    } catch {}
  }
});


/* ═════════════ V2: حماية الدخول • عمر الحسابات • المغادرة • لوقات إضافية ═════════════ */
const ACTIONS = { none: 'لا شيء', alert: 'تنبيه فقط', role: 'إعطاء رتبة', timeout: 'تايم اوت', kick: 'طرد', ban: 'باند' };
const ACT_EN = { none: 'None', alert: 'Alert Only', role: 'Give Role', timeout: 'Timeout', kick: 'Kick', ban: 'Ban' };
const LC2 = {
  ban: 0xc0392b, unban: 0x2ecc71, kick: 0xe67e22, timeout: 0xf39c12, timeoutEnd: 0x2ecc71,
  msgDel: 0xe74c3c, msgEdit: 0x3498db, roleNew: 0x2ecc71, roleEdit: 0x3498db, roleDel: 0xe74c3c, perms: 0x9b59b6,
  chNew: 0x2ecc71, chEdit: 0x3498db, chDel: 0xe74c3c, voiceIn: 0x2ecc71, voiceOut: 0xe74c3c, move: 0x5865f2,
  mute: 0xe74c3c, deaf: 0xe67e22, raid: 0xe74c3c, raidEnd: 0x2ecc71, age: 0xf1c40f,
};
const on = (g, key) => { const c = get(g.id); return !!(c.logs.on[key] && c.logs.ch[key]); };
const logThrottle = new Map();
const quiet = (g, key) => { // وقت الضغط: لوق واحد كل 30 ثانية لكل نوع
  if (!logBusy(g)) return false;
  const k = `${g.id}:${key}`;
  if (Date.now() - (logThrottle.get(k) || 0) < 30000) return true;
  logThrottle.set(k, Date.now()); return false;
};
const trunc = (s, n = 900) => (s == null ? '`Unknown`' : s.length ? (s.length > n ? s.slice(0, n) + '…' : s) : '`(empty)`');
const quote = (s, n = 900) => trunc(s, n).split('\n').map((l) => '> ' + l).join('\n');
const TRACE = require('./modules/cmdtrace'); // يربط تغييرات الأعضاء بمن كتب الأمر الإداري
const AUD_KINDS = new Map([
  [AuditLogEvent.MemberBanAdd, ['ban']], [AuditLogEvent.MemberBanRemove, ['unban']], [AuditLogEvent.MemberKick, ['kick']],
  [AuditLogEvent.MemberUpdate, ['edit']], [AuditLogEvent.MemberRoleUpdate, ['role', 'edit']],
]);
async function audit(g, type, targetId, pred) {
  if (!g.members.me?.permissions.has(P.ViewAuditLog)) return null;
  await sleep(1500);
  const logs = await g.fetchAuditLogs({ type, limit: 8 }).catch(() => null);
  const e = logs?.entries.find((x) => (targetId == null || x.targetId === targetId) && Date.now() - x.createdTimestamp < 20000 && (!pred || pred(x))) || null;
  // لو المنفّذ هو البوت نفسه (يعني شخص استعمل أمر) → اربطه بصاحب الأمر
  if (e && e.executor?.id === client.user.id && targetId != null && AUD_KINDS.has(type)) {
    const mk = TRACE.find(g.id, targetId, AUD_KINDS.get(type));
    if (mk) e.cmdMark = mk;
  }
  return e;
}
const viaTxt = (mk) => `<@${mk.actor}> \`${mk.actor}\` • :ic-gear: via command \`!${mk.cmd}\``;
const byLine = (e) => (e?.cmdMark ? viaTxt(e.cmdMark) : e?.executor ? uline(e.executor) : 'Unknown'); // منشن الفاعل (شخص / بوت / صاحب الأمر)
const reasonLine = (r, e) => {
  const x = TRACE.cleanReason(r) || e?.cmdMark?.reason || null;
  return `:ic-scroll: **Reason** — ${x ? `\`${String(x).slice(0, 300)}\`` : '`None`'}`;
};
const permNames = (bits) => Object.entries(P).filter(([, v]) => v !== 0n && (bits & v) === v).map(([k]) => k);
const hex = (r) => r.hexColor;

/* ── الإجراءات (باند/طرد/تايم اوت/رتبة) ── */
const silentLeaves = new Set();
async function doAction(m, act, o = {}) {
  const reason = o.reason || 'Protection';
  try {
    if (act === 'kick') { if (!m.kickable) return 'noperm'; silentLeaves.add(m.id); await m.kick(reason); }
    else if (act === 'ban') { if (!m.bannable) return 'noperm'; silentLeaves.add(m.id); await m.ban({ reason }); }
    else if (act === 'timeout') { if (!m.moderatable) return 'noperm'; await m.timeout(clamp(o.minutes || 60, 1, 40320) * 60000, reason); }
    else if (act === 'role') {
      const r = o.role && m.guild.roles.cache.get(o.role);
      if (!r || !r.editable) return 'noperm';
      markAuto(m.guild.id, m.id, r.id); await m.roles.add(r, reason);
    }
    return 'ok';
  } catch (e) { silentLeaves.delete(m.id); return String(e.message || 'error').slice(0, 100); }
}
const statusText = (r) => (r === 'ok' ? ':ic-check: Done' : r === 'noperm' ? ':ic-cross: Missing permission / role hierarchy' : `:ic-cross: ${r}`);

/* ── حماية هجمات الدخول ── */
const raids = new Map();
async function protectJoin(m) {
  const c = get(m.guild.id), p = c.protect;
  if (!p.enabled || m.user.bot || TRUST.is(m.guild, m.id)) return null; // الموثوق معفى
  const g = m.guild, now = Date.now();
  const st = raids.get(g.id) || { joins: [], until: 0, handled: 0, failed: 0 };
  raids.set(g.id, st);
  st.joins = st.joins.filter((j) => now - j.t < p.seconds * 1000);
  st.joins.push({ m, t: now });
  let victims;
  if (now < st.until) victims = [m];
  else if (st.joins.length >= p.joins) {
    victims = st.joins.map((j) => j.m); st.joins = [];
    st.until = now + p.minutes * 60000; st.handled = 0; st.failed = 0;
    raidAlert(g, p, victims.length, st).catch((e) => log('raid', e.message));
    setTimeout(() => raidEnd(g, st, p).catch((e) => log('raid', e.message)), p.minutes * 60000).unref();
  } else return null;
  if (p.action === 'alert') { st.handled += victims.length; return null; }
  const act = async (v) => {
    const r = await doAction(v, p.action, { reason: 'Anti-raid protection', minutes: p.timeoutMin });
    r === 'ok' ? st.handled++ : st.failed++;
    return r;
  };
  const others = victims.filter((v) => v.id !== m.id);
  if (others.length) (async () => { for (const v of others) { await act(v); await sleep(250); } })().catch(() => {});
  const r = await act(m);
  return r === 'ok' && (p.action === 'kick' || p.action === 'ban') ? p.action : null;
}
async function raidAlert(g, p, count, st) {
  await sendLog(g, 'protect', card({
    color: LC2.raid, title: ':ic-shield: Raid Detected', thumb: iconURL('shield'),
    head: `**${count}** members joined within **${p.seconds}s**`,
    lines: [
      `:ic-gear: **Action** — \`${ACT_EN[p.action]}\`${p.action === 'timeout' ? ` (${p.timeoutMin} min)` : ''}`,
      `:ic-hourglass: **Protection Mode Until** — ${ts(st.until, 'R')}`,
      `:ic-users: **Member Count** — \`${g.memberCount}\``,
    ],
    footer: ts(Date.now(), 'f'),
  }));
}
async function raidEnd(g, st, p) {
  await sendLog(g, 'protect', card({
    color: LC2.raidEnd, title: ':ic-check: Raid Protection Ended', thumb: iconURL('check'),
    head: 'Protection mode finished',
    lines: [
      `:ic-gear: **Action** — \`${ACT_EN[p.action]}\``,
      `:ic-users: **Handled** — \`${st.handled}\``,
      `:ic-warn: **Failed** — \`${st.failed}\``,
    ],
    footer: ts(Date.now(), 'f'),
  }));
}

/* ── عمر الحسابات ── */
async function checkAge(m) {
  const c = get(m.guild.id), a = c.age;
  if (!a.enabled || m.user.bot || a.action === 'none' || TRUST.is(m.guild, m.id)) return null; // الموثوق معفى
  const days = (Date.now() - m.user.createdTimestamp) / 864e5;
  if (days >= a.days) return null;
  let res = 'ok';
  if (a.action !== 'alert') res = await doAction(m, a.action, { reason: `Account age under ${a.days} days`, minutes: a.timeoutMin, role: a.role });
  if (!quiet(m.guild, 'ageCheck')) {
    sendLog(m.guild, 'ageCheck', card({
      color: LC2.age, title: ':ic-calendar: New Account Detected', thumb: avatarURL(m.user), head: who(m.user),
      lines: [
        `:ic-calendar: **Account Created** — ${ts(m.user.createdTimestamp, 'R')}`,
        `:ic-hourglass: **Account Age** — \`${days.toFixed(1)}\` days (min \`${a.days}\`)`,
        `:ic-gear: **Action** — \`${ACT_EN[a.action]}\`${a.action === 'timeout' ? ` (${a.timeoutMin} min)` : ''}${a.action === 'role' && a.role ? ` <@&${a.role}>` : ''}`,
        ...(a.action !== 'alert' ? [`:ic-check: **Result** — ${statusText(res)}`] : []),
      ],
      footer: ts(Date.now(), 'f'),
    })).catch((e) => log('agelog', e.message));
  }
  return res === 'ok' && (a.action === 'kick' || a.action === 'ban') ? a.action : null;
}

/* ── رسالة المغادرة ── */
async function sendLeave(m) {
  const g = m.guild, c = get(g.id);
  if (!c.leaveOn || !m.user || m.user.bot || silentLeaves.delete(m.id)) return;
  const ch = await pick(g, c.leaveChannel || c.textChannel);
  if (!ch) return;
  await ch.send({ ...textPayload({ ...c, message: c.leaveMessage }, m, null, null), allowedMentions: { parse: [] } });
}

/* ── ban / unban / kick / timeout ── */
client.on(Events.GuildBanAdd, async (ban) => {
  try {
    const g = ban.guild;
    if (!on(g, 'ban') || quiet(g, 'ban')) return;
    const e = await audit(g, AuditLogEvent.MemberBanAdd, ban.user.id);
    await sendLog(g, 'ban', card({
      color: LC2.ban, title: ':ic-noentry: Member Banned', thumb: avatarURL(ban.user), head: who(ban.user),
      lines: [`:ic-user: **Banned By** — ${byLine(e)}`, reasonLine(ban.reason ?? e?.reason, e)], footer: ts(Date.now(), 'f'),
    }));
  } catch (e) { log('banlog', e.message); }
});
client.on(Events.GuildBanRemove, async (ban) => {
  try {
    const g = ban.guild;
    if (!on(g, 'ban') || quiet(g, 'ban')) return;
    const e = await audit(g, AuditLogEvent.MemberBanRemove, ban.user.id);
    await sendLog(g, 'ban', card({
      color: LC2.unban, title: ':ic-check: Member Unbanned', thumb: avatarURL(ban.user), head: who(ban.user),
      lines: [`:ic-user: **Unbanned By** — ${byLine(e)}`], footer: ts(Date.now(), 'f'),
    }));
  } catch (e) { log('unbanlog', e.message); }
});
async function logKick(m) {
  const g = m.guild, u = m.user;
  if (!u || !on(g, 'kick') || quiet(g, 'kick')) return;
  const e = await audit(g, AuditLogEvent.MemberKick, u.id);
  if (!e) return; // غادر بنفسه
  await sendLog(g, 'kick', card({
    color: LC2.kick, title: ':ic-outbox: Member Kicked', thumb: avatarURL(u), head: who(u),
    lines: [`:ic-user: **Kicked By** — ${byLine(e)}`, reasonLine(e.reason, e)], footer: ts(Date.now(), 'f'),
  }));
}
async function logTimeoutDiff(o, n) {
  if (o.partial || !n.guild) return;
  const a = o.communicationDisabledUntilTimestamp || 0, b = n.communicationDisabledUntilTimestamp || 0;
  if (a === b) return;
  const g = n.guild;
  if (!on(g, 'timeout') || quiet(g, 'timeout')) return;
  const e = await audit(g, AuditLogEvent.MemberUpdate, n.id, (x) => x.changes?.some((ch) => ch.key === 'communication_disabled_until'));
  if (b > Date.now()) {
    await sendLog(g, 'timeout', card({
      color: LC2.timeout, title: ':ic-hourglass: Member Timed Out', thumb: avatarURL(n.user), head: who(n.user),
      lines: [
        `:ic-user: **Timed Out By** — ${byLine(e)}`,
        `:ic-hourglass: **Until** — ${ts(b)} (${ts(b, 'R')})`,
        `:ic-calendar: **Duration** — \`${dur(b - Date.now())}\``,
        reasonLine(e?.reason, e),
      ],
      footer: ts(Date.now(), 'f'),
    }));
  } else {
    await sendLog(g, 'timeout', card({
      color: LC2.timeoutEnd, title: ':ic-check: Timeout Removed', thumb: avatarURL(n.user), head: who(n.user),
      lines: [`:ic-user: **Removed By** — ${byLine(e)}`], footer: ts(Date.now(), 'f'),
    }));
  }
}

/* ── الرسائل: حذف (مع الصور كاملة) / تعديل ── */
const imgCache = new Map(); let imgBytes = 0;
const IMG_CAP = 25 * 1048576, IMG_MAX = 6 * 1048576;
async function cacheImages(msg) {
  if (!msg.guild || !on(msg.guild, 'msgDelete') || isOverloaded() || process.memoryUsage().rss > MAX_RSS * 0.75) return;
  const imgs = [...msg.attachments.values()].filter((a) => a.contentType?.startsWith('image/') && a.size <= IMG_MAX).slice(0, 4);
  if (!imgs.length) return;
  const files = [];
  for (const a of imgs) { try { files.push({ name: a.name || 'image.png', buf: await fetchBuf(a.url, 8000) }); } catch {} }
  if (!files.length) return;
  const size = files.reduce((s, f) => s + f.buf.length, 0);
  imgCache.set(msg.id, { files, size, t: Date.now() }); imgBytes += size;
  while (imgBytes > IMG_CAP || imgCache.size > 300) {
    const [k, v] = imgCache.entries().next().value; imgCache.delete(k); imgBytes -= v.size;
  }
}
setInterval(() => { for (const [k, v] of imgCache) if (Date.now() - v.t > 6 * 3600e3) { imgCache.delete(k); imgBytes -= v.size; } }, 600000).unref();
const fext = (n) => (/\.(png|jpe?g|gif|webp)$/i.exec(n || '') || ['.png'])[0].toLowerCase();
const isLogCh = (g, id) => Object.values(get(g.id).logs.ch).includes(id);

/* كاش خاص بالبوت (يبقى حتى بعد إعادة التشغيل): يحفظ الكاتب والنص عشان لوق المسح يطلع كامل */
const MSG_FILE = path.join(DATA_DIR, 'msgs.json');
let msgStore = new Map();
try { msgStore = new Map(JSON.parse(fs.readFileSync(MSG_FILE, 'utf8'))); } catch {}
let msgDirty = false;
const MSG_MAX = 3000;
function storeMsg(msg) {
  if (!msg.guild || !msg.author) return;
  msgStore.set(msg.id, { a: msg.author.id, c: (msg.content || '').slice(0, 1500), at: [...msg.attachments.values()].slice(0, 5).map((x) => [x.name, x.url, x.contentType?.startsWith('image/') ? 1 : 0]) });
  msgDirty = true;
  if (msgStore.size > MSG_MAX) for (const k of msgStore.keys()) { msgStore.delete(k); if (msgStore.size <= MSG_MAX) break; }
}
setInterval(() => {
  if (!msgDirty) return; msgDirty = false;
  fs.promises.writeFile(MSG_FILE + '.tmp', JSON.stringify([...msgStore])).then(() => fs.promises.rename(MSG_FILE + '.tmp', MSG_FILE)).catch((e) => log('msgs', e.message));
}, 120000).unref();
/* منظّف الذاكرة: لو الضغط عالي يفرّغ الكاشات عشان البوت ما يكرش */
setInterval(() => {
  if (process.memoryUsage().rss < MAX_RSS * 0.85) return;
  imgCache.clear(); imgBytes = 0; bgCache.clear(); amCool.clear(); trk.clear();
  if (msgStore.size > 800) for (const k of msgStore.keys()) { msgStore.delete(k); if (msgStore.size <= 800) break; }
  log('memory janitor: caches cleared');
}, 30000).unref();
const cl = (x) => String(x ?? 'None').replace(/[`\r\n]+/g, ' ').trim().slice(0, 100) || 'None';
const msgDelCount = new Map();
async function auditMsgDelete(g, authorId, chId) {
  if (!g.members.me?.permissions.has(P.ViewAuditLog)) return { unknown: true };
  await sleep(1500);
  const logs = await g.fetchAuditLogs({ type: AuditLogEvent.MessageDelete, limit: 10 }).catch(() => null);
  let found = null;
  for (const e of logs?.entries.values() ?? []) { // الأوديت يجمّع المسحات المتتالية بنفس الإدخال → نتابع العدّاد
    if (e.targetId !== authorId || e.extra?.channel?.id !== chId) continue;
    const prev = msgDelCount.get(e.id), cnt = e.extra?.count ?? 1;
    msgDelCount.set(e.id, cnt);
    if (!found && (Date.now() - e.createdTimestamp < 20000 || (prev != null && cnt > prev))) found = e;
  }
  if (msgDelCount.size > 200) msgDelCount.clear();
  return { entry: found };
}
client.on(Events.MessageDelete, async (msg) => {
  try {
    const g = msg.guild;
    if (!g) return;
    const rec = msgStore.get(msg.id); msgStore.delete(msg.id); msgDirty = true;
    const cached = imgCache.get(msg.id);
    if (cached) { imgCache.delete(msg.id); imgBytes -= cached.size; }
    const aid = msg.author?.id || rec?.a;
    if (aid === client.user.id || !on(g, 'msgDelete') || isLogCh(g, msg.channelId) || quiet(g, 'msgDelete')) return;
    const author = msg.author || (aid ? await client.users.fetch(aid).catch(() => null) : null);
    const content = msg.partial ? rec?.c : msg.content;
    const atts = msg.partial
      ? (rec?.at || []).map(([name, url, img]) => ({ name, url, img: !!img, size: 0 }))
      : [...msg.attachments.values()].map((a) => ({ name: a.name, url: a.url, img: !!a.contentType?.startsWith('image/'), size: a.size }));
    let by = 'Unknown';
    if (aid) {
      const r = await auditMsgDelete(g, aid, msg.channelId);
      by = r.unknown ? 'Unknown (no Audit Log permission)' : r.entry ? byLine(r.entry) : uline({ id: aid });
    }
    let files = [];
    const others = [];
    if (cached) files = cached.files.map((f, i) => new AttachmentBuilder(f.buf, { name: `deleted_${i + 1}${fext(f.name)}` }));
    for (const a of atts) {
      if (a.img && cached) continue;
      if (a.img && a.size <= IMG_MAX) {
        try { files.push(new AttachmentBuilder(await fetchBuf(a.url, 5000), { name: `deleted_${files.length + 1}${fext(a.name)}` })); continue; } catch {}
      }
      others.push(`[${cl(a.name)}](${a.url})`);
    }
    const lines = [
      `:ic-hash: **Channel** — <#${msg.channelId}>`,
      `:ic-calendar: **Sent** — ${ts(msg.createdTimestamp, 'R')}`,
      `:ic-user: **Deleted By** — ${by}`,
      `:ic-chat: **Content**\n${content == null ? '`Unknown (sent before the bot started logging)`' : quote(content)}`,
    ];
    if (files.length) lines.push(`:ic-image: **Images** — \`${files.length}\` (attached below)`);
    if (others.length) lines.push(`:ic-link: **Files** — ${others.slice(0, 5).join(' ')}`);
    const box = card({
      color: LC2.msgDel, title: ':ic-trash: Message Deleted', thumb: author ? avatarURL(author) : iconURL('trash'),
      head: author ? who(author) : '`Unknown author`', lines, footer: `Message ID ${msg.id} • ${ts(Date.now(), 'f')}`,
    });
    if (files.length) box.addMediaGalleryComponents(new MediaGalleryBuilder().addItems(files.map((f) => new MediaGalleryItemBuilder().setURL(`attachment://${f.name}`))));
    await sendLog(g, 'msgDelete', box, files);
  } catch (e) { log('msgdel', e.message); }
});
const BL = require('./modules/bulklog')({ client, log, DATA_DIR });
client.on(Events.MessageBulkDelete, async (msgs, channel) => {
  try {
    const g = channel.guild;
    if (!g || !on(g, 'msgDelete') || isLogCh(g, channel.id) || GS.isCleaning?.(channel.id)) return;
    const hint = BL.hintFor(channel.id);
    let by = 'Unknown';
    if (hint) by = uline({ id: hint.id });
    else if (!g.members.me?.permissions.has(P.ViewAuditLog)) by = 'Unknown (no Audit Log permission)';
    else {
      await sleep(1500);
      const logs = await g.fetchAuditLogs({ type: AuditLogEvent.MessageBulkDelete, limit: 5 }).catch(() => null);
      const e = logs?.entries.find((x) => x.targetId === channel.id && Date.now() - x.createdTimestamp < 30000);
      if (e?.executor) by = uline(e.executor);
    }
    let items = hint?.msgs;
    if (!items?.length) {
      items = [...msgs.values()].map((m) => {
        const rec = msgStore.get(m.id), aid = m.author?.id || rec?.a;
        return { id: m.id, t: m.createdTimestamp, aid, an: m.author?.username || client.users.cache.get(aid)?.username, c: m.partial ? rec?.c : m.content, at: m.partial ? (rec?.at || []).map((x) => [x[0], x[1]]) : [...m.attachments.values()].map((a) => [a.name, a.url]) };
      });
    }
    for (const m of msgs.values()) { msgStore.delete(m.id); const c = imgCache.get(m.id); if (c) { imgCache.delete(m.id); imgBytes -= c.size; } }
    msgDirty = true;
    const authors = new Set(); items.forEach((m) => m.aid && authors.add(`<@${m.aid}>`));
    const total = Math.max(msgs.size, items.length);
    const box = card({
      color: LC2.msgDel, title: ':ic-trash: Bulk Delete', thumb: iconURL('trash'), head: `**${total}** messages deleted`,
      lines: [`:ic-hash: **Channel** — <#${channel.id}>`, `:ic-user: **Deleted By** — ${by}`, `:ic-users: **Authors** — ${authors.size ? [...authors].slice(0, 10).join(' ') : 'Unknown'}`],
      footer: ts(Date.now(), 'f'),
    });
    let files = [];
    if (items.length) {
      const r = BL.record({ g, channel, byText: by.replace(/<@!?(\d+)>/g, '$1').replace(/`/g, ''), items, lang: GS.langOf(g.id) });
      box.addFileComponents(r.file).addActionRowComponents(r.row);
      files = [r.att];
    }
    await sendLog(g, 'msgDelete', box, files);
  } catch (e) { log('bulk', e.message); }
});
client.on(Events.MessageUpdate, async (o, n) => {
  try {
    const g = n.guild;
    if (!g) return;
    const rec = msgStore.get(n.id), prev = rec?.c;
    if (rec && n.content != null) { rec.c = n.content.slice(0, 1500); msgDirty = true; }
    if (!on(g, 'msgEdit') || isLogCh(g, n.channelId) || quiet(g, 'msgEdit')) return;
    if (n.partial) { n = await n.fetch().catch(() => null); if (n && rec) rec.c = (n.content || '').slice(0, 1500); }
    if (!n || n.author?.bot) return;
    const before = o.partial || o.content == null ? prev : o.content;
    const nc = n.content || '';
    if (before != null && (before === nc || before === nc.slice(0, 1500))) return;
    await sendLog(g, 'msgEdit', card({
      color: LC2.msgEdit, title: ':ic-pencil: Message Edited', thumb: avatarURL(n.author), head: who(n.author),
      lines: [
        `:ic-hash: **Channel** — <#${n.channelId}> • [Jump](${n.url})`,
        `:ic-minus: **Before**\n${before == null ? '`Unknown (sent before the bot started logging)`' : quote(before, 800)}`,
        `:ic-plus: **After**\n${quote(nc, 800)}`,
      ],
      footer: `Message ID ${n.id} • ${ts(Date.now(), 'f')}`,
    }));
  } catch (e) { log('msgedit', e.message); }
});

/* ── الرتب: إنشاء / تعديل / حذف / صلاحيات ── */
client.on(Events.GuildRoleCreate, async (r) => {
  try {
    const g = r.guild;
    if (!on(g, 'roleCreate') || quiet(g, 'roleCreate')) return;
    const e = await audit(g, AuditLogEvent.RoleCreate, r.id);
    await sendLog(g, 'roleCreate', card({
      color: LC2.roleNew, title: ':ic-plus: Role Created', thumb: iconURL('medal'), head: `<@&${r.id}> \`${r.id}\``,
      lines: [`:ic-tag: **Name** — \`${cl(r.name)}\``, `:ic-palette: **Color** — \`${hex(r)}\``, `:ic-user: **Created By** — ${byLine(e)}`], footer: ts(Date.now(), 'f'),
    }));
  } catch (e) { log('rolenew', e.message); }
});
async function logRoleDelete(r) {
  const g = r.guild;
  if (!on(g, 'roleDelete') || quiet(g, 'roleDelete')) return;
  const e = await audit(g, AuditLogEvent.RoleDelete, r.id);
  await sendLog(g, 'roleDelete', card({
    color: LC2.roleDel, title: ':ic-trash: Role Deleted', thumb: iconURL('trash'), head: `\`${cl(r.name)}\` \`${r.id}\``,
    lines: [`:ic-palette: **Color** — \`${hex(r)}\``, `:ic-user: **Deleted By** — ${byLine(e)}`], footer: ts(Date.now(), 'f'),
  }));
}
client.on(Events.GuildRoleUpdate, async (o, n) => {
  try {
    const g = n.guild;
    const diffs = [];
    for (const [k, label] of [['name', 'Name'], ['hexColor', 'Color'], ['hoist', 'Hoisted'], ['mentionable', 'Mentionable']])
      if (o[k] !== n[k]) diffs.push(`:ic-gear: **${label}** — \`${cl(o[k])}\` → \`${cl(n[k])}\``);
    const addBits = n.permissions.bitfield & ~o.permissions.bitfield, remBits = o.permissions.bitfield & ~n.permissions.bitfield;
    const permChanged = addBits !== 0n || remBits !== 0n;
    const wantEdit = diffs.length && on(g, 'roleEdit') && !quiet(g, 'roleEdit');
    const wantPerm = permChanged && on(g, 'rolePerms') && !quiet(g, 'rolePerms');
    if (!wantEdit && !wantPerm) return;
    const e = await audit(g, AuditLogEvent.RoleUpdate, n.id);
    const head = `<@&${n.id}> \`${n.id}\``;
    if (wantEdit) await sendLog(g, 'roleEdit', card({
      color: LC2.roleEdit, title: ':ic-pencil: Role Edited', thumb: iconURL('pencil'), head,
      lines: [...diffs, `:ic-user: **Edited By** — ${byLine(e)}`], footer: ts(Date.now(), 'f'),
    }));
    if (wantPerm) {
      const add = permNames(addBits), rem = permNames(remBits);
      await sendLog(g, 'rolePerms', card({
        color: LC2.perms, title: ':ic-shield: Role Permissions Changed', thumb: iconURL('shield'), head,
        lines: [
          ...(add.length ? [`:ic-plus: **Granted** — ${add.map((x) => `\`${x}\``).join(' ')}`] : []),
          ...(rem.length ? [`:ic-minus: **Removed** — ${rem.map((x) => `\`${x}\``).join(' ')}`] : []),
          ...(add.includes('Administrator') ? [':ic-warn: **Administrator granted!**'] : []),
          `:ic-user: **Changed By** — ${byLine(e)}`,
        ],
        footer: ts(Date.now(), 'f'),
      }));
    }
  } catch (e) { log('roleupd', e.message); }
});


/* ── الإيموجي والستيكرات: إضافة / تعديل / حذف (مين سوّاها) ── */
const emojiImg = (e) => { try { return e.imageURL?.({ extension: e.animated ? 'gif' : 'png', size: 128 }) || e.url || null; } catch { return null; } };
const stickerImg = (st) => (st.format === 3 ? null : st.url || null);   // 3 = Lottie (ما ينعرض كصورة)
const emojiHead = (e) => `${e.id && !e.deleted ? `<${e.animated ? 'a' : ''}:${e.name}:${e.id}>` : ''} \`${cl(e.name)}\` \`${e.id}\``.trim();
client.on(Events.GuildEmojiCreate, async (em) => {
  try {
    const g = em.guild;
    if (!on(g, 'emojis') || quiet(g, 'emojis')) return;
    const e = await audit(g, AuditLogEvent.EmojiCreate, em.id);
    await sendLog(g, 'emojis', card({
      color: LC2.roleNew, title: ':ic-plus: Emoji Added', thumb: emojiImg(em), head: emojiHead(em),
      lines: [`:ic-tag: **Name** — \`${cl(em.name)}\``, `:ic-gear: **Type** — \`${em.animated ? 'Animated' : 'Static'}\``, `:ic-user: **Added By** — ${byLine(e)}`], footer: ts(Date.now(), 'f'),
    }));
  } catch (e) { log('emojinew', e.message); }
});
client.on(Events.GuildEmojiUpdate, async (o, n) => {
  try {
    const g = n.guild;
    if (!on(g, 'emojis') || quiet(g, 'emojis')) return;
    const diffs = [];
    if (o.name !== n.name) diffs.push(`:ic-pencil: **Name** — \`${cl(o.name)}\` → \`${cl(n.name)}\``);
    const ro = [...o.roles.cache.keys()].sort().join(','), rn = [...n.roles.cache.keys()].sort().join(',');
    if (ro !== rn) diffs.push(`:ic-medal: **Allowed Roles** — ${o.roles.cache.size ? [...o.roles.cache.keys()].map((x) => `<@&${x}>`).join(' ') : '`Everyone`'} → ${n.roles.cache.size ? [...n.roles.cache.keys()].map((x) => `<@&${x}>`).join(' ') : '`Everyone`'}`);
    if (!diffs.length) return;
    const e = await audit(g, AuditLogEvent.EmojiUpdate, n.id);
    await sendLog(g, 'emojis', card({
      color: LC2.roleEdit, title: ':ic-pencil: Emoji Edited', thumb: emojiImg(n), head: emojiHead(n),
      lines: [...diffs, `:ic-user: **Edited By** — ${byLine(e)}`], footer: ts(Date.now(), 'f'),
    }));
  } catch (e) { log('emojiupd', e.message); }
});
client.on(Events.GuildEmojiDelete, async (em) => {
  try {
    const g = em.guild;
    if (!on(g, 'emojis') || quiet(g, 'emojis')) return;
    const e = await audit(g, AuditLogEvent.EmojiDelete, em.id);
    await sendLog(g, 'emojis', card({
      color: LC2.roleDel, title: ':ic-trash: Emoji Deleted', thumb: emojiImg(em), head: `\`${cl(em.name)}\` \`${em.id}\``,
      lines: [`:ic-gear: **Type** — \`${em.animated ? 'Animated' : 'Static'}\``, `:ic-user: **Deleted By** — ${byLine(e)}`], footer: ts(Date.now(), 'f'),
    }));
  } catch (e) { log('emojidel', e.message); }
});
client.on(Events.GuildStickerCreate, async (st) => {
  try {
    const g = st.guild;
    if (!g || !on(g, 'stickers') || quiet(g, 'stickers')) return;
    const e = await audit(g, AuditLogEvent.StickerCreate, st.id);
    await sendLog(g, 'stickers', card({
      color: LC2.roleNew, title: ':ic-plus: Sticker Added', thumb: stickerImg(st), head: `\`${cl(st.name)}\` \`${st.id}\``,
      lines: [`:ic-tag: **Name** — \`${cl(st.name)}\``, `:ic-scroll: **Description** — \`${cl(st.description)}\``, `:ic-search: **Tags** — \`${cl(st.tags)}\``, `:ic-user: **Added By** — ${byLine(e)}`], footer: ts(Date.now(), 'f'),
    }));
  } catch (e) { log('stickernew', e.message); }
});
client.on(Events.GuildStickerUpdate, async (o, n) => {
  try {
    const g = n.guild;
    if (!g || !on(g, 'stickers') || quiet(g, 'stickers')) return;
    const diffs = [];
    for (const [k, label] of [['name', 'Name'], ['description', 'Description'], ['tags', 'Tags']])
      if ((o[k] ?? null) !== (n[k] ?? null)) diffs.push(`:ic-pencil: **${label}** — \`${cl(o[k])}\` → \`${cl(n[k])}\``);
    if (!diffs.length) return;
    const e = await audit(g, AuditLogEvent.StickerUpdate, n.id);
    await sendLog(g, 'stickers', card({
      color: LC2.roleEdit, title: ':ic-pencil: Sticker Edited', thumb: stickerImg(n), head: `\`${cl(n.name)}\` \`${n.id}\``,
      lines: [...diffs, `:ic-user: **Edited By** — ${byLine(e)}`], footer: ts(Date.now(), 'f'),
    }));
  } catch (e) { log('stickerupd', e.message); }
});
client.on(Events.GuildStickerDelete, async (st) => {
  try {
    const g = st.guild;
    if (!g || !on(g, 'stickers') || quiet(g, 'stickers')) return;
    const e = await audit(g, AuditLogEvent.StickerDelete, st.id);
    await sendLog(g, 'stickers', card({
      color: LC2.roleDel, title: ':ic-trash: Sticker Deleted', thumb: stickerImg(st), head: `\`${cl(st.name)}\` \`${st.id}\``,
      lines: [`:ic-scroll: **Description** — \`${cl(st.description)}\``, `:ic-user: **Deleted By** — ${byLine(e)}`], footer: ts(Date.now(), 'f'),
    }));
  } catch (e) { log('stickerdel', e.message); }
});

/* ── الرومات: إنشاء / حذف / تعديل ── */
const setupBusy = new Set();
const chType = (ch) => ChannelType[ch.type] || String(ch.type);
client.on(Events.ChannelCreate, async (ch) => {
  try {
    const g = ch.guild;
    if (!g || setupBusy.has(g.id) || !on(g, 'channelCreate') || quiet(g, 'channelCreate')) return;
    const e = await audit(g, AuditLogEvent.ChannelCreate, ch.id);
    await sendLog(g, 'channelCreate', card({
      color: LC2.chNew, title: ':ic-plus: Channel Created', thumb: iconURL('hash'), head: `<#${ch.id}> \`${ch.id}\``,
      lines: [`:ic-tag: **Name** — \`${cl(ch.name)}\``, `:ic-gear: **Type** — \`${chType(ch)}\``, `:ic-clipboard: **Category** — ${ch.parent ? `\`${cl(ch.parent.name)}\`` : '`None`'}`, `:ic-user: **Created By** — ${byLine(e)}`],
      footer: ts(Date.now(), 'f'),
    }));
  } catch (e) { log('chnew', e.message); }
});
async function logChannelDelete(ch) {
  const g = ch.guild;
  if (!g || !on(g, 'channelDelete') || quiet(g, 'channelDelete')) return;
  const e = await audit(g, AuditLogEvent.ChannelDelete, ch.id);
  await sendLog(g, 'channelDelete', card({
    color: LC2.chDel, title: ':ic-trash: Channel Deleted', thumb: iconURL('trash'), head: `\`#${cl(ch.name)}\` \`${ch.id}\``,
    lines: [`:ic-gear: **Type** — \`${chType(ch)}\``, `:ic-clipboard: **Category** — ${ch.parent ? `\`${cl(ch.parent.name)}\`` : '`None`'}`, `:ic-user: **Deleted By** — ${byLine(e)}`],
    footer: ts(Date.now(), 'f'),
  }));
}
const OW_ST = (ov, v) => (ov ? ((ov.allow.bitfield & v) === v ? ':ic-check:' : (ov.deny.bitfield & v) === v ? ':ic-cross:' : ':ic-minus:') : ':ic-minus:');
function owDiff(o, n) { // تفاصيل الصلاحيات: ✅ سماح • ❌ منع • ➖ افتراضي
  const g = n.guild, out = [];
  const ids = new Set([...(o.permissionOverwrites?.cache.keys() ?? []), ...(n.permissionOverwrites?.cache.keys() ?? [])]);
  for (const id of ids) {
    const x = o.permissionOverwrites.cache.get(id), y = n.permissionOverwrites.cache.get(id);
    const ch = Object.entries(P).filter(([, v]) => v !== 0n && OW_ST(x, v) !== OW_ST(y, v)).map(([k, v]) => `\`${k}\` ${OW_ST(x, v)}→${OW_ST(y, v)}`);
    if (!ch.length && x && y) continue;
    const ref = y || x;
    const target = ref.type === 1 ? `<@${id}>` : id === g.id ? '`@everyone`' : `<@&${id}>`;
    const tag = !x ? 'Added' : !y ? 'Removed' : 'Edited';
    out.push(`:ic-shield: **${tag}** ${target}\n${ch.slice(0, 10).join(' • ')}${ch.length > 10 ? ` +${ch.length - 10}` : ''}`);
  }
  return out;
}
client.on(Events.ChannelUpdate, async (o, n) => {
  try {
    const g = n.guild;
    if (!g || setupBusy.has(g.id) || !on(g, 'channelEdit') || isLogCh(g, n.id) || quiet(g, 'channelEdit')) return;
    if (o.name !== n.name && SSTATS?.botRenamed(n.id, n.name)) return; // تحديث الإحصائيات ما ينسجل باللوق
    const diffs = [];
    for (const [k, label] of [['name', 'Name'], ['topic', 'Topic'], ['nsfw', 'NSFW'], ['rateLimitPerUser', 'Slowmode'], ['bitrate', 'Bitrate'], ['userLimit', 'User Limit']]) {
      const a = o[k] || null, b = n[k] || null; // فاضي = None
      if (a !== b) diffs.push(`:ic-gear: **${label}** — \`${cl(a)}\` → \`${cl(b)}\``);
    }
    if ((o.parentId || null) !== (n.parentId || null)) diffs.push(`:ic-clipboard: **Category** — ${o.parentId ? `<#${o.parentId}>` : '`None`'} → ${n.parentId ? `<#${n.parentId}>` : '`None`'}`);
    const ow = owDiff(o, n);
    diffs.push(...ow.slice(0, 6));
    if (ow.length > 6) diffs.push(`+${ow.length - 6} more permission changes`);
    if (!diffs.length) return;
    let e = await audit(g, AuditLogEvent.ChannelUpdate, n.id);
    if (!e && ow.length) for (const t of [AuditLogEvent.ChannelOverwriteUpdate, AuditLogEvent.ChannelOverwriteCreate, AuditLogEvent.ChannelOverwriteDelete]) { e = await audit(g, t, n.id); if (e) break; }
    await sendLog(g, 'channelEdit', card({
      color: LC2.chEdit, title: ':ic-pencil: Channel Edited', thumb: iconURL('pencil'), head: `<#${n.id}> \`${n.id}\``,
      lines: [...diffs, `:ic-user: **Edited By** — ${byLine(e)}`].join('\n').slice(0, 3500).split('\n'), footer: ts(Date.now(), 'f'),
    }));
  } catch (e) { log('chupd', e.message); }
});

/* ── الصوت: ميوت / دفن / تنقل ── */
client.on(Events.VoiceStateUpdate, async (o, n) => {
  try {
    const g = n.guild || o.guild, m = n.member || o.member;
    if (!g || !m || m.id === client.user.id) return;
    const u = m.user;
    if (o.channelId !== n.channelId && on(g, 'voiceMove') && !quiet(g, 'voiceMove')) {
      const kind = !o.channelId ? 'join' : !n.channelId ? 'leave' : 'move';
      const e = kind === 'move' ? await audit(g, AuditLogEvent.MemberMove, null, (x) => x.extra?.channel?.id === n.channelId) : null;
      if (e && e.executor?.id === client.user.id) { const mk = TRACE.find(g.id, m.id, ['edit']); if (mk) e.cmdMark = mk; }
      await sendLog(g, 'voiceMove', card({
        color: kind === 'join' ? LC2.voiceIn : kind === 'leave' ? LC2.voiceOut : LC2.move,
        title: kind === 'join' ? ':ic-inbox: Voice Joined' : kind === 'leave' ? ':ic-outbox: Voice Left' : ':ic-fast: Voice Moved',
        thumb: avatarURL(u), head: who(u),
        lines: kind === 'join' ? [`:ic-hash: **Channel** — <#${n.channelId}>`]
          : kind === 'leave' ? [`:ic-hash: **Channel** — <#${o.channelId}>`]
            : [`:ic-hash: **From** — <#${o.channelId}>`, `:ic-hash: **To** — <#${n.channelId}>`, `:ic-user: **Moved By** — ${e ? byLine(e) : uline(u)}`],
        footer: ts(Date.now(), 'f'),
      }));
    }
    const ch = n.channelId || o.channelId;
    if (!ch) return;
    for (const [srvKey, selfKey, key, auditKey, color, nameOn, nameOff] of [
      ['serverMute', 'selfMute', 'voiceMute', 'mute', LC2.mute, 'Muted', 'Unmuted'],
      ['serverDeaf', 'selfDeaf', 'voiceDeafen', 'deaf', LC2.deaf, 'Deafened', 'Undeafened'],
    ]) {
      if (!on(g, key)) continue;
      if (!!o[srvKey] !== !!n[srvKey] && !quiet(g, key)) {
        const e = await audit(g, AuditLogEvent.MemberUpdate, m.id, (x) => x.changes?.some((c) => c.key === auditKey));
        await sendLog(g, key, card({
          color, title: `:ic-noentry: Voice Server ${n[srvKey] ? nameOn : nameOff}`, thumb: avatarURL(u), head: who(u),
          lines: [`:ic-hash: **Channel** — <#${ch}>`, `:ic-user: **By** — ${byLine(e)}`], footer: ts(Date.now(), 'f'),
        }));
      }
      if (!!o[selfKey] !== !!n[selfKey] && n.channelId && !quiet(g, key)) {
        await sendLog(g, key, card({
          color, title: `:ic-user: Voice Self ${n[selfKey] ? nameOn : nameOff}`, thumb: avatarURL(u), head: who(u),
          lines: [`:ic-hash: **Channel** — <#${n.channelId}>`, `:ic-user: **By** — ${uline(u)}`], footer: ts(Date.now(), 'f'),
        }));
      }
    }
  } catch (e) { log('voice', e.message); }
});

/* ── لوحات التحكم (حماية / عمر الحسابات / المغادرة) ── */
const txtTypes = [ChannelType.GuildText, ChannelType.GuildAnnouncement];
const actSelect = (id, cur, keys) => row(new StringSelectMenuBuilder().setCustomId(id).setPlaceholder('الإجراء')
  .addOptions(keys.map((k) => ({ value: k, label: ACTIONS[k], default: cur === k }))));
const toggleBtn = (id, onNow) => new ButtonBuilder().setCustomId(id).setLabel(onNow ? ':ic-noentry: تعطيل' : ':ic-check: تفعيل').setStyle(onNow ? ButtonStyle.Danger : ButtonStyle.Success);
function protectPanel(c, note = '') {
  const p = c.protect;
  return {
    content: [note, '**:ic-shield: حماية هجمات الدخول**',
      `**الحالة:** ${p.enabled ? ':ic-check: مفعّلة' : ':ic-noentry: معطّلة'}`,
      `**الشرط:** ${p.joins} أعضاء خلال ${p.seconds} ثانية`,
      `**الإجراء:** ${ACTIONS[p.action]}${p.action === 'timeout' ? ` (${p.timeoutMin} دقيقة)` : ''}`,
      `**مدة وضع الحماية:** ${p.minutes} دقيقة`, '',
      'عند تحقق الشرط يشتغل وضع الحماية: يُطبَّق الإجراء على المهاجمين وعلى كل من يدخل خلال المدة، ويوصلك تنبيه في لوق «حماية الدخول».'].filter(Boolean).join('\n'),
    components: [actSelect('w:prot:action', p.action, ['alert', 'timeout', 'kick', 'ban']),
      row(toggleBtn('w:prot:toggle', p.enabled), new ButtonBuilder().setCustomId('w:prot:cfg').setLabel(':ic-gear: تعديل الأرقام').setStyle(ButtonStyle.Primary))],
  };
}
function agePanel(c, note = '') {
  const a = c.age;
  return {
    content: [note, '**:ic-calendar: فحص عمر الحسابات**',
      `**الحالة:** ${a.enabled ? ':ic-check: مفعّل' : ':ic-noentry: معطّل'}`,
      `**الحد الأدنى:** ${a.days} يوم`,
      `**الإجراء عند الحساب الجديد:** ${ACTIONS[a.action]}${a.action === 'timeout' ? ` (${a.timeoutMin} دقيقة)` : ''}`,
      `**الرتبة (لخيار الرتبة):** ${a.role ? `<@&${a.role}>` : 'غير محددة'}`].filter(Boolean).join('\n'),
    components: [actSelect('w:age:action', a.action, ['none', 'alert', 'role', 'timeout', 'kick', 'ban']),
      row(new RoleSelectMenuBuilder().setCustomId('w:age:role').setPlaceholder('رتبة الحسابات الجديدة')),
      row(toggleBtn('w:age:toggle', a.enabled), new ButtonBuilder().setCustomId('w:age:cfg').setLabel(':ic-gear: عدد الأيام / مدة التايم اوت').setStyle(ButtonStyle.Primary))],
  };
}
function leavePanel(c, note = '') {
  return {
    content: [note, '**:ic-outbox: رسالة المغادرة**',
      `**الحالة:** ${c.leaveOn ? ':ic-check: مفعّلة' : ':ic-noentry: معطّلة'}`,
      `**القناة:** ${c.leaveChannel ? `<#${c.leaveChannel}>` : 'نفس قناة الترحيب'}`,
      `**الشكل:** ${L.type[c.messageType]} (نفس شكل الترحيب)`, '**الرسالة:**', trunc(c.leaveMessage, 600).split('\n').map((l) => '> ' + l).join('\n')].filter(Boolean).join('\n'),
    components: [row(new ChannelSelectMenuBuilder().setCustomId('w:leave:ch').setPlaceholder('قناة المغادرة').setChannelTypes(txtTypes)),
      row(toggleBtn('w:leave:toggle', c.leaveOn), new ButtonBuilder().setCustomId('w:leave:edit').setLabel(':ic-pencil: تعيين الرسالة').setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId('w:leave:auto').setLabel(':ic-refresh: قناة الترحيب').setStyle(ButtonStyle.Secondary))],
  };
}
const numField = (id, label, val) => row(new TextInputBuilder().setCustomId(id).setLabel(label).setStyle(TextInputStyle.Short).setValue(String(val)).setMaxLength(6).setRequired(true));
async function handleExtra(i, c, kind, a) {
  const done = async (panel, note) => { await i.update(panel(c, note)); return void refreshMain(i.guild, i.user); };
  const num = (id, min, max, def) => { const v = parseInt(i.fields.getTextInputValue(id), 10); return Number.isFinite(v) ? clamp(v, min, max) : def; };
  if (kind === 'modal') {
    if (a === 'prot') {
      Object.assign(c.protect, { joins: num('joins', 2, 100, c.protect.joins), seconds: num('seconds', 2, 300, c.protect.seconds), minutes: num('minutes', 1, 1440, c.protect.minutes), timeoutMin: num('tmo', 1, 40320, c.protect.timeoutMin) });
      save(); return done(protectPanel, ':ic-check: تم الحفظ.');
    }
    if (a === 'age') {
      Object.assign(c.age, { days: num('days', 1, 3650, c.age.days), timeoutMin: num('tmo', 1, 40320, c.age.timeoutMin) });
      save(); return done(agePanel, ':ic-check: تم الحفظ.');
    }
    if (a === 'leavemsg') { c.leaveMessage = i.fields.getTextInputValue('v'); save(); return done(leavePanel, ':ic-check: تم حفظ الرسالة.'); }
    return;
  }
  const act = i.values?.[0];
  if (kind === 'prot') {
    if (a === 'toggle') c.protect.enabled = !c.protect.enabled;
    else if (a === 'action') c.protect.action = act;
    else if (a === 'cfg') {
      const p = c.protect;
      return void i.showModal(new ModalBuilder().setCustomId('w:modal:prot').setTitle('حماية هجمات الدخول').addComponents(
        numField('joins', 'عدد الأعضاء الداخلين (2-100)', p.joins), numField('seconds', 'خلال كم ثانية (2-300)', p.seconds),
        numField('minutes', 'مدة وضع الحماية بالدقائق', p.minutes), numField('tmo', 'مدة التايم اوت بالدقائق', p.timeoutMin)));
    }
    save(); return done(protectPanel);
  }
  if (kind === 'age') {
    if (a === 'toggle') c.age.enabled = !c.age.enabled;
    else if (a === 'action') c.age.action = act;
    else if (a === 'role') {
      const role = i.guild.roles.cache.get(act);
      if (!role || role.managed || role.id === i.guild.id || !role.editable) return void i.update(agePanel(c, ':ic-warn: لا أستطيع إعطاء هذه الرتبة. ارفع رتبة البوت فوقها.'));
      c.age.role = role.id;
    } else if (a === 'cfg') {
      return void i.showModal(new ModalBuilder().setCustomId('w:modal:age').setTitle('عمر الحسابات').addComponents(
        numField('days', 'الحد الأدنى لعمر الحساب بالأيام', c.age.days), numField('tmo', 'مدة التايم اوت بالدقائق', c.age.timeoutMin)));
    }
    save(); return done(agePanel);
  }
  if (kind === 'leave') {
    if (a === 'toggle') c.leaveOn = !c.leaveOn;
    else if (a === 'ch') c.leaveChannel = act;
    else if (a === 'auto') c.leaveChannel = null;
    else if (a === 'edit') {
      return void i.showModal(new ModalBuilder().setCustomId('w:modal:leavemsg').setTitle('رسالة المغادرة').addComponents(row(
        new TextInputBuilder().setCustomId('v').setLabel('نص المغادرة (يدعم المتغيرات)').setStyle(TextInputStyle.Paragraph)
          .setValue(c.leaveMessage.slice(0, 1500)).setMaxLength(1500).setRequired(true))));
    }
    save(); return done(leavePanel);
  }
}
const EXTRA_PANELS = { protect: protectPanel, age: agePanel, leave: leavePanel };

/* ═════════════ AutoMod: روابط • دعوات • كلمات • سبام • نصب • منشن جماعي ═════════════ */
const AM_RULES = { links: 'الروابط العامة', invites: 'روابط الدعوات', words: 'الكلمات الممنوعة', spam: 'السبام', scam: 'صور ورسائل النصب', mentions: 'المنشن الجماعي', repeat: 'التكرار والحروف المكررة' };
const AM_RULE_EN = { links: 'Links', invites: 'Invite Links', words: 'Banned Words', spam: 'Spam', scam: 'Scam', mentions: 'Mass Mentions', repeat: 'Repeated Characters' };
const AM_ACT = { none: 'لاشيء', alert: 'تنبيه باللوق فقط', delete: 'حذف الرسالة فقط', delete_timeout: 'حذف + تايم اوت', timeout: 'تايم اوت فقط', kick: 'حذف + طرد', ban: 'حذف + باند' };
const AM_ACT_DEF = { alert: {}, delete: { del: 1 }, delete_timeout: { del: 1, p: 'timeout' }, timeout: { p: 'timeout' }, kick: { del: 1, p: 'kick' }, ban: { del: 1, p: 'ban' } };
const AM_NOTICE = { links: 'ممنوع إرسال الروابط :ic-noentry:', invites: 'ممنوع نشر روابط الدعوات :ic-noentry:', words: 'رسالتك تحتوي كلمة ممنوعة :ic-noentry:', spam: 'ممنوع السبام :ic-warn:', scam: 'تم حذف رسالة احتيال :ic-noentry:', mentions: 'ممنوع المنشن الجماعي :ic-noentry:', repeat: 'ممنوع تكرار الحروف :ic-warn:' };

/* ── تطبيع النص (يكشف التشفير: رموز، أرقام، حروف مشابهة، فواصل، تكرار، تشكيل عربي) ── */
const ZW = /[​-‏‪-‮⁠-⁯﻿­]/g;
const LOOK = { 'а': 'a', 'е': 'e', 'о': 'o', 'р': 'p', 'с': 'c', 'х': 'x', 'у': 'y', 'і': 'i', 'ѕ': 's', 'ј': 'j', 'ο': 'o', 'α': 'a', 'ε': 'e', 'ι': 'i', 'κ': 'k', 'ν': 'v', 'ρ': 'p', 'τ': 't', 'υ': 'u', 'χ': 'x', 'ɑ': 'a', 'ı': 'i' };
const LEET = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '8': 'b', '@': 'a', '$': 's', '!': 'i', '|': 'i', '+': 't', '€': 'e', '£': 'l' };
function norm(str, leet = true) {
  let t = String(str).normalize('NFKD').replace(ZW, '').toLowerCase()
    .replace(/[̀-ًͯ-ٰٟـ]/g, '')                       // تشكيل وتطويل
    .replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/[ؤ]/g, 'و').replace(/[ئ]/g, 'ي').replace(/گ/g, 'ك').replace(/پ/g, 'ب').replace(/چ/g, 'ج').replace(/ڤ/g, 'ف');
  return [...t].map((ch) => LOOK[ch] || (leet && LEET[ch]) || ch).join('');
}
const collapse = (t) => t.replace(/(.)\1+/gu, '$1');
const strip = (t) => t.replace(/[^\p{L}\p{N}]+/gu, '');
const nwCache = new Map();
function normWords(words) {
  const key = words.join('\u0001');
  let e = nwCache.get(key);
  if (!e) { e = words.map((w) => [w, collapse(strip(norm(w)))]).filter((x) => x[1]); nwCache.clear(); nwCache.set(key, e); }
  return e;
}
function wordHit(text, words) {
  const n = norm(text);
  const tokens = n.split(/[^\p{L}\p{N}]+/u).filter(Boolean).map(collapse);
  const squashed = collapse(strip(n));
  const raw = n.split(/[^\p{L}\p{N}]+/u).filter(Boolean), runs = []; // حروف مفصولة (ك ل ب)
  for (let k = 0, cur = ''; k <= raw.length; k++) {
    if (k < raw.length && [...raw[k]].length === 1) cur += raw[k];
    else { if (cur.length > 1) runs.push(collapse(cur)); cur = ''; }
  }
  for (const [w, nw] of normWords(words)) {
    if (tokens.includes(nw) || runs.includes(nw)) return w;    // كلمة كاملة أو حروف مفصولة
    if (nw.length >= 4 && squashed.includes(nw)) return w;     // مشفّرة/مفصولة برموز أو مسافات
  }
  return null;
}
const lite = (t) => String(t).normalize('NFKC').replace(ZW, '').toLowerCase().replace(/\[\.\]|\(\.\)|\(dot\)|\{dot\}|\[dot\]/g, '.');
const squeeze = (t) => t.replace(/\s*([./])\s*/g, '$1');
const URL_RE = /(?:https?:\/\/|www\.)\S+|\b[a-z0-9][a-z0-9-]{1,}\.(?:com|net|org|io|gg|xyz|me|tv|co|app|link|ly|info|site|online|store|shop|club|top|vip|bet|casino|live|fun|pro|dev|ru|cn|tk|ml|ga|cf|gq)\b(?:\/\S*)?/i;
const INVITE_RE = /(?:discord(?:app)?\.com\/invite|discord\.gg|dsc\.gg|discord\.me|invite\.gg|\.gg\/)/i;

/* ── نصب: نص + بصمة الصور ── */
const SCAM_TERMS = [/promo\s?code/, /casino/, /giv(?:e|ing)\s?away/, /withdraw/, /bonus/, /register/, /claim/, /crypto/, /\$\s?\d{1,3}(?:,\d{3})+|\$\s?\d{3,}/, /free\s(?:nitro|money|crypto|robux)/, /mr\s?beast/, /tetsobet|cinchwin|vyro/];
const scamScore = (t) => { const n = norm(t, false); return SCAM_TERMS.filter((r) => r.test(n)).length + (/tetsobet|cinchwin/.test(n.replace(/[^a-z]/g, '')) ? 3 : 0); };
async function dhashes(buf) {
  const img = await loadImage(buf);
  const out = [];
  for (const [fx, fy, fw, fh] of [[0, 0, 1, 1], [0.1, 0.1, 0.8, 0.8]]) {
    const mid = createCanvas(72, 64), mx = mid.getContext('2d'); mx.imageSmoothingQuality = 'high';
    mx.drawImage(img, img.width * fx, img.height * fy, img.width * fw, img.height * fh, 0, 0, 72, 64);
    const c = createCanvas(9, 8), x = c.getContext('2d'); x.imageSmoothingQuality = 'high';
    x.drawImage(mid, 0, 0, 72, 64, 0, 0, 9, 8);
    const d = x.getImageData(0, 0, 9, 8).data;
    let bits = '';
    for (let y = 0; y < 8; y++) for (let k = 0; k < 8; k++) {
      const i = (y * 9 + k) * 4, j = i + 4;
      bits += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2] > 0.299 * d[j] + 0.587 * d[j + 1] + 0.114 * d[j + 2] ? '1' : '0';
    }
    out.push(BigInt('0b' + bits));
  }
  return out;
}
const ham = (a, b) => { let x = a ^ b, n = 0; while (x) { n += Number(x & 1n); x >>= 1n; } return n; };
let builtinScam = [];
const scamReady = (async () => {
  try {
    const dir = path.join(__dirname, '..', 'assets', 'scam');
    for (const f of fs.existsSync(dir) ? fs.readdirSync(dir).filter((n) => /\.(png|jpe?g|webp)$/i.test(n)) : [])
      builtinScam.push(...await dhashes(fs.readFileSync(path.join(dir, f))));
    console.log(`[automod] صور النصب الجاهزة: ${builtinScam.length / 2}`);
  } catch (e) { log('scam init', e.message); }
})();
const SCAM_DIST = 10;
const amLearn = new Set();

/* ── السبام/المنشن: تتبّع لكل عضو ── */
const trk = new Map();
setInterval(() => { for (const [k, v] of trk) if (!v.list.length || Date.now() - v.list[v.list.length - 1].t > 90000) trk.delete(k); }, 60000).unref();
const EMO_RE = /\p{Extended_Pictographic}|<a?:\w+:\d+>/gu;
const MEN_RE = /<@[!&]?\d+>|@everyone|@here/g;

function amExempt(msg, x, skipTrust = false) {
  if (!skipTrust && TRUST.is(msg.guild, msg.author.id)) return true; // الموثوق ومالك السيرفر معفى من قواعد AutoMod (ما عدا قاعدة النصب)
  if (x.users.includes(msg.author.id) || x.channels.includes(msg.channelId) || (msg.channel.parentId && x.channels.includes(msg.channel.parentId))) return true;
  const roles = msg.member?.roles.cache;
  return !!(roles && x.roles.some((r) => roles.has(r)));
}
/* استثناء خاص بقاعدة واحدة (أشخاص • رتب • رومات/كاتيجوري) */
function ruleExempt(msg, ex) {
  if (!ex) return false;
  if (ex.users.includes(msg.author.id) || ex.channels.includes(msg.channelId) || (msg.channel?.parentId && ex.channels.includes(msg.channel.parentId))) return true;
  const roles = msg.member?.roles.cache;
  return !!(roles && ex.roles.some((r) => roles.has(r)));
}
const amCool = new Map();
async function amPunish(msg, rule, reason, o = {}) {
  const g = msg.guild, c = get(g.id), act = c.mod.rules[rule].action, def = AM_ACT_DEF[act];
  if (!def) return;
  const m = msg.member || await g.members.fetch(msg.author.id).catch(() => null);
  const res = [];
  let delFail = null;
  if (def.del) {
    const targets = new Map(); targets.set(msg.channelId, new Set([msg.id]));
    for (const e of o.extra || []) { if (!targets.has(e.ch)) targets.set(e.ch, new Set()); targets.get(e.ch).add(e.id); }
    for (const [chId, ids] of targets) {
      const ch = g.channels.cache.get(chId); if (!ch) continue;
      const arr = [...ids];
      await (arr.length > 1 ? ch.bulkDelete(arr, true) : ch.messages.delete(arr[0])).catch((e) => { delFail = e.code === 50013 ? 'Missing Permissions (Manage Messages)' : e.message; log('amdel', e.message); });
    }
    res.push(delFail ? `:ic-cross: Delete failed: ${delFail}` : `Deleted ${[...targets.values()].reduce((s, v) => s + v.size, 0)} message(s)`);
    if (delFail && /Permission/i.test(delFail)) {
      const wk = `w:${g.id}`;
      if (Date.now() - (amCool.get(wk) || 0) > 300000) {
        amCool.set(wk, Date.now());
        msg.channel.send(':ic-warn: **AutoMod:** ما أقدر أحذف الرسائل هنا. أعطني صلاحية **Manage Messages** (أو Administrator) وارفع رتبتي.').then((x) => setTimeout(() => x.delete().catch(() => {}), 30000)).catch(() => {});
      }
    }
  }
  if (def.p && m) res.push(`${ACT_EN[def.p]}: ${statusText(await doAction(m, def.p, { reason: `AutoMod: ${AM_RULE_EN[rule]}`, minutes: c.mod.timeoutMin }))}`);
  if (c.mod.notice && (def.del || def.p)) {
    const k = `n:${g.id}:${msg.author.id}`;
    if (Date.now() - (amCool.get(k) || 0) > 10000) {
      amCool.set(k, Date.now());
      msg.channel.send({ content: `<@${msg.author.id}> ${AM_NOTICE[rule]}`, allowedMentions: { users: [msg.author.id] } })
        .then((x) => setTimeout(() => x.delete().catch(() => {}), 6000)).catch(() => {});
    }
  }
  const lk = `l:${g.id}:${msg.author.id}:${rule}`;
  if (Date.now() - (amCool.get(lk) || 0) < 5000 || !on(g, 'automod')) return;
  amCool.set(lk, Date.now());
  if (amCool.size > 500) amCool.clear();
  await sendLog(g, 'automod', card({
    color: 0xe74c3c, title: `:ic-shield: AutoMod — ${AM_RULE_EN[rule]}`, thumb: avatarURL(msg.author), head: who(msg.author),
    lines: [
      `:ic-hash: **Channel** — <#${msg.channelId}>`,
      `:ic-target: **Reason** — ${trunc(reason, 200)}`,
      `:ic-gear: **Action** — \`${AM_ACT[act]}\``,
      ...(res.length ? [`:ic-check: **Result** — ${res.join(' • ')}`] : []),
      ...(msg.content ? [`:ic-chat: **Content**\n${quote(msg.content, 400)}`] : []),
    ],
    footer: `Message ID ${msg.id} • ${ts(Date.now(), 'f')}`,
  }));
}
/* التكرار: حرف مكرر (ههههههه...) أو مقطع قصير مكرر؛ المسافات والتشكيل والتطويل تُتجاهل */
function repeatHit(text, cfg) {
  const t = String(text).replace(/https?:\/\/\S+/g, '').replace(/<a?:\w+:\d+>|<[@#][!&]?\d+>/g, '');
  if (t.length < cfg.chars) return null;
  const flat = t.normalize('NFKC').replace(ZW, '').replace(/[\s\u0640]+/g, '');
  const run = new RegExp(`(\\P{M})\\1{${cfg.chars - 1},}`, 'u').exec(flat);
  if (run) return `Character "${cl(run[1])}" repeated ${run[0].length} times (max ${cfg.chars})`;
  const unit = new RegExp(`(\\P{M}{2,6}?)\\1{${cfg.units - 1},}`, 'u').exec(flat);
  if (unit) return `Pattern "${cl(unit[1])}" repeated ${Math.floor(unit[0].length / unit[1].length)} times (max ${cfg.units})`;
  return null;
}
async function automod(msg, edited = false) {
  if (!msg.guild || !msg.author || msg.author.bot || msg.webhookId || msg.system || amLearn.has(msg.author.id)) return;
  const c = get(msg.guild.id), x = c.mod;
  if (!x.enabled || amExempt(msg, x, true)) return;
  const trusted = TRUST.is(msg.guild, msg.author.id); // الموثوق/المالك: تنطبق عليه قاعدة النصب فقط
  const R = x.rules, ok = (k) => R[k].on && R[k].action !== 'none' && (!trusted || k === 'scam') && !ruleExempt(msg, R[k].ex);
  const text = msg.content || '';
  if (!text && !msg.attachments.size && !msg.stickers?.size) return;
  const lt = lite(text);
  if (ok('invites') && (INVITE_RE.test(squeeze(lt)) || INVITE_RE.test(lt.replace(/[\s_*`~|\\]+/g, '')))) return amPunish(msg, 'invites', 'Discord invite link');
  if (ok('links') && URL_RE.test(lt)) return amPunish(msg, 'links', 'Link in message');
  if (ok('words') && x.words.length) { const w = wordHit(text, x.words); if (w) return amPunish(msg, 'words', `Banned word: ${cl(w)}`); }
  if (ok('repeat')) { const why = repeatHit(text, x.repeat); if (why) return amPunish(msg, 'repeat', why); }
  if (ok('scam') && text && scamScore(text) >= 3) return amPunish(msg, 'scam', 'Scam / fake giveaway text');
  if (!edited && (ok('spam') || ok('mentions'))) {
    const key = `${msg.guild.id}:${msg.author.id}`, now = Date.now();
    const st = trk.get(key) || { list: [] }; trk.set(key, st);
    const cur = { t: now, id: msg.id, ch: msg.channelId, emo: (text.match(EMO_RE) || []).length, stk: msg.stickers?.size || 0, media: msg.attachments.size, txt: norm(text, false).trim(), men: (text.match(MEN_RE) || []).length };
    st.list = st.list.filter((e) => now - e.t < 60000); st.list.push(cur);
    const win = (s) => st.list.filter((e) => now - e.t < s * 1000);
    if (ok('mentions')) {
      const mn = x.mentions, W = win(mn.seconds), sum = W.reduce((s, e) => s + e.men, 0);
      const why = cur.men > mn.max ? `${cur.men} mentions in one message (max ${mn.max})` : sum >= mn.total ? `${sum} mentions in ${mn.seconds}s (max ${mn.total})` : null;
      if (why) { st.list = []; return amPunish(msg, 'mentions', why, { extra: W.filter((e) => e.men) }); }
    }
    if (ok('spam')) {
      const sp = x.spam, W = win(sp.seconds);
      const why = W.length >= sp.msgs ? `${W.length} messages in ${sp.seconds}s`
        : cur.emo >= sp.emojis ? `${cur.emo} emojis in one message`
          : W.reduce((s, e) => s + e.stk, 0) >= sp.stickers ? `Sticker spam (${sp.stickers}+ in ${sp.seconds}s)`
            : W.reduce((s, e) => s + e.media, 0) >= sp.media ? `Media spam (${sp.media}+ files in ${sp.seconds}s)`
              : cur.txt && W.filter((e) => e.txt === cur.txt).length >= 4 ? 'Repeated identical messages' : null;
      if (why) { st.list = []; return amPunish(msg, 'spam', why, { extra: W }); }
    }
  }
  if (ok('scam') && !isOverloaded()) {
    const imgs = [...msg.attachments.values()].filter((a) => a.contentType?.startsWith('image/') && a.size <= IMG_MAX).slice(0, 3);
    const tk = `h:${msg.guild.id}:${msg.author.id}`;
    if (imgs.length && Date.now() - (amCool.get(tk) || 0) > 1500) {
      amCool.set(tk, Date.now());
      await scamReady;
      const known = [...builtinScam, ...x.scamHashes.map((h) => BigInt(h))];
      for (const a of imgs) {
        try {
          const hs = await enqueue(() => timeout(fetchBuf(a.url, 6000).then(dhashes), 12000));
          let best = 64; for (const h of hs) for (const k of known) best = Math.min(best, ham(h, k));
          if (best <= SCAM_DIST) return amPunish(msg, 'scam', `Scam image match (distance ${best}/64)`);
        } catch (e) { log('scamimg', e.message); }
      }
    }
  }
}
let blind = [];
client.on(Events.MessageCreate, async (msg) => {
  try {
    if (!msg.guild || msg.author?.bot) return;
    if (!msg.content && !msg.attachments.size && !msg.stickers?.size && !msg.embeds.length && !msg.poll && !msg.system) { // رسالة بلا محتوى = غالباً Message Content Intent مطفي
      const n = Date.now(); blind = blind.filter((t) => n - t < 60000); blind.push(n);
      if (blind.length === 8) log('⚠️ البوت يستلم رسائل فاضية: فعّل Message Content Intent من Developer Portal (Bot → Privileged Gateway Intents)');
    }
    if (msg.content.trim().toLowerCase() !== '!automod check' || !msg.member?.permissions.has(P.Administrator)) return;
    const g = msg.guild, c = get(g.id), me = g.members.me, pm = msg.channel.permissionsFor(me);
    let intent = 'غير معروف';
    try { const app = await client.application.fetch(); intent = app.flags.has('GatewayMessageContent') || app.flags.has('GatewayMessageContentLimited') ? ':ic-check: مفعّل' : ':ic-cross: مطفي (فعّله من Developer Portal)'; } catch {}
    const chk = (f) => (pm?.has(f) ? ':ic-check:' : ':ic-cross:');
    await msg.reply({ allowedMentions: { repliedUser: false }, content: [
      '**:ic-search: فحص الحماية التلقائية**',
      `الحماية: ${c.mod.enabled ? ':ic-check: مفعّلة' : ':ic-cross: معطّلة'}`,
      ...Object.entries(AM_RULES).map(([k, n]) => `${c.mod.rules[k].on && c.mod.rules[k].action !== 'none' ? ':ic-check:' : ':ic-cross:'} ${n} — ${AM_ACT[c.mod.rules[k].action]}`),
      `Message Content Intent: ${intent}`,
      `صلاحيات البوت بهذا الروم: Manage Messages ${chk(P.ManageMessages)} • Moderate Members ${chk(P.ModerateMembers)} • Kick ${chk(P.KickMembers)} • Ban ${chk(P.BanMembers)} • Audit Log ${chk(P.ViewAuditLog)}`,
      `لوق الحماية: ${c.logs.ch.automod && c.logs.on.automod ? `<#${c.logs.ch.automod}>` : ':ic-cross: غير مجهّز (اللوقات ← تجهيز)'}`,
      `أعلى رتبة للبوت: ${me.roles.highest.name}`,
    ].join('\n') });
  } catch (e) { log('diag', e.message); }
});
client.on(Events.MessageCreate, (msg) => { automod(msg).catch((e) => log('automod', e.message)); });
client.on(Events.MessageUpdate, (o, n) => { if (!n.partial && n.content != null && n.content !== o.content) automod(n, true).catch((e) => log('automod', e.message)); });

/* ── لوحة AutoMod ── */
const amSelectAct = (id, cur) => row(new StringSelectMenuBuilder().setCustomId(id).setPlaceholder('العقوبة')
  .addOptions(Object.entries(AM_ACT).map(([value, label]) => ({ value, label, default: cur === value }))));
const amBack = () => new ButtonBuilder().setCustomId('w:am:home').setLabel(':ic-left: رجوع').setStyle(ButtonStyle.Secondary);
const amSt = (b) => (b ? ':ic-check:' : ':ic-noentry:');
function amHome(c, note = '') {
  const x = c.mod;
  const e = new EmbedBuilder().setColor(0xe8642c).setTitle(':ic-shield: الحماية التلقائية (AutoMod)').setDescription([
    `**الحالة:** ${x.enabled ? ':ic-check: مفعّلة' : ':ic-noentry: معطّلة'}`, '',
    ...Object.entries(AM_RULES).map(([k, n]) => `${amSt(x.rules[k].on && x.rules[k].action !== 'none')} **${n}** — ${AM_ACT[x.rules[k].action]}`), '',
    `**مدة التايم اوت:** ${x.timeoutMin} دقيقة`,
    `**رسالة تنبيه بالروم:** ${x.notice ? 'نعم' : 'لا'}`,
    `**المستثنون:** رتب ${x.roles.length} • أعضاء ${x.users.length} • رومات ${x.channels.length}`,
    `**كلمات ممنوعة:** ${x.words.length} • **صور نصب محفوظة:** ${builtinScam.length / 2 + x.scamHashes.length}`,
    '', 'اللوق: نوع «الحماية التلقائية» من لوحة اللوقات.',
  ].join('\n'));
  return {
    content: note, embeds: [e], components: [
      row(new StringSelectMenuBuilder().setCustomId('w:am:rule').setPlaceholder('اختر قاعدة لتعديلها...').addOptions(Object.entries(AM_RULES).map(([value, label]) => ({ value, label })))),
      row(toggleBtn('w:am:gtog', x.enabled), new ButtonBuilder().setCustomId('w:am:ex').setLabel(':ic-users: المستثنون').setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId('w:am:gcfg').setLabel(':ic-gear: التايم اوت').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId('w:am:notice').setLabel(':ic-chat: رسالة التنبيه').setStyle(ButtonStyle.Secondary)),
    ],
  };
}
function amRule(c, r, note = '') {
  const x = c.mod, rr = x.rules[r];
  const desc = {
    links: 'يمنع أي رابط يبدأ بـ `http://` أو `https://` أو `www.`',
    invites: 'يمنع روابط دعوات ديسكورد: `discord.gg` و `discord.com/invite` و `.gg/` حتى لو كتبها بمسافات أو نقاط مشفّرة.',
    words: `يصيد الكلمات الممنوعة حتى لو مشفّرة (رموز، أرقام، حروف مشابهة، مسافات، تكرار، تشكيل عربي).\n**العدد:** ${x.words.length}${x.words.length ? `\n${x.words.slice(0, 25).map((w) => `\`${cl(w)}\``).join(' ')}${x.words.length > 25 ? ' …' : ''}` : ''}`,
    spam: `**رسائل:** ${x.spam.msgs} خلال ${x.spam.seconds} ثانية\n**إيموجي بالرسالة:** ${x.spam.emojis}\n**ستيكرات:** ${x.spam.stickers} • **صور/مقاطع:** ${x.spam.media} (بنفس المدة)\n**تكرار نفس الرسالة:** 4 مرات`,
    scam: 'يصيد رسائل النصب (جوائز وهمية، بروموكود، كازينو...) وصور النصب بالبصمة، حتى لو الصورة مقصوصة أو مصغّرة. تقدر تعلّمه صور جديدة من الزر.',
    mentions: `**الحد بالرسالة:** ${x.mentions.max} منشن\n**الحد الإجمالي:** ${x.mentions.total} منشن خلال ${x.mentions.seconds} ثانية\n(يشمل @everyone و @here والرتب)`,
    repeat: `يحذف الرسائل اللي فيها حرف مكرر بشكل مبالغ مثل \`هههههههههههههههه\` أو مقطع مكرر مثل \`lol lol lol lol\` (المسافات تُتجاهل).\n**الحد الأقصى لتكرار حرف واحد:** ${x.repeat.chars}\n**الحد الأقصى لتكرار مقطع (2-6 أحرف):** ${x.repeat.units} مرات`,
  }[r];
  const e = new EmbedBuilder().setColor(0xe8642c).setTitle(`${AM_RULES[r]}`)
    .setDescription([`**الحالة:** ${rr.on ? ':ic-check: مفعّلة' : ':ic-noentry: معطّلة'}`, `**العقوبة:** ${AM_ACT[rr.action]}`, `**الاستثناءات:** أشخاص ${rr.ex.users.length} • رتب ${rr.ex.roles.length} • رومات ${rr.ex.channels.length}`, '', desc].join('\n'));
  const btns = [toggleBtn(`w:am:tog:${r}`, rr.on)];
  if (r === 'spam' || r === 'mentions' || r === 'repeat') btns.push(new ButtonBuilder().setCustomId(`w:am:cfg:${r}`).setLabel(':ic-gear: تعديل الأرقام').setStyle(ButtonStyle.Primary));
  if (r === 'words') btns.push(new ButtonBuilder().setCustomId('w:am:wadd').setLabel(':ic-plus: إضافة كلمات').setStyle(ButtonStyle.Primary), new ButtonBuilder().setCustomId('w:am:wdel').setLabel(':ic-minus: حذف كلمات').setStyle(ButtonStyle.Secondary));
  if (r === 'scam') btns.push(new ButtonBuilder().setCustomId('w:am:learn').setLabel(':ic-image: إضافة صورة نصب').setStyle(ButtonStyle.Primary));
  btns.push(new ButtonBuilder().setCustomId(`w:am:rex:${r}`).setLabel(':ic-users: الاستثناءات').setStyle(ButtonStyle.Primary), amBack());
  return { content: note, embeds: [e], components: [amSelectAct(`w:am:act:${r}`, rr.action), row(...btns)] };
}
/* استثناءات قاعدة واحدة */
function amRuleEx(c, r, note = '', g = null) {
  const ex = c.mod.rules[r].ex;
  const e = new EmbedBuilder().setColor(0xe8642c).setTitle(`:ic-users: استثناءات: ${AM_RULES[r]}`).setDescription([
    'المستثنى ما تنطبق عليه **هذه القاعدة فقط** (باقي القواعد تبقى شغالة عليه).', '',
    `**الرتب:** ${ex.roles.length ? ex.roles.map((x) => `<@&${x}>`).join(' ') : 'لا شيء'}`,
    `**الأشخاص:** ${ex.users.length ? ex.users.map((u) => `<@${u}>`).join(' ') : 'لا أحد'}`,
    `**الرومات/الكاتيجوري:** ${ex.channels.length ? ex.channels.map((h) => `<#${h}>`).join(' ') : 'لا شيء'}`,
    '', 'اختيارك من القوائم **يستبدل** القائمة الحالية، وإلغاء كل الاختيارات يفرّغها.',
  ].join('\n'));
  const rs = new RoleSelectMenuBuilder().setCustomId(`w:am:rxr:${r}`).setPlaceholder('رتب مستثناة').setMinValues(0).setMaxValues(15);
  const ro = ex.roles.filter((x) => !g || g.roles.cache.has(x)); if (ro.length) rs.setDefaultRoles(ro.slice(0, 15));
  const us = new UserSelectMenuBuilder().setCustomId(`w:am:rxu:${r}`).setPlaceholder('أشخاص مستثنون').setMinValues(0).setMaxValues(15);
  if (ex.users.length) us.setDefaultUsers(ex.users.slice(0, 15));
  const cs = new ChannelSelectMenuBuilder().setCustomId(`w:am:rxc:${r}`).setPlaceholder('رومات مستثناة').setMinValues(0).setMaxValues(15)
    .setChannelTypes([ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.GuildVoice, ChannelType.GuildCategory, ChannelType.GuildForum]);
  const ch = ex.channels.filter((x) => !g || g.channels.cache.has(x)); if (ch.length) cs.setDefaultChannels(ch.slice(0, 15));
  return { content: note, embeds: [e], components: [row(rs), row(us), row(cs),
    row(new ButtonBuilder().setCustomId(`w:am:rback:${r}`).setLabel(':ic-left: رجوع').setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId(`w:am:rxx:${r}`).setLabel(':ic-minus: مسح الكل').setStyle(ButtonStyle.Danger))] };
}
function amEx(c, note = '') {
  const x = c.mod;
  const e = new EmbedBuilder().setColor(0xe8642c).setTitle(':ic-users: المستثنون من الحماية التلقائية').setDescription([
    `**الرتب:** ${x.roles.length ? x.roles.map((r) => `<@&${r}>`).join(' ') : 'لا أحد'}`,
    `**الأعضاء:** ${x.users.length ? x.users.map((u) => `<@${u}>`).join(' ') : 'لا أحد'}`,
    `**الرومات/الكاتيجوري:** ${x.channels.length ? x.channels.map((h) => `<#${h}>`).join(' ') : 'لا شيء'}`,
    '', 'اختيارك من القوائم **يستبدل** القائمة الحالية، وإلغاء كل الاختيارات يفرّغها.',
  ].join('\n'));
  return {
    content: note, embeds: [e], components: [
      row(new RoleSelectMenuBuilder().setCustomId('w:am:xr').setPlaceholder('رتب مستثناة').setMinValues(0).setMaxValues(15)),
      row(new UserSelectMenuBuilder().setCustomId('w:am:xu').setPlaceholder('أعضاء مستثنون').setMinValues(0).setMaxValues(15)),
      row(new ChannelSelectMenuBuilder().setCustomId('w:am:xc').setPlaceholder('رومات مستثناة').setMinValues(0).setMaxValues(15).setChannelTypes([ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.GuildVoice, ChannelType.GuildCategory, ChannelType.GuildForum])),
      row(amBack()),
    ],
  };
}
const parseWords = (s) => s.split(/[\n,،]+/).map((w) => w.trim()).filter((w) => w && w.length <= 40);
async function handleAM(i, c, kind, a, b) {
  const x = c.mod;
  const upd = async (view, note) => { await i.update(view(c, note)); };
  const num = (id, min, max, def) => { const v = parseInt(i.fields.getTextInputValue(id), 10); return Number.isFinite(v) ? clamp(v, min, max) : def; };
  if (kind === 'modal') {
    if (a === 'amg') { x.timeoutMin = num('v', 1, 40320, x.timeoutMin); save(); return upd(amHome, ':ic-check: تم الحفظ.'); }
    if (a === 'amspam') { Object.assign(x.spam, { msgs: num('msgs', 3, 30, x.spam.msgs), seconds: num('seconds', 2, 60, x.spam.seconds), emojis: num('emojis', 3, 100, x.spam.emojis), stickers: num('stickers', 2, 20, x.spam.stickers), media: num('media', 2, 20, x.spam.media) }); save(); return void (await i.update(amRule(c, 'spam', ':ic-check: تم الحفظ.'))); }
    if (a === 'amrep') { Object.assign(x.repeat, { chars: num('chars', 5, 100, x.repeat.chars), units: num('units', 3, 50, x.repeat.units) }); save(); return void (await i.update(amRule(c, 'repeat', ':ic-check: تم الحفظ.'))); }
    if (a === 'amment') { Object.assign(x.mentions, { max: num('max', 2, 50, x.mentions.max), total: num('total', 3, 100, x.mentions.total), seconds: num('seconds', 3, 60, x.mentions.seconds) }); save(); return void (await i.update(amRule(c, 'mentions', ':ic-check: تم الحفظ.'))); }
    if (a === 'amwadd') {
      const add = parseWords(i.fields.getTextInputValue('v')), have = new Set(x.words.map((w) => w.toLowerCase()));
      for (const w of add) if (!have.has(w.toLowerCase()) && x.words.length < 500) x.words.push(w);
      save(); return void (await i.update(amRule(c, 'words', `:ic-check: تمت إضافة ${add.length} كلمة.`)));
    }
    if (a === 'amwdel') {
      const del = new Set(parseWords(i.fields.getTextInputValue('v')).map((w) => w.toLowerCase()));
      const before = x.words.length; x.words = x.words.filter((w) => !del.has(w.toLowerCase())); save();
      return void (await i.update(amRule(c, 'words', `:ic-check: تم حذف ${before - x.words.length} كلمة.`)));
    }
    return;
  }
  if (a === 'home') return upd(amHome);
  if (a === 'rule') return void (await i.update(amRule(c, i.values[0])));
  if (a === 'gtog') { x.enabled = !x.enabled; save(); return upd(amHome); }
  if (a === 'notice') { x.notice = !x.notice; save(); return upd(amHome, `:ic-check: رسالة التنبيه ${x.notice ? 'مفعّلة' : 'معطّلة'}.`); }
  if (a === 'gcfg') return void i.showModal(new ModalBuilder().setCustomId('w:modal:amg').setTitle('مدة التايم اوت').addComponents(numField('v', 'المدة بالدقائق (1-40320)', x.timeoutMin)));
  if (a === 'ex') return void (await i.update(amEx(c)));
  if (a === 'rex') return void (await i.update(amRuleEx(c, b, '', i.guild)));
  if (a === 'rback') return void (await i.update(amRule(c, b)));
  if (a === 'rxx') { x.rules[b].ex = { users: [], roles: [], channels: [] }; save(); return void (await i.update(amRuleEx(c, b, ':ic-check: تم مسح الاستثناءات.', i.guild))); }
  if (a === 'rxr' || a === 'rxu' || a === 'rxc') { x.rules[b].ex[{ rxr: 'roles', rxu: 'users', rxc: 'channels' }[a]] = [...i.values]; save(); return void (await i.update(amRuleEx(c, b, ':ic-check: تم حفظ الاستثناءات.', i.guild))); }
  if (a === 'xr' || a === 'xu' || a === 'xc') { x[{ xr: 'roles', xu: 'users', xc: 'channels' }[a]] = [...i.values]; save(); return void (await i.update(amEx(c, ':ic-check: تم الحفظ.'))); }
  if (a === 'act') { x.rules[b].action = i.values[0]; save(); return void (await i.update(amRule(c, b))); }
  if (a === 'tog') { x.rules[b].on = !x.rules[b].on; save(); return void (await i.update(amRule(c, b))); }
  if (a === 'cfg' && b === 'spam') {
    const s = x.spam;
    return void i.showModal(new ModalBuilder().setCustomId('w:modal:amspam').setTitle('إعدادات السبام').addComponents(
      numField('msgs', 'عدد الرسائل (3-30)', s.msgs), numField('seconds', 'خلال كم ثانية (2-60)', s.seconds), numField('emojis', 'إيموجي بالرسالة (3-100)', s.emojis),
      numField('stickers', 'عدد الستيكرات (2-20)', s.stickers), numField('media', 'عدد الصور/المقاطع (2-20)', s.media)));
  }
  if (a === 'cfg' && b === 'repeat') {
    const m = x.repeat;
    return void i.showModal(new ModalBuilder().setCustomId('w:modal:amrep').setTitle('التكرار والحروف المكررة').addComponents(
      numField('chars', 'أقصى تكرار لحرف واحد (5-100)', m.chars), numField('units', 'أقصى تكرار لمقطع 2-6 أحرف (3-50)', m.units)));
  }
  if (a === 'cfg' && b === 'mentions') {
    const m = x.mentions;
    return void i.showModal(new ModalBuilder().setCustomId('w:modal:amment').setTitle('المنشن الجماعي').addComponents(
      numField('max', 'الحد بالرسالة الواحدة (2-50)', m.max), numField('total', 'الحد الإجمالي (3-100)', m.total), numField('seconds', 'خلال كم ثانية (3-60)', m.seconds)));
  }
  if (a === 'wadd' || a === 'wdel') {
    return void i.showModal(new ModalBuilder().setCustomId(a === 'wadd' ? 'w:modal:amwadd' : 'w:modal:amwdel').setTitle(a === 'wadd' ? 'إضافة كلمات ممنوعة' : 'حذف كلمات').addComponents(row(
      new TextInputBuilder().setCustomId('v').setLabel('الكلمات (افصل بفاصلة أو سطر جديد)').setStyle(TextInputStyle.Paragraph).setMaxLength(2000).setRequired(true))));
  }
  if (a === 'learn') {
    await i.deferUpdate();
    amLearn.add(i.user.id); setTimeout(() => amLearn.delete(i.user.id), 70000).unref?.();
    await i.editReply({ content: ':ic-image: أرسل صورة النصب الآن في هذه القناة (خلال 60 ثانية). تُحفظ بصمتها فقط وتُحذف رسالتك.', embeds: [], components: [row(amBack())] });
    const got = await i.channel.awaitMessages({ filter: (m) => m.author.id === i.user.id && m.attachments.size > 0, max: 1, time: 60000 }).catch(() => null);
    amLearn.delete(i.user.id);
    const m = got?.first();
    if (!m) return void i.editReply(amRule(c, 'scam', ':ic-warn: انتهى الوقت.')).catch(() => {});
    try {
      const att = m.attachments.first();
      if (!att.contentType?.startsWith('image/') || att.size > MAX_BG_BYTES) throw new Error('bad');
      const hs = await dhashes(await fetchBuf(att.url, 30000));
      const lx = get(i.guild.id).mod; // النسخة الحية بعد الانتظار (x القديمة قد تكون استُبدلت)
      lx.scamHashes.push(...hs.map(String)); if (lx.scamHashes.length > 100) lx.scamHashes.splice(0, lx.scamHashes.length - 100);
      save(); m.delete().catch(() => {});
      return void i.editReply(amRule(c, 'scam', ':ic-check: تم حفظ بصمة الصورة.'));
    } catch { return void i.editReply(amRule(c, 'scam', ':ic-cross: تعذّر قراءة الصورة، أرسل PNG أو JPG.')).catch(() => {}); }
  }
}
EXTRA_PANELS.automod = amHome;

/* ═════════════ اللفل (كتابي + صوتي) • الردود التلقائية • أقسام اللوحة ═════════════ */
const LV_FILE = path.join(DATA_DIR, 'levels.json');
let lvDb = {};
try { lvDb = JSON.parse(fs.readFileSync(LV_FILE, 'utf8')); } catch {}
let lvTimer;
function lvSave() {
  clearTimeout(lvTimer);
  lvTimer = setTimeout(() => { try { fs.writeFileSync(LV_FILE + '.tmp', JSON.stringify(lvDb)); fs.renameSync(LV_FILE + '.tmp', LV_FILE); } catch (e) { log('lvsave', e.message); } }, 5000);
  lvTimer.unref?.();
}
const lvNeed = (n) => 5 * n * n + 50 * n + 100;            // XP المطلوب من لفل n إلى n+1
function lvInfo(xp) { let l = 0, r = xp; while (r >= lvNeed(l)) { r -= lvNeed(l); l++; } return { level: l, cur: r, need: lvNeed(l) }; }
const LV_DEF_TEXT = ':ic-party: مبروك {mention}! ارتفع لفلك الكتابي من **{old_level}** إلى **{new_level}** في **{server}**';
const LV_DEF_VOICE = ':ic-mic: مبروك {mention}! ارتفع لفلك الصوتي من **{old_level}** إلى **{new_level}** في **{server}**';
const lvCfg = (c) => {
  c.lvl = c.lvl || {};
  const d = {
    text: { on: true, ch: null, dm: false, msg: LV_DEF_TEXT, fmt: 'image' }, voice: { on: true, ch: null, dm: false, msg: LV_DEF_VOICE, fmt: 'image' },
    xpMin: 15, xpMax: 25, cooldown: 60, voiceXp: 10,
    rw: { text: [], voice: [] }, rwMode: 'stack',                       // رتب اللفل: [{ lv, role }]
    ex: { roles: [], text: [], voice: [] },
    cmd: { rank: { on: true, name: '!rank', ch: null }, top: { on: true, name: '!top', ch: null } },                              // استثناءات: رتب/شاتات/فويسات بدون XP
  };
  c.lvl = { ...d, ...c.lvl, text: { ...d.text, ...c.lvl.text }, voice: { ...d.voice, ...c.lvl.voice }, rw: { ...d.rw, ...c.lvl.rw }, ex: { ...d.ex, ...c.lvl.ex }, cmd: { rank: { ...d.cmd.rank, ...c.lvl.cmd?.rank }, top: { ...d.cmd.top, ...c.lvl.cmd?.top } } };
  if (!c.lvl.imgV) { c.lvl.text.fmt = 'image'; c.lvl.voice.fmt = 'image'; c.lvl.imgV = 1; } // الشكل الجديد (صورة ثابتة) مرة وحدة للسيرفرات القديمة
  c.ar = { enabled: false, list: [], ...(c.ar || {}) };
  return c.lvl;
};
const LV_T = { text: 'الكتابي', voice: 'الصوتي' };
const LV_FMT = { image: ':ic-image: صورة ثابتة (احترافي)', embed: ':ic-clipboard: إيمبد', card: ':ic-puzzle: كارد V2', text: ':ic-chat: رسالة عادية' };
const LV_VARS = '`{mention}` `{user}` `{username}` `{id}` `{server}` `{old_level}` `{new_level}` `{type}` `{xp}`';
function lvFill(t, member, extra) {
  const g = member.guild;
  const v = { mention: `<@${member.id}>`, user: member.displayName, username: member.user.username, id: member.id, server: g.name, server_id: g.id, count: g.memberCount, owner: `<@${g.ownerId}>`, ...extra };
  return t.replace(/\{(\w+)\}/g, (s, k) => (k in v ? String(v[k]) : s));
}
/* استثناءات: هل العضو/الروم ممنوع من الـXP؟ */
function lvExcluded(member, ch, L0) {
  const ex = L0.ex;
  if (ex.roles.length && member.roles.cache.some((r) => ex.roles.includes(r.id))) return true;
  if (ch) {
    const list = ch.isVoiceBased?.() ? ex.voice : ex.text;
    if (list.includes(ch.id) || (ch.parentId && list.includes(ch.parentId)) || (ch.parent?.parentId && list.includes(ch.parent.parentId))) return true;
  }
  return false;
}
/* رتب اللفل: تُعطى عند الوصول للفل المحدد (تراكمي أو استبدال) */
async function lvApplyRewards(member, type, level, L0) {
  try {
    const list = (L0.rw[type] || []).filter((x) => x.lv <= level).sort((a, b) => a.lv - b.lv);
    const all = L0.rw[type] || [];
    if (!all.length) return;
    const me = member.guild.members.me;
    const ok = (id) => { const r = member.guild.roles.cache.get(id); return r && !r.managed && me && r.position < me.roles.highest.position ? r : null; };
    const give = L0.rwMode === 'replace' ? list.slice(-1) : list;
    for (const x of give) { const r = ok(x.role); if (r && !member.roles.cache.has(r.id)) await member.roles.add(r, 'Level reward').catch((e) => log('lvl-role', e.message)); }
    if (L0.rwMode === 'replace') {
      const keep = give[0]?.role;
      for (const x of all) if (x.role !== keep && member.roles.cache.has(x.role)) { const r = ok(x.role); if (r) await member.roles.remove(r, 'Level reward replace').catch(() => {}); }
    }
  } catch (e) { log('lvl-rw', e.message); }
}
const lvCooldown = new Map();
const FARM = require('./modules/antifarm'); // منع السبام في احتساب الـXP
const lvUser = (gid, uid) => ((lvDb[gid] ||= {})[uid] ||= { t: 0, v: 0 });
async function lvBuild(member, type, o, oldL, newL, xp) {
  const text = lvFill(o.msg, member, { old_level: oldL, new_level: newL, type: LV_T[type], xp });
  const allowed = { users: [member.id] }, voice = type === 'voice', clr = voice ? 0xc4826f : 0xf0dcd4;
  if (o.fmt === 'image' && !isOverloaded() && waiting.length <= 3) {          // صورة ثابتة (نفس الشكل للكتابي والصوتي)
    try {
      const buf = await enqueue(() => timeout(renderLevelUp(member, type, oldL, newL), 8000));
      return { content: `<@${member.id}>`, files: [new AttachmentBuilder(buf, { name: 'levelup.png' })], allowedMentions: allowed };
    } catch (e) { log('lvl-img', e.message); }                                  // فشل الرسم → نرجع للكارد
  }
  if (o.fmt === 'embed') {
    const em = new EmbedBuilder().setColor(clr).setAuthor({ name: member.displayName, iconURL: member.displayAvatarURL() })
      .setTitle(`${voice ? ':ic-mic:' : ':ic-chat:'} Level Up!`).setDescription(text.slice(0, 3500)).setThumbnail(member.displayAvatarURL({ size: 256 }))
      .addFields({ name: 'المستوى', value: `\`${oldL}\` ➜ \`${newL}\``, inline: true }, { name: 'النوع', value: LV_T[voice ? 'voice' : 'text'], inline: true }, { name: 'الخبرة XP', value: `\`${lvNum(xp)}\``, inline: true })
      .setFooter({ text: `${member.guild.name} • Kfo sys` }).setTimestamp();
    return { content: `<@${member.id}>`, embeds: [em], allowedMentions: allowed };
  }
  if (o.fmt === 'text') return { content: text.slice(0, 2000), allowedMentions: allowed };
  const box = new ContainerBuilder().setAccentColor(clr)
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(`## ${voice ? ':ic-mic:' : ':ic-chat:'} Level Up!\n${text}`))
    .addSeparatorComponents(new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small))
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(`-# \`${oldL}\` ➜ \`${newL}\` • ${LV_T[voice ? 'voice' : 'text']} • ${lvNum(xp)} XP`));
  return { components: [box], flags: MessageFlags.IsComponentsV2, allowedMentions: allowed };
}
async function lvGain(member, type, amount, srcCh) {
  const gid = member.guild.id, c = get(gid), L0 = lvCfg(c);
  if (lvExcluded(member, srcCh, L0)) return;
  const u = lvUser(gid, member.id);
  if (type === 'voice') u.vm = (u.vm ?? Math.round(u.v / (L0.voiceXp || 10))) + 1;   // دقائق الصوت (للتوب)
  const old = lvInfo(u[type[0]]).level; u[type[0]] += amount;
  const nu = lvInfo(u[type[0]]);
  lvSave();
  if (nu.level <= old) return;
  await lvApplyRewards(member, type, nu.level, L0);
  const o = L0[type];
  if (!o.on) return;
  const payload = await lvBuild(member, type, o, old, nu.level, u[type[0]]);
  try {
    const ch = o.ch ? await member.guild.channels.fetch(o.ch).catch(() => null) : (type === 'text' ? lvLast.get(member.id + gid) : member.guild.systemChannel);
    if (ch?.isTextBased?.()) await ch.send(payload); // إشعار اللفل بالروم فقط
  } catch (e) { log('lvl', e.message); }
}
const lvLast = new Map(); // آخر روم كتب فيه العضو (حتى نرسل فيه إذا ما انحدد روم)
client.on(Events.MessageCreate, async (msg) => {
  try {
    if (!msg.guild || msg.author.bot || !msg.member) return;
    const rate = FARM(msg);
    if (rate === 'ok' || (rate === 'low' && msg.attachments.size)) ACH.onMessage(msg); // عدّاد الإنجازات العالمي (رسائل • منشن • ردود • ميديا • أيام)
    const c = get(msg.guild.id), L0 = lvCfg(c);
    const cmd = msg.content.trim().toLowerCase();
    const key = cmd === L0.cmd.rank.name ? 'rank' : cmd === L0.cmd.top.name ? 'top' : (CMD?.keyOf(msg) || null); // + اختصارات !cmd
    if (key) {
      return void (await lvRun(msg, key, L0));
    }
    /* XP كتابي */
    const k = msg.guild.id + msg.author.id, now = Date.now();
    if (L0.text.on || L0.voice.on) {
      if (now - (lvCooldown.get(k) || 0) >= L0.cooldown * 1000 && rate === 'ok') {
        lvCooldown.set(k, now);
        if (lvCooldown.size > 5000) for (const [kk, t] of lvCooldown) if (now - t > 120000) lvCooldown.delete(kk);
        lvLast.set(msg.author.id + msg.guild.id, msg.channel); if (lvLast.size > 3000) lvLast.delete(lvLast.keys().next().value);
        const a = L0.xpMin + Math.floor(Math.random() * (Math.max(L0.xpMax, L0.xpMin) - L0.xpMin + 1));
        await lvGain(msg.member, 'text', a, msg.channel);
      }
    }
    /* الردود التلقائية */
    if (c.ar.enabled && c.ar.list.length && msg.content) {
      const txt = msg.content.trim().toLowerCase();
      const hit = c.ar.list.find((r) => (r.m === 'contains' ? txt.includes(r.t.toLowerCase()) : txt === r.t.toLowerCase()));
      if (hit) {
        const ck = 'ar' + msg.channel.id + hit.t, t0 = Date.now();
        if (t0 - (lvCooldown.get(ck) || 0) < 4000) return;
        lvCooldown.set(ck, t0);
        await msg.reply({ content: lvFill(hit.r, msg.member, { channel: `<#${msg.channel.id}>`, owner_name: msg.guild.members.cache.get(msg.guild.ownerId)?.user.username || 'المالك' }).slice(0, 1900), allowedMentions: { users: [msg.author.id], repliedUser: false } });
      }
    }
  } catch (e) { log('lvl-msg', e.message); }
});
/* ───────────── صور الرانك / التوب (كانفس) ───────────── */
const LVC = {
  bg1: '#2a1f1a', bg2: '#43302a', row: '#211915', rowLine: '#3a2d27', track: '#3a2d27',
  white: '#ffffff', gray: '#a89a92', dim: '#8f7f77',
  text: '#f0dcd4', voice: '#c4826f', gold: '#e8c47a', silver: '#d3cbc7', bronze: '#c4826f', low: '#a8928a', dark: '#1d1511',
};
const LVF = { ar: '"FyTajawalXB", "FyDejaVuB", sans-serif', arM: '"FyTajawalB", "FyDejaVuB", sans-serif', num: '"FyDejaVuB", "FyTajawalXB", sans-serif' };
try {
  const fd = path.join(__dirname, '..', 'assets', 'fonts');
  for (const [f, a] of [['Tajawal-ExtraBold.ttf', 'FyTajawalXB'], ['Tajawal-Bold.ttf', 'FyTajawalB'], ['DejaVuSans-Bold.ttf', 'FyDejaVuB']])
    if (fs.existsSync(path.join(fd, f))) GlobalFonts.registerFromPath(path.join(fd, f), a);
} catch {}
const LVSC = 1.5; // دقة الصورة (يعني أوضح بالديسكورد)
const lvNum = (n) => Number(n || 0).toLocaleString('en-US');
const lvDur = (min) => `${Math.floor(min / 60)}h ${String(min % 60).padStart(2, '0')}m`;
const lvVoiceMin = (u, L0) => u.vm ?? Math.round((u.v || 0) / (L0.voiceXp || 10));

function lvBg(x, w, h, th) {
  if (th) return CS.drawBg(x, w, h, th); // ثيم العضو المخصص (cardstyle.js)
  const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, LVC.bg1); g.addColorStop(1, LVC.bg2);
  x.fillStyle = g; x.fillRect(0, 0, w, h);
  const r = x.createRadialGradient(w, 0, 0, w, 0, Math.max(w, h) * 0.85); r.addColorStop(0, 'rgba(10,7,5,.95)'); r.addColorStop(1, 'rgba(10,7,5,0)');
  x.fillStyle = r; x.fillRect(0, 0, w, h);
  x.strokeStyle = 'rgba(255,255,255,.025)'; x.lineWidth = 60;           // موجات خفيفة بالخلفية
  for (let i = 0; i < 3; i++) { x.beginPath(); x.moveTo(-50, h * (0.55 + i * 0.12)); x.bezierCurveTo(w * 0.3, h * (0.4 + i * 0.12), w * 0.6, h * (0.75 + i * 0.12), w + 50, h * (0.5 + i * 0.12)); x.stroke(); }
}
function lvFit(x, text, font, max) {           // يصغّر الخط لين يسع النص
  const m = /(\d+)px/.exec(font); let s = +m[1];
  x.font = font; while (x.measureText(text).width > max && s > 10) { s -= 1; x.font = font.replace(/\d+px/, s + 'px'); }
}
function lvAvatar(x, img, cx, cy, r, name, seed) {
  x.save(); x.beginPath(); x.arc(cx, cy, r, 0, Math.PI * 2); x.closePath(); x.clip();
  if (img) x.drawImage(img, cx - r, cy - r, r * 2, r * 2);
  else {
    const g = x.createLinearGradient(cx - r, cy - r, cx + r, cy + r); const pal = [['#9a756a', '#5e463f'], ['#c9987a', '#8a5f50'], ['#b38a82', '#6b4a43'], ['#7a625b', '#4a3732']][seed % 4];
    g.addColorStop(0, pal[0]); g.addColorStop(1, pal[1]); x.fillStyle = g; x.fillRect(cx - r, cy - r, r * 2, r * 2);
    x.fillStyle = '#fff'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.direction = 'ltr'; x.font = `800 ${Math.round(r * 0.95)}px ${LVF.ar}`;
    x.fillText([...(name || '؟')][0] || '؟', cx, cy + r * 0.05);
  }
  x.restore();
}
async function lvLoadAv(user, size = 128) {
  try { return await loadImage(await fetchBuf(user.displayAvatarURL({ extension: 'png', size, forceStatic: true }), 4000)); } catch { return null; }
}
function lvPill(x, px, py, pw, ph, label, active, color) {
  x.beginPath(); x.roundRect(px, py, pw, ph, ph / 2);
  x.fillStyle = active ? color : '#251c17'; x.fill();
  if (!active) { x.strokeStyle = '#3d2e27'; x.lineWidth = 1.5; x.stroke(); }
  x.fillStyle = active ? LVC.dark : '#b8a79e'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.direction = 'rtl';
  x.font = `800 ${Math.round(ph * 0.42)}px ${LVF.ar}`; x.fillText(label, px + pw / 2, py + ph / 2 + 1);
}

/* صورة التوب: type = 't' (كتابي) أو 'v' (صوتي) */
async function renderTop(guild, type, viewerId, L0) {
  const all = lvDb[guild.id] || {};
  const list = Object.entries(all).filter(([, u]) => u[type] > 0).sort((a, b) => b[1][type] - a[1][type]).slice(0, 10);
  const rows = await Promise.all(list.map(async ([id, u]) => {
    const m = guild.members.cache.get(id) || await timeout(guild.members.fetch(id), 4000).catch(() => null);
    const user = m?.user || client.users.cache.get(id) || null;
    return { id, u, name: m?.displayName || user?.globalName || user?.username || 'عضو غادر', img: user ? await lvLoadAv(user) : null };
  }));
  const vu = all[viewerId]; const myRank = vu && vu[type] > 0 ? 1 + Object.values(all).filter((o) => o[type] > vu[type]).length : null;
  const W2 = 800, H2 = 1010, accent = type === 'v' ? LVC.voice : LVC.text;
  const cv = createCanvas(W2 * LVSC, H2 * LVSC), x = cv.getContext('2d'); x.scale(LVSC, LVSC);
  lvBg(x, W2, H2);
  x.fillStyle = LVC.white; x.textAlign = 'right'; x.textBaseline = 'middle'; x.direction = 'rtl';
  x.font = `800 44px ${LVF.ar}`; x.fillText('المتصدرين', 750, 74);
  x.fillStyle = LVC.gray; x.font = `700 19px ${LVF.arM}`; x.fillText('أفضل ١٠ أعضاء هذا الموسم', 750, 114);
  lvPill(x, 166, 52, 110, 42, 'الصوتي', type === 'v', LVC.voice);
  lvPill(x, 48, 52, 110, 42, 'الكتابي', type === 't', LVC.text);
  let y = 150;
  rows.forEach((r, i) => {
    const top = i < 3, h = top ? 76 : 62, cy = y + h / 2;
    const col = [LVC.gold, LVC.silver, LVC.bronze][i];
    x.beginPath(); x.roundRect(40, y, 720, h, 16); x.fillStyle = LVC.row; x.fill();
    x.strokeStyle = top ? col : LVC.rowLine; x.lineWidth = top ? 2 : 1.2; x.stroke();
    x.direction = 'ltr'; x.textBaseline = 'middle';
    x.fillStyle = top ? col : LVC.low; x.textAlign = 'center'; x.font = `700 ${top ? 36 : 23}px ${LVF.num}`; x.fillText(String(i + 1), 82, cy + 1);
    lvAvatar(x, r.img, 148, cy, top ? 26 : 21, r.name, i);
    const val = type === 'v' ? lvDur(lvVoiceMin(r.u, L0)) : `${lvNum(r.u.t)} XP`;
    x.textAlign = 'right'; x.font = `700 ${top ? 25 : 20}px ${LVF.num}`; x.fillStyle = top ? accent : LVC.white; x.fillText(val, 727, cy + 1);
    const vw = x.measureText(val).width, maxN = 727 - vw - 190 - 20;
    x.textAlign = 'left'; x.direction = 'rtl'; x.fillStyle = LVC.white; lvFit(x, r.name, `800 ${top ? 27 : 21}px ${LVF.ar}`, maxN);
    x.fillText(r.name, 190, cy - (top ? 10 : 8));
    x.fillStyle = LVC.dim; x.font = `700 ${top ? 15 : 14}px ${LVF.arM}`; x.fillText(`المستوى ${lvInfo(r.u[type]).level}`, 190, cy + (top ? 15 : 13));
    y += h + 8;
  });
  if (!rows.length) { x.fillStyle = LVC.gray; x.textAlign = 'center'; x.direction = 'rtl'; x.font = `800 28px ${LVF.ar}`; x.fillText('لا أحد بعد', 400, 480); }
  x.fillStyle = LVC.dim; x.textAlign = 'center'; x.direction = 'rtl'; x.font = `700 17px ${LVF.arM}`;
  x.fillText(`ترتيبك: ${myRank ? '#' + myRank : 'غير مصنف'}`, 400, 976);
  return cv.encode('png');
}

/* صورة الرانك */
/* ───────────── بطاقات !stats (عضو) و !serverstats (سيرفر) ───────────── */
const CS = require('./modules/cardstyle')({
  DATA_DIR, log, createCanvas, loadImage, EPHEMERAL, ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, ModalBuilder, TextInputBuilder, TextInputStyle, AttachmentBuilder,
  preview: (member, th) => enqueue(() => renderRank(member, lvCfg(get(member.guild.id)), th)), // معاينة لوحة التخصيص
}); // تخصيص بطاقات !rank و !stats لكل عضو
const imgName = (base, buf) => (buf[0] === 0xff ? `${base}.jpg` : `${base}.png`);
const SC = require('./modules/statscards')({ createCanvas, LVSC, LVC, LVF, lvBg, lvFit, lvAvatar, lvNum, CSH: CS });
const ACH = require('./modules/achievements')({
  DATA_DIR, log, client, createCanvas, LVC, LVF, LVSC, lvBg, lvFit, lvAvatar, lvNum, lvInfo, lvLoadAv, dayKey, CS, EPHEMERAL, enqueue,
  lvDbAll: () => lvDb,
  marryOf: (gid, uid) => CMD?.marryOf(gid, uid) || null,
  ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, ContainerBuilder, TextDisplayBuilder, SeparatorBuilder, SeparatorSpacingSize, MessageFlags, AttachmentBuilder,
}); // الإنجازات العالمية + النقاط + التوب العالمي (!achievements / !gtop) — النقاط تظهر بـ !profile
const PF = require('./modules/profile')({
  DATA_DIR, log, client, createCanvas, loadImage, EPHEMERAL, CS, LVC, LVF, LVSC, lvBg, lvFit, lvNum, lvInfo, lvUser, lvAvatar, fetchBuf, enqueue, ach: ACH,
  lvAll: (gid) => lvDb[gid] || {},
  marryOf: (gid, uid) => CMD?.marryOf(gid, uid) || null,
  ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, ModalBuilder, TextInputBuilder, TextInputStyle, AttachmentBuilder,
}); // بروفايل !profile (صورة + بنر + لفل + زواج) — تخصيصه نفس !rank و !stats
const stFooter = () => `UTC${TZ_OFFSET >= 0 ? '+' : ''}${TZ_OFFSET} • الأسبوع = آخر 7 أيام • الشهر = آخر 30 يوم • تبدأ من إضافة البوت`;
const stImg = async (url) => (url ? loadImage(await fetchBuf(url, 4000)).catch(() => null) : null);
async function statsMemberPng(m) {
  const gid = m.guild.id, all = lvDb[gid] || {}, u = all[m.id] || { t: 0, v: 0 }, a = ACT.sums(gid, m.id);
  const total = (u.t || 0) + (u.v || 0), inv = CMD?.invStats?.(gid, m.id);
  return SC.renderMember({
    theme: await CS.theme(m.id), name: m.displayName, username: m.user.username, avatar: await lvLoadAv(m.user, 256), seed: Number(BigInt(m.id) % 4n),
    tLevel: lvInfo(u.t || 0).level, vLevel: lvInfo(u.v || 0).level, msgs: a.m, voice: a.v,
    joined: m.joinedTimestamp ? new Date(m.joinedTimestamp).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '—',
    invites: inv?.total ?? 0, rank: 1 + Object.values(all).filter((o) => (o.t || 0) + (o.v || 0) > total).length, footer: stFooter(),
  });
}
async function statsServerPng(g) {
  const sd = [1, 7, 30].map((n) => sumDays(g.id, n)), pick = (k) => ({ d: sd[0][k], w: sd[1][k], mo: sd[2][k] });
  let inVoice = 0; for (const ch of g.channels.cache.values()) if (ch.isVoiceBased?.()) inVoice += ch.members.filter((x) => !x.user.bot).size;
  const nameOf = async (t) => (t ? (g.members.cache.get(t.uid) || await g.members.fetch(t.uid).catch(() => null))?.displayName : null);
  return SC.renderServer({
    name: g.name, icon: await stImg(g.iconURL({ extension: 'png', size: 256 })), seed: Number(BigInt(g.id) % 4n), members: g.memberCount, inVoice,
    msgs: pick('m'), joins: pick('j'), leaves: pick('l'), voice: pick('v'),
    topText: await nameOf(ACT.top(g.id, 0)), topVoice: await nameOf(ACT.top(g.id, 1)), footer: stFooter(),
  });
}
async function statsCommand(msg, server) {
  const ck = `st:${msg.guild.id}:${msg.author.id}`;
  if (Date.now() - (lvCooldown.get(ck) || 0) < 5000) return;
  lvCooldown.set(ck, Date.now());
  try {
    let png;
    if (server) png = await enqueue(() => statsServerPng(msg.guild));
    else {
      const arg = msg.content.trim().split(/\s+/)[1];
      let m = msg.mentions.members?.first() || (arg && /^\d{17,20}$/.test(arg) ? await msg.guild.members.fetch(arg).catch(() => null) : null);
      if (!m && arg) return void msg.reply({ content: ':ic-cross: ما لقيت العضو. الاستخدام: `!stats [@عضو]`', allowedMentions: { repliedUser: false } });
      m ||= msg.member;
      if (m.user.bot) return void msg.reply({ content: ':ic-cross: البوتات ما لها إحصائيات.', allowedMentions: { repliedUser: false } });
      png = await enqueue(() => statsMemberPng(m));
    }
    await msg.reply({ files: [new AttachmentBuilder(png, { name: server ? 'serverstats.png' : imgName('stats', png) })], components: server ? [] : [CS.openRow()], allowedMentions: { repliedUser: false } });
  } catch (e) {
    log('stats-card', e.message);
    if (server) msg.reply({ components: [statsCard(msg.guild)], flags: MessageFlags.IsComponentsV2, allowedMentions: { repliedUser: false } }).catch(() => {});
  }
}
/* عدّاد دقائق الفويس (لكل عضو وللسيرفر) — كل دقيقة، بدون البوتات وروم الـ AFK */
setInterval(() => {
  try {
    for (const g of client.guilds.cache.values()) for (const ch of g.channels.cache.values()) {
      if (!ch.isVoiceBased?.() || ch.id === g.afkChannelId) continue;
      for (const m of ch.members.values()) { if (m.user.bot) continue; ACT.voice(g.id, m.id, 1); bump(g.id, 'v'); if (!m.voice.deaf) ACH.onVoice(m.id); }
    }
  } catch (e) { log('voice-stats', e.message); }
}, 60000).unref();

async function renderRank(member, L0, thOv) {
  const gid = member.guild.id, all = lvDb[gid] || {}, u = lvUser(gid, member.id);
  const W2 = 1000, H2 = 380, img = await lvLoadAv(member.user, 256);
  const th = thOv !== undefined ? thOv : await CS.theme(member.id); // thOv: معاينة اللوحة
  const st = member.presence?.status; const dot = { online: '#5fcf80', idle: '#f0b232', dnd: '#f23f43', offline: '#80848e' }[st && st !== 'invisible' ? st : 'online'] || '#5fcf80';
  const cv = createCanvas(W2 * LVSC, H2 * LVSC), x = cv.getContext('2d'); x.scale(LVSC, LVSC);
  lvBg(x, W2, H2, th);
  x.beginPath(); x.roundRect(17, 17, 966, 346, 30); x.fillStyle = th ? 'rgba(18,12,8,.58)' : '#221a16'; x.fill(); x.strokeStyle = th ? CS.rgba(th.line, 0.7) : '#42332b'; x.lineWidth = 2; x.stroke();
  x.save(); x.beginPath(); x.arc(120, 190, 78, 0, Math.PI * 2); x.fillStyle = th ? th.line : LVC.text; x.fill(); x.restore();
  lvAvatar(x, img, 120, 190, 74, member.displayName, 0);
  x.beginPath(); x.arc(185, 257, 15, 0, Math.PI * 2); x.fillStyle = dot; x.fill(); x.lineWidth = 4; x.strokeStyle = th ? '#15100d' : '#221a16'; x.stroke();
  x.textBaseline = 'middle'; x.textAlign = 'left'; x.direction = 'rtl'; x.fillStyle = LVC.white; lvFit(x, member.displayName, `800 46px ${LVF.ar}`, 560); x.fillText(member.displayName, 230, 82);
  x.direction = 'ltr'; x.fillStyle = LVC.gray; x.font = `700 21px ${LVF.num}`; x.fillText('@' + member.user.username, 230, 124);
  [['t', 'الكتابي', th ? CS.mix(th.line, '#ffffff', 0.35) : LVC.text, 150], ['v', 'الصوتي', th ? th.line : LVC.voice, 258]].forEach(([k, label, col, py]) => {
    const inf = lvInfo(u[k]), rk = 1 + Object.values(all).filter((o) => o[k] > u[k]).length;
    x.beginPath(); x.roundRect(230, py, 100, 35, 17.5); x.fillStyle = col; x.fill();
    x.fillStyle = th ? CS.on(col) : LVC.dark; x.textAlign = 'center'; x.direction = 'rtl'; x.font = `800 19px ${LVF.ar}`; x.fillText(label, 280, py + 18);
    x.textAlign = 'left'; x.direction = 'ltr'; x.fillStyle = '#b7a79f'; x.font = `700 18px ${LVF.num}`; x.fillText(`${lvNum(inf.cur)} / ${lvNum(inf.need)} XP`, 346, py + 17);
    x.textAlign = 'right'; x.direction = 'rtl'; x.fillStyle = LVC.gray; x.font = `700 16px ${LVF.arM}`;
    x.fillText('المستوى', 948, py + 1); x.fillText('الترتيب', 829, py + 1);
    x.direction = 'ltr'; x.font = `700 38px ${LVF.num}`; x.fillStyle = th ? th.num : LVC.white; x.fillText(String(inf.level), 948, py + 31);
    x.fillStyle = th ? th.num : col; x.fillText('#' + rk, 829, py + 31);
    const by = py + 54;
    x.beginPath(); x.roundRect(230, by, 718, 16, 8); x.fillStyle = th ? 'rgba(255,255,255,.14)' : LVC.track; x.fill();
    const fw = Math.max(16, Math.round(718 * Math.min(1, inf.cur / inf.need)));
    x.beginPath(); x.roundRect(230, by, fw, 16, 8); x.fillStyle = col; x.fill();
  });
  return th?.bg.type === 'img' ? cv.encode('jpeg', 90) : cv.encode('png'); // خلفية صورة = JPEG
}

/* ───────────── صورة رفع المستوى (ثابتة) — نفس ألوان الرانك/التوب ───────────── */
const LVU = { W: 740, H: 128, S: 2 };
function lvHexPath(x, cx, cy, r, rad = 9) {           // سداسي بزوايا مدوّرة
  const pts = Array.from({ length: 6 }, (_, k) => { const a = ((-90 + 60 * k) * Math.PI) / 180; return [cx + r * Math.cos(a), cy + r * Math.sin(a)]; });
  const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const m0 = mid(pts[5], pts[0]);
  x.beginPath(); x.moveTo(m0[0], m0[1]);
  for (let k = 0; k < 6; k++) { const m = mid(pts[k], pts[(k + 1) % 6]); x.arcTo(pts[k][0], pts[k][1], m[0], m[1], rad); }
  x.closePath();
}
function lvGlyph(x, type, cx, cy, col) {              // أيقونة صغيرة: فقاعة (كتابي) • مايك (صوتي)
  x.save(); x.fillStyle = col; x.strokeStyle = col; x.lineCap = 'round'; x.lineJoin = 'round';
  if (type === 'voice') {
    x.beginPath(); x.roundRect(cx - 3.5, cy - 8, 7, 12, 3.5); x.fill();
    x.lineWidth = 1.8; x.beginPath(); x.arc(cx, cy - 1, 7, 0.15 * Math.PI, 0.85 * Math.PI); x.stroke();
    x.beginPath(); x.moveTo(cx, cy + 6); x.lineTo(cx, cy + 9.5); x.stroke();
  } else {
    x.beginPath(); x.roundRect(cx - 9, cy - 7.5, 18, 13, 4); x.fill();
    x.beginPath(); x.moveTo(cx - 4, cy + 5); x.lineTo(cx - 6.5, cy + 10); x.lineTo(cx + 1, cy + 5.5); x.closePath(); x.fill();
  }
  x.restore();
}
function lvDrawLevelUp(x, { type, oldL, newL, img, name }) {
  const { W, H } = LVU, acc = type === 'voice' ? LVC.voice : LVC.text, cy = H / 2;
  // الخلفية
  x.save(); x.beginPath(); x.roundRect(0, 0, W, H, 24); x.clip();
  const g = x.createLinearGradient(0, 0, W, H); g.addColorStop(0, LVC.bg2); g.addColorStop(1, LVC.bg1); x.fillStyle = g; x.fillRect(0, 0, W, H);
  const r = x.createRadialGradient(W, 0, 0, W, 0, W * 0.7); r.addColorStop(0, 'rgba(10,7,5,.75)'); r.addColorStop(1, 'rgba(10,7,5,0)'); x.fillStyle = r; x.fillRect(0, 0, W, H);
  const l = x.createRadialGradient(0, 0, 0, 0, 0, W * 0.55); l.addColorStop(0, type === 'voice' ? 'rgba(196,130,111,.20)' : 'rgba(240,220,212,.12)'); l.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = l; x.fillRect(0, 0, W, H);
  x.strokeStyle = 'rgba(255,255,255,.03)'; x.lineWidth = 34;
  for (let i = 0; i < 3; i++) { x.beginPath(); x.moveTo(-40, 20 + i * 52); x.lineTo(W * 0.62 - i * 30, H + 40); x.stroke(); }
  x.restore();
  x.beginPath(); x.roundRect(1, 1, W - 2, H - 2, 23); x.strokeStyle = '#42332b'; x.lineWidth = 2; x.stroke();
  // السداسيات
  const hex = (cx, num, col, w) => {
    lvHexPath(x, cx, cy, 41); x.fillStyle = 'rgba(0,0,0,.22)'; x.fill();
    x.lineWidth = w; x.lineJoin = 'round'; x.strokeStyle = col; x.stroke();
    x.fillStyle = LVC.white; x.textAlign = 'center'; x.textBaseline = 'middle'; x.direction = 'ltr';
    lvFit(x, String(num), `800 ${String(num).length > 2 ? 30 : 38}px ${LVF.num}`, 58); x.fillText(String(num), cx, cy + 2);
  };
  hex(64, oldL, 'rgba(255,255,255,.92)', 5);
  x.save(); x.strokeStyle = acc; x.fillStyle = acc; x.lineWidth = 5.5; x.lineCap = 'round'; x.lineJoin = 'round';
  x.beginPath(); x.moveTo(122, cy); x.lineTo(158, cy); x.stroke();
  x.beginPath(); x.moveTo(150, cy - 9); x.lineTo(160, cy); x.lineTo(150, cy + 9); x.stroke(); x.restore();
  hex(232, newL, acc, 5);
  // الشارة + العنوان
  const bx = 302;
  x.beginPath(); x.roundRect(bx, 20, 46, 32, 9); x.fillStyle = acc; x.fill();
  lvGlyph(x, type, bx + 23, 36, LVC.dark);
  x.textAlign = 'left'; x.textBaseline = 'middle'; x.direction = 'ltr'; x.fillStyle = acc; x.font = `800 17px ${LVF.num}`;
  x.fillText(type === 'voice' ? 'VOICE' : 'TEXT', bx + 58, 37);
  x.fillStyle = LVC.white; lvFit(x, 'level up!', `800 46px ${LVF.ar}`, 290); x.fillText('level up!', bx - 1, 86);
  // الأفتار
  const s = 92, ax = W - 20 - s, ay = (H - s) / 2;
  x.save(); x.beginPath(); x.roundRect(ax, ay, s, s, 20); x.clip();
  if (img) x.drawImage(img, ax, ay, s, s);
  else { const gg = x.createLinearGradient(ax, ay, ax + s, ay + s); gg.addColorStop(0, '#9a756a'); gg.addColorStop(1, '#5e463f'); x.fillStyle = gg; x.fillRect(ax, ay, s, s);
    x.fillStyle = '#fff'; x.textAlign = 'center'; x.direction = 'ltr'; x.font = `800 44px ${LVF.ar}`; x.fillText([...(name || '?')][0] || '?', ax + s / 2, ay + s / 2 + 2); }
  x.restore();
  x.beginPath(); x.roundRect(ax, ay, s, s, 20); x.strokeStyle = acc; x.lineWidth = 2.5; x.stroke();
}
async function renderLevelUp(member, type, oldL, newL) {
  const img = await lvLoadAv(member.user, 128), { W, H, S } = LVU;
  const cv = createCanvas(W * S, H * S), x = cv.getContext('2d'); x.scale(S, S);
  lvDrawLevelUp(x, { type, oldL, newL, img, name: member.displayName });
  return cv.encode('png');
}

/* أزرار التبديل صوتي / كتابي تحت صورة التوب */
const lvTopRow = (type, uid) => new ActionRowBuilder().addComponents(
  new ButtonBuilder().setCustomId(`lvtop:v:${uid}`).setLabel(':ic-mic: الصوتي').setStyle(type === 'v' ? ButtonStyle.Primary : ButtonStyle.Secondary),
  new ButtonBuilder().setCustomId(`lvtop:t:${uid}`).setLabel(':ic-chat: الكتابي').setStyle(type === 't' ? ButtonStyle.Primary : ButtonStyle.Secondary));
/* تشغيل !rank / !top: الصلاحيات من !cmd ثم روم الاستخدام ثم الرسم — يستخدمها أمر الكتابة وأمر السلاش (/levels rank) */
async function lvRun(msg, key, L0 = lvCfg(get(msg.guild.id))) {
  const o = L0.cmd[key];
  if (!o.on) return;
  if (CMD && !(await CMD.gate(msg, key))) return; // صلاحيات/منع/انتظار من !cmd
  if (o.ch && msg.channelId !== o.ch && !msg.member.permissions.has(P.Administrator)) {
    const w = await msg.reply({ content: `:ic-warn: استخدم هذا الأمر في <#${o.ch}>`, allowedMentions: { repliedUser: false } }).catch(() => null);
    setTimeout(() => { w?.delete().catch(() => {}); msg.delete().catch(() => {}); }, 5000).unref?.();
    return;
  }
  return void (await lvCommand(msg, key === 'rank' ? '!rank' : '!top', L0));
}
async function lvCommand(msg, cmd, L0) {
  try {
    if (cmd === '!rank') {
      const png = await enqueue(() => renderRank(msg.member, L0));
      return void await msg.reply({ files: [new AttachmentBuilder(png, { name: imgName('rank', png) })], components: [CS.openRow()], allowedMentions: { repliedUser: false } });
    }
    const png = await enqueue(() => renderTop(msg.guild, 't', msg.author.id, L0));
    return void await msg.reply({ files: [new AttachmentBuilder(png, { name: 'top.png' })], components: [lvTopRow('t', msg.author.id)], allowedMentions: { repliedUser: false } });
  } catch (e) { log('lvl-card', e.message); return lvCommandText(msg, cmd, L0); }   // لو فشل الرسم يرجع للنص القديم
}
async function lvCommandText(msg, cmd, L0) {
  const gid = msg.guild.id, all = lvDb[gid] || {};
  if (cmd === '!rank') {
    const u = lvUser(gid, msg.author.id), t = lvInfo(u.t), v = lvInfo(u.v);
    const rk = (f) => 1 + Object.values(all).filter((x) => x[f] > u[f]).length;
    const bar = (i) => { const n = Math.round((i.cur / i.need) * 12); return '▰'.repeat(n) + '▱'.repeat(12 - n); };
    return void msg.reply({ allowedMentions: { repliedUser: false }, components: [new ContainerBuilder().setAccentColor(0xe8642c).addTextDisplayComponents(new TextDisplayBuilder().setContent(
      `## :ic-star: لفل ${msg.member.displayName}\n:ic-chat: **الكتابي:** لفل ${t.level} • #${rk('t')}\n${bar(t)} ${t.cur}/${t.need} XP\n:ic-mic: **الصوتي:** لفل ${v.level} • #${rk('v')}\n${bar(v)} ${v.cur}/${v.need} XP`))], flags: MessageFlags.IsComponentsV2 });
  }
  const top = (f) => Object.entries(all).filter(([, x]) => x[f] > 0).sort((a, b) => b[1][f] - a[1][f]).slice(0, 10).map(([id, x], i) => `**${i + 1}.** <@${id}> — لفل ${lvInfo(x[f]).level} (${x[f]} XP)`).join('\n') || 'لا أحد بعد';
  return void msg.reply({ allowedMentions: { parse: [], repliedUser: false }, components: [new ContainerBuilder().setAccentColor(0xe8642c).addTextDisplayComponents(new TextDisplayBuilder().setContent(`## :ic-trophy: المتصدرين\n### :ic-chat: كتابي\n${top('t')}\n### :ic-mic: صوتي\n${top('v')}`))], flags: MessageFlags.IsComponentsV2 });
}
/* XP صوتي: فحص خفيف كل دقيقة للمتواجدين بالرومات الصوتية (بدون سماعة مكتومة/وحدهم) */
setInterval(() => {
  try {
    for (const g of client.guilds.cache.values()) {
      const c = db[g.id]; if (!c) continue; const L0 = lvCfg(get(g.id));
      if (!L0.voice.on || !L0.voiceXp) continue;
      for (const ch of g.channels.cache.values()) {
        if (!ch.isVoiceBased?.()) continue;
        const ms = ch.members.filter((m) => !m.user.bot);
        if (ch.id === g.afkChannelId) continue;
        const active = ms.filter((m) => !m.voice.selfMute && !m.voice.selfDeaf && !m.voice.serverMute && !m.voice.serverDeaf);
        if (active.size < 2) continue; // لازم اثنين فاعلين على الأقل (حساب ثاني مكتوم ما ينحسب)
        for (const m of active.values()) lvGain(m, 'voice', L0.voiceXp, ch).catch(() => {});
      }
    }
  } catch (e) { log('lvl-voice', e.message); }
}, 60000).unref?.();

/* ── لوحات اللفل ── */
const lvBack = () => new ButtonBuilder().setCustomId('w:lv:home').setLabel(':ic-left: رجوع').setStyle(ButtonStyle.Secondary);
/* لوحات اللفل: V2 احترافي (نفس ستايل !admin) */
const LV_CLR = { home: 0xe8642c, text: 0xf0dcd4, voice: 0xc4826f };
function lvBox({ color = LV_CLR.home, title, note, lines = [], rows = [] }) {
  const box = new ContainerBuilder().setAccentColor(color).addTextDisplayComponents(pT(`## ${title}`));
  if (note) box.addTextDisplayComponents(pT(note));
  box.addSeparatorComponents(pSep()).addTextDisplayComponents(pT(lines.join('\n').slice(0, 3200)));
  for (const r of rows) box.addActionRowComponents(r);
  box.addSeparatorComponents(pSep(false)).addTextDisplayComponents(pT(`-# ${PANEL_VER}`));
  return { components: [box], flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } };
}
const lvOn = (b) => (b ? ':ic-check: مفعّل' : ':ic-noentry: معطّل');
const lvFmtName = (o) => LV_FMT[o.fmt] || LV_FMT.image;
const lvBtn = (id, label, st = ButtonStyle.Secondary) => new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(st);
function lvHome(c, note = '') {
  const L0 = lvCfg(c), sec = (t, icon) => `${icon} **اللفل ${LV_T[t]}** — ${lvOn(L0[t].on)}\n-# الشكل: ${lvFmtName(L0[t])} • الروم: ${L0[t].ch ? `<#${L0[t].ch}>` : (t === 'text' ? 'نفس روم الكتابة' : 'روم النظام')} •  رتب: \`${L0.rw[t].length}\``.replaceAll('\n', '\n');
  return lvBox({
    title: ':ic-star: نظام اللفل', note,
    lines: [sec('text', ':ic-chat:'), sec('voice', ':ic-mic:'), '',
      `:ic-gear: **الخبرة XP** — \`${L0.xpMin}-${L0.xpMax}\` للرسالة كل \`${L0.cooldown}\` ثانية • صوتي \`${L0.voiceXp}\` بالدقيقة`,
      `:ic-medal: **وضع الرتب** — ${L0.rwMode === 'stack' ? 'تراكمي' : 'استبدال'} • :ic-noentry: **استثناءات** — رتب \`${L0.ex.roles.length}\` • شاتات \`${L0.ex.text.length}\` • فويس \`${L0.ex.voice.length}\``,
      `-# أوامر الأعضاء: \`${L0.cmd.rank.name}\` ${L0.cmd.rank.on ? '' : '(معطّل)'} • \`${L0.cmd.top.name}\` ${L0.cmd.top.on ? '' : '(معطّل)'} • \`!profile\` (بروفايل بزر تخصيص)`],
    rows: [row(lvBtn('w:lv:sec:text', ':ic-chat: الكتابي', ButtonStyle.Primary), lvBtn('w:lv:sec:voice', ':ic-mic: الصوتي', ButtonStyle.Primary), lvBtn('w:lv:xp', ':ic-gear: أرقام XP')),
      row(lvBtn('w:lv:rw:text', ':ic-medal: رتب الكتابي', ButtonStyle.Success), lvBtn('w:lv:rw:voice', ':ic-medal: رتب الصوتي', ButtonStyle.Success), lvBtn('w:lv:ex', ':ic-noentry: الاستثناءات', ButtonStyle.Danger), lvBtn('w:lv:cmd', ':ic-chart: rank / top'))],
  });
}
/* ── رتب اللفل ── */
function lvRw(c, t, note = '') {
  const L0 = lvCfg(c), list = L0.rw[t].slice().sort((a, b) => a.lv - b.lv), rows = [];
  if (list.length) rows.push(row(new StringSelectMenuBuilder().setCustomId(`w:lv:rwpick:${t}`).setPlaceholder('اختر رتبة لحذفها').addOptions(list.slice(0, 25).map((x) => ({ label: `لفل ${x.lv}`, description: 'اضغط لحذف هذي الرتبة', value: String(x.lv) })))));
  rows.push(row(lvBtn(`w:lv:rwadd:${t}`, ':ic-plus: إضافة رتبة للفل', ButtonStyle.Primary), lvBtn(`w:lv:rwmode:${t}`, L0.rwMode === 'stack' ? 'الوضع: تراكمي' : 'الوضع: استبدال'), lvBack()));
  return lvBox({
    color: LV_CLR[t], title: `:ic-medal: رتب اللفل ${LV_T[t]}`, note,
    lines: [list.length ? list.slice(0, 25).map((x) => `لفل \`${x.lv}\` ➜ <@&${x.role}>`).join('\n') : '*لا رتب بعد — اضغط «إضافة رتبة للفل»*', '',
      `**الوضع:** ${L0.rwMode === 'stack' ? 'تراكمي (يحتفظ بكل الرتب القديمة)' : 'استبدال (يبقى له أعلى رتبة فقط)'}`, '-# لازم رتبة البوت أعلى من رتب المكافآت.'], rows,
  });
}
/* ── أوامر rank / top ── */
function lvCmd(c, note = '') {
  const C = lvCfg(c).cmd, L = (k, t) => `**${t}** — \`${C[k].name}\`\n-# ${lvOn(C[k].on)} • الروم: ${C[k].ch ? `<#${C[k].ch}>` : 'أي روم'}`;
  return lvBox({
    title: ':ic-chart: أوامر الرانك والتوب', note, lines: [L('rank', 'أمر الرانك'), L('top', 'أمر التوب'), '', '-# الروم المخصص: الأعضاء يستخدمون الأمر فيه فقط (الأدمن يتخطى).'],
    rows: [row(new ChannelSelectMenuBuilder().setCustomId('w:lv:cch:rank').setPlaceholder('روم أمر الرانك').setMinValues(0).setMaxValues(1).setChannelTypes(txtTypes)),
      row(new ChannelSelectMenuBuilder().setCustomId('w:lv:cch:top').setPlaceholder('روم أمر التوب').setMinValues(0).setMaxValues(1).setChannelTypes(txtTypes)),
      row(lvBtn('w:lv:ctog:rank', C.rank.on ? 'الرانك: تعطيل' : 'الرانك: تفعيل', C.rank.on ? ButtonStyle.Danger : ButtonStyle.Success), lvBtn('w:lv:ctog:top', C.top.on ? 'التوب: تعطيل' : 'التوب: تفعيل', C.top.on ? ButtonStyle.Danger : ButtonStyle.Success),
        lvBtn('w:lv:cname:rank', ':ic-pencil: اسم الرانك', ButtonStyle.Primary), lvBtn('w:lv:cname:top', ':ic-pencil: اسم التوب', ButtonStyle.Primary), lvBack())],
  });
}
/* ── الاستثناءات ── */
function lvEx(c, note = '') {
  const e = lvCfg(c).ex, m = (a, f) => (a.length ? a.map(f).join(' ') : '*لا شي*');
  return lvBox({
    color: 0xe74c3c, title: ':ic-noentry: الاستثناءات (بدون XP)', note,
    lines: [`**الرتب:** ${m(e.roles, (x) => `<@&${x}>`)}`, `**شاتات كتابية:** ${m(e.text, (x) => `<#${x}>`)}`, `**رومات صوتية:** ${m(e.voice, (x) => `<#${x}>`)}`, '', '-# الاختيار الجديد يستبدل القديم، واختيار فاضي يمسح الكل.'],
    rows: [row(new RoleSelectMenuBuilder().setCustomId('w:lv:exr').setPlaceholder('رتب ما تأخذ XP').setMinValues(0).setMaxValues(25)),
      row(new ChannelSelectMenuBuilder().setCustomId('w:lv:ext').setPlaceholder('شاتات ما تعطي XP').setMinValues(0).setMaxValues(25).setChannelTypes([ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.GuildForum, ChannelType.GuildCategory])),
      row(new ChannelSelectMenuBuilder().setCustomId('w:lv:exv').setPlaceholder('فويسات ما تعطي XP').setMinValues(0).setMaxValues(25).setChannelTypes([ChannelType.GuildVoice, ChannelType.GuildStageVoice, ChannelType.GuildCategory])),
      row(lvBack())],
  });
}
/* ── قسم (كتابي / صوتي) ── */
function lvSec(c, t, note = '') {
  const o = lvCfg(c)[t], img = (o.fmt || 'image') === 'image';
  return lvBox({
    color: LV_CLR[t], title: `${t === 'text' ? ':ic-chat:' : ':ic-mic:'} اللفل ${LV_T[t]}`, note,
    lines: [`**الحالة:** ${lvOn(o.on)}`, `**روم الإرسال:** ${o.ch ? `<#${o.ch}>` : (t === 'text' ? 'نفس الروم اللي كتب فيه' : 'روم النظام')}`, `**الإرسال بالخاص:** :ic-noentry: متوقف لحماية البوت`,
      `**الشكل:** ${lvFmtName(o)}`, '',
      img ? '-# الشكل «صورة ثابتة» جاهزة (المستوى القديم ➜ الجديد + صورة العضو) — الرسالة المخصصة تُستعمل فقط إذا غيّرت الشكل أو فشل رسم الصورة.'
        : `**الرسالة:**\n${trunc(o.msg, 500).split('\n').map((l) => '> ' + l).join('\n')}\n-# المتغيرات: ${LV_VARS}`],
    rows: [row(new ChannelSelectMenuBuilder().setCustomId(`w:lv:ch:${t}`).setPlaceholder('تعيين روم الإرسال').setChannelTypes(txtTypes)),
      row(toggleBtn(`w:lv:tog:${t}`, o.on), lvBtn(`w:lv:dm:${t}`, 'الخاص: متوقف').setDisabled(true),
        lvBtn(`w:lv:edit:${t}`, ':ic-pencil: تعيين الرسالة', ButtonStyle.Primary), lvBtn(`w:lv:auto:${t}`, 'روم تلقائي'), lvBack()),
      row(lvBtn(`w:lv:test:${t}`, ':ic-flask: تجربة الشكل', ButtonStyle.Success)),
      row(new StringSelectMenuBuilder().setCustomId(`w:lv:fmt:${t}`).setPlaceholder('شكل الرسالة').addOptions(Object.entries(LV_FMT).map(([value, label]) => ({ value, label, default: (o.fmt || 'image') === value }))))],
  });
}
const lvRolePick = (b, lv) => lvBox({ color: LV_CLR[b], title: `:ic-medal: رتبة لفل ${lv}`, lines: [`اختر الرتبة اللي تنعطى عند الوصول للفل **${lv}** (${LV_T[b]}):`],
  rows: [row(new RoleSelectMenuBuilder().setCustomId(`w:lv:rwrole:${b}:${lv}`).setPlaceholder('الرتبة')), row(lvBtn(`w:lv:rw:${b}`, ':ic-left: رجوع'))] });
/* ── لوحات الردود التلقائية ── */
const arBack = () => new ButtonBuilder().setCustomId('w:ar:home').setLabel(':ic-left: رجوع').setStyle(ButtonStyle.Secondary);
const AR_VARS = '`{mention}` `{user}` `{username}` `{server}` `{owner}` `{owner_name}` `{count}` `{channel}`';
function arHome(c, note = '') {
  lvCfg(c); const A = c.ar;
  const comps = [row(toggleBtn('w:ar:tog', A.enabled), new ButtonBuilder().setCustomId('w:ar:add').setLabel(':ic-plus: إضافة رد').setStyle(ButtonStyle.Primary))];
  if (A.list.length) comps.unshift(row(new StringSelectMenuBuilder().setCustomId('w:ar:pick').setPlaceholder('اختر رد لتعديله أو حذفه').addOptions(A.list.slice(0, 25).map((r, i) => ({ label: trunc(r.t, 90), description: trunc(r.r, 90).replace(/\n/g, ' '), value: String(i) })))));
  return { content: [note, '**:ic-chat: الردود التلقائية**', `**الحالة:** ${A.enabled ? ':ic-check: مفعّلة' : ':ic-noentry: معطّلة'} • **العدد:** ${A.list.length}/25`,
    A.list.map((r, i) => `**${i + 1}.** \`${trunc(r.t, 40)}\` ${r.m === 'contains' ? '(يحتوي)' : '(مطابقة كاملة)'} ← ${trunc(r.r, 50).replace(/\n/g, ' ')}`).join('\n') || 'لا ردود بعد',
    `**المتغيرات:** ${AR_VARS}`].filter(Boolean).join('\n').slice(0, 1950), components: comps };
}
function arItem(c, i, note = '') {
  const r = c.ar.list[i];
  return { content: [note, `**رد #${+i + 1}**`, `**الكلمة:** ${trunc(r.t, 200)}`, `**التطابق:** ${r.m === 'contains' ? 'يحتوي الكلمة' : 'مطابقة كاملة'}`, '**الرد:**', trunc(r.r, 700).split('\n').map((l) => '> ' + l).join('\n')].filter(Boolean).join('\n'),
    components: [row(new ButtonBuilder().setCustomId(`w:ar:edit:${i}`).setLabel(':ic-pencil: تعديل').setStyle(ButtonStyle.Primary), new ButtonBuilder().setCustomId(`w:ar:mode:${i}`).setLabel('تبديل نوع التطابق').setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId(`w:ar:del:${i}`).setLabel('حذف').setStyle(ButtonStyle.Danger), arBack())] };
}
const arModal = (id, title, r) => new ModalBuilder().setCustomId(id).setTitle(title).addComponents(
  row(new TextInputBuilder().setCustomId('t').setLabel('الكلمة / الجملة (مثال: السلام عليكم)').setStyle(TextInputStyle.Short).setMaxLength(100).setRequired(true).setValue(r?.t || '')),
  row(new TextInputBuilder().setCustomId('r').setLabel('رد البوت (يدعم المتغيرات)').setStyle(TextInputStyle.Paragraph).setMaxLength(1500).setRequired(true).setValue(r?.r || '')),
  row(new TextInputBuilder().setCustomId('m').setLabel('التطابق: 1 = كامل ، 2 = يحتوي الكلمة').setStyle(TextInputStyle.Short).setMaxLength(1).setRequired(false).setValue(r?.m === 'contains' ? '2' : '1')));
async function handleLA(i, c, kind, a, b, x5) {
  const L0 = lvCfg(c);
  if (kind === 'modal') {
    if (a === 'lvmsg') { L0[b].msg = i.fields.getTextInputValue('v'); save(); return void (await i.update(lvSec(c, b, ':ic-check: تم حفظ الرسالة.'))); }
    if (a === 'lvxp') {
      const n = (id, mn, mx, d) => { const v = parseInt(i.fields.getTextInputValue(id), 10); return Number.isFinite(v) ? clamp(v, mn, mx) : d; };
      L0.xpMin = n('min', 1, 500, L0.xpMin); L0.xpMax = Math.max(L0.xpMin, n('max', 1, 500, L0.xpMax)); L0.cooldown = n('cd', 5, 3600, L0.cooldown); L0.voiceXp = n('vx', 0, 500, L0.voiceXp);
      save(); return void (await i.update(lvHome(c, ':ic-check: تم الحفظ.')));
    }
    if (a === 'lvcmd') {
      const nm = i.fields.getTextInputValue('n').trim().toLowerCase(), other = b === 'rank' ? 'top' : 'rank';
      if (!/^\S{2,20}$/.test(nm) || ['!welcome', '!stats', '!serverstats', '!admin'].includes(nm) || nm === L0.cmd[other].name) return void (await i.update(lvCmd(c, ':ic-warn: اسم غير صالح (بدون مسافات، 2-20 حرف، وما يتكرر).')));
      L0.cmd[b].name = nm; save(); return void (await i.update(lvCmd(c, ':ic-check: تم تغيير الاسم.')));
    }
    if (a === 'lvrw') {
      const lv = parseInt(i.fields.getTextInputValue('lv'), 10);
      if (!Number.isFinite(lv) || lv < 1 || lv > 500) return void (await i.update(lvRw(c, b, ':ic-warn: اللفل لازم رقم من 1 إلى 500.')));
      return void (await i.update(lvRolePick(b, lv)));
    }
    if (a === 'aradd' || a === 'aredit') {
      const t = i.fields.getTextInputValue('t').trim(), r = i.fields.getTextInputValue('r'), m = i.fields.getTextInputValue('m').trim() === '2' ? 'contains' : 'exact';
      if (a === 'aradd') { if (c.ar.list.length >= 25) return void (await i.update(arHome(c, ':ic-warn: وصلت الحد (25).'))); c.ar.list.push({ t, r, m }); save(); return void (await i.update(arHome(c, ':ic-check: تمت الإضافة.'))); }
      c.ar.list[b] = { t, r, m }; save(); return void (await i.update(arItem(c, b, ':ic-check: تم التعديل.')));
    }
    return;
  }
  if (kind === 'lv') {
    if (a === 'home') return void (await i.update(lvHome(c)));
    if (a === 'cmd') return void (await i.update(lvCmd(c)));
    if (a === 'ctog') { L0.cmd[b].on = !L0.cmd[b].on; save(); return void (await i.update(lvCmd(c))); }
    if (a === 'cch') { L0.cmd[b].ch = i.values[0] || null; save(); return void (await i.update(lvCmd(c))); }
    if (a === 'cname') return void i.showModal(new ModalBuilder().setCustomId(`w:modal:lvcmd:${b}`).setTitle('اسم الأمر').addComponents(row(
      new TextInputBuilder().setCustomId('n').setLabel('الاسم (مثال: !لفل)').setStyle(TextInputStyle.Short).setMaxLength(20).setRequired(true).setValue(L0.cmd[b].name))));
    if (a === 'rw') return void (await i.update(lvRw(c, b)));
    if (a === 'rwmode') { L0.rwMode = L0.rwMode === 'stack' ? 'replace' : 'stack'; save(); return void (await i.update(lvRw(c, b))); }
    if (a === 'rwadd') return void i.showModal(new ModalBuilder().setCustomId(`w:modal:lvrw:${b}`).setTitle('رتبة لفل').addComponents(numField('lv', 'رقم اللفل (1-500)', 5)));
    if (a === 'rwrole') {
      const lv = parseInt(x5, 10), rid = i.values[0], r = i.guild.roles.cache.get(rid), me = i.guild.members.me;
      if (!r || r.managed || r.id === i.guild.id) return void (await i.update(lvRw(c, b, ':ic-warn: هذي الرتبة ما تنفع.')));
      if (!me || r.position >= me.roles.highest.position) return void (await i.update(lvRw(c, b, ':ic-warn: رتبة البوت لازم تكون أعلى من هذي الرتبة.')));
      L0.rw[b] = L0.rw[b].filter((x) => x.lv !== lv); L0.rw[b].push({ lv, role: rid }); save();
      return void (await i.update(lvRw(c, b, ':ic-check: تمت الإضافة.')));
    }
    if (a === 'rwpick') { L0.rw[b] = L0.rw[b].filter((x) => String(x.lv) !== i.values[0]); save(); return void (await i.update(lvRw(c, b, ':ic-check: تم الحذف.'))); }
    if (a === 'ex') return void (await i.update(lvEx(c)));
    if (a === 'exr') { L0.ex.roles = [...i.values]; save(); return void (await i.update(lvEx(c))); }
    if (a === 'ext') { L0.ex.text = [...i.values]; save(); return void (await i.update(lvEx(c))); }
    if (a === 'exv') { L0.ex.voice = [...i.values]; save(); return void (await i.update(lvEx(c))); }
    if (a === 'sec') return void (await i.update(lvSec(c, b)));
    if (a === 'tog') { L0[b].on = !L0[b].on; save(); return void (await i.update(lvSec(c, b))); }
    if (a === 'dm') { L0[b].dm = !L0[b].dm; save(); return void (await i.update(lvSec(c, b))); }
    if (a === 'test') {
      const o = L0[b], m = i.member, lvl = 4 + 1, xp = [0, 1, 2, 3, 4].reduce((t, n) => t + lvNeed(n), 0);
      const pl = await lvBuild(m, b, o, 4, lvl, xp);
      return void (await i.reply({ ...pl, flags: (pl.flags || 0) | EPHEMERAL, allowedMentions: { parse: [] } }));
    }
    if (a === 'fmt') { if (LV_FMT[i.values[0]]) L0[b].fmt = i.values[0]; save(); return void (await i.update(lvSec(c, b, ':ic-check: تم تغيير الشكل.'))); }
    if (a === 'auto') { L0[b].ch = null; save(); return void (await i.update(lvSec(c, b))); }
    if (a === 'ch') { L0[b].ch = i.values[0]; save(); return void (await i.update(lvSec(c, b))); }
    if (a === 'edit') return void i.showModal(new ModalBuilder().setCustomId(`w:modal:lvmsg:${b}`).setTitle(`رسالة اللفل ${LV_T[b]}`).addComponents(row(
      new TextInputBuilder().setCustomId('v').setLabel('الرسالة (المتغيرات: old_level new_level mention server...)').setStyle(TextInputStyle.Paragraph).setValue(L0[b].msg.slice(0, 1500)).setMaxLength(1500).setRequired(true))));
    if (a === 'xp') return void i.showModal(new ModalBuilder().setCustomId('w:modal:lvxp').setTitle('أرقام XP').addComponents(
      numField('min', 'أقل XP للرسالة', L0.xpMin), numField('max', 'أكثر XP للرسالة', L0.xpMax), numField('cd', 'الانتظار بين الرسائل (ثانية)', L0.cooldown), numField('vx', 'XP صوتي بالدقيقة', L0.voiceXp)));
    return;
  }
  /* ar */
  if (a === 'home') return void (await i.update(arHome(c)));
  if (a === 'tog') { c.ar.enabled = !c.ar.enabled; save(); return void (await i.update(arHome(c))); }
  if (a === 'add') return void i.showModal(arModal('w:modal:aradd', 'إضافة رد تلقائي'));
  if (a === 'pick') return void (await i.update(arItem(c, i.values[0])));
  if (!c.ar.list[b] && a !== 'x') return void (await i.update(arHome(c, ':ic-warn: الرد غير موجود.')));
  if (a === 'edit') return void i.showModal(arModal(`w:modal:aredit:${b}`, 'تعديل الرد', c.ar.list[b]));
  if (a === 'mode') { const r = c.ar.list[b]; r.m = r.m === 'contains' ? 'exact' : 'contains'; save(); return void (await i.update(arItem(c, b))); }
  if (a === 'del') { c.ar.list.splice(+b, 1); save(); return void (await i.update(arHome(c, ':ic-check: تم الحذف.'))); }
}
EXTRA_PANELS.level = lvHome;
EXTRA_PANELS.ar = arHome;

/* ── أقسام اللوحة ── */
const CATS = {
  cat_welcome: [':ic-wave: الترحيب والمغادرة', ['toggle', 'channels', 'mode', 'order', 'type', 'message', 'vars', 'bg', 'avatar', 'name', 'showname', 'dm', 'role', 'leave', 'test'],
    'الأساسيات • المحتوى • التصميم • الخاص والرتب والمغادرة • المعاينة'],
  cat_protect: [':ic-shield: الحماية', ['prot', 'automod', 'protect', 'age'], 'حماية السيرفر • AutoMod • هجمات الدخول • عمر الحسابات'],
  cat_logs: [':ic-clipboard: اللوقات والإحصاءات', ['logs', 'stats'], 'تجهيز اللوقات • إحصاءات السيرفر'],
};
function catPanel(key, note = '', guild = null) {
  const [title, keys, sub] = CATS[key];
  const c = guild ? get(guild.id) : null;
  return studioPanel({
    title, intro: sub, note, menuId: 'w:menu', ph: 'اختر ما تريد تعديله...', stat: `الخيارات المتوفرة | \`${keys.length}\``,
    lines: c ? catLines(key, c, guild) : null, options: keys.map((k) => MENU.find((m) => m[0] === k)),
    alerts: guild ? problems(guild, c) : null,
  });
}
const MAIN_MENU = [
  ['cat_welcome', ':ic-wave: الترحيب والمغادرة', 'القنوات • الرسالة • الصورة • الخاص • الرتب • المغادرة'],
  ['cat_protect', ':ic-shield: الحماية', 'حماية السيرفر • AutoMod • هجمات الدخول • عمر الحسابات'],
  ['cat_logs', ':ic-clipboard: اللوقات والإحصاءات', 'تجهيز اللوقات وإحصاءات السيرفر'],
  ['level', ':ic-star: نظام اللفل', 'كتابي وصوتي • رسائل • رتب • استثناءات • البروفايل'],
  ['ar', ':ic-chat: الردود التلقائية', 'كلمة ← رد البوت'],
  ['rr', ':ic-tag: رتب التفاعلات', 'أزرار • قائمة منسدلة • رياكشن ← رتب'],
  ['xr', ':ic-sparkles: الرياكشن التلقائي', 'إيموجيات تلقائية على رسائل روم معيّن'],
  ['colors', ':ic-palette: رتب الألوان', 'قوالب جاهزة • ألوان مخصصة • صورة • قائمة اختيار'],
  ['cmds', ':ic-keyboard: الأوامر', 'عرض وتخصيص أوامر البوت (نفس !cmd)'],
];

/* ═════════════ لوحات V2 الجديدة: !admin (كل اللوحة) • !welcome (الترحيب فقط) ═════════════ */
const PANEL_VER = `Kfo sys • v${require('../package.json').version}`; // يتبع version في package.json تلقائياً
const pT = (t) => new TextDisplayBuilder().setContent(t);
const pSep = (div = true) => new SeparatorBuilder().setDivider(div).setSpacing(SeparatorSpacingSize.Small);
function studioPanel({ title, intro, stat, menuId, ph, options, alerts, lines, note, image }) {
  const box = new ContainerBuilder().setAccentColor(0xe8642c);
  if (note) box.addTextDisplayComponents(pT(note)).addSeparatorComponents(pSep(false));
  box.addTextDisplayComponents(pT(`## ${title}`))
    .addSeparatorComponents(pSep())
    .addTextDisplayComponents(pT(`${intro}\n-# ${stat}`));
  if (lines?.length) box.addSeparatorComponents(pSep(false)).addTextDisplayComponents(pT(lines.join('\n')));
  if (alerts?.length) box.addTextDisplayComponents(pT(`:ic-warn: **تنبيهات**\n${alerts.join('\n').slice(0, 900)}`));
  if (image) box.addSeparatorComponents(pSep(false)).addMediaGalleryComponents(new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL(image)));
  box.addActionRowComponents(row(new StringSelectMenuBuilder().setCustomId(menuId).setPlaceholder(ph)
    .addOptions(options.map(([value, label, description]) => ({ value, label, description })))))
    .addSeparatorComponents(pSep(false))
    .addTextDisplayComponents(pT(`-# ${PANEL_VER}`));
  return { components: [box], flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } };
}
/* ── ملخص الحالة (يظهر بأعلى اللوحات): ✅ شغّال • ⛔ مطفي ── */
const stOn = (b) => (b ? ':ic-check:' : ':ic-noentry:');
const logsCount = (c) => ({ on: Object.keys(allLogTypes()).filter((k) => c.logs.on[k] && c.logs.ch[k]).length, total: Object.keys(allLogTypes()).length });
function catLines(key, c, g) {
  if (key === 'cat_welcome') return [
    `${stOn(c.enabled)} **الترحيب** — ${c.enabled ? 'مفعّل' : 'معطّل'} • ${L.mode[c.mode]}`,
    `:ic-hash: **القناة** — ${chMention(c.textChannel)}`,
    `${stOn(c.leaveOn)} **المغادرة** — ${c.leaveOn ? 'مفعّلة' : 'معطّلة'} • :ic-mail: **الخاص** — متوقف لحماية البوت`,
  ];
  if (key === 'cat_protect') {
    const pr = PROT?.status(g);
    return [
      `${stOn(pr?.enabled)} **حماية السيرفر** — ${pr?.enabled ? `مفعّلة (${pr.on}/${pr.total} حماية)` : 'معطّلة'}`,
      `${stOn(c.mod.enabled)} **AutoMod** — ${c.mod.enabled ? 'مفعّل' : 'معطّل'}`,
      `${stOn(c.protect.enabled)} **هجمات الدخول** — ${c.protect.enabled ? 'مفعّلة' : 'معطّلة'} • ${stOn(c.age.enabled)} **عمر الحسابات** — ${c.age.enabled ? 'مفعّل' : 'معطّل'}`,
    ];
  }
  if (key === 'cat_logs') { const n = logsCount(c); return [`${stOn(n.on > 0)} **اللوقات** — \`${n.on}/${n.total}\` مفعّلة${n.on ? '' : ' (اضغط «تجهيز»)'}`]; }
  return null;
}
function dashLines(g, c) {
  const pr = PROT?.status(g), lv = lvCfg(c), n = logsCount(c);
  return [
    `${stOn(c.enabled)} **الترحيب** — ${c.enabled ? 'مفعّل' : 'معطّل'}`,
    `${stOn(pr?.enabled)} **حماية السيرفر** — ${pr?.enabled ? `مفعّلة (${pr.on}/${pr.total})` : 'معطّلة'}`,
    `${stOn(c.mod.enabled)} **AutoMod** — ${c.mod.enabled ? 'مفعّل' : 'معطّل'} • ${stOn(c.protect.enabled)} **الدخول** — ${c.protect.enabled ? 'مفعّلة' : 'معطّلة'} • ${stOn(c.age.enabled)} **العمر** — ${c.age.enabled ? 'مفعّل' : 'معطّل'}`,
    `${stOn(n.on > 0)} **اللوقات** — \`${n.on}/${n.total}\``,
    `${stOn(lv.text.on || lv.voice.on)} **اللفل** — كتابي ${lv.text.on ? 'شغّال' : 'مطفي'} • صوتي ${lv.voice.on ? 'شغّال' : 'مطفي'}`,
    `${stOn(c.ar.enabled)} **الردود التلقائية** — ${c.ar.enabled ? `\`${c.ar.list.length}\` رد` : 'معطّلة'}`,
    ...(RX ? (() => { const x = RX.status(c); return [
      `${stOn(x.rr.on && x.rr.pub > 0)} **رتب التفاعلات** — ${x.rr.on ? `\`${x.rr.pub}\` لوحة منشورة` : 'معطّلة'}`,
      `${stOn(x.xr.on && x.xr.rules > 0)} **الرياكشن التلقائي** — ${x.xr.on ? `\`${x.xr.rules}\` روم` : 'معطّل'}`,
    ]; })() : []),
    ...(CMD?.punishAdmins ? (() => { const x = CMD.punishAdmins.status(g.id); return [`${stOn(x.on)} **مسؤولو العقوبات** — ${x.on ? `\`${x.groups}\` مجموعة مسؤولين` : 'معطّل'}`]; })() : []),
    ...(SSTATS ? (() => { const x = SSTATS.status(g.id); return [`${stOn(x.on)} **إحصائيات السيرفر** — ${x.on ? `\`${x.n}\` روم` : 'معطّلة'}`]; })() : []),
    ...(PLG ? (() => { const x = PLG.status(g.id); return [`${stOn(x.on && x.chans > 0)} **أرشفة العقوبات** — ${x.on ? `\`${x.chans}\` قناة` : 'معطّل'}`]; })() : []),
    ...(RC ? (() => { const x = RC.status(c); return [`${stOn(x.on && x.colors > 0)} **رتب الألوان** — ${x.on ? `\`${x.colors}\` لون${x.pub ? '' : ' (الرسالة غير مُرسلة)'}` : 'معطّلة'}`]; })() : []),
  ];
}
const ADMIN_MENU = {
  ar: [
    ['general', ':ic-gear: الإعدادات العامة', 'بيرفكس • لغة • اسم/صورة/بانر البوت (لهذا السيرفر) • فويس • حذف البيانات'],
    ['cat_protect', ':ic-shield: الحماية', 'حماية السيرفر • AutoMod • هجمات الدخول • عمر الحسابات'],
    ['rolelock', ':ic-lock: الرتب المحمية', 'رتب ما يعطيها ولا يسحبها إلا المصرّح لهم'],
    ['plog', ':ic-archive: أرشفة العقوبات', 'قناة لكل عقوبة • إمبد أو رسالة • صور اختيارية'],
    ['padm', ':ic-shield: مسؤولو العقوبات', 'من يقدر يفك العقوبات: رتب/أشخاص لكل نوع أو عام • الباقي ممنوع'],
    ['cat_welcome', ':ic-wave: الترحيب والمغادرة', 'القنوات • الرسالة • الصورة • الخاص • الرتب • المغادرة'],
    ['level', ':ic-star: نظام اللفل', 'كتابي وصوتي • رسائل • رتب • استثناءات'],
    ['ar', ':ic-chat: الردود التلقائية', 'كلمة ← رد البوت'],
    ['rr', ':ic-tag: رتب التفاعلات', 'أزرار • قائمة منسدلة • رياكشن ← رتب'],
    ['xr', ':ic-sparkles: الرياكشن التلقائي', 'إيموجيات تلقائية على رسائل روم معيّن'],
    ['colors', ':ic-palette: رتب الألوان', 'قوالب جاهزة • ألوان مخصصة • صورة • قائمة اختيار'],
    ['cat_logs', ':ic-clipboard: اللوقات والإحصاءات', 'تجهيز اللوقات وإحصاءات السيرفر'],
    ['sstats', ':ic-chart: إحصائيات السيرفر', 'رومات مخفية للإدارة تعرض أعداد السيرفر'],
    ['cmds', ':ic-keyboard: الأوامر', 'عرض وتخصيص أوامر البوت (نفس !cmd)'],
  ],
  en: [
    ['general', ':ic-gear: General Settings', 'Prefix • language • bot name/avatar/banner (this server) • voice • data reset'],
    ['cat_protect', ':ic-shield: Protection', 'Server protection • AutoMod • raid • account age'],
    ['rolelock', ':ic-lock: Protected Roles', 'Roles only authorized members can give/remove'],
    ['plog', ':ic-archive: Punishment Archive', 'Channel per punishment • embed or text • last messages (no images)'],
    ['padm', ':ic-shield: Punishment Managers', 'Who can lift punishments: roles/users per type or general • everyone else is blocked'],
    ['cat_welcome', ':ic-wave: Welcome & Leave', 'Channels • message • image • DM • roles • leave'],
    ['level', ':ic-star: Levels', 'Text & voice • messages • rewards • exceptions'],
    ['ar', ':ic-chat: Auto Replies', 'Keyword → bot reply'],
    ['rr', ':ic-tag: Reaction Roles', 'Buttons • dropdown • reactions → roles'],
    ['xr', ':ic-sparkles: Auto React', 'Automatic emojis on a channel\'s messages'],
    ['colors', ':ic-palette: Color Roles', 'Templates • custom colors • image • picker'],
    ['cat_logs', ':ic-clipboard: Logs & Stats', 'Set up logs and server stats'],
    ['sstats', ':ic-chart: Server Stats', 'Hidden admin channels showing server counts'],
    ['cmds', ':ic-keyboard: Commands', 'View and customize bot commands (same as !cmd)'],
  ],
};
/* أزرار الوصول السريع بأعلى !admin (نفس معرّفات قائمة التحكم: تفتح نفس القسم) */
const ADMIN_QUICK = [
  ['general', ':ic-gear:', 'الإعدادات', 'Settings'], ['cat_protect', ':ic-shield:', 'الحماية', 'Protection'], ['cat_welcome', ':ic-wave:', 'الترحيب', 'Welcome'],
  ['level', ':ic-star:', 'اللفل', 'Levels'], ['cmds', ':ic-keyboard:', 'الأوامر', 'Commands'],
];
/* !admin: لوحة V2 احترافية (عنوان • حالة الأنظمة • وصول سريع بالأزرار • قائمة كل الأنظمة • رقم التحديث) */
function adminPanel(guild) {
  const en = GS.langOf(guild.id) === 'en';
  const total = (CMD?.count?.() || 0) + 8; // أوامر !cmd + (!admin !welcome !stats !automod !cmd !reply !protection !colors)
  let status = [];
  try { status = dashLines(guild, get(guild.id)); } catch (e) { log('admin-dash', e.message); } // أي خطأ بحالة نظام ما يعطّل اللوحة
  const box = new ContainerBuilder().setAccentColor(0xe8642c)
    .addSectionComponents(new SectionBuilder()
      .addTextDisplayComponents(pT(en ? '# System Control Panel\nSelect the system you want to manage.' : '# لوحة التحكم السستم\nاختر النظام الذي تريد إدارته.'),
        pT(en ? `-# Available commands | \`${total}\`` : `-# عدد الأوامر المتاحة | \`${total}\``))
      .setThumbnailAccessory(new ThumbnailBuilder().setURL(client.user.displayAvatarURL({ extension: 'png', size: 256 }))))
    .addSeparatorComponents(pSep());
  if (status.length) box.addTextDisplayComponents(pT(`-# ${en ? 'System status' : 'حالة الأنظمة'}\n${status.join('\n')}`)).addSeparatorComponents(pSep(false));
  box.addTextDisplayComponents(pT(`-# ${en ? 'Quick access' : 'وصول سريع'}`))
    .addActionRowComponents(row(...ADMIN_QUICK.map(([k, ic, ar, e]) => new ButtonBuilder().setCustomId(`w:aq:${k}`).setLabel(`${ic} ${en ? e : ar}`).setStyle(ButtonStyle.Secondary))))
    .addActionRowComponents(row(new StringSelectMenuBuilder().setCustomId('w:amenu').setPlaceholder(en ? 'Select a system...' : 'اختر النظام...')
      .addOptions(ADMIN_MENU[en ? 'en' : 'ar'].map(([value, label, description]) => ({ value, label, description })))))
    .addSeparatorComponents(pSep())
    .addTextDisplayComponents(pT(`-# ${PANEL_VER}`));
  return { components: [box], flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } };
}
/* معاينة صورة الترحيب الحالية داخل لوحة !welcome: نفس الرسم الحقيقي (خلفية + أفتار + اسم) بصورة الشخص اللي فتح اللوحة */
async function welcomePreviewFile(guild, user) {
  const c = get(guild.id);
  const needImg = c.mode !== 'text';
  if (!needImg) return null;
  try {
    const buf = await timeout(enqueue(() => render(c, guild.id, user || client.user, 1000)), 2200); // أقل من 3 ثواني (مهلة التفاعل)
    return new AttachmentBuilder(buf, { name: 'welcome-preview.png' });
  } catch (e) { log('welcome-preview', e.message); return null; }
}
async function welcomePanel(guild, user) {
  const [, keys, sub] = CATS.cat_welcome, c = get(guild.id);
  const file = await welcomePreviewFile(guild, user);
  const lines = catLines('cat_welcome', c, guild);
  if (!file) lines.push(c.mode === 'text' ? ':ic-image: **الصورة** — الترحيب «كلام فقط» (ما في صورة)' : ':ic-warn: **الصورة** — تعذّرت المعاينة الآن');
  const p = studioPanel({
    title: ':ic-wave: إعدادات الترحيب', intro: sub,
    stat: `الخيارات المتوفرة | \`${keys.length}\``, menuId: 'w:menu', ph: 'اختر ما تريد تعديله...', options: keys.map((k) => MENU.find((m) => m[0] === k)),
    lines, alerts: problems(guild, c), image: file ? 'attachment://welcome-preview.png' : null,
  });
  if (file) { p.files = [file]; p.attachments = []; } // attachments:[] يستبدل المعاينة القديمة بدل ما تتراكم
  return p;
}


process.on('unhandledRejection', (e) => log('unhandledRejection', e?.message || e));
/* أي خطأ قاتل → نحفظ البيانات ونطلع، والمشغّل (index.js) يشغّل البوت من جديد */
process.on('uncaughtException', (e) => { log('uncaughtException', e?.stack || e); die(exitCodeFor(e)); });
client.on('error', (e) => log('client', e.message));
const TRUST = require('./modules/trust')({ DATA_DIR, log });
const SLASH = require('./commands/slash')({ client, log, DATA_DIR }); // أوامر السلاش: كل الملفات تسجّل أوامرها هنا
CMD = require('./commands/cmd')({ client, DATA_DIR, log, get, save, lvCfg, trust: TRUST, icon: iconReact, profile: PF, ach: ACH, stats: statsCommand, panels: { automod: amHome, reply: arHome, admin: (g) => adminPanel(g), welcome: (g, u) => welcomePanel(g, u), prot: (g) => PROT?.home(g) }, lang: (gid) => GS.langOf(gid), slash: SLASH, lvRun,
  lv: { db: lvDb, save: lvSave, info: lvInfo, need: lvNeed, user: lvUser, rewards: lvApplyRewards } });
PROT = require('./modules/protection')({
  client, DATA_DIR, log, slash: SLASH, trust: TRUST, get, save, sendLog, card, ts, uline, who, avatarURL, iconURL, row, EPHEMERAL,
  setupLogs, registerLogs: (types) => Object.assign(EXTRA_LOG_TYPES, types), allLogTypes, setupBusy,
  doAction, dhashes, ham, fetchBuf, enqueue, isOverloaded, loadImage, silentLeaves,
  isStashedStaff: (gid, uid) => !!PG?.has(gid, uid),
});
PG = require('./modules/presenceguard')({ client, DATA_DIR, log, trust: TRUST, slash: SLASH, sendLog, card, who, avatarURL, langOf: (gid) => GS.langOf(gid), get });
require('./modules/keeppunish')({ client, DATA_DIR, log });
require('./modules/jaillock')({ client, DATA_DIR, log, sendLog, card, who, avatarURL, langOf: (gid) => GS.langOf(gid) });
RX = require('./modules/reactions')({ client, log, get, save, raw: (gid) => db[gid] });
RC = require('./modules/colors')({ client, log, raw: (gid) => db[gid], save, DATA_DIR, fetchBuf, enqueue });
RL = require('./modules/rolelock')({ client, log, trust: TRUST, DATA_DIR, slash: SLASH, langOf: (gid) => GS.langOf(gid) }); // الرتب المحمية (!col / !mcol)
SSTATS = require('./modules/serverstats')({ client, log, get, save, trust: TRUST, langOf: (gid) => GS.langOf(gid) });
PLG = require('./modules/punishlog')({ client, log, trust: TRUST, DATA_DIR, langOf: (gid) => GS.langOf(gid) });   // توثيق العقوبات (!admin ← توثيق العقوبات)

/* حذف بيانات سيرفر كامل (الإعدادات العامة ← حذف بيانات السيرفر • لصاحب السيرفر فقط) — بيانات البوت فقط، ما يلمس رتب/رومات ديسكورد */
async function purgeGuild(gid) {
  const en = GS.langOf(gid) === 'en', L = (a, e) => (en ? e : a), out = [];
  if (db[gid]) { delete db[gid]; save(); }
  out.push(L('إعدادات السيرفر (ترحيب • لوقات • ردود • تفاعلات • ألوان)', 'Server settings (welcome • logs • replies • reactions • colors)'));
  if (lvDb[gid]) { delete lvDb[gid]; lvSave(); }
  if (stats[gid]) { delete stats[gid]; saveStats(); }
  try { ACT.purge(gid); } catch (e) { log('purge-activity', e.message); }
  out.push(L('اللفل والإحصاءات', 'Levels and stats'));
  try { fs.rmSync(bgPath(gid), { force: true }); bgCache.delete(gid); } catch (e) { log('purge-bg', e.message); }
  for (const [name, fn] of [['colors', () => RC?.purge?.(gid)], ['protection', () => PROT?.purge?.(gid)], ['rolelock', () => RL?.purge?.(gid)], ['punishlog', () => PLG?.purge?.(gid)], ['punishadmins', () => CMD?.punishAdmins?.purge?.(gid)], ['cmd', () => CMD?.purge?.(gid)], ['presence', () => PG?.purge?.(gid)], ['trust', () => TRUST.purge(gid)]]) {
    try { fn(); } catch (e) { log('purge-' + name, e.message); }
  }
  out.push(L('حماية السيرفر • الرتب المحمية • الموثوقون', 'Server protection • Protected roles • Trusted list'), L('إعدادات الأوامر • العقوبات • السجن • الأدوات', 'Command settings • Moderation • Prison • Tools'));
  GS.purge(gid);
  out.push(L('الإعدادات العامة (بيرفكس / لغة / فويس)', 'General settings (prefix / language / voice)'));
  return out;
}
GSD.trust = TRUST; GSD.purge = purgeGuild; GSD.ver = () => PANEL_VER;
INPLACE.setRoots({ 'w:amenu': (g) => adminPanel(g), 'w:menu': (g, u) => welcomePanel(g, u), ...Object.fromEntries(ADMIN_QUICK.map(([k]) => [`w:aq:${k}`, (g) => adminPanel(g)])) }); // لوحات قديمة بعد إعادة التشغيل تنضم تلقائياً
/* منظّف الذاكرة الدوري: يحذف المدخلات المنتهية من الخرائط اللي ما كان لها تنظيف (تمنع تضخم الرام مع الوقت) */
setInterval(() => {
  const now = Date.now();
  for (const [k, t] of roleThrottle) if (now - t > 60000) roleThrottle.delete(k);
  for (const [k, t] of logThrottle) if (now - t > 30000) logThrottle.delete(k);
  for (const [k, a] of joins) if (!a.length || now - a[a.length - 1] > 10000) joins.delete(k);
  for (const [k, st] of raids) if (now - Math.max(st.until || 0, st.joins.at(-1)?.t || 0) > 600000) raids.delete(k);
  if (steps.size > 300) for (const k of steps.keys()) { steps.delete(k); if (steps.size <= 150) break; }
}, 60000).unref();
require('./modules/janitor')({ client, DATA_DIR, log, purge: purgeGuild }); // تنظيف ملفات القرص وبيانات السيرفرات المغادَرة
/* أوامر السلاش للوحات الرئيسية (بقية الأوامر والألواح تسجّلها ملفاتها) */
SLASH.panel('welcome', 'لوحة الترحيب والإعدادات (للمشرفين)', (msg) => openMainPanel(msg, '!welcome'));
SLASH.panel('admin', 'لوحة الأدمن الكاملة (لصاحب السيرفر والموثوقين)', (msg) => openMainPanel(msg, '!admin'));
SLASH.panel('colors', 'لوحة رتب الألوان (للمشرفين)', (msg) => openColors(msg));
/* حفظ البيانات: مزامنة مع PostgreSQL + حفظ أخير عند إيقاف/إعادة نشر Railway */
const flushStore = PGS.urlOf() ? PGS.startSync(DATA_DIR, log) : null;
let stopping = false;
/* 42 = Presence Intent غير مفعّل: المشغّل يعيد التشغيل بدونه */
function exitCodeFor(e) { return !process.env.NO_PRESENCE && /disallowed intent/i.test(String(e?.message || e)) ? 42 : 1; }
function die(code) {
  if (stopping) return; stopping = true;
  setTimeout(() => process.exit(code), 8000);
  setTimeout(async () => { try { if (flushStore) await flushStore(); } finally { process.exit(code); } }, 1500);
}
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => {
  if (stopping) return; stopping = true;
  setTimeout(() => process.exit(0), 9000).unref();
  setTimeout(async () => { if (flushStore) await flushStore(); process.exit(0); }, 1500); // مهلة حتى تنكتب الملفات المؤجلة
});
client.on(Events.Invalidated, () => { log('الجلسة انتهت (invalidated) — إعادة تشغيل'); die(1); });
let downSince = Date.now();
setInterval(() => {
  if (client.ws.status === 0) downSince = 0;
  else if (!downSince) downSince = Date.now();
  else if (Date.now() - downSince > 5 * 60000) { log('البوت مفصول عن ديسكورد أكثر من 5 دقائق — إعادة تشغيل'); die(1); }
}, 30000).unref();
const beat = () => { if (process.connected) process.send('hb', () => {}); };
beat(); setInterval(beat, 10000).unref();
client.login(process.env.TOKEN).catch((e) => { log('login', e?.message || e); die(exitCodeFor(e)); });
