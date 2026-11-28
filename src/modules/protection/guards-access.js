'use strict';
/* ═════════════ حمايات الوصول: دخول البوتات • الرتب الخطيرة • الويب هوك ═════════════ */
const { Events, WebhookType } = require('discord.js');

module.exports = function initAccess({ client, core, ctx }) {
  const { AuditLogEvent: A, cfgOf, findEntry, violation, punish, writeLog, statusText, ACTS, DANGEROUS, dangerNames, isAllowed, isAllowedExec } = core;
  const { log, card, avatarURL } = ctx;
  const safe = (fn) => (...a) => Promise.resolve(fn(...a)).catch((e) => log('prot', e.message));
  const active = (g, key) => { const P0 = cfgOf(g.id); return P0.enabled && P0.cfg[key].on; };
  const isDanger = (perms) => DANGEROUS.some((f) => perms.has(f));

  /* ── دخول البوتات: ثابت = باند للبوت. فقط الموثوق/المالك يقدر يضيف بوت ── */
  client.on(Events.GuildMemberAdd, safe(async (m) => {
    const g = m.guild; if (!m.user.bot || !active(g, 'bots')) return;
    if (isAllowed(g, m.id)) return; // البوت نفسه موثوق (!trust @bot) → يدخل بدون باند حتى لو غير معتمد
    const e = await findEntry(g, { types: A.BotAdd, targetId: m.id, ns: 'bots', tries: 4, delay: 500, maxAge: 30000 });
    const adder = e?.executor || null;
    if (adder && isAllowed(g, adder.id)) return; // مضاف من موثوق → مسموح
    if (adder && await core.isExempt(g, 'bots', adder.id)) return; // مضاف من شخص/رتبة مستثناة → مسموح
    const d = cfgOf(g.id).cfg.bots;
    let botRes, adderRes = 'unknown adder';
    try { await g.members.ban(m.id, { reason: 'Protection: bots can only be added by trusted users' }); botRes = 'ok'; } catch (x) { botRes = String(x.message).slice(0, 80); }
    if (adder && !isAllowedExec(g, adder) && d.action !== 'alert') adderRes = await punish(g, adder.id, d.action, 'Protection: added an unauthorized bot');
    else if (adder) adderRes = d.action === 'alert' ? 'alert' : 'exempt';
    await writeLog(g, 'bots', adder, [
      `:ic-robot: **Bot** — <@${m.id}> · \`${m.user.username}\` \`${m.id}\``,
      `:ic-noentry: **Bot Action** — \`Ban (fixed)\` → ${statusText(botRes)}`,
      `:ic-gear: **Adder Punishment** — \`${ACTS[d.action]}\` → ${adder ? statusText(adderRes) : '`Unknown (needs View Audit Log)`'}`,
    ]);
  }));

  /* ── رتب خطيرة: إعطاء رتبة فيها صلاحية خطيرة / إضافة صلاحية خطيرة لرتبة / رتبة جديدة خطيرة ── */
  client.on(Events.GuildMemberUpdate, safe(async (o, n) => {
    const g = n.guild; if (o.partial || !active(g, 'danger')) return;
    const added = n.roles.cache.filter((r) => !o.roles.cache.has(r.id) && isDanger(r.permissions) && !r.managed);
    if (!added.size) return;
    const e = await findEntry(g, { types: A.MemberRoleUpdate, targetId: n.id, ns: 'danger-m', filter: (x) => x.changes?.some((c) => c.key === '$add') }); if (!e) return;
    await violation(g, 'danger', e.executor, {
      lines: [`:ic-user: **Given To** — <@${n.id}> \`${n.id}\``, `:ic-medal: **Roles** — ${added.map((r) => `<@&${r.id}>`).join(' ')}`, `:ic-crown: **Permissions** — \`${[...new Set(added.flatMap((r) => dangerNames(r.permissions)))].join(', ')}\``],
      revert: () => n.roles.remove([...added.keys()], 'Protection: dangerous role'),
    });
  }));
  client.on(Events.GuildRoleUpdate, safe(async (o, n) => {
    const g = n.guild; if (!active(g, 'danger') || n.managed) return;
    const gained = DANGEROUS.filter((f) => n.permissions.has(f) && !o.permissions.has(f));
    if (!gained.length) return;
    const e = await findEntry(g, { types: A.RoleUpdate, targetId: n.id, ns: 'danger-r' }); if (!e) return;
    await violation(g, 'danger', e.executor, {
      lines: [`:ic-gear: **Role** — <@&${n.id}> \`${n.id}\``, `:ic-crown: **Permissions Added** — \`${dangerNames({ has: (f) => gained.includes(f) }).join(', ')}\``],
      revert: () => n.setPermissions(o.permissions, 'Protection: dangerous permissions'),
    });
  }));
  client.on(Events.GuildRoleCreate, safe(async (r) => {
    const g = r.guild; if (!active(g, 'danger') || r.managed || !isDanger(r.permissions)) return;
    const e = await findEntry(g, { types: A.RoleCreate, targetId: r.id, ns: 'danger-c' }); if (!e) return;
    await violation(g, 'danger', e.executor, {
      lines: [`:ic-plus: **New Role** — \`${r.name}\` \`${r.id}\``, `:ic-crown: **Permissions** — \`${dangerNames(r.permissions).join(', ')}\``],
      revert: () => r.delete('Protection: dangerous role'),
    });
  }));

  /* ── ويب هوك: إنشاء/تعديل/حذف ── */
  const WH = new Set([A.WebhookCreate, A.WebhookUpdate, A.WebhookDelete]);
  const whName = { [A.WebhookCreate]: 'Created', [A.WebhookUpdate]: 'Edited', [A.WebhookDelete]: 'Deleted' };
  client.on(Events.WebhooksUpdate, safe(async (channel) => {
    const g = channel.guild; if (!g || !active(g, 'webhookEdit')) return;
    for (let i = 0; i < 3; i++) {
      const e = await findEntry(g, { types: undefined, ns: 'webhookEdit', tries: i === 0 ? 4 : 1, delay: 500, maxAge: 12000, filter: (x) => WH.has(x.action) }); if (!e) return;
      const name = e.target?.name || e.changes?.find((c) => c.key === 'name')?.new || 'Unknown';
      await violation(g, 'webhookEdit', e.executor, {
        channels: [channel.id, channel.parentId],
        lines: [`:ic-link: **Webhook ${whName[e.action]}** — \`${String(name).slice(0, 60)}\` \`${e.targetId}\``, `:ic-hash: **Channel** — <#${channel.id}>`],
        revert: e.action === A.WebhookCreate ? async () => { const w = await client.fetchWebhook(e.targetId); await w.delete('Protection: unauthorized webhook'); } : null,
      });
    }
  }));

  /* ── ويب هوك: رسائل غير مصرحة (تُحذف تلقائياً + تمنع everyone/here/الروابط) ── */
  const whCache = new Map(); // webhookId → { owner, t }
  async function webhookOwner(msg) {
    const hit = whCache.get(msg.webhookId);
    if (hit && Date.now() - hit.t < 600000) return hit;
    let w; try { w = await msg.fetchWebhook(); } catch { return null; }
    const v = { owner: w.owner || null, type: w.type, t: Date.now(), w };
    whCache.set(msg.webhookId, v); if (whCache.size > 500) whCache.clear();
    return v;
  }
  client.on(Events.MessageCreate, safe(async (msg) => {
    if (!msg.guild || !msg.webhookId) return;
    const g = msg.guild; if (!active(g, 'webhookMsg')) return;
    const P0 = cfgOf(g.id);
    if (P0.webhookAllow.includes(msg.webhookId)) return;
    if (msg.applicationId && msg.applicationId === msg.webhookId) return; // ردود تطبيقات (interaction)
    const info = await webhookOwner(msg); if (!info) return;
    if (info.type === WebhookType.Application) return;
    if (!info.owner) return; // مالك غير معروف: ما نحكم عليه
    if (info.owner && isAllowed(g, info.owner.id)) return; // أنشأه موثوق → مصرّح
    if (info.owner && isAllowedExec(g, info.owner)) return;
    if (await core.isExempt(g, 'webhookMsg', info.owner?.id, [msg.channelId, msg.channel?.parentId])) return; // روم/صاحب ويب هوك مستثنى
    const d = P0.cfg.webhookMsg;
    await msg.delete().catch(() => {});
    if (d.delwh) { await info.w.delete('Protection: unauthorized webhook').catch(() => {}); whCache.delete(msg.webhookId); }
    const why = [msg.mentions.everyone || /@(everyone|here)/.test(msg.content) ? '@everyone/@here' : null, /https?:\/\/|discord\.gg|www\./i.test(msg.content) ? 'link' : null].filter(Boolean);
    const owner = info.owner || null;
    await violation(g, 'webhookMsg', owner, {
      channels: [msg.channelId, msg.channel?.parentId],
      lines: [`:ic-link: **Webhook** — \`${msg.author?.username || 'Unknown'}\` \`${msg.webhookId}\``, `:ic-hash: **Channel** — <#${msg.channelId}>`,
        `:ic-trash: **Message** — Deleted${d.delwh ? ' + webhook removed' : ''}${why.length ? ` (${why.join(', ')})` : ''}`,
        ...(msg.content ? [`:ic-chat: **Content**\n> ${msg.content.slice(0, 300).replace(/\n/g, '\n> ')}`] : [])],
    });
  }));
};
