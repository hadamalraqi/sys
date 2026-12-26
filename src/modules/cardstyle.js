'use strict';
/* ═════════════ تخصيص بطاقات !rank و !stats (cardstyle.js) ═════════════
 * تصميم واحد لكل عضو (يطبق بكل السيرفرات): خلفية (لون / تدريج / صورة) + لون الخطوط + لون الأرقام.
 * البيانات: data/cardstyle.json → { [uid]: { c1, c2, line, num, img, lum } } • الصور: data/cardbg/<uid>.jpg (1000×640 مضغوطة)
 */
const fs = require('fs');
const path = require('path');

module.exports = function initCardStyle(D) {
  const {
    DATA_DIR, log, createCanvas, loadImage, EPHEMERAL, preview,
    ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, ModalBuilder, TextInputBuilder, TextInputStyle, AttachmentBuilder,
  } = D;
  const FILE = path.join(DATA_DIR, 'cardstyle.json');
  const IMG_DIR = path.join(DATA_DIR, 'cardbg');
  fs.mkdirSync(IMG_DIR, { recursive: true });
  const MAX_IMG = 5 * 1024 * 1024;       // أقصى حجم للصورة المرفوعة: 5MB
  const MAX_PIXELS = 36e6;               // حماية الذاكرة (فك الترميز)
  const CW = 1000, CH = 640;             // مقاس الخلفية المحفوظة (يغطي بطاقة الرانك والستات)
  const DEF = { c1: '#000000', c2: '#141414', line: '#ffffff', num: '#ffffff' };
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

  /* ── ألوان ── */
  const hexOk = (s) => {
    s = String(s || '').trim().replace(/^#/, '');
    if (/^[0-9a-f]{3}$/i.test(s)) s = s.split('').map((c) => c + c).join('');
    return /^[0-9a-f]{6}$/i.test(s) ? '#' + s.toLowerCase() : null;
  };
  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const rgba = (h, a) => { const [r, g, b] = rgb(h); return `rgba(${r},${g},${b},${a})`; };
  const lum = (h) => { const [r, g, b] = rgb(h); return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255; };
  const mix = (a, b, t) => { const A = rgb(a), B = rgb(b); return '#' + A.map((v, i) => Math.round(v + (B[i] - v) * t).toString(16).padStart(2, '0')).join(''); };
  const on = (h) => (lum(h) > 0.6 ? '#000000' : '#ffffff'); // لون نص مقروء فوق لون معيّن

  /* ── التخزين ── */
  let db = {};
  try { db = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { db = {}; }
  // من كان على الألوان الافتراضية القديمة (البني) ينتقل للأسود والأبيض
  const OLD = { c1: '#2a1f1a', c2: '#43302a', line: '#c4826f' };
  for (const s of Object.values(db)) for (const k of Object.keys(OLD)) if (s[k] === OLD[k]) s[k] = DEF[k];
  let timer = null;
  const save = () => {
    if (timer) return;
    timer = setTimeout(() => {
      timer = null;
      fs.promises.writeFile(FILE + '.tmp', JSON.stringify(db)).then(() => fs.promises.rename(FILE + '.tmp', FILE)).catch((e) => log('cardstyle', e.message));
    }, 1000);
    timer.unref?.();
  };
  /* ── خلفيات المتجر (assets/shop/<id>.jpg) — تُشترى بالنقاط وتبقى دائمة، وتنطبق على !rank و!stats و!profile ── */
  const SHOP_DIR = path.join(__dirname, '..', '..', 'assets', 'shop');
  const SHOP = [
    { id: 'skulls', name: 'جماجم', price: 4000 }, { id: 'metal', name: 'معدن متصدّع', price: 4000 },
    { id: 'sakura', name: 'كرز أبيض', price: 4500 }, { id: 'press', name: 'صحف قديمة', price: 5000 },
    { id: 'carpet', name: 'سجادة عتيقة', price: 5500 }, { id: 'graffiti', name: 'جدار جرافيتي', price: 6000 },
    { id: 'knight', name: 'الفارس الحزين', price: 7000 }, { id: 'eclipse', name: 'كسوف', price: 8000 },
    { id: 'starry', name: 'ليلة دوّامة', price: 9000 }, { id: 'moon', name: 'قمر وحقل أحمر', price: 10000 },
  ];
  const SHOP_BY = Object.fromEntries(SHOP.map((b) => [b.id, b]));
  const shopCache = new Map();
  async function loadShop(id) {
    if (!SHOP_BY[id]) return null;
    const hit = shopCache.get(id); if (hit) return hit;
    try {
      const img = await loadImage(fs.readFileSync(path.join(SHOP_DIR, id + '.jpg')));
      const sm = createCanvas(16, 16), sc = sm.getContext('2d'); sc.drawImage(img, 0, 0, 16, 16);
      const px = sc.getImageData(0, 0, 16, 16).data; let t = 0;
      for (let i = 0; i < px.length; i += 4) t += (0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2]) / 255;
      const r = { img, lum: t / 256 }; shopCache.set(id, r); return r;
    } catch (e) { log('cardstyle-shop', e.message); return null; }
  }
  const imgFile = (uid) => path.join(IMG_DIR, `${uid}.jpg`);
  const styleOf = (uid) => ({ ...DEF, img: false, shop: null, lum: 0.4, ...(db[uid] || {}) });
  const put = (uid, s) => { db[uid] = { c1: s.c1, c2: s.c2, line: s.line, num: s.num, img: !!s.img, shop: s.shop || null, lum: s.lum }; save(); };
  const dropImg = (uid) => { try { fs.unlinkSync(imgFile(uid)); } catch {} imgCache.delete(uid); };

  /* ── كاش صغير للصور المفكوكة (حتى ما تثقل الذاكرة) ── */
  const imgCache = new Map();
  async function loadBg(uid) {
    let st; try { st = fs.statSync(imgFile(uid)); } catch { return null; }
    const hit = imgCache.get(uid);
    if (hit && hit.m === st.mtimeMs) { imgCache.delete(uid); imgCache.set(uid, hit); return hit.img; }
    try {
      const img = await loadImage(fs.readFileSync(imgFile(uid)));
      imgCache.set(uid, { m: st.mtimeMs, img });
      while (imgCache.size > 12) imgCache.delete(imgCache.keys().next().value);
      return img;
    } catch { return null; }
  }

  /* ── الثيم الجاهز للرسم ── */
  async function themeFrom(uid, s) {
    let image = null, il = s.lum;
    if (s.shop) { const sh = await loadShop(s.shop); if (sh) { image = sh.img; il = sh.lum; } }
    if (!image && s.img) image = await loadBg(uid);
    const type = image ? 'img' : 'color';
    const l = image ? il : (lum(s.c1) + lum(s.c2)) / 2;
    // تعتيم تلقائي خفيف: يزيد شوي كلما كانت الخلفية أفتح (صورة: 14%–40% • ألوان: 0%–30%)
    const dim = image ? clamp(0.14 + 0.26 * l, 0.14, 0.4) : clamp(l * 0.32, 0, 0.3);
    return { bg: { type, c1: s.c1, c2: s.c2, image }, line: s.line, num: s.num, dim, bgLum: clamp(l * (1 - dim), 0, 1) };
  }
  async function theme(uid) { return db[uid] ? themeFrom(uid, styleOf(uid)) : null; }

  /* ── رسم الخلفية (تستدعيها lvBg) ── */
  function drawBg(x, w, h, th) {
    const b = th.bg;
    if (b.type === 'img' && b.image) {
      const k = Math.max(w / b.image.width, h / b.image.height), dw = b.image.width * k, dh = b.image.height * k;
      x.drawImage(b.image, (w - dw) / 2, (h - dh) / 2, dw, dh);
    } else {
      const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, b.c1); g.addColorStop(1, b.c2);
      x.fillStyle = g; x.fillRect(0, 0, w, h);
    }
    if (th.dim > 0) { x.fillStyle = `rgba(0,0,0,${th.dim.toFixed(3)})`; x.fillRect(0, 0, w, h); }
  }

  /* ── معالجة الصورة المرفوعة: تغطية 1000×640 + JPEG مضغوط ── */
  async function saveImage(uid, buf) {
    if (buf.length > MAX_IMG) throw new Error('too-big');
    let img; try { img = await loadImage(buf); } catch { throw new Error('type'); }
    if (!img.width || !img.height || img.width * img.height > MAX_PIXELS) throw new Error('type');
    const cv = createCanvas(CW, CH), c = cv.getContext('2d');
    const k = Math.max(CW / img.width, CH / img.height), dw = img.width * k, dh = img.height * k;
    c.drawImage(img, (CW - dw) / 2, (CH - dh) / 2, dw, dh);
    const jpg = await cv.encode('jpeg', 80);
    fs.writeFileSync(imgFile(uid), jpg); imgCache.delete(uid);
    const sm = createCanvas(16, 16), sc = sm.getContext('2d'); sc.drawImage(cv, 0, 0, 16, 16);
    const px = sc.getImageData(0, 0, 16, 16).data; let t = 0;
    for (let i = 0; i < px.length; i += 4) t += (0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2]) / 255;
    const s = styleOf(uid); s.img = true; s.shop = null; s.lum = t / 256; put(uid, s);
  }
  async function fetchLimited(url, max) {
    const u = new URL(url);
    if (!/^https?:$/.test(u.protocol) || /^(localhost|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|0\.|\[?::1)/i.test(u.hostname)) throw new Error('bad-url');
    const ac = new AbortController(), tm = setTimeout(() => ac.abort(), 12000);
    try {
      const r = await fetch(url, { signal: ac.signal });
      if (!r.ok) throw new Error('fetch ' + r.status);
      if (Number(r.headers.get('content-length') || 0) > max) throw new Error('too-big');
      const parts = []; let n = 0;
      for await (const c of r.body) { n += c.length; if (n > max) { ac.abort(); throw new Error('too-big'); } parts.push(c); }
      return Buffer.concat(parts);
    } finally { clearTimeout(tm); }
  }

  /* ── الواجهة ── */
  const PRESETS = [
    ['🔴', 'أحمر', '#e5484d'], ['🟠', 'برتقالي', '#f5832a'], ['🟡', 'أصفر', '#f4c430'], ['🟢', 'أخضر', '#3fb871'], ['🔵', 'أزرق', '#3b82f6'],
    ['🟣', 'بنفسجي', '#8b5cf6'], ['🟤', 'بني', '#8b5e3c'], ['⚫', 'أسود', '#0f0f12'], ['⚪', 'أبيض', '#f5f5f5'], ['💖', 'وردي', '#ec6aa6'],
    ['🌊', 'سماوي', '#38bdf8'], ['🧊', 'تركوازي', '#14b8a6'], ['🥇', 'ذهبي', '#e8c47a'], ['🔘', 'رمادي', '#6b7280'], ['🍇', 'عنابي', '#7c1d3f'], ['🌙', 'كحلي', '#1e2a4a'],
  ];
  const TARGETS = { c1: 'خلفية (فوق)', c2: 'خلفية (تحت)', line: 'الخطوط', num: 'الأرقام' };
  const waiting = new Set();
  const openRow = () => new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('pf:open').setLabel(':ic-palette: تخصيص').setStyle(ButtonStyle.Secondary));

  async function panel(i, t, note = '') {
    const uid = i.user.id, s = styleOf(uid), th = await themeFrom(uid, s);
    const member = i.member?.displayName ? i.member : await i.guild.members.fetch(uid);
    const buf = await preview(member, th), name = buf[0] === 0xff ? 'preview.jpg' : 'preview.png';
    const warn = Math.abs(lum(s.num) - th.bgLum) < 0.22 ? '\n:ic-warn: لون الأرقام قريب من الخلفية وممكن ما يبين، جرّب لون أفتح/أغمق.' : '';
    const opts = PRESETS.map(([e, n, h]) => ({ label: `${e} ${n}`, value: h }));
    opts.push({ label: '🎨 لون مخصص (HEX)', value: 'custom' });
    if (t === 'c2') opts.push({ label: '↩️ نفس لون فوق (لون واحد)', value: 'same' });
    const bgNow = s.img ? 'صورة' : s.c1 === s.c2 ? `لون واحد ${s.c1}` : `تدريج ${s.c1} ← ${s.c2}`;
    return {
      content: `:ic-palette: **تخصيص بطاقتك** (رانك + ستات • يطبق بكل السيرفرات)\nالخلفية: ${bgNow} • الخطوط: ${s.line} • الأرقام: ${s.num}\nتعدّل الحين: **${TARGETS[t]}**${note ? '\n' + note : ''}${warn}`,
      files: [new AttachmentBuilder(buf, { name })], attachments: [],
      components: [
        new ActionRowBuilder().addComponents(...Object.entries(TARGETS).map(([k, l]) => new ButtonBuilder().setCustomId(`cs:t:${k}`).setLabel(l).setStyle(k === t ? ButtonStyle.Primary : ButtonStyle.Secondary))),
        new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId(`cs:p:${t}`).setPlaceholder(`اختر لون ${TARGETS[t]}`).addOptions(opts)),
        new ActionRowBuilder().addComponents(
          new ButtonBuilder().setCustomId(`cs:img:${t}`).setLabel(':ic-image: صورة خلفية').setStyle(ButtonStyle.Secondary),
          new ButtonBuilder().setCustomId(`cs:noimg:${t}`).setLabel('حذف الصورة').setStyle(ButtonStyle.Secondary).setDisabled(!s.img),
          new ButtonBuilder().setCustomId(`cs:reset:${t}`).setLabel('إعادة ضبط').setStyle(ButtonStyle.Danger)),
      ],
    };
  }
  function apply(uid, t, v) {
    const s = styleOf(uid);
    if (t === 'c1' || t === 'c2') {
      if (s.img || s.shop) { dropImg(uid); s.img = false; s.shop = null; }
      if (t === 'c1') { const solid = s.c1 === s.c2; s.c1 = v; if (solid) s.c2 = v; } else s.c2 = v;
    } else s[t] = v;
    put(uid, s);
  }
  const errText = (e) => (e.message === 'too-big' ? ':ic-cross: الصورة أكبر من 5MB.' : e.message === 'type' ? ':ic-cross: الملف مو صورة صالحة.' : ':ic-cross: ما قدرت أحمّل الصورة، جرّب ملف ثاني.');

  async function askImage(i, t) {
    const uid = i.user.id;
    if (waiting.has(uid)) return void i.reply({ content: ':ic-warn: عندك طلب صورة شغّال، أرسل الصورة أو انتظر دقيقة.', flags: EPHEMERAL });
    await i.update({ content: ':ic-image: أرسل الصورة الحين بهذا الروم (ملف أو رابط) خلال دقيقة.\nالحد الأقصى 5MB • اكتب `الغاء` للإلغاء.', files: [], attachments: [], components: [] });
    waiting.add(uid);
    let m = null;
    try {
      const ch = i.channel || await i.client.channels.fetch(i.channelId);
      const col = await ch.awaitMessages({ filter: (x) => x.author.id === uid && (x.attachments.size > 0 || /https?:\/\/\S+/i.test(x.content) || /^(الغاء|إلغاء|cancel)$/i.test(x.content.trim())), max: 1, time: 60000, errors: ['time'] });
      m = col.first();
    } catch { m = null; } finally { waiting.delete(uid); }
    if (!m) return void (await i.editReply(await panel(i, t, ':ic-warn: انتهى الوقت، ما وصلتني صورة.')));
    if (/^(الغاء|إلغاء|cancel)$/i.test(m.content.trim())) { m.delete().catch(() => {}); return void (await i.editReply(await panel(i, t, 'تم الإلغاء.'))); }
    let note;
    try {
      const at = m.attachments.find((a) => a.contentType?.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp)$/i.test(a.name || ''));
      if (at && at.size > MAX_IMG) throw new Error('too-big');
      const url = at?.url || (/https?:\/\/\S+/i.exec(m.content) || [])[0];
      if (!url) throw new Error('type');
      await saveImage(uid, await fetchLimited(url, MAX_IMG));
      note = ':ic-check: تم تعيين الصورة (انضغطت وانقصّت لمقاس البطاقة تلقائياً).';
    } catch (e) { log('cardstyle-img', e.message); note = errText(e); }
    m.delete().catch(() => {});
    return void (await i.editReply(await panel(i, t, note)));
  }

  async function handle(i) {
    if (!i.guild) return;
    const [, kind, a] = i.customId.split(':'), uid = i.user.id;
    if (i.isButton()) {
      if (kind === 'open') { await i.deferReply({ flags: EPHEMERAL }); return void (await i.editReply(await panel(i, 'c1'))); }
      if (kind === 'img') return askImage(i, a || 'c1');
      await i.deferUpdate();
      if (kind === 'noimg') { const s = styleOf(uid); dropImg(uid); s.img = false; put(uid, s); }
      else if (kind === 'reset') { dropImg(uid); delete db[uid]; save(); }
      return void (await i.editReply(await panel(i, TARGETS[a] ? a : 'c1', kind === 'reset' ? 'تمت إعادة الضبط للتصميم الأساسي.' : '')));
    }
    if (i.isStringSelectMenu() && kind === 'p' && TARGETS[a]) {
      const v = i.values[0];
      if (v === 'custom') {
        return void (await i.showModal(new ModalBuilder().setCustomId(`cs:hex:${a}`).setTitle(`لون ${TARGETS[a]}`).addComponents(
          new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('hex').setLabel('كود اللون HEX (مثال: #ff8800)').setStyle(TextInputStyle.Short).setMinLength(3).setMaxLength(7).setRequired(true)))));
      }
      await i.deferUpdate();
      const hv = v === 'same' ? styleOf(uid).c1 : hexOk(v);
      if (hv) { if (v === 'same') apply(uid, 'c2', hv); else apply(uid, a, hv); }
      return void (await i.editReply(await panel(i, a)));
    }
    if (i.isModalSubmit() && kind === 'hex' && TARGETS[a]) {
      const hv = hexOk(i.fields.getTextInputValue('hex'));
      if (!hv) return void (await i.reply({ content: ':ic-warn: كود غير صحيح. مثال: `#ff8800` أو `f80`', flags: EPHEMERAL }));
      apply(uid, a, hv);
      if (i.isFromMessage()) { await i.deferUpdate(); return void (await i.editReply(await panel(i, a))); }
      await i.deferReply({ flags: EPHEMERAL }); return void (await i.editReply(await panel(i, a)));
    }
  }

  const setShop = (uid, id) => { if (!SHOP_BY[id]) return false; const s = styleOf(uid); dropImg(uid); s.img = false; s.shop = id; put(uid, s); return true; }; // تطبيق خلفية من المتجر
  const clearBg = (uid) => { const s = styleOf(uid); dropImg(uid); s.img = false; s.shop = null; put(uid, s); };                                            // رجوع للألوان (يحذف صورة الجهاز/المتجر)
  const reset = (uid) => { dropImg(uid); delete db[uid]; save(); }; // إعادة ضبط تصميم العضو بالكامل
  // الأدوات المشتركة تُستخدم من profile.js (نفس ألوان/تدريج/خطوط بطاقات !rank و !stats)
  return { theme, drawBg, handle, openRow, rgba, mix, on, hexOk, themeFrom, styleOf, saveImage, apply, dropImg, put, reset, PRESETS, TARGETS, SHOP, SHOP_BY, setShop, clearBg, waiting, fetchLimited, MAX_IMG, errText, lum };
};
