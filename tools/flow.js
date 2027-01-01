// من يقود الحركة، السبوت أو العقود؟ صافي شراء السبوت ناقص صافي شراء العقود الدائمة على Binance آخر 7 أيام (وسيط 26 عملة)، مقارنة بآخر 30 يوماً (Z).
// موجب = مشترو السبوت (أموال حقيقية) يقودون، سالب = المضاربون بالعقود يقودون. يستخدمه توقع 3 و7 أيام في الموقع فقط، ولا يدخل في شروط الصفقات.
// قراءة فقط من أرشيف Binance الرسمي المجاني وشموع السبوت العامة، بلا مفتاح ولا مكتبات ولا أي تداول عقود. ملف يوم D ينزل غالباً بين 08:00 و13:00 UTC من يوم D+1.
// node tools/flow.js [ملف_التاريخ.json]     والاستعمال العادي من tools/core.js مرة كل ساعة (ينزّل الناقص فقط)
// ملف التاريخ: {"v":1,"syms":[...],"days":{"YYYY-MM-DD":[لكل عملة [حجم السبوت، شراء السبوت، حجم العقود، شراء العقود] بآلاف الدولارات، null = لم ينزل بعد (يعاد)، false = غير موجود]}}
const fs = require('fs'), { SYMS, unzip } = require('./crowd.js');
const ARC = 'https://s3-ap-northeast-1.amazonaws.com/data.binance.vision/data/futures/um/daily/klines/', API = 'https://data-api.binance.vision/api/v3/klines';
const DAY = 864e5, WEEK = 7, MIN_WEEK = 6, WIN = 30, MIN_DAYS = 21, MIN_COINS = 13, KEEP = 45, iso = t => new Date(t).toISOString().slice(0, 10), ok = v => Array.isArray(v) && v[0] > 0 && v[2] > 0;
const median = a => { a.sort((x, y) => x - y); const n = a.length, m = n >> 1; return n % 2 ? a[m] : (a[m - 1] + a[m]) / 2; };
// وسيط العملات لفرق صافي الشراء (سبوت ناقص عقود) على آخر 7 أيام. null = أقل من 13 عملة
function week(H, t) {
  const d = [];
  H.syms.forEach((_, i) => { const s = [0, 0, 0, 0]; let n = 0; for (let k = 0; k < WEEK; k++) { const r = H.days[iso(t - k * DAY)], v = r && r[i]; if (ok(v)) { v.forEach((x, j) => s[j] += x); n++; } } if (n >= MIN_WEEK) d.push((2 * s[1] / s[0] - 1) - (2 * s[3] / s[2] - 1)); });
  return d.length < MIN_COINS ? null : median(d);
}
// Z: قيمة اليوم ناقص متوسط آخر 30 يوماً على انحرافها. null = اليوم نفسه ناقص أو التاريخ أقصر من 21 يوماً
function calc(H, day) {
  const t = Date.parse(day), r = H.days[day]; if (!r || r.filter(ok).length < MIN_COINS) return null;
  const w = []; for (let k = 0; k < WIN; k++) { const v = week(H, t - k * DAY); if (v != null) w.push(v); else if (!k) return null; }
  if (w.length < MIN_DAYS) return null;
  const mu = w.reduce((a, b) => a + b, 0) / w.length, sd = Math.sqrt(w.reduce((a, b) => a + (b - mu) ** 2, 0) / w.length);
  return sd > 0 ? { z: +((w[0] - mu) / sd).toFixed(3), d: +w[0].toFixed(5) } : null;
}
async function get(u) {
  for (let a = 0; a < 3; a++) {
    try { const r = await fetch(u, { signal: AbortSignal.timeout(15000) }); if (r.status === 404 || r.status === 403) { await r.arrayBuffer(); return null; } if (!r.ok) throw Error(String(r.status)); return Buffer.from(await r.arrayBuffer()); }
    catch (e) { await new Promise(z => setTimeout(z, 300 * 2 ** a)); }
  }
  throw Error('fetch failed');
}
const k$ = x => Math.round(x / 1e3);
// ينزّل الناقص، يحفظ الملف، ويرجّع آخر الأيام: [[بداية اليوم UTC، Z، الفرق الخام], ...]
async function update(file, { now = Date.now(), conc = 24, days = 12 } = {}) {
  let H = null; try { H = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { }
  if (!H || H.v !== 1 || !H.days || !Array.isArray(H.syms)) H = { v: 1, syms: SYMS, days: {} };
  if (H.syms.join() !== SYMS.join()) { const o = H.syms; for (const d in H.days) H.days[d] = SYMS.map(s => { const i = o.indexOf(s); return i < 0 ? null : H.days[d][i]; }); H.syms = SYMS; }
  const last = Math.floor(now / DAY) * DAY - DAY, need = new Map(); let got = 0, miss = 0, err = 0;
  for (let k = KEEP; k >= 0; k--) { const d = iso(last - k * DAY), r = H.days[d] || (H.days[d] = SYMS.map(() => null)); if (k === 0 && now - last - DAY < 7.5 * 36e5) continue; SYMS.forEach((_, i) => { if (r[i] === null) need.set(i, [...(need.get(i) || []), [d, k]]); }); }
  const fut = {}, jobs = []; for (const [i, L] of need) for (const [d, k] of L) jobs.push([i, d, k]);
  const one = async ([i, d, k]) => {
    try {
      const s = SYMS[i], b = await get(`${ARC}${s}USDT/1d/${s}USDT-1d-${d}.zip`);
      if (!b) { miss++; if (k >= 3) H.days[d][i] = false; return; }
      const L = unzip(b).trim().split('\n'), h = L[0].split(',').map(x => x.trim()), r = L[L.length - 1].split(','), c = (n, j) => { const q = h.indexOf(n); return +r[q < 0 ? j : q]; };
      fut[d + i] = [c('quote_volume', 7), c('taker_buy_quote_volume', 10)];
    } catch (e) { err++; }
  };
  const pool = async (L, f) => { let q = 0; await Promise.all(Array.from({ length: Math.min(conc, L.length) }, async () => { while (q < L.length) await f(L[q++]); })); };
  await pool(jobs, one);
  // السبوت: طلب واحد لكل عملة عندها أيام جديدة
  await pool([...need.keys()].filter(i => need.get(i).some(([d]) => fut[d + i])), async i => {
    try {
      const b = await get(`${API}?symbol=${SYMS[i]}USDT&interval=1d&limit=${KEEP + 2}`), m = new Map(b ? JSON.parse(b.toString()).filter(x => x[6] < now).map(x => [iso(x[0]), x]) : []);
      for (const [d, k] of need.get(i)) { const f = fut[d + i], x = m.get(d); if (!f) continue; if (x && +x[7] > 0 && f[0] > 0) { H.days[d][i] = [k$(+x[7]), k$(+x[10]), k$(f[0]), k$(f[1])]; got++; } else if (k >= 3) H.days[d][i] = false; }
    } catch (e) { err++; }
  });
  const D = {}; for (const d of Object.keys(H.days).sort()) if (H.days[d].some(ok) && Date.parse(d) >= last - KEEP * DAY) D[d] = H.days[d];
  H.days = D;
  if (got) { fs.writeFileSync(file + '.tmp', '{"v":1,"syms":' + JSON.stringify(SYMS) + ',"days":{\n' + Object.entries(D).map(([d, r]) => JSON.stringify(d) + ':' + JSON.stringify(r)).join(',\n') + '\n}}\n'); fs.renameSync(file + '.tmp', file); }
  const out = []; for (const d of Object.keys(D).slice(-days)) { const c = calc(H, d); if (c) out.push([Date.parse(d), c.z, c.d]); }
  return { days: out, got, miss, err };
}
module.exports = { calc, week, update };
if (require.main === module) update(process.argv[2] || require('path').join(__dirname, '..', 'data', 'flow-hist.json')).then(r => console.log(JSON.stringify(r))).catch(e => { console.error(e.message); process.exit(1); });
