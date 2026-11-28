'use strict';
/* ═════════════ نظام القيف اواي (giveaway.js) ═════════════
 *  الأوامر: gstart gend greroll gcancel glist gentries
 *  - الاشتراك بزر (اضغط مرة للدخول ومرة ثانية للخروج)
 *  - ينتهي تلقائياً بالوقت المحدد (حتى لو انطفى البوت وشتغل، ينسحب عند التشغيل)
 *  - شرط رتبة اختياري: منشن رتبة داخل أمر gstart
 * البيانات: data/giveaways.json
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { ButtonBuilder, ButtonStyle, ActionRowBuilder, Events, MessageFlags, PermissionFlagsBits: P } = require('discord.js');

module.exports = function initGiveaway(a) {
  const { client, DATA_DIR, log, DEFS, CATS, RUN, card, payload, say, failR, okR, COLOR, ts, saveLater } = a;
  const row = (...c) => new ActionRowBuilder().addComponents(...c);
  const MAX_ACTIVE = 10;

  /* ───────────── التخزين ───────────── */
  const FILE = path.join(DATA_DIR, 'giveaways.json');
  let db = {};
  try { db = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { db = {}; }
  const G = (gid) => (db[gid] ||= {});
  const save = () => saveLater('giveaways', FILE, () => db, 800);

  /* ───────────── أدوات ───────────── */
  const UNITS = { s: 1e3, 'ث': 1e3, m: 6e4, 'د': 6e4, h: 36e5, 'س': 36e5, d: 864e5, 'ي': 864e5, w: 6048e5, 'أ': 6048e5 };
  const parseDur = (t) => { const m = /^(\d{1,5})(s|m|h|d|w|ث|د|س|ي|أ)$/.exec(String(t || '').toLowerCase()); return m ? Number(m[1]) * UNITS[m[2]] : 0; };
  const human = (ms) => {
    const s = Math.round(ms / 1000), d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
    return [d && `${d} يوم`, h && `${h} ساعة`, m && `${m} دقيقة`, (!d && !h && !m && x) && `${x} ثانية`].filter(Boolean).join(' و ') || '1 ثانية';
  };
  const usage = (msg, key) => failR(msg, `:ic-warn: **الاستخدام:** \`${DEFS[key].usage}\``);
  const shuffle = (arr) => { const x = [...arr]; for (let i = x.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [x[i], x[j]] = [x[j], x[i]]; } return x; };
  const find = (gid, id, want) => {
    const all = Object.values(G(gid));
    if (id) return G(gid)[id] || null;
    const list = all.filter((g) => (want === 'active' ? !g.ended : g.ended)).sort((p, q) => q.createdAt - p.createdAt);
    return list[0] || null;
  };

  /* ───────────── بناء الرسالة ───────────── */
  const joinBtn = (g, dis = false) => new ButtonBuilder().setCustomId(`gw:join:${g.id}`)
    .setLabel(g.ended ? `انتهى • ${g.entries.length} مشارك` : `🎉 اشترك (${g.entries.length})`)
    .setStyle(g.ended ? ButtonStyle.Secondary : ButtonStyle.Success).setDisabled(dis || g.ended);
  function view(g) {
    const lines = [
      `:ic-trophy: **الجائزة:** ${g.prize}`,
      `:ic-users: **عدد الفائزين:** ${g.winners}`,
      `:ic-user: **المنظم:** <@${g.hostId}>`,
    ];
    if (g.reqRole) lines.push(`:ic-lock: **الشرط:** رتبة <@&${g.reqRole}>`);
    if (!g.ended) {
      lines.push(`:ic-hourglass: **ينتهي:** ${ts(g.endsAt)} • ${ts(g.endsAt, 'R')}`, '', '-# اضغط الزر للاشتراك، واضغط مرة ثانية للانسحاب');
      return payload(card({ color: COLOR.main, title: ':ic-party: قيف اواي', head: `**${g.prize}**`, lines, rows: [row(joinBtn(g))], footer: `المشاركين: ${g.entries.length}` }));
    }
    const w = g.winnersList?.length ? g.winnersList.map((id) => `<@${id}>`).join('، ') : 'ما كان في مشاركين كفاية 😔';
    lines.push(`:ic-crown: **الفائزون:** ${w}`, `:ic-calendar: **انتهى:** ${ts(g.endedAt)}`);
    return payload(card({ color: g.cancelled ? COLOR.off : COLOR.ok, title: g.cancelled ? ':ic-cross: قيف اواي ملغي' : ':ic-party: انتهى القيف اواي', head: `**${g.prize}**`, lines, rows: [row(joinBtn(g, true))], footer: `المشاركين: ${g.entries.length}` }));
  }
  async function fetchMsg(g) {
    const ch = await client.channels.fetch(g.channelId).catch(() => null);
    return ch?.isTextBased() ? { ch, m: await ch.messages.fetch(g.messageId).catch(() => null) } : { ch: null, m: null };
  }
  const pending = new Set();
  function refresh(g) { // تحديث عداد المشاركين (مجمّع كل 3 ثواني)
    if (pending.has(g.id)) return;
    pending.add(g.id);
    setTimeout(async () => { pending.delete(g.id); const { m } = await fetchMsg(g); m?.edit(view(g)).catch(() => {}); }, 3000).unref?.();
  }

  /* ───────────── السحب ───────────── */
  async function pickWinners(g, n, exclude = []) {
    const guild = client.guilds.cache.get(g.guildId);
    const pool = shuffle(g.entries.filter((id) => !exclude.includes(id)));
    const out = [];
    for (const id of pool) {
      if (out.length >= n) break;
      const mem = guild ? await guild.members.fetch(id).catch(() => null) : null;
      if (!mem) continue;                                   // خرج من السيرفر
      if (g.reqRole && !mem.roles.cache.has(g.reqRole)) continue; // فقد الرتبة المطلوبة
      out.push(id);
    }
    return out;
  }
  async function announce(g, ch, reroll = false) {
    if (!ch) return;
    const text = g.winnersList.length
      ? `🎉 ${reroll ? 'فائزون جدد' : 'مبروك'} ${g.winnersList.map((id) => `<@${id}>`).join('، ')}! فزتوا بـ **${g.prize}**`
      : `😔 انتهى القيف اواي على **${g.prize}** وما كان في مشاركين كفاية.`;
    await ch.send({ content: text, allowedMentions: { users: g.winnersList }, reply: { messageReference: g.messageId, failIfNotExists: false } }).catch(() => {});
  }
  async function finish(g, { cancelled = false } = {}) {
    if (g.ended) return;
    g.ended = true; g.endedAt = Date.now(); g.cancelled = cancelled;
    g.winnersList = cancelled ? [] : await pickWinners(g, g.winners);
    save();
    const { ch, m } = await fetchMsg(g);
    await m?.edit(view(g)).catch(() => {});
    if (!cancelled) await announce(g, ch);
  }
  async function sweep() {
    const now = Date.now();
    for (const [gid, gd] of Object.entries(db)) { // تنظيف: القيف اواي المنتهي يبقى 14 يوم (لإعادة السحب) ثم يُحذف
      let dirty = false;
      for (const [id, g] of Object.entries(gd)) if (g.ended && now - (g.endedAt || 0) > 14 * 864e5) { delete gd[id]; dirty = true; }
      if (!Object.keys(gd).length) { delete db[gid]; dirty = true; }
      if (dirty) save();
    }
    for (const gd of Object.values(db)) for (const g of Object.values(gd)) {
      if (!g.ended && g.endsAt <= now) await finish(g).catch((e) => log('giveaway', e.message));
    }
  }
  client.once(Events.ClientReady, () => { sweep().catch(() => {}); });
  setInterval(() => sweep().catch((e) => log('giveaway', e.message)), 5000).unref?.();

  /* ───────────── زر الاشتراك ───────────── */
  client.on(Events.InteractionCreate, async (i) => {
    try {
      if (!i.isButton() || !i.customId.startsWith('gw:join:')) return;
      const g = db[i.guildId]?.[i.customId.slice(8)];
      const reply = (t) => i.reply({ content: t, flags: MessageFlags.Ephemeral }).catch(() => {});
      if (!g || g.ended || g.endsAt <= Date.now()) return void (await reply('❌ هذا القيف اواي انتهى.'));
      if (g.reqRole && !i.member.roles.cache.has(g.reqRole)) return void (await reply(`🔒 تحتاج رتبة <@&${g.reqRole}> للاشتراك.`));
      const k = g.entries.indexOf(i.user.id);
      if (k >= 0) g.entries.splice(k, 1); else g.entries.push(i.user.id);
      save(); refresh(g);
      await reply(k >= 0 ? '↩️ تم سحب مشاركتك.' : `✅ تم تسجيل مشاركتك! حظ موفق 🎉`);
    } catch (e) { log('giveaway-btn', e.message); }
  });

  /* ═════════════ التعريفات ═════════════ */
  const MG = { perm: P.ManageGuild, permName: 'Manage Server' };
  Object.assign(DEFS, {
    gstart: { cat: 'giveaway', icon: 'party', title: 'بدء قيف اواي', desc: 'يبدأ قيف اواي بالروم الحالي. المدة مثل `10m` `2h` `1d`، وعدد الفائزين رقم (مثل `2`). منشن رتبة داخل الأمر لو تبي تشترطها.', usage: '!gstart <المدة> <عدد الفائزين> <الجائزة> [@رتبة مطلوبة]', ...MG, cd: 5 },
    gend: { cat: 'giveaway', icon: 'trophy', title: 'إنهاء قيف اواي', desc: 'ينهي القيف اواي فوراً ويسحب الفائزين. بدون آيدي ينهي آخر قيف اواي شغال.', usage: '!gend [آيدي الرسالة]', ...MG, cd: 3 },
    greroll: { cat: 'giveaway', icon: 'refresh', title: 'إعادة السحب', desc: 'يسحب فائزين جدد من قيف اواي منتهي. بدون آيدي يعيد آخر قيف اواي منتهي.', usage: '!greroll [آيدي الرسالة] [عدد الفائزين]', ...MG, cd: 3 },
    gcancel: { cat: 'giveaway', icon: 'cross', title: 'إلغاء قيف اواي', desc: 'يلغي القيف اواي بدون فائزين.', usage: '!gcancel [آيدي الرسالة]', ...MG, cd: 3 },
    glist: { cat: 'giveaway', icon: 'scroll', title: 'قائمة القيف اواي', desc: 'يعرض القيف اواي الشغالة حالياً بالسيرفر.', usage: '!glist', perm: null, cd: 8 },
    gentries: { cat: 'giveaway', icon: 'users', title: 'مشاركين القيف اواي', desc: 'يعرض عدد ومنشنات المشاركين بالقيف اواي.', usage: '!gentries [آيدي الرسالة]', ...MG, cd: 5 },
  });
  CATS.giveaway = { icon: 'party', name: 'القيف اواي', desc: 'بدء • إنهاء • إعادة سحب • قائمة', order: ['gstart', 'gend', 'greroll', 'gcancel', 'glist', 'gentries'] };

  /* ═════════════ الأوامر ═════════════ */
  RUN.gstart = async (msg, args) => {
    const rest = [...args];
    const ri = rest.findIndex((x) => /^<@&\d{17,20}>$/.test(x));
    const reqRole = ri >= 0 ? /\d{17,20}/.exec(rest.splice(ri, 1)[0])[0] : null;
    const dur = parseDur(rest[0]), winners = parseInt(rest[1], 10), prize = rest.slice(2).join(' ').trim();
    if (!dur || !winners || !prize) return void (await usage(msg, 'gstart'));
    if (dur < 10e3 || dur > 60 * 864e5) return void (await failR(msg, ':ic-warn: المدة لازم تكون بين 10 ثواني و60 يوم.'));
    if (winners < 1 || winners > 20) return void (await failR(msg, ':ic-warn: عدد الفائزين من 1 إلى 20.'));
    if (reqRole && !msg.guild.roles.cache.has(reqRole)) return void (await failR(msg, ':ic-cross: ما لقيت الرتبة.'));
    if (Object.values(G(msg.guild.id)).filter((x) => !x.ended).length >= MAX_ACTIVE) return void (await failR(msg, `:ic-warn: وصلت الحد الأقصى (${MAX_ACTIVE}) قيف اواي شغالة.`));
    const g = { id: '', guildId: msg.guild.id, channelId: msg.channelId, messageId: '', prize: prize.slice(0, 200), winners, hostId: msg.author.id, endsAt: Date.now() + dur, createdAt: Date.now(), reqRole, entries: [], ended: false, winnersList: [] };
    const sent = await msg.channel.send(view(g)).catch(() => null);
    if (!sent) return void (await failR(msg, ':ic-cross: ما أقدر أرسل بهذا الروم (تحقق من صلاحيات البوت).'));
    g.id = g.messageId = sent.id;
    await sent.edit(view(g)).catch(() => {}); // الزر يحتاج الآيدي النهائي
    G(msg.guild.id)[g.id] = g; save();
    msg.delete().catch(() => okR(msg));
  };
  RUN.gend = async (msg, args) => {
    const g = find(msg.guild.id, args[0], 'active');
    if (!g || g.ended) return void (await failR(msg, ':ic-warn: ما لقيت قيف اواي شغال.'));
    await finish(g); await okR(msg);
  };
  RUN.gcancel = async (msg, args) => {
    const g = find(msg.guild.id, args[0], 'active');
    if (!g || g.ended) return void (await failR(msg, ':ic-warn: ما لقيت قيف اواي شغال.'));
    await finish(g, { cancelled: true }); await okR(msg);
  };
  RUN.greroll = async (msg, args) => {
    const idArg = /^\d{17,20}$/.test(args[0] || '') ? args[0] : null;
    const n = parseInt(idArg ? args[1] : args[0], 10) || null;
    const g = find(msg.guild.id, idArg, 'ended');
    if (!g || !g.ended || g.cancelled) return void (await failR(msg, ':ic-warn: ما لقيت قيف اواي منتهي لإعادة سحبه.'));
    const w = await pickWinners(g, Math.min(n || g.winners, 20), g.winnersList);
    if (!w.length) return void (await failR(msg, ':ic-warn: ما بقى مشاركين مؤهلين للسحب.'));
    g.winnersList = w; save();
    const { ch, m } = await fetchMsg(g);
    await m?.edit(view(g)).catch(() => {});
    await announce(g, ch, true); await okR(msg);
  };
  RUN.glist = async (msg) => {
    const list = Object.values(G(msg.guild.id)).filter((x) => !x.ended).sort((p, q) => p.endsAt - q.endsAt);
    if (!list.length) return void (await say(msg, 'glist', payload(card({ color: COLOR.off, title: ':ic-scroll: القيف اواي', head: 'ما في قيف اواي شغال حالياً.' }))));
    const lines = list.map((g) => `• **${g.prize.slice(0, 60)}** — ${g.entries.length} مشارك • ينتهي ${ts(g.endsAt, 'R')} • https://discord.com/channels/${g.guildId}/${g.channelId}/${g.messageId}`);
    await say(msg, 'glist', payload(card({ title: ':ic-party: القيف اواي الشغالة', lines })));
  };
  RUN.gentries = async (msg, args) => {
    const g = find(msg.guild.id, args[0], 'active') || find(msg.guild.id, args[0], 'ended');
    if (!g) return void (await failR(msg, ':ic-warn: ما لقيت القيف اواي.'));
    const shown = g.entries.slice(0, 40).map((id) => `<@${id}>`).join(' ') || 'لا أحد بعد';
    await say(msg, 'gentries', payload(card({ title: ':ic-users: المشاركين', head: `**${g.prize}** — ${g.entries.length} مشارك`, lines: [shown + (g.entries.length > 40 ? `\n-# و${g.entries.length - 40} آخرين…` : '')] })));
  };

  return { count: 0, purge: (gid) => { delete db[gid]; save(); } };
};
