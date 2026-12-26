'use strict';
/* ═════════════ صور توثيق العقوبات (punishimg.js) ═════════════
 *  textProof  → صورة «آخر 5 رسائل» للعضو (ميوت كتابي • تايم اوت • سجن • باند • طرد • تحذير)
 *  voiceProof → صورة أعضاء الروم الصوتي والعضو المعاقب بالأحمر (ميوت صوتي • دفن)
 * تُرجع Buffer بصيغة JPEG (حجم صغير). أي فشل يرجّع null والتوثيق يكمل بدون صورة.
 */
const fs = require('fs');
const path = require('path');
const { createCanvas, loadImage, GlobalFonts } = require('@napi-rs/canvas');

const FONTS = path.join(__dirname, '..', '..', 'assets', 'fonts');
let FB = 'sans-serif', FM = 'sans-serif', ready = false;
function initFonts() {
  if (ready) return; ready = true;
  try {
    const b = path.join(FONTS, 'Tajawal-Bold.ttf'), m = path.join(FONTS, 'Tajawal-Medium.ttf');
    if (fs.existsSync(b)) { GlobalFonts.registerFromPath(b, 'PLB'); FB = 'PLB, sans-serif'; }
    if (fs.existsSync(m)) { GlobalFonts.registerFromPath(m, 'PLM'); FM = 'PLM, sans-serif'; }
  } catch { /* خط النظام */ }
}

const C = { bg: '#000000', card: '#111111', chip: '#1f1f1f', text: '#ffffff', dim: '#999999', red: '#ffffff' };

async function avatar(url) {
  if (!url) return null;
  try {
    const ac = new AbortController(); const t = setTimeout(() => ac.abort(), 4000);
    const r = await fetch(url, { signal: ac.signal }); clearTimeout(t);
    if (!r.ok) return null;
    return await loadImage(Buffer.from(await r.arrayBuffer()));
  } catch { return null; }
}
function rr(ctx, x, y, w, h, r) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function circ(ctx, img, cx, cy, d, fallback, ring) {
  const r = d / 2;
  if (ring) { ctx.beginPath(); ctx.arc(cx, cy, r + 6, 0, Math.PI * 2); ctx.fillStyle = ring; ctx.fill(); }
  ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.closePath(); ctx.clip();
  if (img) ctx.drawImage(img, cx - r, cy - r, d, d);
  else { ctx.fillStyle = '#444444'; ctx.fillRect(cx - r, cy - r, d, d); ctx.fillStyle = '#fff'; ctx.font = `${Math.round(d * 0.5)}px ${FB}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(String(fallback || '?').slice(0, 1).toUpperCase(), cx, cy + 2); }
  ctx.restore(); ctx.textBaseline = 'alphabetic';
}
function wrap(ctx, text, maxW, maxLines) {
  const words = String(text).split(/\s+/).filter(Boolean), out = []; let cur = '';
  for (const w of words) {
    const t = cur ? `${cur} ${w}` : w;
    if (ctx.measureText(t).width <= maxW || !cur) cur = t; else { out.push(cur); cur = w; }
  }
  if (cur) out.push(cur);
  if (out.length > maxLines) { out.length = maxLines; out[maxLines - 1] = out[maxLines - 1].replace(/.{0,2}$/, '…'); }
  return out.map((l) => { while (l.length > 1 && ctx.measureText(l).width > maxW) l = l.slice(0, -2) + '…'; return l; });
}
const rel = (t, en) => { const s = Math.max(0, Math.round((Date.now() - t) / 1000)); if (s < 60) return en ? 'now' : 'الآن'; const m = Math.floor(s / 60); if (m < 60) return en ? `${m}m ago` : `قبل ${m} د`; const h = Math.floor(m / 60); if (h < 24) return en ? `${h}h ago` : `قبل ${h} س`; return en ? `${Math.floor(h / 24)}d ago` : `قبل ${Math.floor(h / 24)} ي`; };
const rtl = (ctx) => { try { ctx.direction = 'rtl'; } catch { /* */ } };
const hex = (c) => '#' + (c >>> 0).toString(16).padStart(6, '0');
/* شريط علوي ملوّن بلون العقوبة + حبة (pill) معبّأة */
function band(ctx, W, h, accent) {
  const g = ctx.createLinearGradient(0, 0, W, 0); g.addColorStop(0, accent + '55'); g.addColorStop(1, accent + '10');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, h);
  ctx.fillStyle = accent; ctx.fillRect(0, h - 4, W, 4);
}
function pill(ctx, x, y, text, accent) {
  ctx.font = `20px ${FB}`; const w = ctx.measureText(text).width + 40;
  ctx.fillStyle = accent; rr(ctx, x, y, w, 40, 20); ctx.fill();
  ctx.fillStyle = '#000000'; ctx.textAlign = 'center'; ctx.fillText(text, x + w / 2, y + 27);
}

/* ───── آخر الرسائل: خط زمني ينتهي بالعقوبة ───── */
// opts: { user:{username,avatarURL}, label, dur, color:number, msgs:[{c,x,t}] }
async function textProof({ user, label, dur, color, msgs, en }) {
  initFonts();
  const accent = '#ffffff'; // أسود وأبيض
  const W = 900, P = 28, HEAD = 112, GAP = 18;
  const lineX = W - P - 24, bR = lineX - 30, bL = P + 118, BW = bR - bL;
  const m0 = createCanvas(10, 10).getContext('2d'); m0.font = `22px ${FM}`; rtl(m0);
  const items = msgs.slice(-5).map((m) => ({ m, lines: wrap(m0, m.x, BW - 36, 3) }));
  const ih = (it) => 14 + 22 + it.lines.length * 30 + 14, FIN = 92;
  const H = P + HEAD + 24 + items.reduce((s, it) => s + ih(it) + GAP, 0) + FIN + P;
  const { cv, x: ctx } = require('./kfobg').frame(W, H); rtl(ctx);
  ctx.fillStyle = C.bg; ctx.fillRect(0, 0, W, H);
  // بطاقة العضو
  ctx.fillStyle = C.card; rr(ctx, P, P, W - P * 2, HEAD, 20); ctx.fill();
  ctx.fillStyle = accent; rr(ctx, P, P + 18, 6, HEAD - 36, 3); ctx.fill();
  circ(ctx, await avatar(user.avatarURL), W - P - 20 - 36, P + HEAD / 2, 72, user.username);
  ctx.textAlign = 'right';
  ctx.fillStyle = C.text; ctx.font = `30px ${FB}`; ctx.fillText(String(user.username).slice(0, 26), W - P - 20 - 84, P + HEAD / 2 - 2);
  ctx.fillStyle = C.dim; ctx.font = `19px ${FM}`; ctx.fillText(en ? 'Recent activity before punishment' : 'نشاطه الأخير قبل العقوبة', W - P - 20 - 84, P + HEAD / 2 + 28);
  pill(ctx, P + 28, P + HEAD / 2 - 20, label, accent);
  // الخط الزمني
  let y = P + HEAD + 24;
  const pos = items.map((it) => { const o = { it, y, h: ih(it) }; y += o.h + GAP; return o; });
  const finY = y;
  ctx.strokeStyle = '#2e2e2e'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(lineX, pos[0] ? pos[0].y + 24 : finY + 30); ctx.lineTo(lineX, finY + 30); ctx.stroke();
  for (const o of pos) {
    ctx.fillStyle = C.card; rr(ctx, bL, o.y, BW, o.h, 14); ctx.fill();
    ctx.textAlign = 'right'; ctx.fillStyle = accent; ctx.font = `16px ${FB}`;
    ctx.fillText(`# ${o.it.m.c}`, bR - 18, o.y + 14 + 16);
    ctx.fillStyle = C.text; ctx.font = `22px ${FM}`;
    o.it.lines.forEach((l, k) => ctx.fillText(l, bR - 18, o.y + 14 + 22 + 24 + k * 30 - 6));
    ctx.beginPath(); ctx.arc(lineX, o.y + 24, 8, 0, Math.PI * 2); ctx.fillStyle = C.bg; ctx.fill(); ctx.lineWidth = 3; ctx.strokeStyle = '#777777'; ctx.stroke();
    ctx.textAlign = 'right'; ctx.fillStyle = C.dim; ctx.font = `17px ${FM}`; ctx.fillText(rel(o.it.m.t, en), bL - 16, o.y + 30);
  }
  // عقدة العقوبة
  ctx.fillStyle = accent + '22'; rr(ctx, bL, finY, BW, FIN - 8, 16); ctx.fill(); ctx.strokeStyle = accent; ctx.lineWidth = 2; ctx.stroke();
  ctx.textAlign = 'right'; ctx.fillStyle = accent; ctx.font = `30px ${FB}`; ctx.fillText(label, bR - 18, finY + 40);
  ctx.fillStyle = C.dim; ctx.font = `19px ${FM}`; ctx.fillText(dur ? `${en ? 'Duration' : 'المدة'}: ${dur}` : (en ? 'No duration' : 'بدون مدة'), bR - 18, finY + 68);
  ctx.beginPath(); ctx.arc(lineX, finY + 30, 20, 0, Math.PI * 2); ctx.fillStyle = accent + '44'; ctx.fill();
  ctx.beginPath(); ctx.arc(lineX, finY + 30, 11, 0, Math.PI * 2); ctx.fillStyle = accent; ctx.fill();
  ctx.fillStyle = C.dim; ctx.font = `17px ${FM}`; ctx.fillText(en ? 'now' : 'الآن', bL - 16, finY + 36);
  return cv.encode('jpeg', 85);
}

/* ───── الفويس: على شكل قائمة الروم بديسكورد ───── */
const GREEN = '#ffffff', MRED = '#ffffff';
function icoSpeaker(ctx, x, y, col) {
  ctx.save(); ctx.translate(x, y); ctx.fillStyle = col; ctx.strokeStyle = col; ctx.lineWidth = 3; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(0, 10); ctx.lineTo(7, 10); ctx.lineTo(16, 2); ctx.lineTo(16, 26); ctx.lineTo(7, 18); ctx.lineTo(0, 18); ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.arc(16, 14, 7, -0.95, 0.95); ctx.stroke(); ctx.beginPath(); ctx.arc(16, 14, 13, -0.9, 0.9); ctx.stroke(); ctx.restore();
}
function icoMicOff(ctx, x, y, col) {
  ctx.save(); ctx.translate(x, y); ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = 3; ctx.lineCap = 'round';
  rr(ctx, 9, 1, 10, 16, 5); ctx.stroke();
  ctx.beginPath(); ctx.arc(14, 14, 9, 0.1, Math.PI - 0.1); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(14, 23); ctx.lineTo(14, 27); ctx.stroke();
  ctx.lineWidth = 3.5; ctx.beginPath(); ctx.moveTo(3, 3); ctx.lineTo(26, 26); ctx.stroke(); ctx.restore();
}
function icoDeaf(ctx, x, y, col) {
  ctx.save(); ctx.translate(x, y); ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = 3; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.arc(14, 15, 10, Math.PI, 0); ctx.stroke();
  rr(ctx, 2, 15, 7, 11, 3); ctx.fill(); rr(ctx, 19, 15, 7, 11, 3); ctx.fill();
  ctx.lineWidth = 3.5; ctx.beginPath(); ctx.moveTo(3, 3); ctx.lineTo(26, 26); ctx.stroke(); ctx.restore();
}
// opts: { channelName, label, dur, kind:'vmute'|'vdeaf', target:{id}, members:[{id,name,avatarURL}] }
async function voiceProof({ channelName, label, dur, kind, target, members, en }) {
  initFonts();
  const list = [...members].sort((a, b) => (b.id === target.id) - (a.id === target.id));
  const MAX = 10, shown = list.slice(0, MAX), more = list.length - shown.length;
  const W = 820, P = 26, HEAD = 92, RH = 84;
  const H = HEAD + shown.length * RH + (more > 0 ? 46 : 0) + 16;
  const { cv, x: ctx } = require('./kfobg').frame(W, H);
  try { ctx.direction = 'ltr'; } catch { /* */ }
  ctx.fillStyle = '#000000'; ctx.fillRect(0, 0, W, H);
  // رأس الروم: أيقونة السماعة + الاسم + عدد الأعضاء
  icoSpeaker(ctx, P, HEAD / 2 - 14, GREEN);
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#b3b3b3'; ctx.font = `34px ${FB}`; ctx.fillText(String(channelName).slice(0, 26), P + 48, HEAD / 2 + 12);
  ctx.textAlign = 'right'; ctx.fillStyle = GREEN; ctx.font = `28px ${FB}`; ctx.fillText(`${list.length} 👥`.replace(' 👥', en ? ' members' : ' عضو'), W - P, HEAD / 2 + 10);
  ctx.fillStyle = '#2a2a2a'; ctx.fillRect(P, HEAD - 2, W - P * 2, 2);
  const imgs = await Promise.all(shown.map((m) => avatar(m.avatarURL)));
  shown.forEach((m, k) => {
    const y = HEAD + k * RH, hit = m.id === target.id, cy = y + RH / 2;
    if (hit) { ctx.fillStyle = 'rgba(255,255,255,0.10)'; rr(ctx, P - 8, y + 6, W - P * 2 + 16, RH - 12, 14); ctx.fill(); }
    circ(ctx, imgs[k], P + 34 + 22, cy, 64, m.name);
    ctx.textAlign = 'left'; ctx.fillStyle = hit ? '#ffffff' : '#b3b3b3'; ctx.font = `28px ${FB}`;
    let nm = String(m.name).slice(0, 30); while (nm.length > 1 && ctx.measureText(nm).width > 360) nm = nm.slice(0, -2) + '…';
    ctx.fillText(nm, P + 34 + 22 + 48, cy + 10);
    if (hit) {
      const nx = P + 34 + 22 + 48 + ctx.measureText(nm).width + 16;
      ctx.font = `20px ${FB}`; const tw = ctx.measureText(label).width + 28;
      ctx.fillStyle = '#262626'; rr(ctx, nx, cy - 17, tw, 34, 9); ctx.fill();
      ctx.fillStyle = MRED; ctx.textAlign = 'center'; ctx.fillText(label, nx + tw / 2, cy + 7);
      (kind === 'vdeaf' ? icoDeaf : icoMicOff)(ctx, W - P - 28, cy - 14, MRED);
      if (dur) { ctx.textAlign = 'right'; ctx.fillStyle = '#999999'; ctx.font = `18px ${FM}`; ctx.fillText(dur, W - P - 44, cy + 6); }
    }
  });
  if (more > 0) { ctx.fillStyle = '#888888'; ctx.font = `20px ${FM}`; ctx.textAlign = 'center'; ctx.fillText(en ? `+${more} more members` : `+${more} أعضاء آخرين`, W / 2, H - 24); }
  return cv.encode('jpeg', 88);
}

module.exports = { textProof, voiceProof };
