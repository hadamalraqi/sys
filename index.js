'use strict';
/* المشغّل: يشغّل البوت، ولو طاح أو تعلّق يرجّعه تلقائياً (بدون ما يعتمد على إعدادات الاستضافة) */
const { spawn } = require('child_process');
const path = require('path');

let child = null, stopping = false, delay = 2000, noPresence = false;

function start() {
  const startedAt = Date.now();
  let lastBeat = 0;
  child = spawn(process.execPath, [...process.execArgv, path.join(__dirname, 'src', 'index.js')], {
    stdio: ['inherit', 'inherit', 'inherit', 'ipc'],
    env: { ...process.env, ...(noPresence ? { NO_PRESENCE: '1' } : {}) },
  });
  child.on('message', (m) => { if (m === 'hb') lastBeat = Date.now(); });
  const watch = setInterval(() => {
    if (lastBeat && Date.now() - lastBeat > 90000) { console.error('[supervisor] البوت متعلّق — إعادة تشغيل'); child.kill('SIGKILL'); }
  }, 15000);
  let done = false;
  const again = (code, sig) => {
    if (done) return; done = true;
    clearInterval(watch);
    if (stopping) process.exit(0);
    if (code === 42) { noPresence = true; console.error('[supervisor] فعّل Presence Intent من Developer Portal — حماية الأوفلاين/المتصفح متوقفة لين تفعّله'); }
    if (Date.now() - startedAt > 5 * 60000) delay = 2000;
    console.error(`[supervisor] البوت توقف (${sig || code}) — يرجع بعد ${delay / 1000} ثانية`);
    setTimeout(start, delay);
    delay = Math.min(delay * 2, 60000);
  };
  child.on('exit', again);
  child.on('error', (e) => { console.error('[supervisor]', e.message); again(1); });
}

for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => {
  stopping = true;
  if (!child || child.exitCode !== null || child.signalCode) process.exit(0);
  child.kill(sig);
  setTimeout(() => process.exit(0), 10000).unref();
});
start();
