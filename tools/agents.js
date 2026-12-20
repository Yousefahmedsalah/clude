// وكلاء تداول ورقي (محاكاة فقط) — لا مفاتيح API ولا أموال حقيقية.
// node tools/agents.js            -> تحديث الحالة من أسعار Binance الحية (يُستدعى كل ساعة)
// node tools/agents.js --replay   -> إعادة تشغيل على بيانات data/*.json (اختبار تاريخي)
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
const STATE = path.join(ROOT, 'data', 'agents.json');
const COINS = ['BTC','ETH','SOL','XRP','NEAR','ADA','LINK','DOT','LTC','XLM','ATOM','BCH','UNI'];
const START = 1000, FEE = 0.001, SLIP = 0.0005, MAXPOS = 3;

// ---------- مؤشرات ----------
const ema = (a, n) => { const k = 2 / (n + 1); let e = a[0]; const o = [e]; for (let i = 1; i < a.length; i++) { e = a[i] * k + e * (1 - k); o.push(e); } return o; };
const sma = (a, n, i) => { let s = 0; for (let j = i - n + 1; j <= i; j++) s += a[j]; return s / n; };
const sd = (a, n, i) => { const m = sma(a, n, i); let s = 0; for (let j = i - n + 1; j <= i; j++) s += (a[j] - m) ** 2; return Math.sqrt(s / n); };
function rsi(c, n, i) { let g = 0, l = 0; for (let j = i - n + 1; j <= i; j++) { const d = c[j] - c[j - 1]; d > 0 ? g += d : l -= d; } return l === 0 ? 100 : 100 - 100 / (1 + g / l); }
function atr(K, n, i) { let s = 0; for (let j = i - n + 1; j <= i; j++) s += Math.max(K[j][2] - K[j][3], Math.abs(K[j][2] - K[j - 1][4]), Math.abs(K[j][3] - K[j - 1][4])); return s / n; }

// ---------- الوكلاء: كل وكيل يقرر الدخول، والخروج يديره الحارس ----------
// ctx: {K: شموع العملة, i: الفهرس, E50,E200: EMA, btcUp: اتجاه بيتكوين اليومي صاعد}
const AGENTS = {
  trend: { name: 'تتبّع الاتجاه', desc: 'يشتري لما السعر فوق EMA50 وهي فوق EMA200 مع شمعة صاعدة؛ يخرج لو كسر EMA50 أو وقف متحرك 3×ATR',
    entry: c => { const { K, i, E50, E200 } = c, cl = K[i][4]; return cl > E50[i] && E50[i] > E200[i] && cl > K[i - 24][4] && rsi(K.map(x => x[4]), 14, i) < 72 ? { stopATR: 3 } : null; },
    exit: c => c.K[c.i][4] < c.E50[c.i] },
  meanrev: { name: 'ارتداد من القاع', desc: 'يشتري لما RSI<28 والسعر تحت حزام بولينجر السفلي مع شمعة تأكيد (خضراء أو ذيل سفلي طويل)؛ يخرج عند RSI>50 أو بعد 48 ساعة أو وقف 2.5×ATR',
    entry: c => { const { K, i } = c, cl = K.map(x => x[4]); const m = sma(cl, 20, i), s = sd(cl, 20, i); return rsi(cl, 14, i) < 28 && cl[i] < m - 2 * s && (K[i][4] > K[i][1] || (Math.min(K[i][1], K[i][4]) - K[i][3]) >= 0.5 * (K[i][2] - K[i][3])) ? { stopATR: 2.5, maxHold: 48 } : null; }, // شمعة تأكيد خضراء بدل شراء السكين الساقطة
    exit: c => rsi(c.K.map(x => x[4]), 14, c.i) > 50 },
  breakout: { name: 'اختراق بحجم', desc: 'يشتري لما السعر يكسر أعلى 48 ساعة بحجم >1.5× المتوسط؛ وقف متحرك 2×ATR',
    entry: c => { const { K, i } = c; let hh = 0, v = 0; for (let j = i - 48; j < i; j++) { hh = Math.max(hh, K[j][2]); v += K[j][5]; } v /= 48; return K[i][4] > hh && K[i][5] > 1.5 * v ? { stopATR: 2 } : null; },
    exit: () => false },
  momentum: { name: 'زخم نسبي', desc: 'يشتري أقوى عملة أداءً خلال 7 أيام بشرط اتجاه بيتكوين صاعد؛ يخرج لو خرجت من الأقوى 4 أو انقلب بيتكوين',
    entry: c => c.btcUp && c.rank <= 2 && c.ret7 > 0 ? { stopATR: 3.5 } : null,
    exit: c => !c.btcUp || c.rank > 4 },
};


// دعم مخفّف: وكيل «لا يعترض» على العملة بشروط أخف من إشارته الكاملة
const SUPPORT = {
  trend: c => { const { K, i, E50 } = c; return K[i][4] > E50[i]; },
  meanrev: c => rsi(c.K.map(x => x[4]), 14, c.i) < 40,
  breakout: c => { const { K, i } = c; let hh = 0; for (let j = i - 24; j < i; j++) hh = Math.max(hh, K[j][2]); return K[i][4] > hh * 0.99; },
  momentum: c => c.rank <= 5 && c.ret7 > -0.05,
};
// ---------- المحرك ----------
function newState() { const a = {}; for (const k in AGENTS) a[k] = { cash: START, pos: {}, trades: [], eq: [] }; return { start: START, t: 0, agents: a, bench: { eq: [] }, v: 1 }; }

function prep(H) { const P = {}; for (const s of COINS) { const K = H[s]; if (!K || K.length < 260) continue; const c = K.map(x => x[4]); P[s] = { K, E50: ema(c, 50), E200: ema(c, 200), idx: new Map(K.map((x, i) => [x[0], i])) }; } return P; }

function step(st, P, t) {
  const I = {}; for (const s in P) { const i = P[s].idx.get(t); if (i != null && i > 200) I[s] = i; }
  const syms = Object.keys(I); if (syms.length < 8) return false;
  const px = s => P[s].K[I[s]][4];
  const ret7 = {}; for (const s of syms) ret7[s] = px(s) / P[s].K[I[s] - 168][4] - 1;
  const order = syms.slice().sort((a, b) => ret7[b] - ret7[a]);
  const bi = I.BTC, btcUp = bi ? P.BTC.K[bi][4] > P.BTC.E200[bi] && P.BTC.K[bi][4] > P.BTC.K[bi - 24][4] : false;
  for (const k in AGENTS) {
    const A = st.agents[k], def = AGENTS[k];
    // 1) الحارس: وقف الخسارة / الوقف المتحرك / وقت أقصى / شرط خروج الوكيل
    for (const s of Object.keys(A.pos)) {
      if (!(s in I)) continue; const p = A.pos[s], i = I[s], K = P[s].K[i], ctx = { K: P[s].K, i, E50: P[s].E50, E200: P[s].E200, btcUp, rank: order.indexOf(s) + 1, ret7: ret7[s] };
      p.hi = Math.max(p.hi, K[2]); p.stop = Math.max(p.stop, p.hi - p.atr * p.stopATR);
      let exitPx = null, why = '';
      if (K[3] <= p.stop) { exitPx = Math.min(p.stop, K[1]); why = 'وقف خسارة'; }
      else if (p.maxHold && (t - p.t0) / 36e5 >= p.maxHold) { exitPx = K[4]; why = 'انتهى الوقت'; }
      else if (def.exit(ctx)) { exitPx = K[4]; why = 'إشارة خروج'; }
      if (exitPx != null) { const net = p.q * exitPx * (1 - SLIP) * (1 - FEE); A.cash += net; A.trades.push({ s, t0: p.t0, t1: t, e: +p.e.toFixed(6), x: +exitPx.toFixed(6), pnl: +(net - p.cost).toFixed(2), pct: +((net / p.cost - 1) * 100).toFixed(2), why }); delete A.pos[s]; }
    }
    // 2) الدخول
    let eqNow = A.cash; for (const s in A.pos) eqNow += A.pos[s].q * (s in I ? px(s) : A.pos[s].e);
    for (const s of order) {
      if (A.pos[s] || Object.keys(A.pos).length >= MAXPOS) continue;
      const i = I[s], ctx = { K: P[s].K, i, E50: P[s].E50, E200: P[s].E200, btcUp, rank: order.indexOf(s) + 1, ret7: ret7[s] };
      const sig = def.entry(ctx); if (!sig) continue;
      const amt = Math.min(A.cash, eqNow / MAXPOS); if (amt < 20) continue;
      const e = px(s) * (1 + SLIP), q = amt * (1 - FEE) / e, a = atr(P[s].K, 14, i);
      A.cash -= amt; A.pos[s] = { q, e, cost: amt, t0: t, hi: e, atr: a, stopATR: sig.stopATR, stop: e - a * sig.stopATR, maxHold: sig.maxHold || 0 };
    }
    let eq = A.cash; for (const s in A.pos) eq += A.pos[s].q * (s in I ? px(s) : A.pos[s].e);
    if (t % 36e5 === 0 && new Date(t).getUTCHours() % 4 === 0) A.eq.push([t, +eq.toFixed(2)]);
  }
  // مرجع المقارنة: شراء وحيازة متساوي على كل العملات من أول لحظة
  const B = st.bench; if (!B.base) B.base = {}; for (const s of syms) if (!B.base[s]) B.base[s] = px(s);
  let r = 0; for (const s of syms) r += px(s) / B.base[s]; if (new Date(t).getUTCHours() % 4 === 0) B.eq.push([t, +(START * r / syms.length).toFixed(2)]);
  if (st.team) teamStep(st, P, I, t, s => ({ K: P[s].K, i: I[s], E50: P[s].E50, E200: P[s].E200, btcUp, rank: order.indexOf(s) + 1, ret7: ret7[s] }), btcUp, ret7);
  st.t = t; return true;
}


// ---------- حساب «الفريق»: يتداول فقط عند اتفاق الوكلاء + فلاتر تحليل إضافية ----------
const TEAM = { volRef: 0.02, start: 1000, minVotes: 2, // إشارة كاملة من وكيل + دعم مخفّف من وكيل آخر على الأقل
    maxPos: 3, slot: 0.25, rr: 1.5, stopATR: 2.5, holdH: 72, cooldownH: 24 };
function newTeam(t0) { return { cash: TEAM.start, start: TEAM.start, pos: {}, trades: [], eq: [], t0, cool: {} }; }
function teamStep(st, P, I, t, ctxOf, btcUp, ret7) {
  const T = st.team; if (!T || t <= T.t0) return;
  const px = s => P[s].K[I[s]][4];
  // خروج
  for (const s of Object.keys(T.pos)) {
    if (!(s in I)) continue; const p = T.pos[s], K = P[s].K[I[s]]; let x = null, why = '';
    if (K[3] <= p.stop) { x = Math.min(p.stop, K[1]); why = 'وقف خسارة'; }
    else if (K[2] >= p.tp) { x = Math.max(p.tp, K[1]); why = 'الهدف'; }
    else if ((t - p.t0) / 36e5 >= TEAM.holdH) { x = K[4]; why = 'وقف زمني 72س'; }
    if (x != null) { const net = p.q * x * (1 - SLIP) * (1 - FEE); T.cash += net; T.trades.push({ s, t0: p.t0, t1: t, e: +p.e.toFixed(6), x: +x.toFixed(6), pnl: +(net - p.cost).toFixed(2), pct: +((net / p.cost - 1) * 100).toFixed(2), why, by: p.by, stop: p.stop, tp: p.tp }); T.cool[s] = t; delete T.pos[s]; }
  }
  // دخول: تصويت الوكلاء
  const btc24 = I.BTC ? P.BTC.K[I.BTC][4] / P.BTC.K[I.BTC - 24][4] - 1 : 0;
  const cand = [];
  for (const s of Object.keys(I)) {
    if (T.pos[s] || (T.cool[s] && t - T.cool[s] < TEAM.cooldownH * 36e5)) continue;
    const ctx = ctxOf(s), full = Object.keys(AGENTS).filter(k => AGENTS[k].entry(ctx)); if (!full.length) continue;
    const by = full.concat(Object.keys(AGENTS).filter(k => !full.includes(k) && SUPPORT[k](ctx))); if (by.length < TEAM.minVotes) continue;
    const i = I[s], K = P[s].K, cl = K.map(x => x[4]), r = rsi(cl, 14, i);
    // تحليل إضافي (دروس الاختبار التاريخي): لا مطاردة بعد صعود >10% أسبوع، لا تشبّع شراء، لا دخول وبيتكوين ينهار
    if (ret7[s] > 0.10 || r >= 74 || btc24 <= -0.05) continue;
    const a = atr(K, 14, i), e = px(s) * (1 + SLIP), stop = e - a * TEAM.stopATR, tp = e + (e - stop) * TEAM.rr;
    if ((e - stop) / e < 0.006) continue; // وقف ضيق جداً = ضجيج
    cand.push({ s, by, stop, tp, e, score: full.length * 20 + by.length * 10 + (ret7[s] > 0 ? 1 : 0) });
  }
  cand.sort((a, b) => b.score - a.score);
  let eq = T.cash; for (const s in T.pos) eq += T.pos[s].q * (s in I ? px(s) : T.pos[s].e);
  for (const c of cand) {
    if (Object.keys(T.pos).length >= TEAM.maxPos) break;
    const f = Math.min(1.5, Math.max(0.4, TEAM.volRef / ((c.e - c.stop) / c.e))); // حجم أصغر للعملات المتذبذبة
    const amt = Math.min(T.cash, eq * TEAM.slot * f); if (amt < 20) break;
    const q = amt * (1 - FEE) / c.e; T.cash -= amt; T.pos[c.s] = { q, e: c.e, cost: amt, t0: t, stop: c.stop, tp: c.tp, by: c.by };
  }
  eq = T.cash; for (const s in T.pos) eq += T.pos[s].q * (s in I ? px(s) : T.pos[s].e);
  if (new Date(t).getUTCMinutes() === 0) T.eq.push([t, +eq.toFixed(2)]);
}

function summary(st) {
  const out = {};
  for (const k in st.agents) {
    const A = st.agents[k], T = A.trades, w = T.filter(x => x.pnl > 0), l = T.filter(x => x.pnl <= 0);
    const eq = A.eq.length ? A.eq[A.eq.length - 1][1] : START; let pk = START, dd = 0; for (const [, v] of A.eq) { pk = Math.max(pk, v); dd = Math.max(dd, 1 - v / pk); }
    out[k] = { name: AGENTS[k].name, equity: eq, ret: +((eq / START - 1) * 100).toFixed(1), trades: T.length, win: T.length ? Math.round(w.length / T.length * 100) : 0, avgW: w.length ? +(w.reduce((a, x) => a + x.pct, 0) / w.length).toFixed(2) : 0, avgL: l.length ? +(l.reduce((a, x) => a + x.pct, 0) / l.length).toFixed(2) : 0, maxDD: +(dd * 100).toFixed(1), open: Object.keys(A.pos).length };
  }
  const b = st.bench.eq; out.bench = { name: 'شراء وحيازة (مرجع)', ret: b.length ? +((b[b.length - 1][1] / START - 1) * 100).toFixed(1) : 0 };
  return out;
}

// ---------- جلب الأسعار ----------
async function fetchK(sym) {
  const hosts = ['https://data-api.binance.vision', 'https://api.binance.com'];
  for (const h of hosts) { try { const r = await fetch(`${h}/api/v3/klines?symbol=${sym}USDT&interval=1h&limit=1000`); if (!r.ok) continue; const j = await r.json(); return j.map(x => [x[0], +x[1], +x[2], +x[3], +x[4], +x[5], +x[9]]); } catch (e) { } }
  return null;
}

(async () => {
  const replay = process.argv.includes('--replay');
  let H = {};
  if (replay) { for (const s of COINS) H[s] = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', s + '.json'), 'utf8')); }
  else { for (const s of COINS) { const K = await fetchK(s); if (K) H[s] = K.slice(0, -1); } } // آخر شمعة غير مغلقة تُهمل
  const P = prep(H);
  const ref = P.BTC; if (!ref) { console.error('no BTC data'); process.exit(1); }
  let st = (!replay && fs.existsSync(STATE)) ? JSON.parse(fs.readFileSync(STATE, 'utf8')) : newState();
  if (!st.team) st.team = newTeam(replay ? ref.K[ref.K.length - 1501][0] : ref.K[ref.K.length - 1][0]);
  const times = ref.K.map(x => x[0]).filter(t => t > st.t);
  const from = replay ? times.length - 1500 : 0;
  let n = 0; for (let j = Math.max(0, from); j < times.length; j++) if (step(st, P, times[j])) n++;
  for (const k in st.agents) { const A = st.agents[k]; A.trades = A.trades.slice(-300); A.eq = A.eq.slice(-1500); }
  st.bench.eq = st.bench.eq.slice(-1500); st.team.trades = st.team.trades.slice(-300); st.team.eq = st.team.eq.slice(-1500); st.upd = Date.now(); st.summary = summary(st);
  st.agentInfo = Object.fromEntries(Object.entries(AGENTS).map(([k, v]) => [k, { name: v.name, desc: v.desc }]));
  console.log(`processed ${n} candles`); console.table(st.summary); { const T = st.team; let e = T.cash; for (const k in T.pos) e += T.pos[k].cost; console.log('TEAM trades', T.trades.length, 'wins', T.trades.filter(x => x.pnl > 0).length, 'open', Object.keys(T.pos).length, 'cash', T.cash.toFixed(0), 'pnl closed', T.trades.reduce((a, x) => a + x.pnl, 0).toFixed(1)); }
  if (replay) fs.writeFileSync(path.join(ROOT, 'data', 'agents-replay.json'), JSON.stringify(st.summary, null, 1));
  else { fs.writeFileSync(STATE, JSON.stringify(st)); }
})();
