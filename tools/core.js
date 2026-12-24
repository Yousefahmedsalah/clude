// يكتب data/core.json: حالة الجزء الأساسي BTC/ETH (متوسط 50 يوماً) + علاوة Coinbase. بيانات عامة مجانية بدون مفاتيح، ولا ينفذ أي صفقة.
const fs=require('fs'),path=require('path');const OUT=path.join(__dirname,'..','data','core.json'),DAY=864e5;
const get=async u=>{for(let k=0;k<4;k++){try{const r=await fetch(u);if(r.ok)return await r.json();console.log(r.status,u.slice(0,80))}catch(e){console.log(e.message)}await new Promise(r=>setTimeout(r,1500*(k+1)))}throw new Error('fetch failed '+u.slice(0,80))};
(async()=>{const now=Date.now(),today=Math.floor(now/DAY)*DAY,out={ts:now};
  const D={};for(const s of ['BTC','ETH']){const j=await get(`https://data-api.binance.vision/api/v3/klines?symbol=${s}USDT&interval=1d&limit=1000`);D[s]=j.filter(k=>k[0]<today).map(k=>[k[0],+k[4]])}
  for(const s in D){const a=D[s];let on=false,since=null;for(let i=49;i<a.length;i++){let ma=0;for(let j=i-49;j<=i;j++)ma+=a[j][1]/50;const c=a[i][1],was=on;if(c>ma*1.01)on=true;else if(c<ma*.99)on=false;if(on!==was||since==null)since=a[i][0]+DAY;if(i===a.length-1)out[s]={on,since,day:a[i][0],c,ma:+ma.toFixed(4)}}}
  try{const T1=now/1e3|0,cb=(await get(`https://api.coinbase.com/api/v3/brokerage/market/products/BTC-USD/candles?granularity=ONE_DAY&start=${T1-120*86400}&end=${T1}`)).candles;const m=new Map(cb.map(c=>[+c.start*1e3,+c.close]));
    const a=D.BTC.filter(x=>m.has(x[0])).slice(-80),p=a.map(x=>(m.get(x[0])/x[1]-1)*1e4),s=p.map((_,i)=>i<6?NaN:p.slice(i-6,i+1).reduce((x,y)=>x+y,0)/7).slice(-60);
    if(s.length===60&&s.every(isFinite)&&today-a[a.length-1][0]<=3*DAY){const mu=s.reduce((x,y)=>x+y,0)/60,sd=Math.sqrt(s.reduce((x,y)=>x+(y-mu)**2,0)/60)||1;out.prem={z:+((s[59]-mu)/sd).toFixed(3),bps:+s[59].toFixed(2),day:a[a.length-1][0]}}}catch(e){console.log('premium',e.message)}
  if(!out.prem&&fs.existsSync(OUT)){const o=JSON.parse(fs.readFileSync(OUT,'utf8'));if(o.prem)out.prem=o.prem}
  fs.writeFileSync(OUT,JSON.stringify(out));console.log(JSON.stringify(out))})().catch(e=>{console.error(e.message);process.exit(1)});
