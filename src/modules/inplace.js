'use strict';
/* ═════════════ تحديث اللوحات بنفس الرسالة (!admin • !welcome) ═════════════
 * بدل ما كل قسم يفتح رسالة مخفية جديدة، اللوحة نفسها تتحدث فوراً.
 * كيف: أي تفاعل على رسالة لوحة «متتبَّعة» نغلّف دوال الرد فيه (reply / deferReply / update / editReply) بحيث:
 *   • الرد اللي فيه لوحة (إمبد أو مكوّنات) ← يصير تحديث للرسالة نفسها (i.update)
 *   • لوحات الإمبد القديمة (V1) تُحوَّل تلقائياً إلى V2 (رسالة V2 ما ترجع V1)
 *   • يضاف أسفل كل لوحة فرعية زر «اللوحة الرئيسية» (w:home)
 *   • ردود النص فقط (أخطاء/تنبيهات) تبقى مخفية كما هي
 */
const {
  Events, MessageFlags, ContainerBuilder, TextDisplayBuilder, SeparatorBuilder, SeparatorSpacingSize,
  ActionRowBuilder, ButtonBuilder, ButtonStyle, MediaGalleryBuilder, MediaGalleryItemBuilder,
} = require('discord.js');

const V2 = MessageFlags.IsComponentsV2, EPH = MessageFlags.Ephemeral;
const HOME_ID = 'w:home';
const T = (t) => new TextDisplayBuilder().setContent(String(t));
const SEP = (d = true) => new SeparatorBuilder().setDivider(d).setSpacing(SeparatorSpacingSize.Small);
const flagNum = (f) => (typeof f === 'number' ? f : typeof f === 'bigint' ? Number(f) : (f?.bitfield ?? 0));
const isV2 = (p) => (flagNum(p?.flags) & V2) === V2;
const isPanel = (p) => !!p && typeof p === 'object' && !!((p.components && p.components.length) || (p.embeds && p.embeds.length));

/* عدد المكوّنات (حد ديسكورد 40 بالرسالة) */
function count(c) {
  const j = c?.toJSON ? c.toJSON() : c;
  if (!j || typeof j !== 'object') return 0;
  let n = 1;
  for (const k of j.components || []) n += count(k);
  if (j.accessory) n += count(j.accessory);
  return n;
}

function hasHome(list) {
  return (list || []).some((c) => (c.customId || c.custom_id || c.data?.custom_id) === HOME_ID || hasHome(c.components));
}

/* لوحة V1 (content + embeds + components) ← حاوية V2 */
function fromV1(p) {
  const box = new ContainerBuilder();
  let color = null, budget = 3800, has = false;
  const text = (t) => {
    t = String(t ?? '').trim();
    if (!t || budget <= 0) return;
    // كل رمز :ic-x: يتحول لاحقاً لإيموجي مخصص (~+22 حرف) → نحسب الطول بعد التوسيع حتى ما نتخطى حد 4000 بعد الإرسال
    const exp = (s) => s.length + 22 * (s.match(/:ic-[a-z0-9]+:/g) || []).length, lim = Math.min(3900, budget);
    while (t.length && exp(t) > lim) t = t.slice(0, -(Math.ceil((exp(t) - lim) / 2) + 1));
    if (!t) return;
    budget -= exp(t); has = true;
    box.addTextDisplayComponents(T(t));
  };
  if (p.content) { text(p.content); if (has) box.addSeparatorComponents(SEP(false)); }
  for (const e of p.embeds || []) {
    const d = e.data || e;
    if (color == null && d.color != null) color = d.color;
    if (d.title) text(`## ${d.title}`);
    if (d.description) text(d.description);
    for (const f of d.fields || []) text(`**${f.name}**\n${f.value}`);
    if (d.image?.url) box.addMediaGalleryComponents(new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL(d.image.url)));
    if (d.footer?.text) text(`-# ${d.footer.text}`);
  }
  if (!has) text('—');
  box.setAccentColor(color ?? 0xffffff);
  for (const r of p.components || []) {
    const j = r?.toJSON ? r.toJSON() : r;
    if (j?.components?.length) box.addActionRowComponents(r);
  }
  return box;
}

function addBack(comps) {
  if (comps.reduce((n, c) => n + count(c), 0) > 36) return; // ما في مكان
  const back = new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(HOME_ID).setLabel(':ic-left: اللوحة الرئيسية').setStyle(ButtonStyle.Secondary));
  const last = comps[comps.length - 1];
  if (last instanceof ContainerBuilder) last.addSeparatorComponents(SEP(false)).addActionRowComponents(back);
  else comps.push(back);
}

function conv(p, noBack) {
  if (typeof p === 'string') p = { content: p };
  if (!p || typeof p !== 'object') return p;
  const comps = isV2(p) ? [...(p.components || [])] : [fromV1(p)];
  const out = { components: comps, flags: V2, allowedMentions: p.allowedMentions || { parse: [] } };
  if (p.files) out.files = p.files;
  if (p.attachments) out.attachments = p.attachments;
  if (!noBack) addBack(comps);
  return out;
}

module.exports = function initInplace(client) {
  const live = new Map();   // آيدي رسالة اللوحة ← { home: (guild) => payload }
  const roots = {};          // customId لوحة رئيسية ← دالة ترسم الصفحة الرئيسية (تُسجَّل من index.js)
  const track = (id, home) => {
    if (!id) return;
    live.set(id, { home });
    if (live.size > 300) live.delete(live.keys().next().value);
  };

  /* لازم يُسجَّل قبل أي معالج تفاعلات ثاني حتى يشتغل التغليف قبلهم */
  client.on(Events.InteractionCreate, (i) => {
    try {
      if (!i.guild || !i.message || !(i.isMessageComponent?.() || i.isModalSubmit?.())) return;
      let ent = live.get(i.message.id);
      // بعد إعادة تشغيل البوت: أي لوحة رئيسية قديمة (غير مخفية) تنضم تلقائياً أول ما أحد يضغط عليها
      if (!ent && roots[i.customId] && !i.message.flags?.has(EPH) && i.message.flags?.has(V2)) { track(i.message.id, roots[i.customId]); ent = live.get(i.message.id); }
      // لوحة فرعية (فيها زر «اللوحة الرئيسية») ضاع تتبّعها بعد إعادة التشغيل → نرجّعها، وإلا أزرارها تفشل
      if (!ent && roots['w:amenu'] && !i.message.flags?.has(EPH) && hasHome(i.message.components)) { track(i.message.id, roots['w:amenu']); ent = live.get(i.message.id); }
      if (!ent) return;

      const noBack = i.customId === HOME_ID;
      const o = { update: i.update?.bind(i), editReply: i.editReply?.bind(i), reply: i.reply?.bind(i) };
      if (o.update) i.update = (p) => o.update(conv(p, noBack));
      if (o.editReply) i.editReply = (p) => o.editReply(conv(p, noBack));
      if (o.reply && i.deferUpdate) {
        i.reply = (p) => (isPanel(p) ? o.update(conv(p, noBack)) : o.reply(p));
        i.deferReply = () => i.deferUpdate();
      }
    } catch (e) { console.error('[inplace]', e.message); }
  });

  return {
    track, has: (id) => live.has(id), get: (id) => live.get(id),
    setRoots: (r) => Object.assign(roots, r),
  };
};
module.exports.HOME_ID = HOME_ID;
