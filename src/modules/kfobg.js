'use strict';
/* خلفية Kfo الموحدة: لوحة بيضاء بحرف K + خطوط مايلة يسار، محتوى على أسود، و KFO شفاف يمين */
const fs = require('fs');
const path = require('path');
const { createCanvas, Image } = require('@napi-rs/canvas');

const load = (f) => {
  try { const i = new Image(); i.src = fs.readFileSync(path.join(__dirname, '..', '..', 'assets', 'brand', f)); return i; }
  catch (e) { console.log('[kfobg]', f, e.message); return null; }
};
const K = load('k.png'), MARK = load('logo.png');

/* يرجع { cv, x }: ارسم المحتوى عادي من 0 إلى w، واللوحة تنضاف يساره تلقائياً */
function frame(w, h, scale = 1) {
  const S = Math.round(Math.min(300, Math.max(130, w * 0.26))), u = S / 240, off = Math.min(h * 0.26, S * 0.3);
  const cv = createCanvas(Math.round((w + S) * scale), Math.round(h * scale)), x = cv.getContext('2d');
  x.scale(scale, scale);
  x.fillStyle = '#000000'; x.fillRect(0, 0, w + S, h);
  const band = (from, to, color) => { // شريط مايل (from/to = موقعه بالأعلى)
    x.beginPath(); x.moveTo(from, 0); x.lineTo(to, 0); x.lineTo(to - off, h); x.lineTo(from === 0 ? 0 : from - off, h); x.closePath();
    x.fillStyle = color; x.fill();
  };
  const white = S - 74 * u;
  band(0, white, '#ffffff');
  band(white + 26 * u, white + 52 * u, '#ffffff');
  band(S - 6 * u, S, '#777777');
  if (K?.width) {
    const room = white - off / 2, kw = Math.min(room * 0.68, (h * 0.7 * K.width) / K.height), kh = (kw * K.height) / K.width;
    x.drawImage(K, (room - kw) / 2, (h - kh) / 2, kw, kh);
  }
  x.translate(S, 0);
  const encode = cv.encode.bind(cv);
  cv.encode = (...a) => {
    if (MARK?.width) {
      const mw = Math.min(w * 0.42, (h * 0.7 * MARK.width) / MARK.height), mh = (mw * MARK.height) / MARK.width;
      x.save(); x.setTransform(scale, 0, 0, scale, S * scale, 0); x.globalAlpha = 0.08;
      x.drawImage(MARK, w - mw - w * 0.03, (h - mh) / 2, mw, mh); x.restore();
    }
    return encode(...a);
  };
  return { cv, x };
}
module.exports = { frame };
