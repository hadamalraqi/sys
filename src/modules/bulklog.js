'use strict';
/* ═════════════ لوق الحذف الجماعي (bulklog.js) ═════════════
 * عند حذف رسائل جماعي (!clear • !clearbots • بوت/مشرف ثاني) يسوي ملف .txt مرتب بالرسائل
 * ويرسله باللوق مع زر «عرض الرسائل» (يعرض الرسائل لمن عنده Manage Messages).
 * البيانات: data/bulklogs.json (آخر 60 سجل لمدة 7 أيام فقط — تنحذف تلقائياً)
 * أي أمر حذف يستدعي client.noteBulk(channelId, userId, [رسائل]) قبل الحذف ليُعرف الفاعل ويُحفظ المحتوى كاملاً.
 */
const fs = require('fs');
const path = require('path');
const { Events, ActionRowBuilder, ButtonBuilder, ButtonStyle, AttachmentBuilder, FileBuilder, MessageFlags, PermissionFlagsBits: P } = require('discord.js');

module.exports = function initBulkLog({ client, log, DATA_DIR }) {
  const FILE = path.join(DATA_DIR, 'bulklogs.json');
  const MAX_ENTRIES = 60, TTL = 7 * 864e5, MAX_TXT = 250 * 1024;
  let db = {};
  try { db = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { db = {}; }
  let saveT = null;
  const save = () => {
    clearTimeout(saveT);
    saveT = setTimeout(() => { try { fs.writeFileSync(FILE + '.tmp', JSON.stringify(db)); fs.renameSync(FILE + '.tmp', FILE); } catch (e) { log('bulklog-save', e.message); } }, 500);
  };
  function prune() {
    const now = Date.now();
    for (const [k, v] of Object.entries(db)) if (now - v.t > TTL) delete db[k];
    const keys = Object.keys(db).sort((a, b) => db[a].t - db[b].t);
    while (keys.length > MAX_ENTRIES) delete db[keys.shift()];
  }
  setInterval(() => { prune(); save(); }, 3600e3).unref?.();

  /* الفاعل + نسخة الرسائل (من الأوامر) — تبقى 60 ثانية فقط */
  const hints = new Map();
  client.noteBulk = (chId, userId, arr = []) => {
    const t0 = Date.now();
    hints.set(chId, {
      id: userId, t: t0,
      msgs: arr.map((m) => ({ id: m.id, t: m.createdTimestamp, aid: m.author?.id, an: m.author?.username, c: m.content || '', at: [...(m.attachments?.values?.() || [])].map((a) => [a.name, a.url]) })),
    });
    setTimeout(() => { if (hints.get(chId)?.t === t0) hints.delete(chId); }, 60000).unref?.();
  };
  const hintFor = (chId) => { const h = hints.get(chId); return h && Date.now() - h.t < 60000 ? h : null; };

  const pad = (n) => String(n).padStart(2, '0');
  const fmt = (ms) => { const d = new Date(ms); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())} UTC`; };

  /* items: [{ id, t, aid, an, c, at: [[name,url]] }] */
  function buildText({ guildName, guildId, channelName, channelId, byText, items, lang }) {
    items = [...items].sort((a, b) => (a.t || 0) - (b.t || 0));
    const en = lang === 'en';
    const head = en ? [
      '═══════════════ Deleted messages log ═══════════════',
      `Server  : ${guildName} (${guildId})`, `Channel : #${channelName} (${channelId})`, `By      : ${byText}`, `Count   : ${items.length}`, `Time    : ${fmt(Date.now())}`,
      '═══════════════════════════════════════════════════', '',
    ] : [
      '═══════════════ سجل الرسائل المحذوفة ═══════════════',
      `السيرفر : ${guildName} (${guildId})`,
      `الروم   : #${channelName} (${channelId})`,
      `المنفّذ : ${byText}`,
      `العدد   : ${items.length}`,
      `الوقت   : ${fmt(Date.now())}`,
      '═══════════════════════════════════════════════════', '',
    ];
    const body = items.map((m, i) => {
      const lines = [`[${i + 1}] ${m.t ? fmt(m.t) : (en ? 'unknown time' : 'وقت غير معروف')} | ${m.an || (en ? 'user' : 'مستخدم')} (${m.aid || '?'})`];
      const c = m.c == null ? (en ? '(content unavailable: sent before logging started)' : '(المحتوى غير متوفر: أُرسلت قبل ما يبدأ البوت بتسجيلها)') : (m.c || (en ? '(no text)' : '(بدون نص)'));
      lines.push(...String(c).split('\n').map((l) => `    ${l}`));
      for (const [n, u] of m.at || []) lines.push(`    📎 ${n}: ${u}`);
      return lines.join('\n');
    });
    let txt = head.join('\n') + '\n' + body.join('\n\n') + '\n';
    if (txt.length > MAX_TXT) txt = txt.slice(0, MAX_TXT) + '\n… (تم اقتطاع الباقي لكبر الحجم)\n';
    return txt;
  }

  /* يحفظ السجل ويرجع { file, button, att } لإضافتها لرسالة اللوق */
  function record({ g, channel, byText, items, lang }) {
    const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
    const txt = buildText({ guildName: g.name, guildId: g.id, channelName: channel.name || channel.id, channelId: channel.id, byText, items, lang });
    prune(); db[id] = { g: g.id, c: channel.id, t: Date.now(), n: items.length, txt }; save();
    const name = `deleted-messages-${id}.txt`;
    return {
      att: new AttachmentBuilder(Buffer.from(txt, 'utf8'), { name }),
      file: new FileBuilder().setURL(`attachment://${name}`),
      row: new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(`bl:v:${id}`).setLabel(lang === 'en' ? 'View messages' : 'عرض الرسائل').setEmoji('📜').setStyle(ButtonStyle.Primary)),
    };
  }

  client.on(Events.InteractionCreate, async (i) => {
    try {
      if (!i.isButton() || !i.customId.startsWith('bl:v:')) return;
      const reply = (o) => i.reply({ flags: MessageFlags.Ephemeral, ...o }).catch(() => {});
      if (!i.memberPermissions?.has(P.ManageMessages)) return void (await reply({ content: '⛔ تحتاج صلاحية Manage Messages لعرض الرسائل.' }));
      const e = db[i.customId.slice(5)];
      if (!e || e.g !== i.guildId) return void (await reply({ content: '⌛ انتهت صلاحية هذا السجل (يُحفظ 7 أيام فقط).' }));
      const preview = e.txt.length > 1800 ? e.txt.slice(0, 1800) + '\n…' : e.txt;
      await reply({ content: '```\n' + preview.replace(/```/g, "'''") + '\n```', files: [new AttachmentBuilder(Buffer.from(e.txt, 'utf8'), { name: 'messages.txt' })] });
    } catch (e) { log('bulklog-btn', e.message); }
  });

  return { record, hintFor };
};
