'use strict';
/* ═════════════ لوحة !help (help.js) ═════════════
 * لوحة V2 تُرسل بالروم (بدل الخاص) وفيها وصول سريع بالأزرار:
 *   • الرئيسية: كل قسم متاح للعضو (حسب صلاحياته) مع زر «فتح» — نفس ستايل لوحات الوصول السريع
 *   • القسم: قائمة أوامره + سلكت منيو (تفاصيل أمر) + سلكت منيو (تنقل بين الأقسام بعدد الأوامر) + رجوع
 *   • للموثوقين فقط: صف أزرار فتح اللوحات (!admin • !cmd • !welcome • الحماية) كرسالة مخفية
 * اللغة تتبع لغة البوت بالسيرفر (عربي / English) • الأزرار لصاحب الأمر فقط (غيره يشوف رسالة مخفية)
 * ملف مستقل: cmd.js يستدعيه بسطر واحد ويمرّر له دوال الصلاحيات والأقسام.
 */
const {
  Events, MessageFlags, ContainerBuilder, TextDisplayBuilder, SectionBuilder, ThumbnailBuilder, SeparatorBuilder,
  SeparatorSpacingSize, ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder,
} = require('discord.js');

const V2 = MessageFlags.IsComponentsV2, EPH = MessageFlags.Ephemeral;
const COLOR = 0xe8642c;      // نفس لون لوحة !admin
const PAGE = 6;              // أقسام بكل صفحة (حد ديسكورد: 40 مكوّن بالرسالة — 6 أقسام = 36 مع هامش أمان)
const TEXT_LIMIT = 3300;     // نترك هامشاً لأن كل :ic-x: يتحول لإيموجي أطول (حد 4000 حرف)

/* ───────────── النصوص (عربي / إنجليزي) ───────────── */
const S = {
  ar: {
    title: 'قائمة الأوامر', intro: 'اختر قسماً من الأزرار لعرض أوامره.', open: 'فتح', home: 'الرئيسية', back: 'رجوع للقائمة',
    cmds: (n) => `${n} أمر`, avail: (n, c) => `\`${n}\` أمر متاح لك • \`${c}\` أقسام`,
    pick: 'اختر أمراً لعرض تفاصيله...', jump: 'تنقّل بين الأقسام...', none: 'لا توجد أوامر متاحة لك حالياً.',
    quick: 'وصول سريع للوحات', usage: 'الاستخدام', alias: 'الاختصارات', who: 'من يستخدمه', everyone: 'الجميع',
    restricted: 'محصور بالأشخاص/الرتب المسموحة', needPerm: (p) => `من يملك صلاحية \`${p}\``, cd: 'فترة الانتظار', sec: 'ث',
    foot: 'الاختصارات تعمل مع ! وبدونها', footAdmin: 'خصّص صلاحيات وأسماء الأوامر من !cmd', more: (n) => `…و ${n} أوامر أخرى (شوفها بـ !cmd)`,
    notYours: ':ic-cross: هذه اللوحة ليست لك — اكتب `!help` لتفتح لوحتك.', noAccess: ':ic-noentry: هذه اللوحة لصاحب السيرفر والموثوقين فقط.',
    gone: ':ic-warn: هذا الأمر لم يعد متاحاً لك.', pageOf: (a, b) => `${a}/${b}`, error: ':ic-cross: صار خطأ، حاول مرة ثانية.',
    p: { admin: 'لوحة الأدمن', cmd: 'الأوامر', welcome: 'الترحيب', prot: 'الحماية' },
  },
  en: {
    title: 'Help Menu', intro: 'Pick a category below to explore its commands.', open: 'Open', home: 'Home', back: 'Back to menu',
    cmds: (n) => `${n} command${n === 1 ? '' : 's'}`, avail: (n, c) => `\`${n}\` commands available to you • \`${c}\` categories`,
    pick: 'Select a command for details...', jump: 'Jump to another category...', none: 'No commands are available to you right now.',
    quick: 'Quick access panels', usage: 'Usage', alias: 'Aliases', who: 'Who can use it', everyone: 'Everyone',
    restricted: 'Limited to the allowed users/roles', needPerm: (p) => `Members with \`${p}\``, cd: 'Cooldown', sec: 's',
    foot: 'Aliases work with or without !', footAdmin: 'Customize command permissions & names with !cmd', more: (n) => `…and ${n} more (see them in !cmd)`,
    notYours: ':ic-cross: This panel isn\'t yours — type `!help` to open your own.', noAccess: ':ic-noentry: This panel is for the server owner and trusted members only.',
    gone: ':ic-warn: This command is no longer available to you.', pageOf: (a, b) => `${a}/${b}`, error: ':ic-cross: Something went wrong, please try again.',
    p: { admin: 'Admin Panel', cmd: 'Commands', welcome: 'Welcome', prot: 'Protection' },
  },
};

/* ───────────── أسماء الأقسام بالإنجليزي ───────────── */
const CAT_EN = {
  chat: ['Chat', 'Clear • lock • hide • slowmode • auto line • messages'],
  voice: ['Voice', 'Mute • deafen • kick • move • limits • camera role'],
  roles: ['Roles', 'Give • remove • create • private & temp roles • role info'],
  mod: ['Moderation', 'Punishments • logs • bulk undo • giveaways • staff tools'],
  protection: ['Protection', 'Trusted members • restricted-command managers'],
  channels: ['Channels', 'Create • delete • clone • move • inactive channels'],
  names: ['Names', 'Nicknames • reset nicks • remove hoisting symbols'],
  privroles: ['Special Roles', 'Private roles • private roles log • role color & icon • all roles list'],
  owner: ['Owner Tools', 'Bot avatar • banner • name • status • server owner'],
  basic: ['Basic', 'Basic commands & info for everyone'],
  stats: ['Statistics', 'Rank • top • profile • stats • XP • invites'],
  fun: ['Fun', 'Hug • kiss • marriage • games'],
};

/* ───────────── عناوين الأوامر بالإنجليزي (الباقي يبقى بعنوانه العربي) ───────────── */
const TITLE_EN = {
  unbanall: 'Unban everyone', unmuteall: 'Unmute everyone', unprisonall: 'Release everyone from prison', reasons: 'Punishment reasons panel',
  addemojis: 'Add emojis', avatar: 'Show avatar', banner: 'Show banner', userinfo: 'Member info', serverinfo: 'Server info', ping: 'Bot latency',
  help: 'Command list', stats: 'Member stats', serverstats: 'Server stats', afk: 'AFK mode', funny: 'Fun commands list', kiss: 'Kiss',
  photo: 'Image permission role', live: 'Camera & screen-share role', here: 'Mention permission role', bans: 'Banned list',
  setpic: 'Pictures-only room', setline: 'Set line image', autoline: 'Auto line', hug: 'Hug', marriage: 'Marriage', divorce: 'Divorce',
  invite: 'Invite details', topinvite: 'Top 10 inviters', top: 'Level leaderboard', rank: 'Level rank', profile: 'Profile',
  clear: 'Delete messages', slowmode: 'Slowmode', lock: 'Lock chat', unlock: 'Unlock chat', hide: 'Hide room', unhide: 'Show room',
  snipe: 'Last deleted message', say: 'Say as the bot', dm: 'DM a member', bots: 'Server bots', lockall: 'Lock all rooms',
  unlockall: 'Unlock locked rooms', hideall: 'Hide all rooms', unhideall: 'Show hidden rooms', undown: 'Restore permissions',
  nuke: 'Wipe the room', rename: 'Rename room', topic: 'Room topic', pin: 'Pin message', unpin: 'Unpin message',
  esnipe: 'Last edited message', clearbots: 'Delete bot messages', embed: 'Send announcement (embed)', poll: 'Quick poll',
  vkick: 'Voice kick', vmove: 'Move member', vmoveall: 'Move everyone in voice', vdeaf: 'Voice deafen', uvdeaf: 'Voice undeafen',
  vlimit: 'Voice room limit', vlist: 'Who is in voice', setlevel: 'Set level', addxp: 'Add XP', removexp: 'Remove XP',
  resetlevel: 'Reset member level', xp: 'Member level', timeout: 'Timeout', untimeout: 'Remove timeout', tempban: 'Temp ban',
  softban: 'Soft ban', timeouts: 'Timeout list', roles: 'Roles list', inrole: 'Role members', roleinfo: 'Role info',
  rolecolor: 'Change role color', rolename: 'Rename role', rdelete: 'Delete role', roleall: 'Role for everyone', coin: 'Coin flip',
  dice: 'Roll dice', choose: 'Pick for me', rate: 'Rate', ship: 'Love meter', slap: 'Slap', pat: 'Pat', rps: 'Rock paper scissors',
  iq: 'IQ meter', gstart: 'Start giveaway', gend: 'End giveaway', greroll: 'Reroll', gcancel: 'Cancel giveaway', glist: 'Giveaway list',
  gentries: 'Giveaway entries', mute: 'Text mute', unmute: 'Text unmute', vmute: 'Voice mute', uvmute: 'Voice unmute', warn: 'Warn',
  ban: 'Ban', unban: 'Unban', kick: 'Kick', arole: 'Give role', rrole: 'Remove role', roletoggle: 'Toggle roles',
  rcreate: 'Create private role', lcreate: 'Private roles log room', greet: 'Mention greeting', myrole: 'My private role',
  setnick: 'Change nickname', trust: 'Grant trust', untrust: 'Remove trust', radmins: 'Private-role allowlist', trustlist: 'Trusted list',
  clwarn: 'Delete warning', warnings: 'View warnings', prison: 'Prison a member', unprison: 'Release from prison',
  history: 'Punishment history', suggest: 'Send suggestion', setsuggest: 'Set suggestions room', suggestion: 'Accept / deny suggestion',
  temprole: 'Temporary role', autodel: 'Auto-delete room',
  move: 'Pull member to my voice', vblock: 'Voice block', vunblock: 'Voice unblock', sound: 'Soundboard role', setcolor: 'Change role color (HEX)',
  roleicon: 'Role icon', allroles: 'All server roles', perms: 'Dangerous permissions check', allow: 'Grant command access', deny: 'Revoke command access',
  ccreate: 'Create channel', cdelete: 'Delete channel', cclone: 'Clone channel', cmove: 'Move channel', emptychannels: 'Inactive channels', emptyroles: 'Roles without members',
  vmuteall: 'Mute everyone in voice room', vunmuteall: 'Unmute (vmuteall)', vkickall: 'Kick everyone from voice room', vsummon: 'Summon role to my voice', vlock: 'Lock voice room', vunlock: 'Unlock voice room',
  rolestrip: 'Remove role from everyone', norole: 'Members without roles',
  nickreset: 'Reset nickname', nickresetall: 'Reset all nicknames', dehoist: 'Remove hoisting symbols',
  adminlist: 'Administrators list', setavatar: 'Bot avatar (this server)', setbanner: 'Bot banner (this server)', setname: 'Bot name (this server)', owner: 'Server owner',
};
/* كلمات سطر الاستخدام بالإنجليزي (للعرض فقط) */
const USAGE_EN = [[/آيدي الرسالة/g, 'message ID'], [/رد على رسالته/g, 'reply'], [/رد على رسالة/g, 'reply'], [/بالرد على رسالته/g, 'by replying'],
  [/آيدي/g, 'ID'], [/@عضو/g, '@member'], [/عضو/g, 'member'], [/#روم/g, '#channel'], [/روم/g, 'channel'], [/@رتبة/g, '@role'], [/رتبة/g, 'role'],
  [/رقم السبب/g, 'reason number'], [/رقم/g, 'number'], [/السبب/g, 'reason'], [/سبب/g, 'reason'], [/الاسم/g, 'name'], [/اسم/g, 'name'], [/المدة/g, 'duration'], [/العدد/g, 'count'], [/الرسالة/g, 'message'], [/النص/g, 'text'], [/رابط/g, 'link'], [/صورة/g, 'image'],
  [/بدون رقم = 100/g, 'no number = 100'], [/بدون/g, 'without']];

module.exports = function initHelp(h) {
  const { client, log, CATS, DEFS, keysOf, canUse, cfgOf, baseName, isAdmin, isTrusted, lang, panels = {} } = h;

  /* ───────────── أدوات ───────────── */
  const T = (s) => new TextDisplayBuilder().setContent(s);
  const SEP = (div = true) => new SeparatorBuilder().setDivider(div).setSpacing(SeparatorSpacingSize.Small);
  const row = (...c) => new ActionRowBuilder().addComponents(...c);
  const NOPING = { parse: [], repliedUser: false };
  const payload = (box) => ({ components: [box], flags: V2, allowedMentions: NOPING });
  const L = (guild) => S[lang?.(guild.id) === 'en' ? 'en' : 'ar'];
  const isEn = (guild) => lang?.(guild.id) === 'en';
  /* طول النص بعد تحويل :ic-x: إلى إيموجي مخصص (~+22 حرف لكل رمز) */
  const exp = (s) => s.length + 22 * (s.match(/:ic-[a-z0-9]+:/g) || []).length;
  const catName = (cat, en) => (en && CAT_EN[cat] ? CAT_EN[cat][0] : CATS[cat].name);
  const catDesc = (cat, en) => (en && CAT_EN[cat] ? CAT_EN[cat][1] : CATS[cat].desc || '');
  const cmdTitle = (key, en) => (en && TITLE_EN[key]) || DEFS[key].title;
  const usageText = (guild, key, en) => {
    let u = `${baseName(guild.id, key)}${DEFS[key].usage.replace(/^!\S+/, '')}`;
    if (en) for (const [re, to] of USAGE_EN) u = u.replace(re, to);
    return u;
  };

  /* الأقسام اللي يقدر العضو يستخدم فيها أمراً واحداً على الأقل */
  function visibleCats(member) {
    const out = [];
    for (const cat of Object.keys(CATS)) {
      const ks = keysOf(cat).filter((k) => canUse(member, k));
      if (ks.length) out.push({ cat, ks });
    }
    return out;
  }
  /* اللوحات المتاحة للموثوقين (تظهر كصف أزرار وصول سريع) */
  function quickPanels(member) {
    const trusted = isTrusted(member), out = [];
    if (trusted && panels.admin) out.push(['admin', ':ic-gear:']);
    if (trusted && panels.cmd) out.push(['cmd', ':ic-keyboard:']);
    if ((isAdmin(member) || trusted) && panels.welcome) out.push(['welcome', ':ic-wave:']);
    if (trusted && panels.prot) out.push(['prot', ':ic-shield:']);
    return out;
  }

  /* ───────────── الصفحة الرئيسية ───────────── */
  function homeView(guild, member, uid, page = 0) {
    const s = L(guild), en = isEn(guild), cats = visibleCats(member);
    const pages = Math.max(1, Math.ceil(cats.length / PAGE)), pg = Math.min(Math.max(0, page), pages - 1);
    const total = cats.reduce((n, c) => n + c.ks.length, 0);
    const box = new ContainerBuilder().setAccentColor(COLOR);
    const top = T(`## :ic-tools: ${s.title}\n**${guild.name}**\n${s.intro}\n-# ${s.avail(total, cats.length)}`);
    const thumb = guild.iconURL?.({ extension: 'png', size: 256 }) || client.user.displayAvatarURL({ extension: 'png', size: 256 });
    box.addSectionComponents(new SectionBuilder().addTextDisplayComponents(top).setThumbnailAccessory(new ThumbnailBuilder().setURL(thumb)));
    box.addSeparatorComponents(SEP());
    if (!cats.length) box.addTextDisplayComponents(T(s.none));
    for (const { cat, ks } of cats.slice(pg * PAGE, pg * PAGE + PAGE)) {
      box.addSectionComponents(new SectionBuilder()
        .addTextDisplayComponents(T(`### :ic-${CATS[cat].icon}: ${catName(cat, en)}\n${catDesc(cat, en)}\n-# ${s.cmds(ks.length)}`))
        .setButtonAccessory(new ButtonBuilder().setCustomId(`helpx:c:${cat}:${uid}`).setLabel(`:ic-right: ${s.open}`).setStyle(ButtonStyle.Secondary)));
    }
    if (pages > 1) {
      box.addSeparatorComponents(SEP(false)).addActionRowComponents(row(
        new ButtonBuilder().setCustomId(`helpx:pg:${pg - 1}:${uid}`).setLabel(':ic-left:').setStyle(ButtonStyle.Secondary).setDisabled(pg === 0),
        new ButtonBuilder().setCustomId(`helpx:noop:0:${uid}`).setLabel(s.pageOf(pg + 1, pages)).setStyle(ButtonStyle.Secondary).setDisabled(true),
        new ButtonBuilder().setCustomId(`helpx:pg:${pg + 1}:${uid}`).setLabel(':ic-right:').setStyle(ButtonStyle.Secondary).setDisabled(pg >= pages - 1)));
    }
    const qp = quickPanels(member);
    if (qp.length) {
      box.addSeparatorComponents(SEP()).addTextDisplayComponents(T(`-# ${s.quick}`))
        .addActionRowComponents(row(...qp.map(([k, ic]) => new ButtonBuilder().setCustomId(`helpx:p:${k}:${uid}`).setLabel(`${ic} ${s.p[k]}`).setStyle(ButtonStyle.Primary))));
    }
    box.addSeparatorComponents(SEP(false)).addTextDisplayComponents(T(`-# ${qp.length ? s.footAdmin : s.foot}`));
    return payload(box);
  }

  /* ───────────── صفحة القسم ───────────── */
  function catView(guild, member, uid, cat) {
    const s = L(guild), en = isEn(guild);
    if (!CATS[cat]) return homeView(guild, member, uid);
    const ks = keysOf(cat).filter((k) => canUse(member, k));
    if (!ks.length) return homeView(guild, member, uid);
    const box = new ContainerBuilder().setAccentColor(COLOR);
    box.addTextDisplayComponents(T(`## :ic-${CATS[cat].icon}: ${catName(cat, en)}\n${catDesc(cat, en)}\n-# ${s.cmds(ks.length)}`)).addSeparatorComponents(SEP());
    /* قائمة الأوامر (نقص الأسطر لو طالت حتى ما نتخطى حد 4000 حرف) */
    const lines = []; let used = 0, shown = 0;
    for (const k of ks) {
      const al = cfgOf(guild.id, k).alias, ln = `\`${baseName(guild.id, k)}\`${al.length ? ` / ${al.slice(0, 2).map((a) => `\`${a}\``).join(' ')}` : ''} — ${cmdTitle(k, en)}`;
      if (used + exp(ln) + 1 > TEXT_LIMIT) break;
      lines.push(ln); used += exp(ln) + 1; shown++;
    }
    if (shown < ks.length) lines.push(`-# ${s.more(ks.length - shown)}`);
    box.addTextDisplayComponents(T(lines.join('\n'))).addSeparatorComponents(SEP(false));
    /* تفاصيل أمر (حتى 25) */
    box.addActionRowComponents(row(new StringSelectMenuBuilder().setCustomId(`helpx:sc:${cat}:${uid}`).setPlaceholder(s.pick)
      .addOptions(ks.slice(0, 25).map((k) => ({ value: k, label: baseName(guild.id, k).slice(0, 100), description: cmdTitle(k, en).slice(0, 100) })))));
    /* تنقّل بين الأقسام: الاسم + عدد الأوامر (مثل قائمة الأقسام بلوحات الوصول السريع) */
    const cats = visibleCats(member);
    box.addActionRowComponents(row(new StringSelectMenuBuilder().setCustomId(`helpx:sj:0:${uid}`).setPlaceholder(s.jump)
      .addOptions(cats.slice(0, 25).map((c) => ({ value: c.cat, label: `:ic-${CATS[c.cat].icon}: ${catName(c.cat, en)}`.slice(0, 100), description: s.cmds(c.ks.length), default: c.cat === cat })))));
    box.addActionRowComponents(row(new ButtonBuilder().setCustomId(`helpx:h:0:${uid}`).setLabel(`:ic-left: ${s.back}`).setStyle(ButtonStyle.Secondary)));
    return payload(box);
  }

  /* ───────────── تفاصيل أمر (رسالة مخفية) ───────────── */
  function detailView(guild, member, key) {
    const s = L(guild), en = isEn(guild), d = DEFS[key], c = cfgOf(guild.id, key);
    const access = (c.allowU.length || c.allowR.length) ? s.restricted : d.perm ? s.needPerm(d.permName) : s.everyone;
    const lines = [
      `**${s.usage}:** \`${usageText(guild, key, en)}\``,
      `**${s.alias}:** ${c.alias.length ? c.alias.map((a) => `\`${a}\``).join(' ') : '—'}`,
      `**${s.who}:** ${access}`,
      ...(c.cd ? [`**${s.cd}:** \`${c.cd}${s.sec}\``] : []),
    ];
    const box = new ContainerBuilder().setAccentColor(COLOR)
      .addTextDisplayComponents(T(`## :ic-${d.icon}: \`${baseName(guild.id, key)}\`\n-# ${cmdTitle(key, en)}`));
    if (!en && d.desc) box.addTextDisplayComponents(T(d.desc.slice(0, 900)));
    box.addSeparatorComponents(SEP()).addTextDisplayComponents(T(lines.join('\n')));
    return { ...payload(box), flags: V2 | EPH };
  }

  /* ───────────── فتح اللوحة (أمر !help / /help) ───────────── */
  async function open(msg, say) {
    const p = homeView(msg.guild, msg.member, msg.author.id, 0);
    return say ? say(msg, 'help', p) : msg.reply(p);
  }

  /* ───────────── الأزرار والقوائم ───────────── */
  client.on(Events.InteractionCreate, async (i) => {
    if (!i.guild || !i.customId?.startsWith('helpx:')) return;
    const [, act, arg, uid] = i.customId.split(':');
    const s = L(i.guild);
    try {
      if (i.user.id !== uid) return void (await i.reply({ content: s.notYours, flags: EPH }));
      const m = i.member;
      if (act === 'noop') return void (await i.deferUpdate());
      if (act === 'h') return void (await i.update(homeView(i.guild, m, uid, 0)));
      if (act === 'pg') return void (await i.update(homeView(i.guild, m, uid, parseInt(arg, 10) || 0)));
      if (act === 'c') return void (await i.update(catView(i.guild, m, uid, arg)));
      if (act === 'sj') return void (await i.update(catView(i.guild, m, uid, i.values[0])));
      if (act === 'sc') {
        const key = i.values[0];
        if (!DEFS[key] || !canUse(m, key)) return void (await i.reply({ content: s.gone, flags: EPH }));
        return void (await i.reply(detailView(i.guild, m, key)));
      }
      if (act === 'p') {                                  // فتح لوحة (مخفية) — نعيد فحص الصلاحية هنا ولا نكتفي بإخفاء الزر
        const allowed = quickPanels(m).some(([k]) => k === arg);
        if (!allowed || !panels[arg]) return void (await i.reply({ content: s.noAccess, flags: EPH }));
        await i.deferReply({ flags: EPH });
        const p = await panels[arg](i.guild, i.user);
        return void (await i.editReply({ ...p, flags: (p.flags || 0) | V2 }));
      }
    } catch (e) {
      log('help-ui', e.stack || e.message);
      if (!i.replied && !i.deferred) i.reply({ content: s.error, flags: EPH }).catch(() => {});
      else if (i.deferred) i.editReply({ content: s.error }).catch(() => {});
    }
  });

  return { open, homeView, catView, detailView, catName, catDesc, cmdTitle, _test: { visibleCats, quickPanels } };
};
