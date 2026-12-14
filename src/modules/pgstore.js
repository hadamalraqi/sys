'use strict';
/**
 * حفظ مجلد البيانات داخل PostgreSQL (إذا موجود DATABASE_URL)
 * - عند التشغيل: يسترجع كل الملفات من القاعدة قبل ما يبدأ البوت (node pgstore.js <DATA_DIR>).
 * - أثناء التشغيل: يرفع الملفات المتغيرة/المحذوفة كل 20 ثانية، وعند إيقاف Railway للبوت.
 */
const fs = require('fs');
const path = require('path');

const urlOf = () => process.env.DATABASE_URL || process.env.DATABASE_PRIVATE_URL || process.env.DATABASE_PUBLIC_URL || process.env.POSTGRES_URL || '';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function connect() {
  const sql = require('postgres')(urlOf(), { max: 1, connect_timeout: 15, onnotice: () => {} });
  await sql`CREATE TABLE IF NOT EXISTS bot_files (path TEXT PRIMARY KEY, data BYTEA NOT NULL, mtime DOUBLE PRECISION NOT NULL)`;
  return sql;
}

function scan(dir, base = dir, out = new Map()) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== 'lost+found') scan(p, base, out); continue; }
    if (!e.isFile() || e.name.endsWith('.tmp')) continue;
    try { const s = fs.statSync(p); out.set(path.relative(base, p).split(path.sep).join('/'), { full: p, mtime: s.mtimeMs, size: s.size }); } catch {}
  }
  return out;
}

/* keepNewer: على الـ Volume نبقي الملف المحلي إذا كان أحدث من نسخة القاعدة */
async function restore(dir, keepNewer) {
  const sql = await connect();
  try {
    const names = await sql`SELECT path FROM bot_files`;
    let n = 0;
    for (const { path: rel } of names) {
      const full = path.resolve(dir, rel);
      if (!full.startsWith(path.resolve(dir) + path.sep)) continue;
      const [row] = await sql`SELECT data, mtime FROM bot_files WHERE path = ${rel}`;
      if (!row) continue;
      if (keepNewer && fs.existsSync(full) && fs.statSync(full).mtimeMs > row.mtime + 1000) continue;
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, row.data);
      fs.utimesSync(full, new Date(row.mtime), new Date(row.mtime));
      n++;
    }
    console.log(`[storage] تم استرجاع ${n} ملف من PostgreSQL`);
  } finally { await sql.end({ timeout: 5 }); }
}

function startSync(dir, log) {
  let sql = null, chain = Promise.resolve();
  const seen = new Map(); // path → "mtime:size" لآخر نسخة مرفوعة
  let known = null;       // المسارات الموجودة بالقاعدة

  async function run() {
    sql ||= await connect();
    known ||= new Set((await sql`SELECT path FROM bot_files`).map((r) => r.path));
    const files = scan(dir);
    for (const [rel, f] of files) {
      const sig = `${f.mtime}:${f.size}`;
      if (seen.get(rel) === sig) continue;
      let data; try { data = fs.readFileSync(f.full); } catch { continue; }
      await sql`INSERT INTO bot_files (path, data, mtime) VALUES (${rel}, ${data}, ${f.mtime})
        ON CONFLICT (path) DO UPDATE SET data = EXCLUDED.data, mtime = EXCLUDED.mtime`;
      seen.set(rel, sig); known.add(rel);
    }
    if (!files.size) return; // حماية: مجلد فاضي فجأة ما يمسح القاعدة
    for (const rel of [...known]) {
      if (files.has(rel)) continue;
      await sql`DELETE FROM bot_files WHERE path = ${rel}`;
      known.delete(rel); seen.delete(rel);
    }
  }
  const flush = () => (chain = chain.then(run).catch((e) => log('storage-sync', e.message)));
  setTimeout(flush, 5000);
  setInterval(flush, 20000).unref();
  return flush;
}

module.exports = { urlOf, startSync };

if (require.main === module) {
  (async () => {
    const [dir, keep] = process.argv.slice(2);
    for (let i = 1; ; i++) {
      try { await restore(dir, keep === '1'); return; }
      catch (e) {
        console.error(`[storage] فشل الاتصال بـ PostgreSQL (محاولة ${i}/5):`, e.code || '', e.message);
        if (i >= 5) process.exit(1);
        await sleep(3000);
      }
    }
  })();
}
