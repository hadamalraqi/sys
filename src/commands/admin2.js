'use strict';
/* ═════════════ أوامر إدارية جديدة (admin2.js) ═════════════
 * ملف مستقل: يُحمَّل من cmd.js بسطر واحد، وتظهر أوامره بلوحة !cmd و !help تلقائياً.
 *  فك جماعي (بتأكيد) : !unbanall [سبب] • !unmuteall [سبب] • !unprisonall [سبب]
 *  !reasons           : لوحة احترافية لأسباب كل العقوبات (إلزامي/اختياري + أسباب جاهزة بمدتها)
 *  !addemojis         : يضيف إيموجي من أي سيرفر لسيرفرك (بدون نيترو): إيموجي / رابط / آيدي / صورة مرفقة
 * البيانات: لوحة الأسباب تحفظ بنفس إعدادات !cmd (data/cmd.json) — لا ملفات جديدة.
 */
const { ButtonBuilder, ButtonStyle, ActionRowBuilder } = require('discord.js');

module.exports = function initAdmin2(a) {
  const {
    client, log, DEFS, RUN, P, cfgOf, saveCmd, card, payload, say, failR, okR, COLOR, row,
    ModalBuilder, textInput, StringSelectMenuBuilder, trust, isAdmin, MODX, PRX,
  } = a;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const busy = new Set(); // سيرفرات فيها عملية جماعية شغالة

  /* ───────────── زر تأكيد (لصاحب الأمر فقط) ───────────── */
  async function confirm(msg, head, sec = 25) {
    const yes = new ButtonBuilder().setCustomId(`a2c:y:${msg.id}`).setLabel(':ic-check: نعم، نفّذ').setStyle(ButtonStyle.Danger);
    const no = new ButtonBuilder().setCustomId(`a2c:n:${msg.id}`).setLabel(':ic-cross: إلغاء').setStyle(ButtonStyle.Secondary);
    const sent = await msg.reply(payload(card({ color: COLOR.warn, title: ':ic-warn: تأكيد', head, rows: [new ActionRowBuilder().addComponents(yes, no)], footer: `ينتهي خلال ${sec} ثانية • لصاحب الأمر فقط` }))).catch(() => null);
    if (!sent) return null;
    try {
      const i = await sent.awaitMessageComponent({ filter: (x) => x.user.id === msg.author.id, time: sec * 1000 });
      await i.deferUpdate().catch(() => {});
      if (i.customId.startsWith('a2c:y:')) return sent;
      await sent.delete().catch(() => {});
      await okR(msg);
      return null;
    } catch { await sent.delete().catch(() => {}); return null; }
  }
  const progressCard = (title, done, total) => payload(card({ color: COLOR.warn, title, head: `:ic-hourglass: جاري التنفيذ... \`${done}\` / \`${total}\`` }));
  const doneCard = (title, lines, bad) => payload(card({ color: bad ? COLOR.warn : COLOR.ok, title, lines }));

  /* ═════════════ التعريفات ═════════════ */
  const ME = P.ManageGuildExpressions || P.ManageEmojisAndStickers;
  Object.assign(DEFS, {
    unbanall: { cat: 'punish', icon: 'check', title: 'فك الباند عن الكل', desc: 'يفك الباند عن كل المبندين بالسيرفر دفعة وحدة (بعد زر تأكيد). تقدر تكتب سبب. العملية تاخذ وقت لأن ديسكورد يحدّد السرعة.', usage: '!unbanall [سبب]', perm: P.BanMembers, permName: 'Ban Members', cd: 10 },
    unmuteall: { cat: 'punish', icon: 'check', title: 'فك الميوت عن الكل', desc: 'يفك الميوت الكتابي والصوتي (اللي سجّلهم البوت) عن كل الأعضاء دفعة وحدة، بعد زر تأكيد.', usage: '!unmuteall [سبب]', perm: P.ModerateMembers, permName: 'Timeout Members', cd: 10 },
    unprisonall: { cat: 'punish', icon: 'check', title: 'فك السجن عن الكل', desc: 'يفك السجن عن كل المسجونين ويرجّع رتبهم المحفوظة، بعد زر تأكيد.', usage: '!unprisonall [سبب]', perm: P.ModerateMembers, permName: 'Timeout Members', cd: 10 },
    reasons: { cat: 'punish', icon: 'scroll', title: 'لوحة أسباب العقوبات', desc: 'لوحة وحدة لكل العقوبات: تحدد لكل عقوبة هل السبب إلزامي، وتضيف أسباب جاهزة (مع مدتها) تظهر للمشرف كقائمة اختيار. لصاحب السيرفر والموثوقين والأدمن.', usage: '!reasons', perm: P.ManageGuild, permName: 'Manage Server', cd: 3 },
    addemojis: { cat: 'staff', icon: 'sparkles', title: 'إضافة إيموجي', desc: 'يضيف إيموجي من أي سيرفر لسيرفرك بدون نيترو: انسخ الإيموجي (أو رابطه أو آيديه) وأرسله مع الأمر. يدعم عدة إيموجيات (حتى 20) وصور مرفقة. لو إيموجي واحد تقدر تكتب اسم جديد.', usage: '!addemojis <إيموجي | رابط | آيدي> [إيموجي...] [اسم]', perm: ME, permName: 'Manage Expressions', cd: 5 },
  });

  /* ═════════════ !unbanall ═════════════ */
  async function fetchAllBans(g) {
    const all = [];
    let after;
    for (let n = 0; n < 60; n++) {
      const page = await g.bans.fetch({ limit: 1000, after, cache: false });
      if (!page.size) break;
      all.push(...page.values());
      if (page.size < 1000) break;
      after = page.last().user.id;
    }
    return all;
  }
  RUN.unbanall = async (msg, args) => {
    const g = msg.guild;
    if (busy.has(g.id)) return void (await failR(msg, ':ic-warn: فيه عملية جماعية شغالة الحين — انتظر تخلص.'));
    const reason = args.join(' ').trim().slice(0, 300) || 'unbanall';
    let bans;
    try { bans = await fetchAllBans(g); } catch { return void (await failR(msg, ':ic-cross: ما قدرت أجلب قائمة المبندين — يحتاج البوت صلاحية Ban Members.')); }
    if (!bans.length) return void (await failR(msg, ':ic-warn: ما في أي عضو مبند.'));
    const c = await confirm(msg, `راح أفك الباند عن **${bans.length}** عضو دفعة وحدة.\n**السبب:** ${reason}\nمتأكد؟`);
    if (!c) return;
    busy.add(g.id);
    let ok = 0, bad = 0, last = 0;
    try {
      for (let n = 0; n < bans.length; n++) {
        try { await g.bans.remove(bans[n].user.id, `${reason} | by ${msg.author.tag}`); ok++; }
        catch (e) { if (e.code === 10026) ok++; else bad++; }
        if (Date.now() - last > 4000) { last = Date.now(); await c.edit(progressCard(':ic-check: فك الباند عن الكل', n + 1, bans.length)).catch(() => {}); }
        await sleep(350);
      }
    } finally { busy.delete(g.id); }
    await c.edit(doneCard(':ic-check: تم فك الباند عن الكل', [`:ic-check: **تم فكهم:** \`${ok}\` من \`${bans.length}\``, ...(bad ? [`:ic-warn: **فشل:** \`${bad}\` (تحقق من صلاحيات البوت)`] : []), `:ic-scroll: **السبب:** ${reason}`, `:ic-user: **بواسطة:** <@${msg.author.id}>`], bad)).catch(() => {});
  };

  /* ═════════════ !unmuteall ═════════════ */
  RUN.unmuteall = async (msg, args) => {
    const g = msg.guild;
    if (busy.has(g.id)) return void (await failR(msg, ':ic-warn: فيه عملية جماعية شغالة الحين — انتظر تخلص.'));
    const reason = args.join(' ').trim().slice(0, 300) || 'unmuteall';
    const n = MODX.countMuted(g);
    if (!n.text && !n.voice) return void (await failR(msg, ':ic-warn: ما في أحد ميوت.'));
    const c = await confirm(msg, `راح أفك الميوت عن:\n:ic-noentry: ميوت كتابي: **${n.text}**\n:ic-mic: ميوت صوتي: **${n.voice}**\nمتأكد؟`);
    if (!c) return;
    busy.add(g.id);
    let r;
    try { r = await MODX.unmuteAll(g, `${reason} | by ${msg.author.tag}`); } catch (e) { log('unmuteall', e.message); r = { text: 0, voice: 0, err: true }; }
    finally { busy.delete(g.id); }
    await c.edit(doneCard(':ic-check: تم فك الميوت عن الكل', [`:ic-noentry: **ميوت كتابي:** \`${r.text}\``, `:ic-mic: **ميوت صوتي:** \`${r.voice}\``, ...(r.err ? [':ic-warn: صار خطأ أثناء التنفيذ — راجع صلاحيات البوت.'] : []), `:ic-user: **بواسطة:** <@${msg.author.id}>`], r.err)).catch(() => {});
  };

  /* ═════════════ !unprisonall ═════════════ */
  RUN.unprisonall = async (msg, args) => {
    const g = msg.guild;
    if (busy.has(g.id)) return void (await failR(msg, ':ic-warn: فيه عملية جماعية شغالة الحين — انتظر تخلص.'));
    const n = PRX.countPrisoned(g);
    if (!n) return void (await failR(msg, ':ic-warn: ما في أحد مسجون.'));
    const c = await confirm(msg, `راح أفك السجن عن **${n}** عضو وأرجّع رتبهم المحفوظة. متأكد؟`);
    if (!c) return;
    busy.add(g.id);
    let r;
    try { r = await PRX.unprisonAll(g, msg.author.tag); } catch (e) { log('unprisonall', e.message); r = { ok: 0, bad: n, gone: 0 }; }
    finally { busy.delete(g.id); }
    await c.edit(doneCard(':ic-check: تم فك السجن عن الكل', [`:ic-check: **تم فكهم:** \`${r.ok}\``, ...(r.gone ? [`:ic-left: **طلعوا من السيرفر:** \`${r.gone}\``] : []), ...(r.bad ? [`:ic-warn: **فشل:** \`${r.bad}\` (تحقق من رتبة البوت)`] : []), `:ic-user: **بواسطة:** <@${msg.author.id}>`], r.bad)).catch(() => {});
  };

  /* ═════════════ !reasons — لوحة أسباب العقوبات ═════════════ */
  const { parseReasons, reasonsText, human } = MODX.reasonTools;
  // [المفتاح، الاسم، الأيقونة، هل لها مدة]
  const TYPES = [
    ['mute', 'ميوت كتابي', 'noentry', true], ['vmute', 'ميوت صوتي', 'mic', true], ['warn', 'تحذير', 'warn', false],
    ['kick', 'طرد', 'kick', false], ['ban', 'باند', 'hammer', false], ['tempban', 'باند مؤقت', 'hammer', true],
    ['softban', 'سوفت باند', 'hammer', false], ['timeout', 'تايم اوت', 'hourglass', true], ['prison', 'سجن', 'noentry', false],
    ['vkick', 'طرد من الفويس', 'kick', false], ['vdeaf', 'دفن صوتي', 'eye', false], ['down', 'سحب صلاحيات', 'lock', true],
  ].filter(([k]) => DEFS[k]);
  const TYPE = Object.fromEntries(TYPES.map((t) => [t[0], t]));
  const sel = (g, cur) => new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId('rsns:pick').setPlaceholder('اختر عقوبة لتعديل أسبابها...')
    .addOptions(TYPES.map(([k, name]) => {
      const c = cfgOf(g.id, k);
      return { label: name, value: k, description: `${(c.reasons || []).length} سبب • ${c.reqReason ? 'السبب إلزامي' : 'السبب اختياري'}`.slice(0, 100), default: k === cur };
    })));
  function homeBox(g, note, locked) {
    const total = TYPES.reduce((s, [k]) => s + (cfgOf(g.id, k).reasons || []).length, 0);
    const lines = TYPES.map(([k, name, ic]) => {
      const c = cfgOf(g.id, k), n = (c.reasons || []).length;
      return `:ic-${ic}: **${name}** — ${c.reqReason ? ':ic-check: إلزامي' : ':ic-noentry: اختياري'} • \`${n}\` سبب`;
    });
    return card({
      color: COLOR.main, title: ':ic-scroll: أسباب العقوبات', head: `إعدادات الأسباب لكل العقوبات • مجموع الأسباب الجاهزة: **${total}**`,
      lines: [...(note ? [note, ''] : []), ...lines, '', '-# **إلزامي** = المشرف لازم يكتب سبب أو يختار من القائمة • الأسباب الجاهزة تُستعمل بالرقم مثل `!mute @عضو 2`'],
      rows: locked ? [] : [sel(g, null)], footer: locked ? 'انتهت اللوحة — اكتب !reasons من جديد' : 'اختر عقوبة من القائمة • اللوحة لصاحب الأمر فقط',
    });
  }
  function detailBox(g, key, note) {
    const [, name, ic, hasDur] = TYPE[key], c = cfgOf(g.id, key), list = c.reasons || [];
    const lines = [
      ...(note ? [note, ''] : []),
      `**السبب إلزامي** | ${c.reqReason ? ':ic-check: مفعّل' : ':ic-noentry: معطّل'}`,
      `**الأسباب الجاهزة** | \`${list.length}\` من 25`, '',
      ...(list.length ? list.map((r, i) => `\`${i + 1}\` ${r.t}${hasDur ? ` — ${human(r.d)}` : ''}`) : ['*لا توجد أسباب جاهزة — اضغط «تعديل الأسباب».*']),
      '', `-# الاستخدام: \`${DEFS[key].usage}\``,
    ];
    return card({
      color: COLOR.main, title: `:ic-${ic}: أسباب ${name}`, lines, footer: hasDur ? 'صيغة السطر: السبب | المدة (مثال: سبام | 1h) — بدون مدة = نهائي' : 'صيغة السطر: السبب (كل سبب بسطر)',
      rows: [sel(g, key), new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('rsns:req').setLabel(c.reqReason ? ':ic-check: السبب إلزامي: مفعّل' : ':ic-noentry: السبب إلزامي: معطّل').setStyle(c.reqReason ? ButtonStyle.Primary : ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId('rsns:edit').setLabel(':ic-memo: تعديل الأسباب').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId('rsns:clr').setLabel(':ic-trash: مسح الكل').setStyle(ButtonStyle.Danger).setDisabled(!list.length),
        new ButtonBuilder().setCustomId('rsns:home').setLabel(':ic-left: الرئيسية').setStyle(ButtonStyle.Secondary),
      )],
    });
  }
  RUN.reasons = async (msg) => {
    const g = msg.guild, uid = msg.author.id;
    if (!isAdmin(msg.member) && !trust.is(g, uid)) return void (await failR(msg, ':ic-noentry: لوحة الأسباب لصاحب السيرفر والموثوقين والأدمن فقط.'));
    let cur = null, note = '';
    const view = () => payload(cur ? detailBox(g, cur, note) : homeBox(g, note, false));
    const sent = await say(msg, 'reasons', view());
    if (!sent) return;
    const col = sent.createMessageComponentCollector({ time: 15 * 60 * 1000 });
    col.on('collect', async (i) => {
      try {
        if (i.user.id !== uid) return void (await i.reply({ content: ':ic-cross: هذي اللوحة لصاحب الأمر فقط.', flags: 64 }));
        const id = i.customId;
        if (id === 'rsns:pick') { cur = i.values[0]; note = ''; return void (await i.update(view())); }
        if (id === 'rsns:home') { cur = null; note = ''; return void (await i.update(view())); }
        if (!cur || !TYPE[cur]) return void (await i.update(view()));
        const c = cfgOf(g.id, cur);
        if (id === 'rsns:req') { c.reqReason = !c.reqReason; saveCmd(); note = c.reqReason ? ':ic-check: صار السبب إلزامي.' : ':ic-noentry: صار السبب اختياري.'; return void (await i.update(view())); }
        if (id === 'rsns:clr') { c.reasons = []; saveCmd(); note = ':ic-trash: تم مسح كل الأسباب.'; return void (await i.update(view())); }
        if (id === 'rsns:edit') {
          const mid = `rsns:m:${msg.id}`;
          await i.showModal(new ModalBuilder().setCustomId(mid).setTitle(`أسباب ${TYPE[cur][1]}`.slice(0, 45))
            .addComponents(textInput('v', TYPE[cur][3] ? 'كل سطر: السبب | المدة (مثال: سبام | 1h)' : 'كل سطر: سبب', reasonsText(c), false, true, 3000)));
          const sub = await i.awaitModalSubmit({ time: 5 * 60 * 1000, filter: (x) => x.customId === mid && x.user.id === uid }).catch(() => null);
          if (!sub) return;
          const cc = cfgOf(g.id, cur);
          cc.reasons = parseReasons(sub.fields.getTextInputValue('v'));
          saveCmd();
          note = `:ic-check: تم حفظ **${cc.reasons.length}** سبب.`;
          return void (await sub.update(view()));
        }
      } catch (e) { log('reasons', e.message); }
    });
    col.on('end', () => { sent.edit(payload(homeBox(g, '', true))).catch(() => {}); });
  };

  /* ═════════════ !addemojis ═════════════ */
  const EMOJI_RE = /<(a?):(\w{2,32}):(\d{17,20})>/g;
  const URL_RE = /cdn\.discordapp\.com\/emojis\/(\d{17,20})\.(png|gif|webp|jpe?g)/gi;
  const cleanName = (n, id) => { const x = String(n || '').replace(/\W/g, '_').slice(0, 32); return x.length >= 2 ? x : `emoji_${String(id || Date.now()).slice(-4)}`; };
  async function grab(url) {
    const res = await fetch(url).catch(() => null);
    if (!res || !res.ok) return null;
    return { buf: Buffer.from(await res.arrayBuffer()), type: res.headers.get('content-type') || '' };
  }
  async function download(it) {
    const cdn = (id, ext, size) => `https://cdn.discordapp.com/emojis/${id}.${ext}?size=${size}&quality=lossless`;
    if (it.url) { const r = await grab(it.url); return r?.buf || null; }
    for (const size of [128, 64]) {
      let r = null;
      if (it.animated === true) r = await grab(cdn(it.id, 'gif', size));
      else if (it.animated === false) r = await grab(cdn(it.id, 'png', size));
      else { // آيدي فقط: نجرب gif (متحرك) ثم png
        r = await grab(cdn(it.id, 'gif', size));
        if (!r || !/gif/i.test(r.type)) r = await grab(cdn(it.id, 'png', size));
      }
      if (r?.buf && r.buf.length <= 256 * 1024) return r.buf;
      if (!r?.buf) return null;
    }
    return null;
  }
  RUN.addemojis = async (msg, args) => {
    const g = msg.guild;
    if (!g.members.me?.permissions.has(ME)) return void (await failR(msg, ':ic-cross: البوت يحتاج صلاحية **Manage Expressions** (إدارة الإيموجي والملصقات).'));
    let text = msg.content;
    if (msg.reference?.messageId) { const ref = await msg.fetchReference().catch(() => null); if (ref?.content) text += ` ${ref.content}`; }
    const items = [], seen = new Set();
    const add = (it) => { const k = it.id || it.url; if (seen.has(k)) return; seen.add(k); items.push(it); };
    for (const m of text.matchAll(EMOJI_RE)) add({ id: m[3], name: m[2], animated: !!m[1] });
    for (const m of text.matchAll(URL_RE)) add({ id: m[1], name: null, animated: /gif/i.test(m[2]) ? true : /png|webp|jpe?g/i.test(m[2]) ? false : null });
    for (const t of args) if (/^\d{17,20}$/.test(t)) add({ id: t, name: null, animated: null });
    for (const att of msg.attachments.values()) {
      if (/^image\/(png|jpe?g|gif|webp)/.test(att.contentType || '')) add({ url: att.url, name: String(att.name || '').replace(/\.[^.]+$/, ''), animated: /gif/.test(att.contentType) });
    }
    if (!items.length) return void (await failR(msg, `:ic-warn: **الاستخدام:** \`${DEFS.addemojis.usage}\`\n-# انسخ الإيموجي من أي سيرفر وأرسله مع الأمر (أو رابطه / آيديه / أرفق صورة). ما تحتاج نيترو.`));
    if (items.length > 20) items.length = 20;
    const words = args.filter((x) => !/^<a?:\w+:\d+>$/.test(x) && !/^\d{17,20}$/.test(x) && !/^https?:\/\//i.test(x));
    if (items.length === 1 && words.length) items[0].name = words[0];
    const okList = [], fails = [];
    let stop = '';
    for (const it of items) {
      const name = cleanName(it.name, it.id);
      const buf = await download(it);
      if (!buf) { fails.push(`\`${name}\` — ما قدرت أحمّله أو حجمه أكبر من 256KB`); continue; }
      try {
        const e = await g.emojis.create({ attachment: buf, name, reason: `addemojis by ${msg.author.tag}` });
        okList.push(e.toString());
      } catch (e) {
        if (e.code === 30008) { fails.push(`\`${name}\` — وصل الحد الأقصى للإيموجيات بالسيرفر`); stop = ':ic-warn: توقفت: السيرفر وصل حد الإيموجيات (ارفع البوست أو احذف بعضها).'; break; }
        fails.push(`\`${name}\` — ${String(e.message || e).slice(0, 80)}`);
      }
      await sleep(600);
    }
    await say(msg, 'addemojis', payload(card({
      color: okList.length ? (fails.length ? COLOR.warn : COLOR.ok) : COLOR.bad, title: okList.length ? ':ic-sparkles: تمت إضافة الإيموجي' : ':ic-cross: ما انضاف شي',
      head: okList.length ? okList.join(' ') : undefined,
      lines: [...(okList.length ? [`:ic-check: **انضاف:** \`${okList.length}\` من \`${items.length}\``] : []), ...fails.map((f) => `:ic-warn: ${f}`), ...(stop ? [stop] : []), `:ic-user: **بواسطة:** <@${msg.author.id}>`],
    })));
  };

  return { busy };
};
