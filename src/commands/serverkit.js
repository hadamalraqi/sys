'use strict';
/* ═════════════ أدوات الرومات والرتب والأسماء (serverkit.js) ═════════════
 *  الرومات (قسم «الرومات»):  ccreate • cdelete • cclone • cmove • emptychannels
 *  الرتب   (قسم «الرولات»):  emptyroles
 *  الأسماء (قسم «الأسماء»):  nickreset • nickresetall • dehoist
 *  الفويس  (قسم «الفويس»):  vmuteall • vunmuteall • vkickall • vsummon • vlock • vunlock
 *  الرتب   (قسم «الرولات»):  rolestrip • norole
 *  البيانات: data/serverkit.json (من كتمهم vmuteall + حالة قفل الرومات الصوتية)
 *
 *  - كل أمر خطير (حذف / تصفير جماعي) يمر على زر تأكيد لصاحب الأمر فقط
 *  - العمليات الجماعية فيها زر «إيقاف» وقفل (عملية وحدة بالسيرفر بنفس الوقت) وتأخير بين كل طلب عشان الريت ليمت
 *  - emptyroles / emptychannels يتجاهلون كل شي البوت يستخدمه (يقرأ ملفات إعدادات data/ تلقائياً)
 *  - ما فيه ملفات بيانات جديدة
 */
const fs = require('fs');
const path = require('path');
const {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType: CT, PermissionFlagsBits: P, SnowflakeUtil,
} = require('discord.js');

module.exports = function initServerKit(a) {
  const { client, DATA_DIR, log, DEFS, RUN, card, payload, say, failR, refUser, trust, COLOR, get, saveLater } = a;
  void client; void log;

  /* ───────────── أدوات عامة ───────────── */
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const row = (...c) => new ActionRowBuilder().addComponents(...c);
  const btn = (id, label, style) => new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style);
  const auditReason = (msg, r) => `${r} | by ${msg.author.tag}`.slice(0, 500);
  const done = (msg, key, color, title, head, lines) => say(msg, key, payload(card({ color, title, head, lines })));
  const usage = (msg, key) => failR(msg, `:ic-warn: **الاستخدام:** \`${DEFS[key].usage}\``);
  const dur = (ms) => {
    const m = Math.ceil(ms / 60000);
    if (m < 1) return `${Math.max(1, Math.ceil(ms / 1000))} ثانية`;
    return m < 60 ? `${m} دقيقة` : `${Math.floor(m / 60)} ساعة${m % 60 ? ` و${m % 60} دقيقة` : ''}`;
  };
  const REF = /^(<#\d{17,20}>|\d{17,20})$/;
  const idOf = (s) => /^<@!?(\d{17,20})>$/.exec(s || '')?.[1] || /^(\d{17,20})$/.exec(s || '')?.[1] || null;
  /* مالك السيرفر / مالك البوت: يتجاوزون فحص ترتيب الرتب */
  const isSup = (msg) => trust.isOwner(msg.author.id) || msg.author.id === msg.guild.ownerId;
  const canManageCh = (msg, ch) => isSup(msg) || !!trust.is?.(msg.guild, msg.author.id) || !!ch.permissionsFor(msg.member)?.has(P.ManageChannels);
  const canTouch = (msg, m) => m.manageable && m.id !== msg.guild.ownerId
    && (m.id === msg.author.id || isSup(msg) || msg.member.roles.highest.comparePositionTo(m.roles.highest) > 0);
  const busy = new Set(); // عملية جماعية وحدة لكل سيرفر

  /* بحث عن روم: منشن / آيدي / اسم مطابق تماماً */
  function findCh(g, s) {
    s = String(s || '').trim();
    if (!s) return null;
    const id = /^<#(\d{17,20})>$/.exec(s)?.[1] || (/^\d{17,20}$/.test(s) ? s : null);
    if (id) return g.channels.cache.get(id) || null;
    const q = s.toLowerCase().replace(/^#/, '');
    return [...g.channels.cache.values()].find((c) => c.name.toLowerCase() === q) || null;
  }
  const GROUP = (c) => (c.type === CT.GuildCategory ? 'cat' : c.isVoiceBased() ? 'voice' : 'text');
  const TYPE_NAME = { [CT.GuildText]: 'كتابي', [CT.GuildVoice]: 'صوتي', [CT.GuildCategory]: 'تصنيف', [CT.GuildStageVoice]: 'ستيج', [CT.GuildForum]: 'منتدى', [CT.GuildAnnouncement]: 'إعلانات' };

  /* كل الآيديات اللي يستخدمها البوت بإعداداته (لوقات • ترحيب • رتب ألوان • رتب مقفولة • سجن • ...) — لحماية رومات ورتب مستخدمة من الحذف */
  const CONFIG_FILES = ['cmds', 'protection', 'rolelock', 'prison', 'down', 'myroles', 'rlog', 'general', 'tools', 'extra', 'extra2', 'greet', 'punishadmins', 'radmins', 'trust', 'punishlog', 'giveaways', 'cardstyle'];
  async function botIds(g) {
    const set = new Set();
    const scan = (t) => { for (const m of String(t).matchAll(/\d{17,20}/g)) set.add(m[0]); };
    for (const f of CONFIG_FILES) { try { scan(await fs.promises.readFile(path.join(DATA_DIR, `${f}.json`), 'utf8')); } catch { /* الملف مو موجود */ } }
    try { scan(JSON.stringify(get(g.id))); } catch { /* ignore */ }   // إعدادات السيرفر الحيّة (guilds.json)
    return set;
  }
  /* لازم كل الأعضاء بالكاش، وإلا ممكن رتبة «تبان فارغة» وهي مستخدمة */
  async function fullMembers(g) {
    const ok = await Promise.race([g.members.fetch().then(() => true), sleep(30000).then(() => false)]).catch(() => false);
    return ok && g.members.cache.size >= g.memberCount * 0.995;
  }
  async function someMembers(g) { await Promise.race([g.members.fetch(), sleep(30000)]).catch(() => {}); }

  /* تأكيد بزرين (لصاحب الأمر فقط) — يرجع الرسالة لو وافق، وإلا null */
  async function ask(msg, { title = ':ic-warn: تأكيد', head, lines = [], yes = ':ic-check: نعم', sec = 25 }) {
    const id = `sk:${msg.id}`;
    const sent = await msg.reply(payload(card({
      color: COLOR.warn, title, head, lines,
      rows: [row(btn(`${id}:y`, yes, ButtonStyle.Danger), btn(`${id}:n`, ':ic-cross: إلغاء', ButtonStyle.Secondary))],
      footer: `ينتهي خلال ${sec} ثانية • لصاحب الأمر فقط`,
    }))).catch(() => null);
    if (!sent) return null;
    try {
      const i = await sent.awaitMessageComponent({ filter: (x) => x.user.id === msg.author.id && x.customId.startsWith(id), time: sec * 1000 });
      await i.deferUpdate().catch(() => {});
      if (i.customId === `${id}:y`) return sent;
    } catch { /* انتهى الوقت */ }
    await sent.delete().catch(() => {});
    return null;
  }

  /* تنفيذ جماعي مع تقدّم وزر إيقاف: work(item) ترمي خطأ = فشل */
  async function batch(msg, sent, { title, items, delay, work }) {
    const sid = `sk:stop:${msg.id}`;
    let stop = false, ok = 0, bad = 0, last = 0;
    const view = () => payload(card({
      color: COLOR.warn, title, head: `:ic-hourglass: **${ok + bad}** / ${items.length}`,
      lines: [`:ic-check: نجح \`${ok}\`${bad ? ` • :ic-cross: فشل \`${bad}\`` : ''}`],
      rows: [row(btn(sid, ':ic-cross: إيقاف', ButtonStyle.Danger))],
    }));
    await sent.edit(view()).catch(() => {});
    const col = sent.createMessageComponentCollector?.({ filter: (x) => x.customId === sid && x.user.id === msg.author.id, time: items.length * delay + 180000 });
    col?.on('collect', (i) => { stop = true; i.deferUpdate().catch(() => {}); });
    for (const it of items) {
      if (stop) break;
      try { await work(it); ok++; } catch { bad++; }
      if (Date.now() - last > 8000) { last = Date.now(); await sent.edit(view()).catch(() => {}); }
      await sleep(delay);
    }
    col?.stop();
    await sent.delete().catch(() => {});
    return { ok, bad, stopped: stop, total: items.length };
  }
  const tail = (r, msg) => [
    `:ic-check: **نجح:** \`${r.ok}\``, ...(r.bad ? [`:ic-cross: **فشل:** \`${r.bad}\``] : []),
    ...(r.stopped ? [`:ic-warn: **أُوقفت العملية** — تمت \`${r.ok + r.bad}\` من \`${r.total}\``] : []),
    `:ic-user: **بواسطة:** <@${msg.author.id}>`,
  ];

  /* ═════════════ التعريفات ═════════════ */
  const MC = { perm: P.ManageChannels, permName: 'Manage Channels' };
  Object.assign(DEFS, {
    ccreate: { cat: 'channels', icon: 'plus', title: 'إنشاء روم', desc: 'ينشئ روم (أو أكثر بفاصل |) بالنوع المطلوب: text • voice • category • stage • forum • news. تقدر تحدد تصنيف بمنشنه. بدون نوع = كتابي.', usage: '!ccreate [text|voice|category|stage|forum|news] [#تصنيف] <الاسم | اسم2 | ...>', ...MC, cd: 3 },
    cdelete: { cat: 'channels', icon: 'trash', title: 'حذف روم', desc: 'يحذف روم أو أكثر (حتى 25) بعد تأكيد. بالمنشن أو الآيدي أو الاسم (أكثر من اسم بفاصل |). حذف التصنيف ما يحذف الرومات داخله. ما يحذف الروم اللي تكتب فيه.', usage: '!cdelete <#روم> [#روم2 ...]  •  !cdelete <اسم | اسم2>', ...MC, cd: 5 },
    cclone: { cat: 'channels', icon: 'archive', title: 'نسخ روم', desc: 'ينسخ الروم بنفس الصلاحيات والإعدادات والتصنيف. بدون روم = الروم الحالي. لو نسخت تصنيف وكتبت all ينسخ معه كل الرومات اللي داخله.', usage: '!cclone [#روم] [الاسم الجديد] [all]', ...MC, cd: 5 },
    cmove: { cat: 'channels', icon: 'right', title: 'نقل روم', desc: 'ينقل الروم لتصنيف ثاني، أو يرتّب مكانه: none (بدون تصنيف) • up/down [عدد] • top/bottom. أضف sync لمزامنة صلاحيات الروم مع التصنيف الجديد.', usage: '!cmove <#روم> <#تصنيف | none | up | down | top | bottom> [عدد] [sync]', ...MC, cd: 3 },
    emptychannels: { cat: 'channels', icon: 'search', title: 'رومات خاملة', desc: 'يعرض الرومات الكتابية/الإعلانات/المنتديات اللي ما انكتب فيها من فترة (افتراضي 30 يوم). يتجاهل رومات اللوق والقوانين وأي روم يستخدمه البوت. للعرض فقط.', usage: '!emptychannels [أيام]', ...MC, cd: 10 },
    emptyroles: { cat: 'roles', icon: 'minus', title: 'رتب بدون أعضاء', desc: 'يعرض الرتب الفارغة (بدون أعضاء) ويحذفها بزر تأكيد. يتجاهل: رتب البوتات، الفواصل (━━━)، رتب البوت يستخدمها، رتب لها صلاحيات في رومات، ورتب أعلى منك. اكتب منشن رتبة لاستثنائها.', usage: '!emptyroles [@رتبة لاستثنائها ...]', perm: P.ManageRoles, permName: 'Manage Roles', cd: 10 },
    nickreset: { cat: 'names', icon: 'refresh', title: 'إرجاع نك عضو', desc: 'يمسح النك نيم ويرجع الاسم الأصلي للعضو.', usage: '!nickreset <@عضو>', perm: P.ManageNicknames, permName: 'Manage Nicknames', cd: 2 },
    nickresetall: { cat: 'names', icon: 'refresh', title: 'إرجاع كل النكات', desc: 'يمسح النك نيم من كل الأعضاء اللي عندهم نك (اللي تقدر عليهم) بعد تأكيد. فيه زر إيقاف أثناء التنفيذ.', usage: '!nickresetall', perm: P.ManageGuild, permName: 'Manage Server', cd: 30 },
    dehoist: { cat: 'names', icon: 'sparkles', title: 'إزالة رموز الرفع', desc: 'يشيل الرموز (! " # $ ... @ [ ] ^ _ ` وغيرها) من أول اسم العضو اللي ترفعه لأول القائمة. مع عضو = له فقط، بدون عضو = كل الأعضاء بعد تأكيد.', usage: '!dehoist [@عضو]', perm: P.ManageNicknames, permName: 'Manage Nicknames', cd: 15 },
    vmuteall: { cat: 'voice', icon: 'micoff', title: 'كتم كل اللي بالروم', desc: 'يكتم (ميوت سيرفر) كل اللي بالروم الصوتي (رومك أو المحدد) ويستثني المشرفين وصاحب الأمر. للاجتماعات والفعاليات. فكه بـ !vunmuteall.', usage: '!vmuteall [#روم]', perm: P.MuteMembers, permName: 'Mute Members', cd: 5 },
    vunmuteall: { cat: 'voice', icon: 'mic', title: 'فك كتم الروم', desc: 'يفك الكتم عن اللي كتمهم !vmuteall فقط (ما يلمس اللي مكتومين بعقوبة !vmute).', usage: '!vunmuteall', perm: P.MuteMembers, permName: 'Mute Members', cd: 5 },
    vkickall: { cat: 'voice', icon: 'kick', title: 'طرد كل اللي بالروم', desc: 'يفصل كل اللي بالروم الصوتي (رومك أو المحدد) بعد تأكيد. ما يفصل صاحب الأمر.', usage: '!vkickall [#روم]', perm: P.MoveMembers, permName: 'Move Members', cd: 10 },
    vsummon: { cat: 'voice', icon: 'fast', title: 'سحب رتبة لرومك', desc: 'يسحب كل أعضاء الرتبة اللي هم بروم صوتي (غير رومك) إلى الروم الصوتي اللي أنت فيه.', usage: '!vsummon <@رتبة>', perm: P.MoveMembers, permName: 'Move Members', cd: 10 },
    vlock: { cat: 'voice', icon: 'lock', title: 'قفل روم صوتي', desc: 'يمنع الدخول للروم الصوتي (رومك أو المحدد) مع إبقاء اللي داخله. فتحه بـ !vunlock يرجع الصلاحية لحالتها الأصلية.', usage: '!vlock [#روم]', perm: P.ManageChannels, permName: 'Manage Channels', cd: 3 },
    vunlock: { cat: 'voice', icon: 'check', title: 'فتح روم صوتي', desc: 'يفتح الروم الصوتي اللي قفلته !vlock ويرجع صلاحية الدخول لحالتها قبل القفل.', usage: '!vunlock [#روم]', perm: P.ManageChannels, permName: 'Manage Channels', cd: 3 },
    rolestrip: { cat: 'roles', icon: 'minus', title: 'سحب رتبة من الكل', desc: 'يسحب الرتبة من كل اللي عندهم إياها (عكس !roleall) بعد تأكيد. فيه زر إيقاف.', usage: '!rolestrip <@رتبة>', perm: P.ManageRoles, permName: 'Manage Roles', cd: 20 },
    norole: { cat: 'roles', icon: 'users', title: 'أعضاء بدون رتب', desc: 'يعرض الأعضاء اللي ما عندهم أي رتبة. أضف bots لعرض البوتات، أو all للكل.', usage: '!norole [bots | all]', perm: P.ManageRoles, permName: 'Manage Roles', cd: 10 },
  });

  /* ═════════════ ccreate ═════════════ */
  const TYPE_MAP = new Map([
    ...['text', 't', 'chat', 'كتابي', 'نصي'].map((k) => [k, CT.GuildText]),
    ...['voice', 'v', 'vc', 'صوتي', 'فويس'].map((k) => [k, CT.GuildVoice]),
    ...['category', 'cat', 'تصنيف', 'كاتيجوري'].map((k) => [k, CT.GuildCategory]),
    ...['stage', 'ستيج'].map((k) => [k, CT.GuildStageVoice]),
    ...['forum', 'منتدى'].map((k) => [k, CT.GuildForum]),
    ...['news', 'announcement', 'اعلانات', 'إعلانات'].map((k) => [k, CT.GuildAnnouncement]),
  ]);
  RUN.ccreate = async (msg, args) => {
    const g = msg.guild, rest = [...args];
    let type = CT.GuildText;
    if (rest[0] && TYPE_MAP.has(rest[0].toLowerCase())) type = TYPE_MAP.get(rest.shift().toLowerCase());
    let parent = null;
    const ci = rest.findIndex((x) => /^<#\d{17,20}>$/.test(x));
    if (ci >= 0) {
      parent = g.channels.cache.get(/\d+/.exec(rest[ci])[0]);
      rest.splice(ci, 1);
      if (parent?.type !== CT.GuildCategory) return void (await failR(msg, ':ic-warn: المكان لازم يكون **تصنيف** (Category).'));
      if (type === CT.GuildCategory) return void (await failR(msg, ':ic-warn: التصنيف ما ينحط داخل تصنيف.'));
      if (!canManageCh(msg, parent)) return void (await failR(msg, ':ic-cross: ما عندك صلاحية إدارة الرومات داخل هذا التصنيف.'));
    }
    const names = rest.join(' ').split('|').map((x) => x.trim()).filter(Boolean);
    if (!names.length) return void (await usage(msg, 'ccreate'));
    if (names.length > 10) return void (await failR(msg, ':ic-warn: الحد الأقصى **10** رومات بالمرة الوحدة.'));
    if (names.some((n) => n.length > 100)) return void (await failR(msg, ':ic-warn: اسم الروم أقصاه 100 حرف.'));
    const made = []; let err = null;
    for (const name of names) {
      try { made.push(await g.channels.create({ name, type, parent: parent?.id, reason: auditReason(msg, 'ccreate') })); }
      catch (e) { err = e.message; break; }
      if (names.length > 1) await sleep(400);
    }
    if (!made.length) return void (await failR(msg, `:ic-cross: فشل الإنشاء — ${err || 'تأكد من صلاحيات البوت (Manage Channels)'}${type === CT.GuildAnnouncement || type === CT.GuildForum || type === CT.GuildStageVoice ? '\n-# هذا النوع يحتاج سيرفر Community.' : ''}`));
    await done(msg, 'ccreate', COLOR.ok, ':ic-plus: تم إنشاء الروم', `**النوع:** ${TYPE_NAME[type]}${parent ? ` • **التصنيف:** <#${parent.id}>` : ''}`, [
      ...made.map((c) => `<#${c.id}>`),
      ...(err ? [`:ic-warn: توقفت بعد \`${made.length}\` من \`${names.length}\` — ${err}`] : []),
      `:ic-user: **بواسطة:** <@${msg.author.id}>`,
    ]);
  };

  /* ═════════════ cdelete ═════════════ */
  RUN.cdelete = async (msg, args) => {
    const g = msg.guild;
    const refs = args.length && args.every((x) => REF.test(x)) ? args : args.join(' ').split('|').map((x) => x.trim()).filter(Boolean);
    if (!refs.length) return void (await usage(msg, 'cdelete'));
    if (refs.length > 25) return void (await failR(msg, ':ic-warn: الحد الأقصى **25** روم بالمرة الوحدة.'));
    const used = await botIds(g);
    const ok = [], skip = [];
    for (const ref of new Set(refs)) {
      const ch = findCh(g, ref);
      if (!ch) { skip.push(`\`${ref.slice(0, 40)}\` — ما لقيته`); continue; }
      if (ok.some((c) => c.id === ch.id)) continue;
      if (ch.id === msg.channelId) { skip.push(`<#${ch.id}> — هذا الروم اللي تكتب فيه، اكتب الأمر من روم ثاني`); continue; }
      if (!ch.deletable) { skip.push(`<#${ch.id}> — البوت ما يقدر يحذفه`); continue; }
      if (!canManageCh(msg, ch)) { skip.push(`<#${ch.id}> — ما عندك صلاحية عليه`); continue; }
      ok.push(ch);
    }
    if (!ok.length) return void (await failR(msg, `:ic-warn: ما في شي أحذفه.\n${skip.join('\n')}`));
    const lines = ok.map((c) => `<#${c.id}> \`${TYPE_NAME[c.type] || 'روم'}\`${c.type === CT.GuildCategory ? ' — الرومات داخله تبقى' : ''}${used.has(c.id) ? ' :ic-warn: مستخدم بإعدادات البوت' : ''}`);
    if (skip.length) lines.push('', '**تم تجاهل:**', ...skip);
    const c = await ask(msg, { title: ':ic-trash: تأكيد حذف الرومات', head: `راح أحذف **${ok.length}** روم نهائياً. متأكد؟`, lines, yes: ':ic-trash: احذف' });
    if (!c) return;
    const gone = []; let bad = 0;
    for (const ch of ok) {
      const label = `${ch.type === CT.GuildCategory ? '' : '#'}${ch.name}`;
      try { await ch.delete(auditReason(msg, 'cdelete')); gone.push(label); } catch { bad++; }
      await sleep(400);
    }
    await c.delete().catch(() => {});
    await done(msg, 'cdelete', gone.length ? COLOR.bad : COLOR.warn, ':ic-trash: تم حذف الرومات', `**${gone.length}** من ${ok.length}`, [
      ...gone.map((n) => `\`${n}\``), ...(bad ? [`:ic-cross: فشل \`${bad}\``] : []), `:ic-user: **بواسطة:** <@${msg.author.id}>`,
    ]);
  };

  /* ═════════════ cclone ═════════════ */
  RUN.cclone = async (msg, args) => {
    const g = msg.guild;
    let rest = [...args], src = msg.channel;
    if (rest[0] && REF.test(rest[0])) { src = findCh(g, rest.shift()); if (!src) return void (await failR(msg, ':ic-cross: ما لقيت الروم.')); }
    const all = rest.some((x) => /^(all|الكل)$/i.test(x));
    rest = rest.filter((x) => !/^(all|الكل)$/i.test(x));
    if (src.isThread?.()) return void (await failR(msg, ':ic-warn: ما أقدر أنسخ الثريدات.'));
    if (!canManageCh(msg, src)) return void (await failR(msg, ':ic-cross: ما عندك صلاحية على هذا الروم.'));
    const name = rest.join(' ').trim().slice(0, 100);
    const reason = auditReason(msg, 'cclone');
    let copy;
    try { copy = await src.clone({ name: name || src.name, reason }); }
    catch (e) { return void (await failR(msg, `:ic-cross: فشل النسخ — ${e.message}`)); }
    await copy.setPosition(src.position + 1, { reason }).catch(() => {});
    let kids = 0, bad = 0;
    if (all && src.type === CT.GuildCategory) {
      const list = [...g.channels.cache.filter((c) => c.parentId === src.id).values()].sort((x, y) => x.rawPosition - y.rawPosition).slice(0, 50);
      for (const k of list) { try { await k.clone({ parent: copy.id, reason }); kids++; } catch { bad++; } await sleep(450); }
    }
    await done(msg, 'cclone', COLOR.ok, ':ic-archive: تم النسخ', `<#${src.id}> ← <#${copy.id}>`, [
      ...(all && src.type === CT.GuildCategory ? [`**الرومات المنسوخة:** \`${kids}\`${bad ? ` • فشل \`${bad}\`` : ''}`] : []),
      `:ic-user: **بواسطة:** <@${msg.author.id}>`,
    ]);
  };

  /* ═════════════ cmove ═════════════ */
  RUN.cmove = async (msg, args) => {
    const g = msg.guild;
    const ch = args[0] && REF.test(args[0]) ? findCh(g, args[0]) : null;
    if (!ch) return void (await usage(msg, 'cmove'));
    const opts = args.slice(1).filter((x) => !/^(sync|مزامنة)$/i.test(x));
    const sync = args.slice(1).some((x) => /^(sync|مزامنة)$/i.test(x));
    if (!opts.length) return void (await usage(msg, 'cmove'));
    if (!canManageCh(msg, ch)) return void (await failR(msg, ':ic-cross: ما عندك صلاحية على هذا الروم.'));
    const reason = auditReason(msg, 'cmove'), w = opts[0].toLowerCase(), isCat = ch.type === CT.GuildCategory;
    const before = isCat ? `ترتيب ${ch.position + 1}` : (ch.parentId ? `<#${ch.parentId}>` : '`بدون تصنيف`');
    let note;
    try {
      if (/^(up|down|فوق|تحت)$/.test(w)) {
        const n = clamp(parseInt(opts[1], 10) || 1, 1, 50), up = /^(up|فوق)$/.test(w);
        await ch.setPosition(up ? -n : n, { relative: true, reason });
        note = `${up ? 'طلع' : 'نزل'} \`${n}\``;
      } else if (/^(top|bottom|اعلى|أعلى|اسفل|أسفل)$/.test(w)) {
        const top = /^(top|اعلى|أعلى)$/.test(w);
        const sib = [...g.channels.cache.values()].filter((c) => c.parentId === ch.parentId && GROUP(c) === GROUP(ch));
        await ch.setPosition(top ? 0 : Math.max(0, sib.length - 1), { reason });
        note = top ? 'صار بأول القائمة' : 'صار بآخر القائمة';
      } else if (/^(none|null|0|بدون)$/.test(w)) {
        if (isCat) return void (await failR(msg, ':ic-warn: التصنيف ما ينحط داخل تصنيف.'));
        await ch.setParent(null, { lockPermissions: false, reason });
        note = 'طلع من التصنيف';
      } else {
        if (isCat) return void (await failR(msg, ':ic-warn: التصنيف ما ينحط داخل تصنيف. للترتيب استخدم up / down / top / bottom.'));
        const cat = findCh(g, REF.test(opts[0]) ? opts[0] : opts.join(' '));
        if (cat?.type !== CT.GuildCategory) return void (await failR(msg, ':ic-warn: ما لقيت التصنيف (استخدم منشن التصنيف أو الآيدي).'));
        if (!canManageCh(msg, cat)) return void (await failR(msg, ':ic-cross: ما عندك صلاحية على التصنيف الجديد.'));
        await ch.setParent(cat, { lockPermissions: sync, reason });
        note = `انتقل إلى <#${cat.id}>${sync ? ' • تمت مزامنة الصلاحيات' : ''}`;
      }
    } catch (e) { return void (await failR(msg, `:ic-cross: فشل النقل — ${e.message}`)); }
    await done(msg, 'cmove', COLOR.ok, ':ic-right: تم النقل', `<#${ch.id}> — ${note}`, [
      `**قبل:** ${before}`, `**بعد:** ${isCat ? `ترتيب ${(g.channels.cache.get(ch.id)?.position ?? ch.position) + 1}` : (g.channels.cache.get(ch.id)?.parentId ? `<#${g.channels.cache.get(ch.id).parentId}>` : '`بدون تصنيف`')}`,
      `:ic-user: **بواسطة:** <@${msg.author.id}>`,
    ]);
  };

  /* ═════════════ emptychannels ═════════════ */
  RUN.emptychannels = async (msg, args) => {
    const g = msg.guild, days = clamp(parseInt(args.find((x) => /^\d+$/.test(x)), 10) || 30, 1, 365);
    const used = await botIds(g);
    const sys = new Set([g.rulesChannelId, g.publicUpdatesChannelId, g.systemChannelId, g.safetyAlertsChannelId, g.afkChannelId, g.widgetChannelId].filter(Boolean));
    const now = Date.now(), limit = days * 864e5, found = [];
    let skippedBot = 0;
    for (const ch of g.channels.cache.values()) {
      if (![CT.GuildText, CT.GuildAnnouncement, CT.GuildForum].includes(ch.type)) continue;
      if (!ch.permissionsFor(msg.member)?.has(P.ViewChannel)) continue;      // ما نكشف رومات مخفية عن صاحب الأمر
      if (sys.has(ch.id)) continue;
      if (used.has(ch.id)) { skippedBot++; continue; }
      const last = ch.lastMessageId, t = last ? SnowflakeUtil.timestampFrom(last) : ch.createdTimestamp;
      if (now - t >= limit) found.push({ id: ch.id, t, never: !last });
    }
    found.sort((x, y) => x.t - y.t);
    const foot = `الفحص حسب آخر رسالة (حتى لو انحذفت) • الرومات الصوتية ما تنفحص${skippedBot ? ` • تجاهلت ${skippedBot} روم يستخدمه البوت` : ''}`;
    if (!found.length) return void (await say(msg, 'emptychannels', payload(card({ color: COLOR.ok, title: ':ic-search: رومات خاملة', head: `:ic-check: ما في رومات خاملة من **${days}** يوم.`, footer: foot }))));
    const d = (t) => Math.floor((now - t) / 864e5);
    const lines = found.slice(0, 25).map((x, i) => `\`${i + 1}\` <#${x.id}> — ${x.never ? `بدون رسائل (منذ \`${d(x.t)}\` يوم)` : `آخر رسالة قبل \`${d(x.t)}\` يوم`}`);
    if (found.length > 25) lines.push(`-# +${found.length - 25} روم آخر ما انعرض`);
    await say(msg, 'emptychannels', payload(card({ color: COLOR.warn, title: ':ic-search: رومات خاملة', head: `**${found.length}** روم بدون نشاط من **${days}** يوم أو أكثر`, lines, footer: `${foot} • للحذف: !cdelete` })));
  };

  /* ═════════════ emptyroles ═════════════ */
  const looksSeparator = (n) => !/[\p{L}\p{N}]/u.test(n) || /([^\p{L}\p{N}\s])\1{2,}/u.test(n) || /[━─═▬╼╾┈┄\-_=~•·]{3,}/.test(n);
  RUN.emptyroles = async (msg, args) => {
    const g = msg.guild;
    if (busy.has(g.id)) return void (await failR(msg, ':ic-hourglass: في عملية جماعية شغّالة الحين، انتظر تخلص.'));
    if (!(await fullMembers(g))) return void (await failR(msg, ':ic-warn: ما قدرت أجلب كل الأعضاء، جرّب بعد شوي (بدون القائمة الكاملة ممكن أحسب رتبة مستخدمة على أنها فارغة).'));
    const skipIds = new Set(args.map((x) => /^<@&(\d{17,20})>$/.exec(x)?.[1] || (/^\d{17,20}$/.test(x) ? x : null)).filter(Boolean));
    const used = await botIds(g), ovr = new Set();
    for (const ch of g.channels.cache.values()) for (const id of ch.permissionOverwrites?.cache?.keys() || []) ovr.add(id);
    const myTop = msg.member.roles.highest.position, sup = isSup(msg);
    const found = [], sk = { bot: 0, ovr: 0, sep: 0, high: 0, ex: 0 };
    for (const r of g.roles.cache.values()) {
      if (r.id === g.id || r.managed || r.members.size) continue;
      if (skipIds.has(r.id)) { sk.ex++; continue; }
      if (!r.editable || (!sup && r.position >= myTop)) { sk.high++; continue; }
      if (used.has(r.id)) { sk.bot++; continue; }
      if (ovr.has(r.id)) { sk.ovr++; continue; }
      if (looksSeparator(r.name)) { sk.sep++; continue; }
      found.push(r);
    }
    found.sort((x, y) => y.position - x.position);
    const notes = [sk.bot && `${sk.bot} يستخدمها البوت`, sk.ovr && `${sk.ovr} لها صلاحيات برومات`, sk.sep && `${sk.sep} فواصل`, sk.high && `${sk.high} أعلى منك/من البوت`, sk.ex && `${sk.ex} مستثناة`].filter(Boolean);
    const foot = notes.length ? `ما انحسب: ${notes.join(' • ')}` : undefined;
    if (!found.length) return void (await say(msg, 'emptyroles', payload(card({ color: COLOR.ok, title: ':ic-tag: رتب بدون أعضاء', head: ':ic-check: ما في رتب فارغة تنحذف.', footer: foot }))));

    const id = `sk:er:${msg.id}`;
    const list = found.slice(0, 30).map((r) => `<@&${r.id}>`);
    if (found.length > 30) list.push(`-# +${found.length - 30} رتبة أخرى`);
    const view = (rows) => payload(card({ color: COLOR.warn, title: ':ic-tag: رتب بدون أعضاء', head: `**${found.length}** رتبة فارغة`, lines: list, footer: foot, rows }));
    const sent = await msg.reply(view([row(btn(`${id}:d`, `:ic-trash: حذف الكل (${found.length})`, ButtonStyle.Danger), btn(`${id}:n`, ':ic-cross: إلغاء', ButtonStyle.Secondary))])).catch(() => null);
    if (!sent) return;
    const filter = (x) => x.user.id === msg.author.id && x.customId.startsWith(id);
    let i;
    try { i = await sent.awaitMessageComponent({ filter, time: 90000 }); } catch { return void (await sent.edit(view([])).catch(() => {})); }
    if (i.customId !== `${id}:d`) { await i.deferUpdate().catch(() => {}); return void (await sent.delete().catch(() => {})); }
    await i.update(payload(card({
      color: COLOR.bad, title: ':ic-warn: تأكيد نهائي', head: `راح تنحذف **${found.length}** رتبة نهائياً. متأكد؟`, lines: list,
      rows: [row(btn(`${id}:y`, ':ic-trash: نعم، احذف', ButtonStyle.Danger), btn(`${id}:c`, ':ic-cross: إلغاء', ButtonStyle.Secondary))],
    }))).catch(() => {});
    let i2;
    try { i2 = await sent.awaitMessageComponent({ filter, time: 30000 }); } catch { return void (await sent.delete().catch(() => {})); }
    await i2.deferUpdate().catch(() => {});
    if (i2.customId !== `${id}:y`) return void (await sent.delete().catch(() => {}));
    busy.add(g.id);
    let r;
    try {
      r = await batch(msg, sent, {
        title: ':ic-trash: حذف الرتب الفارغة', items: found, delay: 600,
        work: async (role) => {
          const cur = g.roles.cache.get(role.id);
          if (!cur || cur.members.size || !cur.editable) throw new Error('skip');     // انحذفت / صار فيها أعضاء بالأثناء
          await cur.delete(auditReason(msg, 'emptyroles'));
        },
      });
    } finally { busy.delete(g.id); }
    await done(msg, 'emptyroles', r.ok ? COLOR.bad : COLOR.warn, ':ic-trash: تم حذف الرتب الفارغة', `**${r.ok}** من ${r.total}`, tail(r, msg));
  };

  /* ═════════════ الأسماء: nickreset • nickresetall • dehoist ═════════════ */
  /* الرموز اللي ترفع الاسم لأول القائمة: ! " # $ % & ' ( ) * + , - . / : ; < = > ? @ [ \ ] ^ _ ` + مسافات وحروف مخفية بأول الاسم */
  const HOIST = /^[\s\u200B-\u200F\u2060\uFEFF!-\/:-@[-`]+/;
  const isHoisted = (n) => HOIST.test(n);
  const cleanName = (n) => n.replace(HOIST, '').trim().slice(0, 32) || 'عضو';

  RUN.nickreset = async (msg, args) => {
    const g = msg.guild;
    const id = idOf(args[0]) || (await refUser(msg))?.id;
    if (!id) return void (await usage(msg, 'nickreset'));
    const m = await g.members.fetch(id).catch(() => null);
    if (!m) return void (await failR(msg, ':ic-cross: العضو مو موجود بالسيرفر.'));
    if (!m.nickname) return void (await failR(msg, ':ic-warn: العضو ما عنده نك نيم.'));
    if (!canTouch(msg, m)) return void (await failR(msg, ':ic-cross: ما أقدر أعدّل هذا العضو (رتبته أعلى منك أو من البوت).'));
    const old = m.nickname;
    try { await m.setNickname(null, auditReason(msg, 'nickreset')); } catch { return void (await failR(msg, ':ic-cross: فشل — يحتاج البوت Manage Nicknames ورتبة أعلى من العضو.')); }
    await done(msg, 'nickreset', COLOR.ok, ':ic-refresh: تم إرجاع الاسم', `<@${m.id}>`, [`**النك القديم:** \`${old}\``, `**الاسم الحالي:** \`${m.displayName}\``, `:ic-user: **بواسطة:** <@${msg.author.id}>`]);
  };

  RUN.nickresetall = async (msg) => {
    const g = msg.guild;
    if (busy.has(g.id)) return void (await failR(msg, ':ic-hourglass: في عملية جماعية شغّالة الحين، انتظر تخلص.'));
    await someMembers(g);
    const withNick = [...g.members.cache.values()].filter((m) => m.nickname);
    const items = withNick.filter((m) => canTouch(msg, m));
    if (!withNick.length) return void (await failR(msg, ':ic-warn: ما أحد عنده نك نيم.'));
    if (!items.length) return void (await failR(msg, ':ic-warn: ما أقدر أعدّل أي واحد منهم (رتبهم أعلى منك أو من البوت).'));
    const delay = 700;
    const c = await ask(msg, {
      title: ':ic-refresh: تأكيد إرجاع كل النكات', head: `راح أمسح النك نيم من **${items.length}** عضو (يأخذ حوالي ${dur(items.length * delay)}).`,
      lines: [...(withNick.length > items.length ? [`:ic-warn: \`${withNick.length - items.length}\` ما أقدر عليهم (رتبهم أعلى)`] : []), '-# تقدر توقف العملية بزر «إيقاف» أثناء التنفيذ.'], yes: ':ic-check: نعم، نفّذ', sec: 30,
    });
    if (!c) return;
    busy.add(g.id);
    let r;
    try { r = await batch(msg, c, { title: ':ic-refresh: إرجاع النكات', items, delay, work: (m) => m.setNickname(null, auditReason(msg, 'nickresetall')) }); }
    finally { busy.delete(g.id); }
    await done(msg, 'nickresetall', r.ok ? COLOR.ok : COLOR.warn, ':ic-refresh: انتهى إرجاع النكات', `**${r.ok}** من ${r.total}`, tail(r, msg));
  };

  RUN.dehoist = async (msg, args) => {
    const g = msg.guild;
    if (args.length) {
      const id = idOf(args[0]);
      if (!id) return void (await usage(msg, 'dehoist'));
      const m = await g.members.fetch(id).catch(() => null);
      if (!m) return void (await failR(msg, ':ic-cross: العضو مو موجود بالسيرفر.'));
      if (!isHoisted(m.displayName)) return void (await failR(msg, ':ic-warn: اسم العضو ما يرفعه (ما يبدأ برمز).'));
      if (!canTouch(msg, m)) return void (await failR(msg, ':ic-cross: ما أقدر أعدّل هذا العضو (رتبته أعلى منك أو من البوت).'));
      const old = m.displayName, neu = cleanName(old);
      try { await m.setNickname(neu, auditReason(msg, 'dehoist')); } catch { return void (await failR(msg, ':ic-cross: فشل — يحتاج البوت Manage Nicknames ورتبة أعلى من العضو.')); }
      return void (await done(msg, 'dehoist', COLOR.ok, ':ic-sparkles: تمت إزالة رمز الرفع', `<@${m.id}>`, [`**قبل:** \`${old}\``, `**بعد:** \`${neu}\``, `:ic-user: **بواسطة:** <@${msg.author.id}>`]));
    }
    if (busy.has(g.id)) return void (await failR(msg, ':ic-hourglass: في عملية جماعية شغّالة الحين، انتظر تخلص.'));
    await someMembers(g);
    const hoisted = [...g.members.cache.values()].filter((m) => isHoisted(m.displayName));
    const items = hoisted.filter((m) => canTouch(msg, m));
    if (!hoisted.length) return void (await say(msg, 'dehoist', payload(card({ color: COLOR.ok, title: ':ic-sparkles: إزالة رموز الرفع', head: ':ic-check: ما في أحد اسمه يرفعه لأول القائمة.' }))));
    if (!items.length) return void (await failR(msg, ':ic-warn: ما أقدر أعدّل أي واحد منهم (رتبهم أعلى منك أو من البوت).'));
    const delay = 700, sample = items.slice(0, 8).map((m) => `<@${m.id}> \`${m.displayName.slice(0, 20)}\` ← \`${cleanName(m.displayName).slice(0, 20)}\``);
    const c = await ask(msg, {
      title: ':ic-sparkles: تأكيد إزالة رموز الرفع', head: `راح أعدّل أسماء **${items.length}** عضو (يأخذ حوالي ${dur(items.length * delay)}).`,
      lines: [...sample, ...(items.length > 8 ? [`-# +${items.length - 8} آخرين`] : []), ...(hoisted.length > items.length ? [`:ic-warn: \`${hoisted.length - items.length}\` ما أقدر عليهم (رتبهم أعلى)`] : [])], yes: ':ic-check: نعم، نفّذ', sec: 30,
    });
    if (!c) return;
    busy.add(g.id);
    let r;
    try { r = await batch(msg, c, { title: ':ic-sparkles: إزالة رموز الرفع', items, delay, work: (m) => m.setNickname(cleanName(m.displayName), auditReason(msg, 'dehoist')) }); }
    finally { busy.delete(g.id); }
    await done(msg, 'dehoist', r.ok ? COLOR.ok : COLOR.warn, ':ic-sparkles: انتهت إزالة رموز الرفع', `**${r.ok}** من ${r.total}`, tail(r, msg));
  };

  /* ═════════════ الفويس: vmuteall • vunmuteall • vkickall • vsummon • vlock • vunlock ═════════════ */
  const KFILE = path.join(DATA_DIR, 'serverkit.json');
  let kdb = {};
  try { kdb = JSON.parse(fs.readFileSync(KFILE, 'utf8')); } catch { kdb = {}; }
  const K = (gid) => (kdb[gid] ||= { muted: [], locks: {} });
  const ksave = () => saveLater('serverkit', KFILE, () => kdb, 800);
  const vch = (msg, args) => {
    const id = args.map((x) => /^<#(\d{17,20})>$/.exec(x)?.[1]).find(Boolean);
    const c = id ? msg.guild.channels.cache.get(id) : msg.member.voice?.channel;
    return c?.isVoiceBased?.() ? c : null;
  };
  const noVc = (msg, key) => failR(msg, `:ic-warn: ادخل روم صوتي أو حدد روم صوتي.\n**الاستخدام:** \`${DEFS[key].usage}\``);
  const isStaff = (m) => m.permissions.has(P.Administrator) || m.permissions.has(P.MuteMembers) || m.permissions.has(P.MoveMembers);

  RUN.vmuteall = async (msg, args) => {
    const g = msg.guild, ch = vch(msg, args);
    if (!ch) return void (await noVc(msg, 'vmuteall'));
    const list = [...ch.members.values()].filter((m) => !isStaff(m) && m.id !== msg.author.id && !m.voice.serverMute);
    if (!list.length) return void (await failR(msg, ':ic-warn: ما في أحد أكتمه بهذا الروم (الكل مكتوم أو مشرفين).'));
    let ok = 0, bad = 0; const k = K(g.id);
    for (const m of list) {
      try { await m.voice.setMute(true, auditReason(msg, 'vmuteall')); ok++; if (!k.muted.includes(m.id)) k.muted.push(m.id); } catch { bad++; }
      await sleep(150);
    }
    ksave();
    await done(msg, 'vmuteall', ok ? COLOR.ok : COLOR.warn, ':ic-micoff: تم كتم الروم', `<#${ch.id}>`, [
      `:ic-check: **انكتم:** \`${ok}\``, ...(bad ? [`:ic-cross: **فشل:** \`${bad}\``] : []),
      '-# المشرفين مستثنين • اللي يدخلون بعد الأمر ما ينكتمون • الفك: !vunmuteall', `:ic-user: **بواسطة:** <@${msg.author.id}>`,
    ]);
  };
  RUN.vunmuteall = async (msg) => {
    const g = msg.guild, k = K(g.id);
    const list = k.muted.map((id) => g.members.cache.get(id)).filter((m) => m?.voice?.channelId && m.voice.serverMute);
    if (!k.muted.length) return void (await failR(msg, ':ic-warn: ما في أحد مكتوم بـ !vmuteall.'));
    let ok = 0, bad = 0;
    for (const m of list) { try { await m.voice.setMute(false, auditReason(msg, 'vunmuteall')); ok++; } catch { bad++; } await sleep(150); }
    k.muted = []; ksave();
    await done(msg, 'vunmuteall', COLOR.ok, ':ic-mic: تم فك الكتم', `**${ok}** عضو`, [...(bad ? [`:ic-cross: **فشل:** \`${bad}\``] : []), `:ic-user: **بواسطة:** <@${msg.author.id}>`]);
  };
  RUN.vkickall = async (msg, args) => {
    const ch = vch(msg, args);
    if (!ch) return void (await noVc(msg, 'vkickall'));
    const list = [...ch.members.values()].filter((m) => m.id !== msg.author.id);
    if (!list.length) return void (await failR(msg, ':ic-warn: ما في أحد بالروم غيرك.'));
    const c = await ask(msg, { title: ':ic-kick: تأكيد طرد الكل', head: `راح أفصل **${list.length}** عضو من <#${ch.id}>. متأكد؟`, yes: ':ic-kick: نعم، اطردهم' });
    if (!c) return;
    let ok = 0, bad = 0;
    for (const m of list) { if (m.voice.channelId !== ch.id) continue; try { await m.voice.disconnect(auditReason(msg, 'vkickall')); ok++; } catch { bad++; } await sleep(150); }
    await c.delete().catch(() => {});
    await done(msg, 'vkickall', ok ? COLOR.warn : COLOR.bad, ':ic-kick: تم الطرد من الروم', `<#${ch.id}>`, [`:ic-check: **انطرد:** \`${ok}\``, ...(bad ? [`:ic-cross: **فشل:** \`${bad}\``] : []), `:ic-user: **بواسطة:** <@${msg.author.id}>`]);
  };
  RUN.vsummon = async (msg, args) => {
    const g = msg.guild, to = msg.member.voice?.channel;
    const rid = args.map((x) => /^<@&(\d{17,20})>$/.exec(x)?.[1] || (/^\d{17,20}$/.test(x) ? x : null)).find(Boolean);
    const role = rid ? g.roles.cache.get(rid) : g.roles.cache.find((r) => r.name.toLowerCase() === args.join(' ').toLowerCase());
    if (!role) return void (await usage(msg, 'vsummon'));
    if (!to) return void (await failR(msg, ':ic-warn: لازم تكون داخل روم صوتي عشان أسحبهم لك.'));
    await someMembers(g);
    const list = [...g.members.cache.values()].filter((m) => m.roles.cache.has(role.id) && m.voice?.channelId && m.voice.channelId !== to.id && !m.user.bot);
    if (!list.length) return void (await failR(msg, ':ic-warn: ما في أحد من الرتبة بروم صوتي ثاني.'));
    let ok = 0, bad = 0;
    for (const m of list) { try { await m.voice.setChannel(to, auditReason(msg, 'vsummon')); ok++; } catch { bad++; } await sleep(150); }
    await done(msg, 'vsummon', ok ? COLOR.ok : COLOR.warn, ':ic-fast: تم السحب', `<@&${role.id}> ➜ <#${to.id}>`, [`:ic-check: **انسحب:** \`${ok}\``, ...(bad ? [`:ic-cross: **فشل:** \`${bad}\``] : []), `:ic-user: **بواسطة:** <@${msg.author.id}>`]);
  };
  RUN.vlock = async (msg, args) => {
    const g = msg.guild, ch = vch(msg, args);
    if (!ch) return void (await noVc(msg, 'vlock'));
    if (!canManageCh(msg, ch)) return void (await failR(msg, ':ic-cross: ما عندك صلاحية على هذا الروم.'));
    const k = K(g.id), ow = ch.permissionOverwrites.cache.get(g.id);
    if (k.locks[ch.id]) return void (await failR(msg, ':ic-warn: الروم مقفول أصلاً.'));
    const prev = ow?.allow.has(P.Connect) ? 'allow' : ow?.deny.has(P.Connect) ? 'deny' : null;
    if (prev === 'deny') return void (await failR(msg, ':ic-warn: الروم ممنوع الدخول له أصلاً (قفل يدوي).'));
    try { await ch.permissionOverwrites.edit(g.id, { Connect: false }, { reason: auditReason(msg, 'vlock') }); }
    catch { return void (await failR(msg, ':ic-cross: فشل — يحتاج البوت Manage Channels / Manage Roles على الروم.')); }
    k.locks[ch.id] = { prev }; ksave();
    await done(msg, 'vlock', COLOR.bad, ':ic-lock: تم قفل الروم الصوتي', `<#${ch.id}>`, ['اللي داخله يبقون • ما أحد يقدر يدخل', `:ic-user: **بواسطة:** <@${msg.author.id}>`]);
  };
  RUN.vunlock = async (msg, args) => {
    const g = msg.guild, ch = vch(msg, args);
    if (!ch) return void (await noVc(msg, 'vunlock'));
    if (!canManageCh(msg, ch)) return void (await failR(msg, ':ic-cross: ما عندك صلاحية على هذا الروم.'));
    const k = K(g.id), rec = k.locks[ch.id];
    if (!rec && !ch.permissionOverwrites.cache.get(g.id)?.deny.has(P.Connect)) return void (await failR(msg, ':ic-warn: الروم مو مقفول.'));
    const val = rec?.prev === 'allow' ? true : null;     // null = يمسح المنع ويرجع للوراثة
    try { await ch.permissionOverwrites.edit(g.id, { Connect: val }, { reason: auditReason(msg, 'vunlock') }); }
    catch { return void (await failR(msg, ':ic-cross: فشل — يحتاج البوت Manage Channels / Manage Roles على الروم.')); }
    delete k.locks[ch.id]; ksave();
    await done(msg, 'vunlock', COLOR.ok, ':ic-check: تم فتح الروم الصوتي', `<#${ch.id}>`, [`:ic-user: **بواسطة:** <@${msg.author.id}>`]);
  };

  /* ═════════════ الرتب: rolestrip • norole ═════════════ */
  RUN.rolestrip = async (msg, args) => {
    const g = msg.guild;
    const rid = args.map((x) => /^<@&(\d{17,20})>$/.exec(x)?.[1] || (/^\d{17,20}$/.test(x) ? x : null)).find(Boolean);
    const role = rid ? g.roles.cache.get(rid) : g.roles.cache.find((r) => r.name.toLowerCase() === args.join(' ').toLowerCase());
    if (!role) return void (await usage(msg, 'rolestrip'));
    if (role.id === g.id) return void (await failR(msg, ':ic-cross: ما تقدر تسحب @everyone.'));
    if (role.managed) return void (await failR(msg, ':ic-cross: هذي رتبة بوت/بوست (مُدارة) ما تنسحب.'));
    if (!isSup(msg) && role.position >= msg.member.roles.highest.position) return void (await failR(msg, ':ic-cross: هذي الرتبة أعلى منك أو تساوي رتبتك.'));
    if (!role.editable) return void (await failR(msg, ':ic-cross: رتبة البوت أقل من هذي الرتبة (ارفع رتبة البوت).'));
    if (busy.has(g.id)) return void (await failR(msg, ':ic-hourglass: في عملية جماعية شغّالة الحين، انتظر تخلص.'));
    await someMembers(g);
    const items = [...role.members.values()];
    if (!items.length) return void (await failR(msg, ':ic-warn: ما في أحد عنده الرتبة.'));
    const delay = 450;
    const c = await ask(msg, { title: ':ic-minus: تأكيد سحب الرتبة من الكل', head: `راح أسحب <@&${role.id}> من **${items.length}** عضو (حوالي ${dur(items.length * delay)}). متأكد؟`, lines: ['-# تقدر توقفها بزر «إيقاف» أثناء التنفيذ.'], yes: ':ic-check: نعم، اسحبها', sec: 30 });
    if (!c) return;
    busy.add(g.id);
    let r;
    try { r = await batch(msg, c, { title: ':ic-minus: سحب الرتبة', items, delay, work: (m) => m.roles.remove(role, auditReason(msg, 'rolestrip')) }); }
    finally { busy.delete(g.id); }
    await done(msg, 'rolestrip', r.ok ? COLOR.bad : COLOR.warn, ':ic-minus: تم سحب الرتبة', `<@&${role.id}> — **${r.ok}** من ${r.total}`, tail(r, msg));
  };
  RUN.norole = async (msg, args) => {
    const g = msg.guild, mode = args.find((x) => /^(bots|all)$/i.test(x))?.toLowerCase() || 'humans';
    await someMembers(g);
    const list = [...g.members.cache.values()].filter((m) => m.roles.cache.size <= 1 && (mode === 'all' || (mode === 'bots' ? m.user.bot : !m.user.bot)));
    const what = mode === 'bots' ? 'بوت' : mode === 'all' ? 'حساب' : 'عضو';
    if (!list.length) return void (await say(msg, 'norole', payload(card({ color: COLOR.ok, title: ':ic-users: أعضاء بدون رتب', head: ':ic-check: الكل عنده رتبة.' }))));
    const shown = list.slice(0, 60).map((m) => `<@${m.id}>`).join(' ');
    await say(msg, 'norole', payload(card({ color: COLOR.warn, title: ':ic-users: أعضاء بدون رتب', head: `**${list.length}** ${what} بدون أي رتبة`, lines: [shown, ...(list.length > 60 ? [`-# +${list.length - 60} آخرين`] : [])], footer: `من ${g.memberCount} عضو بالسيرفر` })));
  };

  return {};
};
