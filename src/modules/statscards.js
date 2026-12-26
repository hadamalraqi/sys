'use strict';
/* ═════════════ رسم بطاقات !stats و !serverstats (statscards.js) ═════════════
 * رسم فقط (بدون ديسكورد): تستلم بيانات جاهزة وترجع PNG. الأدوات المشتركة (ألوان/خطوط/خلفية) من بطاقة الرانك.
 */
const kfo = require('./kfobg');
module.exports = function initStatsCards(D) {
  const { createCanvas, LVSC, LVC, LVF, lvBg, lvFit, lvAvatar, lvNum, CSH } = D;
  let TH = null; // ثيم العضو أثناء رسم بطاقته (الرسم متزامن، فما فيه تداخل)
  const acc = () => (TH ? TH.line : LVC.voice), numc = () => (TH ? TH.num : LVC.white);
  const W = 1000;
  const dur = (min) => { min = Math.max(0, Math.round(min || 0)); const h = Math.floor(min / 60); return h >= 100 ? `${lvNum(h)}h` : `${h}h ${String(min % 60).padStart(2, '0')}m`; };

  function panel(x, px, py, pw, ph, r = 24, a = 0.55) {
    x.beginPath(); x.roundRect(px, py, pw, ph, r);
    x.fillStyle = `rgba(0,0,0,${a})`; x.fill();
    x.strokeStyle = TH ? CSH.rgba(TH.line, 0.55) : 'rgba(255,255,255,.08)'; x.lineWidth = TH ? 2 : 1.5; x.stroke();
  }
  function box(x, px, py, pw, ph, label, val, valSize = 32) {
    panel(x, px, py, pw, ph, 16, 0.5);
    x.textAlign = 'center'; x.textBaseline = 'middle'; x.direction = 'ltr'; x.fillStyle = numc();
    lvFit(x, String(val), `800 ${valSize}px ${LVF.num}`, pw - 18); x.fillText(String(val), px + pw / 2, py + ph * 0.40);
    x.direction = 'rtl'; x.fillStyle = acc(); x.font = `800 18px ${LVF.ar}`; x.fillText(label, px + pw / 2, py + ph * 0.79);
  }
  function section(x, px, py, pw, title, items) {
    panel(x, px, py, pw, 148, 24, 0.5);
    x.beginPath(); x.roundRect(px + pw - 24, py + 18, 6, 26, 3); x.fillStyle = acc(); x.fill();
    x.textAlign = 'right'; x.textBaseline = 'middle'; x.direction = 'rtl'; x.fillStyle = LVC.white; x.font = `800 26px ${LVF.ar}`;
    x.fillText(title, px + pw - 38, py + 32);
    const n = items.length, gap = 14, bw = (pw - 40 - gap * (n - 1)) / n;
    items.forEach(([l, v], i) => box(x, px + pw - 20 - bw - i * (bw + gap), py + 56, bw, 76, l, v, n > 3 ? 26 : 30));
  }
  const chip = (x, px, py, pw, ph, label, val) => { panel(x, px, py, pw, ph, 20, 0.5); x.strokeStyle = TH ? CSH.rgba(TH.line, 0.85) : 'rgba(255,255,255,.45)'; x.stroke();
    x.textAlign = 'center'; x.textBaseline = 'middle'; x.direction = 'ltr'; x.fillStyle = numc(); lvFit(x, String(val), `800 32px ${LVF.num}`, pw - 16); x.fillText(String(val), px + pw / 2, py + ph * 0.38);
    x.direction = 'rtl'; x.fillStyle = acc(); x.font = `800 17px ${LVF.ar}`; x.fillText(label, px + pw / 2, py + ph * 0.78); };
  const foot = (x, H, text) => { x.textAlign = 'center'; x.textBaseline = 'middle'; x.direction = 'rtl'; x.fillStyle = LVC.dim; x.font = `700 14px ${LVF.arM}`; x.fillText(text, W / 2, H - 22); };
  const ring = (x, cx, cy, r) => { x.beginPath(); x.arc(cx, cy, r + 6, 0, Math.PI * 2); x.fillStyle = acc(); x.fill(); };

  /* d: { name, username, avatar, seed, tLevel, vLevel, msgs:{d,w,mo}, voice:{d,w,mo}(دقائق), joined, invites, rank, footer } */
  function renderMember(d) {
    const H = 640;
    TH = d.theme || null;
    let cv, x;
    if (TH) { cv = createCanvas(W * LVSC, H * LVSC); x = cv.getContext('2d'); x.scale(LVSC, LVSC); lvBg(x, W, H, TH); }
    else ({ cv, x } = kfo.frame(W, H, LVSC));
    panel(x, 24, 24, W - 48, 126, 28, 0.6);
    ring(x, 104, 87, 48); lvAvatar(x, d.avatar, 104, 87, 48, d.name, d.seed || 0);
    x.textBaseline = 'middle'; x.textAlign = 'left'; x.direction = 'rtl'; x.fillStyle = LVC.white; lvFit(x, d.name, `800 42px ${LVF.ar}`, 340); x.fillText(d.name, 178, 70);
    x.direction = 'ltr'; x.fillStyle = LVC.gray; x.font = `700 20px ${LVF.num}`; x.fillText('@' + d.username, 178, 112);
    chip(x, W - 60 - 180, 46, 180, 82, 'لفل كتابي', d.tLevel);
    chip(x, W - 60 - 180 - 196, 46, 180, 82, 'لفل صوتي', d.vLevel);
    section(x, 24, 168, W - 48, 'الرسائل', [['اليوم', lvNum(d.msgs.d)], ['الأسبوع', lvNum(d.msgs.w)], ['الشهر', lvNum(d.msgs.mo)]]);
    section(x, 24, 336, W - 48, 'الفويس', [['اليوم', dur(d.voice.d)], ['الأسبوع', dur(d.voice.w)], ['الشهر', dur(d.voice.mo)]]);
    const bw = (W - 48 - 28) / 3;
    [['تاريخ الدخول', d.joined, 26], ['الدعوات', lvNum(d.invites), 32], ['الترتيب', '#' + lvNum(d.rank), 32]].forEach(([l, v, s], i) => box(x, W - 24 - bw - i * (bw + 14), 504, bw, 84, l, v, s));
    foot(x, H, d.footer || '');
    const photo = TH?.bg.type === 'img'; TH = null;
    return photo ? cv.encode('jpeg', 90) : cv.encode('png'); // خلفية صورة = JPEG (أخف بكثير)
  }

  /* d: { name, icon, seed, members, inVoice, msgs, joins, leaves, voice, topText, topVoice, footer } */
  function renderServer(d) {
    const H = 640, { cv, x } = kfo.frame(W, H, LVSC);
    panel(x, 24, 24, W - 48, 110, 28, 0.6);
    ring(x, 92, 79, 40); lvAvatar(x, d.icon, 92, 79, 40, d.name, d.seed || 0);
    x.textBaseline = 'middle'; x.textAlign = 'left'; x.direction = 'rtl'; x.fillStyle = LVC.white; lvFit(x, d.name, `800 38px ${LVF.ar}`, 390); x.fillText(d.name, 152, 62);
    x.fillStyle = LVC.voice; x.font = `800 19px ${LVF.ar}`; x.fillText('إحصائيات السيرفر', 152, 102);
    chip(x, W - 60 - 190, 44, 190, 74, 'الأعضاء', lvNum(d.members));
    chip(x, W - 60 - 190 - 206, 44, 190, 74, 'بالفويس الآن', lvNum(d.inVoice));
    const hw = (W - 48 - 12) / 2, row = (i) => 150 + i * 160;
    const sec = (k, title, o, i, j) => section(x, 24 + (1 - j) * (hw + 12), row(i), hw, title, [['اليوم', o.d], ['الأسبوع', o.w], ['الشهر', o.mo]].map(([l, v]) => [l, v]));
    const f = (o, fn) => ({ d: fn(o.d), w: fn(o.w), mo: fn(o.mo) });
    sec(0, 'الرسائل', f(d.msgs, lvNum), 0, 1);
    sec(0, 'الدخول', f(d.joins, (n) => '+' + lvNum(n)), 0, 0);
    sec(0, 'الخروج', f(d.leaves, (n) => (n ? '-' : '') + lvNum(n)), 1, 1);
    sec(0, 'الفويس', f(d.voice, dur), 1, 0);
    panel(x, 24, 470, W - 48, 118, 24, 0.5);
    const tw = (W - 48 - 40 - 14) / 2;
    [['أنشط كاتب اليوم', d.topText], ['أنشط صوتي اليوم', d.topVoice]].forEach(([l, v], i) => {
      const px = W - 44 - tw - i * (tw + 14);
      panel(x, px, 486, tw, 86, 16, 0.5);
      x.textAlign = 'center'; x.textBaseline = 'middle'; x.direction = 'rtl'; x.fillStyle = LVC.voice; x.font = `800 18px ${LVF.ar}`; x.fillText(l, px + tw / 2, 486 + 24);
      x.fillStyle = LVC.white; lvFit(x, v || '—', `800 26px ${LVF.ar}`, tw - 24); x.fillText(v || '—', px + tw / 2, 486 + 58);
    });
    foot(x, H, d.footer || '');
    return cv.encode('png');
  }
  return { renderMember, renderServer };
};
