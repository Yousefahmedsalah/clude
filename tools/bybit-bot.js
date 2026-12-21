// بوت التداول التلقائي الفوري (Bybit v5 Spot فقط — بدون رافعة وبدون صلاحية سحب)
// يستخدم نفس المحرك الكمي (28 عملة شرعية · إغلاق شموع 4 ساعات · 4 عملات × 25% = 100% من الميزانية)
// المتغيرات البيئية:
//   BYBIT_API_KEY, BYBIT_API_SECRET  (من GitHub Secrets فقط — لا تكتبها في الكود أبداً)
//   BYBIT_MODE=live|demo             (افتراضي: live)
//   BYBIT_LIVE=true|false            (افتراضي: false = محاكاة آمنة DRY_RUN بدون تنفيذ حقيقي)
//   MAX_BUDGET_USD=500               (سقف الميزانية المستخدمة بالدولار؛ 0 = كامل رصيد USDT المتاح)
//   MAX_POS=4                        (عدد الصفقات المفتوحة الأقصى؛ 4 = 25% لكل صفقة)
//   MAX_DD_PCT=15                    (Kill Switch: يوقف الشراء الجديد عند تراجع الرصيد بهذه النسبة)

const fs = require('fs'), path = require('path'), crypto = require('crypto');
const ROOT = path.join(__dirname, '..');
const STATE_FILE = process.env.BYBIT_STATE_FILE || path.join(process.cwd(), '.bybit-state.json');

const API_KEY = (process.env.BYBIT_API_KEY || '').trim();
const API_SECRET = (process.env.BYBIT_API_SECRET || '').trim();
const MODE = (process.env.BYBIT_MODE || 'live').toLowerCase();
const LIVE = String(process.env.BYBIT_LIVE || 'false').toLowerCase() === 'true';
const BASE_URL = MODE === 'demo' ? 'https://api-demo.bybit.com' : 'https://api.bybit.com';

const MAX_BUDGET = Math.max(0, Number(process.env.MAX_BUDGET_USD ?? 500) || 0);
const MAX_POS = Math.min(10, Math.max(1, Number(process.env.MAX_POS || 4) || 4));
const MAX_DD_PCT = Math.min(50, Math.max(3, Number(process.env.MAX_DD_PCT || 15) || 15));
const STOP_ATR = 2.8, TP_ATR = 2.6, HOLD_H = 60, COOLDOWN_H = 8, ALPHA_MIN = 0.010;

const COINS = [
  'BTC','ETH','SOL','XRP','NEAR','ADA','LINK','DOT','LTC','XLM','ATOM','BCH','UNI','AVAX',
  'ALGO','HBAR','GRT','SUI','APT','ARB','OP','RENDER','FET','ICP','FIL','VET','STX','SEI'
];

// ---------- أدوات الدقة الرياضية ----------
function decimalsOf(stepStr) {
  const s = String(stepStr || '0.0001').replace(/0+$/, '');
  const i = s.indexOf('.');
  return i === -1 ? 0 : s.length - i - 1;
}
function floorStep(val, stepStr) {
  const step = Number(stepStr);
  if (!(step > 0) || !isFinite(val)) return '0';
  const d = decimalsOf(stepStr);
  const f = Math.floor((val + 1e-12) / step) * step;
  return f.toFixed(d);
}
function roundStep(val, stepStr) {
  const step = Number(stepStr);
  if (!(step > 0) || !isFinite(val)) return '0';
  const d = decimalsOf(stepStr);
  const r = Math.round(val / step) * step;
  return r.toFixed(d);
}

// ---------- عميل Bybit v5 API ----------
let bybitTimeOffset = null;
async function syncBybitTime() {
  try {
    const t0 = Date.now();
    const r = await fetch(BASE_URL + '/v5/market/time');
    const j = await r.json();
    const srvMs = j?.result?.timeNano ? Math.floor(Number(j.result.timeNano) / 1e6)
      : (j?.time ? Number(j.time) : Number(j?.result?.timeSecond || 0) * 1000);
    if (srvMs > 1e12) bybitTimeOffset = srvMs - Math.floor((t0 + Date.now()) / 2);
  } catch (e) { bybitTimeOffset = 0; }
}
async function bybitReq(method, endpoint, params = {}, auth = false) {
  const recvWindow = '20000';
  let url = BASE_URL + endpoint;
  let body = '';
  let signPayload = '';
  if (method === 'GET') {
    const qs = new URLSearchParams(params).toString();
    if (qs) url += '?' + qs;
    signPayload = qs;
  } else {
    body = JSON.stringify(params);
    signPayload = body;
  }
  const headers = { 'Content-Type': 'application/json' };
  if (auth) {
    if (!API_KEY || !API_SECRET) throw new Error('Missing BYBIT_API_KEY or BYBIT_API_SECRET');
    if (bybitTimeOffset === null) await syncBybitTime();
    const ts = String(Date.now() + (bybitTimeOffset || 0));
    const sign = crypto.createHmac('sha256', API_SECRET).update(ts + API_KEY + recvWindow + signPayload).digest('hex');
    headers['X-BAPI-API-KEY'] = API_KEY;
    headers['X-BAPI-TIMESTAMP'] = ts;
    headers['X-BAPI-RECV-WINDOW'] = recvWindow;
    headers['X-BAPI-SIGN'] = sign;
  }
  const res = await fetch(url, { method, headers, body: method === 'POST' ? body : undefined });
  const j = await res.json();
  if (!res.ok || j.retCode !== 0) {
    throw new Error(`Bybit ${endpoint} failed (${res.status}): ${j.retCode} ${j.retMsg || JSON.stringify(j)}`);
  }
  return j.result;
}

async function getSpotInstruments() {
  const r = await bybitReq('GET', '/v5/market/instruments-info', { category: 'spot' }, false);
  const map = {};
  for (const x of (r.list || [])) {
    if (x.quoteCoin === 'USDT' && x.status === 'Trading') {
      map[x.baseCoin] = {
        symbol: x.symbol,
        basePrecision: x.lotSizeFilter?.basePrecision || '0.0001',
        quotePrecision: x.lotSizeFilter?.quotePrecision || '0.01',
        minOrderQty: Number(x.lotSizeFilter?.minOrderQty || 0),
        minOrderAmt: Number(x.lotSizeFilter?.minOrderAmt || 5),
        tickSize: x.priceFilter?.tickSize || '0.0001'
      };
    }
  }
  return map;
}

async function getSpotTickers() {
  const r = await bybitReq('GET', '/v5/market/tickers', { category: 'spot' }, false);
  const map = {};
  for (const x of (r.list || [])) map[x.symbol] = Number(x.lastPrice);
  return map;
}

async function getWallet() {
  const r = await bybitReq('GET', '/v5/account/wallet-balance', { accountType: 'UNIFIED' }, true);
  const acct = (r.list || [])[0] || {};
  const coins = {};
  for (const c of (acct.coin || [])) {
    const bal = Number(c.walletBalance || 0);
    const locked = Number(c.locked || 0);
    coins[c.coin] = { total: bal, free: Math.max(0, bal - locked), usdValue: Number(c.usdValue || 0) };
  }
  return {
    totalEquity: Number(acct.totalEquity || 0),
    usdtFree: coins.USDT ? coins.USDT.free : 0,
    usdtTotal: coins.USDT ? coins.USDT.total : 0,
    coins
  };
}

// ---------- المؤشرات والمحرك الكمي (مطابق تماماً لـ agents.js) ----------
function smaArr(a, p) {
  const o = new Array(a.length).fill(NaN); let s = 0;
  for (let i = 0; i < a.length; i++) { s += a[i]; if (i >= p) s -= a[i - p]; if (i >= p - 1) o[i] = s / p; }
  return o;
}
function emaArr(a, p) {
  const o = new Array(a.length).fill(NaN), k = 2 / (p + 1);
  if (a.length < p) return o;
  let s = 0; for (let i = 0; i < p; i++) s += a[i];
  o[p - 1] = s / p;
  for (let i = p; i < a.length; i++) o[i] = a[i] * k + o[i - 1] * (1 - k);
  return o;
}
function rsiArr(c, p = 14) {
  const o = new Array(c.length).fill(NaN);
  if (c.length <= p) return o;
  let g = 0, l = 0;
  for (let i = 1; i <= p; i++) { const d = c[i] - c[i - 1]; if (d > 0) g += d; else l -= d; }
  g /= p; l /= p; o[p] = l === 0 ? 100 : 100 - 100 / (1 + g / l);
  for (let i = p + 1; i < c.length; i++) {
    const d = c[i] - c[i - 1];
    g = (g * (p - 1) + (d > 0 ? d : 0)) / p;
    l = (l * (p - 1) + (d < 0 ? -d : 0)) / p;
    o[i] = l === 0 ? 100 : 100 - 100 / (1 + g / l);
  }
  return o;
}
function atrArr(C, p = 14) {
  const n = C.length, tr = new Array(n).fill(0), o = new Array(n).fill(NaN);
  if (!n) return o;
  tr[0] = C[0].h - C[0].l;
  for (let i = 1; i < n; i++) tr[i] = Math.max(C[i].h - C[i].l, Math.abs(C[i].h - C[i - 1].c), Math.abs(C[i].l - C[i - 1].c));
  if (n < p) return o;
  let s = 0; for (let i = 0; i < p; i++) s += tr[i];
  o[p - 1] = s / p;
  for (let i = p; i < n; i++) o[i] = (o[i - 1] * (p - 1) + tr[i]) / p;
  return o;
}

async function fetchKlines1h(sym) {
  // أولاً: Binance public vision (يشمل Taker-Buy Volume لتسارع الشراء الفوري)
  try {
    const r = await fetch(`https://data-api.binance.vision/api/v3/klines?symbol=${sym}USDT&interval=1h&limit=1000`);
    if (r.ok) {
      const j = await r.json();
      if (Array.isArray(j) && j.length >= 520) return j.slice(0, -1).map(x => [x[0], +x[1], +x[2], +x[3], +x[4], +x[5], +x[9]]);
    }
  } catch (e) { }
  // احتياطي: Bybit public spot kline
  try {
    const r = await bybitReq('GET', '/v5/market/kline', { category: 'spot', symbol: `${sym}USDT`, interval: '60', limit: '1000' }, false);
    const list = (r.list || []).slice(1).reverse(); // حذف الشمعة المفتوحة وعكس الترتيب
    if (list.length >= 520) return list.map(x => [+x[0], +x[1], +x[2], +x[3], +x[4], +x[5], null]);
  } catch (e) { }
  return null;
}

function prep(H) {
  const P = {};
  for (const s of COINS) {
    const K = H[s]; if (!K || K.length < 520) continue;
    const B = []; let cur = null;
    for (const k of K) {
      const b = Math.floor(k[0] / 144e5) * 144e5;
      if (!cur || cur.t !== b) {
        if (cur && cur.n === 4) B.push(cur);
        cur = { t: b, o: k[1], h: k[2], l: k[3], c: k[4], v: k[5], tb: k[6] != null ? k[6] : null, n: 1 };
      } else {
        if (k[2] > cur.h) cur.h = k[2];
        if (k[3] < cur.l) cur.l = k[3];
        cur.c = k[4]; cur.v += k[5];
        if (cur.tb != null && k[6] != null) cur.tb += k[6]; else cur.tb = null;
        cur.n++;
      }
    }
    if (cur && cur.n === 4) B.push(cur);
    if (B.length < 130) continue;
    const n = B.length, c = B.map(x => x.c), v = B.map(x => x.v);
    const hasTB = B.slice(-24).every(x => x.tb != null && x.v > 0);
    const lr = new Array(n).fill(0), gk = new Array(n).fill(0), tbr = new Array(n).fill(0.5);
    for (let i = 0; i < n; i++) {
      if (i > 0) lr[i] = Math.log(c[i] / c[i - 1]);
      const hl = Math.log(Math.max(B[i].h, 1e-12) / Math.max(B[i].l, 1e-12));
      const co = Math.log(Math.max(B[i].c, 1e-12) / Math.max(B[i].o, 1e-12));
      gk[i] = Math.max(0, 0.5 * hl * hl - (2 * Math.LN2 - 1) * co * co);
      if (hasTB && B[i].v > 0 && B[i].tb != null) tbr[i] = B[i].tb / B[i].v;
    }
    P[s] = {
      K, B, bMap: new Map(B.map((x, i) => [x.t, i])),
      c, v, lr, hasTB, tbr, tbr12: smaArr(tbr, 12),
      e50: emaArr(c, 50), vma20: smaArr(v, 20), rsi14: rsiArr(c, 14), atr14: atrArr(B, 14),
      gk6: smaArr(gk, 6), gk30: smaArr(gk, 30)
    };
  }
  return P;
}

function snapshot4h(P, b4) {
  let n = 0, r6 = 0, r12 = 0, r18 = 0, gk6 = 0, gk30 = 0, abv50 = 0, vrSum = 0;
  const bi = {};
  for (const s in P) {
    const A = P[s], i = A.bMap.get(b4);
    if (i == null || i < 120 || !isFinite(A.gk30[i]) || !isFinite(A.e50[i])) continue;
    bi[s] = i;
    const ci = A.c[i];
    n++; r6 += ci / A.c[i - 6] - 1; r12 += ci / A.c[i - 12] - 1; r18 += ci / A.c[i - 18] - 1;
    gk6 += A.gk6[i]; gk30 += A.gk30[i]; if (ci > A.e50[i]) abv50++;
    let v1 = 0, v4 = 0;
    for (let j = i - 23; j <= i; j++) v1 += A.lr[j] ** 2;
    for (let j = i - 20; j <= i; j++) v4 += (A.lr[j] + A.lr[j - 1] + A.lr[j - 2] + A.lr[j - 3]) ** 2;
    vrSum += (v4 / 21) / (4 * (v1 / 24) || 1e-9);
  }
  if (n < 8) return null;
  const m = { n, r6: r6 / n, r12: r12 / n, r18: r18 / n, vt: Math.sqrt((gk6 / n) / ((gk30 / n) || 1e-9)), b50: abv50 / n, vr: vrSum / n };
  const Q = {}, residList = [];
  for (const s in bi) {
    const A = P[s], i = bi[s], b = A.B[i], bp = A.B[i - 1], c4 = b.c, atr4 = A.atr14[i] || (c4 * 0.02);
    const bullBar = c4 > b.o, bos = c4 > bp.h ? 1 : 0;
    const cr6 = c4 / A.c[i - 6] - 1, cr12 = c4 / A.c[i - 12] - 1, cr18 = c4 / A.c[i - 18] - 1;
    const idioDump = (cr18 - m.r18) < -0.07 && m.r18 > -0.02;
    const relVol = Math.log((b.v / (A.vma20[i] || 1)) + 0.1);
    const resid24 = cr6 - m.r6, resid72 = cr18 - m.r18;
    const flowAccel = A.hasTB && isFinite(A.tbr12[i]) ? (A.tbr[i] - A.tbr12[i]) : 0;
    let alpha = -0.005 + 0.021 * (m.vt - 1) - 0.026 * m.r18 + 0.003 * relVol + 0.012 * resid24 + 0.003 * bos + 0.008 * flowAccel;
    const flushSetup = !!(bos && m.r12 < -0.025 && (cr12 < -0.085 || cr18 < -0.105));
    if (flushSetup) alpha += 0.010;
    const vrLeader = !!(m.vr > 1.08 && m.b50 >= 0.55 && resid24 > 0.02 && bos && A.rsi14[i] >= 50 && A.rsi14[i] <= 68 && (!A.hasTB || flowAccel >= 0.005));
    if (vrLeader) alpha += 0.009;
    Q[s] = { s, c4, atr4, bullBar, bos, r6: cr6, r12: cr12, r18: cr18, idioDump, relVol, resid24, resid72, flowAccel, hasTB: A.hasTB, rsi: A.rsi14[i], e50: A.e50[i], alpha, flushSetup, vrLeader, m };
    residList.push(s);
  }
  residList.sort((a, b) => Q[b].alpha - Q[a].alpha);
  const rsOrder = Object.keys(Q).sort((a, b) => Q[b].resid24 - Q[a].resid24);
  rsOrder.forEach((s, idx) => { Q[s].rsRank = idx + 1; });
  return { m, Q, order: residList };
}

const AGENTS = {
  trend: q => !q.idioDump && q.bullBar && q.bos && q.c4 > q.e50 && q.m.vr > 1.06 && q.m.b50 >= 0.45 && q.resid24 > 0.012 && q.rsi >= 48 && q.rsi <= 70 && q.alpha >= 0.009,
  meanrev: q => !q.idioDump && q.bullBar && q.bos && (q.flushSetup || (q.m.r12 < -0.020 && (q.r12 < -0.07 || q.r18 < -0.09) && q.m.vt >= 1.08)) && q.alpha >= 0.010,
  breakout: q => !q.idioDump && q.bullBar && q.bos && q.m.vt >= 1.06 && q.relVol > 0.10 && (!q.hasTB || q.flowAccel >= 0.003) && q.rsi < 73 && q.alpha >= 0.010,
  momentum: q => !q.idioDump && q.bullBar && q.bos && q.rsRank <= 4 && q.resid24 > 0.018 && q.resid72 > 0.020 && q.rsi < 72 && q.alpha >= 0.0095,
  bold: q => !q.idioDump && q.bullBar && q.bos && q.alpha >= 0.0115 && q.rsi < 74
};
const SUPPORT = {
  trend: q => q.c4 > q.e50 && q.m.vr >= 1.02,
  meanrev: q => q.m.vt >= 1.12 || q.m.r18 < -0.03,
  breakout: q => q.bos > 0 && (!q.hasTB || q.flowAccel >= 0),
  momentum: q => q.resid24 > 0.005,
  bold: q => q.alpha >= 0.0115 && q.bos > 0
};

function loadState() {
  if (fs.existsSync(STATE_FILE)) {
    try { return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')); } catch (e) { }
  }
  return { pos: {}, cool: {}, trades: [], last4h: 0, peakEq: 0, killed: false, upd: 0 };
}
function saveState(st) {
  st.upd = Date.now();
  fs.writeFileSync(STATE_FILE, JSON.stringify(st, null, 2));
}

async function placeSpotBuy(inst, quoteAmt, stopPx, tpPx) {
  const qtyStr = floorStep(quoteAmt, inst.quotePrecision);
  if (Number(qtyStr) < inst.minOrderAmt) {
    console.log(`[SKIP] ${inst.symbol}: amount $${qtyStr} < minOrderAmt $${inst.minOrderAmt}`);
    return null;
  }
  const tpStr = roundStep(tpPx, inst.tickSize);
  const slStr = roundStep(stopPx, inst.tickSize);
  if (!LIVE) {
    console.log(`[DRY_RUN BUY] ${inst.symbol} $${qtyStr} | SL=${slStr} | TP=${tpStr}`);
    return { orderId: 'dry-' + Date.now(), dry: true };
  }
  // محاولة الشراء مع إرفاق وقف الخسارة والهدف مباشرة داخل Bybit
  try {
    return await bybitReq('POST', '/v5/order/create', {
      category: 'spot',
      symbol: inst.symbol,
      side: 'Buy',
      orderType: 'Market',
      marketUnit: 'quoteCoin',
      qty: qtyStr,
      takeProfit: tpStr,
      stopLoss: slStr,
      tpOrderType: 'Market',
      slOrderType: 'Market'
    }, true);
  } catch (e) {
    console.warn(`[WARN] ${inst.symbol} inline TP/SL rejected (${e.message}), retrying plain Spot Market Buy...`);
    return await bybitReq('POST', '/v5/order/create', {
      category: 'spot',
      symbol: inst.symbol,
      side: 'Buy',
      orderType: 'Market',
      marketUnit: 'quoteCoin',
      qty: qtyStr
    }, true);
  }
}

async function placeSpotSell(inst, baseQty, why) {
  const qtyStr = floorStep(baseQty, inst.basePrecision);
  if (Number(qtyStr) < inst.minOrderQty) {
    console.log(`[SKIP SELL] ${inst.symbol}: qty ${qtyStr} < minOrderQty ${inst.minOrderQty}`);
    return null;
  }
  if (!LIVE) {
    console.log(`[DRY_RUN SELL] ${inst.symbol} qty=${qtyStr} (${why})`);
    return { orderId: 'dry-sell-' + Date.now(), dry: true };
  }
  try {
    await bybitReq('POST', '/v5/order/cancel-all', { category: 'spot', symbol: inst.symbol }, true);
  } catch (e) { }
  return await bybitReq('POST', '/v5/order/create', {
    category: 'spot',
    symbol: inst.symbol,
    side: 'Sell',
    orderType: 'Market',
    marketUnit: 'baseCoin',
    qty: qtyStr
  }, true);
}

// حارس تكدس الرافعة (نفس الحارس في الموقع من data/intel.json المحدّث كل ساعة)
async function fetchIntel() {
  const urls = [
    process.env.INTEL_URL || 'https://yousefahmedsalah.github.io/clude/data/intel.json'
  ];
  for (const u of urls) {
    try {
      const r = await fetch(`${u}?${Date.now()}`);
      if (r.ok) {
        const j = await r.json();
        if (j && j.ts && Date.now() - j.ts <= 8 * 36e5 && j.coins) return j;
      }
    } catch (e) { }
  }
  try {
    const fp = path.join(ROOT, 'data', 'intel.json');
    if (fs.existsSync(fp)) {
      const j = JSON.parse(fs.readFileSync(fp, 'utf8'));
      if (j && j.ts && Date.now() - j.ts <= 8 * 36e5 && j.coins) return j;
    }
  } catch (e) { }
  return null;
}

(async () => {
  console.log(`=== Bybit Quant Spot Bot | mode=${MODE} | LIVE=${LIVE} | maxBudget=$${MAX_BUDGET || 'ALL'} | maxPos=${MAX_POS} ===`);
  const st = loadState();

  // 1) جلب قواعد العملات والأسعار اللحظية من Bybit + حارس تكدس العقود العامة
  const [instMap, tickers, intel] = await Promise.all([getSpotInstruments(), getSpotTickers(), fetchIntel()]);
  console.log(`Loaded ${Object.keys(instMap).length} Bybit USDT spot instruments | intel guard: ${intel ? 'ACTIVE' : 'offline'}`);

  // 2) جلب بيانات الشموع (28 عملة)
  const H = {};
  for (let i = 0; i < COINS.length; i += 7) {
    const batch = COINS.slice(i, i + 7);
    const res = await Promise.all(batch.map(fetchKlines1h));
    batch.forEach((s, idx) => { if (res[idx]) H[s] = res[idx]; });
  }
  const P = prep(H);
  if (!P.BTC) throw new Error('No BTC market data available');
  const latest4h = P.BTC.B[P.BTC.B.length - 1].t;
  const snap = snapshot4h(P, latest4h);
  if (!snap) throw new Error('Could not build 4h quant snapshot');
  console.log(`Latest closed 4h bar: ${new Date(latest4h).toISOString()} | regime vt=${snap.m.vt.toFixed(2)}x vr=${snap.m.vr.toFixed(2)} r72=${(snap.m.r18 * 100).toFixed(1)}%`);

  // 3) قراءة رصيد المحفظة من Bybit (إذا كانت المفاتيح موجودة)
  let wallet = null;
  if (API_KEY && API_SECRET) {
    wallet = await getWallet();
    console.log(`Bybit Wallet | totalEquity=$${wallet.totalEquity.toFixed(2)} | freeUSDT=$${wallet.usdtFree.toFixed(2)}`);
  } else {
    if (LIVE) throw new Error('LIVE=true requires BYBIT_API_KEY and BYBIT_API_SECRET');
    console.log('[DRY_RUN] No API keys set — simulating with virtual $500 wallet.');
    wallet = { totalEquity: MAX_BUDGET || 500, usdtFree: MAX_BUDGET || 500, usdtTotal: MAX_BUDGET || 500, coins: {} };
  }

  // 4) Kill Switch (حماية من التراجع الحاد)
  const effectiveEq = MAX_BUDGET > 0 ? Math.min(wallet.totalEquity, MAX_BUDGET) : wallet.totalEquity;
  if (effectiveEq > st.peakEq) st.peakEq = effectiveEq;
  const ddPct = st.peakEq > 0 ? (1 - effectiveEq / st.peakEq) * 100 : 0;
  st.killed = ddPct >= MAX_DD_PCT;
  if (st.killed) console.warn(`[KILL SWITCH] Drawdown ${ddPct.toFixed(1)}% >= ${MAX_DD_PCT}% — pausing new buys!`);

  // 5) إدارة المراكز المفتوحة (فحص كل ساعة: تسوية + وقف متحرك + وقف زمني 60س)
  const now = Date.now();
  for (const sym of Object.keys(st.pos)) {
    const p = st.pos[sym], inst = instMap[sym];
    const livePx = inst ? tickers[inst.symbol] : null;
    if (!inst || !(livePx > 0)) continue;

    // إذا أُغلقت الصفقة مسبقاً داخل Bybit عبر TP/SL المدمج
    if (LIVE && API_KEY) {
      const held = wallet.coins[sym]?.total || 0;
      if (held < inst.minOrderQty) {
        const pct = ((livePx / p.e - 1) * 100);
        console.log(`[RECONCILED CLOSED] ${sym} (closed on exchange TP/SL) ~${pct.toFixed(2)}%`);
        st.trades.push({ s: sym, t0: p.t0, t1: now, e: p.e, x: livePx, pct: +pct.toFixed(2), why: 'أُغلقت على المنصة (TP/SL)' });
        st.cool[sym] = now;
        delete st.pos[sym];
        continue;
      }
    }

    // تحديث الوقف المتحرك بعد +2.0×ATR
    if (livePx > p.hi) p.hi = livePx;
    if (p.hi >= p.e + 2.0 * p.atr) {
      p.stop = Math.max(p.stop, p.hi - 1.4 * p.atr);
    }

    // فحص شروط الخروج
    let exitWhy = null;
    if (livePx <= p.stop) exitWhy = p.stop > p.e ? 'وقف ربحي متحرك' : 'وقف خسارة';
    else if (livePx >= p.tp) exitWhy = 'الهدف';
    else if ((now - p.t0) / 36e5 >= HOLD_H) exitWhy = 'وقف زمني 60س';

    if (exitWhy) {
      const qtyToSell = (LIVE && API_KEY) ? (wallet.coins[sym]?.total || p.qty) : p.qty;
      await placeSpotSell(inst, qtyToSell, exitWhy);
      const pct = ((livePx / p.e - 1) * 100);
      st.trades.push({ s: sym, t0: p.t0, t1: now, e: p.e, x: livePx, pct: +pct.toFixed(2), why: exitWhy });
      st.cool[sym] = now;
      delete st.pos[sym];
    }
  }

  // 6) فحص فرص الشراء الجديدة (فقط عند إغلاق شمعة 4 ساعات جديدة)
  const isNew4h = latest4h > st.last4h;
  const candidates = [];
  for (const s of snap.order) {
    const q = snap.Q[s];
    if (!q || !q.bullBar || q.idioDump || q.rsi >= 75 || q.alpha < ALPHA_MIN) continue;
    const ic = intel && intel.coins ? intel.coins[s] : null;
    if (ic && ic.deriv && ic.deriv.s != null && ic.deriv.s <= -35) {
      console.log(`[SKIP TRAP] ${s}: leverage trap detected on OKX derivatives (s=${ic.deriv.s})`);
      continue;
    }
    const full = Object.keys(AGENTS).filter(k => AGENTS[k](q));
    const by = full.concat(Object.keys(AGENTS).filter(k => !full.includes(k) && SUPPORT[k](q)));
    if (by.length < 2 && q.alpha < 0.0115) continue;
    candidates.push({ s, q, by });
  }
  console.log(`Qualifying 4h signals (${candidates.length}):`, candidates.slice(0, 6).map(x => `${x.s}(+${(x.q.alpha * 100).toFixed(2)}%)`).join(', ') || 'none');

  if (isNew4h && !st.killed) {
    let freeUsdt = wallet.usdtFree;
    const budgetBase = MAX_BUDGET > 0 ? Math.min(wallet.totalEquity, MAX_BUDGET) : wallet.totalEquity;
    const slotUsd = budgetBase / MAX_POS;

    for (const { s, q, by } of candidates) {
      if (Object.keys(st.pos).length >= MAX_POS) break;
      if (st.pos[s]) continue;
      if (st.cool[s] && now - st.cool[s] < COOLDOWN_H * 36e5) continue;
      const inst = instMap[s];
      if (!inst) { console.log(`[SKIP] ${s} not listed on Bybit Spot USDT`); continue; }
      const livePx = tickers[inst.symbol];
      if (!(livePx > 0)) continue;
      // حماية من مطاردة السعر إذا تحرك >2.5% عن إغلاق شمعة 4س
      if (Math.abs(livePx / q.c4 - 1) > 0.025) {
        console.log(`[SKIP DRIFT] ${s} livePx=${livePx} vs c4=${q.c4}`);
        continue;
      }
      const stop = livePx - q.atr4 * STOP_ATR;
      const tp = livePx + q.atr4 * TP_ATR;
      if ((livePx - stop) / livePx < 0.006) continue;

      const spend = Math.min(freeUsdt * 0.995, slotUsd);
      if (spend < Math.max(15, inst.minOrderAmt)) {
        console.log(`[SKIP CASH] ${s}: spend $${spend.toFixed(2)} too small (freeUSDT=$${freeUsdt.toFixed(2)})`);
        continue;
      }
      const ord = await placeSpotBuy(inst, spend, stop, tp);
      if (ord) {
        freeUsdt -= spend;
        st.pos[s] = {
          e: livePx, qty: spend / livePx, cost: spend, t0: now, hi: livePx,
          atr: q.atr4, stop, tp, by, orderId: ord.orderId || null
        };
      }
    }
    st.last4h = latest4h;
  } else if (!isNew4h) {
    console.log('Same 4h candle already evaluated — checked exits only.');
  }

  st.trades = st.trades.slice(-200);

  // 7) مزامنة المحفظة والصفقات مع الموقع عبر Secret Gist خاص (لا يراه غيرك)
  try {
    if (LIVE && API_KEY && API_SECRET) {
      try { wallet = await getWallet(); } catch (e) { }
    }
    const holds = [];
    for (const sym of Object.keys(wallet.coins || {})) {
      if (sym === 'USDT') continue;
      const c = wallet.coins[sym];
      if (!c || !(c.total > 0) || c.usdValue < 1) continue;
      const bp = st.pos[sym];
      const px = tickers[sym + 'USDT'] || (c.usdValue / c.total) || 0;
      holds.push({
        sym,
        qty: +c.total.toPrecision(8),
        avg: +(bp ? bp.e : px).toPrecision(6),
        stop: bp ? +bp.stop.toPrecision(6) : 0,
        tp: bp ? +bp.tp.toPrecision(6) : 0,
        byBot: !!bp
      });
    }
    const pfPayload = {
      v: 1,
      upd: Date.now(),
      mode: MODE,
      live: LIVE,
      totalEquity: +wallet.totalEquity.toFixed(2),
      cash: +wallet.usdtFree.toFixed(2),
      holds,
      trades: st.trades.slice(-50)
    };
    fs.writeFileSync(path.join(process.cwd(), 'bybit-portfolio.json'), JSON.stringify(pfPayload, null, 2));
    const gistToken = (process.env.GIST_TOKEN || '').trim();
    if (gistToken) {
      const gid = (process.env.GIST_ID || st.gistId || '').trim();
      const url = gid ? `https://api.github.com/gists/${gid}` : 'https://api.github.com/gists';
      const method = gid ? 'PATCH' : 'POST';
      const body = {
        description: 'Bybit Bot Private Portfolio Sync',
        public: false,
        files: { 'bybit-portfolio.json': { content: JSON.stringify(pfPayload) } }
      };
      const gr = await fetch(url, {
        method,
        headers: {
          'Authorization': `Bearer ${gistToken}`,
          'Accept': 'application/vnd.github+json',
          'Content-Type': 'application/json',
          'User-Agent': 'bybit-quant-bot'
        },
        body: JSON.stringify(body)
      });
      const gj = await gr.json();
      if (!gr.ok) throw new Error(gj.message || `HTTP ${gr.status}`);
      st.gistId = gj.id;
      if (!gid) console.log(`[GIST SYNC] Created Secret Gist! Paste this ID in your site (محفظتي -> مزامنة بوت Bybit): ${gj.id}`);
      else console.log(`[GIST SYNC] Updated Secret Gist ${gj.id} | cash=$${pfPayload.cash} | holds=${holds.length}`);
    }
  } catch (e) {
    console.warn(`[GIST SYNC WARN] ${e.message}`);
  }

  saveState(st);
  console.log(`Done | open positions: ${Object.keys(st.pos).join(', ') || 'none'} | closed trades: ${st.trades.length}`);
})();
