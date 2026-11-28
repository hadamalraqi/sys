'use strict';
/* ═════════════ سياق المنفّذ (actorctx.js) ═════════════
 * يربط كل أمر/تفاعل بالشخص اللي نفّذه، عشان وحدة الرتب المحمية (rolelock.js) تعرف «مين طلب» إعطاء/سحب الرتبة
 * حتى لو الأمر نفّذه البوت بحسابه. بدون سياق (تايمرات/أحداث النظام) = ما فيه منفّذ بشري → ما يتم المنع.
 *  - system(fn): ينفّذ fn بدون منفّذ — لعمليات الاستعادة (فك السجن / undown) اللي ترجّع رتب كانت مع العضو أصلاً.
 */
const { AsyncLocalStorage } = require('node:async_hooks');

const als = new AsyncLocalStorage();
module.exports = {
  als,
  current: () => als.getStore() || null,
  system: (fn) => als.run({ actor: null, system: true }, fn),
};
