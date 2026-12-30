// اختبار الخطة الكاملة قبل/بعد (2019–2026): جزء أساسي BTC/ETH (متوسط 50 يوماً) + علاوة Coinbase + صفقات سريعة بقاعدة «قوة الإشارة» v12.
// جديد v12: (1) «هبطة» بلا هدف سعر: وقف بعيد 6×ATR (وبحد أقصى 40%) وبيع الكل بعد 96 ساعة. (2) «ارتداد» هدف واحد +2.8×ATR بنفس الوقف البعيد حتى 72 ساعة. (3) «ازدحام الأفراد»: لو نسبة حسابات الشراء إلى البيع في العقود (وسيط 26 عملة) فوق معتاد 30 يوم بأكثر من 0.18 لوغاريتم، لا عادية ولا مساندة (الأيام في crowd-days.json، والحساب في tools/crowd.js).
//           متوسط المحاذاة الأربع منذ 2022: 83% ← 101% سنوياً، وصفقات 591 ← 542، وأسوأ تراجع 26% ← 25%. منذ 2019 أسوأ تراجع 33% ← 38%. القواعد اختيرت على نفس التاريخ، فالمتوقع بعدها أقل بكثير.
// جديد v11: «تبريد» للجزء الأساسي: بعد انتهاء قوة السوق، من اليوم 2 إلى 14، يبقى BTC وETH كاش ولو كانا فوق متوسط 50 يوماً (ما عدا أول 10 أيام من قفزة علاوة Coinbase). هذه الفترة كانت الأضعف: 36 من 61 فترة خاسرة منذ 2018.
// جديد v10: (1) «ارتداد» تعمل أيضاً عند «التجميع»: السوق عادي، ومتوسط العملات تحت قمة 30 يوماً بـ33% أو أكثر، وعلاوة Coinbase فوق معتادها قليلاً (Z ≥ 0.25). نفس الحجم والخروج والشراء الثاني.
//           (2) «ارتداد» بنوعيها لا تعمل لو BTC طالع أكثر من 1% خلال 24 ساعة (القفزة بدأت من دوننا).
//           (3) «سوق هادي بعد صعود»: تذبذب آخر 24 ساعة ليس أعلى من معتاد 5 أيام بـ20%، وBTC طالع خلال 7 أيام. القوية تصير «مساندة» صغيرة، والعادية تُلغى.
//           (4) العادية تُلغى أيضاً لو علاوة Coinbase سالبة بوضوح (Z أقل من -0.7).
// جديد v9: «ارتداد» صار على شراءين متساويين: الأول عند الإشارة، والثاني أمر Limit تحت سعر الإشارة بـ1.5×ATR بنفس الوقف والأهداف والمدة. يُلغى إذا وصل السعر الهدف 1 قبله. مجموع الصفقات السريعة مع الشراء الثاني حتى 75% من رأس المال.
// جديد v8: (1) «هبطة» تعمل أيضاً لما السوق قوي جداً (الشرطان معاً) ولو كانت العلاوة تحت 1.25.
//          (2) لما القوة من علاوة Coinbase وحدها وبدرجة متوسطة (Z بين 0.75 و1.25، وBTC لم يصعد 10% خلال 30 يوماً) تصير الإشارة «مساندة» بحجم صغير 8.25% وبحد أقصى 3 صفقات. هذه كانت أضعف فئة: ربحت 42% فقط.
// جديد v7: إشارة «ارتداد»: بالسوق العادي، لو نزل متوسط العملات 25% أو أكثر خلال 7 أيام، نشتري أبعد العملات عن قمة 30 يوماً بنفس حجم وخروج العادية (8.25%). لا تحتاج شمعة خضراء ولا درجة إشارة ولا علاوة.
// جديد v6: إشارة «شراء الهبطة»: لو نزل متوسط العملات 7% أو أكثر خلال 24 ساعة وعلاوة Coinbase قوية جداً (Z ≥ 1.25)، نشتري أبعد العملات عن قمة 30 يوماً بنفس حجم وخروج القوية. لا تحتاج شمعة خضراء ولا درجة إشارة.
// جديد v5: (1) الأساسي يدخل أيضاً أول 10 أيام من قفزة علاوة Coinbase (Z ≥ 1.25، ولا تتجدد حتى ترجع Z إلى 0 أو أقل) ولو كان السعر تحت المتوسط.
//          (2) الإشارة العادية تُلغى إذا هبطت علاوة العقود الدائمة عن معتادها (وسيط العملات أقل من -1.5 نقطة أساس).
//          (3) بالسوق القوي بعد تراجع (أقل من نصف العملات فوق متوسطها EMA50 على 4 ساعات) تدخل أيضاً إشارات درجتها 6 إلى 8 بحجم صغير 8.25%، بعد القوية في الترتيب، وبحد أقصى 3 صفقات.
// قوة الإشارة (0 عادية، 1 قوية، 2 قوية جداً) = شرط لكل من: BTC طالع 10% أو أكثر خلال 30 يوماً، وعلاوة Coinbase أعلى من معتادها (Z ≥ 0.75).
// القوية: 25% من رأس المال، هدف واحد +3.5×ATR، حتى 96 ساعة. العادية: 8.25%، نصف عند +2×ATR والباقي عند +3.1×ATR، حتى 72 ساعة. الوقف 2.8×ATR للكل.
// البيانات:  FROM=2019-01-01 HIST=hist8y node tools/backtest/fetch-hist.js   ثم   HIST=hist8y node tools/backtest/plan.js   (علاوة العقود من OKX في perp-med.json، ويحدّثها fetch-perp.js)
// الدخول على إغلاق 4 ساعات، والتنفيذ على شموع الساعة. رسوم 0.1% + انزلاق 0.05% لكل طرف. لو لمس الوقف والهدف في نفس الساعة نحسبه وقفاً.
// OFF=1..3 يزيح شموع 4 ساعات بهذا العدد من الساعات. شموع الموقع (OFF=0) محظوظة أكثر من غيرها، ومتوسط الأربعة هو التقدير العادل.
const fs=require('fs');const DIR=process.env.HIST||'hist9y',H1=36e5,H4=144e5,DAY=864e5,OFF=(+process.env.OFF||0)*H1;
const COINS='BTC,ETH,SOL,XRP,NEAR,ADA,LINK,DOT,LTC,XLM,ATOM,BCH,UNI,AVAX,ALGO,HBAR,GRT,SUI,APT,ARB,OP,RENDER,FET,ICP,FIL,VET,STX,SEI'.split(',');
const sma=(a,p)=>{const o=new Float64Array(a.length).fill(NaN);let s=0;for(let i=0;i<a.length;i++){s+=a[i];if(i>=p)s-=a[i-p];if(i>=p-1)o[i]=s/p}return o};
const ema=(a,p)=>{const o=new Float64Array(a.length).fill(NaN),k=2/(p+1);let s=0;for(let i=0;i<a.length;i++){if(i<p){s+=a[i];if(i==p-1)o[i]=s/p}else o[i]=a[i]*k+o[i-1]*(1-k)}return o};
const rsi=(c,p)=>{const n=c.length,o=new Float64Array(n).fill(NaN);let g=0,l=0;for(let i=1;i<n;i++){const d=c[i]-c[i-1],u=d>0?d:0,w=d<0?-d:0;if(i<=p){g+=u/p;l+=w/p}else{g=(g*(p-1)+u)/p;l=(l*(p-1)+w)/p}if(i>=p)o[i]=l===0?100:100-100/(1+g/l)}return o};
const rmax=(a,p)=>{const o=new Float64Array(a.length).fill(NaN),q=[];for(let i=0;i<a.length;i++){while(q.length&&a[q[q.length-1]]<=a[i])q.pop();q.push(i);if(q[0]<=i-p)q.shift();if(i>=p-1)o[i]=a[q[0]]}return o};
const atr=(B,p)=>{const o=new Float64Array(B.length).fill(NaN);let s=0;B.forEach((b,i)=>{const t=i?Math.max(b.h-b.l,Math.abs(b.h-B[i-1].c),Math.abs(b.l-B[i-1].c)):b.h-b.l;if(i<p){s+=t;if(i==p-1)o[i]=s/p}else o[i]=(o[i-1]*(p-1)+t)/p});return o};
// ===== البيانات والميزات (نفس معادلات index.html) =====
const X={};for(const s of COINS){const f=`${DIR}/${s}.json`;if(!fs.existsSync(f))continue;const K=JSON.parse(fs.readFileSync(f));if(K.length<2500)continue;
  const t0=K[0][0],n=Math.round((K[K.length-1][0]-t0)/H1)+1,[o,h,l,c,v,tb]=Array.from({length:6},()=>new Float64Array(n)),has=new Uint8Array(n);
  for(const k of K){const i=Math.round((k[0]-t0)/H1);o[i]=k[1];h[i]=k[2];l[i]=k[3];c[i]=k[4];v[i]=k[5];tb[i]=k[6];has[i]=1}
  for(let i=1;i<n;i++)if(!has[i])o[i]=h[i]=l[i]=c[i]=c[i-1];
  const B=[];for(let i=Math.round((Math.ceil((t0-OFF)/H4)*H4+OFF-t0)/H1);i+3<n;i+=4){const b={t:t0+i*H1,o:o[i],h:0,l:1e18,c:c[i+3],v:0,tb:0,i1:i+3};for(let j=i;j<i+4;j++){b.h=Math.max(b.h,h[j]);b.l=Math.min(b.l,l[j]);b.v+=v[j];b.tb+=tb[j]}B.push(b)}
  const C=Float64Array.from(B,b=>b.c),lr=C.map((x,i)=>i?Math.log(x/C[i-1]):0),gk=Float64Array.from(B,b=>Math.max(0,.5*Math.log(b.h/b.l)**2-(2*Math.LN2-1)*Math.log(b.c/b.o)**2)),tbr=Float64Array.from(B,b=>b.v>0?b.tb/b.v:.5),clv=Float64Array.from(B,b=>b.h>b.l?(b.c-b.l)/(b.h-b.l):.5);
  X[s]={t0,n,o,h,l,c,B,N:B.length,C,lr,tbr,tbr6:sma(tbr,6),tbr12:sma(tbr,12),clv,e50:ema(C,50),vma:sma(B.map(b=>b.v),20),rsi:rsi(C,14),atr:atr(B,14),h180:rmax(B.map(b=>b.h),180),gk6:sma(gk,6),gk30:sma(gk,30)}}
const syms=Object.keys(X),at=(A,t)=>Math.round((t-A.B[0].t)/H4);
// ===== الجزء الأساسي: إغلاق يومي 00:00 UTC مقابل متوسط 50 يوماً، بهامش 1% لتقليل الدخول والخروج الكاذب =====
const CORE={};for(const s of ['BTC','ETH']){const A=X[s],T=[],C=[];for(let i=Math.round((Math.ceil(A.t0/DAY)*DAY-A.t0)/H1);i+23<A.n;i+=24){T.push(A.t0+i*H1);C.push(A.c[i+23])}const ma=sma(C,50);let on=0;CORE[s]={T,C,ma,on:C.map((c,i)=>on=isFinite(ma[i])?(c>ma[i]*1.01?1:c<ma[i]*.99?0:on):0)}}
const dayIdx=(D,t)=>Math.round((t-D.T[0])/DAY);
// ===== تبريد (v11): أيام بعد انتهاء قوة السوق. القوة عند الإغلاق اليومي: BTC طالع 10% أو أكثر خلال 30 يوماً أو Z ≥ 0.75. من اليوم 2 إلى 14 بعد آخر إغلاق قوي يبقى الأساسي كاش =====
const COOL_FROM=2,COOL_TO=14,cooling=z=>{const C=CORE.BTC.C;let last=-1e9;return C.map((c,i)=>{const st=(i>=30&&c/C[i-30]-1>=.10)||z[i]>=.75;if(st)last=i;const d=i-last;return !st&&d>=COOL_FROM&&d<=COOL_TO?1:0})};
// ===== علاوة العقود الدائمة (وسيط العملات: متوسط 24 ساعة - متوسط 7 أيام) من perp-med.json =====
const PM=JSON.parse(fs.readFileSync(require('path').join(__dirname,'perp-med.json'))),perpAt=t=>{const v=PM.v[Math.floor((t-PM.t0)/H4+1e-6)];return v==null?null:v};
// ===== قفزة علاوة Coinbase: تشتغل عند Z ≥ 1.25، تنطفئ عند Z ≤ 0، وتُحتسب للأساسي أول 10 أيام فقط =====
const SURGE_ON=1.25,SURGE_OFF=0,SURGE_DAYS=10,surge=z=>{let on=0,n=0;return z.map(v=>{if(v>=SURGE_ON)on=1;else if(v<=SURGE_OFF)on=0;n=on?n+1:0;return n>0&&n<=SURGE_DAYS?1:0})};
// ===== علاوة Coinbase: (إغلاق BTC-USD في Coinbase ÷ BTCUSDT في Binance - 1)، متوسط 7 أيام، ثم انحرافها عن معتاد 60 يوماً =====
async function premium(){const f=`${DIR}/cb_BTC-USD.json`;let a=fs.existsSync(f)?JSON.parse(fs.readFileSync(f)):null;
  if(!a){a=[];const T1=Date.now()/1e3;for(let t=CORE.BTC.T[0]/1e3;t<T1;t+=300*86400){const r=await fetch(`https://api.coinbase.com/api/v3/brokerage/market/products/BTC-USD/candles?granularity=ONE_DAY&start=${t}&end=${Math.min(T1,t+299*86400)|0}`);if(!r.ok)throw new Error('coinbase '+r.status);for(const c of (await r.json()).candles)a.push([+c.start*1e3,+c.open,+c.close])}fs.writeFileSync(f,JSON.stringify(a.sort((x,y)=>x[0]-y[0])))}
  const m=new Map(a.map(x=>[Math.floor(x[0]/DAY)*DAY,x[2]]));let last=0;const p=sma(CORE.BTC.T.map((t,i)=>m.has(t)?last=(m.get(t)/CORE.BTC.C[i]-1)*1e4:last),7);
  return p.map((x,i)=>{if(i<66)return 0;const w=p.slice(i-59,i+1),mu=w.reduce((q,y)=>q+y,0)/60,sd=Math.sqrt(w.reduce((q,y)=>q+(y-mu)**2,0)/60)||1;return (x-mu)/sd})}
function market(z){const SG=surge(z),CD=cooling(z),M=[],T0=Math.min(...syms.map(s=>X[s].B[0].t)),T1=Math.max(...syms.map(s=>X[s].B[X[s].N-1].t));
  for(let t=T0;t<=T1;t+=H4){const a=[];for(const s of syms){const A=X[s],i=at(A,t);if(i<205||i>=A.N)continue;const c=A.C[i],b=A.B[i],r=n=>c/A.C[i-n]-1;let v1=0,v4=0;for(let j=i-23;j<=i;j++)v1+=A.lr[j]**2;for(let j=i-20;j<=i;j++)v4+=(A.lr[j]+A.lr[j-1]+A.lr[j-2]+A.lr[j-3])**2;
      a.push({s,i,t,c,atr:A.atr[i],r6:r(6),r12:r(12),r18:r(18),r42:r(42),up:c>A.e50[i]?1:0,rsi:A.rsi[i],rv:Math.log(b.v/(A.vma[i]||1)+.1),flow:A.tbr[i]-A.tbr12[i],tbr6:isFinite(A.tbr6[i])?A.tbr6[i]:.5,clv:A.clv[i],tbr12:A.tbr12[i],dh:c/A.h180[i]-1,bos:c>A.B[i-1].h?1:0,bull:c>b.o,g6:A.gk6[i],g30:A.gk30[i],vr:(v4/21)/(4*(v1/24)||1e-12)})}
    if(a.length<8){M.push(null);continue}const mean=k=>a.reduce((x,f)=>x+f[k],0)/a.length,bullBreadth=a.reduce((x,f)=>x+(f.bull?1:0),0)/a.length;
    const m={t,a,r6:mean('r6'),r12:mean('r12'),r18:mean('r18'),r42:mean('r42'),vt:Math.sqrt(mean('g6')/mean('g30')),b50:mean('up'),vr:mean('vr'),bullBreadth,tbrMkt:mean('tbr6'),dhm:mean('dh')};{const b=X.BTC,i=at(b,t),q=n=>i>=180&&i<b.N?b.C[i]/b.C[i-n]-1:0;m.b180=q(180);m.b7d=q(42);m.b24=q(6)}
    const d=dayIdx(CORE.BTC,Math.floor((t+H4)/DAY)*DAY-DAY);m.z=d>=0&&d<z.length?z[d]:0;m.surge=d>=0&&d<z.length?SG[d]:0;m.cool=d>=0&&d<z.length?CD[d]:0;m.perp=perpAt(t);m.daily=(t+H4)%DAY<H4;a.slice().sort((x,y)=>x.g30-y.g30).forEach((f,j)=>f.rank=j/(a.length-1));
    for(const f of a){const re=f.r6-m.r6;f.idio=f.r18-m.r18<-.07&&m.r18>-.02;
      f.alpha=-.005+.021*(m.vt-1)-.026*m.r18+.003*f.rv+.012*re+.003*f.bos+.008*f.flow+(f.bos&&m.r12<-.025&&(f.r12<-.085||f.r18<-.105)?.01:0)+(m.vr>1.08&&m.b50>=.55&&re>.02&&f.bos&&f.rsi>=50&&f.rsi<=68&&f.flow>=.005?.009:0);
      f.rankScore=(f.tbr6-.5)*2+(m.bullBreadth-.5)*.5-.3*f.rank-.2*re}M.push(m)}return M}
// ===== صفقة سريعة واحدة: وقف 2.8 ATR، وفي v3.1 جني 50% عند +2.0 ATR مع قفل الوقف عند +0.3 ATR والباقي عند +3.1 ATR أو 72س =====
// k و en للشراء الثاني فقط: يبدأ بعد k ساعة من الدخول وبسعر en، ومستوياته ومدته من سعر الإشارة ووقتها
const memo=new Map();function trade(f,o,k=0,en=f.c){const tpA=o.tpAtr||2.6,tp2A=o.tp2Atr||tpA,part=o.partial||0,beA=o.beAtr??.3,hH=o.holdH||60,tr=!!o.trail,sA=o.stAtr||2.8,sM=o.stMax||1;
  const key=`${f.s}:${f.t}:${tpA}:${tp2A}:${part}:${hH}:${tr?1:0}:${sA}:${sM}:${k}`;if(memo.has(key))return memo.get(key);
  const A=X[f.s],i0=A.B[f.i].i1+1,tp1=f.c+tpA*f.atr,tp2=f.c+tp2A*f.atr;let r=null,stop=f.c-Math.min(sA*f.atr,sM*f.c),hi=f.c,left=1,cashAcc=0,hit1=false;
  const netX=x=>.999*x*.9995*.999/(en*1.0005);
  for(let j=i0+k;j<A.n;j++){
    if(A.l[j]<=stop){cashAcc+=left*netX(Math.min(stop,A.o[j]));r={pct:(cashAcc-1)*100,cash:cashAcc,tx:A.t0+(j+1)*H1,why:0};break}
    if(part>0&&!hit1&&A.h[j]>=tp1){cashAcc+=part*netX(Math.max(tp1,A.o[j]));left-=part;hit1=true;stop=Math.max(stop,f.c+beA*f.atr);
      if(A.h[j]>=tp2){cashAcc+=left*netX(Math.max(tp2,A.o[j]));r={pct:(cashAcc-1)*100,cash:cashAcc,tx:A.t0+(j+1)*H1,why:1};break}}
    else if(A.h[j]>=(hit1?tp2:tp1)){cashAcc+=left*netX(Math.max(hit1?tp2:tp1,A.o[j]));r={pct:(cashAcc-1)*100,cash:cashAcc,tx:A.t0+(j+1)*H1,why:1};break}
    if(j-i0+1>=hH){cashAcc+=left*netX(A.c[j]);r={pct:(cashAcc-1)*100,cash:cashAcc,tx:A.t0+(j+1)*H1,why:2};break}
    hi=Math.max(hi,A.h[j]);if(tr&&hi>=f.c+2*f.atr&&(j-i0)%4===3)stop=Math.max(stop,hi-1.4*f.atr)}
  memo.set(key,r);return r}
// ===== الشراء الثاني لإشارة «ارتداد»: أول ساعة تلمس (سعر الإشارة - 1.5 ATR) قبل الهدف 1 وقبل خروج الشراء الأول =====
const REB_ADD=1.5;
function second(f,o,r){const A=X[f.s],i0=A.B[f.i].i1+1,lv=f.c-REB_ADD*f.atr,st=f.c-Math.min((o.stAtr||2.8)*f.atr,(o.stMax||1)*f.c);
  for(let j=i0;j<A.n&&A.t0+j*H1<r.tx;j++){if(A.l[j]<=lv){const en=Math.min(lv,A.o[j]),t=A.t0+(j+1)*H1;
      if(A.l[j]<=st){const c=.999*Math.min(st,A.o[j])*.9995*.999/(en*1.0005);return {t,en,r:{pct:(c-1)*100,cash:c,tx:t}}}
      const q=trade(f,o,j-i0+1,en);return q&&{t,en,r:q}}
    if(A.h[j]>=f.c+o.tpAtr*f.atr)return null}return null}
const clip=x=>Math.max(-1.5,Math.min(1.5,x));
// ===== قوة الإشارة وخطة كل درجة =====
const BTC30_MIN=.10,PREM_MIN=.75,strength=m=>(m.b180>=BTC30_MIN?1:0)+(m.z>=PREM_MIN?1:0);
const EXIT_WEAK={partial:.5,tpAtr:2.0,tp2Atr:3.1,beAtr:.3,holdH:72},EXIT_STRONG={tpAtr:3.5,holdH:96};
const OLD={core:0,slots:4,slot:.25,trail:true,tpAtr:2.6,holdH:60,pick:m=>m.a.map(f=>({f,k:f.alpha,rk:f.alpha}))};
const V2={core:.5,slots:4,slot:.125,trail:false,tpAtr:2.6,holdH:60,pick:m=>m.a.filter(f=>f.s!=='BTC'&&f.s!=='ETH').map(f=>({f,k:f.alpha+.003*clip(m.z),rk:f.alpha+.003*clip(m.z)}))};
const V3={core:.5,capFast:true,v3:true,lossCool:true,slots:4,slot:.165,trail:false,partial:.5,tpAtr:2.0,tp2Atr:3.1,beAtr:.3,holdH:72,pick:m=>m.a.filter(f=>f.s!=='BTC'&&f.s!=='ETH').map(f=>({f,k:f.alpha+.003*clip(m.z),rk:f.rankScore+.05*clip(m.z)}))};
// v4: بلا شرط CLV (لم يُضف شيئاً)، ترتيب بالأبعد عن قمة 30 يوماً مع شراء فوري 48س أعلى، والحجم والخروج حسب القوة. القوية تستخدم أيضاً كاش الجزء الأساسي الفاضي (حتى 75% من رأس المال)
const V4={core:.5,capFast:true,v3:true,clvMin:0,lossCool:true,slots:5,slotOf:m=>strength(m)?.25:.0825,capOf:m=>strength(m)?.75:.5,exitOf:m=>strength(m)?EXIT_STRONG:EXIT_WEAK,pick:m=>m.a.filter(f=>f.s!=='BTC'&&f.s!=='ETH').map(f=>({f,k:f.alpha+.003*clip(m.z),rk:-f.dh+4*(f.tbr12-.5)}))};
// v5: الأساسي يدخل أيضاً أول 10 أيام من قفزة علاوة Coinbase، والعادية تُلغى لو علاوة العقود الدائمة هبطت (أقل من -1.5)، وبالسوق القوي بعد تراجع إشارات 6-8 بحجم صغير (حد أقصى 3)
const PERP_MIN=-1.5,EXTRA_MIN=.006,EXTRA_SLOT=.0825,EXTRA_MAX=3,EXTRA_B50=.5;
const V5={...V4,surge:true,perpMin:PERP_MIN,extraMin:EXTRA_MIN};
// v6: شراء الهبطة. DIP_MIN: متوسط هبوط العملات خلال 24 ساعة. DIP_REL: لا نشتري عملة نزلت أكثر من المتوسط بـ15 نقطة (انهيار خاص بها)
const DIP_MIN=-.07,DIP_REL=-.15,isDip=m=>m.z>=SURGE_ON&&m.r6<=DIP_MIN;
const V6={...V5,dip:true};
// v7: الارتداد بعد انهيار أسبوع. REB_MIN: متوسط هبوط العملات خلال 7 أيام (42 شمعة 4 ساعات)، بالسوق العادي فقط: بالسوق القوي أضرّت بالنتيجة
const REB_MIN=-.25,isReb=m=>!strength(m)&&m.r42<=REB_MIN;
const V7={...V6,reb:true};
// v8: هبطة أيضاً عند القوة 2، وقوة من علاوة متوسطة وحدها = مساندة صغيرة
const isDip8=m=>(m.z>=SURGE_ON||strength(m)===2)&&m.r6<=DIP_MIN,isMid=m=>!(m.b180>=BTC30_MIN)&&m.z>=PREM_MIN&&m.z<SURGE_ON;
const V8={...V7,v8:true};
// v9: شراء ثانٍ لإشارة «ارتداد» (add = أعلى حصة لكل الصفقات السريعة معه)
const V9={...V8,add:.75};
// v10: ارتداد عند «التجميع» أيضاً وليس بعد صعود BTC، وتصغير القوية وإلغاء العادية بالسوق الهادي بعد صعود، وإلغاء العادية مع علاوة سالبة
const ACC_Z=.25,ACC_DH=-.33,REB_B24=.01,CALM_VT=1.2,WEAK_Z=-.7;
const isAcc=m=>!strength(m)&&m.z>=ACC_Z&&m.dhm<=ACC_DH,isReb10=m=>(isReb(m)||isAcc(m))&&m.b24<=REB_B24,isCalm=m=>m.vt<=CALM_VT&&m.b7d>0;
const V10={...V9,v10:true};
// v11: تبريد الجزء الأساسي بعد انتهاء القوة. أول 10 أيام من قفزة العلاوة تبقى داخل
const V11={...V10,coolCore:true};
// v12: (1) خروج أبسط لإشارتي النزول: «هبطة» بلا هدف سعر، وقف 6×ATR (وبحد أقصى 40% من السعر، لأن ATR يكبر كثيراً ساعة الانهيار)، وبيع بعد 96 ساعة. «ارتداد» (الشراءان): نفس الوقف من سعر الشراء الأول، وهدف واحد +2.8×ATR لكل الكمية، حتى 72 ساعة
//      (2) «ازدحام الأفراد»: لا عادية ولا مساندة لما نسبة حسابات الشراء إلى البيع في عقود Binance فوق معدل آخر 30 يوم بأكثر من CROWD_MAX (وسيط 26 عملة، لوغاريتم)
const EXIT_DIP={tpAtr:Infinity,stAtr:6,stMax:.4,holdH:96},EXIT_REB={tpAtr:2.8,stAtr:6,stMax:.4,holdH:72},CROWD_MAX=.18;
const CW=JSON.parse(fs.readFileSync(require('path').join(__dirname,'crowd-days.json')));
// ملف يوم D ينزل حوالي 07:00 UTC من اليوم التالي، فنستخدمه من 08:00. لو ناقص نأخذ اليوم الذي قبله، وبعد 56 ساعة من نهاية اليوم تتوقف القاعدة
const crowdAt=now=>{let e=Math.floor((now-8*H1)/DAY)*DAY;for(let k=0;k<2;k++,e-=DAY){const v=CW[new Date(e-DAY).toISOString().slice(0,10)];if(v!=null&&now-e<=56*H1)return v}return null};
const NEW={...V11,v12:true};
// ===== محفظة واحدة تتشارك رأس المال =====
function run(M,o,from,to){const a=Date.parse(from),b=Date.parse(to),COST=.0015;let cash=1,pk=1,dd=0,last=1,used=0,nb=0,nAdd=0;const pos={},cool={},q={BTC:0,ETH:0},in0={},yr={},fast=[],log=[],bySt=[[],[],[],[],[],[],[],[],[]],core=[],rs=[];
  M.forEach((m,k)=>{if(!m||m.t<a||m.t>=b)return;const now=m.t+H4,px=s=>X[s].C[Math.min(at(X[s],m.t),X[s].N-1)],Y=yr[new Date(m.t).getUTCFullYear()]??={s:last,n:0,w:0,sum:0};
    const eq=()=>{let e=cash;for(const s in pos){const p=pos[s];e+=p.amt*px(s)/p.c;if(p.b)e+=p.b.amt*px(s)/p.b.en}for(const s in q)e+=q[s]*px(s);return e},fu=()=>Object.values(pos).reduce((s,p)=>s+p.amt+(p.b?p.b.amt:0),0);
    if(o.add)for(const s in pos){const p=pos[s],x=p.ad;if(!x||x.t>now)continue;p.ad=null;const e=eq(),amt=Math.min(cash,Math.max(0,e*o.add-fu()),e*EXTRA_SLOT);if(amt<e*EXTRA_SLOT*.5)continue;cash-=amt;p.b={amt,w:amt/e,...x};nAdd++}
    for(const s in pos)if(pos[s].r.tx<=now&&!(pos[s].b&&pos[s].b.r.tx>now)){const p=pos[s],b=p.b,got=p.amt*p.r.cash+(b?b.amt*b.r.cash:0),pct=b?(got/(p.amt+b.amt)-1)*100:p.r.pct;cash+=got;fast.push(pct);log.push([p.t,s,p.st,+pct.toFixed(2),p.r.why,+(p.w+(b?b.w:0)).toFixed(4),+((p.w*p.r.pct)+(b?b.w*b.r.pct:0)).toFixed(3),b?1:0]);bySt[p.st].push(pct);if(p.st===7)bySt[5].push(pct);Y.n++;Y.sum+=pct;if(pct>0)Y.w++;cool[s]=k+(o.lossCool&&pct<-1.5?6:2);delete pos[s]}
    let e=eq();
    if(o.core&&m.daily)for(const s of ['BTC','ETH']){const D=CORE[s],i=dayIdx(D,now-DAY);if(i<51)continue;const g=((o.surge&&m.surge)||(D.on[i]&&!(o.coolCore&&m.cool))?1:0)*o.core/2,w=q[s]*px(s)/e;if(Math.abs(g-w)<.1*o.core&&!(g===0&&w>0))continue;
      if(g>w){const d=Math.min((g-w)*e,cash);if(d<.02*e)continue;if(!q[s])in0[s]=px(s);cash-=d;q[s]+=d*(1-COST)/px(s)}else{const x=g===0?q[s]:Math.min(q[s],(w-g)*e/px(s));q[s]-=x;cash+=x*px(s)*(1-COST);if(g===0){core.push((px(s)/in0[s]*(1-COST)**2-1)*100)}}}
    e=eq();const crash=(o.v3&&m.vt>1.6&&m.bullBreadth<.55)||(o.perpMin!=null&&!strength(m)&&m.perp!=null&&m.perp<o.perpMin)||(o.v10&&!strength(m)&&(m.z<WEAK_Z||isCalm(m))),kMin=o.extraMin&&strength(m)&&m.b50<EXTRA_B50?o.extraMin:.008;
    const cr=o.v12?crowdAt(now):null,crowded=cr!=null&&cr>CROWD_MAX,dip=!!o.dip&&(o.v8?isDip8:isDip)(m),reb=!!o.reb&&(o.v10?isReb10:isReb)(m),mid=(!!o.v8&&isMid(m))||(!!o.v10&&strength(m)>0&&isCalm(m)),big=x=>x.dip||x.reb||(x.k>=.008&&!mid); // mid: القوية تصير مساندة. big: ليست مساندة
    if(!crash||dip||reb){const C=o.pick(m).map(x=>({...x,ok:!crash&&x.k>=kMin&&x.f.bull&&!x.f.idio&&x.f.rsi<76&&x.f.rank<.67&&(!o.v3||(x.f.clv>=(o.clvMin??.55)&&x.f.tbr6>=.495))})).map(x=>({...x,dip:dip&&!(x.ok&&x.k>=.008&&!mid)&&x.f.r6-m.r6>DIP_REL,reb:reb&&x.f.r6-m.r6>DIP_REL})).filter(x=>(x.ok&&!(crowded&&(!strength(m)||mid||x.k<.008)))||x.dip||x.reb).sort((x,y)=>big(y)-big(x)||y.rk-x.rk);
      for(const {f,k:sc,dip:dp,reb:rb} of C){const ex=!dp&&!rb&&(sc<.008||mid);if(Object.keys(pos).length>=o.slots)break;if(pos[f.s]||(cool[f.s]!=null&&k<cool[f.s])||(ex&&Object.values(pos).filter(p=>p.ex).length>=EXTRA_MAX))continue;
        const fastUsed=fu(),slot=ex?EXTRA_SLOT:o.slotOf?o.slotOf(m):o.slot,fastLeft=o.capFast?Math.max(0,e*(o.capOf?o.capOf(m):1-o.core)-fastUsed):cash;
        const amt=Math.min(cash,fastLeft,e*slot);if(amt<e*slot*.5)break;const O=o.v12&&dp?EXIT_DIP:o.v12&&rb?EXIT_REB:o.exitOf?o.exitOf(m):o,r=trade(f,O);if(!r)continue;cash-=amt;pos[f.s]={amt,w:amt/e,t:now,r,c:f.c,ex,ad:rb&&o.add?second(f,O,r):null,st:dp?4:rb?(isReb(m)?5:7):ex?(o.v8&&isMid(m)?6:mid&&sc>=.008?8:3):strength(m)}}} // للسجل فقط: 6 مساندة بعلاوة متوسطة، 7 ارتداد من «التجميع» وحده (ويدخل أيضاً في 5)، 8 قوية صارت مساندة لأن السوق هادي بعد صعود
    e=eq();used+=1-cash/e;nb++;pk=Math.max(pk,e);dd=Math.max(dd,1-e/pk);Y.e=e;if(m.daily){rs.push(e/last-1);last=e}});
  const n=rs.length,mu=rs.reduce((x,y)=>x+y,0)/n,sd=Math.sqrt(rs.reduce((x,y)=>x+(y-mu)**2,0)/n),sum=v=>v.reduce((x,y)=>x+y,0),W=v=>v.filter(x=>x>0),gl=-sum(fast.filter(x=>x<=0));
  return {cagr:(last**(365.25/n)-1)*100,tot:(last-1)*100,dd:dd*100,sharpe:mu/sd*Math.sqrt(365),used:used/nb*100,n:fast.length,win:W(fast).length/fast.length*100,avg:sum(fast)/fast.length,pf:sum(W(fast))/gl,core,yr,bySt,nAdd,log}}
module.exports={X,CORE,premium,market,run,trade,second,REB_ADD,OLD,V2,V3,V4,V5,V6,V7,V8,V9,V10,V11,NEW,EXIT_DIP,EXIT_REB,CROWD_MAX,crowdAt,at,dayIdx,strength,surge,cooling,perpAt,isDip,isDip8,isMid,isReb,isReb10,isAcc,isCalm,WEAK_Z,DIP_REL};
if(require.main===module)(async()=>{const z=await premium(),M=market(z),f=(x,d=1)=>(x>=0?'+':'')+x.toFixed(d);
  const say=(n,r)=>console.log(n.padEnd(10),`سنوي ${f(r.cagr)}% (تراكمي ${f(r.tot)}%) · أقصى تراجع ${r.dd.toFixed(0)}% · شارب ${r.sharpe.toFixed(2)} | سريعة ${r.n}: ربح ${r.win.toFixed(1)}% متوسط ${f(r.avg,2)}% معامل ${r.pf.toFixed(2)}`+(r.core.length?` | أساسية ${r.core.length}: ربح ${(r.core.filter(x=>x>0).length/r.core.length*100).toFixed(0)}% متوسط ${f(r.core.reduce((x,y)=>x+y,0)/r.core.length)}%`:''));
  for(const w of [['2019-03-15','2022-01-01'],['2022-01-01','2025-01-01'],['2025-01-01','2027-01-01'],['2022-01-01','2027-01-01'],['2019-03-15','2027-01-01']]){console.log('\n'+w.join(' → '));say('v1',run(M,OLD,...w));say('v2',run(M,V2,...w));say('v3.1',run(M,V3,...w));say('v4',run(M,V4,...w));say('v5',run(M,V5,...w));say('v6',run(M,V6,...w));say('v7',run(M,V7,...w));say('v8',run(M,V8,...w));say('v9',run(M,V9,...w));say('v10',run(M,V10,...w));say('السابق v11',run(M,V11,...w));say('الحالي v12',run(M,NEW,...w))}
  const W19=['2019-03-15','2027-01-01'],W22=['2022-01-01','2027-01-01'],P3=run(M,V11,...W19),P4=run(M,NEW,...W19),R3=run(M,V11,...W22),R4=run(M,NEW,...W22),A=P3.yr,B=P4.yr,r1=(x,d=1)=>+x.toFixed(d);
  console.log('\nالسنة | صفقات v11 → v12 | ربح% v12 | v11 | v12');
  for(const y in B)console.log(y,'|',A[y].n,'→',B[y].n,'|',(B[y].w/B[y].n*100).toFixed(1),'|',f((A[y].e/A[y].s-1)*100),'|',f((B[y].e/B[y].s-1)*100));
  const cls=r=>r.bySt.map(a=>({n:a.length,win:a.length?r1(a.filter(x=>x>0).length/a.length*100):0,avg:a.length?r1(a.reduce((x,y)=>x+y,0)/a.length,2):0}));
  console.log('\nحسب القوة (عادية/قوية/قوية جداً/مساندة/هبطة/ارتداد/مساندة بعلاوة متوسطة/ارتداد تجميع/مساندة بسوق هادي) منذ 2022:',JSON.stringify(cls(R4)),'\nمنذ 2019:',JSON.stringify(cls(P4)));
  const sm=r=>({n:r.n,win:r1(r.win),avg:r1(r.avg,2),pf:r1(r.pf,2),cagr:Math.round(r.cagr),dd:Math.round(r.dd)});
  console.log('\nمرات الشراء الثاني: منذ 2022',R4.nAdd,'· منذ 2019',P4.nAdd);
  console.log('\nREC_HIST JSON:',JSON.stringify({upd:new Date(M[M.length-1].t).toISOString().slice(0,10),...sm(R4),cagr8y:Math.round(P4.cagr),dd8y:Math.round(P4.dd),st:cls(R4),st8y:cls(P4),old:{...sm(R3),cagr8y:Math.round(P3.cagr),dd8y:Math.round(P3.dd)},core:{n:R4.core.length,win:Math.round(R4.core.filter(x=>x>0).length/R4.core.length*100),avg:r1(R4.core.reduce((x,y)=>x+y,0)/R4.core.length)},rows:Object.keys(B).map(y=>[y==='2019'?'2019*':y,B[y].n,r1(B[y].w/B[y].n*100),r1((A[y].e/A[y].s-1)*100),r1((B[y].e/B[y].s-1)*100)])}))})();
