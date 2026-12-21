// جامع استخبارات السوق الخارجي (مجاني، بدون مفاتيح مدفوعة) -> data/intel.json (+ سجل مضغوط data/intel-log.json للاختبار الأمامي)
// المصادر: OKX العامة (تمويل / Open Interest / نسبة Long-Short: مؤشرات قراءة فقط لخدمة الشراء الفوري، لا تداول عقود)،
// TradingView scanner (إجماع المؤشرات)، DefiLlama (TVL)، CoinGecko (هيمنة بيتكوين)، ولجنة محللين بالذكاء الاصطناعي عبر GitHub Models (اختيارية).
// ملاحظة: لا يوجد تاريخ لهذه البيانات، فلا يمكن اختبارها على الماضي. تُعرض كمعلومة ولا تغيّر قرارات الشراء الحالية.
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'data', 'intel.json'), LOG = path.join(ROOT, 'data', 'intel-log.json');
const COINS = [
  'BTC', 'ETH', 'SOL', 'XRP', 'NEAR', 'ADA', 'LINK', 'DOT', 'LTC', 'XLM', 'ATOM', 'BCH', 'UNI', 'AVAX',
  'ALGO', 'HBAR', 'GRT', 'SUI', 'APT', 'ARB', 'OP', 'RENDER', 'FET', 'ICP', 'FIL', 'VET', 'STX', 'SEI'
];
const CHAIN = {
  ETH: 'Ethereum', SOL: 'Solana', NEAR: 'Near', ADA: 'Cardano', DOT: 'Polkadot', ATOM: 'Cosmos Hub',
  XRP: 'XRPL', BTC: 'Bitcoin', AVAX: 'Avalanche', ALGO: 'Algorand', HBAR: 'Hedera', SUI: 'Sui',
  APT: 'Aptos', ARB: 'Arbitrum', OP: 'Optimism', ICP: 'ICP', FIL: 'Filecoin', VET: 'VeChain', STX: 'Stacks', SEI: 'Sei'
};
const num = x => (x == null || x === '' || isNaN(+x)) ? null : +x;
const get = async (url, opt = {}) => { try { const r = await fetch(url, Object.assign({ headers: { 'user-agent': 'observatory-intel' } }, opt)); if (!r.ok) return null; return await r.json(); } catch (e) { return null; } };
const getText = async url => { try { const r = await fetch(url, { headers: { 'user-agent': 'observatory-intel' } }); return r.ok ? await r.text() : null; } catch (e) { return null; } };
const chg = (a, k) => (a && a.length > k && a[k] > 0) ? a[0] / a[k] - 1 : null; // السلاسل مرتبة من الأحدث للأقدم

async function okx(sym) {
  const id = sym + '-USDT-SWAP', B = 'https://www.okx.com/api/v5/';
  const [f, oi, oiv, ret, top, spot] = await Promise.all([
    get(B + 'public/funding-rate?instId=' + id), get(B + 'public/open-interest?instId=' + id),
    get(B + 'rubik/stat/contracts/open-interest-volume?ccy=' + sym + '&period=1H'),
    get(B + 'rubik/stat/contracts/long-short-account-ratio?ccy=' + sym + '&period=1H'),
    get(B + 'rubik/stat/contracts/long-short-account-ratio-contract-top-trader?instId=' + id + '&period=1H'),
    get(`https://data-api.binance.vision/api/v3/klines?symbol=${sym}USDT&interval=1h&limit=30`)]);
  const ok = x => x && x.code === '0' && x.data && x.data.length;
  const retS = ok(ret) ? ret.data.map(d => +d[1]) : [], topS = ok(top) ? top.data.map(d => +d[1]) : [], oiS = ok(oiv) ? oiv.data.map(d => +d[1]) : [];
  let tb = null, p4 = null, p24 = null;
  if (Array.isArray(spot) && spot.length > 25) { const k = spot.slice(-12); let a = 0, v = 0; for (const x of k) { a += +x[9]; v += +x[5]; } tb = v ? a / v : null; const c = spot.map(x => +x[4]); p4 = c[c.length - 1] / c[c.length - 5] - 1; p24 = c[c.length - 1] / c[c.length - 25] - 1; }
  return { funding: ok(f) ? num(f.data[0].fundingRate) : null, oiUsd: ok(oi) ? num(oi.data[0].oiUsd) : null, oi4h: chg(oiS, 4), oi24h: chg(oiS, 24),
    retail: retS[0] ?? null, retail4h: retS.length > 4 ? retS[0] / retS[4] - 1 : null, top: topS[0] ?? null, top4h: topS.length > 4 ? topS[0] / topS[4] - 1 : null, tb12: tb, p4h: p4, p24h: p24, has: !!(ok(f) || ok(ret)) };
}
function derivScore(o) { // -100..100 قراءة تمركز: تجميع ذكي مقابل فخ تصفيات
  if (!o || !o.has) return { s: null, flags: [] };
  let s = 0; const fl = [];
  const fr = o.funding; // معدل التمويل لكل 8 ساعات
  if (o.top != null && o.retail != null) {
    if (o.top4h > .02 && o.retail4h < -.02) { s += 35; fl.push('تجميع ذكي: كبار المتداولين يزيدون الشراء والأفراد يخفّفون'); }
    if (o.top4h < -.02 && o.retail4h > .02) { s -= 35; fl.push('كبار المتداولين يخفّفون والأفراد يندفعون للشراء'); }
    if (o.top < 1 && o.retail > 1.5) { s -= 10; }
  }
  if (fr != null) { if (fr <= .0001 && fr >= -.0005) s += 10; if (fr < 0) { s += 10; fl.push('تمويل سالب: ضغط بيعي مزدحم (احتمال Short Squeeze)'); } }
  if (o.retail != null && o.retail > 2.4 && fr != null && fr > .0004 && (o.oi4h || 0) > .03 && (o.tb12 == null || o.tb12 < .5)) { s -= 45; fl.push('تحذير فخ تصفيات: تكدّس أفراد بالشراء + تمويل مرتفع + قفزة Open Interest بدون دعم شراء فوري'); }
  if (o.oi4h != null && o.oi4h > .03 && o.p4h != null && o.p4h > 0 && o.tb12 != null && o.tb12 > .52) { s += 15; fl.push('Open Interest يرتفع مع شراء فوري داعم'); }
  if (o.oi4h != null && o.oi4h > .05 && o.tb12 != null && o.tb12 < .48) { s -= 15; fl.push('Open Interest يقفز بلا دعم شراء فوري'); }
  return { s: Math.max(-100, Math.min(100, Math.round(s))), flags: fl };
}
async function tv() {
  const cols = ['Recommend.All|60', 'Recommend.All|240', 'Recommend.All', 'Recommend.MA|240', 'Recommend.Other|240'];
  const j = await get('https://scanner.tradingview.com/crypto/scan', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ symbols: { tickers: COINS.map(s => 'BINANCE:' + s + 'USDT') }, columns: cols }) });
  const out = {}; if (!j || !j.data) return out;
  for (const r of j.data) { const s = r.s.replace('BINANCE:', '').replace('USDT', ''); const d = r.d.map(num); out[s] = { h1: d[0], h4: d[1], d1: d[2], ma4: d[3], osc4: d[4], score: [d[0], d[1], d[2]].filter(x => x != null).length ? Math.round(100 * [d[0], d[1], d[2]].filter(x => x != null).reduce((a, b) => a + b, 0) / [d[0], d[1], d[2]].filter(x => x != null).length) : null }; }
  return out;
}
async function defi() {
  const out = {}; const chains = [...new Set(Object.values(CHAIN))];
  await Promise.all(chains.map(async c => { const j = await get('https://api.llama.fi/v2/historicalChainTvl/' + encodeURIComponent(c)); if (Array.isArray(j) && j.length > 9) { const n = j.length; out[c] = { tvl: j[n - 1].tvl, d7: j[n - 8].tvl ? j[n - 1].tvl / j[n - 8].tvl - 1 : null }; } }));
  return out;
}
async function macro() {
  const g = await get('https://api.coingecko.com/api/v3/global'); const k = await get('https://data-api.binance.vision/api/v3/klines?symbol=ETHBTC&interval=1d&limit=10');
  const o = { btcDom: g && g.data ? num(g.data.market_cap_percentage.btc) : null, mcap24h: g && g.data ? num(g.data.market_cap_change_percentage_24h_usd) : null, ethbtc7d: null };
  if (Array.isArray(k) && k.length > 8) o.ethbtc7d = +k[k.length - 1][4] / +k[k.length - 8][4] - 1;
  o.rotation = o.ethbtc7d == null ? null : (o.ethbtc7d > .03 ? 'سيولة تتجه للعملات البديلة' : o.ethbtc7d < -.03 ? 'سيولة تتجه لبيتكوين' : 'متوازنة');
  return o;
}
async function headlines() {
  const feeds = ['https://www.coindesk.com/arc/outboundfeeds/rss/', 'https://cointelegraph.com/rss', 'https://www.newsbtc.com/feed/', 'https://www.fxstreet.com/rss/crypto'];
  const out = []; for (const f of feeds) { const t = await getText(f); if (!t) continue; for (const m of [...t.matchAll(/<item>[\s\S]*?<title>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>/g)].slice(0, 12)) out.push(m[1].replace(/&amp;/g, '&').trim()); }
  return out.slice(0, 40);
}
async function committee(coins, data, prev) {
  const tok = process.env.GITHUB_TOKEN; if (!tok) return prev || null;
  if (prev && prev.ts && Date.now() - prev.ts < 170 * 6e4 && !process.env.FORCE_AI) return prev; // مرة كل ~3 ساعات للالتزام بحصة الاستخدام المجانية
  const H = await headlines();
  const brief = coins.map(s => { const d = data[s]; return `${s}: TV(1h/4h/1d)=${[d.tv && d.tv.h1, d.tv && d.tv.h4, d.tv && d.tv.d1].map(x => x == null ? '?' : x.toFixed(2)).join('/')} funding=${d.okx && d.okx.funding} retailLS=${d.okx && d.okx.retail} topLS=${d.okx && d.okx.top} oi4h=${d.okx && d.okx.oi4h != null ? d.okx.oi4h.toFixed(3) : null} tb12=${d.okx && d.okx.tb12 != null ? d.okx.tb12.toFixed(2) : null} chg24h=${d.okx && d.okx.p24h != null ? d.okx.p24h.toFixed(3) : null}`; }).join('\n');
  const sys = 'أنت لجنة من 3 محللين لسوق الكريبتو (الفوري فقط، بدون عقود أو رافعة): (1) محلل المحفزات الصعودية (2) محلل المخاطر والفخاخ (3) كبير المحللين الحكم. استخدم فقط الأرقام والعناوين المعطاة ولا تخترع أخباراً. أخرج JSON فقط بالشكل {"coins":{"SYM":{"aiScore":-100..100,"verdictAr":"جملة قصيرة","catalystAr":"أهم محفز من العناوين أو لا يوجد","riskAr":"أهم خطر"}}}';
  const body = { model: process.env.AI_MODEL || 'openai/gpt-4o-mini', temperature: 0.2, response_format: { type: 'json_object' }, messages: [{ role: 'system', content: sys }, { role: 'user', content: 'الأرقام:\n' + brief + '\n\nعناوين حديثة:\n' + H.map(x => '- ' + x).join('\n') }] };
  try {
    let raw = '', j = null, usedModel = body.model;
    const eps = [['https://models.github.ai/inference/chat/completions', { Authorization: 'Bearer ' + tok, 'content-type': 'application/json' }], ['https://models.github.ai/inference/chat/completions', { Authorization: 'Bearer ' + tok, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'content-type': 'application/json' }], ['https://text.pollinations.ai/openai', { 'content-type': 'application/json' }]];
    for (const [u, hd] of eps) { const poll = u.includes('pollinations'); const b = Object.assign({}, body, poll ? { model: 'openai-fast' } : {}); if (poll) delete b.response_format; const r = await fetch(u, { method: 'POST', headers: hd, body: JSON.stringify(b) }); raw = await r.text(); console.log('AI try', u.slice(8, 40), r.status, r.headers.get('content-type'), raw.slice(0, 120).replace(/\n/g, ' ')); try { j = JSON.parse(raw); if (j.choices) { usedModel = poll ? 'pollinations/openai-fast' : body.model; break; } } catch (e) { } j = null; }
    if (!j) return prev || null;
    const txt = String(j.choices && j.choices[0] && j.choices[0].message.content || ''), m = txt.match(/\{[\s\S]*\}/); let c; try { c = JSON.parse(m ? m[0] : txt); } catch (e) { console.log('AI bad content:', txt.slice(0, 200)); return prev || null; } const o = {};
    for (const s of coins) { const x = c.coins && c.coins[s]; if (x && typeof x.aiScore === 'number') o[s] = { aiScore: Math.max(-100, Math.min(100, Math.round(x.aiScore))), verdictAr: String(x.verdictAr || '').slice(0, 160), catalystAr: String(x.catalystAr || '').slice(0, 160), riskAr: String(x.riskAr || '').slice(0, 160) }; }
    return { ts: Date.now(), model: usedModel, headlines: H.length, coins: o };
  } catch (e) { console.log('AI committee error', e.message); return prev || null; }
}

(async () => {
  let prev = null; try { prev = JSON.parse(fs.readFileSync(OUT, 'utf8')); } catch (e) { }
  const [T, D, M] = await Promise.all([tv(), defi(), macro()]);
  const coins = {};
  for (let i = 0; i < COINS.length; i += 7) {
    const batch = COINS.slice(i, i + 7);
    const res = await Promise.all(batch.map(okx));
    batch.forEach((s, idx) => {
      const o = res[idx], ds = derivScore(o), d = CHAIN[s] ? D[CHAIN[s]] : null;
      coins[s] = { okx: o, tv: T[s] || null, defi: d || null, deriv: ds };
    });
  }
  const ai = await committee(COINS, coins, prev && prev.ai);
  for (const s of COINS) { const c = coins[s], parts = []; if (c.tv && c.tv.score != null) parts.push([c.tv.score, 1]); if (c.deriv.s != null) parts.push([c.deriv.s, 1]); if (ai && ai.coins && ai.coins[s]) parts.push([ai.coins[s].aiScore, 1]);
    c.intel = parts.length ? Math.round(parts.reduce((a, p) => a + p[0] * p[1], 0) / parts.reduce((a, p) => a + p[1], 0)) : null; }
  const res = { ts: Date.now(), note: 'تُدمج كطبقة ترجيح مساندة (+10/-8 نقاط) وحارس ضد فخاخ تكدس الرافعة الشرائية لخدمة التداول الفوري (Spot).', macro: M, ai, coins };
  fs.writeFileSync(OUT, JSON.stringify(res));
  // سجل مضغوط للاختبار الأمامي (يُستخدم لاحقاً لقياس القيمة التنبؤية الأمامية)
  let log = []; try { log = JSON.parse(fs.readFileSync(LOG, 'utf8')); } catch (e) { }
  const rec = { t: Math.floor(Date.now() / 36e5) * 36e5, c: {} }; for (const s of COINS) { const c = coins[s]; rec.c[s] = [c.tv && c.tv.score, c.deriv.s, ai && ai.coins && ai.coins[s] ? ai.coins[s].aiScore : null, c.okx && c.okx.funding, c.okx && c.okx.retail, c.okx && c.okx.top]; }
  if (!log.length || log[log.length - 1].t !== rec.t) log.push(rec); log = log.slice(-1200); fs.writeFileSync(LOG, JSON.stringify(log));
  console.log('intel ok', COINS.map(s => s + ':' + coins[s].intel).join(' '), '| ai', ai ? Object.keys(ai.coins).length : 'off', '| btcDom', M.btcDom);
})();
