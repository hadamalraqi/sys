'use strict';
/* ═════════════ الإنجازات العالمية + النقاط + التوب العالمي (achievements.js) ═════════════
 * - الإنجازات ثابتة ومشتركة لكل أعضاء البوت بكل السيرفرات (نفس الحساب = نفس التقدم والنقاط).
 * - التقدم يُحسب من نشاط العضو بكل السيرفرات: رسائل • فويس • لفل • اجتماعي • بروفايل • أيام متتالية.
 * - الإنجاز المكتمل يُستلم بزر «استلام المكافأة» ويضيف نقاط (كوين) لحساب العضو العالمي.
 * - أوامر: !achievements (لوحة الإنجازات) • !gtop (التوب العالمي بالنقاط) — والنقاط تظهر بـ !profile.
 * نf الإنجازات اللي وصلها إشعار خاص • own الخلفيات المشتراة من المتجر • pc نهاية «تصريح تغيير الألوان»
 * البيانات: data/achievements.json → { meta: { start }, users: { [uid]: { c, e, m, v, mn, rp, md, sd, bd, ld, f, cl } } }
 *   c نقاط حالية • e مجموع ما كسبه • m رسائل • v دقائق صوت • mn منشن • rp ردود • md ميديا
 *   sd سلسلة أيام حالية • bd أطول سلسلة • ld آخر يوم نشاط • f أول ظهور • cl الإنجازات المستلمة { id: وقت }
 */
const fs = require('fs');
const path = require('path');

module.exports = function initAchievements(D) {
  const {
    DATA_DIR, log, client, createCanvas, LVC, LVF, LVSC, lvBg, lvFit, lvAvatar, lvNum, lvInfo, lvLoadAv, dayKey,
    lvDbAll, marryOf, CS, EPHEMERAL,
    ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, ContainerBuilder, TextDisplayBuilder, SeparatorBuilder,
    SeparatorSpacingSize, MessageFlags, AttachmentBuilder, enqueue,
  } = D;
  const V2 = MessageFlags.IsComponentsV2;
  const FILE = path.join(DATA_DIR, 'achievements.json');
  const PROFILE_DIR = path.join(DATA_DIR, 'profile');
  const EARLY_DAYS = 30;                       // «رائد مبكر»: أول ظهور خلال 30 يوم من تشغيل النظام
  const MIN_GAP = 2500;                        // أقل فاصل بين رسالتين محسوبتين (منع سبام النقاط)

  /* ───────────── التخزين ───────────── */
  let db = { meta: { start: Date.now() }, users: {} };
  try { const j = JSON.parse(fs.readFileSync(FILE, 'utf8')); db = { meta: { start: Date.now(), ...(j.meta || {}) }, users: j.users || {} }; } catch {}
  let timer = null;
  const save = () => {
    if (timer) return;
    timer = setTimeout(() => {
      timer = null;
      fs.promises.writeFile(FILE + '.tmp', JSON.stringify(db)).then(() => fs.promises.rename(FILE + '.tmp', FILE)).catch((e) => log('achievements', e.message));
    }, 8000);
    timer.unref?.();
  };
  const user = (uid) => (db.users[uid] ||= { c: 0, e: 0, m: 0, v: 0, mn: 0, rp: 0, md: 0, sd: 0, bd: 0, ld: '', f: Date.now(), cl: {}, nf: {}, own: [], pc: 0 });
  const peek = (uid) => db.users[uid] || { c: 0, e: 0, m: 0, v: 0, mn: 0, rp: 0, md: 0, sd: 0, bd: 0, ld: '', f: Date.now(), cl: {} }; // قراءة بدون إنشاء سجل (حتى ما ينفخ الملف بمجرد عرض بروفايل)
  const touchDay = (u) => {
    const t = dayKey();
    if (u.ld === t) return;
    u.sd = u.ld === dayKey(Date.now() - 864e5) ? u.sd + 1 : 1;
    u.ld = t; u.bd = Math.max(u.bd || 0, u.sd);
  };

  /* ───────────── تعريف الإنجازات (ثابتة لكل الأعضاء) ───────────── */
  const CATS = [['daily', 'يومية'], ['coin', 'كوين'], ['level', 'المستوى'], ['social', 'اجتماعي'], ['msg', 'رسائل'], ['voice', 'صوت'], ['profile', 'بروفايل'], ['special', 'خاص']];
  const CAT_ICON = { all: '🎯', daily: '📅', coin: '🪙', level: '📊', social: '👥', msg: '💬', voice: '🎵', profile: '🎨', special: '✨' };
  const DEFS = [];
  const add = (cat, id, name, desc, goal, reward, val, extra = {}) => DEFS.push({ id, cat, name, desc, goal, reward, val, ...extra });

  // رسائل
  [['بداية الكلام', 10, 25], ['متكلم', 50, 50], ['متحدث', 100, 100], ['نشيط', 500, 250], ['كاتب محترف', 1000, 500], ['كاتب دؤوب', 2500, 1000],
    ['كاتب متمرس', 5000, 2000], ['أديب', 10000, 5000], ['لا يصمت', 25000, 10000], ['موسوعة بشرية', 50000, 20000]]
    .forEach(([n, g, r]) => add('msg', `msg${g}`, n, `أرسل ${lvNum(g)} رسالة`, g, r, (u) => u.m));
  // صوت (الهدف بالدقائق)
  [['مستمع', 10, 25, 'قضِ 10 دقائق في الصوت'], ['نشيط صوتياً', 30, 50, 'قضِ 30 دقيقة في الصوت'], ['متحدث صوتي', 60, 100, 'قضِ ساعة في المحادثات الصوتية'],
    ['5 ساعات صوت', 300, 500, 'قضِ 5 ساعات في الصوت'], ['مرابط الصوت', 480, 1000, 'قضِ أكثر من 8 ساعات في الصوت'], ['مدمن الصوت', 960, 2000, 'قضِ أكثر من 16 ساعة في الصوت'],
    ['أسطورة الصوت', 2460, 5000, 'قضِ أكثر من 41 ساعة في الصوت'], ['DJ السيرفر', 4980, 10000, 'قضِ أكثر من 83 ساعة في الصوت'], ['إله الصوت', 9960, 25000, 'قضِ أكثر من 166 ساعة في الصوت']]
    .forEach(([n, g, r, d]) => add('voice', `voice${g}`, n, d, g, r, (u) => u.v, { unit: 'min' }));
  // المستوى (أعلى لفل كتابي أو صوتي بأي سيرفر)
  [['المستوى الأول', 1, 100], ['صاعد', 5, 500], ['متقدم', 10, 1500], ['خبير', 25, 5000], ['أسطوري', 50, 15000], ['إلهي', 75, 35000], ['الأقصى', 100, 100000]]
    .forEach(([n, g, r]) => add('level', `lvl${g}`, n, `وصل لمستوى الحساب ${g}`, g, r, (u, x) => x.level));
  // كوين (مجموع ما كسبته من النقاط)
  [['جامع العملات', 1000, 100], ['مدخر', 5000, 250], ['تاجر', 10000, 500], ['ثري', 50000, 1000], ['مليونير صغير', 100000, 2500], ['إمبراطور', 250000, 5000], ['ملياردير', 500000, 10000], ['أسطورة الكوين', 1000000, 25000]]
    .forEach(([n, g, r]) => add('coin', `coin${g}`, n, `اجمع ${lvNum(g)} نقطة إجمالاً`, g, r, (u) => u.e));
  // يومية (أيام نشاط متتالية)
  [['حضور أول', 1, 25], ['ثلاثة أيام', 3, 50], ['أسبوع كامل', 7, 150], ['أسبوعان', 14, 300], ['شهر كامل', 30, 800], ['شهران', 60, 2000], ['مئة يوم', 100, 4000], ['سنة كاملة', 365, 20000]]
    .forEach(([n, g, r]) => add('daily', `day${g}`, n, g === 1 ? 'تفاعل يوماً واحداً (رسالة أو صوت)' : `تفاعل ${g} يوماً متتالياً`, g, r, (u) => u.bd, { unit: 'day' }));
  // اجتماعي
  [['منادي', 10, 50], ['اجتماعي', 50, 100], ['محبوب', 250, 250], ['نجم المجلس', 1000, 750], ['حديث الناس', 5000, 2500]]
    .forEach(([n, g, r]) => add('social', `men${g}`, n, `اذكر ${lvNum(g)} عضو (منشن)`, g, r, (u) => u.mn));
  [['مجيب', 10, 50], ['رد سريع', 50, 100], ['محاور', 250, 300], ['نقاش لا ينتهي', 1000, 900]]
    .forEach(([n, g, r]) => add('social', `rep${g}`, n, `رد على ${lvNum(g)} رسالة`, g, r, (u) => u.rp));
  [['مصوّر', 5, 50], ['مشارك', 25, 150], ['معرض متنقل', 100, 500], ['أرشيف كامل', 500, 2000]]
    .forEach(([n, g, r]) => add('social', `med${g}`, n, `شارك ${lvNum(g)} صورة/ملف`, g, r, (u) => u.md));
  [['قلبين وعش', 1, 200, 'ارتبط (زواج) بأي سيرفر'], ['شهر العسل', 30, 500, 'استمر زواجك 30 يوم'], ['رفيق العمر', 100, 1500, 'استمر زواجك 100 يوم']]
    .forEach(([n, g, r, d]) => add('social', `mar${g}`, n, d, g, r, (u, x) => (g === 1 ? (x.married ? 1 : 0) : x.marDays), { unit: g === 1 ? '' : 'day' }));
  // بروفايل
  add('profile', 'pf_av', 'وجه جديد', 'ارفع صورة بروفايل مخصصة', 1, 100, (u, x) => (x.pfAv ? 1 : 0));
  add('profile', 'pf_bn', 'لوحة فنية', 'ارفع بنر مخصص لبروفايلك', 1, 100, (u, x) => (x.pfBn ? 1 : 0));
  add('profile', 'pf_cl', 'ذوق رفيع', 'خصّص ألوان بطاقتك', 1, 100, (u, x) => (x.pfCl ? 1 : 0));
  add('profile', 'pf_bg', 'خلفية خاصة', 'ارفع صورة خلفية لبطاقتك', 1, 150, (u, x) => (x.pfBg ? 1 : 0));
  add('profile', 'pf_all', 'بروفايل متكامل', 'خصّص الصورة والبنر والألوان والخلفية كلها', 4, 500, (u, x) => [x.pfAv, x.pfBn, x.pfCl, x.pfBg].filter(Boolean).length);
  // خاص
  add('special', 'sp_early', 'رائد مبكر', 'انضممت في المرحلة المبكرة للبوت', 1, 1000, (u) => (u.f <= db.meta.start + EARLY_DAYS * 864e5 ? 1 : 0));
  const BASE_COUNT = DEFS.length;               // كل الإنجازات ما عدا الخمسة التالية (إنجازات الإنجازات)
  [['لاعب متمكن', 10, 1000], ['صياد الإنجازات', 25, 10000], ['سيد الإنجازات', 40, 50000], ['قناص الإنجازات', 55, 100000], ['أسطورة الإنجازات', BASE_COUNT, 500000]]
    .forEach(([n, g, r], i) => add('special', `sp_ach${g}`, n, i === 4 ? 'أكمل كل الإنجازات' : `أكمل ${g} إنجاز`, g, r, (u, x) => x.done, { meta: true }));
  const BY_ID = Object.fromEntries(DEFS.map((d) => [d.id, d]));
  const TOTAL = DEFS.length;

  /* ───────────── حساب التقدم ───────────── */
  function context(uid) {
    const u = peek(uid), x = { level: 0, married: false, marDays: 0, done: 0 };
    const all = lvDbAll();
    for (const g of Object.values(all)) { const r = g?.[uid]; if (r) x.level = Math.max(x.level, lvInfo(r.t || 0).level, lvInfo(r.v || 0).level); }
    for (const g of client.guilds.cache.values()) {
      const m = marryOf(g.id, uid);
      if (m) { x.married = true; x.marDays = Math.max(x.marDays, Math.floor((Date.now() - m.t) / 864e5)); }
    }
    const has = (k) => { try { return fs.statSync(path.join(PROFILE_DIR, `${uid}.${k}.jpg`)).isFile(); } catch { return false; } };
    x.pfAv = has('a'); x.pfBn = has('b');
    const s = CS.styleOf(uid);
    x.pfCl = s.c1 !== '#2a1f1a' || s.c2 !== '#43302a' || s.line !== '#c4826f' || s.num !== '#ffffff';
    x.pfBg = !!s.img || !!s.shop;
    x.done = DEFS.filter((d) => !d.meta && d.val(u, x) >= d.goal).length;
    return { u, x };
  }
  function states(uid) {
    const { u, x } = context(uid);
    return DEFS.map((d) => {
      const v = Math.min(d.val(u, x), d.goal), claimed = !!u.cl[d.id];
      return { d, v, pct: Math.floor((v / d.goal) * 100), claimed, ready: !claimed && v >= d.goal };
    });
  }
  function claim(uid, only) {                   // يستلم كل الجاهز (أو فئة معينة) — مع تكرار لأن الكوين نفسه يفتح إنجازات
    const u = user(uid), got = [];
    for (let pass = 0; pass < 6; pass++) {
      const ready = states(uid).filter((s) => s.ready && (!only || only === 'all' || s.d.cat === only));
      if (!ready.length) break;
      for (const s of ready) { u.cl[s.d.id] = Date.now(); u.c += s.d.reward; u.e += s.d.reward; got.push(s.d); }
    }
    if (got.length) { save(); topCache.t = 0; }
    return got;
  }

  /* ───────────── العدّادات (تُستدعى من index.js) ───────────── */
  const gap = new Map();
  function onMessage(msg) {
    try {
      if (msg.author.bot || /^[!/]/.test(msg.content || '')) return;
      const now = Date.now(), last = gap.get(msg.author.id) || 0;
      if (now - last < MIN_GAP) return;
      gap.set(msg.author.id, now);
      if (gap.size > 5000) for (const [k, t] of gap) if (now - t > 60000) gap.delete(k);
      const u = user(msg.author.id);
      u.m++; touchDay(u);
      const men = [...msg.mentions.users.values()].filter((m) => !m.bot && m.id !== msg.author.id).length;
      if (men) u.mn += Math.min(men, 5);
      const ru = msg.mentions.repliedUser;
      if (msg.reference?.messageId && (ru ? ru.id !== msg.author.id && !ru.bot : true)) u.rp++;
      if (msg.attachments?.size) u.md++;
      save(); check(msg.author.id);
    } catch (e) { log('ach-msg', e.message); }
  }
  function onVoice(uid) { try { const u = user(uid); u.v++; touchDay(u); save(); check(uid); } catch (e) { log('ach-voice', e.message); } }

  /* ───────────── الترتيب العالمي ───────────── */
  const topCache = { t: 0, list: [], pos: new Map() };
  function board() {
    if (Date.now() - topCache.t < 30000) return topCache;
    const list = Object.entries(db.users).filter(([, u]) => u.e > 0).sort((a, b) => b[1].e - a[1].e || a[1].f - b[1].f); // الترتيب بمجموع ما كسبه (الصرف بالمتجر ما ينزّل ترتيبك)
    topCache.t = Date.now(); topCache.list = list; topCache.pos = new Map(list.map(([id], i) => [id, i + 1]));
    return topCache;
  }
  /* ملخص العضو (يستخدمه بروفايل !profile) */
  function info(uid) {
    const u = db.users[uid] || { c: 0 }, st = states(uid);
    return { coins: u.c || 0, rank: board().pos.get(uid) || null, done: st.filter((s) => s.claimed || s.v >= s.d.goal).length, total: TOTAL, ready: st.filter((s) => s.ready).length };
  }

  /* ───────────── الاقتصاد: صرف النقاط + ملكية الخلفيات + تصريح الألوان (يستخدمها متجر التخصيص) ───────────── */
  const balance = (uid) => db.users[uid]?.c || 0;
  function spend(uid, n) { const u = db.users[uid]; if (!u || n <= 0 || u.c < n) return false; u.c -= n; save(); return true; }
  function refund(uid, n) { const u = user(uid); u.c += n; save(); }          // استرجاع لرصيد فقط (ما يزيد مجموع المكتسب)
  const owns = (uid, id) => !!db.users[uid]?.own?.includes(id);
  const owned = (uid) => [...(db.users[uid]?.own || [])];
  function addOwn(uid, id) { const u = user(uid); u.own ||= []; if (!u.own.includes(id)) u.own.push(id); save(); }
  const passLeft = (uid) => Math.max(0, (db.users[uid]?.pc || 0) - Date.now());
  function buyPass(uid, price, ms) {
    if (passLeft(uid) > 0) return 'active';
    if (!spend(uid, price)) return 'poor';
    user(uid).pc = Date.now() + ms; save(); return 'ok';
  }

  /* ───────────── إشعار الخاص عند اكتمال إنجاز (مع زر استلام) ───────────── */
  const lastChk = new Map(), lastDm = new Map();
  async function notify(uid, defs) {
    const usr = client.users.cache.get(uid) || await client.users.fetch(uid).catch(() => null);
    if (!usr) return;
    const sum = defs.reduce((a, d) => a + d.reward, 0);
    const lines = defs.slice(0, 8).map((d) => `🎁 **${d.name}** — ${d.desc} • 🪙 +${lvNum(d.reward)}`).join('\n') + (defs.length > 8 ? `\n… و${defs.length - 8} إنجاز آخر` : '');
    const box = new ContainerBuilder().setAccentColor(0xf5a623)
      .addTextDisplayComponents(new TextDisplayBuilder().setContent(`## 🎉 ${defs.length > 1 ? 'اكتملت إنجازات جديدة' : 'اكتمل إنجاز جديد'}!\n${lines}\n\n💰 مجموع المكافآت: **+${lvNum(sum)}** 🪙\n-# اضغط الزر لاستلامها وإضافتها لنقاطك • تفاصيل أكثر: !achievements`))
      .addActionRowComponents(new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(`ach:dm:${uid}`).setLabel('استلام المكافأة').setStyle(ButtonStyle.Success)));
    await usr.send({ components: [box], flags: V2 }).catch(() => {});        // الخاص مقفول؟ ما يهم، تلقاها بلوحة !achievements
  }
  async function check(uid, force) {
    try {
      const now = Date.now(), u = db.users[uid];
      if (!u || (!force && now - (lastChk.get(uid) || 0) < 20000)) return;
      lastChk.set(uid, now);
      const ready = states(uid).filter((s) => s.ready);
      if (!u.nf) { u.nf = Object.fromEntries(ready.map((s) => [s.d.id, now])); save(); return; }   // حسابات قديمة: نسجّل الجاهز حالياً بدون إزعاج
      const fresh = ready.filter((s) => !u.nf[s.d.id]);
      if (!fresh.length || now - (lastDm.get(uid) || 0) < 30000) return;                           // السبام: ننتظر ونعيد المحاولة بالفحص القادم
      lastDm.set(uid, now);
      for (const s of fresh) u.nf[s.d.id] = now;
      save();
      await notify(uid, fresh.map((s) => s.d));
    } catch (e) { log('ach-check', e.message); }
  }

  /* ───────────── لوحة الإنجازات (Components V2) ───────────── */
  const PER = 6;
  const bar = (pct) => { const n = Math.round(pct / 10); return '▰'.repeat(n) + '▱'.repeat(10 - n); };
  const fmtVal = (d, v) => (d.unit === 'min' ? `${lvNum(Math.floor(v / 60))}h ${v % 60}m` : d.unit === 'day' ? `${lvNum(v)} يوم` : lvNum(v));
  const fmtGoal = (d) => (d.unit === 'min' ? `${lvNum(Math.floor(d.goal / 60))}h ${d.goal % 60}m` : d.unit === 'day' ? `${lvNum(d.goal)} يوم` : lvNum(d.goal));
  function panel(uid, cat = 'all', page = 0, note = '') {
    const st = states(uid), inf = info(uid);
    const list = st.filter((s) => cat === 'all' || s.d.cat === cat);
    const pages = Math.max(1, Math.ceil(list.length / PER));
    page = Math.min(Math.max(0, page), pages - 1);
    const rows = list.slice(page * PER, page * PER + PER).map((s) => {
      const head = s.claimed ? '✅' : s.ready ? '🎁' : '🔒';
      const prog = s.claimed ? '`مستلم`' : s.ready ? '**جاهز للاستلام!**' : `\`${bar(s.pct)}\` ${s.pct}% • ${fmtVal(s.d, s.v)} / ${fmtGoal(s.d)}`;
      return `${head} **${s.d.name}** — ${s.d.desc}\n${prog} • 🪙 +${lvNum(s.d.reward)}`;
    });
    const readyCat = st.filter((s) => s.ready && (cat === 'all' || s.d.cat === cat)).length;
    const box = new ContainerBuilder().setAccentColor(readyCat ? 0xf5a623 : 0x5865f2)
      .addTextDisplayComponents(new TextDisplayBuilder().setContent(
        `## 🏆 الإنجازات\n🪙 نقاطك: **${lvNum(inf.coins)}** • ✅ مكتمل: **${inf.done}/${inf.total}** • 🎁 جاهز: **${inf.ready}** • 🌍 ترتيبك: **${inf.rank ? '#' + lvNum(inf.rank) : 'غير مصنف'}**\n-# الإنجازات ونقاطها موحّدة لكل السيرفرات${note ? '\n' + note : ''}`))
      .addSeparatorComponents(new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small))
      .addTextDisplayComponents(new TextDisplayBuilder().setContent(rows.join('\n\n') || 'لا توجد إنجازات.'))
      .addSeparatorComponents(new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small))
      .addTextDisplayComponents(new TextDisplayBuilder().setContent(`-# صفحة ${page + 1}/${pages} • ${CAT_ICON[cat]} ${cat === 'all' ? 'الكل' : CATS.find((c) => c[0] === cat)[1]} (${list.length})`));
    const counts = Object.fromEntries(CATS.map(([k]) => [k, st.filter((s) => s.d.cat === k).length]));
    const opts = [{ label: `الكل (${TOTAL})`, value: 'all', emoji: CAT_ICON.all, default: cat === 'all' }, ...CATS.map(([k, n]) => ({ label: `${n} (${counts[k]})`, value: k, emoji: CAT_ICON[k], default: cat === k }))];
    box.addActionRowComponents(new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId(`ach:c:${uid}`).setPlaceholder('اختر القسم').addOptions(opts)));
    box.addActionRowComponents(new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`ach:p:${uid}:${cat}:${page - 1}`).setLabel('السابق').setStyle(ButtonStyle.Secondary).setDisabled(page <= 0),
      new ButtonBuilder().setCustomId(`ach:p:${uid}:${cat}:${page + 1}`).setLabel('التالي').setStyle(ButtonStyle.Secondary).setDisabled(page >= pages - 1),
      new ButtonBuilder().setCustomId(`ach:k:${uid}:${cat}:${page}`).setLabel(readyCat ? `استلام المكافآت (${readyCat})` : 'استلام المكافآت').setStyle(ButtonStyle.Success).setDisabled(!readyCat),
    ));
    return { components: [box], flags: V2, allowedMentions: { parse: [], repliedUser: false } };
  }
  const send = (msg, member) => msg.reply(panel((member || msg.member || msg.author).id));

  async function handle(i) {
    const [, kind, uid, cat = 'all', pg = '0'] = i.customId.split(':');
    if (i.user.id === uid && kind === 'dm' && i.isButton()) {                 // زر «استلام المكافأة» داخل رسالة الخاص
      const got = claim(uid, 'all'), sum = got.reduce((a, d) => a + d.reward, 0), inf = info(uid);
      const text = got.length
        ? `## ✅ تم الاستلام!\n🎁 استلمت **${got.length}** إنجاز • **+${lvNum(sum)}** 🪙\n\n💰 مجموع نقاطك الآن: **${lvNum(inf.coins)}** 🪙\n🌍 ترتيبك العالمي: **${inf.rank ? '#' + lvNum(inf.rank) : 'غير مصنف'}**\n-# تقدر تصرف نقاطك بمتجر الخلفيات: زر «تخصيص» تحت !profile`
        : '⚠️ المكافآت هذي استلمتها من قبل.';
      return void (await i.update({ components: [new ContainerBuilder().setAccentColor(got.length ? 0x3fb871 : 0x6b7280).addTextDisplayComponents(new TextDisplayBuilder().setContent(text))], flags: V2 }));
    }
    if (i.user.id !== uid) return void (await i.reply({ content: '🔒 هذي لوحة إنجازات شخص ثاني، اكتب `!achievements` لفتح لوحتك.', flags: EPHEMERAL }));
    const okCat = cat === 'all' || CATS.some((c) => c[0] === cat) ? cat : 'all';
    if (i.isStringSelectMenu() && kind === 'c') return void (await i.update(panel(uid, i.values[0] === 'all' || CATS.some((c) => c[0] === i.values[0]) ? i.values[0] : 'all', 0)));
    if (!i.isButton()) return;
    if (kind === 'p') return void (await i.update(panel(uid, okCat, parseInt(pg, 10) || 0)));
    if (kind === 'k') {
      const got = claim(uid, okCat), sum = got.reduce((a, d) => a + d.reward, 0);
      const note = got.length ? `🎉 استلمت **${got.length}** إنجاز • **+${lvNum(sum)}** نقطة` : '⚠️ ما عندك مكافآت جاهزة.';
      return void (await i.update(panel(uid, okCat, parseInt(pg, 10) || 0, note)));
    }
  }

  /* ───────────── صورة التوب العالمي ───────────── */
  async function renderTop(viewerId) {
    const b = board(), list = b.list.slice(0, 10);
    const rows = await Promise.all(list.map(async ([id, u]) => {
      const usr = client.users.cache.get(id) || await Promise.race([client.users.fetch(id), new Promise((r) => setTimeout(() => r(null), 3500))]).catch(() => null);
      return { id, u, name: usr?.globalName || usr?.username || 'عضو مجهول', img: usr ? await lvLoadAv(usr) : null };
    }));
    const me = db.users[viewerId], myRank = b.pos.get(viewerId) || null;
    const W2 = 800, H2 = 1010, accent = LVC.gold;
    const cv = createCanvas(W2 * LVSC, H2 * LVSC), x = cv.getContext('2d'); x.scale(LVSC, LVSC);
    lvBg(x, W2, H2);
    x.fillStyle = LVC.white; x.textAlign = 'right'; x.textBaseline = 'middle'; x.direction = 'rtl';
    x.font = `800 44px ${LVF.ar}`; x.fillText('التوب العالمي', 750, 74);
    x.fillStyle = LVC.gray; x.font = `700 19px ${LVF.arM}`; x.fillText('أعلى ١٠ بمجموع النقاط المكتسبة • كل السيرفرات', 750, 114);
    let y = 150;
    rows.forEach((r, i) => {
      const top = i < 3, h = top ? 76 : 62, cy = y + h / 2, col = [LVC.gold, LVC.silver, LVC.bronze][i];
      x.beginPath(); x.roundRect(40, y, 720, h, 16); x.fillStyle = LVC.row; x.fill();
      x.strokeStyle = top ? col : LVC.rowLine; x.lineWidth = top ? 2 : 1.2; x.stroke();
      x.direction = 'ltr'; x.textBaseline = 'middle';
      x.fillStyle = top ? col : LVC.low; x.textAlign = 'center'; x.font = `700 ${top ? 36 : 23}px ${LVF.num}`; x.fillText(String(i + 1), 82, cy + 1);
      lvAvatar(x, r.img, 148, cy, top ? 26 : 21, r.name, i);
      const val = `${lvNum(r.u.e)} pts`;
      x.textAlign = 'right'; x.font = `700 ${top ? 25 : 20}px ${LVF.num}`; x.fillStyle = top ? accent : LVC.white; x.fillText(val, 727, cy + 1);
      const vw = x.measureText(val).width, maxN = 727 - vw - 190 - 20;
      x.textAlign = 'left'; x.direction = 'rtl'; x.fillStyle = LVC.white; lvFit(x, r.name, `800 ${top ? 27 : 21}px ${LVF.ar}`, maxN);
      x.fillText(r.name, 190, cy - (top ? 10 : 8));
      const done = DEFS.filter((d) => r.u.cl[d.id]).length;
      x.fillStyle = LVC.dim; x.font = `700 ${top ? 15 : 14}px ${LVF.arM}`; x.fillText(`${done} إنجاز مستلم`, 190, cy + (top ? 15 : 13));
      y += h + 8;
    });
    if (!rows.length) { x.fillStyle = LVC.gray; x.textAlign = 'center'; x.direction = 'rtl'; x.font = `800 28px ${LVF.ar}`; x.fillText('لا أحد بعد — استلم مكافآت إنجازاتك بـ !achievements', 400, 480); }
    x.fillStyle = LVC.dim; x.textAlign = 'center'; x.direction = 'rtl'; x.font = `700 17px ${LVF.arM}`;
    x.fillText(`ترتيبك: ${myRank ? '#' + lvNum(myRank) : 'غير مصنف'} • المكتسب: ${lvNum(me?.e || 0)} • رصيدك: ${lvNum(me?.c || 0)}`, 400, 976);
    return cv.encode('png');
  }
  async function sendTop(msg) {
    const png = await enqueue(() => renderTop(msg.author.id));
    return msg.reply({ files: [new AttachmentBuilder(png, { name: 'global-top.png' })], allowedMentions: { repliedUser: false } });
  }

  return { onMessage, onVoice, info, panel, send, sendTop, handle, claim, check, balance, spend, refund, owns, owned, addOwn, passLeft, buyPass, DEFS: () => DEFS, _test: { db: () => db, states, context, BY_ID } };
};
