// اختبار تاريخي لمحرك التوصيات (Walk-Forward بدون تسريب مستقبل).
// 1) node tools/backtest/fetch-hist.js            -> يجلب 14000 شمعة ساعة لكل عملة إلى hist/ (Binance العامة)
// 2) python3 -m http.server 8123 & ثم node tools/backtest/dump-features.js   -> يشغّل محرك index.html عند كل نقطة تاريخية ويحفظ f13.json
// 3) node tools/backtest/backtest-recs.js          -> يحاكي الصفقات ويطبع Baseline مقابل التعديلات
// اختبار تاريخي لمحرك التوصيات: يستخدم إخراج المحرك الفعلي (f13.json) + شموع hist لمحاكاة الصفقات
const fs=require('fs');const rows=JSON.parse(fs.readFileSync((process.env.FEAT||'f13.json')));
const H={};const IDX={};for(const f of fs.readdirSync((process.env.HIST||'hist'))){const s=f.replace('.json','');H[s]=JSON.parse(fs.readFileSync((process.env.HIST||'hist')+'/'+f));IDX[s]=new Map(H[s].map((k,i)=>[k[0],i]))}
const FEE=.001,SLIP=.0005;
// تجميع 4س ويومي (EMA20) بدون تسريب مستقبل
const ema=(a,n)=>{const k=2/(n+1);let e=a[0];const o=[e];for(let i=1;i<a.length;i++){e=a[i]*k+e*(1-k);o.push(e)}return o};
const AGG={};function agg(s,h){const key=s+h;if(AGG[key])return AGG[key];const K=H[s],B=[];let cur=null;for(const k of K){const b=Math.floor(k[0]/(h*36e5))*h*36e5;if(!cur||cur.t!==b){cur={t:b,c:k[4],h:k[2],l:k[3],o:k[1],n:0};B.push(cur)}cur.c=k[4];cur.h=Math.max(cur.h,k[2]);cur.l=Math.min(cur.l,k[3]);cur.n++}const cl=B.map(x=>x.c);return AGG[key]={B,e20:ema(cl,20),map:new Map(B.map((x,i)=>[x.t,i]))}}
function ext4(s,T){const A=agg(s,4),i=A.map.get(Math.floor((T-1)/(4*36e5))*4*36e5);if(i==null||i<25)return NaN;return {e20:A.e20[i-(A.B[i].n<4?1:0)]}}
function dayInfo(s,T){const A=agg(s,24);let i=A.map.get(Math.floor((T-1)/(24*36e5))*24*36e5);if(i==null)return null;if(A.B[i].n<24)i--;if(i<22)return null;return {c:A.B[i].c,e20:A.e20[i],e20p:A.e20[i-3]}}
// محاكاة صفقة بقواعد التطبيق: 40% عند T1 ثم الوقف للتعادل، 30% عند T2، الباقي عند T3؛ وقف زمني 72س لو لم يتحقق T1
function simTrade(s,T,c,stop,o){const K=H[s],i0=IDX[s].get(T);if(i0==null)return null;const e=c*(1+SLIP),risk=e-stop;if(!(risk>0))return null;
 const t1=e+1.5*risk,t2=e+2.5*risk,t3=e+4*risk;let q=1,pnl=0,stp=stop,d1=0,d2=0,tgt1=o.t1||t1;const end=Math.min(K.length-1,i0+(o.hold||72)*3);
 for(let j=i0;j<=Math.min(K.length-1,i0+168);j++){const k=K[j];
  if(o.be&&!d1&&k[2]>=e+o.be*risk&&k[2]<tgt1)stp=Math.max(stp,e*1.003);
  if(k[3]<=stp){const x=Math.min(stp,k[1]);pnl+=q*(x*(1-SLIP)*(1-FEE)/(e*(1+FEE))-1);q=0;break}
  if(!d1&&k[2]>=tgt1){const f=.4;pnl+=f*(tgt1*(1-SLIP)*(1-FEE)/(e*(1+FEE))-1);q-=f;d1=1;stp=Math.max(stp,e*1.003)}
  if(d1&&!d2&&k[2]>=t2){const f=.3;pnl+=f*(t2*(1-SLIP)*(1-FEE)/(e*(1+FEE))-1);q-=f;d2=1}
  if(d2&&k[2]>=t3){pnl+=q*(t3*(1-SLIP)*(1-FEE)/(e*(1+FEE))-1);q=0;break}
  if(!d1&&(j-i0)>=(o.hold||72)){pnl+=q*(k[4]*(1-SLIP)*(1-FEE)/(e*(1+FEE))-1);q=0;break}}
 if(q>0){const k=K[Math.min(K.length-1,i0+168)];pnl+=q*(k[4]*(1-SLIP)*(1-FEE)/(e*(1+FEE))-1)}
 return {pct:pnl*100,R:pnl*e/risk,exit:i0}}
function run(gate,o={}){o=Object.assign({maxPos:3,slot:.25,hold:72,rank:r=>r.conv},o);const byT=new Map();for(const r of rows){if(!byT.has(r.T))byT.set(r.T,[]);byT.get(r.T).push(r)}
 let eq=1000,peak=1000,dd=0;const open=[],trades=[];const cool={};
 for(const [T,rs] of byT){for(let k=open.length-1;k>=0;k--)if(open[k].until<=T){const x=open.splice(k,1)[0];eq+=x.pnlUsd}
  const cand=[];for(const r of rs){if(open.some(p=>p.s===r.sym)||(cool[r.sym]&&T-cool[r.sym]<24*36e5))continue;const g=gate(r,T);if(g)cand.push({r,size:g.size||1,t1:g.t1})}
  cand.sort((a,b)=>o.rank(b.r)-o.rank(a.r));
  for(const c of cand){if(open.length>=o.maxPos)break;const r=c.r;const tr=simTrade(r.sym,T,r.c,r.stop,{hold:o.hold,t1:c.t1,be:o.be});if(!tr)continue;
   const amt=eq*o.slot*c.size;const usd=amt*tr.pct/100;const dur=((()=>{ // مدة الصفقة التقريبية: حتى الخروج
    return 0})());
   open.push({s:r.sym,until:T+ (o.holdBlock||72)*36e5,pnlUsd:usd});eq-=0;trades.push({s:r.sym,T,pct:tr.pct,R:tr.R,usd,size:c.size});cool[r.sym]=T}
  }
 // محفظة مبسطة: نجمع ربح الصفقات بحجم 25% من الحساب الجاري بترتيب الزمن
 let E=1000;peak=1000;dd=0;const sorted=trades.slice().sort((a,b)=>a.T-b.T);for(const t of sorted){E+=E*o.slot*t.size*t.pct/100;peak=Math.max(peak,E);dd=Math.max(dd,1-E/peak)}
 const w=trades.filter(t=>t.pct>0),l=trades.filter(t=>t.pct<=0),gp=w.reduce((a,t)=>a+t.pct,0),gl=-l.reduce((a,t)=>a+t.pct,0);
 return {n:trades.length,win:trades.length?+(w.length/trades.length*100).toFixed(0):0,pf:+(gl?gp/gl:99).toFixed(2),expR:+(trades.reduce((a,t)=>a+t.R,0)/(trades.length||1)).toFixed(2),avg:+(trades.reduce((a,t)=>a+t.pct,0)/(trades.length||1)).toFixed(2),ret:+((E/1000-1)*100).toFixed(1),dd:+(dd*100).toFixed(1),trades}}
module.exports={rows,run,H,IDX,dayInfo,ext4,agg,simTrade};
if(require.main===module){
 const okb=r=>r.okSig&&r.stop<r.c;const mid=rows[Math.floor(rows.length/2)].T;
 const early=(r,T)=>{if(r.dts>0)return 1;const d=dayInfo(r.sym,T);return d&&d.c>d.e20&&d.e20>d.e20p&&(r.bos>0||r.st==='up')?.7:0};
 const OLD=(r,T)=>okb(r)&&!(r.r7>.10)&&r.dts>0?{}:null;                       // القواعد قبل التعديل
 const NEW=(r,T)=>{if(!okb(r)||r.r7>.12)return null;const s=early(r,T);if(!s)return null;const risk=r.c-r.stop;if(r.resP>0&&r.resN>=2&&(r.resP-r.c)/risk<.95)return null;return {size:s}}; // بعد التعديل
 const show=(name,res)=>{const t=res.trades,h1=t.filter(x=>x.T<mid),h2=t.filter(x=>x.T>=mid);const a=x=>x.length?(x.reduce((s,y)=>s+y.pct,0)/x.length).toFixed(2)+'%':'-';
  console.log(name.padEnd(8),'صفقات',String(res.n).padStart(4),'| ربح',res.win+'%','| PF',res.pf,'| توقع(R)',res.expR,'| متوسط',res.avg+'%','| عائد',res.ret+'%','| أقصى تراجع',res.dd+'%','| نصف1',h1.length,a(h1),'نصف2',h2.length,a(h2))};
 show('قبل',run(OLD));show('بعد',run(NEW));
 const bh=['BTC','ETH','SOL','XRP','NEAR','ADA','LINK','DOT','LTC','XLM','ATOM','BCH','UNI'].filter(s=>H[s]).map(s=>{const K=H[s];return K[K.length-1][4]/K[2000][4]});console.log('شراء وحيازة متساوي الأوزان:',((bh.reduce((a,b)=>a+b)/bh.length-1)*100).toFixed(0)+'%')}
