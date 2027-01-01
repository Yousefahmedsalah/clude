// يكتب data/core.json: حالة الجزء الأساسي BTC/ETH (متوسط 50 يوماً) + علاوة Coinbase وقفزتها وفترة «التبريد» بعد انتهاء القوة + علاوة العقود الدائمة + ازدحام الأفراد (v12، tools/crowd.js) + من يقود الحركة، السبوت أو العقود (للتوقع فقط، tools/flow.js) + تذبذب كل عملة لتوقع 1 إلى 180 يوماً.
// كلها قراءة فقط من بيانات عامة مجانية بدون مفاتيح، ولا ينفذ أي صفقة.
// h و hist و days: قيم آخر 10 أيام، ليحكم الوكلاء على كل ساعة فاتتهم بأرقام وقتها وليس بأرقام الآن.
const fs=require('fs'),path=require('path');const OUT=path.join(__dirname,'..','data','core.json'),CROWD=path.join(__dirname,'..','data','crowd-hist.json'),FLOW=path.join(__dirname,'..','data','flow-hist.json'),DAY=864e5,H4=144e5,KEEP=10;
// قفزة العلاوة: تشتغل عند Z ≥ 1.25 وتنطفئ عند Z ≤ 0، وتُحتسب للجزء الأساسي أول 10 أيام. نفس الأرقام في tools/backtest/plan.js
const SURGE_ON=1.25,SURGE_OFF=0,SURGE_DAYS=10;
// تبريد (v11): بعد انتهاء قوة السوق (BTC +10% خلال 30 يوماً أو Z ≥ 0.75) يبقى الجزء الأساسي كاش من اليوم 2 إلى اليوم 14 من آخر إغلاق يومي قوي
const BTC30_MIN=.10,PREM_MIN=.75,COOL_FROM=2,COOL_TO=14;
const COINS='BTC,ETH,SOL,XRP,NEAR,ADA,LINK,DOT,LTC,XLM,ATOM,BCH,UNI,AVAX,ALGO,HBAR,GRT,SUI,APT,ARB,OP,RENDER,FET,ICP,FIL,VET,STX,SEI'.split(',');
const sleep=ms=>new Promise(r=>setTimeout(r,ms)),avg=a=>a.reduce((x,y)=>x+y,0)/a.length;
const get=async(u,n=4)=>{for(let k=0;k<n;k++){try{const r=await fetch(u);if(r.ok)return await r.json();console.log(r.status,u.slice(0,80))}catch(e){console.log(e.message)}if(k<n-1)await sleep(1500*(k+1))}throw new Error('fetch failed '+u.slice(0,80))};
// علاوة Coinbase لكل يوم مغلق، ثم حالة القفزة. dBTC: [[بداية اليوم، إغلاق BTCUSDT]]
async function premium(dBTC,now,today){
  const T1=now/1e3|0,cb=(await get(`https://api.coinbase.com/api/v3/brokerage/market/products/BTC-USD/candles?granularity=ONE_DAY&start=${T1-299*86400}&end=${T1}`)).candles;
  const m=new Map(cb.map(c=>[+c.start*1e3,+c.close])),a=dBTC.filter(x=>m.has(x[0])),p=a.map(x=>(m.get(x[0])/x[1]-1)*1e4),s=p.map((_,i)=>i<6?NaN:avg(p.slice(i-6,i+1)));
  if(a.length<67||today-a[a.length-1][0]>3*DAY)return null;
  const c30=new Map(dBTC);let on=false,n=0,since=null,ended=null,z=0,z1=null,strong=null,cool=false,coolSince=null,coolEnded=null;const hist=[];
  for(let i=66;i<a.length;i++){const w=s.slice(i-59,i+1),mu=avg(w),sd=Math.sqrt(avg(w.map(y=>(y-mu)**2)))||1,was=on;z1=i>66?z:null;z=(s[i]-mu)/sd;if(z>=SURGE_ON)on=true;else if(z<=SURGE_OFF)on=false;const b0=was&&n<=SURGE_DAYS;n=on?n+1:0;if(on&&!was)since=a[i][0]+DAY;if(b0&&!(on&&n<=SURGE_DAYS))ended=a[i][0]+DAY;
    const end=a[i][0]+DAY,b=c30.get(a[i][0]-30*DAY),st=(b>0&&a[i][1]/b-1>=BTC30_MIN)||z>=PREM_MIN;if(st)strong=end;const d=strong?(end-strong)/DAY:1e9,cw=cool;cool=!st&&d>=COOL_FROM&&d<=COOL_TO&&!(on&&n<=SURGE_DAYS);if(cool&&!cw)coolSince=end;if(cw&&!cool)coolEnded=end;hist.push([a[i][0],+z.toFixed(3),on&&n<=SURGE_DAYS?1:0,cool?1:0])}
  return {z:+z.toFixed(3),z1:z1==null?null:+z1.toFixed(3),bps:+s[s.length-1].toFixed(2),day:a[a.length-1][0],on,since:on?since:null,days:n,boost:on&&n<=SURGE_DAYS,until:on?since+SURGE_DAYS*DAY:null,ended,cool,strong,coolFrom:strong?strong+COOL_FROM*DAY:null,coolUntil:strong?strong+(COOL_TO+1)*DAY:null,coolSince,coolEnded,hist:hist.slice(-KEEP)}}
// علاوة العقود الدائمة عن السعر الفوري (OKX): لكل عملة متوسط آخر 24 ساعة ناقص متوسط 7 أيام بنقطة الأساس، ثم وسيط العملات. هبوطها يعني أن المتداولين يخرجون
// hist: نفس الرقم لكل شمعة 4 ساعات من آخر 8 أيام
async function perp(now){
  const last=Math.floor(now/H4)*H4-H4,N=48,d=Array.from({length:N},()=>[]);
  const q=async(p,id)=>{try{const j=await get(`https://www.okx.com/api/v5/market/${p}?instId=${id}&bar=4H&limit=100`,2);return j.code==='0'?new Map(j.data.map(x=>[+x[0],+x[4]])):null}catch(e){return null}};
  for(let i=0;i<COINS.length;i+=7){
    await Promise.all(COINS.slice(i,i+7).map(async s=>{const [m,x]=await Promise.all([q('mark-price-candles',s+'-USDT-SWAP'),q('index-candles',s+'-USDT')]);if(!m||!x)return;
      const p=k=>{const t=last-k*H4,a=m.get(t),b=x.get(t);return a>0&&b>0?(a/b-1)*1e4:null};
      for(let j=0;j<N;j++){const v=[];let ok=true;for(let k=41;k>=0&&ok;k--){const y=p(j+k);if(y!=null)v.push(y);else if(k<6)ok=false}if(ok&&v.length>=40)d[j].push(avg(v.slice(-6))-avg(v))}}));
    if(i+7<COINS.length)await sleep(800)}
  const med=a=>{a.sort((x,y)=>x-y);const n=a.length;return +((a[(n-1)>>1]+a[n>>1])/2).toFixed(2)};if(d[0].length<15)return null;
  return {med:med(d[0]),t:last,n:d[0].length,hist:d.map((a,j)=>a.length>=15?[last-j*H4,med(a)]:null).filter(Boolean).reverse()}}
// تذبذب العملة من إغلاقاتها اليومية (مرة في اليوم): [90 يوماً بالساعة، 30 يوماً باليوم، 365 يوماً باليوم]. يستخدمه توقع 1 إلى 180 يوماً في الموقع
async function vols(today,prev){
  if(prev&&prev.day===today-DAY&&Object.keys(prev.s).length===COINS.length)return prev;
  const rv=(c,n,min)=>{let s=0,k=0;for(let i=Math.max(1,c.length-n);i<c.length;i++){const r=Math.log(c[i]/c[i-1]);if(isFinite(r)){s+=r*r;k++}}return k>=min?+Math.sqrt(s/k).toPrecision(5):null},S={};
  for(let i=0;i<COINS.length;i+=7)await Promise.all(COINS.slice(i,i+7).map(async s=>{try{const c=(await get(`https://data-api.binance.vision/api/v3/klines?symbol=${s}USDT&interval=1d&limit=367`,2)).filter(k=>k[0]<today).map(k=>+k[4]),d=rv(c,90,54);S[s]=[d==null?null:+(d/Math.sqrt(24)).toPrecision(5),rv(c,30,18),rv(c,365,219)]}catch(e){}}));
  return Object.keys(S).length>=20?{day:today-DAY,s:S}:prev||null}
async function computeCore(prev){
  const now=Date.now(),today=Math.floor(now/DAY)*DAY,out={ts:now},D={};
  for(const s of ['BTC','ETH']){const j=await get(`https://data-api.binance.vision/api/v3/klines?symbol=${s}USDT&interval=1d&limit=1000`);D[s]=j.filter(k=>k[0]<today).map(k=>[k[0],+k[4]])}
  for(const s in D){const a=D[s],h=[];let on=false,since=null;for(let i=49;i<a.length;i++){let ma=0;for(let j=i-49;j<=i;j++)ma+=a[j][1]/50;const c=a[i][1],was=on;if(c>ma*1.01)on=true;else if(c<ma*.99)on=false;if(on!==was||since==null)since=a[i][0]+DAY;if(i>=a.length-KEEP)h.push([a[i][0],on?1:0,c,+ma.toFixed(4)]);if(i===a.length-1)out[s]={on,since,day:a[i][0],c,ma:+ma.toFixed(4),h}}}
  try{const p=await premium(D.BTC,now,today);if(p)out.prem=p}catch(e){console.log('premium',e.message)}
  try{const p=await perp(now);if(p)out.perp=p}catch(e){console.log('perp',e.message)}
  try{const c=await require('./crowd.js').update(CROWD,{now});console.log('crowd',JSON.stringify(c.days.slice(-1)),'got',c.got,'miss',c.miss,'err',c.err);if(c.days.length)out.crowd={days:c.days}}catch(e){console.log('crowd',e.message)}
  try{const f=await require('./flow.js').update(FLOW,{now});console.log('flow',JSON.stringify(f.days.slice(-1)),'got',f.got,'miss',f.miss,'err',f.err);if(f.days.length)out.flow={days:f.days.map(d=>d.slice(0,2))}}catch(e){console.log('flow',e.message)}
  try{const v=await vols(today,prev&&prev.vol);if(v)out.vol=v}catch(e){console.log('vol',e.message)}
  if(prev)for(const k of ['prem','perp','crowd','flow','vol'])if(!out[k]&&prev[k])out[k]=prev[k];
  return out}
module.exports={computeCore,premium,perp};
if(require.main===module)(async()=>{let prev=null;try{prev=JSON.parse(fs.readFileSync(OUT,'utf8'))}catch(e){}
  // --if-old (watch.yml): التنبيهات تحسب الملف بنفسها فقط لو ينقصه آخر يوم مغلق (بين 00:00 UTC وأول تشغيل للوكلاء بعدها)
  if(process.argv.includes('--if-old')&&prev&&prev.prem&&prev.prem.day>=Math.floor(Date.now()/DAY)*DAY-DAY)return console.log('core.json has the last closed day');
  const out=await computeCore(prev);fs.writeFileSync(OUT,JSON.stringify(out));console.log(JSON.stringify(out))})().catch(e=>{console.error(e.message);process.exit(1)});
