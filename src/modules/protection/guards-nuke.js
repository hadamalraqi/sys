'use strict';
/* ═════════════ حمايات ضد التخريب: باند • طرد • رتب • رومات • إعدادات السيرفر ═════════════ */
const { Events, ChannelType } = require('discord.js');

module.exports = function initNuke({ client, core, ctx }) {
  const { AuditLogEvent: A, cfgOf, findEntry, violation } = core;
  const { log, setupBusy, allLogTypes, get, save } = ctx;
  const active = (g, key) => { const P0 = cfgOf(g.id); return P0.enabled && P0.cfg[key].on; };
  const safe = (fn) => (...a) => Promise.resolve(fn(...a)).catch((e) => log('prot', e.message));
  const U = (e) => e?.executor || null;
  const mention = (r) => `\`${r.name}\` (\`${r.id}\`)`;

  /* ── باند ── */
  client.on(Events.GuildBanAdd, safe(async (ban) => {
    const g = ban.guild; if (!active(g, 'ban')) return;
    const e = await findEntry(g, { types: A.MemberBanAdd, targetId: ban.user.id, ns: 'ban' }); if (!e) return;
    await violation(g, 'ban', U(e), {
      lines: [`:ic-user: **Target** — <@${ban.user.id}> \`${ban.user.id}\``, `:ic-chat: **Reason** — ${e.reason ? `\`${String(e.reason).slice(0, 120)}\`` : '`None`'}`],
      revert: () => g.members.unban(ban.user.id, 'Protection: mass ban revert'),
    });
  }));

  /* ── طرد ── */
  client.on(Events.GuildMemberRemove, safe(async (m) => {
    const g = m.guild; if (!active(g, 'kick')) return;
    const e = await findEntry(g, { types: A.MemberKick, targetId: m.id, ns: 'kick', tries: 2, delay: 700, maxAge: 10000 }); if (!e) return;
    await violation(g, 'kick', U(e), { lines: [`:ic-user: **Target** — <@${m.id}> \`${m.id}\``] });
  }));

  /* ── رتب ── */
  client.on(Events.GuildRoleCreate, safe(async (r) => {
    const g = r.guild; if (!active(g, 'roleCreate') || r.managed) return;
    const e = await findEntry(g, { types: A.RoleCreate, targetId: r.id, ns: 'roleCreate' }); if (!e) return;
    await violation(g, 'roleCreate', U(e), { lines: [`:ic-plus: **Role** — ${mention(r)}`], revert: () => r.delete('Protection: unauthorized role') });
  }));
  client.on(Events.GuildRoleDelete, safe(async (r) => {
    const g = r.guild; if (!active(g, 'roleDelete') || r.managed) return;
    const e = await findEntry(g, { types: A.RoleDelete, targetId: r.id, ns: 'roleDelete' }); if (!e) return;
    await violation(g, 'roleDelete', U(e), {
      lines: [`:ic-minus: **Role** — ${mention(r)}`],
      revert: async () => {
        const n = await g.roles.create({ name: r.name, color: r.color, hoist: r.hoist, mentionable: r.mentionable, permissions: r.permissions, reason: 'Protection: restore deleted role' });
        await n.setPosition(Math.max(1, r.position)).catch(() => {});
        const c = get(g.id); if (c.autoRole === r.id) c.autoRole = n.id; if (c.botRole === r.id) c.botRole = n.id; save();
      },
    });
  }));
  client.on(Events.GuildRoleUpdate, safe(async (o, n) => {
    const g = n.guild; if (!active(g, 'roleEdit') || n.managed) return;
    const ch = [];
    if (o.name !== n.name) ch.push(`name \`${o.name}\` → \`${n.name}\``);
    if (o.color !== n.color) ch.push(`color \`#${o.color.toString(16)}\` → \`#${n.color.toString(16)}\``);
    if (o.hoist !== n.hoist) ch.push(`hoist \`${o.hoist}\` → \`${n.hoist}\``);
    if (o.mentionable !== n.mentionable) ch.push(`mentionable \`${o.mentionable}\` → \`${n.mentionable}\``);
    if (o.permissions.bitfield !== n.permissions.bitfield) ch.push('permissions changed');
    if (!ch.length) return;
    const e = await findEntry(g, { types: A.RoleUpdate, targetId: n.id, ns: 'roleEdit' }); if (!e) return;
    await violation(g, 'roleEdit', U(e), {
      lines: [`:ic-gear: **Role** — ${mention(n)}`, `:ic-pencil: **Changes** — ${ch.join(' • ')}`],
      revert: () => n.edit({ name: o.name, color: o.color, hoist: o.hoist, mentionable: o.mentionable, permissions: o.permissions, reason: 'Protection: revert role edit' }),
    });
  }));

  /* ── رومات ── */
  const owMap = (c) => new Map([...(c.permissionOverwrites?.cache.values() || [])].map((x) => [x.id, `${x.allow.bitfield}:${x.deny.bitfield}`]));
  const owData = (c) => [...(c.permissionOverwrites?.cache.values() || [])].map((x) => ({ id: x.id, type: x.type, allow: x.allow, deny: x.deny }));
  const cmention = (c) => `\`${c.name}\` (\`${c.id}\`) • type \`${ChannelType[c.type] ?? c.type}\``;
  const remap = new Map(); // آيدي روم قديم ← آيدي روم جديد (حتى ترجع الرومات تحت الكاتيجوري الجديدة)

  client.on(Events.ChannelCreate, safe(async (c) => {
    const g = c.guild; if (!g || !active(g, 'chCreate') || setupBusy.has(g.id)) return;
    const e = await findEntry(g, { types: A.ChannelCreate, targetId: c.id, ns: 'chCreate' }); if (!e) return;
    await violation(g, 'chCreate', U(e), { channels: [c.id, c.parentId], lines: [`:ic-plus: **Channel** — ${cmention(c)}`], revert: () => c.delete('Protection: unauthorized channel') });
  }));
  client.on(Events.ChannelDelete, safe(async (c) => {
    const g = c.guild; if (!g || !active(g, 'chDelete') || setupBusy.has(g.id)) return;
    const e = await findEntry(g, { types: A.ChannelDelete, targetId: c.id, ns: 'chDelete' }); if (!e) return;
    await violation(g, 'chDelete', U(e), {
      channels: [c.id, c.parentId],
      lines: [`:ic-minus: **Channel** — ${cmention(c)}`],
      revert: async () => {
        const o = { name: c.name, type: c.type, position: c.rawPosition, permissionOverwrites: owData(c), reason: 'Protection: restore deleted channel' };
        if (c.parentId) o.parent = remap.get(c.parentId) || (g.channels.cache.has(c.parentId) ? c.parentId : null);
        if ('topic' in c) o.topic = c.topic; if ('nsfw' in c) o.nsfw = c.nsfw; if ('rateLimitPerUser' in c) o.rateLimitPerUser = c.rateLimitPerUser;
        if ('bitrate' in c) o.bitrate = Math.min(c.bitrate || 64000, g.maximumBitrate || 96000); if ('userLimit' in c) o.userLimit = c.userLimit;
        const n = await g.channels.create(o);
        remap.set(c.id, n.id); if (remap.size > 300) remap.clear();
        const cf = get(g.id), lt = allLogTypes();
        for (const [k, t] of Object.entries(lt)) if (t.name === c.name && c.type === ChannelType.GuildText) { cf.logs.ch[k] = n.id; cf.logs.on[k] = true; }
        if (/LOGS/i.test(c.name) && c.type === ChannelType.GuildCategory) cf.logs.category = n.id;
        save();
      },
    });
  }));
  client.on(Events.ChannelUpdate, safe(async (o, n) => {
    const g = n.guild; if (!g || setupBusy.has(g.id)) return;
    const om = owMap(o), nm = owMap(n);
    const added = [...nm.keys()].filter((k) => !om.has(k)), removed = [...om.keys()].filter((k) => !nm.has(k));
    const changed = [...nm.keys()].filter((k) => om.has(k) && om.get(k) !== nm.get(k));
    if (added.length || removed.length || changed.length) {
      if (!active(g, 'chPerms')) return;
      const types = [added.length && A.ChannelOverwriteCreate, changed.length && A.ChannelOverwriteUpdate, removed.length && A.ChannelOverwriteDelete].filter(Boolean);
      const e = await findEntry(g, { types, targetId: n.id, ns: 'chPerms' }); if (!e) return;
      const ids = [...added, ...changed, ...removed].map((x) => (x === g.id ? '@everyone' : `<@&${x}>/<@${x}>`)).slice(0, 5).join(' ');
      return void await violation(g, 'chPerms', U(e), {
        channels: [n.id, n.parentId],
        lines: [`:ic-hash: **Channel** — ${cmention(n)}`, `:ic-crown: **Overwrites** — +${added.length} ~${changed.length} -${removed.length} (${ids})`],
        revert: () => n.permissionOverwrites.set(owData(o), 'Protection: revert channel permissions'),
      });
    }
    if (!active(g, 'chEdit')) return;
    const ch = [];
    if (o.name !== n.name) ch.push(`name \`${o.name}\` → \`${n.name}\``);
    if (o.topic !== n.topic && ('topic' in n)) ch.push('topic changed');
    if (o.nsfw !== n.nsfw && ('nsfw' in n)) ch.push(`nsfw \`${o.nsfw}\` → \`${n.nsfw}\``);
    if (o.rateLimitPerUser !== n.rateLimitPerUser && ('rateLimitPerUser' in n)) ch.push(`slowmode \`${o.rateLimitPerUser}\` → \`${n.rateLimitPerUser}\``);
    if (o.bitrate !== n.bitrate && ('bitrate' in n)) ch.push(`bitrate \`${o.bitrate}\` → \`${n.bitrate}\``);
    if (o.userLimit !== n.userLimit && ('userLimit' in n)) ch.push(`user limit \`${o.userLimit}\` → \`${n.userLimit}\``);
    if (o.parentId !== n.parentId) ch.push('category changed');
    if (!ch.length) return;
    const e = await findEntry(g, { types: A.ChannelUpdate, targetId: n.id, ns: 'chEdit' }); if (!e) return;
    await violation(g, 'chEdit', U(e), {
      channels: [n.id, n.parentId],
      lines: [`:ic-hash: **Channel** — ${cmention(n)}`, `:ic-pencil: **Changes** — ${ch.join(' • ')}`],
      revert: () => {
        const p = { name: o.name, reason: 'Protection: revert channel edit', parent: o.parentId };
        for (const f of ['topic', 'nsfw', 'rateLimitPerUser', 'bitrate', 'userLimit']) if (f in o) p[f] = o[f];
        return n.edit(p);
      },
    });
  }));

  /* ── إعدادات السيرفر: اسم • صورة • بنر • بايو • تفاصيل ── */
  const imgExt = (h) => (String(h).startsWith('a_') ? 'gif' : 'png');
  client.on(Events.GuildUpdate, safe(async (o, n) => {
    const g = n; if (!active(g, 'server')) return;
    const opt = cfgOf(g.id).cfg.server, ch = [], fix = {};
    if (opt.name && o.name !== n.name) { ch.push(`name \`${o.name}\` → \`${n.name}\``); fix.name = o.name; }
    if (opt.icon && o.icon !== n.icon) { ch.push('icon changed'); fix.icon = o.icon ? o.iconURL({ extension: imgExt(o.icon), size: 1024 }) : null; }
    if (opt.banner && (o.banner !== n.banner || o.splash !== n.splash || o.discoverySplash !== n.discoverySplash)) {
      ch.push('banner/splash changed');
      if (o.banner !== n.banner) fix.banner = o.banner ? o.bannerURL({ extension: imgExt(o.banner), size: 1024 }) : null;
      if (o.splash !== n.splash) fix.splash = o.splash ? o.splashURL({ extension: 'png', size: 1024 }) : null;
      if (o.discoverySplash !== n.discoverySplash) fix.discoverySplash = o.discoverySplash ? o.discoverySplashURL({ extension: 'png', size: 1024 }) : null;
    }
    if (opt.bio && o.description !== n.description) { ch.push('description (bio) changed'); fix.description = o.description; }
    if (opt.other) {
      for (const f of ['verificationLevel', 'defaultMessageNotifications', 'explicitContentFilter', 'afkTimeout', 'preferredLocale']) if (o[f] !== n[f]) { ch.push(`${f} \`${o[f]}\` → \`${n[f]}\``); fix[f] = o[f]; }
      for (const f of ['afkChannelId', 'systemChannelId', 'rulesChannelId', 'publicUpdatesChannelId']) if (o[f] !== n[f]) { ch.push(`${f} changed`); fix[f.replace(/Id$/, '')] = o[f]; }
    }
    if (opt.name && o.vanityURLCode !== n.vanityURLCode) ch.push(`vanity \`${o.vanityURLCode}\` → \`${n.vanityURLCode}\` (no auto-revert)`);
    if (!ch.length) return;
    const e = await findEntry(g, { types: A.GuildUpdate, targetId: g.id, ns: 'server' }); if (!e) return;
    await violation(g, 'server', U(e), {
      lines: [`:ic-gear: **Server** — \`${g.name}\``, `:ic-pencil: **Changes** — ${ch.join(' • ')}`],
      revert: () => (Object.keys(fix).length ? g.edit({ ...fix, reason: 'Protection: revert server settings' }) : Promise.resolve()),
    });
  }));
};
