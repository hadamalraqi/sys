'use strict';
/* ═════════════ تتبّع الأوامر (cmdtrace.js) ═════════════
 * المشكلة: لما عضو يستعمل أمر إداري (!arole / !ban / !mute ...) البوت هو اللي ينفّذ الفعل بديسكورد،
 *          فاللوق يطلع «المنفّذ = البوت» ويضيع اسم الشخص الحقيقي.
 * الحل:    كل أمر يشتغل داخل سياق (AsyncLocalStorage) فيه: من كتب الأمر + اسم الأمر.
 *          نعترض طلبات REST اللي تلمس عضو (رتبة • نك • تايم اوت • ميوت • نقل • باند • فك باند • طرد)
 *          ونسجّل علامة قصيرة (90 ثانية). لما اللوق يلقى إن المنفّذ هو البوت نفسه يسأل هذا الملف
 *          ويعرض: «بواسطة @الشخص (عبر الأمر !xxx)» + السبب.
 * لا يحتاج صلاحيات ولا ملفات بيانات (ذاكرة فقط).
 */
const { AsyncLocalStorage } = require('node:async_hooks');

const als = new AsyncLocalStorage();
const marks = new Map(); // `${gid}:${uid}` → [{ actor, cmd, reason, kind, rid, t }]
const TTL = 90 * 1000;

// "سبب | by user" أو "prison by user: سبب" أو "!arole by user" → نظّف السبب
function cleanReason(r) {
  if (!r) return null;
  let s = String(r).trim();
  const m = /^[\w!-]+ by [^:]+:\s*(.+)$/i.exec(s);
  if (m) s = m[1];
  s = s.replace(/\s*\|\s*by\s+.+$/i, '').trim();
  if (!s || /^!?\w+ by \S+$/i.test(s)) return null;
  return s.slice(0, 300);
}

const ROUTES = [
  [/^\/guilds\/(\d+)\/members\/(\d+)\/roles\/(\d+)$/, 'role'],
  [/^\/guilds\/(\d+)\/bans\/(\d+)$/, 'ban'],
  [/^\/guilds\/(\d+)\/members\/(\d+)$/, 'member'],
];

function push(gid, uid, mark) {
  const k = `${gid}:${uid}`, now = Date.now();
  const list = (marks.get(k) || []).filter((x) => now - x.t < TTL);
  list.push(mark);
  if (list.length > 20) list.shift();
  marks.set(k, list);
  if (marks.size > 2000) for (const [key, v] of marks) if (!v.length || now - v[v.length - 1].t > TTL) marks.delete(key);
}

function note(ctx, o) {
  const method = String(o.method || '').toUpperCase();
  if (!method || method === 'GET') return;
  const route = String(o.fullRoute || '');
  for (const [re, base] of ROUTES) {
    const m = re.exec(route);
    if (!m) continue;
    const [, gid, uid, rid] = m;
    let kind = base;
    if (base === 'ban') kind = method === 'PUT' ? 'ban' : 'unban';
    else if (base === 'member') kind = method === 'DELETE' ? 'kick' : method === 'PATCH' ? 'edit' : null;
    if (!kind) return;
    push(gid, uid, { actor: ctx.actor, cmd: ctx.cmd, reason: cleanReason(o.reason), kind, rid: rid || null, t: Date.now() });
    return;
  }
}

/* يلفّ client.rest.request مرة وحدة */
function install(client) {
  const rest = client?.rest;
  if (!rest || rest.__cmdtrace || typeof rest.request !== 'function') return;
  const orig = rest.request.bind(rest);
  rest.request = function tracedRequest(opts) {
    try { const ctx = als.getStore(); if (ctx && opts) note(ctx, opts); } catch { /* ignore */ }
    return orig(opts);
  };
  rest.__cmdtrace = true;
}

/* شغّل fn داخل سياق أمر */
function run(ctx, fn) { return als.run(ctx, fn); }

/* آخر علامة لعضو بنوع من الأنواع (kinds) خلال 90 ثانية */
function find(gid, uid, kinds) {
  const now = Date.now();
  const list = marks.get(`${gid}:${uid}`) || [];
  for (let i = list.length - 1; i >= 0; i--) {
    const x = list[i];
    if (now - x.t > TTL) break;
    if (!kinds || kinds.includes(x.kind)) return x;
  }
  return null;
}

/* علامة خاصة بإعطاء/سحب رتبة معيّنة (تفضّل نفس الرتبة، وإلا أي تعديل رتب) */
function findRole(gid, uid, rid) {
  const now = Date.now();
  const list = marks.get(`${gid}:${uid}`) || [];
  let edit = null;
  for (let i = list.length - 1; i >= 0; i--) {
    const x = list[i];
    if (now - x.t > TTL) break;
    if (x.kind === 'role' && x.rid === rid) return x;
    if (x.kind === 'edit' && !edit) edit = x;
  }
  return edit;
}

module.exports = { install, run, find, findRole, cleanReason };
