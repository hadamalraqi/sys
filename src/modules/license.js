'use strict';
/**
 * نظام التفعيل (License Gate)
 * ──────────────────────────────────────────────────────────────
 * - أي سيرفر جديد: البوت ما يشتغل فيه إلا بعد التفعيل (دفع أو من الدعم).
 * - عند دخول البوت: رسالة بخاص صاحب السيرفر «تريد تفعيل البوت؟ نعم/لا».
 * - نعم ← طرق الدفع (ماستر • آسيا سيل • زين • جوجل بلاي) ← صورة التحويل ← «تم التحويل».
 * - الطلب يوصل لروم الدعم (ORDERS_CHANNEL_ID) مع الصورة وزرّي «تفعيل / إلغاء».
 * - بعد الموافقة يشتغل البوت تلقائياً بالسيرفر بشكل طبيعي.
 *
 * طريقة الحجب: نلفّ client.emit — أي حدث تابع لسيرفر غير مفعّل ما يوصل لبقية معالجات البوت.
 * البيانات: data/licenses.json  •  صور الإثبات: data/proofs/
 *
 * متغيرات البيئة (env):
 *   ORDERS_CHANNEL_ID   روم استقبال الطلبات (إجباري)
 *   SUPPORT_IDS         آيديات الدعم المسموح لهم بالموافقة والأوامر (مفصولة بفاصلة)
 *   FREE_GUILD_IDS      سيرفرات مفعّلة دائماً (مثل سيرفر الدعم) (مفصولة بفاصلة)
 *   LICENSE_GRANDFATHER=1  أول تشغيل فقط: فعّل كل السيرفرات الحالية مجاناً
 *   PAY_MASTER / PAY_ASIACELL / PAY_ZAIN   لتغيير أرقام الدفع بدون تعديل الكود
 *   LICENSE_PRICE       نص السعر يظهر للعميل (اختياري)
 */
const fs = require('fs');
const path = require('path');
const EventEmitter = require('events');
const {
  Guild, Events, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, AttachmentBuilder, PermissionFlagsBits: P,
} = require('discord.js');

const EPHEMERAL = 64;
const csv = (s) => String(s || '').split(/[\s,]+/).filter(Boolean);
const fmtErr = (e) => e?.message || String(e);

const METHODS = {
  master: { label: 'ماستر كارد', emoji: '💳', kind: 'transfer', num: () => process.env.PAY_MASTER || '5109412816' },
  asia: { label: 'آسيا سيل', emoji: '📱', kind: 'transfer', num: () => process.env.PAY_ASIACELL || '07716659846' },
  zain: { label: 'زين كاش', emoji: '📲', kind: 'transfer', num: () => process.env.PAY_ZAIN || '07885847840' },
  gplay: { label: 'جوجل بلاي', emoji: '🎁', kind: 'card', num: () => null },
};

module.exports = function initLicense({ client, log, DATA_DIR }) {
  const FILE = path.join(DATA_DIR, 'licenses.json');
  const PROOF_DIR = path.join(DATA_DIR, 'proofs');
  fs.mkdirSync(PROOF_DIR, { recursive: true });

  /* ───────────── التخزين ───────────── */
  let fresh = !fs.existsSync(FILE);
  let db = { guilds: {}, orders: {}, seq: 0 };
  try { db = { ...db, ...JSON.parse(fs.readFileSync(FILE, 'utf8')) }; } catch {}
  let st;
  const save = () => {
    clearTimeout(st);
    st = setTimeout(() => {
      try { fs.writeFileSync(FILE + '.tmp', JSON.stringify(db)); fs.renameSync(FILE + '.tmp', FILE); } catch (e) { log('license-save', fmtErr(e)); }
    }, 300);
  };
  const saveNow = () => { clearTimeout(st); try { fs.writeFileSync(FILE + '.tmp', JSON.stringify(db)); fs.renameSync(FILE + '.tmp', FILE); } catch (e) { log('license-save', fmtErr(e)); } };

  const FREE = new Set(csv(process.env.FREE_GUILD_IDS));
  const SUPPORT = new Set(csv(process.env.SUPPORT_IDS));
  let ordersGuildId = null; // سيرفر روم الطلبات: مفعّل دائماً
  const isSupport = (uid) => SUPPORT.has(uid);

  /* ───────────── الحالة ───────────── */
  function isActive(gid) {
    if (!gid) return true;
    if (FREE.has(gid) || gid === ordersGuildId) return true;
    const r = db.guilds[gid];
    return !!(r?.active && (!r.until || r.until > Date.now()));
  }
  function activate(g, by, extra = {}) {
    const gid = g.id ?? g;
    const was = isActive(gid);
    const r = (db.guilds[gid] ||= {});
    Object.assign(r, { active: true, by, at: Date.now(), name: g.name || r.name, until: extra.until || null, method: extra.method || r.method || null });
    delete r.declined;
    saveNow();
    if (!was) {
      const guild = client.guilds.cache.get(gid);
      if (guild) setImmediate(() => { try { origEmit(Events.GuildCreate, guild); } catch (e) { log('license-replay', fmtErr(e)); } }); // كأنه دخل للتو: يشغّل كل تهيئة البوت
    }
  }
  function revoke(gid, by) {
    const r = (db.guilds[gid] ||= {});
    r.active = false; r.revokedBy = by; r.revokedAt = Date.now();
    saveNow();
  }

  /* ───────────── حجب الأحداث ───────────── */
  const bus = new EventEmitter(); bus.setMaxListeners(0);
  const BUS_EVENTS = new Set([Events.ClientReady, Events.GuildCreate, Events.MessageCreate, Events.InteractionCreate]);
  const PASS_ALWAYS = new Set([Events.GuildDelete, Events.Error, Events.Warn, Events.Debug, 'shardDisconnect', 'shardReconnecting', 'shardReady', 'shardResume', 'shardError', 'invalidated', 'rateLimit']);

  function gidOf(args) {
    for (const a of args) {
      if (!a || typeof a !== 'object') continue;
      if (a instanceof Guild) return a.id;
      const id = a.guildId || a.guild?.id || a.channel?.guildId || a.message?.guildId || a.thread?.guildId;
      if (id) return id;
    }
    return null;
  }

  const origEmit = client.emit.bind(client);
  client.emit = function licensedEmit(event, ...args) {
    if (BUS_EVENTS.has(event)) { try { bus.emit(event, ...args); } catch (e) { log('license-bus', fmtErr(e)); } }
    if (PASS_ALWAYS.has(event)) return origEmit(event, ...args);
    const gid = gidOf(args);
    if (gid && !isActive(gid)) {
      if (event === Events.InteractionCreate) lockedNotice(args[0]);
      return false;
    }
    return origEmit(event, ...args);
  };
  client.licensed = (gid) => isActive(gid); // تستعمله الحلقات الخلفية (setInterval) لتخطّي السيرفرات غير المفعّلة

  function lockedNotice(i) {
    try {
      if (i?.customId?.startsWith?.('lic:') || !i?.isRepliable?.() || i.replied || i.deferred) return;
      i.reply({ content: '🔒 البوت غير مفعّل بهذا السيرفر. صاحب السيرفر وصلته رسالة تفعيل بالخاص، أو يكتب `!تفعيل` هنا.', flags: EPHEMERAL }).catch(() => {});
    } catch {}
  }

  /* ───────────── الرسائل ───────────── */
  const row = (...c) => new ActionRowBuilder().addComponents(...c);
  const btn = (id, label, style, emoji) => { const b = new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style); if (emoji) b.setEmoji(emoji); return b; };
  const priceLine = () => (process.env.LICENSE_PRICE ? `\n💰 **السعر:** ${process.env.LICENSE_PRICE}` : '');

  const offerBody = (g) => ({
    embeds: [new EmbedBuilder().setColor(0xe8642c).setTitle('🔒 تفعيل البوت')
      .setDescription(`تمت إضافة البوت إلى سيرفر **${g.name}**.\nالبوت لا يعمل إلا بعد التفعيل.${priceLine()}\n\n**هل تريد تفعيل البوت؟**`)],
    components: [row(btn(`lic:yes:${g.id}`, 'نعم، فعّل البوت', ButtonStyle.Success, '✅'), btn(`lic:no:${g.id}`, 'لا', ButtonStyle.Secondary, '✖️'))],
  });

  const methodsBody = (g) => ({
    embeds: [new EmbedBuilder().setColor(0xe8642c).setTitle('💳 اختر طريقة الدفع')
      .setDescription(`السيرفر: **${g.name || g.id}**${priceLine()}\n\nاختر طريقة الدفع المناسبة لك:`)],
    components: [row(...Object.entries(METHODS).map(([k, m]) => btn(`lic:pay:${g.id}:${k}`, m.label, ButtonStyle.Primary, m.emoji))),
      row(btn(`lic:no:${g.id}`, 'إلغاء', ButtonStyle.Secondary, '✖️'))],
  });

  const payBody = (o) => {
    const m = METHODS[o.method];
    const how = m.kind === 'card'
      ? `1️⃣ صوّر **بطاقة جوجل بلاي** بحيث يكون الكود واضح.\n2️⃣ أرسل الصورة هنا بالخاص.\n3️⃣ اضغط **تم التحويل**.`
      : `1️⃣ حوّل المبلغ إلى الرقم:\n\`\`\`${m.num()}\`\`\`\n2️⃣ أرسل **صورة التحويل** هنا بالخاص.\n3️⃣ اضغط **تم التحويل**.`;
    return {
      embeds: [new EmbedBuilder().setColor(0xe8642c).setTitle(`${m.emoji} الدفع عبر ${m.label}`)
        .setDescription(`السيرفر: **${o.guildName}**${priceLine()}\n\n${how}\n\n${o.proof ? '✅ تم استلام الصورة، اضغط **تم التحويل** لإرسال الطلب.' : '⏳ بانتظار صورة الإثبات…'}`)],
      components: [row(btn(`lic:done:${o.id}`, 'تم التحويل', ButtonStyle.Success, '✅'), btn(`lic:back:${o.guildId}`, 'تغيير الطريقة', ButtonStyle.Secondary, '↩️'), btn(`lic:no:${o.guildId}`, 'إلغاء', ButtonStyle.Danger, '✖️'))],
    };
  };

  /* ───────────── إرسال العرض لصاحب السيرفر ───────────── */
  async function sendOffer(g) {
    const r = (db.guilds[g.id] ||= {});
    r.name = g.name; r.offeredAt = Date.now(); save();
    const body = offerBody(g);
    try {
      const owner = await g.fetchOwner();
      await owner.user.send(body);
      return 'dm';
    } catch (e) { log('license-offer-dm', g.id, fmtErr(e)); }
    // الخاص مقفل ← نرسلها بروم بالسيرفر (الضغط لصاحب السيرفر فقط)
    try {
      const me = g.members.me;
      const ch = [g.systemChannel, ...g.channels.cache.filter((c) => c.isTextBased?.() && c.type === 0).values()]
        .find((c) => c && c.permissionsFor(me)?.has([P.ViewChannel, P.SendMessages, P.EmbedLinks]));
      if (ch) { await ch.send({ content: `<@${g.ownerId}>`, ...body, allowedMentions: { users: [g.ownerId] } }); return 'channel'; }
    } catch (e) { log('license-offer-ch', g.id, fmtErr(e)); }
    return null;
  }
  // طابور بسيط حتى لا نغرق ديسكورد بخواص دفعة وحدة
  const q = []; let qBusy = false;
  const enqueueOffer = (g) => { if (!q.some((x) => x.id === g.id)) q.push(g); if (qBusy) return; qBusy = true; (async () => { while (q.length) { await sendOffer(q.shift()).catch(() => {}); await new Promise((r) => setTimeout(r, 2500)); } qBusy = false; })(); };

  bus.on(Events.GuildCreate, (g) => { if (!isActive(g.id)) enqueueOffer(g); });
  bus.on(Events.ClientReady, () => {
    (async () => {
      const ch = await resolveOrdersChannel();
      ordersGuildId = ch?.guildId || null;
      if (!ch) log('license: ORDERS_CHANNEL_ID غير صحيح أو البوت ما يشوف الروم');
      if (fresh && process.env.LICENSE_GRANDFATHER === '1') {
        for (const g of client.guilds.cache.values()) { const r = (db.guilds[g.id] ||= {}); Object.assign(r, { active: true, by: 'grandfather', at: Date.now(), name: g.name }); }
        saveNow(); log(`license: grandfathered ${client.guilds.cache.size} guild(s)`);
      }
      fresh = false;
      // سيرفرات حالية غير مفعّلة ولم يُرسل لها عرض من قبل
      for (const g of client.guilds.cache.values()) if (!isActive(g.id) && !db.guilds[g.id]?.offeredAt && !db.guilds[g.id]?.declined) enqueueOffer(g);
    })().catch((e) => log('license-ready', fmtErr(e)));
  });

  async function resolveOrdersChannel() {
    const id = process.env.ORDERS_CHANNEL_ID; if (!id) return null;
    return client.channels.cache.get(id) || (await client.channels.fetch(id).catch(() => null));
  }

  /* ───────────── رسائل الخاص (استلام صورة الإثبات) + أوامر ───────────── */
  const lastDraft = (uid) => Object.values(db.orders).filter((o) => o.userId === uid && o.status === 'draft').sort((a, b) => b.updatedAt - a.updatedAt)[0];
  const cd = new Map();

  bus.on(Events.MessageCreate, async (msg) => {
    try {
      if (msg.author.bot) return;
      /* ── داخل DM: صورة الإثبات ── */
      if (!msg.guild) {
        const o = lastDraft(msg.author.id); if (!o) return;
        const att = msg.attachments.find((a) => /^image\//.test(a.contentType || '') || /\.(png|jpe?g|webp|gif|heic)$/i.test(a.name || ''));
        if (!att) return void (msg.attachments.size ? msg.reply('أرسل **صورة** (png / jpg) من فضلك.').catch(() => {}) : null);
        const res = await fetch(att.url); if (!res.ok) throw new Error('download ' + res.status);
        const buf = Buffer.from(await res.arrayBuffer());
        const ext = (/\.(png|jpe?g|webp|gif|heic)$/i.exec(att.name || '')?.[1] || 'png').toLowerCase();
        if (o.proof) fs.rmSync(path.join(PROOF_DIR, o.proof), { force: true });
        o.proof = `${o.id}.${ext}`; o.updatedAt = Date.now();
        fs.writeFileSync(path.join(PROOF_DIR, o.proof), buf); save();
        return void msg.reply({ content: '✅ استلمت الصورة. إذا خلصت اضغط **تم التحويل**.', components: [row(btn(`lic:done:${o.id}`, 'تم التحويل', ButtonStyle.Success, '✅'))] }).catch(() => {});
      }
      /* ── داخل سيرفر ── */
      const txt = msg.content.trim();
      const [cmd, ...a] = txt.split(/\s+/); const c = cmd.toLowerCase();
      if (c === '!تفعيل' || c === '!activate') {
        if (msg.author.id !== msg.guild.ownerId && !isSupport(msg.author.id)) return;
        if (isActive(msg.guild.id)) return void msg.reply('✅ البوت مفعّل بهذا السيرفر.').catch(() => {});
        if (Date.now() - (cd.get(msg.guild.id) || 0) < 30e3) return; cd.set(msg.guild.id, Date.now());
        const how = await sendOffer(msg.guild);
        return void msg.reply(how === 'dm' ? '📩 أرسلت لك رسالة التفعيل بالخاص.' : how === 'channel' ? '📩 أرسلت رسالة التفعيل هنا.' : '❌ ما قدرت أرسل لك. افتح الخاص وجرّب مرة ثانية.').catch(() => {});
      }
      if ((c === '!servers' || c === '!سيرفرات') && isSupport(msg.author.id)) return void msg.reply({ ...panelBody(0), allowedMentions: { parse: [], repliedUser: false } }).catch(() => {});
      if (c === '!lic' && isSupport(msg.author.id)) return void (await supportCmd(msg, a));
    } catch (e) { log('license-msg', fmtErr(e)); }
  });

  async function supportCmd(msg, a) {
    const sub = (a[0] || '').toLowerCase(), gid = /^\d{17,20}$/.test(a[1] || '') ? a[1] : null;
    if (sub === 'grant' && gid) {
      const days = Number(a[2]); const g = client.guilds.cache.get(gid);
      activate(g || { id: gid }, msg.author.id, { until: days > 0 ? Date.now() + days * 864e5 : null, method: 'support' });
      return void msg.reply(`✅ تم تفعيل \`${gid}\` ${days > 0 ? `لمدة ${days} يوم` : 'بدون انتهاء'}.`);
    }
    if (sub === 'revoke' && gid) { revoke(gid, msg.author.id); return void msg.reply(`⛔ تم إيقاف \`${gid}\`.`); }
    if (sub === 'all') {
      let n = 0; for (const g of client.guilds.cache.values()) if (!isActive(g.id)) { activate(g, msg.author.id, { method: 'support' }); n++; }
      return void msg.reply(`✅ تم تفعيل ${n} سيرفر.`);
    }
    if (sub === 'info' && gid) { const r = db.guilds[gid]; return void msg.reply(r ? `\`\`\`json\n${JSON.stringify({ ...r, active: isActive(gid) }, null, 1)}\n\`\`\`` : 'ما في سجل لهذا السيرفر.'); }
    if (sub === 'list') {
      const lines = client.guilds.cache.map((g) => `${isActive(g.id) ? '🟢' : '🔴'} ${g.name} — \`${g.id}\``);
      return void msg.reply({ content: lines.join('\n').slice(0, 1900) || 'لا يوجد.', allowedMentions: { parse: [] } });
    }
    return void msg.reply('`!servers` لوحة السيرفرات • `!lic grant <id> [أيام]` • `!lic revoke <id>` • `!lic info <id>` • `!lic list` • `!lic all`');
  }

  /* ───────────── لوحة الدعم: كل السيرفرات + تفعيل/إيقاف بزر (!servers) ───────────── */
  const PAGE = 10;
  const sortedGuilds = () => [...client.guilds.cache.values()].sort((a, b) => (isActive(a.id) - isActive(b.id)) || String(a.name).localeCompare(String(b.name)));
  const statusText = (g) => {
    const r = db.guilds[g.id] || {};
    if (!isActive(g.id)) return '🔴 غير مفعّل';
    if (FREE.has(g.id) || g.id === ordersGuildId) return '🟢 مفعّل (مجاني دائم)';
    return `🟢 مفعّل${r.method ? ` • ${METHODS[r.method]?.label || r.method}` : ''}${r.until ? ` • ينتهي <t:${Math.floor(r.until / 1000)}:R>` : ''}`;
  };
  function panelBody(page = 0, sel = null) {
    const all = sortedGuilds(), pages = Math.max(1, Math.ceil(all.length / PAGE));
    page = Math.min(Math.max(0, page), pages - 1);
    const list = all.slice(page * PAGE, (page + 1) * PAGE);
    const e = new EmbedBuilder().setColor(0xe8642c).setTitle('🛰️ سيرفرات البوت')
      .setDescription(list.map((g) => `${isActive(g.id) ? '🟢' : '🔴'} **${g.name}** — \`${g.id}\` • ${g.memberCount} عضو`).join('\n') || 'لا يوجد سيرفرات.')
      .setFooter({ text: `صفحة ${page + 1}/${pages} • مفعّل ${all.filter((g) => isActive(g.id)).length} من ${all.length}` });
    const comps = [];
    if (list.length) comps.push(row(new StringSelectMenuBuilder().setCustomId(`lic:sel:${page}`).setPlaceholder('اختر سيرفر لتفعيله أو إيقافه…')
      .addOptions(list.map((g) => ({ label: String(g.name).slice(0, 100) || g.id, value: g.id, description: `${isActive(g.id) ? 'مفعّل' : 'غير مفعّل'} • ${g.memberCount} عضو`, emoji: isActive(g.id) ? '🟢' : '🔴', default: g.id === sel })))));
    const g = sel && client.guilds.cache.get(sel);
    if (g) {
      e.addFields({ name: 'المحدد', value: `**${g.name}** \`${g.id}\`\nالحالة: ${statusText(g)}\nالمالك: <@${g.ownerId}>` });
      const locked = FREE.has(g.id) || g.id === ordersGuildId;
      comps.push(row(btn(`lic:on:${g.id}:${page}`, 'تفعيل مجاني', ButtonStyle.Success, '✅').setDisabled(isActive(g.id)), btn(`lic:off:${g.id}:${page}`, 'إيقاف', ButtonStyle.Danger, '⛔').setDisabled(!isActive(g.id) || locked)));
    }
    comps.push(row(btn(`lic:pg:${page - 1}`, 'السابق', ButtonStyle.Secondary, '◀️').setDisabled(page <= 0), btn(`lic:pg:${page + 1}`, 'التالي', ButtonStyle.Secondary, '▶️').setDisabled(page >= pages - 1)));
    return { embeds: [e], components: comps };
  }
  const mayAdmin = (i) => (SUPPORT.size ? isSupport(i.user.id) : !!i.memberPermissions?.has(P.ManageGuild));

  /* ───────────── الأزرار ───────────── */
  const mayAct = (i, gid) => {
    if (isSupport(i.user.id)) return true;
    const g = client.guilds.cache.get(gid);
    return !!g && g.ownerId === i.user.id;
  };
  const guildInfo = (gid) => { const g = client.guilds.cache.get(gid); return { id: gid, name: g?.name || db.guilds[gid]?.name || gid }; };

  bus.on(Events.InteractionCreate, async (i) => {
    if (!i.customId?.startsWith?.('lic:') || !(i.isButton?.() || i.isStringSelectMenu?.())) return;
    try {
      const [, act, x, y] = i.customId.split(':');
      const deny = (t) => i.reply({ content: t, flags: EPHEMERAL }).catch(() => {});

      /* ── لوحة الدعم (!servers) ── */
      if (['sel', 'pg', 'on', 'off'].includes(act)) {
        if (!mayAdmin(i)) return void deny('⛔ هذه اللوحة للدعم فقط.');
        if (act === 'pg') return void i.update(panelBody(Number(x))).catch(() => {});
        if (act === 'sel') return void i.update(panelBody(Number(x), i.values[0])).catch(() => {});
        const g = client.guilds.cache.get(x); if (!g) return void deny('البوت مو موجود بهذا السيرفر.');
        if (act === 'on') {
          activate(g, i.user.id, { method: 'support' });
          client.users.fetch(g.ownerId).then((u) => u.send({ embeds: [new EmbedBuilder().setColor(0x2ecc71).setTitle('🎉 تم تفعيل البوت').setDescription(`البوت الآن يعمل بسيرفر **${g.name}** بشكل طبيعي.`)] })).catch(() => {});
        } else revoke(g.id, i.user.id);
        return void i.update(panelBody(Number(y), g.id)).catch(() => {});
      }

      /* ── من الدعم: قبول / رفض ── */
      if (act === 'ok' || act === 'rej') return void (await review(i, act, x));

      /* ── من العميل ── */
      if (act === 'done') {
        const o = db.orders[x]; if (!o) return void deny('الطلب غير موجود.');
        if (o.userId !== i.user.id) return void deny('هذا الطلب مو لك.');
        if (o.status !== 'draft') return void deny('هذا الطلب أُرسل مسبقاً.');
        if (!o.proof) return void deny('📷 أرسل **صورة التحويل** هنا بالخاص أولاً، بعدها اضغط تم التحويل.');
        await i.deferUpdate().catch(() => {});
        const ok = await submitOrder(o);
        const embed = new EmbedBuilder().setColor(ok ? 0x2ecc71 : 0xe74c3c).setTitle(ok ? '📨 تم إرسال طلبك' : '⚠️ تعذّر إرسال الطلب')
          .setDescription(ok ? `طلب تفعيل **${o.guildName}** وصل للدعم وبانتظار المراجعة.\nراح يوصلك إشعار بالخاص أول ما يتفعّل.` : 'صار خطأ بإرسال الطلب للدعم، حاول مرة ثانية بعد قليل أو تواصل مع الدعم.');
        return void i.message.edit({ embeds: [embed], components: ok ? [] : [row(btn(`lic:done:${o.id}`, 'إعادة المحاولة', ButtonStyle.Primary, '🔁'))] }).catch(() => {});
      }

      const gid = x;
      if (!mayAct(i, gid)) return void deny('هذا الزر لصاحب السيرفر فقط.');
      const gi = guildInfo(gid);

      if (act === 'no') {
        (db.guilds[gid] ||= {}).declined = Date.now(); save();
        const body = { embeds: [new EmbedBuilder().setColor(0x95a5a6).setTitle('تم الإلغاء').setDescription('البوت بقي غير مفعّل. تقدر تفعّله بأي وقت بكتابة `!تفعيل` داخل السيرفر.')], components: [] };
        return void i.update(body).catch(() => {});
      }
      if (act === 'yes' || act === 'back') {
        if (db.guilds[gid]?.declined) { delete db.guilds[gid].declined; save(); }
        if (i.inGuild()) { // الزر ضغط بالروم ← نكمل بالخاص عشان الصورة
          try { await i.user.send(methodsBody(gi)); return void i.reply({ content: '📩 كمّلنا بالخاص، شيّك رسائلك.', flags: EPHEMERAL }).catch(() => {}); }
          catch { return void deny('❌ خاصك مقفل. افتح الرسائل الخاصة من إعدادات الخصوصية ثم اضغط مرة ثانية.'); }
        }
        return void i.update(methodsBody(gi)).catch(() => {});
      }
      if (act === 'pay') {
        if (!METHODS[y]) return;
        if (i.inGuild()) return void deny('كمّل من الرسائل الخاصة.');
        // طلب مسودة جديد (نلغي أي مسودة قديمة لنفس السيرفر)
        for (const o of Object.values(db.orders)) if (o.userId === i.user.id && o.guildId === gid && o.status === 'draft') { if (o.proof) fs.rmSync(path.join(PROOF_DIR, o.proof), { force: true }); delete db.orders[o.id]; }
        const id = String(++db.seq);
        const o = db.orders[id] = { id, guildId: gid, guildName: gi.name, userId: i.user.id, userTag: i.user.tag || i.user.username, method: y, status: 'draft', proof: null, createdAt: Date.now(), updatedAt: Date.now() };
        save();
        return void i.update(payBody(o)).catch(() => {});
      }
    } catch (e) { log('license-btn', fmtErr(e)); i.reply?.({ content: '⚠️ صار خطأ، حاول مرة ثانية.', flags: EPHEMERAL }).catch(() => {}); }
  });

  /* ───────────── إرسال الطلب لروم الدعم ───────────── */
  async function submitOrder(o) {
    try {
      const ch = await resolveOrdersChannel();
      if (!ch?.isTextBased?.()) { log('license: orders channel missing'); return false; }
      const m = METHODS[o.method];
      const ts = Math.floor(Date.now() / 1000);
      const file = path.join(PROOF_DIR, o.proof);
      const files = fs.existsSync(file) ? [new AttachmentBuilder(file, { name: o.proof })] : [];
      const embed = new EmbedBuilder().setColor(0xf1c40f).setTitle(`🧾 طلب تفعيل #${o.id}`)
        .addFields(
          { name: 'السيرفر', value: `${o.guildName}\n\`${o.guildId}\``, inline: true },
          { name: 'طريقة الدفع', value: `${m.emoji} ${m.label}`, inline: true },
          { name: 'الشخص', value: `<@${o.userId}>\n${o.userTag}\n\`${o.userId}\``, inline: true },
          { name: 'الوقت', value: `<t:${ts}:F>\n<t:${ts}:R>` },
        );
      if (files.length) embed.setImage(`attachment://${o.proof}`);
      const sent = await ch.send({ embeds: [embed], files, components: [row(btn(`lic:ok:${o.id}`, 'تفعيل', ButtonStyle.Success, '✅'), btn(`lic:rej:${o.id}`, 'إلغاء', ButtonStyle.Danger, '❌'))], allowedMentions: { parse: [] } });
      Object.assign(o, { status: 'pending', submittedAt: Date.now(), staffMsg: sent.id, staffCh: ch.id }); save();
      return true;
    } catch (e) { log('license-submit', fmtErr(e)); return false; }
  }

  /* ───────────── قبول / رفض من الدعم ───────────── */
  async function review(i, act, id) {
    const o = db.orders[id];
    const deny = (t) => i.reply({ content: t, flags: EPHEMERAL }).catch(() => {});
    const allowed = SUPPORT.size ? isSupport(i.user.id) : !!i.memberPermissions?.has(P.ManageGuild);
    if (!allowed) return void deny('⛔ هذا الزر للدعم فقط.');
    if (!o) return void deny('الطلب غير موجود.');
    if (o.status !== 'pending') return void deny(`هذا الطلب تمت معالجته (${o.status === 'approved' ? 'مُفعَّل' : 'مرفوض'}).`);
    const approve = act === 'ok';
    o.status = approve ? 'approved' : 'rejected'; o.reviewedBy = i.user.id; o.reviewedAt = Date.now();
    if (approve) activate(guildInfo(o.guildId), i.user.id, { method: o.method }); else saveNow();
    const base = EmbedBuilder.from(i.message.embeds[0]).setColor(approve ? 0x2ecc71 : 0xe74c3c)
      .setTitle(`${approve ? '✅ تم التفعيل' : '❌ تم الإلغاء'} — طلب #${o.id}`)
      .addFields({ name: approve ? 'فعّله' : 'ألغاه', value: `<@${i.user.id}> • <t:${Math.floor(Date.now() / 1000)}:R>` });
    await i.update({ embeds: [base], components: [] }).catch((e) => log('license-review-edit', fmtErr(e)));
    // إشعار العميل
    try {
      const u = await client.users.fetch(o.userId);
      await u.send({ embeds: [new EmbedBuilder().setColor(approve ? 0x2ecc71 : 0xe74c3c)
        .setTitle(approve ? '🎉 تم تفعيل البوت' : '❌ تم رفض طلب التفعيل')
        .setDescription(approve ? `البوت الآن يعمل بسيرفر **${o.guildName}** بشكل طبيعي. شكراً لك!` : `طلب تفعيل **${o.guildName}** لم يُقبل (قد تكون الصورة غير واضحة أو التحويل غير موجود).\nتقدر تعيد المحاولة بكتابة \`!تفعيل\` داخل السيرفر أو تتواصل مع الدعم.`)] });
    } catch (e) { log('license-notify', fmtErr(e)); }
    // حذف صورة الإثبات بعد الرفض فقط (نحتفظ بها للمقبول للرجوع إليها)
    if (!approve && o.proof) { fs.rmSync(path.join(PROOF_DIR, o.proof), { force: true }); }
  }

  return { isActive, activate, revoke, db: () => db };
};
