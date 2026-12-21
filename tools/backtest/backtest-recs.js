// اختبار تاريخي مستقل (Walk-Forward بدون تسريب مستقبلي ولا حاجة لـ Playwright) لمحرك التوصيات الكمي متعدد العوامل.
// الاستخدام:
//   HIST=hist node tools/backtest/backtest-recs.js   -> يختبر على 14,000 ساعة (19 شهراً) لو وُجد مجلد hist/
//   node tools/backtest/backtest-recs.js             -> يختبر تلقائياً على hist/ إن وُجد وإلا على data/ (2,000 ساعة)
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const COINS = [
  'BTC','ETH','SOL','XRP','NEAR','ADA','LINK','DOT','LTC','XLM','ATOM','BCH','UNI','AVAX',
  'ALGO','HBAR','GRT','SUI','APT','ARB','OP','RENDER','FET','ICP','FIL','VET','STX','SEI'
];
const dir = process.env.HIST || (fs.existsSync(path.join(ROOT, 'hist', 'BTC.json')) ? path.join(ROOT, 'hist') : path.join(ROOT, 'data'));
const FEE = 0.001, SLIP = 0.0005;

function sma(a, p) {
  const o = new Array(a.length).fill(NaN); let s = 0;
  for (let i = 0; i < a.length; i++) { s += a[i]; if (i >= p) s -= a[i - p]; if (i >= p - 1) o[i] = s / p; }
  return o;
}
function ema(a, p) {
  const o = new Array(a.length).fill(NaN), k = 2 / (p + 1);
  if (a.length < p) return o;
  let s = 0; for (let i = 0; i < p; i++) s += a[i];
  o[p - 1] = s / p;
  for (let i = p; i < a.length; i++) o[i] = a[i] * k + o[i - 1] * (1 - k);
  return o;
}
function rsi(c, p = 14) {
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
function atr(C, p = 14) {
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

const H = {}, S4 = {};
for (const s of COINS) {
  const fp = path.join(dir, s + '.json');
  if (!fs.existsSync(fp)) continue;
  const K = JSON.parse(fs.readFileSync(fp, 'utf8'));
  H[s] = K;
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
  S4[s] = {
    B, map: new Map(B.map((x, i) => [x.t, i])), c, v, lr, hasTB, tbr,
    tbr12: sma(tbr, 12), e50: ema(c, 50), e200: ema(c, 200), vma20: sma(v, 20),
    rsi14: rsi(c, 14), atr14: atr(B, 14), gk6: sma(gk, 6), gk30: sma(gk, 30)
  };
}

function runWalkForward(mode, opt = {}) {
  const { alphaMin = 0.010, maxPos = 5, slot = 0.22, stopATR = 2.8, tpATR = 2.6, holdBars = 15, coolBars = 2 } = opt;
  const ref = S4.BTC.B;
  let cash = 1000, peak = 1000, dd = 0;
  const pos = {}, cool = {}, trades = [];
  const startIdx = Math.max(210, ref.length > 1000 ? 500 : 210);
  const midT = ref[Math.floor((startIdx + ref.length) / 2)].t;

  for (let ri = startIdx; ri < ref.length; ri++) {
    const t = ref[ri].t;
    // 1) إدارة الخروج على شموع 4 ساعات (فحص الوقف والهدف الفعالين أولاً ثم رفع الوقف المتحرك نهاية الشمعة)
    for (const s of Object.keys(pos)) {
      const A = S4[s], i = A.map.get(t); if (i == null) continue;
      const p = pos[s], b = A.B[i];
      let x = null;
      if (b.l <= p.stop) x = Math.min(p.stop, b.o);
      else if (b.h >= p.tp) x = Math.max(p.tp, b.o);
      else if (ri - p.ri0 >= p.hold) x = b.c;
      if (x != null) {
        const net = p.q * x * (1 - SLIP) * (1 - FEE);
        cash += net;
        trades.push({ s, t, pct: (net / p.cost - 1) * 100, pnl: net - p.cost });
        cool[s] = ri;
        delete pos[s];
      } else {
        if (b.h > p.hi) p.hi = b.h;
        if (p.trail && p.hi >= p.e + 2.0 * p.atr) p.stop = Math.max(p.stop, p.hi - 1.4 * p.atr);
      }
    }
    // 2) حساب عوامل السوق المقطعية
    let n = 0, r6 = 0, r12 = 0, r18 = 0, gk6 = 0, gk30 = 0, abv50 = 0, vrSum = 0;
    const idx = {};
    for (const s in S4) {
      const A = S4[s], i = A.map.get(t);
      if (i == null || i < 205 || !isFinite(A.gk30[i]) || !isFinite(A.e50[i])) continue;
      idx[s] = i;
      const ci = A.c[i];
      n++; r6 += ci / A.c[i - 6] - 1; r12 += ci / A.c[i - 12] - 1; r18 += ci / A.c[i - 18] - 1;
      gk6 += A.gk6[i]; gk30 += A.gk30[i]; if (ci > A.e50[i]) abv50++;
      let v1 = 0, v4 = 0;
      for (let j = i - 23; j <= i; j++) v1 += A.lr[j] ** 2;
      for (let j = i - 20; j <= i; j++) v4 += (A.lr[j] + A.lr[j - 1] + A.lr[j - 2] + A.lr[j - 3]) ** 2;
      vrSum += (v4 / 21) / (4 * (v1 / 24) || 1e-9);
    }
    if (n < 8) continue;
    const m = { r6: r6 / n, r12: r12 / n, r18: r18 / n, vt: Math.sqrt((gk6 / n) / ((gk30 / n) || 1e-9)), b50: abv50 / n, vr: vrSum / n };
    const cand = [];
    for (const s in idx) {
      if (pos[s] || (cool[s] != null && ri - cool[s] < coolBars)) continue;
      const A = S4[s], i = idx[s], b = A.B[i], bp = A.B[i - 1], c4 = b.c, atr4 = A.atr14[i];
      if (!(atr4 > 0)) continue;
      if (mode === 'old') {
        // القواعد التقليدية السابقة: عملات الـ 13 الأصلية + اتجاه فوق EMA50/EMA200 + عدم صعود >10% في 7 أيام + RSI < 72
        if (COINS.indexOf(s) >= 13) continue;
        const r7d = i >= 42 ? c4 / A.c[i - 42] - 1 : 0;
        if (c4 > A.e50[i] && A.e50[i] > (A.e200[i] || 0) && r7d <= 0.10 && A.rsi14[i] >= 45 && A.rsi14[i] < 72 && c4 > b.o) {
          cand.push({ s, score: A.rsi14[i], c4, atr4, stp: 2.0, tp: 3.0, hold: 18, trail: false });
        }
      } else {
        const bullBar = c4 > b.o, bos = c4 > bp.h ? 1 : 0;
        const cr6 = c4 / A.c[i - 6] - 1, cr12 = c4 / A.c[i - 12] - 1, cr18 = c4 / A.c[i - 18] - 1;
        const idioDump = (cr18 - m.r18) < -0.07 && m.r18 > -0.02;
        if (!bullBar || idioDump || A.rsi14[i] >= 76) continue;
        const relVol = Math.log((b.v / (A.vma20[i] || 1)) + 0.1);
        const resid24 = cr6 - m.r6;
        const flowAccel = A.hasTB && isFinite(A.tbr12[i]) ? (A.tbr[i] - A.tbr12[i]) : 0;
        let alpha = -0.005 + 0.021 * (m.vt - 1) - 0.026 * m.r18 + 0.003 * relVol + 0.012 * resid24 + 0.003 * bos + 0.008 * flowAccel;
        if (bos && m.r12 < -0.025 && (cr12 < -0.085 || cr18 < -0.105)) alpha += 0.010;
        if (m.vr > 1.08 && m.b50 >= 0.55 && resid24 > 0.02 && bos && A.rsi14[i] >= 50 && A.rsi14[i] <= 68 && (!A.hasTB || flowAccel >= 0.005)) alpha += 0.009;
        if (alpha >= alphaMin) cand.push({ s, score: alpha, c4, atr4, stp: stopATR, tp: tpATR, hold: holdBars, trail: true });
      }
    }
    cand.sort((a, b) => b.score - a.score);
    let eq = cash; for (const s in pos) { const i = idx[s]; eq += pos[s].q * (i != null ? S4[s].c[i] : pos[s].e); }
    for (const c of cand) {
      if (Object.keys(pos).length >= (mode === 'old' ? 3 : maxPos)) break;
      const amt = Math.min(cash, eq * (mode === 'old' ? 0.25 : slot)); if (amt < 20) break;
      const e = c.c4 * (1 + SLIP), q = amt * (1 - FEE) / e;
      cash -= amt;
      pos[c.s] = { q, e, cost: amt, ri0: ri, hi: e, atr: c.atr4, stop: e - c.stp * c.atr4, tp: e + c.tp * c.atr4, hold: c.hold, trail: c.trail };
    }
    eq = cash; for (const s in pos) { const i = idx[s]; eq += pos[s].q * (i != null ? S4[s].c[i] : pos[s].e); }
    if (eq > peak) peak = eq;
    dd = Math.max(dd, 1 - eq / peak);
  }
  let eqEnd = cash;
  for (const s in pos) eqEnd += pos[s].q * S4[s].c[S4[s].c.length - 1];
  const w = trades.filter(x => x.pct > 0), l = trades.filter(x => x.pct <= 0);
  const gp = w.reduce((a, x) => a + x.pnl, 0), gl = -l.reduce((a, x) => a + x.pnl, 0);
  const h1 = trades.filter(x => x.t < midT), h2 = trades.filter(x => x.t >= midT);
  const wr = a => a.length ? (a.filter(x => x.pct > 0).length / a.length * 100).toFixed(1) + '%' : '-';
  return {
    n: trades.length, win: trades.length ? +(w.length / trades.length * 100).toFixed(1) : 0,
    pf: +(gl > 0 ? gp / gl : 99).toFixed(2), ret: +((eqEnd / 1000 - 1) * 100).toFixed(1),
    dd: +(dd * 100).toFixed(1), h1: `${h1.length} (${wr(h1)})`, h2: `${h2.length} (${wr(h2)})`
  };
}

if (require.main === module) {
  console.log(`مصدر البيانات: ${dir} (${Object.keys(S4).length} عملة، ${S4.BTC.B.length} شمعة 4 ساعات مغلقة)`);
  const oldRes = runWalkForward('old');
  const quantBalanced = runWalkForward('quant', { alphaMin: 0.010, maxPos: 5, slot: 0.22 });
  const quantHighConv = runWalkForward('quant', { alphaMin: 0.011, maxPos: 4, slot: 0.25 });
  console.table({ 'القواعد التقليدية (13 عملة)': oldRes, 'المحرك الكمي المتوازن (28 عملة · α≥1.0%)': quantBalanced, 'المحرك الكمي عالي الانتقائية (28 عملة · α≥1.1%)': quantHighConv });
  const startIdx = Math.max(210, S4.BTC.B.length > 1000 ? 500 : 210), t0 = S4.BTC.B[startIdx].t;
  const bh = Object.keys(S4).map(s => { const A = S4[s], i0 = A.B.findIndex(x => x.t >= t0); return i0 >= 0 ? A.c[A.c.length - 1] / A.c[i0] : 1; });
  console.log('مرجع الشراء والحيازة المتساوي (28 عملة):', ((bh.reduce((a, b) => a + b, 0) / bh.length - 1) * 100).toFixed(1) + '%');
}
module.exports = { runWalkForward, S4, COINS };
