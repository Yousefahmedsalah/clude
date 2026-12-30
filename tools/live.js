// تنفيذ توصيات الشراء في الموقع بمال حقيقي على Binance (سبوت فقط، بدون رافعة).
// الإشارة: state/recs.json (يكتبه tools/watch.js من محرك التوصيات نفسه). الخروج: أمر OCO حقيقي (هدف 1 + وقف خسارة) + وقف زمني حسب قوة الإشارة (72 ساعة للعادية و96 للقوية).
// إشارة «هبطة» بلا هدف سعري (تُباع بعد 96 ساعة)، وأمر OCO يحتاج هدفاً، لذلك لا تُنفَّذ هنا تلقائياً.
// الافتراضي: وضع تجريبي (سجل فقط، بدون أي أمر). التفعيل: LIVE_ENABLED=1 + أسرار BINANCE_KEY / BINANCE_SECRET (صلاحية تداول فقط، بدون سحب).
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const ROOT = path.join(__dirname, '..');
const LIVE = process.env.LIVE_ENABLED === '1';
const BUDGET = +(process.env.LIVE_BUDGET || 20);
const ORDER = +(process.env.LIVE_ORDER || 6.5);
const MAXOPEN = Math.max(1, Math.min(3, Math.floor(BUDGET / ORDER)));
const KILL = BUDGET * 0.3, HOLD_H = 72, COOL_H = 12, MINCONV = +(process.env.LIVE_MINCONV || 28);
const BASE = process.env.BINANCE_BASE || 'https://api.binance.com', PUB = 'https://data-api.binance.vision';
const KEY = process.env.BINANCE_KEY || '', SEC = process.env.BINANCE_SECRET || '';
const SD = path.join(ROOT, 'state'), STATE = path.join(SD, 'live.json'), RECS = path.join(SD, 'recs.json');
const log = (...a) => console.log('[live]', ...a);
const dec = st => (String(st).split('.')[1] || '').replace(/0+$/, '').length;
const floorTo = (x, st) => (Math.floor(x / parseFloat(st) + 1e-9) * parseFloat(st)).toFixed(dec(st));

async function api(method, p, params = {}, signed = true) {
  const q = new URLSearchParams(params); if (signed) { q.set('timestamp', Date.now()); q.set('recvWindow', 10000); q.set('signature', crypto.createHmac('sha256', SEC).update(q.toString()).digest('hex')); }
  const r = await fetch(`${signed ? BASE : PUB}${p}?${q}`, { method, headers: KEY ? { 'X-MBX-APIKEY': KEY } : {} });
  const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(`${p} ${r.status} ${j.msg || ''}`); return j;
}
async function ntfy(msg) { const t = process.env.NTFY_TOPIC; if (!t) return; try { await fetch('https://ntfy.sh/' + t, { method: 'POST', body: msg, headers: { Title: 'Live trading', Priority: '4' } }); } catch (e) { } }
async function filters(sym) {
  const j = await api('GET', '/api/v3/exchangeInfo', { symbol: sym + 'USDT' }, false), f = {}; for (const x of j.symbols[0].filters) f[x.filterType] = x;
  return { tick: f.PRICE_FILTER.tickSize, step: f.LOT_SIZE.stepSize, minQty: +f.LOT_SIZE.minQty, minNot: +((f.NOTIONAL || f.MIN_NOTIONAL || {}).minNotional || 5) };
}
const free = async s => { const b = (await api('GET', '/api/v3/account')).balances.find(x => x.asset === s); return b ? +b.free : 0; };

(async () => {
  fs.mkdirSync(SD, { recursive: true });
  const L = fs.existsSync(STATE) ? JSON.parse(fs.readFileSync(STATE, 'utf8')) : { pos: {}, cool: {}, realized: 0, halted: false };
  const R = fs.existsSync(RECS) ? JSON.parse(fs.readFileSync(RECS, 'utf8')) : null;
  if (LIVE && !(KEY && SEC)) { log('LIVE_ENABLED but no keys; abort'); process.exit(1); }
  const msgs = [], now = Date.now();
  const lastPx = async s => +(await api('GET', '/api/v3/ticker/price', { symbol: s + 'USDT' }, false)).price;

  // ---- 1) متابعة المراكز المفتوحة ----
  for (const s of Object.keys(L.pos)) {
    const lp = L.pos[s];
    try {
      if (lp.dry) { if (now - lp.t > 12 * 36e5) delete L.pos[s]; continue; }
      if (lp.listId) {
        const ol = await api('GET', '/api/v3/orderList', { orderListId: lp.listId });
        if (ol.listOrderStatus === 'ALL_DONE') { // أحد طرفي الـ OCO نُفّذ
          let got = 0, kind = '';
          for (const o of ol.orders) { const x = await api('GET', '/api/v3/order', { symbol: s + 'USDT', orderId: o.orderId }); if (x.status === 'FILLED') { got = +x.cummulativeQuoteQty * 0.999; kind = x.type.startsWith('STOP') ? 'وقف الخسارة' : 'الهدف'; } }
          L.realized += got - lp.cost; L.cool[s] = now; delete L.pos[s]; msgs.push(`${s}: نُفّذ ${kind || 'الخروج'}`); continue;
        }
      }
      const holdH = lp.h || HOLD_H;
      if (now - lp.t > holdH * 36e5) { // وقف زمني
        if (lp.listId) await api('DELETE', '/api/v3/orderList', { symbol: s + 'USDT', orderListId: lp.listId });
        const f = await filters(s), q = floorTo(Math.min(await free(s), lp.qty), f.step);
        if (+q >= f.minQty) { const o = await api('POST', '/api/v3/order', { symbol: s + 'USDT', side: 'SELL', type: 'MARKET', quantity: q }); L.realized += +o.cummulativeQuoteQty * 0.999 - lp.cost; }
        L.cool[s] = now; delete L.pos[s]; msgs.push(`${s}: وقف زمني (${holdH} ساعة) وتم البيع`);
      }
    } catch (e) { log('monitor error', s, e.message); }
  }

  // ---- 2) فتح صفقات من توصيات الموقع ----
  if (L.realized <= -KILL && !L.halted) { L.halted = true; msgs.push('⛔ توقف الدخول الجديد: الخسارة المحققة تجاوزت الحد'); }
  const fresh = R && now - R.ts < 40 * 6e4;
  if (!fresh) log('recs missing/stale; no new entries');
  else for (const b of R.buys) {
    const s = b.sym;
    if (L.halted || L.pos[s] || Object.keys(L.pos).length >= MAXOPEN) continue;
    if (Object.values(L.pos).reduce((a, x) => a + x.cost, 0) + ORDER > BUDGET) continue;
    if (L.cool[s] && now - L.cool[s] < COOL_H * 36e5) continue;
    if (b.conv < MINCONV) continue;
    if (!(b.t1 > 0)) { log('timed exit without a target: not automated', s); continue; }
    try {
      const cur = await lastPx(s); if (cur > b.c * 1.01 || cur <= b.stop) { log('price moved', s); continue; }
      const stopPct = ((1 - b.stop / cur) * 100).toFixed(1), tpPct = ((b.t1 / cur - 1) * 100).toFixed(1);
      if (!LIVE) { L.pos[s] = { dry: true, cost: ORDER, t: now }; log(`dry: would buy ${s} for ${ORDER}$ at ${cur}, target ${b.t1.toPrecision(5)} (+${tpPct}%), stop ${b.stop.toPrecision(5)} (-${stopPct}%)`); continue; } // التفاصيل تصل أصلاً من watch.js
      const f = await filters(s); if (ORDER < f.minNot * 1.2) { log('order too small', s); continue; }
      if (await free('USDT') < ORDER) { log('insufficient USDT'); continue; }
      const o = await api('POST', '/api/v3/order', { symbol: s + 'USDT', side: 'BUY', type: 'MARKET', quoteOrderQty: ORDER.toFixed(2) });
      let qty = +o.executedQty; for (const fl of o.fills || []) if (fl.commissionAsset === s) qty -= +fl.commission;
      const lp = { qty, cost: +o.cummulativeQuoteQty, t: now, stop: b.stop, tp: b.t1, h: b.h }; L.pos[s] = lp;
      try {
        const oc = await api('POST', '/api/v3/orderList/oco', { symbol: s + 'USDT', side: 'SELL', quantity: floorTo(qty, f.step), aboveType: 'LIMIT_MAKER', abovePrice: floorTo(b.t1, f.tick), belowType: 'STOP_LOSS_LIMIT', belowStopPrice: floorTo(b.stop, f.tick), belowPrice: floorTo(b.stop * 0.995, f.tick), belowTimeInForce: 'GTC' });
        lp.listId = oc.orderListId; msgs.push(`🟢 اشتُري ${s} (قوة ${b.conv}) ومعه هدف +${tpPct}% ووقف −${stopPct}%`);
      } catch (e) { log('oco failed', e.message); msgs.push(`⚠️ اشتُري ${s} لكن تعذّر وضع الهدف/الوقف. ضعه يدوياً الآن: وقف ${b.stop.toPrecision(5)}`); }
    } catch (e) { log('open error', s, e.message); }
  }
  fs.writeFileSync(STATE, JSON.stringify(L));
  log(LIVE ? 'LIVE' : 'DRY', 'open', Object.keys(L.pos).length, 'recs', R ? R.buys.length : 'n/a', msgs.length ? msgs.join(' | ') : 'no actions');
  if (msgs.length) await ntfy(msgs.join('\n\n'));
})().catch(e => { console.error('[live] fatal', e.message); process.exit(1); });
