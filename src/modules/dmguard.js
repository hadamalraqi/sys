'use strict';
/**
 * حماية الرسائل الخاصة: كل user.send و member.send بالبوت تمر من هنا.
 * حدود: 5 بالدقيقة • 30 بالساعة • 100 باليوم • 3 لنفس الشخص كل 10 دقائق.
 * إذا ديسكورد حذّر (40003 / 20026) يتوقف الخاص 24 ساعة.
 */
const fs = require('fs');
const path = require('path');
const { User, GuildMember } = require('discord.js');

const MIN = 60e3, HOUR = 60 * MIN, DAY = 24 * HOUR;

module.exports = function initDmGuard({ DATA_DIR, log }) {
  const FILE = path.join(DATA_DIR, 'dm-guard.json');
  let st = { sent: [], pausedUntil: 0 };
  try { st = { ...st, ...JSON.parse(fs.readFileSync(FILE, 'utf8')) }; } catch {}
  const perUser = new Map(), closed = new Map();
  const save = () => { try { fs.writeFileSync(FILE, JSON.stringify(st)); } catch (e) { log('dmguard-save', e.message); } };
  const block = (why) => Object.assign(new Error('dm-guard: ' + why), { dmGuard: true });

  function reserve(uid) {
    const now = Date.now();
    if (now < st.pausedUntil) throw block('paused');
    if ((closed.get(uid) || 0) > now) throw block('closed');
    st.sent = st.sent.filter((t) => now - t < DAY);
    const within = (ms) => st.sent.filter((t) => now - t < ms).length;
    const mine = (perUser.get(uid) || []).filter((t) => now - t < 10 * MIN);
    if (within(MIN) >= 5 || within(HOUR) >= 30 || st.sent.length >= 100 || mine.length >= 3) throw block('limit');
    mine.push(now); perUser.set(uid, mine); st.sent.push(now); save();
  }

  for (const proto of [User.prototype, GuildMember.prototype]) {
    const original = proto.send;
    proto.send = async function guardedSend(options) {
      reserve(this.id);
      try { return await original.call(this, options); }
      catch (e) {
        if (e.code === 50007) closed.set(this.id, Date.now() + DAY); // الخاص مغلق: لا تعيد المحاولة
        if (e.code === 40003 || e.code === 20026) { st.pausedUntil = Date.now() + DAY; save(); log('dm-guard: ديسكورد حذّر، الخاص متوقف 24 ساعة', e.code); }
        throw e;
      }
    };
  }
  setInterval(() => { const now = Date.now(); for (const [k, a] of perUser) if (now - a.at(-1) > 10 * MIN) perUser.delete(k); for (const [k, t] of closed) if (t < now) closed.delete(k); }, HOUR).unref();
};
