'use strict';
/* ═════════════ أدوات إدارية إضافية (tools.js) ═════════════
 * ملف مستقل: يُحمَّل من cmd.js بسطر واحد، وتظهر أوامره بلوحة !cmd و !help تلقائياً.
 *  1) سجل العقوبات        : !history  (يسجّل تلقائياً: warn mute vmute timeout kick ban tempban softban prison)
 *  2) روم الاقتراحات      : !setsuggest • !suggest • !suggestion
 *  3) الرتب المؤقتة       : !temprole  (مدة لكل رتبة تُعيَّن بـ !temprole default)
 *  4) روم الحذف التلقائي  : !autodel
 * البيانات: data/tools.json • data/autodel-queue.json
 */
const fs = require('fs');
const path = require('path');
const { ChannelType, ButtonBuilder, ButtonStyle, ActionRowBuilder, Events, PermissionFlagsBits: P } = require('discord.js');

module.exports = function initTools(a) {
  const {
    client, DATA_DIR, log, DEFS, CATS, RUN, card, payload, say, notice, failR, okR, yelR = okR, refUser, idsFrom, trust, COLOR, ts,
    saveLater, isAdmin, markDel = () => {}, hist,
  } = a;
  const row = (...c) => new ActionRowBuilder().addComponents(...c);
  const TEXT_TYPES = [ChannelType.GuildText, ChannelType.GuildAnnouncement];

  /* ───────────── التخزين ───────────── */
  const FILE = path.join(DATA_DIR, 'tools.json');
  const QFILE = path.join(DATA_DIR, 'autodel-queue.json');
  const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')) || {}; } catch { return {}; } };
  const db = readJson(FILE);       // { gid: { hist: {uid: [..]}, sug: {...}, temp: {}, tdef: {}, ad: {} } }
  const queue = readJson(QFILE);   // { messageId: [gid, cid, deleteAt, tries] }
  const G = (gid) => {
    const g = (db[gid] ||= {});
    g.hist ||= {}; g.temp ||= {}; g.tdef ||= {}; g.ad ||= {};
    g.sug ||= { ch: null, auto: true, n: 0, items: {} };
    return g;
  };
  const save = () => saveLater('tools', FILE, () => db, 800);
  const saveQ = () => saveLater('adq', QFILE, () => queue, 2000);

  /* ───────────── المدد ───────────── */
  const UNITS = { s: 1e3, 'ث': 1e3, m: 6e4, 'د': 6e4, h: 36e5, 'س': 36e5, d: 864e5, 'ي': 864e5, w: 6048e5, 'أ': 6048e5, mo: 2592e6, 'ش': 2592e6 };
  function parseDur(tok) {
    const m = /^(\d{1,6})(mo|s|m|h|d|w|ث|د|س|ي|أ|ش)$/.exec(String(tok || '').toLowerCase());
    if (!m) return undefined;
    const ms = Number(m[1]) * UNITS[m[2]];
    return ms > 0 ? ms : undefined;
  }
  function human(ms) {
    const s = Math.round(ms / 1000), d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
    return [d && `${d} يوم`, h && `${h} ساعة`, m && `${m} دقيقة`, (!d && !h && !m && x) && `${x} ثانية`].filter(Boolean).join(' و ') || '1 ثانية';
  }
  const DUR_HELP = '`30s` ثانية • `10m` دقيقة • `2h` ساعة • `1d` يوم • `1w` أسبوع';
  const oneLine = (s, n = 120) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);
  const audit = (msg, r) => `${r} | by ${msg.author.tag}`.slice(0, 500);
  const chanId = (args) => args.map((x) => /^<#(\d{17,20})>$/.exec(x)?.[1]).find(Boolean) || null;

  /* ═════════════ 1) سجل العقوبات ═════════════ */
  const HT = {
    warn: [':ic-warn:', 'تحذير'], mute: [':ic-noentry:', 'ميوت كتابي'], vmute: [':ic-mic:', 'ميوت صوتي'],
    timeout: [':ic-hourglass:', 'تايم اوت'], kick: [':ic-kick:', 'طرد'], ban: [':ic-hammer:', 'باند'],
    tempban: [':ic-hammer:', 'باند مؤقت'], softban: [':ic-hammer:', 'سوفت باند'], prison: [':ic-noentry:', 'سجن'], vdeaf: [':ic-eye:', 'دفن صوتي'], down: [':ic-lock:', 'سحب صلاحيات'],
  };
  // تُستدعى من mod.js / extra.js / prison.js بعد نجاح كل عقوبة
  hist.record = (gid, uid, type, by, reason, dur) => {
    try {
      const l = (G(gid).hist[uid] ||= []);
      l.push({ y: type, by, r: oneLine(reason, 200), d: dur || 0, t: Date.now() });
      if (l.length > 200) l.shift();
      save();
      client.emit('punishLogged', gid, uid, type, by, reason, dur || 0);   // توثيق العقوبات (modules/punishlog.js)
    } catch (e) { log('history', e.message); }
  };

  const PER = 6;
  function histBox(user, list, page, withRows) {
    const pages = Math.max(1, Math.ceil(list.length / PER));
    page = Math.min(Math.max(page, 0), pages - 1);
    const cnt = {};
    for (const e of list) cnt[e.y] = (cnt[e.y] || 0) + 1;
    const sum = Object.entries(cnt).map(([k, n]) => `${(HT[k] || [':ic-scroll:'])[0]} ${(HT[k] || [0, k])[1]} \`${n}\``).join(' • ');
    const lines = [`**الإجمالي:** \`${list.length}\``, sum || ':ic-check: سجل نظيف — بدون عقوبات.'];
    const slice = list.slice(page * PER, page * PER + PER);
    if (slice.length) lines.push('');
    slice.forEach((e, i) => {
      const n = list.length - (page * PER + i), [ic, nm] = HT[e.y] || [':ic-scroll:', e.y];
      lines.push(`**#${n}** ${ic} **${nm}** — ${ts(e.t, 'R')}${e.d ? ` • ${human(e.d)}` : ''}\n-# السبب: ${e.r || 'بدون سبب'} • بواسطة <@${e.by}>`);
    });
    const rows = [];
    if (withRows && pages > 1) {
      rows.push(row(
        new ButtonBuilder().setCustomId('tlh:prev').setStyle(ButtonStyle.Secondary).setLabel(':ic-right: السابق').setDisabled(page === 0),
        new ButtonBuilder().setCustomId('tlh:next').setStyle(ButtonStyle.Secondary).setLabel(':ic-left: التالي').setDisabled(page >= pages - 1),
      ));
    }
    return {
      page,
      box: card({
        color: list.length ? COLOR.warn : COLOR.ok, title: ':ic-clipboard: سجل العقوبات', head: `<@${user.id}> • \`${user.id}\``,
        thumb: user.displayAvatarURL({ extension: 'png', size: 128 }), lines, rows, footer: pages > 1 ? `صفحة ${page + 1} / ${pages}` : undefined,
      }),
    };
  }
  RUN.history = async (msg, args) => {
    const g = msg.guild;
    if (/^(clear|مسح)$/i.test(args[0] || '')) {
      if (!(isAdmin(msg.member) || trust.is(g, msg.author.id))) return void (await failR(msg, ':ic-noentry: مسح السجل للأدمن والموثوقين فقط.'));
      const id = idsFrom(args.slice(1))[0] || (await refUser(msg))?.id;
      if (!id) return void (await failR(msg, `:ic-warn: حدد العضو.\n**الاستخدام:** \`!history clear <@عضو | آيدي>\``));
      const had = (G(g.id).hist[id] || []).length;
      if (!had) return void (await failR(msg, ':ic-warn: ما في سجل لهذا العضو.'));
      delete G(g.id).hist[id]; save();
      await okR(msg);
      return void (await notice(msg, `:ic-check: تم مسح سجل <@${id}> (\`${had}\` سجل).`, 6, COLOR.ok));
    }
    const id = idsFrom(args)[0] || (await refUser(msg))?.id || msg.author.id;
    const user = await client.users.fetch(id).catch(() => null);
    if (!user) return void (await failR(msg, ':ic-cross: ما لقيت العضو.'));
    const list = [...(G(g.id).hist[id] || [])].reverse();
    let page = 0;
    const sent = await say(msg, 'history', payload(histBox(user, list, page, true).box));
    if (!sent || list.length <= PER) return;
    const col = sent.createMessageComponentCollector({ time: 120000 });
    col.on('collect', async (i) => {
      try {
        if (i.user.id !== msg.author.id) return void (await i.reply({ content: ':ic-cross: هذا السجل لصاحب الأمر فقط.', flags: 64 }));
        page += i.customId === 'tlh:next' ? 1 : -1;
        const r = histBox(user, list, page, true);
        page = r.page;
        await i.update(payload(r.box));
      } catch (e) { log('history-ui', e.message); }
    });
    col.on('end', () => { sent.edit(payload(histBox(user, list, page, false).box)).catch(() => {}); });
  };

  /* ═════════════ 2) روم الاقتراحات ═════════════ */
  const sugOf = (gid) => G(gid).sug;
  function sugBox(s, n) {
    const st = s.st, color = st === 'a' ? COLOR.ok : st === 'd' ? COLOR.bad : COLOR.main;
    const lines = s.x.split('\n').map((l) => `> ${l}`);
    if (st === 'a') lines.push('', `:ic-check: **مقبول** بواسطة <@${s.by}>${s.why ? `\n-# السبب: ${oneLine(s.why, 300)}` : ''}`);
    else if (st === 'd') lines.push('', `:ic-cross: **مرفوض** بواسطة <@${s.by}>${s.why ? `\n-# السبب: ${oneLine(s.why, 300)}` : ''}`);
    const done = st !== 'p';
    const rows = [row(
      new ButtonBuilder().setCustomId(`tls:v:${n}:u`).setStyle(ButtonStyle.Success).setEmoji('👍').setLabel(String(s.up.length)).setDisabled(done),
      new ButtonBuilder().setCustomId(`tls:v:${n}:d`).setStyle(ButtonStyle.Danger).setEmoji('👎').setLabel(String(s.dn.length)).setDisabled(done),
    )];
    return card({ color, title: `:ic-memo: اقتراح #${n}`, head: `من <@${s.u}>`, thumb: s.av, lines, rows, footer: done ? 'تم حسم الاقتراح' : 'صوّت بالأزرار • الإدارة تقرر بـ !suggestion' });
  }
  async function postSuggestion(g, ch, user, text) {
    const S = sugOf(g.id), n = S.n + 1;
    const item = { u: user.id, x: text, up: [], dn: [], st: 'p', t: Date.now(), c: ch.id, m: null, av: user.displayAvatarURL({ extension: 'png', size: 128 }) };
    const sent = await ch.send(payload(sugBox(item, n))).catch((e) => { log('suggest-send', e.message); return null; });
    if (!sent) return null;
    S.n = n; item.m = sent.id; S.items[n] = item;
    const keys = Object.keys(S.items);
    if (keys.length > 500) for (const k of keys.slice(0, keys.length - 500)) delete S.items[k];
    save();
    return n;
  }
  const flash = async (ch, text, uid, sec = 5) => {
    const w = await ch.send({ content: `<@${uid}> ${text}`, allowedMentions: { users: [uid] } }).catch(() => null);
    if (w) setTimeout(() => w.delete().catch(() => {}), sec * 1000).unref?.();
  };

  RUN.setsuggest = async (msg, args) => {
    const g = msg.guild, S = sugOf(g.id), a0 = (args[0] || '').toLowerCase();
    if (/^(off|إيقاف|ايقاف|حذف|الغاء|إلغاء)$/.test(a0)) {
      S.ch = null; save(); await okR(msg);
      return void (await say(msg, 'setsuggest', payload(card({ color: COLOR.off, title: ':ic-memo: تم إيقاف روم الاقتراحات', head: 'ما عاد تنقبل الاقتراحات لين تعيّن روم جديد.' }))));
    }
    if (/^(auto|تلقائي)$/.test(a0)) {
      S.auto = !S.auto; save(); await okR(msg);
      return void (await say(msg, 'setsuggest', payload(card({ color: S.auto ? COLOR.ok : COLOR.off, title: ':ic-toggle: التحويل التلقائي', head: S.auto ? 'أي رسالة بروم الاقتراحات تتحول لاقتراح بأزرار تصويت.' : 'ما عاد تتحول الرسائل تلقائياً — الاقتراح فقط بـ `!suggest`.' }))));
    }
    const id = chanId(args);
    if (!id) {
      const ch = S.ch && g.channels.cache.get(S.ch);
      return void (await say(msg, 'setsuggest', payload(card({
        title: ':ic-memo: روم الاقتراحات',
        lines: [`:ic-hash: **الروم:** ${ch ? `<#${ch.id}>` : '`غير معيّن`'}`, `:ic-toggle: **التحويل التلقائي:** ${S.auto ? 'مفعّل' : 'متوقف'}`, `:ic-chart: **عدد الاقتراحات:** \`${S.n}\``],
        footer: '!setsuggest #روم • !setsuggest auto • !setsuggest off',
      }))));
    }
    const ch = g.channels.cache.get(id);
    if (!ch || !TEXT_TYPES.includes(ch.type)) return void (await failR(msg, ':ic-cross: اختر روم كتابي.'));
    if (G(g.id).ad[ch.id]) return void (await failR(msg, ':ic-warn: هذا الروم عليه حذف تلقائي (`!autodel`) — ألغه أولاً.'));
    const me = ch.permissionsFor(g.members.me);
    if (!me?.has([P.ViewChannel, P.SendMessages])) return void (await failR(msg, `:ic-cross: البوت يحتاج يشوف ويكتب في ${ch}.`));
    S.ch = ch.id; save(); await okR(msg);
    await say(msg, 'setsuggest', payload(card({
      color: COLOR.ok, title: ':ic-memo: تم تعيين روم الاقتراحات', head: `${ch}`,
      lines: [S.auto ? 'أي رسالة بالروم تتحول لاقتراح بأزرار تصويت.' : 'التحويل التلقائي متوقف — الاقتراح بـ `!suggest`.', me.has(P.ManageMessages) ? '' : ':ic-warn: أعطِ البوت **Manage Messages** بالروم ليحذف رسالة العضو بعد التحويل.'].filter(Boolean),
      footer: 'يقرر عليها بـ !suggestion accept|deny <رقم> [سبب]',
    })));
  };

  RUN.suggest = async (msg, args, raw) => {
    const g = msg.guild, S = sugOf(g.id), ch = S.ch && g.channels.cache.get(S.ch);
    if (!ch) return void (await failR(msg, ':ic-warn: روم الاقتراحات غير معيّن — الإدارة تعيّنه بـ `!setsuggest #روم`.'));
    const text = String(raw || '').trim().slice(0, 1500);
    if (text.length < 3) return void (await failR(msg, `:ic-warn: اكتب اقتراحك.\n**الاستخدام:** \`${DEFS.suggest.usage}\``));
    const n = await postSuggestion(g, ch, msg.author, text);
    if (!n) return void (await failR(msg, ':ic-cross: ما قدرت أرسل الاقتراح — تأكد أن البوت يشوف الروم ويكتب فيه.'));
    await okR(msg);
    if (msg.channelId === ch.id) { markDel(msg.id); msg.delete().catch(() => {}); }
    else await notice(msg, `:ic-check: تم إرسال اقتراحك **#${n}** إلى ${ch}.`, 6, COLOR.ok);
  };

  RUN.suggestion = async (msg, args) => {
    const g = msg.guild, S = sugOf(g.id), a0 = (args[0] || '').toLowerCase();
    const mode = /^(accept|approve|yes|a|قبول|اقبل|موافق)$/.test(a0) ? 'a' : /^(deny|reject|no|d|رفض|ارفض)$/.test(a0) ? 'd' : null;
    const n = /^#?(\d{1,6})$/.exec(args[1] || '')?.[1];
    if (!mode || !n) return void (await failR(msg, `:ic-warn: **الاستخدام:** \`${DEFS.suggestion.usage}\``));
    const s = S.items[n];
    if (!s) return void (await failR(msg, ':ic-warn: ما لقيت اقتراح بهذا الرقم (الأقدم من 500 اقتراح ينحذف من السجل).'));
    s.st = mode; s.by = msg.author.id; s.why = oneLine(args.slice(2).join(' '), 300); s.dt = Date.now();
    save();
    const ch = g.channels.cache.get(s.c), m = ch && (await ch.messages.fetch(s.m).catch(() => null));
    if (m) await m.edit(payload(sugBox(s, Number(n)))).catch((e) => log('suggestion-edit', e.message));
    client.users.fetch(s.u).then((u) => u.send({ content: `:ic-memo: اقتراحك **#${n}** في **${g.name}** ${mode === 'a' ? 'انقبل :ic-check:' : 'انرفض :ic-cross:'}${s.why ? `\n**السبب:** ${s.why}` : ''}` })).catch(() => {});
    await okR(msg);
    if (!m) await notice(msg, ':ic-warn: انحفظ القرار لكن رسالة الاقتراح انحذفت من الروم.', 6);
  };

  client.on(Events.InteractionCreate, async (i) => {
    try {
      if (!i.isButton?.() || !i.guild || !i.customId?.startsWith('tls:v:')) return;
      const [, , n, dir] = i.customId.split(':');
      const s = G(i.guild.id).sug.items[n];
      if (!s) return void (await i.reply({ content: ':ic-warn: هذا الاقتراح قديم ولا يمكن التصويت عليه.', flags: 64 }));
      if (s.st !== 'p') return void (await i.reply({ content: ':ic-warn: تم حسم هذا الاقتراح.', flags: 64 }));
      const mine = dir === 'u' ? s.up : s.dn, other = dir === 'u' ? s.dn : s.up, uid = i.user.id, at = mine.indexOf(uid);
      if (at >= 0) mine.splice(at, 1);
      else { mine.push(uid); const o = other.indexOf(uid); if (o >= 0) other.splice(o, 1); }
      save();
      await i.update(payload(sugBox(s, Number(n))));
    } catch (e) {
      log('suggest-vote', e.message);
      if (!i.replied && !i.deferred) i.reply({ content: ':ic-cross: صار خطأ، حاول مرة ثانية.', flags: 64 }).catch(() => {});
    }
  });

  const sugCd = new Map();
  async function autoSuggest(msg, S) {
    const text = (msg.content || '').trim();
    if (text.startsWith('!')) return;                       // الأوامر تمر عادي
    const uid = msg.author.id, ch = msg.channel;
    const drop = async (why) => { markDel(msg.id); await msg.delete().catch(() => {}); await flash(ch, why, uid); };
    if (text.length < 3) return void (await drop(':ic-warn: اكتب اقتراحك نصاً (3 أحرف فأكثر).'));
    if (Date.now() - (sugCd.get(uid) || 0) < 10000) return void (await drop(':ic-hourglass: انتظر شوي بين كل اقتراح واقتراح.'));
    sugCd.set(uid, Date.now());
    if (sugCd.size > 2000) sugCd.clear();
    const n = await postSuggestion(msg.guild, ch, msg.author, text.slice(0, 1500));
    if (!n) return;                                         // فشل الإرسال: نترك رسالة العضو
    markDel(msg.id);
    await msg.delete().catch(() => {});
    if (msg.attachments.size) await flash(ch, ':ic-warn: انتقل النص فقط — المرفقات ما تنتقل مع الاقتراحات.', uid);
  }

  /* ═════════════ 3) الرتب المؤقتة ═════════════ */
  function findRole(g, toks) {
    const t0 = toks[0] || '';
    const id = /^<@&(\d{17,20})>$/.exec(t0)?.[1] || (/^\d{17,20}$/.test(t0) ? t0 : null);
    if (id) return g.roles.cache.get(id) || null;
    const name = toks.join(' ').trim().toLowerCase();
    if (!name) return null;
    const exact = g.roles.cache.find((r) => r.id !== g.id && r.name.toLowerCase() === name);
    if (exact) return exact;
    const part = g.roles.cache.filter((r) => r.id !== g.id && r.name.toLowerCase().includes(name));
    return part.size === 1 ? part.first() : null;
  }
  function roleErr(msg, role) {
    const g = msg.guild;
    if (!role || role.id === g.id) return ':ic-cross: ما لقيت الرتبة (منشن / آيدي / اسم).';
    if (role.managed) return ':ic-cross: هذي رتبة بوت/تكامل — ما تنعطى.';
    if (!role.editable) return ':ic-cross: رتبة البوت أقل من هذي الرتبة (ارفع رتبة البوت فوقها) أو ينقصه Manage Roles.';
    const sup = trust.isOwner(msg.author.id) || msg.author.id === g.ownerId;
    if (!sup && role.position >= msg.member.roles.highest.position) return ':ic-cross: هذي الرتبة أعلى منك أو تساوي رتبتك.';
    if (!sup && role.permissions.has(P.Administrator) && !isAdmin(msg.member)) return ':ic-noentry: رتبة فيها Administrator — للأدمن فقط.';
    return null;
  }
  const TMIN = 60e3, TMAX = 365 * 864e5;
  const tKey = (uid, rid) => `${uid}:${rid}`;
  const tUsage = () => `:ic-warn: **الاستخدام:**\n\`!temprole <@عضو> <@رتبة | اسم> [مدة]\`\n\`!temprole remove <@عضو> <@رتبة>\`\n\`!temprole list [@عضو]\`\n\`!temprole default <@رتبة> <مدة | off>\`\n-# المدة: ${DUR_HELP}`;

  async function memberAndRest(msg, args) {
    let id = idsFrom([args[0] || ''])[0], rest = args.slice(1);
    if (!id) { const ru = await refUser(msg); if (ru) { id = ru.id; rest = args; } }
    if (!id) return { err: ':ic-warn: حدد العضو (منشن / آيدي / رد على رسالته).' };
    const mem = await msg.guild.members.fetch(id).catch(() => null);
    if (!mem) return { err: ':ic-cross: العضو مو موجود بالسيرفر.' };
    return { mem, rest };
  }
  const splitDur = (rest) => {
    const last = rest[rest.length - 1];
    return last && parseDur(last) !== undefined ? { dur: parseDur(last), rest: rest.slice(0, -1) } : { dur: undefined, rest };
  };

  RUN.temprole = async (msg, args) => {
    const g = msg.guild, D = G(g.id), a0 = (args[0] || '').toLowerCase();

    if (/^(list|قائمة)$/.test(a0)) {
      const id = idsFrom(args.slice(1))[0];
      const ents = Object.values(D.temp).filter((e) => !id || e.u === id).sort((x, y) => x.until - y.until);
      const lines = ents.slice(0, 15).map((e) => `<@${e.u}> — <@&${e.r}> • ينتهي ${ts(e.until, 'R')}`);
      if (ents.length > 15) lines.push(`-# +${ents.length - 15} أخرى`);
      const defs = Object.entries(D.tdef).map(([r, ms]) => `<@&${r}> — ${human(ms)}`);
      return void (await say(msg, 'temprole', payload(card({
        title: ':ic-hourglass: الرتب المؤقتة', head: id ? `<@${id}>` : undefined,
        lines: [`**النشطة (${ents.length}):**`, lines.join('\n') || 'لا يوجد.', ...(id ? [] : ['', '**المدد الافتراضية للرتب:**', defs.join('\n') || 'لا يوجد — عيّنها بـ `!temprole default`.'])],
      }))));
    }

    if (/^(default|set|افتراضي|مدة)$/.test(a0)) {
      const { dur, rest } = splitDur(args.slice(1));
      const off = /^(off|حذف|الغاء|إلغاء)$/i.test(rest[rest.length - 1] || '');
      const role = findRole(g, off ? rest.slice(0, -1) : rest), e = roleErr(msg, role);
      if (e) return void (await failR(msg, e));
      if (off) {
        if (!D.tdef[role.id]) return void (await failR(msg, ':ic-warn: هذي الرتبة ما لها مدة افتراضية.'));
        delete D.tdef[role.id]; save(); await okR(msg);
        return void (await say(msg, 'temprole', payload(card({ color: COLOR.off, title: ':ic-hourglass: تم حذف المدة الافتراضية', head: `<@&${role.id}>` }))));
      }
      if (dur === undefined) return void (await failR(msg, tUsage()));
      if (dur < TMIN || dur > TMAX) return void (await failR(msg, ':ic-warn: المدة من دقيقة إلى 365 يوم.'));
      D.tdef[role.id] = dur; save(); await okR(msg);
      return void (await say(msg, 'temprole', payload(card({ color: COLOR.ok, title: ':ic-hourglass: تم تعيين المدة الافتراضية', head: `<@&${role.id}> ← **${human(dur)}**`, footer: 'الآن `!temprole @عضو @الرتبة` بدون مدة يستخدمها' }))));
    }

    if (/^(remove|rm|سحب|ازالة|إزالة)$/.test(a0)) {
      const r = await memberAndRest(msg, args.slice(1));
      if (r.err) return void (await failR(msg, r.err));
      const role = findRole(g, r.rest), e = roleErr(msg, role);
      if (e) return void (await failR(msg, e));
      const k = tKey(r.mem.id, role.id);
      if (!D.temp[k]) return void (await failR(msg, ':ic-warn: هذي مو رتبة مؤقتة عند العضو.'));
      try { if (r.mem.roles.cache.has(role.id)) await r.mem.roles.remove(role, audit(msg, 'temprole remove')); }
      catch { return void (await failR(msg, ':ic-cross: فشل سحب الرتبة — تحقق من صلاحيات ورتبة البوت.')); }
      delete D.temp[k]; save(); await yelR(msg);
      return void (await say(msg, 'temprole', payload(card({ color: COLOR.ok, title: ':ic-check: تم سحب الرتبة المؤقتة', head: `<@${r.mem.id}> ← <@&${role.id}>`, lines: [`:ic-user: **بواسطة:** <@${msg.author.id}>`] }))));
    }

    // إعطاء رتبة مؤقتة
    if (!args.length) return void (await failR(msg, tUsage()));
    const r = await memberAndRest(msg, args);
    if (r.err) return void (await failR(msg, r.err));
    const sd = splitDur(r.rest), role = findRole(g, sd.rest), e = roleErr(msg, role);
    if (e) return void (await failR(msg, e));
    const dur = sd.dur !== undefined ? sd.dur : D.tdef[role.id];
    if (!dur) return void (await failR(msg, `:ic-warn: حدد المدة، أو عيّن مدة افتراضية للرتبة بـ \`!temprole default @الرتبة 7d\`.\n-# ${DUR_HELP}`));
    if (dur < TMIN || dur > TMAX) return void (await failR(msg, ':ic-warn: المدة من دقيقة إلى 365 يوم.'));
    const k = tKey(r.mem.id, role.id), had = r.mem.roles.cache.has(role.id);
    if (had && !D.temp[k]) return void (await failR(msg, ':ic-warn: العضو عنده هذي الرتبة بشكل دائم — ما أقدر أخليها مؤقتة.'));
    try { if (!had) await r.mem.roles.add(role, audit(msg, `temprole ${human(dur)}`)); }
    catch { return void (await failR(msg, ':ic-cross: فشل إعطاء الرتبة — تحقق من صلاحيات ورتبة البوت.')); }
    const until = Date.now() + dur, renew = !!D.temp[k];
    D.temp[k] = { u: r.mem.id, r: role.id, until, by: msg.author.id, t: Date.now() }; save();
    await okR(msg);   // إعطاء/تجديد رتبة مؤقتة → صح أخضر
    await say(msg, 'temprole', payload(card({
      color: COLOR.ok, title: renew ? ':ic-refresh: تم تجديد الرتبة المؤقتة' : ':ic-hourglass: تم إعطاء رتبة مؤقتة', head: `<@${r.mem.id}> ← <@&${role.id}>`,
      thumb: r.mem.user.displayAvatarURL({ extension: 'png', size: 128 }),
      lines: [`:ic-hourglass: **المدة:** ${human(dur)}`, `:ic-calendar: **تنتهي:** ${ts(until)} • ${ts(until, 'R')}`, `:ic-user: **بواسطة:** <@${msg.author.id}>`],
    })));
  };

  let sweepingT = false;
  async function sweepTemp() {
    if (sweepingT) return;
    sweepingT = true;
    try {
      const now = Date.now();
      for (const [gid, g] of Object.entries(db)) {
        const guild = client.guilds.cache.get(gid);
        if (!guild) continue;
        for (const [k, e] of Object.entries(g.temp || {})) {
          if (e.until > now) continue;
          const role = guild.roles.cache.get(e.r);
          if (!role) { delete g.temp[k]; save(); continue; }
          let mem;
          try { mem = await guild.members.fetch(e.u); }
          catch (err) { if (err.code === 10007) { delete g.temp[k]; save(); } continue; }   // 10007 = خرج من السيرفر
          try {
            if (mem.roles.cache.has(role.id)) await mem.roles.remove(role, 'Temp role expired');
            delete g.temp[k]; save();
          } catch (err) {
            e.tries = (e.tries || 0) + 1;
            if (e.tries >= 10) delete g.temp[k];
            save(); log('temprole-expire', err.message);
          }
        }
      }
    } catch (e) { log('temprole-sweep', e.message); } finally { sweepingT = false; }
  }
  setInterval(() => sweepTemp().catch(() => {}), 15000).unref?.();
  client.once(Events.ClientReady, () => { sweepTemp().catch(() => {}); });
  // رجع العضو قبل انتهاء المدة: ترجع له الرتبة
  client.on(Events.GuildMemberAdd, async (m) => {
    try {
      for (const e of Object.values(db[m.guild.id]?.temp || {})) {
        if (e.u !== m.id || e.until <= Date.now()) continue;
        const role = m.guild.roles.cache.get(e.r);
        if (role?.editable) await m.roles.add(role, 'Re-apply temp role on rejoin').catch(() => {});
      }
    } catch { /* ignore */ }
  });
  client.on(Events.GuildRoleDelete, (role) => {
    const g = db[role.guild.id];
    if (!g) return;
    delete g.tdef[role.id];
    for (const [k, e] of Object.entries(g.temp || {})) if (e.r === role.id) delete g.temp[k];
    save();
  });

  /* ═════════════ 4) روم الحذف التلقائي ═════════════ */
  const ADMIN_MIN = 3e3, ADMIN_MAX = 30 * 864e5;
  const enqueue = (gid, cid, mid, at) => { if (!queue[mid]) { queue[mid] = [gid, cid, at, 0]; saveQ(); } };

  RUN.autodel = async (msg, args) => {
    const g = msg.guild, A = G(g.id).ad, a0 = (args[0] || '').toLowerCase();
    const id = chanId(args);
    if (!args.length || /^(list|قائمة)$/.test(a0)) {
      const ents = Object.entries(A).filter(([cid]) => g.channels.cache.has(cid));
      return void (await say(msg, 'autodel', payload(card({
        title: ':ic-trash: رومات الحذف التلقائي',
        lines: [ents.map(([cid, c]) => `<#${cid}> — كل رسالة تنحذف بعد **${human(c.ms)}**`).join('\n') || 'لا يوجد.'],
        footer: '!autodel #روم 30s • !autodel off [#روم]',
      }))));
    }
    const ch = (id && g.channels.cache.get(id)) || msg.channel;
    if (/^(off|إيقاف|ايقاف|الغاء|إلغاء|حذف)$/.test(a0)) {
      if (!A[ch.id]) return void (await failR(msg, ':ic-warn: هذا الروم ما عليه حذف تلقائي.'));
      delete A[ch.id]; save(); await okR(msg);
      return void (await say(msg, 'autodel', payload(card({ color: COLOR.off, title: ':ic-trash: تم إيقاف الحذف التلقائي', head: `<#${ch.id}> رجع روم عادي.` }))));
    }
    const tok = args.find((x) => parseDur(x) !== undefined);
    if (!tok) return void (await failR(msg, `:ic-warn: حدد المدة.\n**الاستخدام:** \`${DEFS.autodel.usage}\`\n-# ${DUR_HELP}`));
    const ms = parseDur(tok);
    if (ms < ADMIN_MIN || ms > ADMIN_MAX) return void (await failR(msg, ':ic-warn: المدة من 3 ثواني إلى 30 يوم.'));
    if (!TEXT_TYPES.includes(ch.type)) return void (await failR(msg, ':ic-cross: اختر روم كتابي.'));
    if (sugOf(g.id).ch === ch.id) return void (await failR(msg, ':ic-warn: هذا روم الاقتراحات — ما ينفع يكون حذف تلقائي.'));
    if (!ch.permissionsFor(g.members.me)?.has([P.ViewChannel, P.ManageMessages, P.ReadMessageHistory])) return void (await failR(msg, `:ic-cross: البوت يحتاج **Manage Messages** و **Read Message History** في ${ch}.`));
    A[ch.id] = { ms, since: Date.now(), by: msg.author.id }; save(); await okR(msg);
    await say(msg, 'autodel', payload(card({
      color: COLOR.ok, title: ':ic-trash: تم تفعيل الحذف التلقائي', head: `<#${ch.id}>`,
      lines: [`:ic-hourglass: **كل رسالة جديدة تنحذف بعد:** ${human(ms)}`, 'الرسائل المثبّتة ما تنحذف.', '-# ينطبق على الرسائل الجديدة فقط — القديمة ما تنمسح.'],
    })));
  };

  let qBusy = false;
  async function procQ() {
    if (qBusy) return;
    qBusy = true;
    try {
      const now = Date.now();
      const due = Object.entries(queue).filter(([, v]) => v[2] <= now).sort((x, y) => x[1][2] - y[1][2]).slice(0, 40);
      for (const [mid, v] of due) {
        const [gid, cid] = v;
        const ch = client.channels.cache.get(cid);
        if (!db[gid]?.ad?.[cid] || !ch?.messages) { delete queue[mid]; continue; }   // الميزة انلغت أو الروم راح
        markDel(mid);
        try { await ch.messages.delete(mid); delete queue[mid]; }
        catch (e) {
          if ([10008, 10003, 50013, 50001].includes(e.code)) delete queue[mid];      // محذوفة/روم محذوف/ناقص صلاحية
          else if ((v[3] = (v[3] || 0) + 1) >= 3) delete queue[mid];
          else v[2] = now + 10000;
        }
      }
      if (due.length) saveQ();
    } catch (e) { log('autodel', e.message); } finally { qBusy = false; }
  }
  setInterval(() => procQ().catch(() => {}), 3000).unref?.();

  // بعد إعادة التشغيل: نرجّع الرسائل الجديدة (بعد تفعيل الميزة) للطابور
  client.once(Events.ClientReady, async () => {
    for (const [gid, g] of Object.entries(db)) {
      const guild = client.guilds.cache.get(gid);
      if (!guild) continue;
      for (const [cid, c] of Object.entries(g.ad || {})) {
        try {
          const ch = guild.channels.cache.get(cid);
          if (!ch?.messages) continue;
          const col = await ch.messages.fetch({ limit: 100 });
          for (const m of col.values()) if (!m.pinned && m.createdTimestamp >= c.since) enqueue(gid, cid, m.id, m.createdTimestamp + c.ms);
        } catch { /* ignore */ }
      }
    }
  });
  client.on(Events.MessageDelete, (m) => { if (queue[m.id]) { delete queue[m.id]; saveQ(); } });
  client.on(Events.MessageUpdate, (o, n) => { if (n?.pinned && queue[n.id]) { delete queue[n.id]; saveQ(); } });   // المثبّتة تنستثنى
  client.on(Events.ChannelDelete, (ch) => {
    const g = db[ch.guild?.id];
    if (!g) return;
    let dirty = false;
    if (g.ad?.[ch.id]) { delete g.ad[ch.id]; dirty = true; }
    if (g.sug?.ch === ch.id) { g.sug.ch = null; dirty = true; }
    if (dirty) save();
  });

  /* ═════════════ استقبال الرسائل: حذف تلقائي + تحويل الاقتراحات ═════════════ */
  client.on(Events.MessageCreate, async (msg) => {
    try {
      if (!msg.guild) return;
      const g = db[msg.guild.id];
      if (!g) return;
      const ad = g.ad?.[msg.channelId];
      if (ad) enqueue(msg.guild.id, msg.channelId, msg.id, msg.createdTimestamp + ad.ms);
      const S = g.sug;
      if (S?.ch && S.auto && msg.channelId === S.ch && !msg.author.bot) await autoSuggest(msg, S);
    } catch (e) { log('tools-msg', e.message); }
  });

  /* ═════════════ تعريف الأوامر ═════════════ */
  Object.assign(DEFS, {
    history: { cat: 'punish', icon: 'clipboard', title: 'سجل العقوبات', desc: 'سجل كامل بعقوبات العضو (تحذير • ميوت • تايم اوت • طرد • باند • سجن) مع السبب والمدة والمسؤول، بصفحات. يبقى حتى لو انحذفت التحذيرات. مسح السجل للأدمن فقط.', usage: '!history [@عضو | آيدي | رد على رسالته] • !history clear <@عضو>', perm: P.ModerateMembers, permName: 'Timeout Members', cd: 3 },
    suggest: { cat: 'general', icon: 'memo', title: 'إرسال اقتراح', desc: 'يرسل اقتراحك لروم الاقتراحات بأزرار تصويت 👍 👎. (إذا التحويل التلقائي شغّال تكفي كتابة الاقتراح بالروم مباشرة).', usage: '!suggest <الاقتراح>', perm: null, cd: 20 },
    setsuggest: { cat: 'chat', icon: 'hash', title: 'تعيين روم الاقتراحات', desc: 'يعيّن روم الاقتراحات: أي رسالة فيه تتحول تلقائياً لاقتراح بأزرار تصويت ويُحذف أصلها. بدون قيمة يعرض الحالة، auto يبدّل التحويل التلقائي، off يوقفه.', usage: '!setsuggest [#روم | auto | off]', perm: P.ManageChannels, permName: 'Manage Channels', cd: 0 },
    suggestion: { cat: 'chat', icon: 'check', title: 'قبول/رفض اقتراح', desc: 'يحسم اقتراحاً برقمه: يلوّن البطاقة ويقفل التصويت ويرسل لصاحبه خاص بالنتيجة والسبب.', usage: '!suggestion <accept | deny> <رقم> [السبب]  •  قبول / رفض', perm: P.ManageMessages, permName: 'Manage Messages', cd: 0 },
    temprole: { cat: 'roles', icon: 'hourglass', title: 'رتبة مؤقتة', desc: 'يعطي العضو رتبة لمدة محددة وتنسحب تلقائياً عند انتهائها (وترجع له إذا طلع ودخل قبل الانتهاء). كل رتبة لها مدة افتراضية تعيّنها بـ default، وتقدر تحدد مدة مختلفة وقت الإعطاء.', usage: '!temprole <@عضو> <@رتبة | اسم> [مدة] • remove • list • default <@رتبة> <مدة | off>', perm: P.ManageRoles, permName: 'Manage Roles', cd: 2 },
    autodel: { cat: 'chat', icon: 'trash', title: 'حذف تلقائي لروم', desc: 'يحدد روماً تنحذف كل رسائله الجديدة تلقائياً بعد مدة (من 3 ثواني إلى 30 يوم). المثبّتة تنستثنى. نفس الأمر off يلغيه، list يعرض الرومات.', usage: '!autodel [#روم] <مدة> • !autodel off [#روم] • !autodel list', perm: P.ManageChannels, permName: 'Manage Channels', cd: 0 },
  });
  CATS.punish.order.push('history');
  CATS.general.order.push('suggest');
  CATS.chat.order.push('setsuggest', 'suggestion', 'autodel');
  CATS.roles.order.push('temprole');

  return { purge: (gid) => { delete db[gid]; save(); }, getHist: (gid) => G(gid).hist, _test: { parseDur, human, G, db, queue, procQ, sweepTemp, histBox, sugBox, findRole } };
};
