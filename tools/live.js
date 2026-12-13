// تنفيذ إشارات الوكلاء بمال حقيقي على Binance (سبوت فقط، شراء ثم بيع، بدون رافعة).
// الافتراضي: وضع تجريبي (يطبع ما كان سينفّذه ولا يرسل أي أمر). التفعيل بمتغير LIVE_ENABLED=1.
// المفاتيح تُقرأ فقط من BINANCE_KEY / BINANCE_SECRET (GitHub Secrets) — يجب أن تكون صلاحية تداول فقط، بدون سحب.
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const ROOT = path.join(__dirname, '..');
const LIVE = process.env.LIVE_ENABLED === '1';
const BUDGET = +(process.env.LIVE_BUDGET || 20);          // إجمالي رأس المال بالدولار
const ORDER = +(process.env.LIVE_ORDER || 6.5);            // حجم كل صفقة (أكبر من الحد الأدنى لضمان إمكانية البيع)
const MAXOPEN = Math.min(3, Math.floor(BUDGET / ORDER));   // أقصى صفقات مفتوحة معاً
const KILL = BUDGET * 0.3;                                 // توقف الدخول الجديد لو الخسارة المحققة تجاوزت 30%
const BASE = process.env.BINANCE_BASE || 'https://api.binance.com';
const KEY = process.env.BINANCE_KEY || '', SEC = process.env.BINANCE_SECRET || '';
const STATE = path.join(ROOT, 'state', 'live.json');
const log = (...a) => console.log('[live]', ...a);
const dec = st => (String(st).split('.')[1] || '').replace(/0+$/, '').length;
const floorTo = (x, st) => { const s = parseFloat(st); return (Math.floor(x / s + 1e-9) * s).toFixed(dec(st)); };

const PUB = 'https://data-api.binance.vision';
async function api(method, p, params = {}, signed = true) {
  const q = new URLSearchParams(params); if (signed) { q.set('timestamp', Date.now()); q.set('recvWindow', 10000); q.set('signature', crypto.createHmac('sha256', SEC).update(q.toString()).digest('hex')); }
  const r = await fetch(`${signed ? BASE : PUB}${p}?${q}`, { method, headers: KEY ? { 'X-MBX-APIKEY': KEY } : {} });
  const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(`${p} ${r.status} ${j.msg || ''}`); return j;
}
async function ntfy(msg) { const t = process.env.NTFY_TOPIC; if (!t) return; try { await fetch('https://ntfy.sh/' + t, { method: 'POST', body: msg, headers: { Title: 'Live agents' } }); } catch (e) { } }

async function filters(sym) {
  const j = await api('GET', '/api/v3/exchangeInfo', { symbol: sym + 'USDT' }, false), f = {}; for (const x of j.symbols[0].filters) f[x.filterType] = x;
  return { tick: f.PRICE_FILTER.tickSize, step: f.LOT_SIZE.stepSize, minQty: +f.LOT_SIZE.minQty, minNot: +((f.NOTIONAL || f.MIN_NOTIONAL || {}).minNotional || 5) };
}

(async () => {
  const A = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'agents.json'), 'utf8'));
  fs.mkdirSync(path.dirname(STATE), { recursive: true });
  const L = fs.existsSync(STATE) ? JSON.parse(fs.readFileSync(STATE, 'utf8')) : { pos: {}, realized: 0, halted: false };
  const fresh = Date.now() - A.upd < 3 * 36e5;
  if (!fresh) { log('agents state is stale; skipping'); return; }
  if (LIVE && !(KEY && SEC)) { log('LIVE_ENABLED but no keys; abort'); process.exit(1); }
  const msgs = [];
  const px = {}; for (const k in A.agents) for (const s in A.agents[k].pos) px[s] = 1;
  const lastPx = async s => +(await api('GET', '/api/v3/ticker/price', { symbol: s + 'USDT' }, false)).price;

  // ---- 1) إغلاق: الوكيل أغلق صفقته الورقية، أو أمر الوقف نُفّذ ----
  for (const id of Object.keys(L.pos)) {
    const [ag, s] = id.split(':'), lp = L.pos[id], pp = A.agents[ag] && A.agents[ag].pos[s];
    try {
      if (LIVE && lp.stopId) { const o = await api('GET', '/api/v3/order', { symbol: s + 'USDT', orderId: lp.stopId }); if (o.status === 'FILLED') { const got = +o.cummulativeQuoteQty * 0.999; L.realized += got - lp.cost; delete L.pos[id]; msgs.push(`${ag}: ضُرب وقف ${s}`); continue; } }
      if (!pp) {
        if (!LIVE) { log('DRY would sell', id); msgs.push(`🔴 ${ag}: بِع ${s} الآن (إشارة خروج) وألغِ أمر الوقف`); continue; }
        if (lp.stopId) await api('DELETE', '/api/v3/order', { symbol: s + 'USDT', orderId: lp.stopId }).catch(() => { });
        const f = await filters(s), bal = (await api('GET', '/api/v3/account')).balances.find(b => b.asset === s) || { free: 0 }, q = Math.min(+bal.free, lp.qty);
        const qs = floorTo(q, f.step);
        if (+qs < f.minQty) { log('dust, dropping', id); delete L.pos[id]; continue; }
        const o = await api('POST', '/api/v3/order', { symbol: s + 'USDT', side: 'SELL', type: 'MARKET', quantity: qs });
        const got = +o.cummulativeQuoteQty * 0.999; L.realized += got - lp.cost; delete L.pos[id]; msgs.push(`${ag}: بيع ${s}`);
      } else if (LIVE && lp.stopId && pp.stop > lp.stop * 1.005) { // رفع الوقف المتحرك
        const f = await filters(s); await api('DELETE', '/api/v3/order', { symbol: s + 'USDT', orderId: lp.stopId });
        const o = await api('POST', '/api/v3/order', { symbol: s + 'USDT', side: 'SELL', type: 'STOP_LOSS_LIMIT', timeInForce: 'GTC', quantity: floorTo(lp.qty, f.step), stopPrice: floorTo(pp.stop, f.tick), price: floorTo(pp.stop * 0.995, f.tick) });
        lp.stopId = o.orderId; lp.stop = pp.stop;
      }
    } catch (e) { log('close/adjust error', id, e.message); }
  }

  // ---- 2) فتح: صفقات الوكلاء الورقية الجديدة (آخر ساعتين فقط) ----
  const open = () => Object.keys(L.pos).length, spent = () => Object.values(L.pos).reduce((a, x) => a + x.cost, 0);
  if (L.realized <= -KILL) { if (!L.halted) { L.halted = true; msgs.push('⛔ توقف الدخول: الخسارة المحققة تجاوزت الحد'); } }
  for (const ag in A.agents) for (const s in A.agents[ag].pos) {
    const id = ag + ':' + s, pp = A.agents[ag].pos[s];
    if (L.pos[id] || L.halted || open() >= MAXOPEN || spent() + ORDER > BUDGET) continue;
    if (Object.keys(L.pos).some(k => k.split(':')[1] === s)) continue;           // عملة واحدة = صفقة واحدة
    if (A.t - pp.t0 > 2 * 36e5) continue;                                         // صفقة قديمة: لا نطارد
    try {
      const cur = await lastPx(s); if (cur > pp.e * 1.01) { log('price ran away', id); continue; }
      if (!LIVE) { log('DRY would buy', id); msgs.push(`🟢 ${ag}: اشترِ ${s} بمبلغ ${ORDER}$ تقريباً عند ${cur}\n🛑 وقف الخسارة: ${pp.stop.toPrecision(5)} (${((1 - pp.stop / cur) * 100).toFixed(1)}% تحت السعر)\n⏱ الخروج: عند إشارة الوكيل أو ضرب الوقف`); L.pos[id] = { dry: true, qty: 0, cost: ORDER, stop: pp.stop }; continue; }
      const f = await filters(s); if (ORDER < f.minNot * 1.2) { log('order too small for', s); continue; }
      const usdt = (await api('GET', '/api/v3/account')).balances.find(b => b.asset === 'USDT'); if (+usdt.free < ORDER) { log('insufficient USDT'); continue; }
      const o = await api('POST', '/api/v3/order', { symbol: s + 'USDT', side: 'BUY', type: 'MARKET', quoteOrderQty: ORDER.toFixed(2) });
      let qty = +o.executedQty; for (const fl of o.fills || []) if (fl.commissionAsset === s) qty -= +fl.commission;
      const lp = { qty, cost: +o.cummulativeQuoteQty, stop: pp.stop, t: Date.now() }; L.pos[id] = lp;
      const so = await api('POST', '/api/v3/order', { symbol: s + 'USDT', side: 'SELL', type: 'STOP_LOSS_LIMIT', timeInForce: 'GTC', quantity: floorTo(qty, f.step), stopPrice: floorTo(pp.stop, f.tick), price: floorTo(pp.stop * 0.995, f.tick) }).catch(e => { log('stop order failed', e.message); msgs.push('⚠️ تعذّر وضع وقف لـ ' + s); return null; });
      if (so) lp.stopId = so.orderId; msgs.push(`${ag}: شراء ${s}`);
    } catch (e) { log('open error', id, e.message); }
  }
  // تنظيف مراكز الوضع التجريبي
  if (!LIVE) for (const id of Object.keys(L.pos)) if (L.pos[id].dry && !(A.agents[id.split(':')[0]].pos[id.split(':')[1]])) delete L.pos[id];
  fs.writeFileSync(STATE, JSON.stringify(L));
  log(LIVE ? 'LIVE' : 'DRY', 'open', open(), msgs.length ? msgs.join(' | ') : 'no actions');
  if (msgs.length) await ntfy(msgs.join('\n'));
})().catch(e => { console.error('[live] fatal', e.message); process.exit(1); });
