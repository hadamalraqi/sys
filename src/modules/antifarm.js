'use strict';
/* منع السبام في احتساب الـXP — يرجع: 'ok' تنحسب • 'low' رسالة بلا محتوى أو مكررة • 'spam' إغراق */
const BURST = 5, WINDOW = 10000, PENALTY = 120000;
const users = new Map(); // `${gid}:${uid}` → { times, last, until }

module.exports = function rate(msg, now = Date.now()) {
  const k = `${msg.guild.id}:${msg.author.id}`;
  const u = users.get(k) || { times: [], last: [], until: 0 };
  users.set(k, u);
  if (users.size > 5000) for (const [key, v] of users) if (now - (v.times.at(-1) || 0) > PENALTY) users.delete(key);
  u.times = u.times.filter((t) => now - t < WINDOW); u.times.push(now);
  if (u.times.length > BURST) u.until = now + PENALTY; // إغراق → دقيقتين بدون XP
  if (now < u.until) return 'spam';
  if (/^[!/]/.test(msg.content || '')) return 'low';
  const text = String(msg.content || '')
    .replace(/https?:\/\/\S+|<a?:\w+:\d+>|<[@#][!&]?\d+>/g, '')
    .replace(/[\u064b-\u065f\u0640]/g, '')       // تشكيل وتطويل
    .replace(/(.)\1{2,}/gu, '$1$1')              // هههههه → هه
    .toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  if (text.length < 3 || new Set(text).size < 3) return 'low';
  if (u.last.includes(text)) return 'low';        // نفس آخر رسائله
  u.last.push(text); if (u.last.length > 8) u.last.shift();
  return 'ok';
};
