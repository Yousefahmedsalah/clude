// بوت التداول التلقائي الفوري v12 (Bybit v5 Spot فقط — بدون رافعة وبدون صلاحية سحب، فحص كل ساعة بتأكيد ساعتين مطابق للموقع والوكلاء)
// يجمع:
//   1) الجزء الأساسي (50% افتراضياً): BTC وETH فوق متوسط 50 يوماً اليومي (بهامش 1%)، أو أول 10 أيام من قفزة علاوة Coinbase، وإلا فكاش USDT
//   2) علاوة Coinbase المؤسسية (BTC-USD مقابل BTCUSDT)
//   3) صفقات سريعة حجمها وهدفها ومدتها حسب قوة السوق (BTC طالع 10%+ خلال 30 يوماً، وعلاوة Coinbase Z ≥ 0.75):
//      قوية (شرط أو شرطان): ربع الميزانية، هدف واحد +3.5×ATR، حتى 96س. عادية: 8.25%، نصف عند +2×ATR ثم وقف +0.3×ATR والباقي عند +3.1×ATR، حتى 72س
//      هبطة: ربع الميزانية بلا هدف، تُباع بعد 96س. ارتداد: 8.25% على شراءين، هدف واحد +2.8×ATR حتى 72س. وقف الاثنتين بعيد (6×ATR، وبحد أقصى 40%)
//      العادية تُلغى إذا هبطت علاوة العقود الدائمة عن معتادها، ولا عادية ولا مساندة وقت ازدحام الأفراد. وبالسوق القوي بعد تراجع تدخل أيضاً إشارات أصغر (درجة 6 إلى 8) بحجم 8.25% وبحد أقصى 3
//   4) حماية: لا شراء بدون وقف على المنصة، ولا يبيع إلا الكمية التي اشتراها هو، ولا يتجاوز الميزانية، ولا يطبع مبالغك (سجلات Actions عامة)
// المتغيرات البيئية:
//   BYBIT_API_KEY, BYBIT_API_SECRET  (مفاتيح Bybit بصلاحية Spot Trade فقط بدون سحب)
//   BYBIT_MODE=live|demo             (افتراضي: live)
//   BYBIT_LIVE=true|false            (افتراضي: false = محاكاة آمنة DRY_RUN بدون تنفيذ حقيقي)
//   MAX_BUDGET_USD=500               (سقف الميزانية المستخدمة بالدولار؛ 0 = كامل رصيد USDT المتاح)
//   CORE_SHARE=0.50                  (حصة الجزء الأساسي BTC/ETH؛ 0.50 = 50% أساسي + 50% صفقات سريعة؛ 0 = 100% صفقات سريعة)
//   MAX_POS=5                        (عدد الصفقات السريعة المفتوحة معاً)
//   MAX_DD_PCT=15                    (Kill Switch: يوقف الشراء الجديد إذا تراجعت أرباح البوت عن قمتها بهذه النسبة من الميزانية)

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
const MAX_POS = Math.min(10, Math.max(1, Number(process.env.MAX_POS || 5) || 5));
const MAX_DD_PCT = Math.min(50, Math.max(3, Number(process.env.MAX_DD_PCT || 15) || 15));
const COOLDOWN_H = 8, LOSS_COOL_H = 24, ALPHA_MIN = 0.008, VOL_RANK_MAX = 0.67, CLV_MIN = 0.55, TBR6_MIN = 0.495;
// قوة الإشارة (v12). نفس الأرقام في index.html وtools/agents.js وtools/backtest/plan.js، فغيّرها في الأربعة معاً.
const BTC30_MIN = 0.10, PREM_MIN = 0.75, STOP_ATR = 2.8;
const PERP_MIN = -1.5, EXTRA_MIN = 0.006, EXTRA_B50 = 0.5, EXTRA_SIZE = 0.33, EXTRA_MAX = 3; // st = 3 للصفقة الصغيرة الإضافية
const DIP_Z = 1.25, DIP_MIN = -0.07, DIP_REL = -0.15; // st = 4 شراء الهبطة: السوق نزل 7% أو أكثر خلال 24 ساعة، وعلاوة Coinbase قوية جداً أو القوة 2. حجم القوية (الشرح في index.html)
// m.mid: القوة 1 من علاوة Coinbase وحدها وبدرجة متوسطة (Z بين 0.75 و1.25): إشاراتها st = 3 صغيرة
// فحص كل ساعة على آخر 4 ساعات مغلقة (مثل الموقع والوكلاء): الهبطة فوراً، وغيرها بتأكيد ساعتين. الإشارة القوية تبقى صالحة 12 ساعة (والعادية 4) إن فاتت البوت ساعة أو كان الجهاز مغلقاً
const LATE_H = 12, FRESH_H = 4, DRIFT_MAX = 0.022, DIP_DRIFT = 0.06; // الهبطة تتحمل دخولاً أعلى بـ6%
const REB_MIN = -0.25; // st = 5 ارتداد: بالسوق العادي ومتوسط العملات نزل 25% أو أكثر خلال 7 أيام. حجم العادية (الشرح في index.html)
const REB_ADD = 1.5; // الارتداد على شراءين متساويين: الثاني إذا نزل السعر 1.5×ATR تحت سعر الإشارة قبل الهدف، بنفس الوقف والهدف. البوت يفحصه كل ساعة
// v10 (الشرح في index.html): ACC_* «تجميع» يفتح ارتداد أيضاً (متوسط العملات تحت قمة 30 يوماً بـ33% أو أكثر، وعلاوة Coinbase Z ≥ 0.25). REB_B24: لا ارتداد بعد صعود BTC أكثر من 1% خلال 24 ساعة.
// CALM_VT (m.calm): سوق هادي وBTC طالع خلال 7 أيام: القوية تصير صغيرة (st = 3) والعادية تُلغى. WEAK_Z: العادية تُلغى مع علاوة سالبة بوضوح
const ACC_Z = 0.25, ACC_DH = -0.33, REB_B24 = 0.01, CALM_VT = 1.2, WEAK_Z = -0.7;
const WEAK = { tp1ATR: 2.0, tp2ATR: 3.1, beATR: 0.3, holdH: 72, size: 0.33 }, STRONG = { tpATR: 3.5, holdH: 96, size: 1 };
// v12: خروج «هبطة» و«ارتداد» (الشرح في index.html). CROWD_MAX: ازدحام الأفراد في العقود (20% فوق معتاد 30 يوم، لوغاريتم)، قراءة فقط من core.json
const FAR = { stopATR: 6, stopMax: 0.4 }, DIP_X = { holdH: 96 }, REB_X = { tpATR: 2.8, holdH: 72 }, CROWD_MAX = 0.18;
// أسعار الخروج من سعر الإشارة p0. tp1: هدف النصف (للعادية فقط)، tp: الهدف، 0 = بلا هدف (بيع بالوقت)
function exitOf(q, plan, p0) {
  if (q.dip || q.reb) return { stop: p0 - Math.min(q.atr4 * FAR.stopATR, p0 * FAR.stopMax), tp1: 0, tp: q.dip ? 0 : p0 + q.atr4 * REB_X.tpATR, holdH: q.dip ? DIP_X.holdH : REB_X.holdH };
  return { stop: p0 - q.atr4 * STOP_ATR, tp1: plan.tp1ATR ? p0 + q.atr4 * plan.tp1ATR : 0, tp: p0 + q.atr4 * (plan.tp1ATR ? plan.tp2ATR : plan.tpATR), holdH: plan.holdH };
}
// قراءة القيم اليومية والتاريخية من core.json حسب ساعة الشمعة نفسها (مطابق لـ tools/agents.js)
const DAY = 864e5;
const dayRow = (hist, now) => { if (!Array.isArray(hist)) return null; for (let i = hist.length - 1; i >= 0; i--) { const age = now - (hist[i][0] + DAY); if (age >= 0) return age <= 3 * DAY ? hist[i] : null; } return null; };
const premRow = (coreData, now) => dayRow(coreData && coreData.prem && coreData.prem.hist, now);
const perpRow = (coreData, b4) => {
  const p = coreData && coreData.perp; if (!p) return null;
  if (Array.isArray(p.hist)) for (let i = p.hist.length - 1; i >= 0; i--) if (p.hist[i][0] <= b4) return b4 - p.hist[i][0] <= DAY && isFinite(p.hist[i][1]) ? +p.hist[i][1] : null;
  return isFinite(p.med) && Math.abs(b4 - p.t) <= DAY ? +p.med : null;
};
// آخر يوم متاح لازدحام الأفراد: من 8 ساعات إلى 56 ساعة بعد نهايته، وإلا null (القاعدة متوقفة)
function crowdAt(coreData, t) {
  const L = coreData && coreData.crowd && coreData.crowd.days; if (!Array.isArray(L)) return null;
  for (let i = L.length - 1; i >= 0; i--) { const age = t - (L[i][0] + DAY); if (age >= 8 * 36e5) return age <= 56 * 36e5 && isFinite(L[i][1]) ? +L[i][1] : null; }
  return null;
}
const STRONG_SLOT = Math.min(0.25, 0.5 * (1 - CORE_SHARE)); // حصة الصفقة القوية من الميزانية
const minUsd = inst => Math.max(6, inst.minOrderAmt * 1.1);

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
  const txt = await res.text();
  let j;
  try { j = JSON.parse(txt); }
  catch (e) { throw new Error(`Bybit ${endpoint} HTTP ${res.status}: the answer is not JSON${res.status === 403 ? '. Bybit blocks the country of this server' : ''}`); }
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

// ---------- المؤشرات والمحرك الكمي (مطابق لـ tools/agents.js وindex.html وplan.js) ----------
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
      const closed = Array.isArray(j) ? j.map(x => [x[0], +x[1], +x[2], +x[3], +x[4], +x[5], +x[9]]).filter(k => k[0] + 36e5 <= Date.now()) : [];
      if (closed.length >= 520) return closed;
    }
  } catch (e) { }
  try {
    const r = await bybitReq('GET', '/v5/market/kline', { category: 'spot', symbol: `${sym}USDT`, interval: '60', limit: '1000' }, false);
    const list = (r.list || []).reverse().map(x => [+x[0], +x[1], +x[2], +x[3], +x[4], +x[5], null]).filter(k => k[0] + 36e5 <= Date.now());
    if (list.length >= 520) return list;
  } catch (e) { }
  return null;
}

// off: ساعة بداية الشمعة (0 إلى 3). الأربعة معاً تعطي شمعة 4 ساعات مغلقة كل ساعة (مطابق لـ tools/agents.js)
function series4h(K, off) {
  const B = [], sh = off * 36e5; let cur = null;
  for (const k of K) {
    const b = Math.floor((k[0] - sh) / 144e5) * 144e5 + sh;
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
  if (B.length < 130) return null;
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
  return {
    B, bMap: new Map(B.map((x, i) => [x.t, i])),
    c, v, lr, hasTB, tbr, tbr6: smaArr(tbr, 6), tbr12: smaArr(tbr, 12),
    e50: emaArr(c, 50), vma20: smaArr(v, 20), rsi14: rsiArr(c, 14), atr14: atrArr(B, 14),
    gk6: smaArr(gk, 6), gk30: smaArr(gk, 30)
  };
}

function prep(H) {
  const P = {};
  for (const s of COINS) {
    const K = H[s]; if (!K || K.length < 520) continue;
    const off = [0, 1, 2, 3].map(o => series4h(K, o));
    if (off.includes(null)) continue;
    P[s] = { K, off };
  }
  return P;
}

function snapshot4h(P, b4, coreData) {
  const o = ((Math.round(b4 / 36e5) % 4) + 4) % 4;
  let n = 0, r6 = 0, r12 = 0, r18 = 0, r42 = 0, gk6 = 0, gk30 = 0, abv50 = 0, vrSum = 0, bullCnt = 0, tbrSum = 0, dhSum = 0;
  const bi = {}, hi30 = {};
  for (const s in P) {
    const A = P[s].off[o], i = A.bMap.get(b4);
    if (i == null || i < 120 || !isFinite(A.gk30[i]) || !isFinite(A.e50[i])) continue;
    bi[s] = i;
    const ci = A.c[i];
    n++; r6 += ci / A.c[i - 6] - 1; r12 += ci / A.c[i - 12] - 1; r18 += ci / A.c[i - 18] - 1; r42 += ci / A.c[i - 42] - 1;
    gk6 += A.gk6[i]; gk30 += A.gk30[i]; if (ci > A.e50[i]) abv50++;
    if (ci > A.B[i].o) bullCnt++;
    let hi = 0; for (let j = Math.max(0, i - 179); j <= i; j++) hi = Math.max(hi, A.B[j].h);
    hi30[s] = hi; dhSum += ci / hi - 1;
    tbrSum += (A.hasTB && isFinite(A.tbr6[i])) ? A.tbr6[i] : 0.5;
    let v1 = 0, v4 = 0;
    for (let j = i - 23; j <= i; j++) v1 += A.lr[j] ** 2;
    for (let j = i - 20; j <= i; j++) v4 += (A.lr[j] + A.lr[j - 1] + A.lr[j - 2] + A.lr[j - 3]) ** 2;
    vrSum += (v4 / 21) / (4 * (v1 / 24) || 1e-9);
  }
  if (n < 8) return null;
  const now4 = b4 + 144e5, w = premRow(coreData, now4);
  let pz = 0;
  if (w && isFinite(w[1])) pz = Math.max(-1.5, Math.min(1.5, +w[1]));
  else if (coreData && coreData.prem && isFinite(coreData.prem.z)) {
    const age = now4 - (coreData.prem.day + DAY);
    if (age < 0 && age >= -DAY && coreData.prem.z1 != null) pz = Math.max(-1.5, Math.min(1.5, +coreData.prem.z1)); // شمعة من اليوم السابق
    else if (age <= 3 * DAY && age >= -2 * DAY) pz = Math.max(-1.5, Math.min(1.5, +coreData.prem.z));
  }
  const Ab = P.BTC && P.BTC.off[o], ib = Ab ? Ab.bMap.get(b4) : null;
  const bRet = k => ib != null && ib >= k ? Ab.c[ib] / Ab.c[ib - k] - 1 : null, b180 = bRet(180); // صعود BTC خلال 30 يوماً
  const perp = perpRow(coreData, b4), crowd = crowdAt(coreData, now4); // علاوة العقود الدائمة وازدحام الأفراد (قراءة فقط)
  const m = {
    n, r6: r6 / n, r12: r12 / n, r18: r18 / n, r42: r42 / n,
    vt: Math.sqrt((gk6 / n) / ((gk30 / n) || 1e-9)),
    b50: abv50 / n, bullBreadth: bullCnt / n, tbrMkt: tbrSum / n, vr: vrSum / n, pz, b180, b7d: bRet(42), b24: bRet(6), dhm: dhSum / n,
    st: (b180 != null && b180 >= BTC30_MIN ? 1 : 0) + (pz >= PREM_MIN ? 1 : 0), perp, crowd, crowded: crowd != null && crowd > CROWD_MAX
  };
  m.calm = m.vt <= CALM_VT && m.b7d > 0; // سوق هادي بعد صعود
  m.weakBlock = m.st === 0 && ((perp != null && perp < PERP_MIN) || pz < WEAK_Z || m.calm || m.crowded); // سوق عادي والمتداولون يخرجون، أو علاوة سالبة، أو هادي بعد صعود، أو الأفراد مزدحمون: لا نشتري
  m.dip = (pz >= DIP_Z || m.st === 2) && m.r6 <= DIP_MIN;
  m.mid = (m.st === 1 && pz >= PREM_MIN && pz < DIP_Z) || (m.st > 0 && m.calm);
  m.reb = m.st === 0 && (m.r42 <= REB_MIN || (pz >= ACC_Z && m.dhm <= ACC_DH)) && m.b24 <= REB_B24;
  m.minAlpha = m.st > 0 && m.b50 < EXTRA_B50 ? EXTRA_MIN : ALPHA_MIN; // سوق قوي بعد تراجع: نقبل أيضاً إشارات أصغر بحجم صغير
  const volSyms = Object.keys(bi).sort((x, y) => P[x].off[o].gk30[bi[x]] - P[y].off[o].gk30[bi[y]]);
  const volRankMap = {};
  volSyms.forEach((s, idx) => { volRankMap[s] = volSyms.length > 1 ? idx / (volSyms.length - 1) : 0.5; });

  const Q = {}, orderList = [];
  for (const s in bi) {
    const A = P[s].off[o], i = bi[s], b = A.B[i], bp = A.B[i - 1], c4 = b.c, atr4 = A.atr14[i] || (c4 * 0.02);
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
    const qual = !idioDump && !wild && !crashBlock && !m.weakBlock && bullBar && tbrOk && A.rsi14[i] < 76 && !(m.crowded && (m.mid || alpha < ALPHA_MIN)), baseQual = qual && clvOk; // المساندة لا تدخل وقت الازدحام
    // ترتيب الفرص: الأبعد عن قمة 30 يوماً مع شراء فوري أعلى خلال 48 ساعة
    const tbr12 = A.hasTB && isFinite(A.tbr12[i]) ? A.tbr12[i] : 0.5;
    const pri = -(c4 / hi30[s] - 1) + 4 * (tbr12 - 0.5);
    Q[s] = {
      s, c4, atr4, bullBar, bos, clv, clvOk, tbr6, tbrOk, rv, wild, crashBlock, qual, baseQual, dip: m.dip && resid24 > DIP_REL && !(qual && alpha >= ALPHA_MIN && !m.mid), reb: m.reb && resid24 > DIP_REL, pri,
      r6: cr6, r12: cr12, r18: cr18, idioDump, relVol, resid24, resid72, flowAccel,
      hasTB: A.hasTB, rsi: A.rsi14[i], e50: A.e50[i], alpha, rankScore, flushSetup, vrLeader, m
    };
    orderList.push(s);
  }
  orderList.sort((a, b) => Q[b].pri - Q[a].pri);
  const rsOrder = Object.keys(Q).sort((a, b) => Q[b].resid24 - Q[a].resid24);
  rsOrder.forEach((s, idx) => { Q[s].rsRank = idx + 1; });
  return { m, Q, order: orderList };
}

const AGENTS = {
  trend: q => q.baseQual && q.bos && q.c4 > q.e50 && q.m.vr > 1.06 && q.m.b50 >= 0.45 && q.resid24 > 0.008 && q.rsi >= 48 && q.rsi <= 70 && q.alpha >= 0.008,
  meanrev: q => q.dip || q.reb || q.baseQual && q.bos && (q.flushSetup || (q.m.r12 < -0.020 && (q.r12 < -0.07 || q.r18 < -0.09) && q.m.vt >= 1.08)) && q.alpha >= 0.0085,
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

const sleep = ms => new Promise(r => setTimeout(r, ms));

// شراء بأمر Limit أعلى من السعر بـ0.3% فيتنفذ فوراً. السبب: وثائق Bybit v5 تقول إن الهدف والوقف المرفقين يعملان في السوق الفوري مع أوامر Limit فقط
async function placeSpotBuy(inst, quoteAmt, livePx, stopPx, tpPx) {
  const price = roundStep(livePx * 1.003, inst.tickSize), qtyStr = floorStep(quoteAmt / Number(price), inst.basePrecision);
  const tpStr = tpPx > 0 ? roundStep(tpPx, inst.tickSize) : '', slStr = roundStep(stopPx, inst.tickSize); // tpPx = 0: بلا هدف، وقف فقط
  if (Number(qtyStr) < inst.minOrderQty || Number(qtyStr) * livePx < inst.minOrderAmt) {
    console.log(`[SKIP] ${inst.symbol}: order below exchange minimum`);
    return null;
  }
  if (!LIVE) {
    console.log(`[DRY_RUN BUY] ${inst.symbol} | TP=${tpStr || 'none, timed exit'}${tpStr ? ' (Limit)' : ''} | SL=${slStr} (Market)`);
    return { orderId: 'dry-' + Date.now(), dry: true };
  }
  try {
    return await bybitReq('POST', '/v5/order/create', {
      category: 'spot', symbol: inst.symbol, side: 'Buy', orderType: 'Limit', qty: qtyStr, price, timeInForce: 'GTC',
      ...(tpStr ? { takeProfit: tpStr, tpOrderType: 'Limit', tpLimitPrice: tpStr } : {}), stopLoss: slStr, slOrderType: 'Market'
    }, true);
  } catch (e) {
    console.warn(`[SKIP] ${inst.symbol}: exchange rejected the order (${e.message}), not buying without a stop`);
    return null;
  }
}

// أوامر الوقف التي وضعها البوت: نعرفها من سعر الوقف نفسه، فلا نلمس أوامرك أنت على نفس العملة
async function botStops(inst, slPx) {
  const r = await bybitReq('GET', '/v5/order/realtime', { category: 'spot', symbol: inst.symbol, limit: '50' }, true);
  const tol = Math.max(Number(inst.tickSize) * 1.5, slPx * 2e-4);
  return (r.list || []).filter(o => o.side === 'Sell' && [o.stopLoss, o.triggerPrice].some(v => Number(v) > 0 && Math.abs(Number(v) - slPx) <= tol));
}
// يتأكد أن كمية البوت محمية بوقف على المنصة نفسها، ويضع الوقف الناقص
async function ensureStop(inst, own, slPx) {
  const covered = (await botStops(inst, slPx)).reduce((a, o) => a + Number(o.leavesQty || o.qty || 0), 0);
  if (covered >= own * 0.9) return;
  console.log(`[STOP] ${inst.symbol}: no exchange stop found for the full position, placing it`);
  await bybitReq('POST', '/v5/order/create', {
    category: 'spot', symbol: inst.symbol, side: 'Sell', orderType: 'Market', marketUnit: 'baseCoin',
    qty: floorStep(own - covered, inst.basePrecision), triggerPrice: roundStep(slPx, inst.tickSize), orderFilter: 'tpslOrder'
  }, true);
}
async function cancelStops(inst, slPx) {
  for (const o of await botStops(inst, slPx)) {
    try { await bybitReq('POST', '/v5/order/cancel', { category: 'spot', symbol: inst.symbol, orderId: o.orderId, orderFilter: 'tpslOrder' }, true); } catch (e) { }
  }
  if (!(await botStops(inst, slPx)).length) return;
  for (const orderFilter of ['tpslOrder', 'OcoOrder', 'BidirectionalTpslOrder']) {
    try { await bybitReq('POST', '/v5/order/cancel-all', { category: 'spot', symbol: inst.symbol, orderFilter }, true); } catch (e) { }
  }
}

async function placeSpotCoreBuy(inst, quoteAmt) {
  const qtyStr = floorStep(quoteAmt, inst.quotePrecision);
  if (Number(qtyStr) < inst.minOrderAmt) return null;
  if (!LIVE) {
    console.log(`[DRY_RUN CORE BUY] ${inst.symbol} (50-day SMA Core Trend)`);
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

async function placeSpotSell(inst, baseQty, why, slPx = 0) {
  const qtyStr = floorStep(baseQty, inst.basePrecision);
  if (Number(qtyStr) < inst.minOrderQty) {
    console.log(`[SKIP SELL] ${inst.symbol}: below exchange minimum`);
    return null;
  }
  if (!LIVE) {
    console.log(`[DRY_RUN SELL] ${inst.symbol} (${why})`);
    return { orderId: 'dry-sell-' + Date.now(), dry: true };
  }
  if (slPx) await cancelStops(inst, slPx); // أوامر الوقف تحجز العملة، فنلغيها قبل البيع
  return await bybitReq('POST', '/v5/order/create', {
    category: 'spot',
    symbol: inst.symbol,
    side: 'Sell',
    orderType: 'Market',
    marketUnit: 'baseCoin',
    qty: qtyStr
  }, true);
}

// قفزة علاوة Coinbase: الجزء الأساسي يدخل أول 10 أيام منها ولو كان السعر تحت المتوسط (الحساب في tools/core.js)
// بلا بيانات علاوة أو بيانات أقدم من 3 أيام: لا دخول جديد، والمركز المفتوح بسببها يبقى حتى تنتهي أيامه العشرة
const premBoost = (coreFile, t, held) => { const w = premRow(coreFile, t); if (w) return !!w[2]; const p = coreFile && coreFile.prem, age = p ? t - (p.day + DAY) : 0; return p && age <= 3 * DAY && age >= -2 * DAY ? !!p.boost : !!held && t - held.t0 < 10 * DAY; };
// تبريد (v11): بعد انتهاء قوة السوق (BTC +10% خلال 30 يوماً أو علاوة Coinbase Z ≥ 0.75) يبقى الجزء الأساسي كاش من اليوم 2 إلى 14، ما عدا أول 10 أيام من قفزة العلاوة. الحساب في tools/core.js
// بيانات أقدم من 3 أيام: نكمل بنفس المدة المحسوبة سابقاً
const coreCool = (coreFile, t) => { const p = coreFile && coreFile.prem; const w = premRow(coreFile, t); if (w) return !!w[3]; if (!p || !p.strong) return false; const age = t - (p.day + DAY); return age <= 3 * DAY && age >= -2 * DAY ? !!p.cool : t >= p.coolFrom && t < p.coolUntil; };

// جلب حالة الجزء الأساسي BTC/ETH (متوسط 50 يوماً) وعلاوة Coinbase والعقود من الموقع أو حسابها مباشرة
async function fetchCore() {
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
  // احتياطي: نفس الحساب مباشرة من المصادر العامة
  try { return await require('./core.js').computeCore(null); } catch (e) { }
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
  console.log(`=== Bybit Quant Spot Bot v12 (hourly 2h-confirm + signal strength + dip/rebound + crowd filter + core cooldown) | mode=${MODE} | LIVE=${LIVE} | budget=${MAX_BUDGET ? 'capped' : 'all'} | core=${Math.round(CORE_SHARE * 100)}% | maxFastPos=${MAX_POS} ===`);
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
  const miss = COINS.filter(s => !H[s]);
  if (miss.length) { await sleep(3000); for (const s of miss) { const k = await fetchKlines1h(s); if (k) H[s] = k; } }
  const P = prep(H);
  if (!P.BTC) throw new Error('No BTC market data available');
  // آخر ساعة مغلقة متوفرة في كل العملات (مطابق لـ tools/agents.js)
  const lasts = Object.values(P).map(A => A.K[A.K.length - 1][0]), newest = Math.max(...lasts);
  const latestH = Math.min(...lasts.filter(x => newest - x <= 3 * 36e5));
  const latest4h = latestH - 3 * 36e5;
  const snapCache = new Map();
  const snapAt = b4 => { if (!snapCache.has(b4)) snapCache.set(b4, snapshot4h(P, b4, coreData)); return snapCache.get(b4); };
  const snap = snapAt(latest4h);
  if (!snap) throw new Error('Could not build 4h quant snapshot');
  console.log(`Latest closed 1h->4h window: ${new Date(latest4h).toISOString()} -> ${new Date(latest4h + 144e5).toISOString()} | vt=${snap.m.vt.toFixed(2)}x breadth=${Math.round(snap.m.bullBreadth * 100)}% tbr24=${(snap.m.tbrMkt * 100).toFixed(1)}% premZ=${snap.m.pz.toFixed(2)} btc30d=${snap.m.b180 == null ? 'n/a' : (snap.m.b180 * 100).toFixed(1) + '%'} | strength=${snap.m.st}/2 mkt24h=${(snap.m.r6 * 100).toFixed(1)}%${snap.m.dip ? ' DIP' : ''}${snap.m.reb ? ' REBOUND' : ''}${snap.m.calm ? ' CALM' : ''}${snap.m.crowded ? ' CROWDED' : ''}`);

  // 3) قراءة رصيد المحفظة من Bybit (إذا كانت المفاتيح موجودة)
  let wallet = null;
  if (API_KEY && API_SECRET) {
    wallet = await getWallet();
    console.log('Bybit wallet: connected (amounts are not printed, Actions logs are public)');
  } else {
    if (LIVE) throw new Error('LIVE=true requires BYBIT_API_KEY and BYBIT_API_SECRET');
    console.log('[DRY_RUN] No API keys set — simulating with virtual $500 wallet.');
    wallet = { totalEquity: MAX_BUDGET || 500, usdtFree: MAX_BUDGET || 500, usdtTotal: MAX_BUDGET || 500, coins: {} };
  }

  // 4) الميزانية وما يستخدمه البوت منها، وKill Switch على أرباح البوت وحده (لا على باقي محفظتك)
  const now = Date.now();
  const budgetBase = MAX_BUDGET > 0 ? Math.min(wallet.totalEquity, MAX_BUDGET) : wallet.totalEquity;
  const pxOf = sym => { const i = instMap[sym]; return i ? tickers[i.symbol] : null; };
  const heldOf = sym => wallet.coins[sym]?.total || 0;
  // كمية البوت الموجودة فعلاً على المنصة: لا نلمس عملات كانت عندك قبل دخوله
  const ownQty = (sym, p) => LIVE && API_KEY ? Math.min(p.qty, Math.max(0, heldOf(sym) - (p.base || 0))) : p.qty;
  const coreTarget = budgetBase * CORE_SHARE / 2;
  // عملاتك أنت من BTC/ETH تُحسب من نصيب الجزء الأساسي (حتى حد النصيب) لكن البوت لا يبيعها
  const coreUsed = () => Object.entries(st.corePos).reduce((a, [s, p]) => {
    const px = pxOf(s) || p.e;
    return a + (p.adopted ? Math.min(coreTarget, p.qty * px) : p.qty * px + Math.min(coreTarget, (p.base || 0) * px));
  }, 0);
  const fastUsed = () => Object.values(st.pos).reduce((a, p) => a + (p.cost || 0), 0);
  const roomUsd = () => Math.max(0, budgetBase - coreUsed() - fastUsed());
  const closeTrade = (sym, p, pct, x, why) => {
    st.realized = (st.realized || 0) + (p.cost0 || p.cost) * pct / 100;
    st.trades.push({ s: sym, t0: p.t0, t1: now, e: p.e, x, pct: +pct.toFixed(2), why, st: p.st, ...(p.n ? { n: p.n } : {}) });
  };
  {
    let pnl = st.realized || 0;
    for (const [s, p] of [...Object.entries(st.pos), ...Object.entries(st.corePos)]) {
      const px = pxOf(s); if (!(px > 0) || p.adopted) continue;
      pnl += p.qty * px - p.cost + (p.hit1 ? (p.cost0 - p.cost) * (p.tp1 / p.e - 1) : 0);
    }
    st.peakPnl = Math.max(st.peakPnl || 0, pnl);
    const ddPct = budgetBase > 0 ? (st.peakPnl - pnl) / budgetBase * 100 : 0;
    st.killed = ddPct >= MAX_DD_PCT;
    if (st.killed) console.warn(`[KILL SWITCH] Bot drawdown ${ddPct.toFixed(1)}% >= ${MAX_DD_PCT}% — pausing new buys!`);
  }

  // شراء سريع بوقف مؤكد على المنصة. العادية: أمران (نصف لكل هدف) على خوادم Bybit مباشرة. القوية: أمر واحد بهدف واحد
  // own0: كمية البوت من نفس العملة قبل هذا الشراء (الشراء الثاني للارتداد)، والوقف يغطي الكميتين
  const buyFast = async (s, inst, livePx, spend, stop, tp1, tp, own0 = 0) => {
    const canSplit = !!tp1 && spend >= 2 * minUsd(inst), base = LIVE && API_KEY ? heldOf(s) : 0;
    const stops0 = LIVE && own0 ? (await botStops(inst, stop)).length : 0;
    let cost = 0, ord1 = null, ord2 = null;
    if (canSplit) {
      const half = +(spend * 0.5).toFixed(2);
      ord1 = await placeSpotBuy(inst, half, livePx, stop, tp1);
      if (ord1) {
        cost = half;
        ord2 = await placeSpotBuy(inst, +(spend - half).toFixed(2), livePx, stop, tp);
        if (ord2) cost += +(spend - half).toFixed(2);
      }
    } else {
      ord1 = await placeSpotBuy(inst, spend, livePx, stop, tp1 || tp);
      if (ord1) cost = spend;
    }
    if (!(cost > 0)) return null;
    let qty = cost / livePx, split = !!(ord1 && ord2);
    if (LIVE) {
      // نسجل ما اشتُري فعلاً، ونلغي الباقي من الأمر، ونتأكد أن الوقف موجود على المنصة. إذا تعذر الوقف نبيع فوراً
      const want = qty;
      for (let i = 0; i < 4; i++) {
        await sleep(700);
        try { wallet = await getWallet(); } catch (e) { }
        if (heldOf(s) - base >= want * 0.97) break;
      }
      for (const o of [ord1, ord2]) if (o) { try { await bybitReq('POST', '/v5/order/cancel', { category: 'spot', symbol: inst.symbol, orderId: o.orderId }, true); } catch (e) { } }
      try { wallet = await getWallet(); } catch (e) { }
      qty = Math.min(want, Math.max(0, heldOf(s) - base));
      if (qty < inst.minOrderQty || qty * livePx < 1) { console.log(`[NOT FILLED] ${s}: buy order was not filled, cancelled`); return null; }
      cost = qty * livePx;
      try {
        await ensureStop(inst, own0 + qty, stop);
        split = split && (await botStops(inst, stop)).length - stops0 > 1; // هدف لكل نصف على المنصة
      }
      catch (e) {
        console.warn(`[NO STOP] ${s}: could not place a stop (${e.message}), selling back`);
        try {
          if (own0) {
            // الشراء الثاني: نبيع الجزء غير المحمي منه فقط، ولا نلمس أوامر الشراء الأول
            const cov = (await botStops(inst, stop)).reduce((a, o) => a + Number(o.leavesQty || o.qty || 0), 0), un = Math.min(qty, Math.max(0, own0 + qty - cov));
            await placeSpotSell(inst, un, 'تعذر وضع الوقف للشراء الثاني');
            wallet = await getWallet(); qty -= un; cost = qty * livePx;
            if (qty < inst.minOrderQty || cost < 1) return null;
          } else {
            await placeSpotSell(inst, qty, 'تعذر وضع الوقف', stop);
            wallet = await getWallet(); st.cool[s] = now; saveState(st); return null;
          }
        }
        catch (e2) { console.warn(`[SELL WARN] ${s}: ${e2.message}, will retry next hour`); }
      }
    } else wallet.usdtFree -= cost;
    return { cost, qty, base, split, ord1, ord2 };
  };

  // 5) إدارة الصفقات السريعة المفتوحة. كل صفقة تحمل هدفها ووقفها ومدتها من وقت الدخول
  for (const sym of Object.keys(st.pos)) {
    const p = st.pos[sym], inst = instMap[sym], livePx = pxOf(sym);
    if (!inst || !(livePx > 0)) continue;
    const holdH = p.holdH || 72, timeWhy = p.tp > 0 ? `وقف زمني ${holdH}س` : `بيع بالوقت بعد ${holdH}س (الخطة)`;
    const beFloor = p.beStop || (p.e + WEAK.beATR * (p.atr || 0));
    const pctAt = x => p.hit1 ? 0.5 * (p.tp1 / p.e - 1) * 100 + 0.5 * (x / p.e - 1) * 100 : (x / p.e - 1) * 100;

    if (LIVE && API_KEY) {
      const own = Math.max(0, heldOf(sym) - (p.base || 0));
      if (own < inst.minOrderQty || own * livePx < 1) {
        // أُغلقت على المنصة بأمر الهدف أو الوقف: نسجل الأقرب للسعر الحالي منهما
        const x = p.tp > 0 && Math.abs(livePx - p.tp) < Math.abs(livePx - p.stop) ? p.tp : p.stop;
        const pct = x === p.tp && p.split && !p.hit1 ? 50 * (p.tp1 / p.e + p.tp / p.e - 2) : pctAt(x);
        console.log(`[RECONCILED CLOSED] ${sym} (closed on exchange OCO TP/SL) ~${pct.toFixed(2)}%`);
        closeTrade(sym, p, pct, x, p.hit1 ? 'أُغلقت بعد جني الهدف 1 (TP/SL)' : 'أُغلقت على المنصة (TP/SL)');
        st.cool[sym] = now;
        if (pct < -1.5) st.coolLoss[sym] = now;
        delete st.pos[sym];
        saveState(st);
        continue;
      }
      // تحقق الهدف 1 على المنصة (بيع النصف): ارفع الوقف فوق الدخول
      if (p.split && !p.hit1 && own <= (p.q0 || p.qty) * 0.65) {
        p.hit1 = true;
        p.qty = own;
        p.cost = (p.cost0 || p.cost) * 0.5;
        p.stop = Math.max(p.stop, beFloor);
        console.log(`[PROFIT LOCKED] ${sym}: 50% banked at TP1 (${p.tp1?.toFixed(6)}), stop raised to ${p.stop.toFixed(6)}`);
      }
    } else if (!p.hit1 && p.split && p.tp1 && livePx >= p.tp1) {
      await placeSpotSell(inst, p.qty * 0.5, 'الهدف 1 (جني 50%)');
      const halfCost = (p.cost0 || p.cost) * 0.5;
      wallet.usdtFree += halfCost * (p.tp1 / p.e);
      p.hit1 = true;
      p.qty *= 0.5;
      p.cost = halfCost;
      p.stop = Math.max(p.stop, beFloor);
      console.log(`[DRY_RUN PROFIT LOCKED] ${sym}: 50% banked at TP1, stop raised to ${p.stop.toFixed(6)}`);
    }

    let exitWhy = null;
    if (livePx <= p.stop) exitWhy = p.hit1 ? 'قفل ربح بعد الهدف 1' : 'وقف خسارة';
    else if (p.tp > 0 && livePx >= p.tp) exitWhy = p.hit1 ? 'الهدف 2 الكامل' : 'الهدف';
    else if ((now - p.t0) / 36e5 >= holdH) exitWhy = p.hit1 ? `هدف 1 + ${timeWhy}` : timeWhy;

    if (!exitWhy && LIVE && API_KEY) {
      try { await ensureStop(inst, ownQty(sym, p), p.sl0 || p.stop); } catch (e) { console.warn(`[STOP WARN] ${sym}: ${e.message}`); }
    }
    if (exitWhy) {
      try { await placeSpotSell(inst, ownQty(sym, p), exitWhy, p.sl0 || p.stop); }
      catch (e) { console.warn(`[SELL WARN] ${sym}: ${e.message}, will retry next hour`); continue; }
      const pct = pctAt(livePx);
      closeTrade(sym, p, pct, livePx, exitWhy);
      st.cool[sym] = now;
      if (pct < -1.5) st.coolLoss[sym] = now;
      delete st.pos[sym];
      saveState(st);
      if (!LIVE) wallet.usdtFree += p.cost * (livePx / p.e);
    }
  }
  if (LIVE && API_KEY && Object.values(st.pos).some(p => p.add)) { try { wallet = await getWallet(); } catch (e) { } }
  // الشراء الثاني للارتداد: إذا نزل السعر لمستواه قبل الهدف نشتري نفس المبلغ بنفس الوقف والهدف وما بقي من المدة
  for (const sym of Object.keys(st.pos)) {
    const p = st.pos[sym], inst = instMap[sym], livePx = pxOf(sym);
    if (!p.add || !inst || !(livePx > 0)) continue;
    if (p.hit1 || livePx >= (p.tp1 || p.tp)) { p.add = 0; continue; }
    if (livePx > p.add || livePx <= p.stop + 0.3 * p.atr || st.killed) continue;
    const want = p.cost0 || p.cost, spend = Math.min(wallet.usdtFree * 0.995, budgetBase * (1 - CORE_SHARE / 2) - fastUsed(), roomUsd(), want);
    p.add = 0;
    // لازم يكون بنفس شكل الأول (هدف واحد أو هدفان) حتى تبقى متابعة الهدف 1 صحيحة
    if (spend < Math.max(want * 0.5, minUsd(inst)) || (p.split && spend < 2 * minUsd(inst))) { console.log(`[SKIP 2ND BUY] ${sym}: not enough free budget`); saveState(st); continue; }
    console.log(`[2ND BUY] ${sym}: price reached the second rebound level`);
    const r = await buyFast(sym, inst, livePx, spend, p.sl0 || p.stop, p.split ? p.tp1 : 0, p.tp, ownQty(sym, p));
    if (r) {
      p.e = (p.e * p.qty + livePx * r.qty) / (p.qty + r.qty);
      p.q0 = (p.q0 || p.qty) + r.qty; p.qty += r.qty; p.cost += r.cost; p.cost0 = want + r.cost; p.n = 2;
    }
    saveState(st);
  }
  if (LIVE && API_KEY) { try { wallet = await getWallet(); } catch (e) { } }

  // 5b) إدارة الجزء الأساسي BTC وETH (متوسط 50 يوماً اليومي)
  if (CORE_SHARE > 0 && coreData) {
    for (const sym of ['BTC', 'ETH']) {
      if (st.pos[sym]) continue; // لا تتدخل إن كانت هناك صفقة سريعة قديمة مفتوحة
      const cs = coreData[sym], inst = instMap[sym], livePx = pxOf(sym), cp = st.corePos[sym];
      if (!cs || !inst || !(livePx > 0)) continue;
      const targetUsd = coreTarget, cooling = cs.on && coreCool(coreData, now), hold = (cs.on && !cooling) || premBoost(coreData, now, cp && !cp.ma ? cp : null), ma = cs.on ? cs.ma : 0; // دخول القفزة بلا وقف سعري: يخرج بعد 10 أيام
      const buyCore = async need => {
        const spend = Math.min(wallet.usdtFree * 0.995, need, roomUsd());
        if (spend < Math.max(15, inst.minOrderAmt)) return 0;
        try { if (!(await placeSpotCoreBuy(inst, spend))) return 0; } catch (e) { console.warn(`[CORE WARN] ${sym}: ${e.message}`); return 0; }
        wallet.usdtFree -= spend;
        return spend;
      };
      const sellCore = async (qty, why) => {
        try { return await placeSpotSell(inst, qty, why); } catch (e) { console.warn(`[CORE WARN] ${sym}: ${e.message}, will retry next hour`); return null; }
      };
      if (!hold && cp) {
        if (cp.adopted) console.log(`[CORE] ${sym}: trend is off. These coins were yours before the bot, so it will not sell them.`);
        else {
          if (!(await sellCore(ownQty(sym, cp), cooling ? 'الجزء الأساسي: تبريد بعد انتهاء قوة السوق' : cp.ma ? 'الجزء الأساسي: إغلاق يومي تحت متوسط 50 يوماً' : 'الجزء الأساسي: انتهت قفزة علاوة Coinbase')) && ownQty(sym, cp) >= inst.minOrderQty) continue;
          const pnl = cp.qty * livePx - cp.cost + (cp.real || 0), pct = pnl / (cp.cost0 || cp.cost) * 100;
          st.realized = (st.realized || 0) + cp.qty * livePx - cp.cost;
          st.trades.push({ s: sym, t0: cp.t0, t1: now, e: cp.e, x: livePx, pct: +pct.toFixed(2), why: cooling ? 'خروج أساسي (تبريد بعد انتهاء القوة)' : cp.ma ? 'خروج أساسي (تحت متوسط 50ي)' : 'خروج أساسي (انتهت قفزة العلاوة)' });
          if (LIVE && API_KEY) { try { wallet = await getWallet(); } catch (e) { } }
          else wallet.usdtFree += cp.qty * livePx;
        }
        delete st.corePos[sym];
      } else if (hold && !cp && !st.killed) {
        const base = LIVE && API_KEY ? heldOf(sym) : 0, heldUsd = base * livePx;
        if (heldUsd >= targetUsd * 0.8) {
          st.corePos[sym] = { e: livePx, qty: base, cost: heldUsd, t0: now, ma, day: cs.day, core: true, adopted: true };
        } else {
          const spend = await buyCore(targetUsd - heldUsd);
          if (spend) st.corePos[sym] = { e: livePx, qty: spend / livePx, cost: spend, cost0: spend, base, t0: now, ma, day: cs.day, core: true };
        }
      } else if (cp) {
        cp.ma = ma;
        // ضبط النصيب مرة يومياً إذا ابتعد أكثر من خُمسه (مثلاً لأن صفقة قوية كانت تستخدم كاشه)
        if (!cp.adopted && cp.day !== cs.day) {
          cp.day = cs.day;
          const gap = targetUsd - (cp.qty + (cp.base || 0)) * livePx;
          if (gap >= targetUsd / 5 && !st.killed) {
            const spend = await buyCore(gap), dq = spend / livePx;
            if (spend) { cp.e = (cp.e * cp.qty + livePx * dq) / (cp.qty + dq); cp.qty += dq; cp.cost += spend; cp.cost0 = (cp.cost0 || 0) + spend; }
          } else if (gap <= -targetUsd / 5) {
            const k = Math.min(1, -gap / (cp.qty * livePx));
            if (await sellCore(Math.min(cp.qty * k, ownQty(sym, cp)), 'تخفيف الجزء الأساسي للنصيب')) {
              const net = cp.qty * k * livePx, gain = net - cp.cost * k;
              st.realized = (st.realized || 0) + gain; cp.real = (cp.real || 0) + gain;
              cp.qty *= 1 - k; cp.cost *= 1 - k; wallet.usdtFree += net;
            }
          }
        }
      }
      saveState(st);
    }
  }

  // 6) فحص فرص الشراء السريعة كل ساعة على آخر 4 ساعات مغلقة (مطابق للموقع index.html والوكلاء tools/agents.js)
  // «هبطة» تدخل فوراً، وكل إشارة غيرها لازم تثبت شروطها ساعتين ورا بعض
  const isNewH = latestH > (st.lastH || 0);
  const sigOk = (q, m) => !!(q && (q.dip || q.reb || (q.qual && q.alpha >= m.minAlpha)));
  const isSure = (b4, s, sn) => {
    const q = sn && sn.Q[s]; if (!sigOk(q, sn.m)) return false;
    if (q.dip) return true;
    const prev = snapAt(b4 - 36e5);
    return !!(prev && sigOk(prev.Q[s], prev.m));
  };
  const candidates = [], waiting = [];
  for (const s of snap.order) {
    if (CORE_SHARE > 0 && (s === 'BTC' || s === 'ETH')) continue;
    const q = snap.Q[s];
    if (!sigOk(q, snap.m)) continue;
    const ic = intel && intel.coins ? intel.coins[s] : null;
    if (ic && ic.deriv && ic.deriv.s != null && ic.deriv.s <= -35) {
      console.log(`[SKIP TRAP] ${s}: leverage trap detected on OKX derivatives (s=${ic.deriv.s})`);
      continue;
    }
    if (!isSure(latest4h, s, snap)) { waiting.push(s); continue; }
    const full = Object.keys(AGENTS).filter(k => AGENTS[k](q));
    candidates.push({ s, q, ex: !q.dip && !q.reb && (q.alpha < ALPHA_MIN || snap.m.mid), by: full.concat(Object.keys(AGENTS).filter(k => !full.includes(k) && SUPPORT[k](q))) });
  }
  // الإشارات المؤكدة من الساعات التي فاتت البوت منذ آخر تشغيل (مثلاً لو كان الجهاز مغلقاً أو عند الترقية للفحص الساعي)
  if (isNewH) for (const s of snap.order) {
    if (CORE_SHARE > 0 && (s === 'BTC' || s === 'ETH')) continue;
    if (candidates.some(x => x.s === s)) continue;
    const ic = intel && intel.coins ? intel.coins[s] : null;
    if (ic && ic.deriv && ic.deriv.s != null && ic.deriv.s <= -35) continue;
    for (let back = 1; back < LATE_H; back++) {
      const b4 = latest4h - back * 36e5, barH = b4 + 3 * 36e5, age = (now - (b4 + 144e5)) / 36e5;
      if (barH <= (st.lastH || 0) || age >= LATE_H) break;
      const sn = snapAt(b4), q = sn && sn.Q[s];
      if (!isSure(b4, s, sn)) continue;
      const validH = (sn.m.st > 0 || q.dip || q.reb) ? LATE_H : FRESH_H;
      if (age >= validH) break;
      const plan0 = sn.m.st > 0 && !q.reb ? STRONG : WEAK;
      const X = exitOf(q, plan0, q.c4), lo = X.stop, hi = X.tp1 || X.tp || Infinity, px = pxOf(s);
      const alive = px > lo + 0.3 * q.atr4 && px < hi && px / q.c4 - 1 <= (q.dip ? DIP_DRIFT : DRIFT_MAX) && !P[s].K.some(k => k[0] >= b4 + 144e5 && (k[3] <= lo || k[2] >= hi));
      if (alive) candidates.push({ s, q, ex: !q.dip && !q.reb && (q.alpha < ALPHA_MIN || sn.m.mid), by: Object.keys(AGENTS).filter(k => AGENTS[k](q)), late: true, st: sn.m.st, age });
      break;
    }
  }
  const tier = x => (x.ex ? 2 : 0) + (x.late ? 1 : 0);
  candidates.sort((a, b) => tier(a) - tier(b) || (a.late ? b.q.pri - a.q.pri : 0)); // الجديدة ثم المتأخرة، والصغيرة آخراً
  const st4 = snap.m.st;
  console.log(`Qualifying hourly signals (${candidates.length} confirmed${waiting.length ? `, ${waiting.length} waiting 2h: ${waiting.join(',')}` : ''}, strength ${st4}/2):`, candidates.slice(0, 6).map(x => `${x.s}(score=${(x.q.alpha * 1000).toFixed(1)},tbr=${(x.q.tbr6 * 100).toFixed(1)}%${x.late ? `,${x.age.toFixed(1)}h` : ''})`).join(', ') || 'none');

  if (isNewH && !st.killed) {
    const actionable = candidates.filter(({ s }) =>
      !st.pos[s] &&
      !(st.cool[s] && now - st.cool[s] < COOLDOWN_H * 36e5) &&
      !(st.coolLoss[s] && now - st.coolLoss[s] < LOSS_COOL_H * 36e5)
    );
    let freshFull = false;
    for (const { s, q, by, ex, late, st: lateSt, age } of actionable) {
      if (!late && freshFull) continue;
      const sig = late ? lateSt : st4, plan = sig > 0 && !q.reb ? STRONG : WEAK;
      // القوية تستخدم أيضاً كاش الجزء الأساسي الفاضي حتى نصف حصته، ومجموع كل شيء لا يتجاوز الميزانية
      const fastCap = budgetBase * (sig > 0 ? 1 - CORE_SHARE / 2 : 1 - CORE_SHARE);
      if (Object.keys(st.pos).length >= MAX_POS) break;
      if (ex && Object.values(st.pos).filter(p => p.st === 3).length >= EXTRA_MAX) continue;
      const slotUsd = budgetBase * STRONG_SLOT * (ex ? EXTRA_SIZE : plan.size);
      const inst = instMap[s];
      if (!inst) { console.log(`[SKIP] ${s} not listed on Bybit Spot USDT`); continue; }
      const livePx = pxOf(s);
      if (!(livePx > 0)) continue;
      const drift = livePx / q.c4 - 1;
      if (!late && (drift > (q.dip ? DIP_DRIFT : DRIFT_MAX) || (drift < -0.025 && !q.dip))) {
        console.log(`[SKIP DRIFT] ${s} livePx=${livePx} vs c4=${q.c4}`);
        continue;
      }
      if (q.atr4 * STOP_ATR / livePx < 0.006) continue;
      const spend = Math.min(wallet.usdtFree * 0.995, fastCap - fastUsed(), roomUsd(), slotUsd);
      if (spend < Math.max(slotUsd * 0.5, minUsd(inst))) {
        console.log(`[SKIP CASH] ${s}: not enough free budget for a full position`);
        if (!late) freshFull = true;
        continue;
      }
      const p0 = late || drift < -0.025 ? q.c4 : livePx; // المتأخرة، والهبطة التي كملت نزول: الوقف والهدف من سعر الإشارة كما في الموقع
      if (late) console.log(`[LATE] ${s}: confirmed signal from ${age.toFixed(1)}h ago is still valid`);
      const X = exitOf(q, plan, p0), { stop, tp1, tp } = X;
      if (livePx <= stop + 0.3 * q.atr4) { console.log(`[SKIP] ${s}: price is already near the stop`); continue; }
      const r = await buyFast(s, inst, livePx, spend, stop, tp1, tp);
      if (!r) continue;
      const { cost, qty, base, split, ord1, ord2 } = r;
      st.pos[s] = {
        e: livePx, qty, q0: qty, cost, cost0: cost, base, split, hit1: false, t0: now, atr: q.atr4, st: q.dip ? 4 : q.reb ? 5 : ex ? 3 : sig, holdH: Math.max(4, X.holdH - (late ? Math.floor(age) : 0)),
        stop, sl0: Number(roundStep(stop, inst.tickSize)), beStop: p0 + q.atr4 * WEAK.beATR, tp1: split ? tp1 : 0, tp: split || !tp1 ? tp : tp1, by,
        ...(q.reb ? { add: p0 - q.atr4 * REB_ADD } : {}),
        orderId: ord1?.orderId || null, orderId2: ord2?.orderId || null
      };
      saveState(st);
    }
    st.lastH = latestH;
    st.last4h = latest4h;
  } else if (!isNewH) {
    console.log('Same 1h candle already evaluated — checked exits & core state only.');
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
        st: bp ? bp.st : undefined,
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
      console.log(gid ? '[GIST SYNC] Updated your secret gist' : '[GIST SYNC] Created a secret gist. Open gist.github.com from your account, copy its ID and paste it in the site (محفظتي ← مزامنة بوت Bybit). The ID is not printed here because this log is public.');
    }
  } catch (e) {
    console.warn(`[GIST SYNC WARN] ${e.message}`);
  }

  saveState(st);
  console.log(`Done | core holds: ${Object.keys(st.corePos).join(', ') || 'none'} | fast positions: ${Object.keys(st.pos).join(', ') || 'none'} | closed trades: ${st.trades.length}`);
})();
