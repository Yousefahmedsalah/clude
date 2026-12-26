// بوت التداول التلقائي الفوري v3.1 (Bybit v5 Spot فقط — بدون رافعة وبدون صلاحية سحب)
// يجمع:
//   1) الجزء الأساسي (50% افتراضياً): BTC وETH فوق متوسط 50 يوماً اليومي (بهامش 1%)، وإلا فكاش USDT
//   2) علاوة Coinbase المؤسسية (BTC-USD مقابل BTCUSDT)
//   3) المحرك الكمي v3.1 للصفقات السريعة مع قفل الربح المزدوج:
//      يجني 50% بأمر Limit عند +2.0×ATR ويرفع الوقف فوق الدخول (+0.3×ATR) ويبيع الـ 50% المتبقية عند +3.1×ATR أو بعد 72س
// المتغيرات البيئية:
//   BYBIT_API_KEY, BYBIT_API_SECRET  (مفاتيح Bybit بصلاحية Spot Trade فقط بدون سحب)
//   BYBIT_MODE=live|demo             (افتراضي: live)
//   BYBIT_LIVE=true|false            (افتراضي: false = محاكاة آمنة DRY_RUN بدون تنفيذ حقيقي)
//   MAX_BUDGET_USD=500               (سقف الميزانية المستخدمة بالدولار؛ 0 = كامل رصيد USDT المتاح)
//   CORE_SHARE=0.50                  (حصة الجزء الأساسي BTC/ETH؛ 0.50 = 50% أساسي + 50% صفقات سريعة؛ 0 = 100% صفقات سريعة)
//   MAX_POS=4                        (عدد الصفقات السريعة المفتوحة معاً)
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
const CORE_SHARE = Math.min(0.8, Math.max(0, Number(process.env.CORE_SHARE ?? 0.50)));
const MAX_POS = Math.min(10, Math.max(1, Number(process.env.MAX_POS || 4) || 4));
const MAX_DD_PCT = Math.min(50, Math.max(3, Number(process.env.MAX_DD_PCT || 15) || 15));
const STOP_ATR = 2.8, TP1_ATR = 2.0, TP2_ATR = 3.1, BE_ATR = 0.3, HOLD_H = 72, COOLDOWN_H = 8, LOSS_COOL_H = 24, ALPHA_MIN = 0.008, VOL_RANK_MAX = 0.67, CLV_MIN = 0.55, TBR6_MIN = 0.495;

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

// ---------- المؤشرات والمحرك الكمي v3 (مطابق تماماً لـ index.html و plan.js) ----------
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
  try {
    const r = await fetch(`https://data-api.binance.vision/api/v3/klines?symbol=${sym}USDT&interval=1h&limit=1000`);
    if (r.ok) {
      const j = await r.json();
      if (Array.isArray(j) && j.length >= 520) return j.slice(0, -1).map(x => [x[0], +x[1], +x[2], +x[3], +x[4], +x[5], +x[9]]);
    }
  } catch (e) { }
  try {
    const r = await bybitReq('GET', '/v5/market/kline', { category: 'spot', symbol: `${sym}USDT`, interval: '60', limit: '1000' }, false);
    const list = (r.list || []).slice(1).reverse();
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
      c, v, lr, hasTB, tbr, tbr6: smaArr(tbr, 6), tbr12: smaArr(tbr, 12),
      e50: emaArr(c, 50), vma20: smaArr(v, 20), rsi14: rsiArr(c, 14), atr14: atrArr(B, 14),
      gk6: smaArr(gk, 6), gk30: smaArr(gk, 30)
    };
  }
  return P;
}

function snapshot4h(P, b4, coreData) {
  let n = 0, r6 = 0, r12 = 0, r18 = 0, gk6 = 0, gk30 = 0, abv50 = 0, vrSum = 0, bullCnt = 0, tbrSum = 0;
  const bi = {};
  for (const s in P) {
    const A = P[s], i = A.bMap.get(b4);
    if (i == null || i < 120 || !isFinite(A.gk30[i]) || !isFinite(A.e50[i])) continue;
    bi[s] = i;
    const ci = A.c[i];
    n++; r6 += ci / A.c[i - 6] - 1; r12 += ci / A.c[i - 12] - 1; r18 += ci / A.c[i - 18] - 1;
    gk6 += A.gk6[i]; gk30 += A.gk30[i]; if (ci > A.e50[i]) abv50++;
    if (ci > A.B[i].o) bullCnt++;
    tbrSum += (A.hasTB && isFinite(A.tbr6[i])) ? A.tbr6[i] : 0.5;
    let v1 = 0, v4 = 0;
    for (let j = i - 23; j <= i; j++) v1 += A.lr[j] ** 2;
    for (let j = i - 20; j <= i; j++) v4 += (A.lr[j] + A.lr[j - 1] + A.lr[j - 2] + A.lr[j - 3]) ** 2;
    vrSum += (v4 / 21) / (4 * (v1 / 24) || 1e-9);
  }
  if (n < 8) return null;
  let pz = 0;
  if (coreData && coreData.prem && isFinite(coreData.prem.z)) {
    const age = (b4 + 144e5) - (coreData.prem.day + 864e5);
    if (age <= 3 * 864e5 && age >= -2 * 864e5) pz = Math.max(-1.5, Math.min(1.5, +coreData.prem.z));
  }
  const m = {
    n, r6: r6 / n, r12: r12 / n, r18: r18 / n,
    vt: Math.sqrt((gk6 / n) / ((gk30 / n) || 1e-9)),
    b50: abv50 / n, bullBreadth: bullCnt / n, tbrMkt: tbrSum / n, vr: vrSum / n, pz
  };
  const volSyms = Object.keys(bi).sort((x, y) => P[x].gk30[bi[x]] - P[y].gk30[bi[y]]);
  const volRankMap = {};
  volSyms.forEach((s, idx) => { volRankMap[s] = volSyms.length > 1 ? idx / (volSyms.length - 1) : 0.5; });

  const Q = {}, orderList = [];
  for (const s in bi) {
    const A = P[s], i = bi[s], b = A.B[i], bp = A.B[i - 1], c4 = b.c, atr4 = A.atr14[i] || (c4 * 0.02);
    const bullBar = c4 > b.o, bos = c4 > bp.h ? 1 : 0;
    const clv = (c4 - b.l) / Math.max(b.h - b.l, 1e-12), clvOk = clv >= CLV_MIN;
    const cr6 = c4 / A.c[i - 6] - 1, cr12 = c4 / A.c[i - 12] - 1, cr18 = c4 / A.c[i - 18] - 1;
    const idioDump = (cr18 - m.r18) < -0.07 && m.r18 > -0.02;
    const relVol = Math.log((b.v / (A.vma20[i] || 1)) + 0.1);
    const resid24 = cr6 - m.r6, resid72 = cr18 - m.r18;
    const flowAccel = A.hasTB && isFinite(A.tbr12[i]) ? (A.tbr[i] - A.tbr12[i]) : 0;
    const tbr6 = A.hasTB && isFinite(A.tbr6[i]) ? A.tbr6[i] : 0.5;
    const tbrOk = !A.hasTB || tbr6 >= TBR6_MIN;
    const rv = volRankMap[s] ?? 0.5, wild = rv >= VOL_RANK_MAX;
    const crashBlock = m.vt > 1.60 && m.bullBreadth < 0.55;
    let alpha = -0.005 + 0.021 * (m.vt - 1) - 0.026 * m.r18 + 0.003 * relVol + 0.012 * resid24 + 0.003 * bos + 0.008 * flowAccel;
    const flushSetup = !!(bos && m.r12 < -0.025 && (cr12 < -0.085 || cr18 < -0.105));
    if (flushSetup) alpha += 0.010;
    const vrLeader = !!(m.vr > 1.08 && m.b50 >= 0.55 && resid24 > 0.02 && bos && A.rsi14[i] >= 50 && A.rsi14[i] <= 68 && (!A.hasTB || flowAccel >= 0.005));
    if (vrLeader) alpha += 0.009;
    alpha += 0.003 * pz;
    const rankScore = (tbr6 - 0.5) * 2 + (m.bullBreadth - 0.5) * 0.5 - 0.3 * rv - 0.2 * resid24 + 0.05 * pz;
    const baseQual = !idioDump && !wild && !crashBlock && bullBar && clvOk && tbrOk && A.rsi14[i] < 76;
    Q[s] = {
      s, c4, atr4, bullBar, bos, clv, clvOk, tbr6, tbrOk, rv, wild, crashBlock, baseQual,
      r6: cr6, r12: cr12, r18: cr18, idioDump, relVol, resid24, resid72, flowAccel,
      hasTB: A.hasTB, rsi: A.rsi14[i], e50: A.e50[i], alpha, rankScore, flushSetup, vrLeader, m
    };
    orderList.push(s);
  }
  orderList.sort((a, b) => Q[b].rankScore - Q[a].rankScore);
  const rsOrder = Object.keys(Q).sort((a, b) => Q[b].resid24 - Q[a].resid24);
  rsOrder.forEach((s, idx) => { Q[s].rsRank = idx + 1; });
  return { m, Q, order: orderList };
}

const AGENTS = {
  trend: q => q.baseQual && q.bos && q.c4 > q.e50 && q.m.vr > 1.06 && q.m.b50 >= 0.45 && q.resid24 > 0.008 && q.rsi >= 48 && q.rsi <= 70 && q.alpha >= 0.008,
  meanrev: q => q.baseQual && q.bos && (q.flushSetup || (q.m.r12 < -0.020 && (q.r12 < -0.07 || q.r18 < -0.09) && q.m.vt >= 1.08)) && q.alpha >= 0.0085,
  breakout: q => q.baseQual && q.m.vt >= 1.04 && q.relVol > 0.05 && (!q.hasTB || q.tbr6 >= 0.498) && q.rsi < 73 && q.alpha >= 0.008,
  momentum: q => q.baseQual && q.bos && q.rankScore >= 0.015 && q.rsi < 72 && q.alpha >= 0.008,
  bold: q => q.baseQual && q.alpha >= 0.0085 && q.rankScore >= 0.01 && q.rsi < 74
};
const SUPPORT = {
  trend: q => q.c4 > q.e50 && q.m.vr >= 1.02,
  meanrev: q => q.m.vt >= 1.10 || q.m.r18 < -0.025,
  breakout: q => q.clvOk && (!q.hasTB || q.tbr6 >= 0.498),
  momentum: q => q.rankScore >= 0.01,
  bold: q => q.alpha >= 0.0095 && q.bos > 0
};

function loadState() {
  if (fs.existsSync(STATE_FILE)) {
    try { return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')); } catch (e) { }
  }
  return { pos: {}, corePos: {}, cool: {}, coolLoss: {}, trades: [], last4h: 0, peakEq: 0, killed: false, upd: 0 };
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
    console.log(`[DRY_RUN BUY] ${inst.symbol} $${qtyStr} | OCO TP=${tpStr} (Limit) | SL=${slStr} (Market)`);
    return { orderId: 'dry-' + Date.now(), dry: true };
  }
  try {
    return await bybitReq('POST', '/v5/order/create', {
      category: 'spot',
      symbol: inst.symbol,
      side: 'Buy',
      orderType: 'Market',
      marketUnit: 'quoteCoin',
      qty: qtyStr,
      takeProfit: tpStr,
      tpLimitPrice: tpStr,
      tpOrderType: 'Limit',
      stopLoss: slStr,
      slOrderType: 'Market'
    }, true);
  } catch (e1) {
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
    } catch (e2) {
      console.warn(`[WARN] ${inst.symbol} inline TP/SL rejected (${e2.message}), retrying plain Spot Market Buy...`);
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
}

async function placeSpotCoreBuy(inst, quoteAmt) {
  const qtyStr = floorStep(quoteAmt, inst.quotePrecision);
  if (Number(qtyStr) < inst.minOrderAmt) return null;
  if (!LIVE) {
    console.log(`[DRY_RUN CORE BUY] ${inst.symbol} $${qtyStr} (50-day SMA Core Trend)`);
    return { orderId: 'dry-core-' + Date.now(), dry: true };
  }
  return await bybitReq('POST', '/v5/order/create', {
    category: 'spot',
    symbol: inst.symbol,
    side: 'Buy',
    orderType: 'Market',
    marketUnit: 'quoteCoin',
    qty: qtyStr
  }, true);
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

// جلب حالة الجزء الأساسي BTC/ETH (متوسط 50 يوماً) وعلاوة Coinbase من الموقع أو حسابها مباشرة
async function fetchCore() {
  const DAY = 864e5;
  const urls = [process.env.CORE_URL || 'https://yousefahmedsalah.github.io/clude/data/core.json'];
  for (const u of urls) {
    try {
      const r = await fetch(`${u}?${Date.now()}`);
      if (r.ok) {
        const j = await r.json();
        if (j && j.ts && Date.now() - j.ts <= 36 * 36e5 && j.BTC && j.ETH) return j;
      }
    } catch (e) { }
  }
  try {
    const fp = path.join(ROOT, 'data', 'core.json');
    if (fs.existsSync(fp)) {
      const j = JSON.parse(fs.readFileSync(fp, 'utf8'));
      if (j && j.ts && Date.now() - j.ts <= 36 * 36e5 && j.BTC && j.ETH) return j;
    }
  } catch (e) { }
  // احتياطي مباشر من Binance 1d + Coinbase BTC-USD
  try {
    const now = Date.now(), today = Math.floor(now / DAY) * DAY, out = { ts: now };
    const D = {};
    for (const s of ['BTC', 'ETH']) {
      const r = await fetch(`https://data-api.binance.vision/api/v3/klines?symbol=${s}USDT&interval=1d&limit=200`);
      if (!r.ok) return null;
      const j = await r.json();
      D[s] = j.filter(k => k[0] < today).map(k => [k[0], +k[4]]);
      const a = D[s]; if (a.length < 55) return null;
      let on = false, since = null;
      for (let i = 49; i < a.length; i++) {
        let ma = 0; for (let j2 = i - 49; j2 <= i; j2++) ma += a[j2][1] / 50;
        const c = a[i][1], was = on;
        if (c > ma * 1.01) on = true; else if (c < ma * 0.99) on = false;
        if (on !== was || since == null) since = a[i][0] + DAY;
        if (i === a.length - 1) out[s] = { on, since, day: a[i][0], c, ma: +ma.toFixed(4) };
      }
    }
    try {
      const T1 = (now / 1e3) | 0;
      const cr = await fetch(`https://api.coinbase.com/api/v3/brokerage/market/products/BTC-USD/candles?granularity=ONE_DAY&start=${T1 - 120 * 86400}&end=${T1}`);
      if (cr.ok) {
        const cb = (await cr.json()).candles || [];
        const m = new Map(cb.map(c => [+c.start * 1e3, +c.close]));
        const a = D.BTC.filter(x => m.has(x[0])).slice(-80);
        const p = a.map(x => (m.get(x[0]) / x[1] - 1) * 1e4);
        const s = p.map((_, i) => i < 6 ? NaN : p.slice(i - 6, i + 1).reduce((x, y) => x + y, 0) / 7).slice(-60);
        if (s.length === 60 && s.every(isFinite)) {
          const mu = s.reduce((x, y) => x + y, 0) / 60;
          const sd = Math.sqrt(s.reduce((x, y) => x + (y - mu) ** 2, 0) / 60) || 1;
          out.prem = { z: +((s[59] - mu) / sd).toFixed(3), bps: +s[59].toFixed(2), day: a[a.length - 1][0] };
        }
      }
    } catch (e) { }
    return out;
  } catch (e) { }
  return null;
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
  console.log(`=== Bybit Quant Spot Bot v3.1 (2-Stage Profit Lock) | mode=${MODE} | LIVE=${LIVE} | maxBudget=$${MAX_BUDGET || 'ALL'} | core=${Math.round(CORE_SHARE * 100)}% | maxFastPos=${MAX_POS} ===`);
  const st = loadState();
  if (!st.cool) st.cool = {};
  if (!st.coolLoss) st.coolLoss = {};
  if (!st.corePos) st.corePos = {};

  // 1) جلب قواعد العملات والأسعار اللحظية من Bybit + حارس العقود + حالة الجزء الأساسي وعلاوة Coinbase
  const [instMap, tickers, intel, coreData] = await Promise.all([getSpotInstruments(), getSpotTickers(), fetchIntel(), fetchCore()]);
  console.log(`Loaded ${Object.keys(instMap).length} Bybit USDT spot instruments | intel: ${intel ? 'ACTIVE' : 'offline'} | core50d: ${coreData ? `BTC=${coreData.BTC?.on ? 'ON' : 'CASH'},ETH=${coreData.ETH?.on ? 'ON' : 'CASH'},premZ=${coreData.prem?.z ?? 'n/a'}` : 'offline'}`);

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
  const snap = snapshot4h(P, latest4h, coreData);
  if (!snap) throw new Error('Could not build 4h quant snapshot');
  console.log(`Latest closed 4h bar: ${new Date(latest4h).toISOString()} | vt=${snap.m.vt.toFixed(2)}x breadth=${Math.round(snap.m.bullBreadth * 100)}% tbr24=${(snap.m.tbrMkt * 100).toFixed(1)}% premZ=${snap.m.pz.toFixed(2)}`);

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

  // 5) إدارة الصفقات السريعة المفتوحة (جني 50% عند +2.0×ATR + قفل الوقف فوق الدخول عند +0.3×ATR + 50% عند +3.1×ATR أو 72س)
  const now = Date.now();
  for (const sym of Object.keys(st.pos)) {
    const p = st.pos[sym], inst = instMap[sym];
    const livePx = inst ? tickers[inst.symbol] : null;
    if (!inst || !(livePx > 0)) continue;
    const q0 = p.q0 || p.qty, beFloor = p.beStop || (p.e + BE_ATR * (p.atr || 0));

    if (LIVE && API_KEY) {
      const held = wallet.coins[sym]?.total || 0;
      if (held < inst.minOrderQty) {
        const leg2Pct = ((livePx / p.e - 1) * 100);
        const leg1Pct = p.tp1 ? ((p.tp1 / p.e - 1) * 100) : leg2Pct;
        const pct = p.hit1 ? (0.5 * leg1Pct + 0.5 * leg2Pct) : leg2Pct;
        console.log(`[RECONCILED CLOSED] ${sym} (closed on exchange OCO TP/SL) ~${pct.toFixed(2)}%`);
        st.trades.push({ s: sym, t0: p.t0, t1: now, e: p.e, x: livePx, pct: +pct.toFixed(2), why: p.hit1 ? 'أُغلقت بعد جني الهدف 1 (TP/SL)' : 'أُغلقت على المنصة (TP/SL)' });
        st.cool[sym] = now;
        if (pct < -1.5) st.coolLoss[sym] = now;
        delete st.pos[sym];
        continue;
      }
      // رصد تحقق النصف الأول (50%) على المنصة وقفل الوقف فوق الدخول فوراً
      if (p.split && !p.hit1 && (held <= q0 * 0.65 || (p.tp1 && livePx >= p.tp1))) {
        p.hit1 = true;
        p.qty = held;
        p.cost = (p.cost0 || p.cost) * 0.5;
        p.stop = Math.max(p.stop, beFloor);
        console.log(`[PROFIT LOCKED] ${sym}: 50% banked at TP1 (${p.tp1?.toFixed(6)}), stop locked above entry at ${p.stop.toFixed(6)}`);
      }
    } else if (!p.hit1 && p.split && p.tp1 && livePx >= p.tp1) {
      await placeSpotSell(inst, p.qty * 0.5, 'الهدف 1 (جني 50%)');
      const halfCost = (p.cost0 || p.cost) * 0.5;
      wallet.usdtFree += halfCost * (p.tp1 / p.e);
      p.hit1 = true;
      p.qty *= 0.5;
      p.cost = halfCost;
      p.stop = Math.max(p.stop, beFloor);
      console.log(`[DRY_RUN PROFIT LOCKED] ${sym}: 50% banked at TP1, stop locked at ${p.stop.toFixed(6)}`);
    }

    let exitWhy = null;
    if (livePx <= p.stop) exitWhy = p.hit1 ? 'قفل ربح بعد الهدف 1' : 'وقف خسارة';
    else if (livePx >= p.tp) exitWhy = p.hit1 ? 'الهدف 2 الكامل' : 'الهدف';
    else if ((now - p.t0) / 36e5 >= HOLD_H) exitWhy = p.hit1 ? 'هدف 1 + وقف زمني 72س' : 'وقف زمني 72س';

    if (exitWhy) {
      const qtyToSell = (LIVE && API_KEY) ? (wallet.coins[sym]?.total || p.qty) : p.qty;
      await placeSpotSell(inst, qtyToSell, exitWhy);
      const leg2Pct = ((livePx / p.e - 1) * 100);
      const leg1Pct = p.tp1 ? ((p.tp1 / p.e - 1) * 100) : leg2Pct;
      const pct = p.hit1 ? (0.5 * leg1Pct + 0.5 * leg2Pct) : leg2Pct;
      st.trades.push({ s: sym, t0: p.t0, t1: now, e: p.e, x: livePx, pct: +pct.toFixed(2), why: exitWhy });
      st.cool[sym] = now;
      if (pct < -1.5) st.coolLoss[sym] = now;
      delete st.pos[sym];
      if (!LIVE) wallet.usdtFree += p.cost * (1 + leg2Pct / 100);
    }
  }

  // 5b) إدارة الجزء الأساسي BTC وETH (متوسط 50 يوماً اليومي)
  const budgetBase = MAX_BUDGET > 0 ? Math.min(wallet.totalEquity, MAX_BUDGET) : wallet.totalEquity;
  if (CORE_SHARE > 0 && coreData) {
    for (const sym of ['BTC', 'ETH']) {
      if (st.pos[sym]) continue; // لا تتدخل إن كانت هناك صفقة سريعة قديمة مفتوحة
      const cs = coreData[sym], inst = instMap[sym], livePx = inst ? tickers[inst.symbol] : null;
      if (!cs || !inst || !(livePx > 0)) continue;
      if (!cs.on && st.corePos[sym]) {
        const cp = st.corePos[sym];
        const qtyToSell = (LIVE && API_KEY) ? (wallet.coins[sym]?.total || cp.qty) : cp.qty;
        await placeSpotSell(inst, qtyToSell, 'الجزء الأساسي: إغلاق يومي تحت متوسط 50 يوماً');
        const pct = ((livePx / cp.e - 1) * 100);
        st.trades.push({ s: sym, t0: cp.t0, t1: now, e: cp.e, x: livePx, pct: +pct.toFixed(2), why: 'خروج أساسي (تحت متوسط 50ي)' });
        delete st.corePos[sym];
        if (LIVE && API_KEY) { try { wallet = await getWallet(); } catch (e) { } }
        else wallet.usdtFree += cp.cost * (1 + pct / 100);
      } else if (cs.on && !st.corePos[sym] && !st.killed) {
        const heldUsd = (LIVE && API_KEY) ? (wallet.coins[sym]?.usdValue || 0) : 0;
        const targetUsd = budgetBase * (CORE_SHARE / 2);
        const needUsd = targetUsd - heldUsd;
        if (heldUsd >= targetUsd * 0.8) {
          st.corePos[sym] = { e: livePx, qty: (wallet.coins[sym]?.total || targetUsd / livePx), cost: heldUsd, t0: now, ma: cs.ma, core: true };
        } else {
          const spend = Math.min(wallet.usdtFree * 0.995, needUsd);
          if (spend >= Math.max(15, inst.minOrderAmt)) {
            const ord = await placeSpotCoreBuy(inst, spend);
            if (ord) {
              wallet.usdtFree -= spend;
              st.corePos[sym] = { e: livePx, qty: spend / livePx, cost: spend, t0: now, ma: cs.ma, core: true, orderId: ord.orderId || null };
            }
          }
        }
      } else if (st.corePos[sym]) {
        st.corePos[sym].ma = cs.ma;
      }
    }
  }

  // 6) فحص فرص الشراء السريعة الجديدة (فقط عند إغلاق شمعة 4 ساعات جديدة)
  const isNew4h = latest4h > st.last4h;
  const candidates = [];
  for (const s of snap.order) {
    if (CORE_SHARE > 0 && (s === 'BTC' || s === 'ETH')) continue;
    const q = snap.Q[s];
    if (!q || !q.baseQual || q.alpha < ALPHA_MIN) continue;
    const ic = intel && intel.coins ? intel.coins[s] : null;
    if (ic && ic.deriv && ic.deriv.s != null && ic.deriv.s <= -35) {
      console.log(`[SKIP TRAP] ${s}: leverage trap detected on OKX derivatives (s=${ic.deriv.s})`);
      continue;
    }
    const full = Object.keys(AGENTS).filter(k => AGENTS[k](q));
    const by = full.concat(Object.keys(AGENTS).filter(k => !full.includes(k) && SUPPORT[k](q)));
    candidates.push({ s, q, by: by.length ? by : ['breakout', 'momentum'] });
  }
  console.log(`Qualifying 4h fast signals (${candidates.length}):`, candidates.slice(0, 6).map(x => `${x.s}(score=${(x.q.alpha * 1000).toFixed(1)},tbr=${(x.q.tbr6 * 100).toFixed(1)}%,clv=${Math.round(x.q.clv * 100)}%)`).join(', ') || 'none');

  if (isNew4h && !st.killed) {
    const actionable = candidates.filter(({ s }) =>
      !st.pos[s] &&
      !(st.cool[s] && now - st.cool[s] < COOLDOWN_H * 36e5) &&
      !(st.coolLoss[s] && now - st.coolLoss[s] < LOSS_COOL_H * 36e5)
    );

    let freeUsdt = wallet.usdtFree;
    const fastCap = budgetBase * (1 - CORE_SHARE);
    let fastUsed = Object.values(st.pos).reduce((sum, p) => sum + (p.cost || 0), 0);
    const slotFrac = (MAX_POS === 4 ? 0.33 : (1 / MAX_POS)) * (1 - CORE_SHARE);

    for (const { s, q, by } of actionable) {
      if (Object.keys(st.pos).length >= MAX_POS) break;
      const fastLeft = Math.max(0, fastCap - fastUsed);
      if (fastLeft < 15) break;
      const inst = instMap[s];
      if (!inst) { console.log(`[SKIP] ${s} not listed on Bybit Spot USDT`); continue; }
      const livePx = tickers[inst.symbol];
      if (!(livePx > 0)) continue;
      if (livePx / q.c4 - 1 > 0.022 || livePx / q.c4 - 1 < -0.025) {
        console.log(`[SKIP DRIFT] ${s} livePx=${livePx} vs c4=${q.c4}`);
        continue;
      }
      const stop = livePx - q.atr4 * STOP_ATR;
      const beStop = livePx + q.atr4 * BE_ATR;
      const tp1 = livePx + q.atr4 * TP1_ATR;
      const tp2 = livePx + q.atr4 * TP2_ATR;
      if ((livePx - stop) / livePx < 0.006) continue;

      const slotUsd = budgetBase * slotFrac;
      const spend = Math.min(freeUsdt * 0.995, fastLeft, slotUsd);
      if (spend < Math.max(15, inst.minOrderAmt)) {
        console.log(`[SKIP CASH] ${s}: spend $${spend.toFixed(2)} too small (freeUSDT=$${freeUsdt.toFixed(2)}, fastLeft=$${fastLeft.toFixed(2)})`);
        continue;
      }
      // تنفيذ مزدوج على خوادم Bybit مباشرةً: 50% بهدف Limit أول (+2.0×ATR) و50% بهدف Limit ثانٍ (+3.1×ATR)
      const canSplit = spend >= 2 * Math.max(10, inst.minOrderAmt);
      let actualSpend = 0, ord1 = null, ord2 = null;
      if (canSplit) {
        const half = +(spend * 0.5).toFixed(2);
        ord1 = await placeSpotBuy(inst, half, stop, tp1);
        if (ord1) {
          actualSpend += half;
          ord2 = await placeSpotBuy(inst, +(spend - half).toFixed(2), stop, tp2);
          if (ord2) actualSpend += +(spend - half).toFixed(2);
        }
      } else {
        ord1 = await placeSpotBuy(inst, spend, stop, tp1);
        if (ord1) actualSpend = spend;
      }
      if (actualSpend > 0) {
        freeUsdt -= actualSpend;
        fastUsed += actualSpend;
        const totQty = actualSpend / livePx;
        st.pos[s] = {
          e: livePx, qty: totQty, q0: totQty, cost: actualSpend, cost0: actualSpend,
          split: !!(ord1 && ord2), hit1: false, t0: now, hi: livePx,
          atr: q.atr4, stop, beStop, tp1, tp: (ord1 && ord2) ? tp2 : tp1, by,
          orderId: ord1?.orderId || null, orderId2: ord2?.orderId || null
        };
      }
    }
    st.last4h = latest4h;
  } else if (!isNew4h) {
    console.log('Same 4h candle already evaluated — checked exits & core state only.');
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
      const bp = st.pos[sym], cp = st.corePos[sym];
      const px = tickers[sym + 'USDT'] || (c.usdValue / c.total) || 0;
      holds.push({
        sym,
        qty: +c.total.toPrecision(8),
        avg: +(bp ? bp.e : cp ? cp.e : px).toPrecision(6),
        stop: bp ? +bp.stop.toPrecision(6) : (cp && cp.ma ? +(cp.ma * 0.99).toPrecision(6) : 0),
        tp: bp ? +bp.tp.toPrecision(6) : 0,
        core: !!cp,
        byBot: !!(bp || cp)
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
  console.log(`Done | core holds: ${Object.keys(st.corePos).join(', ') || 'none'} | fast positions: ${Object.keys(st.pos).join(', ') || 'none'} | closed trades: ${st.trades.length}`);
})();
