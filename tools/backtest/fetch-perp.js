// يبني tools/backtest/perp-med.json: وسيط علاوة العقود الدائمة لعملات الموقع، من شموع mark وindex العامة في OKX (بدون مفتاح، قراءة فقط).
// نفس حساب tools/core.js: لكل عملة متوسط آخر 6 شموع 4 ساعات (كلها موجودة) ناقص متوسط آخر 42 (40 على الأقل)، ثم وسيط العملات بشرط 15 عملة على الأقل.
// التشغيل: node tools/backtest/fetch-perp.js   (نحو 10 دقائق). RAW=file.json يحفظ البيانات الخام أو يعيد استخدامها.
const fs=require('fs'),path=require('path'),H4=144e5,RAW=process.env.RAW,OUT=process.env.OUT||path.join(__dirname,'perp-med.json');
const COINS='BTC,ETH,SOL,XRP,NEAR,ADA,LINK,DOT,LTC,XLM,ATOM,BCH,UNI,AVAX,ALGO,HBAR,GRT,SUI,APT,ARB,OP,RENDER,FET,ICP,FIL,VET,STX,SEI'.split(',');
const sleep=ms=>new Promise(r=>setTimeout(r,ms)),last={};
async function page(kind,u){for(let k=0;k<5;k++){const now=Date.now(),w=Math.max(0,(last[kind]||0)+130-now);last[kind]=now+w;await sleep(w);
  try{const j=await(await fetch('https://www.okx.com/api/v5/market/'+u)).json();if(j.code==='0')return j.data;if(j.code==='51001')return null}catch(e){}await sleep(700*(k+1))}return null}
async function hist(kind,id){let after='',o=[];for(;;){const d=await page(kind,`history-${kind}-candles?instId=${id}&bar=4H&limit=100${after}`);if(!d||!d.length)return o;for(const x of d)o.push([+x[0],+x[4]]);after='&after='+d[d.length-1][0]}}
(async()=>{
  let R=RAW&&fs.existsSync(RAW)?JSON.parse(fs.readFileSync(RAW)):null;
  if(!R){R={};for(const s of COINS)R[s]={};await Promise.all([(async()=>{for(const s of COINS)R[s].m=await hist('mark-price',s+'-USDT-SWAP')})(),(async()=>{for(const s of COINS)R[s].i=await hist('index',s+'-USDT')})()]);if(RAW)fs.writeFileSync(RAW,JSON.stringify(R))}
  const V={};let a=1e18,b=0;
  for(const s of COINS){if(!R[s])continue;const ix=new Map(R[s].i.map(x=>[x[0],x[1]])),v=new Map();for(const x of R[s].m){const y=ix.get(x[0]);if(y>0&&x[1]>0)v.set(Math.round(x[0]/H4),(x[1]/y-1)*1e4)}if(v.size<=60)continue;V[s]=v;for(const k of v.keys()){a=Math.min(a,k);b=Math.max(b,k)}}
  const med=[];for(let t=a;t<=b;t++){const d=[];for(const s in V){let s6=0,n6=0,s42=0,n42=0;for(let k=0;k<42;k++){const x=V[s].get(t-k);if(x==null){if(k<6)break;continue}s42+=x;n42++;if(k<6){s6+=x;n6++}}if(n6===6&&n42>=40)d.push(s6/6-s42/n42)}
    d.sort((x,y)=>x-y);const n=d.length;med.push(n<15?null:+((d[(n-1)>>1]+d[n>>1])/2).toFixed(2))}
  const f=med.findIndex(x=>x!=null);
  fs.writeFileSync(OUT,JSON.stringify({about:'وسيط (علاوة العقود الدائمة عن السعر الفوري: متوسط آخر 24 ساعة ناقص متوسط آخر 7 أيام) لعملات الموقع الـ28، بنقطة الأساس، لكل شمعة 4 ساعات. المصدر: شموع mark وindex العامة من OKX، نفس مصدر البث الحي ونفس حسابه في tools/core.js. البيانات تبدأ من نوفمبر 2021، وقبلها القاعدة محايدة. يبنيه tools/backtest/fetch-perp.js',t0:(a+f)*H4,step:H4,v:med.slice(f)}));
  console.log('perp-med',Object.keys(V).length,'coins',med.length-f,'bars from',new Date((a+f)*H4).toISOString().slice(0,10))})().catch(e=>{console.error(e.message);process.exit(1)});
