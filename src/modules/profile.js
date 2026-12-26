'use strict';
/* ═════════════ بروفايل العضو !profile (profile.js) ═════════════
 * بطاقة طولية 700×1000: بنر + صورة بالوسط + الاسم + حالة الزواج + لفل كتابي وصوتي.
 * التخصيص (زر 🎨 تخصيص تحت البطاقة ← لوحة مخفية للعضو نفسه فيها معاينة حية):
 *  - الخلفية (لون • تدريج • صورة) + لون الخطوط + لون الأرقام  ← نفس تصميم !rank و!stats (مشترك من cardstyle.js)
 *  - صورة البروفايل + البنر: يرفعها العضو (ملف/رابط) أو يرجّعها «افتراضي ديسكورد» (أفتار/بنر حسابه الأصلي)
 * البيانات: data/profile/<uid>.a.jpg (الصورة 512×512) و <uid>.b.jpg (البنر 1200×470) — بدون ملف json
 */
const fs = require('fs');
const path = require('path');

module.exports = function initProfile(D) {
  const {
    DATA_DIR, log, client, createCanvas, loadImage, EPHEMERAL, CS, LVC, LVF, LVSC,
    lvBg, lvFit, lvNum, lvInfo, lvUser, lvAll, lvAvatar, fetchBuf, enqueue, marryOf, ach,
    ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, ModalBuilder, TextInputBuilder, TextInputStyle, AttachmentBuilder,
  } = D;
  const DIR = path.join(DATA_DIR, 'profile');
  fs.mkdirSync(DIR, { recursive: true });
  const W = 700, H = 1130;
  const SIZE = { a: [512, 512], b: [1200, 470] };      // مقاس الصورة المحفوظة: a = صورة البروفايل • b = البنر
  const WHAT = { av: 'صورة البروفايل', bn: 'البنر', img: 'صورة الخلفية' };
  const { PRESETS, TARGETS } = CS;

  /* ── ملفات الصورة/البنر المخصصة ── */
  const file = (uid, k) => path.join(DIR, `${uid}.${k}.jpg`);
  const has = (uid, k) => { try { return fs.statSync(file(uid, k)).isFile(); } catch { return false; } };
  const cache = new Map();                              // كاش صغير للصور المفكوكة (حتى ما تثقل الذاكرة)
  async function loadCustom(uid, k) {
    let st; try { st = fs.statSync(file(uid, k)); } catch { return null; }
    const key = uid + k, hit = cache.get(key);
    if (hit && hit.m === st.mtimeMs) { cache.delete(key); cache.set(key, hit); return hit.img; }
    try {
      const img = await loadImage(fs.readFileSync(file(uid, k)));
      cache.set(key, { m: st.mtimeMs, img });
      while (cache.size > 16) cache.delete(cache.keys().next().value);
      return img;
    } catch { return null; }
  }
  const drop = (uid, k) => { try { fs.unlinkSync(file(uid, k)); } catch {} cache.delete(uid + k); };
  async function saveCustom(uid, k, buf) {
    if (buf.length > CS.MAX_IMG) throw new Error('too-big');
    let img; try { img = await loadImage(buf); } catch { throw new Error('type'); }
    if (!img.width || !img.height || img.width * img.height > 36e6) throw new Error('type');
    const [w, h] = SIZE[k], cv = createCanvas(w, h), c = cv.getContext('2d');
    c.fillStyle = '#000000'; c.fillRect(0, 0, w, h);
    const r = Math.max(w / img.width, h / img.height), dw = img.width * r, dh = img.height * r;
    c.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh);
    fs.writeFileSync(file(uid, k), await cv.encode('jpeg', k === 'a' ? 88 : 82));
    cache.delete(uid + k);
  }

  /* ── أفتار/بنر ديسكورد الأصلي ── */
  const loadUrl = async (url) => { try { return await loadImage(await fetchBuf(url, 4500)); } catch { return null; } };
  const bnCache = new Map();                            // uid → { t, url } (بنر الحساب يحتاج طلب API، فنخزّنه 10 دقائق)
  async function discordBanner(user) {
    const hit = bnCache.get(user.id);
    let url;
    if (hit && Date.now() - hit.t < 600000) url = hit.url;
    else {
      url = null;
      try { url = (await user.fetch(true)).bannerURL({ extension: 'png', size: 1024, forceStatic: true }) || null; } catch {}
      bnCache.set(user.id, { t: Date.now(), url });
      if (bnCache.size > 500) bnCache.delete(bnCache.keys().next().value);
    }
    return url ? loadUrl(url) : null;
  }

  /* ── رسم البطاقة ── */
  function cover(x, img, px, py, pw, ph) {
    const k = Math.max(pw / img.width, ph / img.height), dw = img.width * k, dh = img.height * k;
    x.drawImage(img, px + (pw - dw) / 2, py + (ph - dh) / 2, dw, dh);
  }
  function heart(x, cx, cy, s, col) {
    x.fillStyle = col; x.beginPath(); x.moveTo(cx, cy + s);
    x.bezierCurveTo(cx - s * 1.8, cy - s * 0.2, cx - s * 0.7, cy - s * 1.4, cx, cy - s * 0.5);
    x.bezierCurveTo(cx + s * 0.7, cy - s * 1.4, cx + s * 1.8, cy - s * 0.2, cx, cy + s); x.fill();
  }

  async function render(member, thOv) {
    const uid = member.id, gid = member.guild.id, user = member.user;
    const th = thOv !== undefined ? thOv : await CS.theme(uid);   // thOv: معاينة اللوحة
    const all = lvAll(gid), u = lvUser(gid, uid);
    const line = th ? th.line : LVC.voice;

    // الصور (مخصصة ← وإلا الأصلية من ديسكورد)
    const [avC, bnC] = await Promise.all([loadCustom(uid, 'a'), loadCustom(uid, 'b')]);
    const av = avC || (await loadUrl(member.displayAvatarURL({ extension: 'png', size: 512, forceStatic: true })));
    const bn = bnC || (await discordBanner(user));

    // الزواج
    const mar = marryOf(gid, uid);
    let pAv = null, pName = '';
    if (mar) {
      const pm = member.guild.members.cache.get(mar.p) || await member.guild.members.fetch(mar.p).catch(() => null);
      const pu = pm?.user || await client.users.fetch(mar.p).catch(() => null);
      pName = pm?.displayName || pu?.globalName || pu?.username || 'عضو غادر';
      pAv = pu ? await loadUrl((pm || pu).displayAvatarURL({ extension: 'png', size: 128, forceStatic: true })) : null;
    }

    const st = member.presence?.status;
    const dot = { online: '#5fcf80', idle: '#f0b232', dnd: '#f23f43', offline: '#80848e' }[st && st !== 'invisible' ? st : 'online'] || '#5fcf80';
    const frameBg = th ? '#000000' : '#0a0a0a';
    let cv, x;
    if (th) { cv = createCanvas(W * LVSC, H * LVSC); x = cv.getContext('2d'); x.scale(LVSC, LVSC); lvBg(x, W, H, th); }
    else ({ cv, x } = require('./kfobg').frame(W, H, LVSC));

    // الإطار العام
    x.beginPath(); x.roundRect(17, 17, 666, H - 34, 30); x.fillStyle = th ? 'rgba(0,0,0,.58)' : '#0a0a0a'; x.fill();
    x.strokeStyle = th ? CS.rgba(th.line, 0.7) : '#333333'; x.lineWidth = 2; x.stroke();

    // البنر (مقصوص بزوايا الإطار العلوية)
    x.save();
    x.beginPath(); x.roundRect(17, 17, 666, 600, 30); x.clip();
    x.beginPath(); x.rect(17, 17, 666, 262); x.clip();
    if (bn) cover(x, bn, 17, 17, 666, 262);
    else {
      const g = x.createLinearGradient(17, 17, 683, 279);
      g.addColorStop(0, th ? CS.mix(line, '#000000', 0.55) : LVC.bg2); g.addColorStop(1, line);
      x.fillStyle = g; x.fillRect(17, 17, 666, 262);
      x.fillStyle = 'rgba(255,255,255,.07)';
      x.beginPath(); x.arc(600, 60, 120, 0, Math.PI * 2); x.fill();
      x.beginPath(); x.arc(90, 240, 85, 0, Math.PI * 2); x.fill();
    }
    x.fillStyle = 'rgba(0,0,0,.16)'; x.fillRect(17, 17, 666, 262);
    x.restore();

    // الصورة بالوسط
    const cx = W / 2, cy = 279, r = 96;
    x.beginPath(); x.arc(cx, cy, r + 15, 0, Math.PI * 2); x.fillStyle = frameBg; x.fill();
    x.beginPath(); x.arc(cx, cy, r + 7, 0, Math.PI * 2); x.fillStyle = line; x.fill();
    lvAvatar(x, av, cx, cy, r, member.displayName, 0);
    x.beginPath(); x.arc(cx + 68, cy + 68, 17, 0, Math.PI * 2); x.fillStyle = dot; x.fill(); x.lineWidth = 5; x.strokeStyle = frameBg; x.stroke();

    // الاسم + اليوزر
    x.textBaseline = 'middle'; x.textAlign = 'center'; x.direction = 'rtl'; x.fillStyle = LVC.white;
    lvFit(x, member.displayName, `800 52px ${LVF.ar}`, 600); x.fillText(member.displayName, cx, 432);
    x.direction = 'ltr'; x.fillStyle = LVC.gray; x.font = `700 23px ${LVF.num}`; x.fillText('@' + user.username, cx, 476);

    const box = (py, ph) => {
      x.beginPath(); x.roundRect(40, py, 620, ph, 24); x.fillStyle = th ? 'rgba(0,0,0,.5)' : '#0e0e0e'; x.fill();
      x.strokeStyle = th ? CS.rgba(th.line, 0.5) : '#333333'; x.lineWidth = 2; x.stroke();
    };

    // الزواج
    const my = 498;
    box(my, 160);
    x.beginPath(); x.roundRect(626, my + 18, 6, 26, 3); x.fillStyle = line; x.fill();
    x.textAlign = 'right'; x.direction = 'rtl'; x.fillStyle = LVC.white; x.font = `800 24px ${LVF.ar}`; x.fillText('الحالة الاجتماعية', 614, my + 31);
    x.textAlign = 'center';
    if (mar) {
      const ay = my + 88;
      for (const [im, ax] of [[av, 268], [pAv, 432]]) {
        x.beginPath(); x.arc(ax, ay, 38, 0, Math.PI * 2); x.fillStyle = line; x.fill();
        lvAvatar(x, im, ax, ay, 34, '؟', 1);
      }
      heart(x, cx, ay, 20, '#ffffff');
      const days = Math.max(0, Math.floor((Date.now() - mar.t) / 864e5));
      const txt = `متزوج من ${pName}  •  ${days < 1 ? 'تزوجوا اليوم' : `منذ ${lvNum(days)} يوم`}`;
      x.direction = 'rtl'; x.fillStyle = LVC.white; lvFit(x, txt, `800 22px ${LVF.ar}`, 560); x.fillText(txt, cx, my + 138);
    } else {
      x.direction = 'rtl'; x.fillStyle = LVC.white; x.font = `800 38px ${LVF.ar}`; x.fillText('أعزب', cx, my + 90);
      x.fillStyle = LVC.dim; x.font = `700 20px ${LVF.arM}`; x.fillText('لم يرتبط بعد', cx, my + 130);
    }

    // اللفل: كتابي + صوتي
    [['t', 'الكتابي', th ? CS.mix(th.line, '#ffffff', 0.35) : LVC.text, 668], ['v', 'الصوتي', line, 808]].forEach(([k, label, col, py]) => {
      const inf = lvInfo(u[k]), rk = 1 + Object.values(all).filter((o) => o[k] > u[k]).length;
      box(py, 132);
      x.beginPath(); x.roundRect(64, py + 20, 110, 36, 18); x.fillStyle = col; x.fill();
      x.fillStyle = th ? CS.on(col) : LVC.dark; x.textAlign = 'center'; x.direction = 'rtl'; x.font = `800 19px ${LVF.ar}`; x.fillText(label, 119, py + 39);
      x.textAlign = 'left'; x.direction = 'ltr'; x.fillStyle = '#b0b0b0'; x.font = `700 18px ${LVF.num}`; x.fillText(`${lvNum(inf.cur)} / ${lvNum(inf.need)} XP`, 190, py + 38);
      x.textAlign = 'right'; x.direction = 'rtl'; x.fillStyle = LVC.gray; x.font = `700 15px ${LVF.arM}`;
      x.fillText('المستوى', 636, py + 24); x.fillText('الترتيب', 536, py + 24);
      x.direction = 'ltr'; x.font = `700 34px ${LVF.num}`;
      x.fillStyle = th ? th.num : LVC.white; x.fillText(String(inf.level), 636, py + 54);
      x.fillStyle = th ? th.num : col; x.fillText('#' + lvNum(rk), 536, py + 54);
      const by = py + 82;
      x.beginPath(); x.roundRect(64, by, 572, 16, 8); x.fillStyle = th ? 'rgba(255,255,255,.14)' : LVC.track; x.fill();
      x.beginPath(); x.roundRect(64, by, Math.max(16, Math.round(572 * Math.min(1, inf.cur / inf.need))), 16, 8); x.fillStyle = col; x.fill();
      x.direction = 'rtl'; x.fillStyle = LVC.dim; x.font = `700 15px ${LVF.arM}`;
      x.fillText(`باقي ${lvNum(inf.need - inf.cur)} XP للمستوى التالي`, 636, py + 117);
    });

    // النقاط العالمية + الإنجازات (مشتركة لكل السيرفرات)
    if (ach) {
      const inf = ach.info(uid), py = 948, gold = '#ffffff';
      box(py, 132);
      x.beginPath(); x.roundRect(64, py + 20, 128, 36, 18); x.fillStyle = gold; x.fill();
      x.fillStyle = LVC.dark; x.textAlign = 'center'; x.direction = 'rtl'; x.font = `800 19px ${LVF.ar}`; x.fillText('النقاط العالمية', 128, py + 39);
      x.textAlign = 'right'; x.direction = 'rtl'; x.fillStyle = LVC.gray; x.font = `700 15px ${LVF.arM}`;
      x.fillText('النقاط', 636, py + 24); x.fillText('الترتيب العالمي', 520, py + 24); x.fillText('الإنجازات', 360, py + 24);
      x.direction = 'ltr'; x.font = `700 34px ${LVF.num}`; x.fillStyle = th ? th.num : gold;
      x.fillText(lvNum(inf.coins), 636, py + 54);
      x.fillStyle = th ? th.num : LVC.white; x.fillText(inf.rank ? '#' + lvNum(inf.rank) : '—', 520, py + 54);
      x.fillText(`${inf.done}/${inf.total}`, 360, py + 54);
      const by = py + 82;
      x.beginPath(); x.roundRect(64, by, 572, 16, 8); x.fillStyle = th ? 'rgba(255,255,255,.14)' : LVC.track; x.fill();
      x.beginPath(); x.roundRect(64, by, Math.max(16, Math.round(572 * Math.min(1, inf.done / inf.total))), 16, 8); x.fillStyle = gold; x.fill();
      x.direction = 'rtl'; x.fillStyle = LVC.dim; x.font = `700 15px ${LVF.arM}`; x.textAlign = 'right';
      x.fillText(inf.ready ? `عندك ${inf.ready} مكافأة جاهزة — اكتب !achievements لاستلامها` : 'اكتب !achievements لعرض إنجازاتك واستلام مكافآتك', 636, py + 117);
    }

    // الفوتر: تاريخ الدخول
    if (member.joinedTimestamp) {
      x.textAlign = 'center'; x.direction = 'rtl'; x.fillStyle = LVC.dim; x.font = `700 15px ${LVF.arM}`;
      x.fillText(`دخل السيرفر ${new Date(member.joinedTimestamp).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })}`, cx, H - 38);
    }
    const photo = th?.bg.type === 'img' || !!bn;
    return photo ? cv.encode('jpeg', 90) : cv.encode('png');   // وجود صورة = JPEG (أخف بكثير)
  }

  /* ── الأمر ── */
  const openRow = () => new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('pf:open').setLabel(':ic-palette: تخصيص').setStyle(ButtonStyle.Secondary));
  const imgName = (buf) => (buf[0] === 0xff ? 'profile.jpg' : 'profile.png');
  async function send(msg, member) {
    const png = await enqueue(() => render(member));
    return msg.reply({
      files: [new AttachmentBuilder(png, { name: imgName(png) })],
      components: member.id === msg.author.id ? [openRow()] : [],   // زر التخصيص لصاحب البروفايل فقط
      allowedMentions: { repliedUser: false },
    });
  }

  /* ── لوحة التخصيص + متجر النقاط (مخفية للعضو نفسه) ──
   * الصفحات: h الرئيسية • s متجر الخلفيات (معاينة ثم شراء/تطبيق) • k تأكيد دفع تصريح الألوان • c تعديل الألوان (أثناء التصريح)
   * الأسعار: خلفيات المتجر 4,000–10,000 (دائمة) • تصريح تغيير الألوان PRICE_COLOR لمدة PASS_MIN دقيقة • صورة خلفية من جهازك PRICE_UPLOAD لكل رفع
   */
  const PRICE_COLOR = 500, PASS_MIN = 20, PRICE_UPLOAD = 1000;
  const fmt = (n) => lvNum(n);
  const bgName = (st) => (st.shop ? `🛍️ ${CS.SHOP_BY[st.shop]?.name || 'المتجر'}` : st.img ? '🖼️ صورة من جهازك' : st.c1 === st.c2 ? `لون واحد ${st.c1}` : `تدريج ${st.c1} ← ${st.c2}`);
  const btn = (id, label, style = ButtonStyle.Secondary, off = false) => new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style).setDisabled(off);
  const row = (...c) => new ActionRowBuilder().addComponents(...c);

  async function panel(i, view = 'h', arg = '', note = '') {
    const uid = i.user.id, st = CS.styleOf(uid), bal = ach.balance(uid), left = ach.passLeft(uid);
    if (view === 'c' && !left) { view = 'h'; note = note || ':ic-warn: انتهى تصريح تغيير الألوان.'; }
    const prev = view === 's' && CS.SHOP_BY[arg] ? { ...st, shop: arg, img: false } : st;
    const th = await CS.themeFrom(uid, prev);
    const member = i.member?.displayName ? i.member : await i.guild.members.fetch(uid);
    const buf = await enqueue(() => render(member, th)), name = buf[0] === 0xff ? 'preview.jpg' : 'preview.png';
    const warn = view === 'c' && Math.abs(CS.lum(st.num) - th.bgLum) < 0.22 ? '\n:ic-warn: لون الأرقام قريب من الخلفية وممكن ما يبين، جرّب لون أفتح/أغمق.' : '';
    const hasA = has(uid, 'a'), hasB = has(uid, 'b'), own = ach.owned(uid), tail = note ? '\n' + note : '';
    let content, components;
    if (view === 's') {
      const it = CS.SHOP_BY[arg], isOwn = it && ach.owns(uid, arg), lack = it ? it.price - bal : 0;
      content = `🛍️ **متجر الخلفيات** — رصيدك: **${fmt(bal)}** 🪙\nخلفية دائمة تنطبق على بطاقات **!rank و !stats و !profile** وتبقى ملكك للأبد.\n` +
        (it ? `المعاينة: **${it.name}** — ${isOwn ? '✅ مملوكة' : `**${fmt(it.price)}** 🪙${lack > 0 ? ` (ينقصك ${fmt(lack)})` : ''}`}` : 'اختر خلفية من القائمة لمعاينتها على بطاقتك.') + tail;
      components = [
        row(new StringSelectMenuBuilder().setCustomId('pf:shopsel:x').setPlaceholder('اختر خلفية للمعاينة').addOptions(CS.SHOP.map((b) => ({
          label: `${b.name} — ${fmt(b.price)} 🪙`, description: ach.owns(uid, b.id) ? 'مملوكة ✅' : 'اضغط للمعاينة', value: b.id, default: b.id === arg })))),
        row(it ? (isOwn ? btn(`pf:apply:${arg}`, 'تطبيق', ButtonStyle.Success, st.shop === arg) : btn(`pf:buy:${arg}`, `شراء (${fmt(it.price)} 🪙)`, ButtonStyle.Success, lack > 0)) : btn('pf:buy:x', 'شراء', ButtonStyle.Success, true),
          btn('pf:home:c1', '↩️ رجوع')),
      ];
    } else if (view === 'k') {
      content = `🎨 **تغيير الألوان**\nيكلّف **${fmt(PRICE_COLOR)}** 🪙 ويفتح لك تعديل (الخلفية • الخطوط • الأرقام) لمدة **${PASS_MIN} دقيقة** — غيّر قد ما تبي خلالها.\nرصيدك: **${fmt(bal)}** 🪙${bal < PRICE_COLOR ? `\n:ic-warn: ينقصك ${fmt(PRICE_COLOR - bal)} 🪙 — اجمعها من !achievements` : ''}${tail}`;
      components = [row(btn('pf:cpay:c1', `دفع ${fmt(PRICE_COLOR)} 🪙`, ButtonStyle.Success, bal < PRICE_COLOR), btn('pf:home:c1', '↩️ رجوع'))];
    } else if (view === 'c') {
      const t = TARGETS[arg] ? arg : 'c1';
      const opts = PRESETS.map(([e, n, h]) => ({ label: `${e} ${n}`, value: h }));
      opts.push({ label: '🎨 لون مخصص (HEX)', value: 'custom' });
      if (t === 'c2') opts.push({ label: '↩️ نفس لون فوق (لون واحد)', value: 'same' });
      content = `🎨 **تعديل الألوان** — باقي **${Math.ceil(left / 60000)}** دقيقة من تصريحك\nالخلفية: ${bgName(st)} • الخطوط: ${st.line} • الأرقام: ${st.num}\nتعدّل الحين: **${TARGETS[t]}**${st.shop || st.img ? '\n:ic-warn: تغيير لون الخلفية يشيل الصورة الحالية (وخلفيات المتجر تبقى ملكك).' : ''}${tail}${warn}`;
      components = [
        row(...Object.entries(TARGETS).map(([k, l]) => btn(`pf:t:${k}`, l, k === t ? ButtonStyle.Primary : ButtonStyle.Secondary))),
        row(new StringSelectMenuBuilder().setCustomId(`pf:p:${t}`).setPlaceholder(`اختر لون ${TARGETS[t]}`).addOptions(opts)),
        row(btn('pf:home:c1', '↩️ رجوع')),
      ];
    } else {
      content = `:ic-palette: **تخصيص بطاقتك** (رانك • ستات • بروفايل)\n💰 رصيدك: **${fmt(bal)}** 🪙\nالخلفية: ${bgName(st)} • الخطوط: ${st.line} • الأرقام: ${st.num}\nالصورة: ${hasA ? 'مخصصة' : 'ديسكورد (افتراضي)'} • البنر: ${hasB ? 'مخصص' : 'ديسكورد (افتراضي)'}\n` +
        `-# 🛍️ خلفيات المتجر 4,000–10,000 (دائمة) • 🎨 الألوان ${fmt(PRICE_COLOR)} (${PASS_MIN} دقيقة تعديل) • 🖼️ خلفية من جهازك ${fmt(PRICE_UPLOAD)}${tail}`;
      components = [
        row(btn('pf:shop:x', '🛍️ متجر الخلفيات', ButtonStyle.Primary),
          btn('pf:colors:c1', left ? `🎨 الألوان (مفتوح ${Math.ceil(left / 60000)}د)` : `🎨 الألوان • ${fmt(PRICE_COLOR)}`),
          btn('pf:upimg:c1', `🖼️ خلفية من جهازك • ${fmt(PRICE_UPLOAD)}`),
          btn('pf:reset:c1', 'إعادة ضبط', ButtonStyle.Danger)),
        row(btn('pf:av:c1', ':ic-avatar: صورة البروفايل'), btn('pf:bn:c1', ':ic-landscape: البنر'), btn('pf:avd:c1', 'أفتار ديسكورد', ButtonStyle.Secondary, !hasA), btn('pf:bnd:c1', 'بنر ديسكورد', ButtonStyle.Secondary, !hasB)),
      ];
      if (own.length || st.shop || st.img) {
        components.push(row(new StringSelectMenuBuilder().setCustomId('pf:mybg:x').setPlaceholder('🖼️ خلفياتي').addOptions([
          { label: '🎨 بدون صورة (ألوان فقط)', value: 'none', default: !st.shop },
          ...own.filter((id) => CS.SHOP_BY[id]).map((id) => ({ label: `🛍️ ${CS.SHOP_BY[id].name}`, value: id, default: st.shop === id })),
        ].slice(0, 25))));
      }
    }
    return { content, files: [new AttachmentBuilder(buf, { name })], attachments: [], components };
  }

  /* انتظار صورة (ملف أو رابط) خلال دقيقة — kind: av (صورة البروفايل) • bn (البنر) • img (خلفية من جهازك، مدفوعة) */
  async function askImage(i, kind) {
    const uid = i.user.id, cost = kind === 'img' ? PRICE_UPLOAD : 0;
    if (CS.waiting.has(uid)) return void i.reply({ content: ':ic-warn: عندك طلب صورة شغّال، أرسل الصورة أو انتظر دقيقة.', flags: EPHEMERAL });
    if (cost && ach.balance(uid) < cost) {
      await i.deferUpdate();
      return void (await i.editReply(await panel(i, 'h', '', `:ic-warn: رفع خلفية من جهازك يكلّف **${fmt(cost)}** 🪙 وعندك **${fmt(ach.balance(uid))}** فقط.`)));
    }
    await i.update({ content: `:ic-image: أرسل **${WHAT[kind]}** الحين بهذا الروم (ملف أو رابط) خلال دقيقة.\nالحد الأقصى 5MB • اكتب \`الغاء\` للإلغاء.${cost ? `\n💰 ما ينخصم **${fmt(cost)}** 🪙 إلا إذا انقبلت الصورة.` : ''}`, files: [], attachments: [], components: [] });
    CS.waiting.add(uid);
    let m = null;
    try {
      const ch = i.channel || await i.client.channels.fetch(i.channelId);
      const col = await ch.awaitMessages({ filter: (x) => x.author.id === uid && (x.attachments.size > 0 || /https?:\/\/\S+/i.test(x.content) || /^(الغاء|إلغاء|cancel)$/i.test(x.content.trim())), max: 1, time: 60000, errors: ['time'] });
      m = col.first();
    } catch { m = null; } finally { CS.waiting.delete(uid); }
    if (!m) return void (await i.editReply(await panel(i, 'h', '', ':ic-warn: انتهى الوقت، ما وصلتني صورة.')));
    if (/^(الغاء|إلغاء|cancel)$/i.test(m.content.trim())) { m.delete().catch(() => {}); return void (await i.editReply(await panel(i, 'h', '', 'تم الإلغاء.'))); }
    let note, charged = false;
    try {
      const at = m.attachments.find((a) => a.contentType?.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp)$/i.test(a.name || ''));
      if (at && at.size > CS.MAX_IMG) throw new Error('too-big');
      const url = at?.url || (/https?:\/\/\S+/i.exec(m.content) || [])[0];
      if (!url) throw new Error('type');
      if (cost) { if (!ach.spend(uid, cost)) throw new Error('poor'); charged = true; }
      const buf = await CS.fetchLimited(url, CS.MAX_IMG);
      if (kind === 'img') await CS.saveImage(uid, buf); else await saveCustom(uid, kind === 'av' ? 'a' : 'b', buf);
      note = `:ic-check: تم تعيين ${WHAT[kind]}.${cost ? ` (-${fmt(cost)} 🪙)` : ''}`;
      ach.check(uid, true);
    } catch (e) {
      if (charged) ach.refund(uid, cost);                                // فشلت المعالجة: نرجّع النقاط
      log('profile-img', e.message);
      note = e.message === 'poor' ? `:ic-warn: ما عندك **${fmt(cost)}** 🪙.` : CS.errText(e);
    }
    m.delete().catch(() => {});
    return void (await i.editReply(await panel(i, 'h', '', note)));
  }

  async function handle(i) {
    if (!i.guild) return;
    const [, kind, a] = i.customId.split(':'), uid = i.user.id, tg = TARGETS[a] ? a : 'c1';
    if (i.isButton()) {
      if (kind === 'open') { await i.deferReply({ flags: EPHEMERAL }); return void (await i.editReply(await panel(i, 'h'))); }
      if (kind === 'av' || kind === 'bn') return askImage(i, kind);
      if (kind === 'upimg') return askImage(i, 'img');
      await i.deferUpdate();
      let view = 'h', arg = '', note = '';
      if (kind === 'home') { /* رجوع */ }
      else if (kind === 'shop') { view = 's'; }
      else if (kind === 'colors') { view = ach.passLeft(uid) ? 'c' : 'k'; arg = 'c1'; }
      else if (kind === 'cpay') {
        const r = ach.buyPass(uid, PRICE_COLOR, PASS_MIN * 60000);
        if (r === 'poor') { view = 'k'; note = `:ic-warn: ما عندك **${fmt(PRICE_COLOR)}** 🪙.`; }
        else { view = 'c'; arg = 'c1'; note = r === 'ok' ? `:ic-check: تم الدفع (-${fmt(PRICE_COLOR)} 🪙) — عدّل الحين!` : ''; }
      } else if (kind === 'buy' || kind === 'apply') {
        const it = CS.SHOP_BY[a];
        if (!it) { view = 's'; }
        else if (kind === 'apply' && !ach.owns(uid, a)) { view = 's'; arg = a; note = ':ic-warn: ما تملك هذي الخلفية.'; }
        else if (kind === 'buy' && ach.owns(uid, a)) { view = 's'; arg = a; note = 'تملكها من قبل — اضغط تطبيق.'; }
        else if (kind === 'buy' && !ach.spend(uid, it.price)) { view = 's'; arg = a; note = `:ic-warn: ينقصك ${fmt(it.price - ach.balance(uid))} 🪙.`; }
        else { if (kind === 'buy') ach.addOwn(uid, a); CS.setShop(uid, a); note = kind === 'buy' ? `:ic-check: اشتريت **${it.name}** وتم تطبيقها (-${fmt(it.price)} 🪙) — تبقى ملكك للأبد.` : `:ic-check: تم تطبيق **${it.name}**.`; ach.check(uid, true); }
      } else if (kind === 'avd') { drop(uid, 'a'); note = 'رجعت صورتك لأفتار ديسكورد.'; }
      else if (kind === 'bnd') { drop(uid, 'b'); note = 'رجع بنرك لبنر ديسكورد (أو التدريج إذا ما عندك بنر).'; }
      else if (kind === 'reset') { CS.reset(uid); note = 'تمت إعادة ضبط التصميم الأساسي (تشمل !rank و !stats) — خلفياتك المشتراة تبقى ملكك.'; }
      else if (kind === 't') { if (ach.passLeft(uid)) { view = 'c'; arg = tg; } else note = ':ic-warn: انتهى تصريح تغيير الألوان.'; }
      return void (await i.editReply(await panel(i, view, arg, note)));
    }
    if (i.isStringSelectMenu()) {
      if (kind === 'shopsel') { await i.deferUpdate(); return void (await i.editReply(await panel(i, 's', i.values[0]))); }
      if (kind === 'mybg') {
        await i.deferUpdate();
        const v = i.values[0]; let note = '';
        if (v === 'none') { CS.clearBg(uid); note = 'رجعت للألوان بدون صورة.'; }
        else if (ach.owns(uid, v) && CS.setShop(uid, v)) note = `:ic-check: تم تطبيق **${CS.SHOP_BY[v].name}**.`;
        return void (await i.editReply(await panel(i, 'h', '', note)));
      }
      if (kind === 'p' && TARGETS[a]) {
        if (!ach.passLeft(uid)) { await i.deferUpdate(); return void (await i.editReply(await panel(i, 'k', '', ':ic-warn: انتهى تصريح تغيير الألوان.'))); }
        const v = i.values[0];
        if (v === 'custom') {
          return void (await i.showModal(new ModalBuilder().setCustomId(`pf:hex:${a}`).setTitle(`لون ${TARGETS[a]}`).addComponents(
            new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('hex').setLabel('كود اللون HEX (مثال: #ff8800)').setStyle(TextInputStyle.Short).setMinLength(3).setMaxLength(7).setRequired(true)))));
        }
        await i.deferUpdate();
        const hv = v === 'same' ? CS.styleOf(uid).c1 : CS.hexOk(v);
        if (hv) { if (v === 'same') CS.apply(uid, 'c2', hv); else CS.apply(uid, a, hv); ach.check(uid, true); }
        return void (await i.editReply(await panel(i, 'c', a)));
      }
    }
    if (i.isModalSubmit() && kind === 'hex' && TARGETS[a]) {
      if (!ach.passLeft(uid)) return void (await i.reply({ content: ':ic-warn: انتهى تصريح تغيير الألوان، افتح «تخصيص» من جديد.', flags: EPHEMERAL }));
      const hv = CS.hexOk(i.fields.getTextInputValue('hex'));
      if (!hv) return void (await i.reply({ content: ':ic-warn: كود غير صحيح. مثال: `#ff8800` أو `f80`', flags: EPHEMERAL }));
      CS.apply(uid, a, hv); ach.check(uid, true);
      if (i.isFromMessage()) { await i.deferUpdate(); return void (await i.editReply(await panel(i, 'c', a))); }
      await i.deferReply({ flags: EPHEMERAL }); return void (await i.editReply(await panel(i, 'c', a)));
    }
  }

  return { send, handle, openRow, render };
};
