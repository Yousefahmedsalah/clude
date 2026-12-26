// اختبار خارج العينة: نفس المحرك على كل التاريخ من 2022، مقسّم إلى تطوير (2022-2024) وامتحان (2025-2026).
// التشغيل: FROM=2022-01-01 HIST=hist5y node tools/backtest/fetch-hist.js  ثم  HIST=hist5y node tools/backtest/oos.js
process.env.HIST=process.env.HIST||'hist5y';
const {S4}=require('./backtest-recs.js');
const sma=(a,p)=>{const o=Array(a.length).fill(NaN);let s=0;for(let i=0;i<a.length;i++){s+=a[i];if(i>=p)s-=a[i-p];if(i>=p-1)o[i]=s/p}return o};
const ema=(a,p)=>{const o=Array(a.length).fill(NaN),k=2/(p+1);let s=0;for(let i=0;i<a.length;i++){if(i<p){s+=a[i];if(i==p-1)o[i]=s/p}else o[i]=a[i]*k+o[i-1]*(1-k)}return o};
const syms=Object.keys(S4),T=S4.BTC.B.map(b=>b.t);
for(const s of syms){const A=S4[s];A.e300=ema(A.c,300);A.e1200=ema(A.c,1200);A.v6=sma(A.v,6);A.v180=sma(A.v,180);A.tbr6=sma(A.tbr,6);A.tbr42=sma(A.tbr,42);A.gk180=sma(A.gk30,150)}
const M=[];const F={};for(const s of syms)F[s]=[];
T.forEach((t,k)=>{const a=[];for(const s of syms){const A=S4[s],i=A.map.get(t);if(i==null||i<205||!isFinite(A.gk30[i]))continue;
 const c=A.c,ci=c[i],b=A.B[i],rng=Math.max(b.h-b.l,1e-12);let hi=0,lo=1e18;for(let j=Math.max(0,i-179);j<=i;j++){hi=Math.max(hi,A.B[j].h);lo=Math.min(lo,A.B[j].l)}
 let v1=0,v4=0;for(let j=i-23;j<=i;j++)v1+=A.lr[j]**2;for(let j=i-20;j<=i;j++)v4+=(A.lr[j]+A.lr[j-1]+A.lr[j-2]+A.lr[j-3])**2;
 const r=n=>i>=n?ci/c[i-n]-1:NaN;
 const f={i,s,r1:r(1),r6:r(6),r12:r(12),r18:r(18),r42:r(42),r84:r(84),r180:r(180),e50:ci/A.e50[i]-1,e300:ci/A.e300[i]-1,e1200:ci/A.e1200[i]-1,rsi:A.rsi14[i],relvol:Math.log(b.v/A.vma20[i]+.1),volup:Math.log(A.v6[i]/A.v180[i]),flow:A.tbr[i]-A.tbr12[i],tbr6:A.tbr6[i],tbr12:A.tbr12[i],tbr42:A.tbr42[i],bos:ci>A.B[i-1].h?1:0,bull:ci>b.o?1:0,clv:(ci-b.l)/rng,vol:Math.sqrt(A.gk30[i]),vt:Math.sqrt(A.gk6[i]/(A.gk30[i]||1e-9)),hi30:ci/hi-1,lo30:ci/lo-1,vr:(v4/21)/(4*(v1/24)||1e-9),gk6:A.gk6[i],gk30:A.gk30[i]};
 a.push(f);F[s][i]=f}
 if(a.length<8){M.push(null);return}const mean=g=>a.reduce((x,f)=>x+g(f),0)/a.length;
 const m={t,k,a,n:a.length,r6:mean(f=>f.r6),r12:mean(f=>f.r12),r18:mean(f=>f.r18),r42:mean(f=>f.r42||0),r180:mean(f=>f.r180||0),vt:Math.sqrt(mean(f=>f.gk6)/mean(f=>f.gk30)),b50:mean(f=>f.e50>0?1:0),b300:mean(f=>f.e300>0?1:0),bullBreadth:mean(f=>f.bull),tbrMkt:mean(f=>f.tbr6),vr:mean(f=>f.vr)};
 const B=S4.BTC,i=B.map.get(t);m.btc1200=B.c[i]/B.e1200[i]-1;m.btc300=B.c[i]/B.e300[i]-1;m.btc42=B.c[i]/B.c[i-42]-1;m.vol=mean(f=>f.vol);
 a.slice().sort((x,y)=>x.vol-y.vol).forEach((f,idx)=>f.rv=idx/(a.length-1));
 for(const f of a){const bos=f.bos,re=f.r6-m.r6;f.m=m;f.idio=(f.r18-m.r18)<-.07&&m.r18>-.02;let al=-.005+.021*(m.vt-1)-.026*m.r18+.003*f.relvol+.012*re+.003*bos+.008*f.flow;if(bos&&m.r12<-.025&&(f.r12<-.085||f.r18<-.105))al+=.01;if(m.vr>1.08&&m.b50>=.55&&re>.02&&bos&&f.rsi>=50&&f.rsi<=68&&f.flow>=.005)al+=.009;f.alpha=al;f.rank=(f.tbr6-.5)*2+(m.bullBreadth-.5)*.5-.3*f.rv-.2*re;f.atr=S4[f.s].atr14[f.i]/S4[f.s].c[f.i]}
 M.push(m)});
const FEE=.001,SL=.0005;
function sim(o,a,b){a=Date.parse(a);b=Date.parse(b);const mp=o.maxPos||5,slot=o.slot||.22;let cash=1000,peak=1000,dd=0;const pos={},cool={},coolLoss={},tr=[];let eqL=1000;
 for(let k=0;k<M.length;k++){const m=M[k];if(!m||m.t<a||m.t>=b)continue;const ix={};for(const f of m.a)ix[f.s]=f;
  for(const s in pos){const A=S4[s],i=A.map.get(m.t);if(i==null)continue;const p=pos[s],q=A.B[i];
   if(q.l<=p.stop){const x=Math.min(p.stop,q.o),net=p.q*x*(1-SL)*(1-FEE)+p.got;cash+= p.q*x*(1-SL)*(1-FEE);const pct=(net/p.cost-1)*100;tr.push({s,t:m.t,k0:p.k,pct,pnl:(net-p.cost)/p.eq*100,mk:p.mk});cool[s]=k;if(pct<-1.5)coolLoss[s]=k;delete pos[s];continue}
   if(o.partial&&!p.hit1&&q.h>=p.tp){const x=Math.max(p.tp,q.o),q1=p.q*o.partial,leg=q1*x*(1-(o.limitTP?0:SL))*(1-FEE);cash+=leg;p.got+=leg;p.q-=q1;p.hit1=true;p.stop=Math.max(p.stop,p.e+(o.beAtr??.3)*p.atr);
    if(q.h>=p.tp2){const x2=Math.max(p.tp2,q.o),leg2=p.q*x2*(1-(o.limitTP?0:SL))*(1-FEE),net=p.got+leg2;cash+=leg2;const pct=(net/p.cost-1)*100;tr.push({s,t:m.t,k0:p.k,pct,pnl:(net-p.cost)/p.eq*100,mk:p.mk});cool[s]=k;delete pos[s];continue}
    if(k-p.k>=p.hold){const leg2=p.q*q.c*(1-SL)*(1-FEE),net=p.got+leg2;cash+=leg2;const pct=(net/p.cost-1)*100;tr.push({s,t:m.t,k0:p.k,pct,pnl:(net-p.cost)/p.eq*100,mk:p.mk});cool[s]=k;delete pos[s]}continue}
   let x=null,isTP=false;const curTp=p.hit1?p.tp2:p.tp;if(q.h>=curTp){x=Math.max(curTp,q.o);isTP=true}else if(k-p.k>=p.hold)x=q.c;
   if(x!=null){const leg=p.q*x*(1-(o.limitTP&&isTP?0:SL))*(1-FEE),net=p.got+leg;cash+=leg;const pct=(net/p.cost-1)*100;tr.push({s,t:m.t,k0:p.k,pct,pnl:(net-p.cost)/p.eq*100,mk:p.mk});cool[s]=k;if(pct<-1.5)coolLoss[s]=k;delete pos[s]}
   else{if(q.h>p.hi)p.hi=q.h;if(!o.partial&&o.trail!==0&&p.hi>=p.e+2*p.atr)p.stop=Math.max(p.stop,p.hi-1.4*p.atr)}}
  const px=s=>ix[s]?S4[s].c[ix[s].i]:pos[s].e;let eq=cash;for(const s in pos)eq+=pos[s].q*px(s);
  const cands=o.pick(m).filter(c=>!pos[c.f.s]&&!(cool[c.f.s]!=null&&k-cool[c.f.s]<(o.cool??2))&&!(o.lossCool&&coolLoss[c.f.s]!=null&&k-coolLoss[c.f.s]<o.lossCool));
  if(o.rotateStale&&cands.length>0&&Object.keys(pos).length>=mp){let stS=null,old=1e18;for(const s in pos){const p=pos[s],cur=px(s);if(!p.hit1&&k-p.k>=9&&cur>=p.e-.6*p.atr&&cur<=p.e+.4*p.atr&&p.k<old){old=p.k;stS=s}}if(stS){const p=pos[stS],leg=p.q*px(stS)*(1-SL)*(1-FEE),net=p.got+leg;cash+=leg;tr.push({s:stS,t:m.t,k0:p.k,pct:(net/p.cost-1)*100,pnl:(net-p.cost)/p.eq*100});cool[stS]=k;delete pos[stS]}}
  if(Object.keys(pos).length<mp)for(const c of cands){const s=c.f.s;if(Object.keys(pos).length>=mp)break;const amt=Math.min(cash,eq*(c.slot||slot)*(c.w||1));if(amt<20)break;
   const C=S4[s].c[c.f.i],at=c.f.atr*C,e=C*(1+SL);cash-=amt;pos[s]={q:amt*(1-FEE)/e,got:0,hit1:false,e,cost:amt,eq,k,hi:e,atr:at,stop:e-(o.stop||2.8)*at,tp:e+(o.tp||2.6)*at,tp2:e+(o.tp2||3.1)*at,hold:o.hold||15}}
  eq=cash;for(const s in pos)eq+=pos[s].q*px(s);peak=Math.max(peak,eq);dd=Math.max(dd,1-eq/peak);eqL=eq}
 const w=tr.filter(x=>x.pct>0),gp=w.reduce((p,x)=>p+x.pnl,0),gl=-tr.filter(x=>x.pct<=0).reduce((p,x)=>p+x.pnl,0);
 return {n:tr.length,win:+(w.length/tr.length*100).toFixed(1),pf:+(gp/gl).toFixed(2),avg:+(tr.reduce((p,x)=>p+x.pct,0)/tr.length).toFixed(2),ret:+(eqL/10-100).toFixed(1),dd:+(dd*100).toFixed(0),tr}}
const v1=m=>m.a.filter(f=>f.bull&&!f.idio&&f.rsi<76&&f.alpha>=.01).map(f=>({f,score:f.alpha})).sort((x,y)=>y.score-x.score);
const v2=m=>m.a.filter(f=>f.bull&&!f.idio&&f.rsi<76&&f.alpha>=.008&&f.rv<.67).map(f=>({f,score:f.alpha})).sort((x,y)=>y.score-x.score);
const v3=m=>m.a.filter(f=>f.bull&&f.clv>=.55&&f.tbr6>=.495&&!f.idio&&f.rsi<76&&f.rv<.67&&f.alpha>=.008&&!(m.vt>1.60&&m.bullBreadth<.55)).map(f=>({f,score:f.rank})).sort((x,y)=>y.score-x.score);
const P={'2022':['2022-03-01','2023-01-01'],'2023':['2023-01-01','2024-01-01'],'2024':['2024-01-01','2025-01-01'],'2025':['2025-01-01','2026-01-01'],'2026':['2026-01-01','2027-01-01'],'2022-2024':['2022-03-01','2025-01-01'],'2025-2026':['2025-01-01','2027-01-01'],'الكل':['2022-03-01','2027-01-01']};
for(const [n,cfg] of [
  ['v1 السابق: alpha≥1.0%',{pick:v1}],
  ['v2 السابق: alpha≥0.8% + استبعاد الثلث الأكثر تذبذباً',{pick:v2}],
  ['v3 هدف واحد (2.75×ATR / 72س)',{pick:v3,tp:2.75,hold:18,lossCool:6,trail:0}],
  ['v3.1 الجني المزدوج وقفل الربح (50% @ 2.0×ATR + قفل +0.3×ATR + 50% @ 3.1×ATR + Limit TP)',{maxPos:4,pick:m=>v3(m).map(c=>({...c,slot:c.score>.02?.33:.26})),partial:.5,tp:2.0,tp2:3.1,beAtr:.3,hold:18,lossCool:6,limitTP:true}]
]){console.log(n);const o={};for(const k in P){const r=sim(cfg,...P[k]);const sd=Math.sqrt(r.tr.reduce((a,x)=>a+(x.pct-r.avg)**2,0)/r.n);r.t=+(r.avg/sd*Math.sqrt(r.n)).toFixed(2);delete r.tr;o[k]=r}console.table(o)}
