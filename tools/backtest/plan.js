// اختبار الخطة الكاملة قبل/بعد (2019–2026): جزء أساسي BTC/ETH (متوسط 50 يوماً) + علاوة Coinbase + محرك التدفق الكمي v3 (CLV≥55% + TBR6≥49.5% + حارس الانهيار + 2.75×ATR / 72س).
// البيانات:  FROM=2019-01-01 HIST=hist8y node tools/backtest/fetch-hist.js   ثم   HIST=hist8y node tools/backtest/plan.js
// الدخول على إغلاق 4 ساعات، والتنفيذ على شموع الساعة. رسوم 0.1% + انزلاق 0.05% لكل طرف. لو لمس الوقف والهدف في نفس الساعة نحسبه وقفاً.
const fs=require('fs');const DIR=process.env.HIST||'hist9y',H1=36e5,H4=144e5,DAY=864e5;
const COINS='BTC,ETH,SOL,XRP,NEAR,ADA,LINK,DOT,LTC,XLM,ATOM,BCH,UNI,AVAX,ALGO,HBAR,GRT,SUI,APT,ARB,OP,RENDER,FET,ICP,FIL,VET,STX,SEI'.split(',');
const sma=(a,p)=>{const o=new Float64Array(a.length).fill(NaN);let s=0;for(let i=0;i<a.length;i++){s+=a[i];if(i>=p)s-=a[i-p];if(i>=p-1)o[i]=s/p}return o};
const ema=(a,p)=>{const o=new Float64Array(a.length).fill(NaN),k=2/(p+1);let s=0;for(let i=0;i<a.length;i++){if(i<p){s+=a[i];if(i==p-1)o[i]=s/p}else o[i]=a[i]*k+o[i-1]*(1-k)}return o};
const rsi=(c,p)=>{const n=c.length,o=new Float64Array(n).fill(NaN);let g=0,l=0;for(let i=1;i<n;i++){const d=c[i]-c[i-1],u=d>0?d:0,w=d<0?-d:0;if(i<=p){g+=u/p;l+=w/p}else{g=(g*(p-1)+u)/p;l=(l*(p-1)+w)/p}if(i>=p)o[i]=l===0?100:100-100/(1+g/l)}return o};
const atr=(B,p)=>{const o=new Float64Array(B.length).fill(NaN);let s=0;B.forEach((b,i)=>{const t=i?Math.max(b.h-b.l,Math.abs(b.h-B[i-1].c),Math.abs(b.l-B[i-1].c)):b.h-b.l;if(i<p){s+=t;if(i==p-1)o[i]=s/p}else o[i]=(o[i-1]*(p-1)+t)/p});return o};
// ===== البيانات والميزات (نفس معادلات index.html) =====
const X={};for(const s of COINS){const f=`${DIR}/${s}.json`;if(!fs.existsSync(f))continue;const K=JSON.parse(fs.readFileSync(f));if(K.length<2500)continue;
  const t0=K[0][0],n=Math.round((K[K.length-1][0]-t0)/H1)+1,[o,h,l,c,v,tb]=Array.from({length:6},()=>new Float64Array(n)),has=new Uint8Array(n);
  for(const k of K){const i=Math.round((k[0]-t0)/H1);o[i]=k[1];h[i]=k[2];l[i]=k[3];c[i]=k[4];v[i]=k[5];tb[i]=k[6];has[i]=1}
  for(let i=1;i<n;i++)if(!has[i])o[i]=h[i]=l[i]=c[i]=c[i-1];
  const B=[];for(let i=Math.round((Math.ceil(t0/H4)*H4-t0)/H1);i+3<n;i+=4){const b={t:t0+i*H1,o:o[i],h:0,l:1e18,c:c[i+3],v:0,tb:0,i1:i+3};for(let j=i;j<i+4;j++){b.h=Math.max(b.h,h[j]);b.l=Math.min(b.l,l[j]);b.v+=v[j];b.tb+=tb[j]}B.push(b)}
  const C=Float64Array.from(B,b=>b.c),lr=C.map((x,i)=>i?Math.log(x/C[i-1]):0),gk=Float64Array.from(B,b=>Math.max(0,.5*Math.log(b.h/b.l)**2-(2*Math.LN2-1)*Math.log(b.c/b.o)**2)),tbr=Float64Array.from(B,b=>b.v>0?b.tb/b.v:.5),clv=Float64Array.from(B,b=>b.h>b.l?(b.c-b.l)/(b.h-b.l):.5);
  X[s]={t0,n,o,h,l,c,B,N:B.length,C,lr,tbr,tbr6:sma(tbr,6),tbr12:sma(tbr,12),clv,e50:ema(C,50),vma:sma(B.map(b=>b.v),20),rsi:rsi(C,14),atr:atr(B,14),gk6:sma(gk,6),gk30:sma(gk,30)}}
const syms=Object.keys(X),at=(A,t)=>Math.round((t-A.B[0].t)/H4);
// ===== الجزء الأساسي: إغلاق يومي 00:00 UTC مقابل متوسط 50 يوماً، بهامش 1% لتقليل الدخول والخروج الكاذب =====
const CORE={};for(const s of ['BTC','ETH']){const A=X[s],T=[],C=[];for(let i=Math.round((Math.ceil(A.t0/DAY)*DAY-A.t0)/H1);i+23<A.n;i+=24){T.push(A.t0+i*H1);C.push(A.c[i+23])}const ma=sma(C,50);let on=0;CORE[s]={T,C,ma,on:C.map((c,i)=>on=isFinite(ma[i])?(c>ma[i]*1.01?1:c<ma[i]*.99?0:on):0)}}
const dayIdx=(D,t)=>Math.round((t-D.T[0])/DAY);
// ===== علاوة Coinbase: (إغلاق BTC-USD في Coinbase ÷ BTCUSDT في Binance - 1)، متوسط 7 أيام، ثم انحرافها عن معتاد 60 يوماً =====
async function premium(){const f=`${DIR}/cb_BTC-USD.json`;let a=fs.existsSync(f)?JSON.parse(fs.readFileSync(f)):null;
  if(!a){a=[];const T1=Date.now()/1e3;for(let t=CORE.BTC.T[0]/1e3;t<T1;t+=300*86400){const r=await fetch(`https://api.coinbase.com/api/v3/brokerage/market/products/BTC-USD/candles?granularity=ONE_DAY&start=${t}&end=${Math.min(T1,t+299*86400)|0}`);if(!r.ok)throw new Error('coinbase '+r.status);for(const c of (await r.json()).candles)a.push([+c.start*1e3,+c.open,+c.close])}fs.writeFileSync(f,JSON.stringify(a.sort((x,y)=>x[0]-y[0])))}
  const m=new Map(a.map(x=>[Math.floor(x[0]/DAY)*DAY,x[2]]));let last=0;const p=sma(CORE.BTC.T.map((t,i)=>m.has(t)?last=(m.get(t)/CORE.BTC.C[i]-1)*1e4:last),7);
  return p.map((x,i)=>{if(i<66)return 0;const w=p.slice(i-59,i+1),mu=w.reduce((q,y)=>q+y,0)/60,sd=Math.sqrt(w.reduce((q,y)=>q+(y-mu)**2,0)/60)||1;return (x-mu)/sd})}
function market(z){const M=[],T0=Math.min(...syms.map(s=>X[s].B[0].t)),T1=Math.max(...syms.map(s=>X[s].B[X[s].N-1].t));
  for(let t=T0;t<=T1;t+=H4){const a=[];for(const s of syms){const A=X[s],i=at(A,t);if(i<205||i>=A.N)continue;const c=A.C[i],b=A.B[i],r=n=>c/A.C[i-n]-1;let v1=0,v4=0;for(let j=i-23;j<=i;j++)v1+=A.lr[j]**2;for(let j=i-20;j<=i;j++)v4+=(A.lr[j]+A.lr[j-1]+A.lr[j-2]+A.lr[j-3])**2;
      a.push({s,i,t,c,atr:A.atr[i],r6:r(6),r12:r(12),r18:r(18),up:c>A.e50[i]?1:0,rsi:A.rsi[i],rv:Math.log(b.v/(A.vma[i]||1)+.1),flow:A.tbr[i]-A.tbr12[i],tbr6:isFinite(A.tbr6[i])?A.tbr6[i]:.5,clv:A.clv[i],bos:c>A.B[i-1].h?1:0,bull:c>b.o,g6:A.gk6[i],g30:A.gk30[i],vr:(v4/21)/(4*(v1/24)||1e-12)})}
    if(a.length<8){M.push(null);continue}const mean=k=>a.reduce((x,f)=>x+f[k],0)/a.length,bullBreadth=a.reduce((x,f)=>x+(f.bull?1:0),0)/a.length;
    const m={t,a,r6:mean('r6'),r12:mean('r12'),r18:mean('r18'),vt:Math.sqrt(mean('g6')/mean('g30')),b50:mean('up'),vr:mean('vr'),bullBreadth,tbrMkt:mean('tbr6')};
    const d=dayIdx(CORE.BTC,Math.floor((t+H4)/DAY)*DAY-DAY);m.z=d>=0&&d<z.length?z[d]:0;m.daily=(t+H4)%DAY===0;a.slice().sort((x,y)=>x.g30-y.g30).forEach((f,j)=>f.rank=j/(a.length-1));
    for(const f of a){const re=f.r6-m.r6;f.idio=f.r18-m.r18<-.07&&m.r18>-.02;
      f.alpha=-.005+.021*(m.vt-1)-.026*m.r18+.003*f.rv+.012*re+.003*f.bos+.008*f.flow+(f.bos&&m.r12<-.025&&(f.r12<-.085||f.r18<-.105)?.01:0)+(m.vr>1.08&&m.b50>=.55&&re>.02&&f.bos&&f.rsi>=50&&f.rsi<=68&&f.flow>=.005?.009:0);
      f.rankScore=(f.tbr6-.5)*2+(m.bullBreadth-.5)*.5-.3*f.rank-.2*re}M.push(m)}return M}
// ===== صفقة سريعة واحدة: وقف 2.8 ATR، وفي v3.1 جني 50% عند +2.0 ATR مع قفل الوقف عند +0.3 ATR والباقي عند +3.1 ATR أو 72س =====
const memo=new Map();function trade(f,o){const tpA=o.tpAtr||2.6,tp2A=o.tp2Atr||tpA,part=o.partial||0,beA=o.beAtr??.3,hH=o.holdH||60,tr=!!o.trail;
  const key=`${f.s}:${f.t}:${tpA}:${tp2A}:${part}:${hH}:${tr?1:0}`;if(memo.has(key))return memo.get(key);
  const A=X[f.s],i0=A.B[f.i].i1+1,tp1=f.c+tpA*f.atr,tp2=f.c+tp2A*f.atr;let r=null,stop=f.c-2.8*f.atr,hi=f.c,left=1,cashAcc=0,hit1=false;
  const netX=x=>.999*x*.9995*.999/(f.c*1.0005);
  for(let j=i0;j<A.n;j++){
    if(A.l[j]<=stop){cashAcc+=left*netX(Math.min(stop,A.o[j]));r={pct:(cashAcc-1)*100,cash:cashAcc,tx:A.t0+(j+1)*H1};break}
    if(part>0&&!hit1&&A.h[j]>=tp1){cashAcc+=part*netX(Math.max(tp1,A.o[j]));left-=part;hit1=true;stop=Math.max(stop,f.c+beA*f.atr);
      if(A.h[j]>=tp2){cashAcc+=left*netX(Math.max(tp2,A.o[j]));r={pct:(cashAcc-1)*100,cash:cashAcc,tx:A.t0+(j+1)*H1};break}}
    else if(A.h[j]>=(hit1?tp2:tp1)){cashAcc+=left*netX(Math.max(hit1?tp2:tp1,A.o[j]));r={pct:(cashAcc-1)*100,cash:cashAcc,tx:A.t0+(j+1)*H1};break}
    if(j-i0+1>=hH){cashAcc+=left*netX(A.c[j]);r={pct:(cashAcc-1)*100,cash:cashAcc,tx:A.t0+(j+1)*H1};break}
    hi=Math.max(hi,A.h[j]);if(tr&&hi>=f.c+2*f.atr&&(j-i0)%4===3)stop=Math.max(stop,hi-1.4*f.atr)}
  memo.set(key,r);return r}
const clip=x=>Math.max(-1.5,Math.min(1.5,x));
const OLD={core:0,slots:4,slot:.25,trail:true,tpAtr:2.6,holdH:60,pick:m=>m.a.map(f=>({f,k:f.alpha,rk:f.alpha}))};
const V2={core:.5,slots:4,slot:.125,trail:false,tpAtr:2.6,holdH:60,pick:m=>m.a.filter(f=>f.s!=='BTC'&&f.s!=='ETH').map(f=>({f,k:f.alpha+.003*clip(m.z),rk:f.alpha+.003*clip(m.z)}))};
const NEW={core:.5,capFast:true,v3:true,lossCool:true,slots:4,slot:.165,trail:false,partial:.5,tpAtr:2.0,tp2Atr:3.1,beAtr:.3,holdH:72,pick:m=>m.a.filter(f=>f.s!=='BTC'&&f.s!=='ETH').map(f=>({f,k:f.alpha+.003*clip(m.z),rk:f.rankScore+.05*clip(m.z)}))};
// ===== محفظة واحدة تتشارك رأس المال =====
function run(M,o,from,to){const a=Date.parse(from),b=Date.parse(to),COST=.0015;let cash=1,pk=1,dd=0,last=1,used=0,nb=0;const pos={},cool={},q={BTC:0,ETH:0},in0={},yr={},fast=[],core=[],rs=[];
  M.forEach((m,k)=>{if(!m||m.t<a||m.t>=b)return;const now=m.t+H4,px=s=>X[s].C[Math.min(at(X[s],m.t),X[s].N-1)],Y=yr[new Date(m.t).getUTCFullYear()]??={s:last,n:0,w:0,sum:0};
    for(const s in pos)if(pos[s].r.tx<=now){const p=pos[s];cash+=p.amt*p.r.cash;fast.push(p.r.pct);Y.n++;Y.sum+=p.r.pct;if(p.r.pct>0)Y.w++;cool[s]=k+(o.lossCool&&p.r.pct<-1.5?6:2);delete pos[s]}
    const eq=()=>{let e=cash;for(const s in pos)e+=pos[s].amt*px(s)/pos[s].c;for(const s in q)e+=q[s]*px(s);return e};let e=eq();
    if(o.core&&m.daily)for(const s of ['BTC','ETH']){const D=CORE[s],i=dayIdx(D,now-DAY);if(i<51)continue;const g=D.on[i]*o.core/2,w=q[s]*px(s)/e;if(Math.abs(g-w)<.1*o.core&&!(g===0&&w>0))continue;
      if(g>w){const d=Math.min((g-w)*e,cash);if(d<.02*e)continue;if(!q[s])in0[s]=px(s);cash-=d;q[s]+=d*(1-COST)/px(s)}else{const x=g===0?q[s]:Math.min(q[s],(w-g)*e/px(s));q[s]-=x;cash+=x*px(s)*(1-COST);if(g===0){core.push((px(s)/in0[s]*(1-COST)**2-1)*100)}}}
    e=eq();const crash=o.v3&&m.vt>1.6&&m.bullBreadth<.55;
    if(!crash){const C=o.pick(m).filter(({f,k})=>k>=.008&&f.bull&&!f.idio&&f.rsi<76&&f.rank<.67&&(!o.v3||(f.clv>=.55&&f.tbr6>=.495))).sort((x,y)=>y.rk-x.rk);
      for(const {f} of C){if(Object.keys(pos).length>=o.slots)break;if(pos[f.s]||(cool[f.s]!=null&&k<cool[f.s]))continue;
        const fastUsed=Object.values(pos).reduce((s,p)=>s+p.amt,0),fastLeft=o.capFast?Math.max(0,e*(1-o.core)-fastUsed):cash;
        const amt=Math.min(cash,fastLeft,e*o.slot);if(amt<e*o.slot*.5)break;const r=trade(f,o);if(!r)continue;cash-=amt;pos[f.s]={amt,r,c:f.c}}}
    e=eq();used+=1-cash/e;nb++;pk=Math.max(pk,e);dd=Math.max(dd,1-e/pk);Y.e=e;if(m.daily){rs.push(e/last-1);last=e}});
  const n=rs.length,mu=rs.reduce((x,y)=>x+y,0)/n,sd=Math.sqrt(rs.reduce((x,y)=>x+(y-mu)**2,0)/n),sum=v=>v.reduce((x,y)=>x+y,0),W=v=>v.filter(x=>x>0),gl=-sum(fast.filter(x=>x<=0));
  return {cagr:(last**(365.25/n)-1)*100,tot:(last-1)*100,dd:dd*100,sharpe:mu/sd*Math.sqrt(365),used:used/nb*100,n:fast.length,win:W(fast).length/fast.length*100,avg:sum(fast)/fast.length,pf:sum(W(fast))/gl,core,yr}}
module.exports={X,CORE,premium,market,run,trade,OLD,V2,NEW,at,dayIdx};
if(require.main===module)(async()=>{const z=await premium(),M=market(z),f=(x,d=1)=>(x>=0?'+':'')+x.toFixed(d);
  const say=(n,r)=>console.log(n.padEnd(10),`سنوي ${f(r.cagr)}% (تراكمي ${f(r.tot)}%) · أقصى تراجع ${r.dd.toFixed(0)}% · شارب ${r.sharpe.toFixed(2)} | سريعة ${r.n}: ربح ${r.win.toFixed(1)}% متوسط ${f(r.avg,2)}% معامل ${r.pf.toFixed(2)}`+(r.core.length?` | أساسية ${r.core.length}: ربح ${(r.core.filter(x=>x>0).length/r.core.length*100).toFixed(0)}% متوسط ${f(r.core.reduce((x,y)=>x+y,0)/r.core.length)}%`:''));
  for(const w of [['2019-03-15','2022-01-01'],['2022-01-01','2025-01-01'],['2025-01-01','2027-01-01'],['2022-01-01','2027-01-01'],['2019-03-15','2027-01-01']]){console.log('\n'+w.join(' → '));say('قبل v1',run(M,OLD,...w));say('السابق v2',run(M,V2,...w));say('الحالي v3',run(M,NEW,...w))}
  const A=run(M,OLD,'2019-03-15','2027-01-01').yr,P2=run(M,V2,'2019-03-15','2027-01-01').yr,B=run(M,NEW,'2019-03-15','2027-01-01').yr;
  console.log('\nالسنة | صفقات v3 | ربح% | قبل v1 | السابق v2 | الحالي v3');
  for(const y in B)console.log(y,'|',B[y].n,'|',(B[y].w/B[y].n*100).toFixed(1),'|',f((A[y].e/A[y].s-1)*100),'|',f((P2[y].e/P2[y].s-1)*100),'|',f((B[y].e/B[y].s-1)*100));
  const R22=run(M,NEW,'2022-01-01','2027-01-01'),O22=run(M,OLD,'2022-01-01','2027-01-01'),R19=run(M,NEW,'2019-03-15','2027-01-01');
  console.log('\nREC_HIST JSON:',JSON.stringify({upd:'2026-12-26',n:R22.n,win:+R22.win.toFixed(1),avg:+R22.avg.toFixed(2),pf:+R22.pf.toFixed(2),cagr:Math.round(R22.cagr),cagr8y:Math.round(R19.cagr),cagrOld:Math.round(O22.cagr),dd:Math.round(R22.dd),ddOld:Math.round(O22.dd),core:{n:R22.core.length,win:Math.round(R22.core.filter(x=>x>0).length/R22.core.length*100),avg:+(R22.core.reduce((x,y)=>x+y,0)/R22.core.length).toFixed(1)},rows:Object.keys(B).map(y=>[y==='2019'?'2019*':y,B[y].n,+(B[y].w/B[y].n*100).toFixed(1),+((A[y].e/A[y].s-1)*100).toFixed(1),+((B[y].e/B[y].s-1)*100).toFixed(1)])}))})();
