// ازدحام الأفراد: كم زادت نسبة حسابات الشراء إلى البيع في عقود Binance عن معدلها بآخر 30 يوم (وسيط 26 عملة).
// قراءة فقط من أرشيف Binance الرسمي المجاني، بلا مفتاح ولا مكتبات ولا أي تداول عقود. ملف يوم D ينزل نحو 07:00 UTC من يوم D+1.
// node tools/crowd.js [ملف_التاريخ.json]     والاستعمال العادي من tools/core.js مرة كل ساعة (ينزّل الناقص فقط)
// ملف التاريخ: {"v":1,"syms":[...],"days":{"YYYY-MM-DD":[رقم لكل عملة بنفس ترتيب syms: ln النسبة ×10000، null = لم ينزل بعد (يعاد)، false = غير موجود بالأرشيف]}}
const fs = require('fs'), zlib = require('zlib');
const SYMS = ['ADA', 'ALGO', 'APT', 'ARB', 'ATOM', 'AVAX', 'BCH', 'DOT', 'FET', 'FIL', 'GRT', 'HBAR', 'ICP', 'LINK', 'LTC', 'NEAR', 'OP', 'RENDER', 'SEI', 'SOL', 'STX', 'SUI', 'UNI', 'VET', 'XLM', 'XRP'];
const BASE = 'https://s3-ap-northeast-1.amazonaws.com/data.binance.vision/data/futures/um/daily/metrics/';
const DAY = 864e5, WIN = 30, MIN_DAYS = 21, MIN_COINS = 13, KEEP = 45, iso = t => new Date(t).toISOString().slice(0, 10), num = v => typeof v === 'number';
function unzip(b) { // ملف واحد داخل zip
  if (b.length < 30 || b.readUInt32LE(0) !== 0x04034b50) throw Error('zip');
  const m = b.readUInt16LE(8), cs = b.readUInt32LE(18), st = 30 + b.readUInt16LE(26) + b.readUInt16LE(28), d = cs ? b.subarray(st, st + cs) : b.subarray(st);
  return (m === 8 ? zlib.inflateRawSync(d, { finishFlush: zlib.constants.Z_SYNC_FLUSH }) : d).toString('utf8');
}
// آخر نسبة صالحة حتى 23:55 من نفس اليوم (لا أقدم من ساعتين)
function lastRatio(csv, day) {
  const L = csv.trim().split('\n'), h = L[0].split(',').map(x => x.trim()), it = Math.max(0, h.indexOf('create_time')), k = h.indexOf('count_long_short_ratio'), ir = k < 0 ? 6 : k, end = Date.parse(day + 'T23:55:00Z');
  let bt = 0, bv = null;
  for (const l of L) { const x = l.split(','), t = Date.parse((x[it] || '').trim().replace(' ', 'T') + 'Z'), v = +x[ir]; if (t >= end - 72e5 && t <= end && v > 0 && t >= bt) { bt = t; bv = v; } }
  return bv;
}
// وسيط العملات لـ(آخر قيمة ناقص متوسط آخر 30 يوماً). null = أقل من 13 عملة أو تاريخ أقصر من 21 يوماً
function calc(H, day) {
  const i0 = Date.parse(day), dev = [], cur = H.days[day]; if (!cur) return null;
  H.syms.forEach((_, i) => { const x = cur[i]; if (!num(x)) return; let s = 0, n = 0; for (let d = 0; d < WIN; d++) { const r = H.days[iso(i0 - d * DAY)], v = r && r[i]; if (num(v)) { s += v; n++; } } if (n >= MIN_DAYS) dev.push((x - s / n) / 1e4); });
  dev.sort((a, b) => a - b); const n = dev.length, m = n >> 1;
  return n < MIN_COINS ? null : +(n % 2 ? dev[m] : (dev[m - 1] + dev[m]) / 2).toFixed(4);
}
// ينزّل الناقص، يحفظ الملف، ويرجّع آخر الأيام: [[بداية اليوم UTC، القيمة], ...]
async function update(file, { now = Date.now(), conc = 24, days = 12 } = {}) {
  let H = null; try { H = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { }
  if (!H || H.v !== 1 || !H.days || !Array.isArray(H.syms)) H = { v: 1, syms: SYMS, days: {} };
  if (H.syms.join() !== SYMS.join()) { const o = H.syms; for (const d in H.days) H.days[d] = SYMS.map(s => { const i = o.indexOf(s); return i < 0 ? null : H.days[d][i]; }); H.syms = SYMS; }
  const last = Math.floor(now / DAY) * DAY - DAY, jobs = []; let got = 0, miss = 0, err = 0;
  for (let k = WIN + 1; k >= 0; k--) { const d = iso(last - k * DAY), r = H.days[d] || (H.days[d] = SYMS.map(() => null)); SYMS.forEach((_, i) => { if (r[i] === null) jobs.push([d, i, k]); }); }
  // ملف أمس ينزل صباحاً: قبل 06:30 UTC لا نسأل عنه
  const todo = jobs.filter(([, , k]) => k > 0 || now - last - DAY >= 6.5 * 36e5);
  const one = async ([d, i, k]) => {
    const s = SYMS[i], u = `${BASE}${s}USDT/${s}USDT-metrics-${d}.zip`;
    for (let a = 0; a < 3; a++) {
      try {
        const r = await fetch(u, { signal: AbortSignal.timeout(15000) });
        if (r.status === 404 || r.status === 403) { await r.arrayBuffer(); miss++; if (k >= 3) H.days[d][i] = false; return; }
        if (!r.ok) throw Error(String(r.status));
        const v = lastRatio(unzip(Buffer.from(await r.arrayBuffer())), d); H.days[d][i] = v ? Math.round(Math.log(v) * 1e4) : false; got++; return;
      } catch (e) { await new Promise(z => setTimeout(z, 300 * 2 ** a)); }
    }
    err++;
  };
  let q = 0; await Promise.all(Array.from({ length: conc }, async () => { while (q < todo.length) await one(todo[q++]); }));
  const D = {}; for (const d of Object.keys(H.days).sort()) if (H.days[d].some(num) && Date.parse(d) >= last - KEEP * DAY) D[d] = H.days[d];
  H.days = D;
  if (got) { fs.writeFileSync(file + '.tmp', '{"v":1,"syms":' + JSON.stringify(SYMS) + ',"days":{\n' + Object.entries(D).map(([d, r]) => JSON.stringify(d) + ':' + JSON.stringify(r)).join(',\n') + '\n}}\n'); fs.renameSync(file + '.tmp', file); }
  const out = []; for (const d of Object.keys(D).slice(-days)) { const c = calc(H, d); if (c != null) out.push([Date.parse(d), c]); }
  return { days: out, got, miss, err };
}
module.exports = { SYMS, calc, lastRatio, update, unzip };
if (require.main === module) update(process.argv[2] || require('path').join(__dirname, '..', 'data', 'crowd-hist.json')).then(r => console.log(JSON.stringify(r))).catch(e => { console.error(e.message); process.exit(1); });
