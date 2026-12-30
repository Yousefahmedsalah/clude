// وكلاء تداول ورقي كمي (محاكاة فقط على 28 عملة فورية) — لا مفاتيح API ولا أموال حقيقية.
// node tools/agents.js            -> تحديث الحالة من أسعار Binance الحية (يُستدعى كل ساعة، ولو تأخر يعوّض كل ساعة فاتت بسعر إغلاقها)
// node tools/agents.js --reset    -> تصفير جميع الوكلاء وحساب الفريق على ميزانية 500$ والبدء من اللحظة الحالية
// node tools/agents.js --replay   -> إعادة تشغيل على بيانات data/*.json (أو HIST_DIR=hist للاختبار الكامل)
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
const STATE = path.join(ROOT, 'data', 'agents.json');
const CORE_FILE = path.join(ROOT, 'data', 'core.json');
const INTEL_FILE = path.join(ROOT, 'data', 'intel.json');
const COINS = [
  'BTC','ETH','SOL','XRP','NEAR','ADA','LINK','DOT','LTC','XLM','ATOM','BCH','UNI','AVAX',
  'ALGO','HBAR','GRT','SUI','APT','ARB','OP','RENDER','FET','ICP','FIL','VET','STX','SEI'
];
const START = 500, FEE = 0.001, SLIP = 0.0005, MAXPOS = 4, ALPHA_MIN = 0.008, VOL_RANK_MAX = 0.67, CLV_MIN = 0.55, TBR6_MIN = 0.495;
// قوة الإشارة (v10): شرطان لحالة السوق، وكل شرط متحقق = درجة. القوة تحدد الحجم والهدف والمدة لكل الوكلاء والفريق.
// نفس الأرقام في index.html وtools/bybit-bot.js وtools/backtest/plan.js، فغيّرها في الأربعة معاً.
const BTC30_MIN = 0.10, PREM_MIN = 0.75;
// v5: PERP_MIN حد علاوة العقود الدائمة للإشارة العادية. EXTRA_*: بالسوق القوي بعد تراجع (أقل من نصف العملات فوق EMA50) نقبل درجة 6 إلى 8 بحجم صغير وبحد أقصى 3 صفقات (st = 3)
const PERP_MIN = -1.5, EXTRA_MIN = 0.006, EXTRA_B50 = 0.5, EXTRA_SIZE = 0.33, EXTRA_MAX = 3;
// v6 شراء الهبطة (st = 4): متوسط العملات نزل 7% أو أكثر خلال 24 ساعة، وعلاوة Coinbase قوية جداً أو القوة 2 (v8). حجم القوية، بلا شرط شمعة خضراء ولا درجة إشارة. DIP_REL: لا نشتري عملة انهارت وحدها
const DIP_Z = 1.25, DIP_MIN = -0.07, DIP_REL = -0.15;
// v8 (m.mid): القوة 1 من علاوة Coinbase وحدها وبدرجة متوسطة (Z بين 0.75 و1.25). كانت أضعف فئة، فإشاراتها st = 3 بحجم EXTRA_SIZE وضمن حد EXTRA_MAX للفريق
// v7 ارتداد (st = 5): بالسوق العادي ومتوسط العملات نزل 25% أو أكثر خلال 7 أيام. حجم العادية، بلا شرط شمعة خضراء ولا درجة إشارة (الشرح في index.html)
const REB_MIN = -0.25;
// v9 الشراء الثاني للارتداد: أمر Limit بنفس المبلغ عند (سعر الدخول - 1.5×ATR) بنفس الوقف والهدف والمدة. يُلغى إذا وصل السعر الهدف قبله
const REB_ADD = 1.5;
// v10 (الشرح في index.html): ACC_* «تجميع» يفتح ارتداد أيضاً: متوسط العملات تحت قمة 30 يوماً بـ33% أو أكثر وعلاوة Coinbase Z ≥ 0.25. REB_B24: لا ارتداد بعد صعود BTC أكثر من 1% خلال 24 ساعة.
// CALM_VT (m.calm): تذبذب السوق 1.2× من معتاده أو أقل وBTC طالع خلال 7 أيام: القوية تصير st = 3 صغيرة (m.mid)، والعادية تُلغى. WEAK_Z: العادية تُلغى مع علاوة سالبة بوضوح
const ACC_Z = 0.25, ACC_DH = -0.33, REB_B24 = 0.01, CALM_VT = 1.2, WEAK_Z = -0.7;
const STOP_ATR = 2.8, WEAK = { tp1ATR: 2.0, tp2ATR: 3.1, beATR: 0.3, holdH: 72, size: 0.33 }, STRONG = { tpATR: 3.5, holdH: 96, size: 1 };
// v12 (الشرح في index.html): خروج «هبطة» (st 4) بلا هدف سعر، بيع الكل بعد 96 ساعة. «ارتداد» (st 5، الشراءان) هدف واحد +2.8×ATR حتى 72 ساعة. وقف الاثنتين بعيد: 6×ATR من أول شراء وبحد أقصى 40%
// CROWD_MAX «ازدحام الأفراد»: نسبة حسابات الشراء إلى البيع في عقود Binance فوق معتاد 30 يوم بأكثر من 20% (لوغاريتم .18): لا عادية ولا مساندة. الحساب في tools/core.js
const FAR = { stopATR: 6, stopMax: 0.4 }, DIP_X = { holdH: 96 }, REB_X = { tpATR: 2.8, holdH: 72 }, CROWD_MAX = 0.18;

function loadCoreFile() {
  try {
    if (fs.existsSync(CORE_FILE)) {
      const j = JSON.parse(fs.readFileSync(CORE_FILE, 'utf8'));
      if (j && j.ts && Date.now() - j.ts < 72 * 36e5) return j;
    }
  } catch (e) { }
  return null;
}

function loadIntelFile() {
  try {
    if (fs.existsSync(INTEL_FILE)) {
      const j = JSON.parse(fs.readFileSync(INTEL_FILE, 'utf8'));
      if (j && j.ts && Date.now() - j.ts <= 8 * 36e5 && j.coins) return j;
    }
  } catch (e) { }
  return null;
}

// ---------- مؤشرات قياسية (SMA-seeded EMA + Wilder RSI/ATR) ----------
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

// ---------- تجميع شموع 4 ساعات مغلقة بدون تسريب مستقبلي ----------
// off: ساعة بداية الشمعة (0 إلى 3). الأربعة معاً تعطي شمعة 4 ساعات مغلقة كل ساعة، فيفحص الوكلاء الدخول كل ساعة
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
    const off = [0, 1, 2, 3].map(o => series4h(K, o)); if (off.includes(null)) continue;
    const D = K.filter(k => (k[0] + 36e5) % 864e5 === 0).map(k => [k[0] + 36e5, k[4]]); // إغلاقات يومية 00:00 UTC للجزء الأساسي BTC/ETH عند توفر تاريخ طويل
    let coreMap = null;
    if ((s === 'BTC' || s === 'ETH') && D.length >= 52) {
      coreMap = new Map();
      const dc = D.map(x => x[1]), ma = smaArr(dc, 50);
      let on = false;
      for (let i = 49; i < D.length; i++) {
        if (!isFinite(ma[i])) continue;
        if (dc[i] > ma[i] * 1.01) on = true;
        else if (dc[i] < ma[i] * 0.99) on = false;
        coreMap.set(D[i][0], { on, ma: ma[i], c: dc[i] });
      }
    }
    P[s] = { K, idx: new Map(K.map((x, i) => [x[0], i])), off, coreMap };
  }
  return P;
}

// كل رقم يومي من core.json يُقرأ حسب الساعة نفسها، لا حسب آخر تشغيل. مهم لما نعوّض ساعات فاتت. dayRow: آخر يوم أغلق قبل now ولم يمر عليه أكثر من 3 أيام
const DAY = 864e5;
const dayRow = (hist, now) => { if (!Array.isArray(hist)) return null; for (let i = hist.length - 1; i >= 0; i--) { const age = now - (hist[i][0] + DAY); if (age >= 0) return age <= 3 * DAY ? hist[i] : null; } return null; };
const premRow = (coreFile, now) => dayRow(coreFile && coreFile.prem && coreFile.prem.hist, now); // [اليوم، Z، قفزة، تبريد]
// يوم D يُستخدم من 08:00 UTC لليوم التالي وحتى 56 ساعة بعد نهايته، وإلا null (القاعدة متوقفة)
const crowdAt = (coreFile, now) => { const L = coreFile && coreFile.crowd && coreFile.crowd.days; if (!Array.isArray(L)) return null; for (let i = L.length - 1; i >= 0; i--) { const age = now - (L[i][0] + DAY); if (age >= 8 * 36e5) return age <= 56 * 36e5 && isFinite(L[i][1]) ? +L[i][1] : null; } return null; };
const perpRow = (coreFile, b4) => {
  const p = coreFile && coreFile.perp; if (!p) return null;
  if (Array.isArray(p.hist)) for (let i = p.hist.length - 1; i >= 0; i--) if (p.hist[i][0] <= b4) return b4 - p.hist[i][0] <= DAY && isFinite(p.hist[i][1]) ? +p.hist[i][1] : null;
  return isFinite(p.med) && Math.abs(b4 - p.t) <= DAY ? +p.med : null;
};

// قفزة علاوة Coinbase: الجزء الأساسي يدخل أول 10 أيام منها ولو كان السعر تحت المتوسط (الحساب في tools/core.js)
// بلا بيانات علاوة أو بيانات أقدم من 3 أيام: لا دخول جديد، والمركز المفتوح بسببها يبقى حتى تنتهي أيامه العشرة
const premBoost = (coreFile, t, held) => { const w = premRow(coreFile, t); if (w) return !!w[2]; const p = coreFile && coreFile.prem, age = p ? t - (p.day + 864e5) : 0; return p && age <= 3 * 864e5 && age >= -2 * 864e5 ? !!p.boost : !!held && t - held.t0 < 10 * 864e5; };
// تبريد (v11): بعد انتهاء قوة السوق (BTC +10% خلال 30 يوماً أو علاوة Coinbase Z ≥ 0.75) يبقى الجزء الأساسي كاش من اليوم 2 إلى 14، ما عدا أول 10 أيام من قفزة العلاوة. الحساب في tools/core.js
// بيانات أقدم من 3 أيام: نكمل بنفس المدة المحسوبة سابقاً
const coreCool = (coreFile, t) => { const p = coreFile && coreFile.prem; const w = premRow(coreFile, t); if (w) return !!w[3]; if (!p || !p.strong) return false; const age = t - (p.day + 864e5); return age <= 3 * 864e5 && age >= -2 * 864e5 ? !!p.cool : t >= p.coolFrom && t < p.coolUntil; };
function coreStatus(P, coreFile, s, t) {
  const dayClose = Math.floor((t + 36e5) / 864e5) * 864e5;
  const cm = P[s] && P[s].coreMap;
  if (cm && cm.has(dayClose)) return cm.get(dayClose);
  const cf = coreFile && coreFile[s], w = cf && dayRow(cf.h, t + 36e5);
  if (w) return { on: !!w[1], c: w[2], ma: w[3] };
  if (cf && typeof cf.on === 'boolean' && Math.abs((t + 36e5) - (cf.day + 864e5)) <= 3 * 864e5) {
    return { on: cf.on, ma: cf.ma, c: cf.c };
  }
  return null;
}

// حساب عوامل السوق والعوامل الفردية عند إغلاق شمعة 4 ساعات تبدأ في b4 (أي ساعة)
function snapshot4h(P, b4, coreFile) {
  const o = Math.round(b4 / 36e5) % 4;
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
  const now = b4 + 144e5, w = premRow(coreFile, now);
  let pz = 0;
  if (w && isFinite(w[1])) pz = Math.max(-1.5, Math.min(1.5, +w[1]));
  else if (coreFile && coreFile.prem && isFinite(coreFile.prem.z)) {
    const age = (b4 + 144e5) - (coreFile.prem.day + 864e5);
    if (age < 0 && age >= -864e5 && coreFile.prem.z1 != null) pz = Math.max(-1.5, Math.min(1.5, +coreFile.prem.z1)); // شمعة من اليوم السابق (بعد تشغيل متأخر)
    else if (age <= 3 * 864e5 && age >= -2 * 864e5) pz = Math.max(-1.5, Math.min(1.5, +coreFile.prem.z));
  }
  const Ab = P.BTC && P.BTC.off[o], ib = Ab ? Ab.bMap.get(b4) : null;
  const bRet = k => ib != null && ib >= k ? Ab.c[ib] / Ab.c[ib - k] - 1 : null, b180 = bRet(180); // صعود BTC خلال 30 يوماً
  const perp = perpRow(coreFile, b4), crowd = crowdAt(coreFile, now); // علاوة العقود الدائمة وازدحام الأفراد (قراءة فقط)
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
    const dip = m.dip && resid24 > DIP_REL && !(qual && alpha >= ALPHA_MIN && !m.mid), reb = m.reb && resid24 > DIP_REL, mk = dip || reb; // mk: إشارة من حالة السوق كله
    // ترتيب الفريق عند تعدد الفرص: الأبعد عن قمة 30 يوماً مع شراء فوري أعلى خلال 48 ساعة
    const tbr12 = A.hasTB && isFinite(A.tbr12[i]) ? A.tbr12[i] : 0.5;
    const pri = -(c4 / hi30[s] - 1) + 4 * (tbr12 - 0.5);
    Q[s] = {
      s, c4, atr4, bullBar, bos, clv, clvOk, tbr6, tbrOk, rv, wild, crashBlock, qual, baseQual, dip, reb, mk, pri,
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

// ---------- الوكلاء الكميون الخمسة (كل وكيل متخصص في ركيزة كمية مستقلة على شموع 4 ساعات تتجدد كل ساعة) ----------
const AGENTS = {
  trend: {
    name: 'ثبات الاتجاه الكمي (VR)',
    desc: 'يدخل في طور استمرارية الاتجاه (VR > 1.06) مع إغلاق قوي للشمعة وشراء فوري مسيطر. الحجم والهدف حسب قوة السوق',
    entry: q => q.baseQual && q.bos && q.c4 > q.e50 && q.m.vr > 1.06 && q.m.b50 >= 0.45 && q.resid24 > 0.008 && q.rsi >= 48 && q.rsi <= 70 && q.alpha >= 0.008
  },
  meanrev: {
    name: 'ارتداد استنزاف السيولة',
    desc: 'يشتري انعكاس شمعة 4س بعد موجات تصفية السوق، وهبطة السوق 7% بالسوق القوي، ونزول السوق 25% خلال أسبوع أو 33% تحت قمة الشهر مع شراء أمريكي. الحجم والهدف حسب قوة السوق',
    entry: q => q.mk || q.baseQual && q.bos && (q.flushSetup || (q.m.r12 < -0.020 && (q.r12 < -0.07 || q.r18 < -0.09) && q.m.vt >= 1.08)) && q.alpha >= 0.0085
  },
  breakout: {
    name: 'اختراق التذبذب والتدفق (GK)',
    desc: 'يشتري إغلاق 4س القوي مع حجم أعلى من المعتاد وشراء فوري مسيطر. الحجم والهدف حسب قوة السوق',
    entry: q => q.baseQual && q.m.vt >= 1.04 && q.relVol > 0.05 && (!q.hasTB || q.tbr6 >= 0.498) && q.rsi < 73 && q.alpha >= 0.008
  },
  momentum: {
    name: 'قائد التدفق والألفا',
    desc: 'يختار أعلى العملات في التدفق الشرائي مع اتساع السوق. الحجم والهدف حسب قوة السوق',
    entry: q => q.baseQual && q.bos && q.rankScore >= 0.015 && q.rsi < 72 && q.alpha >= 0.008
  },
  bold: {
    name: 'التركيز الجريء (Top Alpha)',
    desc: 'يركّز على أقوى 3 صفقات فقط بتدفق شرائي حاسم. الحجم والهدف حسب قوة السوق',
    maxPos: 3,
    entry: q => q.baseQual && q.alpha >= 0.0085 && q.rankScore >= 0.01 && q.rsi < 74
  }
};

const SUPPORT = {
  trend: q => q.c4 > q.e50 && q.m.vr >= 1.02,
  meanrev: q => q.m.vt >= 1.10 || q.m.r18 < -0.025,
  breakout: q => q.clvOk && (!q.hasTB || q.tbr6 >= 0.498),
  momentum: q => q.rankScore >= 0.01,
  bold: q => q.alpha >= 0.0095 && q.bos > 0
};

function newState() {
  const a = {};
  for (const k in AGENTS) a[k] = { cash: START, pos: {}, trades: [], eq: [], cool: {}, coolLoss: {} };
  return { start: START, t: 0, agents: a, bench: { eq: [] }, v: 3 };
}

// خطة الصفقة حسب قوة السوق. القوية (1 أو 2): هدف واحد +3.5×ATR حتى 96 ساعة. العادية (0): نصف عند +2×ATR ثم وقف +0.3×ATR والباقي عند +3.1×ATR حتى 72 ساعة
const planOf = st => st > 0 && st !== 5 ? STRONG : WEAK;
function openPos(e, amt, a, st, t) {
  if (st === 4 || st === 5) {
    const X = st === 4 ? DIP_X : REB_X;
    return { q: amt * (1 - FEE) / e, e, cost: amt, cost0: amt, got: 0, hit1: false, t0: t, hi: e, atr: a, st, stop: e - Math.min(a * FAR.stopATR, e * FAR.stopMax), tp1: 0, tp: X.tpATR ? e + a * X.tpATR : 0, holdH: X.holdH, ...(st === 5 ? { add: e - a * REB_ADD } : {}) };
  }
  const X = planOf(st);
  return {
    q: amt * (1 - FEE) / e, e, cost: amt, cost0: amt, got: 0, hit1: false, t0: t, hi: e, atr: a, st, stop: e - a * STOP_ATR,
    tp1: X.tp1ATR ? e + a * X.tp1ATR : 0, tp: e + a * (X.tp1ATR ? X.tp2ATR : X.tpATR), holdH: X.holdH,
    ...(X.tp1ATR ? { be: e + a * X.beATR } : {})
  };
}
// الشراء الثاني المعلق: ينفذ إذا لمست شمعة الساعة مستواه. room أعلى مبلغ مسموح الآن. لو لمست الشمعة الوقف أيضاً تُحسب الخسارة على المبلغين
function stepAdd(acct, p, K, room) {
  if (!p.add) return;
  const t1 = p.tp1 || p.tp;
  if (t1 && K[3] > p.stop && K[2] >= t1) { p.add = 0; return; }
  if (K[3] > p.add) return;
  const e = Math.min(p.add, K[1]) * (1 + SLIP), amt = Math.min(acct.cash, room, p.cost0);
  p.add = 0;
  if (amt < p.cost0 * 0.5) return;
  const q = amt * (1 - FEE) / e;
  acct.cash -= amt;
  p.e = (p.e * p.q + e * q) / (p.q + q); p.q += q; p.cost += amt; p.cost0 += amt; p.n = 2;
}
// الخروج كل ساعة. كل مركز يحمل أهدافه ومدته معه، فلا تتغير صفقة مفتوحة إذا تغيرت القواعد
function stepExit(acct, s, p, K, t) {
  const c0 = p.cost0 || p.cost, holdH = p.holdH || p.maxHold || 72, timeWhy = p.tp ? 'وقف زمني ' + holdH + 'س' : 'بيع بالوقت بعد ' + holdH + 'س (الخطة)';
  const finish = (xPx, why) => {
    const leg = p.q * xPx * (1 - SLIP) * (1 - FEE);
    acct.cash += leg;
    const tot = (p.got || 0) + leg;
    const pct = +((tot / c0 - 1) * 100).toFixed(2);
    acct.trades.push({
      s, t0: p.t0, t1: t, e: +p.e.toFixed(6), x: +xPx.toFixed(6),
      pnl: +(tot - c0).toFixed(2), pct, why, by: p.by, st: p.st, stop: p.stop, tp: p.tp, ...(p.n ? { n: p.n } : {})
    });
    acct.cool[s] = t;
    if (pct < -1.5) acct.coolLoss[s] = t;
    delete acct.pos[s];
  };
  if (K[3] <= p.stop) {
    finish(Math.min(p.stop, K[1]), p.hit1 ? 'قفل ربح بعد الهدف 1' : 'وقف خسارة');
    return;
  }
  if (!p.hit1 && p.tp1 && K[2] >= p.tp1) {
    const x1 = Math.max(p.tp1, K[1]), q1 = p.q * 0.5;
    const leg1 = q1 * x1 * (1 - SLIP) * (1 - FEE);
    acct.cash += leg1;
    p.got = (p.got || 0) + leg1;
    p.q -= q1;
    p.cost *= 0.5;
    p.hit1 = true;
    p.stop = Math.max(p.stop, p.be || p.e + WEAK.beATR * p.atr);
    if (p.tp && K[2] >= p.tp) {
      finish(Math.max(p.tp, K[1]), 'الهدفان 1+2');
      return;
    }
    if ((t - p.t0) / 36e5 >= holdH) {
      finish(K[4], 'هدف 1 + ' + timeWhy);
    }
    return;
  }
  if (p.tp && K[2] >= p.tp) {
    finish(Math.max(p.tp, K[1]), p.hit1 ? 'الهدف 2 الكامل' : 'الهدف');
    return;
  }
  if ((t - p.t0) / 36e5 >= holdH) {
    finish(K[4], p.hit1 ? 'هدف 1 + ' + timeWhy : timeWhy);
  }
}

// slot للإشارة القوية (والعادية ثلثها). القوية تستخدم أيضاً كاش الجزء الأساسي الفاضي حتى strongCap من الحساب، والعادية حتى 1-coreShare
const TEAM = { start: START, coreShare: 0.5, maxPos: 5, slot: 0.25, strongCap: 0.75, cooldownH: 8, lossCoolH: 24 };
function newTeam(t0) { return { cash: TEAM.start, start: TEAM.start, pos: {}, trades: [], eq: [], t0, cool: {}, coolLoss: {} }; }

// فحص الدخول كل ساعة على آخر 4 ساعات (بدل كل 4 ساعات). «هبطة» السوق تُشترى فوراً، وكل إشارة غيرها لازم تتحقق شروطها ساعتين ورا بعض.
// الاختبار (متوسط 4 محاذاات للقديم، ودخول بالوقت، بقواعد v11): عملاتنا منذ 2022 81% ← 81% سنوياً، و2019-2021 263% ← 289%. 239 عملة أخرى: 89% ← 113%، و196% ← 219%. عدد الصفقات نفسه تقريباً.
// الدخول كل ساعة بلا تأكيد زاد الصفقات 36% وأضعفها (العملات الأخرى منذ 2022: 89% ← 66%).
// AG_GRID=0..3 للمقارنة فقط: القاعدة القديمة (كل 4 ساعات عند هذه الساعة)
const GRID = process.env.AG_GRID ? +process.env.AG_GRID : null, SNAP = { P: null, m: new Map() };
function snapAt(P, t, coreFile) {
  if (SNAP.P !== P) { SNAP.P = P; SNAP.m.clear(); }
  if (!SNAP.m.has(t)) { SNAP.m.set(t, snapshot4h(P, t - 3 * 36e5, coreFile)); if (SNAP.m.size > 3) SNAP.m.delete(SNAP.m.keys().next().value); }
  return SNAP.m.get(t);
}
const teamOk = (q, m) => q.mk || (q.qual && q.alpha >= m.minAlpha);
function step(st, P, t, coreFile, intelFile) {
  const I = {};
  for (const s in P) { const i = P[s].idx.get(t); if (i != null && i > 120) I[s] = i; }
  const syms = Object.keys(I); if (syms.length < 8) return false;
  const px = s => P[s].K[I[s]][4];
  const is4hClose = Math.floor(t / 36e5) % 4 === 3;
  const isDailyClose = (t + 36e5) % 864e5 === 0;
  const prev = GRID == null ? snapAt(P, t - 36e5, coreFile) : null, snap = GRID == null || Math.floor(t / 36e5 + 1) % 4 === GRID ? snapAt(P, t, coreFile) : null;
  const sure = (q, ok) => q.dip || GRID != null || !!(prev && prev.Q[q.s] && ok(prev.Q[q.s], prev.m)); // مؤكدة: الشروط نفسها كانت متحققة قبل ساعة
  const intelFresh = intelFile && Math.abs(t - intelFile.ts) <= 8 * 36e5;
  const isTrap = s => {
    if (!intelFresh) return false;
    const ic = intelFile.coins && intelFile.coins[s];
    return !!(ic && ic.deriv && ic.deriv.s != null && ic.deriv.s <= -35);
  };

  for (const k in AGENTS) {
    if (!st.agents[k]) st.agents[k] = { cash: START, pos: {}, trades: [], eq: [], cool: {}, coolLoss: {} };
    const A = st.agents[k], def = AGENTS[k], mPos = def.maxPos || MAXPOS;
    if (!A.cool) A.cool = {};
    if (!A.coolLoss) A.coolLoss = {};
    // 1) فحص الخروج كل ساعة (جني 50% عند الهدف 1 + قفل ربح +0.3×ATR + هدف 2)
    for (const s of Object.keys(A.pos)) {
      if (!(s in I)) continue;
      const p = A.pos[s], K = P[s].K[I[s]];
      stepAdd(A, p, K, Infinity);
      stepExit(A, s, p, K, t);
    }
    // 2) الدخول: فحص كل ساعة
    if (snap) {
      let eqNow = A.cash; for (const s in A.pos) eqNow += A.pos[s].q * (s in I ? px(s) : A.pos[s].e);
      for (const s of snap.order) {
        if (!(s in I) || A.pos[s] || Object.keys(A.pos).length >= mPos) continue;
        if (A.cool[s] && t - A.cool[s] < 8 * 36e5) continue;
        if (A.coolLoss[s] && t - A.coolLoss[s] < 24 * 36e5) continue;
        if (isTrap(s)) continue;
        const q = snap.Q[s];
        if (!q || !def.entry(q) || !sure(q, def.entry)) continue;
        const small = snap.m.mid && !q.mk, amt = Math.min(A.cash, eqNow / mPos * (small ? EXTRA_SIZE : planOf(snap.m.st).size)); if (amt < 15) continue;
        const e = px(s) * (1 + SLIP), a = q.atr4;
        if ((a * STOP_ATR) / e < 0.006) continue;
        A.cash -= amt;
        A.pos[s] = openPos(e, amt, a, q.dip ? 4 : q.reb ? 5 : small ? 3 : snap.m.st, t);
      }
    }
    let eq = A.cash; for (const s in A.pos) eq += A.pos[s].q * (s in I ? px(s) : A.pos[s].e);
    if (is4hClose) A.eq.push([t, +eq.toFixed(2)]);
  }

  // مرجع المقارنة: شراء وحيازة متساوي الأوزان
  const B = st.bench; if (!B.base) B.base = {};
  for (const s of syms) if (!B.base[s]) B.base[s] = px(s);
  let r = 0; for (const s of syms) r += px(s) / B.base[s];
  if (is4hClose) B.eq.push([t, +(START * r / syms.length).toFixed(2)]);

  // حساب الفريق (TEAM) = خطة صفحة التوصيات: 50% جزء أساسي BTC/ETH + صفقات سريعة حجمها وهدفها ومدتها حسب قوة السوق
  const T = st.team;
  if (T && t > T.t0) {
    if (!T.cool) T.cool = {};
    if (!T.coolLoss) T.coolLoss = {};
    // 1) فحص خروج الصفقات السريعة (لا يمس مراكز p.core الأساسية)
    for (const s of Object.keys(T.pos)) {
      if (!(s in I) || T.pos[s].core) continue;
      if (T.pos[s].add) {
        let eqA = T.cash, used = 0;
        for (const y in T.pos) { eqA += T.pos[y].q * (y in I ? px(y) : T.pos[y].e); if (!T.pos[y].core) used += T.pos[y].cost; }
        stepAdd(T, T.pos[s], P[s].K[I[s]], Math.max(0, eqA * TEAM.strongCap - used));
      }
      stepExit(T, s, T.pos[s], P[s].K[I[s]], t);
    }
    // 2) إدارة الجزء الأساسي BTC وETH عند الإغلاق اليومي 00:00 UTC أو توفر core.json
    if (isDailyClose || coreFile) {
      let eqCore = T.cash; for (const s in T.pos) eqCore += T.pos[s].q * (s in I ? px(s) : T.pos[s].e);
      for (const s of ['BTC', 'ETH']) {
        if (!(s in I)) continue;
        if (T.pos[s] && !T.pos[s].core) continue;
        const cs = coreStatus(P, coreFile, s, t);
        if (!cs) continue;
        const cp = T.pos[s] && T.pos[s].core && !T.pos[s].stop ? T.pos[s] : null, cooling = cs.on && coreCool(coreFile, t + 36e5), hold = (cs.on && !cooling) || premBoost(coreFile, t + 36e5, cp), coreStop = cs.on && cs.ma ? +(cs.ma * 0.99).toFixed(4) : 0; // دخول القفزة بلا وقف سعري: يخرج بعد 10 أيام
        if (!hold && T.pos[s] && T.pos[s].core) {
          const p = T.pos[s], cur = px(s), net = p.q * cur * (1 - SLIP) * (1 - FEE), pnl = net - p.cost + (p.real || 0);
          const pct = +(pnl / (p.cost0 || p.cost) * 100).toFixed(2);
          T.cash += net;
          T.trades.push({ s, t0: p.t0, t1: t, e: +p.e.toFixed(6), x: +cur.toFixed(6), pnl: +pnl.toFixed(2), pct, why: cooling ? 'خروج أساسي (تبريد بعد انتهاء قوة السوق)' : p.stop ? 'خروج أساسي (تحت متوسط 50ي)' : 'خروج أساسي (انتهت قفزة العلاوة)', by: ['trend'], stop: p.stop, tp: 0 });
          delete T.pos[s];
        } else if (hold && !T.pos[s]) {
          const amt = Math.min(T.cash, eqCore * (TEAM.coreShare / 2));
          if (amt >= 15) {
            const e = px(s) * (1 + SLIP), qty = amt * (1 - FEE) / e;
            T.cash -= amt;
            T.pos[s] = { q: qty, e, cost: amt, cost0: amt, t0: t, hi: e, atr: 0, stop: coreStop, tp: 0, core: true, by: ['trend'] };
          }
        } else if (T.pos[s] && T.pos[s].core) {
          const p = T.pos[s], cur = px(s), tgt = TEAM.coreShare / 2, gap = tgt - p.q * cur / eqCore;
          if (cs.ma) p.stop = coreStop;
          // ضبط النصيب مرة يومياً إذا ابتعد 5 نقاط أو أكثر (مثلاً لأن صفقة قوية كانت تستخدم كاشه)
          if (isDailyClose && gap >= tgt / 5) {
            const amt = Math.min(T.cash, gap * eqCore);
            if (amt >= Math.max(10, eqCore * 0.02)) {
              const e = cur * (1 + SLIP), dq = amt * (1 - FEE) / e;
              T.cash -= amt; p.e = (p.e * p.q + e * dq) / (p.q + dq); p.q += dq; p.cost += amt; p.cost0 = (p.cost0 || 0) + amt;
            }
          } else if (isDailyClose && gap <= -tgt / 5) {
            const k = -gap * eqCore / (p.q * cur), net = p.q * k * cur * (1 - SLIP) * (1 - FEE);
            T.cash += net; p.real = (p.real || 0) + net - p.cost * k; p.q *= 1 - k; p.cost *= 1 - k;
          }
        }
      }
    }
    // 3) دخول الصفقات السريعة: فحص كل ساعة
    if (snap) {
      const qual = [];
      for (const s of snap.order.slice().sort((a, b) => snap.Q[b].pri - snap.Q[a].pri)) {
        if (s === 'BTC' || s === 'ETH') continue;
        if (!(s in I) || T.pos[s]) continue;
        if (T.cool[s] && t - T.cool[s] < TEAM.cooldownH * 36e5) continue;
        if (T.coolLoss[s] && t - T.coolLoss[s] < TEAM.lossCoolH * 36e5) continue;
        if (isTrap(s)) continue;
        const q = snap.Q[s];
        if (!q || !teamOk(q, snap.m) || !sure(q, teamOk)) continue;
        const full = Object.keys(AGENTS).filter(k => AGENTS[k].entry(q));
        qual.push({ s, q, ex: !q.mk && (q.alpha < ALPHA_MIN || snap.m.mid), by: full.concat(Object.keys(AGENTS).filter(k => !full.includes(k) && SUPPORT[k](q))) });
      }
      qual.sort((a, b) => a.ex - b.ex); // الإشارات الأساسية أولاً ثم الصغيرة
      let eq = T.cash; for (const s in T.pos) eq += T.pos[s].q * (s in I ? px(s) : T.pos[s].e);
      let fastOpen = 0, fastUsed = 0, extraOpen = 0;
      for (const s in T.pos) if (!T.pos[s].core) { fastOpen++; fastUsed += T.pos[s].cost; if (T.pos[s].st === 3) extraOpen++; }
      const st = snap.m.st, fastCap = eq * (st > 0 ? TEAM.strongCap : 1 - TEAM.coreShare);
      for (const { s, q, by, ex } of qual) {
        if (fastOpen >= TEAM.maxPos) break;
        if (ex && extraOpen >= EXTRA_MAX) continue;
        const slot = eq * TEAM.slot * (ex ? EXTRA_SIZE : planOf(st).size);
        const e = px(s) * (1 + SLIP);
        if (q.atr4 * STOP_ATR / e < 0.006) continue;
        const amt = Math.min(T.cash, Math.max(0, fastCap - fastUsed), slot);
        if (amt < Math.max(15, slot * 0.5)) break; // لا كاش كافٍ لصفقة كاملة
        T.cash -= amt;
        fastOpen++;
        fastUsed += amt;
        if (ex) extraOpen++;
        T.pos[s] = { ...openPos(e, amt, q.atr4, q.dip ? 4 : q.reb ? 5 : ex ? 3 : st, t), by };
      }
    }
    let eq = T.cash; for (const s in T.pos) eq += T.pos[s].q * (s in I ? px(s) : T.pos[s].e);
    if (new Date(t).getUTCMinutes() === 0) T.eq.push([t, +eq.toFixed(2)]);
  }
  if (snap) { // آخر فحص، لصفحة الوكلاء: ما تأكد، وما ظهر هذه الساعة وينتظر ساعة ثانية
    const seen = snap.order.filter(s => s !== 'BTC' && s !== 'ETH' && teamOk(snap.Q[s], snap.m)), good = seen.filter(s => sure(snap.Q[s], teamOk));
    st.scan = { t: t + 36e5, st: snap.m.st, ok: good, wait: seen.filter(s => !good.includes(s)), ...(snap.m.crowded ? { crowd: +snap.m.crowd.toFixed(3) } : {}) };
    (st.scans ||= []).push([t + 36e5, good.length, st.scan.wait.length]); // آخر يومين: كم إشارة تأكدت وكم ظهرت لأول مرة، كل ساعة
    if (st.scans.length > 48) st.scans = st.scans.slice(-48);
  }
  st.t = t;
  return true;
}

function summary(st) {
  const out = {};
  for (const k in st.agents) {
    const A = st.agents[k], T = A.trades, w = T.filter(x => x.pnl > 0), l = T.filter(x => x.pnl <= 0);
    const eq = A.eq.length ? A.eq[A.eq.length - 1][1] : START;
    let pk = START, dd = 0; for (const [, v] of A.eq) { pk = Math.max(pk, v); dd = Math.max(dd, 1 - v / pk); }
    out[k] = {
      name: AGENTS[k].name, equity: eq, ret: +((eq / START - 1) * 100).toFixed(1),
      trades: T.length, win: T.length ? Math.round(w.length / T.length * 100) : 0,
      avgW: w.length ? +(w.reduce((a, x) => a + x.pct, 0) / w.length).toFixed(2) : 0,
      avgL: l.length ? +(l.reduce((a, x) => a + x.pct, 0) / l.length).toFixed(2) : 0,
      maxDD: +(dd * 100).toFixed(1), open: Object.keys(A.pos).length
    };
  }
  const b = st.bench.eq;
  out.bench = {
    name: 'شراء وحيازة (مرجع 28 عملة)',
    equity: b.length ? b[b.length - 1][1] : START,
    ret: b.length ? +((b[b.length - 1][1] / START - 1) * 100).toFixed(1) : 0
  };
  return out;
}

async function fetchK(sym) {
  const hosts = ['https://data-api.binance.vision', 'https://api.binance.com'];
  for (const h of hosts) {
    try {
      const r = await fetch(`${h}/api/v3/klines?symbol=${sym}USDT&interval=1h&limit=1000`);
      if (!r.ok) continue;
      const j = await r.json();
      return j.map(x => [x[0], +x[1], +x[2], +x[3], +x[4], +x[5], +x[9]]).filter(k => k[0] + 36e5 <= Date.now()); // الشموع المغلقة فقط
    } catch (e) { }
  }
  return null;
}

if (require.main !== module) module.exports = { prep, snapshot4h, step, newState, newTeam, summary, AGENTS, TEAM, WEAK, STRONG };
else (async () => {
  const replay = process.argv.includes('--replay'),
        init = process.argv.includes('--init'),
        reset = process.argv.includes('--reset'),
        local = process.argv.includes('--local');
  const histDir = process.env.HIST_DIR || path.join(ROOT, 'data');
  const coreFile = (!replay && !init) ? loadCoreFile() : null;
  const intelFile = (!replay && !init) ? loadIntelFile() : null;
  let H = {};
  if (replay || init || local) {
    for (const s of COINS) {
      const fp = path.join(histDir, s + '.json');
      if (fs.existsSync(fp)) H[s] = JSON.parse(fs.readFileSync(fp, 'utf8'));
    }
  } else {
    for (let i = 0; i < COINS.length; i += 7) {
      const batch = COINS.slice(i, i + 7);
      const res = await Promise.all(batch.map(fetchK));
      batch.forEach((s, idx) => { if (res[idx]) H[s] = res[idx]; });
    }
    const miss = COINS.filter(s => !H[s]);
    if (miss.length) { await new Promise(r => setTimeout(r, 5000)); for (const s of miss) { const k = await fetchK(s); if (k) H[s] = k; } }
  }
  const P = prep(H);
  const ref = P.BTC; if (!ref) { console.error('no BTC data'); process.exit(1); }
  let st = (!replay && !init && !reset && fs.existsSync(STATE)) ? JSON.parse(fs.readFileSync(STATE, 'utf8')) : null;
  const fresh = !st || st.v !== 3;
  if (fresh) st = newState();
  let n = 0;
  if ((reset || fresh) && !replay && !init) {
    const tNow = ref.K[ref.K.length - 1][0];
    st.t = tNow;
    st.team = newTeam(tNow);
    st.team.eq = [[tNow, TEAM.start]];
    for (const k in st.agents) st.agents[k].eq = [[tNow, START]];
    st.bench.base = {};
    for (const s in P) st.bench.base[s] = P[s].K[P[s].K.length - 1][4];
    st.bench.eq = [[tNow, START]];
  } else {
    const lookback = process.env.FULL_HIST === '1' ? ref.K.length : 1500;
    if (!st.team) {
      const idx0 = Math.max(500, ref.K.length - lookback - 1);
      st.team = newTeam((replay || init || st.t === 0) ? ref.K[idx0][0] : ref.K[ref.K.length - 1][0]);
    }
    // لا نتجاوز ساعة لم تصل شمعتها لكل العملات بعد (تشغيل بعد الإغلاق بثوانٍ)، ولا نتقدم لو نقصت بيانات عملة عندنا فيها مركز: التشغيل التالي يعوّض
    const lasts = Object.values(P).map(A => A.K[A.K.length - 1][0]), newest = Math.max(...lasts), upTo = Math.min(...lasts.filter(x => newest - x <= 3 * 36e5));
    const lost = replay || init ? [] : [...new Set([st.team, ...Object.values(st.agents)].flatMap(a => a ? Object.keys(a.pos) : []))].filter(s => !P[s]);
    if (lost.length) {
      console.error('no data for open positions: ' + lost.join(','));
      if (Date.now() - st.t < 24 * 36e5) { console.error('will catch up next run'); return; }
      console.error('missing for 24h, going on without them'); // عملة توقفت بياناتها يوماً كاملاً (حذف أو تغيير اسم) لا توقف الباقي. مركزها يبقى بسعر الدخول
    }
    const times = ref.K.map(x => x[0]).filter(t => t > st.t && t <= upTo);
    const from = (replay || init || st.t === 0) ? Math.max(500, times.length - lookback) : 0;
    for (let j = from; j < times.length; j++) if (step(st, P, times[j], coreFile, intelFile)) n++;
  }
  for (const k in st.agents) { const A = st.agents[k]; A.trades = A.trades.slice(-300); A.eq = A.eq.slice(-1500); }
  st.bench.eq = st.bench.eq.slice(-1500);
  st.team.trades = st.team.trades.slice(-300);
  st.team.eq = st.team.eq.slice(-1500);
  st.upd = Date.now();
  if (!st.v4) st.v4 = st.t; // بداية العمل بقواعد القوة
  if (!st.v5) st.v5 = st.t; // بداية العمل بقواعد v5
  if (!st.hourly) st.hourly = st.t; // بداية فحص الدخول كل ساعة
  if (!st.v12) st.v12 = st.t; // بداية العمل بقواعد v12
  st.summary = summary(st);
  st.agentInfo = Object.fromEntries(Object.entries(AGENTS).map(([k, v]) => [k, { name: v.name, desc: v.desc }]));
  console.log(`processed ${n} candles`);
  console.table(st.summary);
  {
    const T = st.team; let e = T.cash;
    for (const k in T.pos) e += T.pos[k].q * (P[k] ? P[k].K[P[k].K.length - 1][4] : T.pos[k].e);
    const wins = T.trades.filter(x => x.pnl > 0).length;
    console.log('TEAM trades', T.trades.length, 'wins', wins, `(${T.trades.length ? Math.round(wins / T.trades.length * 100) : 0}%)`, 'open', Object.keys(T.pos).length, 'equity', e.toFixed(1), 'pnl closed', T.trades.reduce((a, x) => a + x.pnl, 0).toFixed(1));
  }
  if (replay) fs.writeFileSync(path.join(ROOT, 'data', 'agents-replay.json'), JSON.stringify(st.summary, null, 1));
  else fs.writeFileSync(STATE, JSON.stringify(st));
})();
