'use strict';
/* التايم اوت والدفن الصوتي يبقون بعد الخروج والدخول • البيانات: data/keep.json */
const fs = require('fs');
const path = require('path');
const { Events } = require('discord.js');

module.exports = function initKeep({ client, DATA_DIR, log }) {
  const FILE = path.join(DATA_DIR, 'keep.json');
  let db = {};
  try { db = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch {}
  const save = () => { try { fs.writeFileSync(FILE, JSON.stringify(db)); } catch (e) { log('keep-save', e.message); } };
  const rec = (gid, uid) => ((db[gid] ||= {})[uid] ||= {});
  const tidy = (gid, uid) => { const r = db[gid]?.[uid]; if (r && !r.deaf && !(r.timeout > Date.now())) delete db[gid][uid]; save(); };

  client.on(Events.GuildMemberUpdate, (o, n) => {
    const until = n.communicationDisabledUntilTimestamp || 0, before = o.partial ? 0 : o.communicationDisabledUntilTimestamp || 0;
    if (until === before) return;
    if (until > Date.now()) rec(n.guild.id, n.id).timeout = until;
    else if (db[n.guild.id]?.[n.id]) delete db[n.guild.id][n.id].timeout; // انفك
    tidy(n.guild.id, n.id);
  });
  client.on(Events.GuildMemberAdd, async (m) => {
    const until = db[m.guild.id]?.[m.id]?.timeout;
    if (until > Date.now() && (m.communicationDisabledUntilTimestamp || 0) < until) await m.disableCommunicationUntil(until, 'timeout still active').catch((e) => log('keep-timeout', e.message));
  });
  client.on(Events.VoiceStateUpdate, async (o, n) => {
    try {
      const gid = n.guild.id, was = !!o.channelId, is = !!n.channelId;
      if (!is) return;
      if (was && o.serverDeaf !== n.serverDeaf) { rec(gid, n.id).deaf = !!n.serverDeaf; tidy(gid, n.id); }
      else if (!was && db[gid]?.[n.id]?.deaf && !n.serverDeaf) await n.setDeaf(true, 'deafen still active');
      else if (!was && n.serverDeaf) { rec(gid, n.id).deaf = true; save(); }
    } catch (e) { log('keep-deaf', e.message); }
  });
};
