// اختبار «الإشارة القوية تبقى صالحة 12 ساعة» (LATE_H في index.html): شخص يفتح الموقع في ساعات محددة كل يوم (UTC) ولا يتابعه بينها.
// أ: الإشارة تختفي بعد 4 ساعات (قواعد v5). ب: القوية والقوية جداً والمساندة تبقى 12 ساعة إذا لم يلمس السعر وقفها ولا هدفها ولم يرتفع أكثر من 2.2%، ووقفها وهدفها من سعر الإشارة (v5). ج: مثل ب مع إشارة «هبطة» (v6).
// د: مثل ج مع إشارة «ارتداد» (v7)، وتبقى هي أيضاً 12 ساعة.
// هـ: مثل د بقواعد v8: «هبطة» أيضاً عند القوة 2، والقوة من علاوة متوسطة وحدها = مساندة صغيرة.
// و: مثل هـ مع الشراء الثاني لإشارة «ارتداد» (v9): أمر Limit بنفس المبلغ تحت سعر الإشارة بـ1.5×ATR، يوضع مع الشراء الأول.
// ز: مثل و بقواعد v10: ارتداد عند «التجميع» أيضاً وليس بعد صعود BTC، والسوق الهادي بعد صعود يصغّر القوية ويلغي العادية، والعادية تُلغى مع علاوة سالبة بوضوح.
// ح: مثل ز بقاعدة v11: «تبريد» للجزء الأساسي من اليوم 2 إلى 14 بعد انتهاء قوة السوق.
// قواعد v12 (خروج الهبطة والارتداد، وازدحام الأفراد) ليست هنا. فحصها منفصل بنفس الفكرة: شخص يفتح الموقع مرتين أو ثلاثاً باليوم، منذ 2022 سنوياً 79% ← 88%.
// التشغيل:  for o in 0 1 2 3; do OFF=$o HIST=hist8y node tools/backtest/late.js & done; wait     (التقدير العادل = متوسط الأربعة)
// الدخول بسعر ساعة فتح الموقع، ونفس الرسوم والانزلاق والمبالغ والحدود في plan.js. لو لمس الوقف والهدف في نفس الساعة نحسبه وقفاً.
const {X,CORE,premium,market,dayIdx,strength,surge,cooling,isDip,isDip8,isMid,isReb,isReb10,isCalm,WEAK_Z,DIP_REL,REB_ADD,NEW}=require('./plan.js');const H1=36e5,H4=144e5,DAY=864e5,STOP=2.8,UP=.022,DOWN=.025,LATE_H=12,COST=.0015;
const WEAK={part:.5,t1:2,t2:3.1,be:.3,h:72,slot:.0825,cap:.5},STRONG={t1:3.5,t2:3.5,h:96,slot:.25,cap:.75},EXTRA={...STRONG,slot:.0825};
const SCHED={'7 و19':[7,19],'9 و21':[9,21],'5 و17':[5,17],'8 و14 و22':[8,14,22],'مرة عند 18':[18]};
const net=(x,e)=>.999*x*.9995*.999/(e*1.0005),clip=x=>Math.max(-1.5,Math.min(1.5,x));
// الإشارات المقبولة في شمعة واحدة، بنفس شروط الموقع
function signals(m,useDip=true,useReb=true,v8=true,v10=true){const st=strength(m),calm=v10&&isCalm(m),mid=(v8&&isMid(m))||(st>0&&calm),no=(m.vt>1.6&&m.bullBreadth<.55)||(!st&&((m.perp!=null&&m.perp<-1.5)||(v10&&(m.z<WEAK_Z||calm)))),dip=useDip&&(v8?isDip8:isDip)(m),reb=useReb&&(v10?isReb10:isReb)(m),min=st&&m.b50<.5?.006:.008,out=[];if(no&&!dip&&!reb)return out;
  for(const f of m.a){if(f.s==='BTC'||f.s==='ETH')continue;const k=f.alpha+.003*clip(m.z),ok=!no&&f.bull&&!f.idio&&f.rsi<76&&f.rank<.67&&f.tbr6>=.495&&k>=min,dp=dip&&!(ok&&k>=.008&&!mid)&&f.r6-m.r6>DIP_REL,rb=reb&&f.r6-m.r6>DIP_REL;if(!ok&&!dp&&!rb)continue;
    const ex=!dp&&!rb&&(k<.008||mid);out.push({f,st:rb?5:st,ex,dip:dp,P:ex?EXTRA:st?STRONG:WEAK,rk:-f.dh+4*(f.tbr12-.5)-(ex?100:0),end:m.t+H4})}return out}
// نتيجة صفقة دخلت في الساعة j0 بسعر en، ومستوياتها من base (سعر الإشارة للمتأخرة، وسعر الدخول للجديدة)
function result(A,g,j0,en,base,hold){const {P,f}=g,t1=base+P.t1*f.atr,t2=base+P.t2*f.atr;let stop=base-STOP*f.atr,left=1,got=0,hit=false;
  for(let j=j0;j<A.n;j++){if(A.l[j]<=stop)return {r:got+left*net(Math.min(stop,A.o[j]),en)-1,tx:A.t0+(j+1)*H1};
    if(P.part&&!hit&&A.h[j]>=t1){got+=P.part*net(Math.max(t1,A.o[j]),en);left-=P.part;hit=true;stop=Math.max(stop,base+P.be*f.atr)}
    if((hit||!P.part)&&A.h[j]>=t2)return {r:got+left*net(Math.max(t2,A.o[j]),en)-1,tx:A.t0+(j+1)*H1};
    if(j-j0+1>=hold)return {r:got+left*net(A.c[j],en)-1,tx:A.t0+(j+1)*H1}}return null}
// الشراء الثاني: أول ساعة تلمس مستواه قبل الهدف 1، بنفس الوقف والأهداف وما بقي من المدة. لو نزل للوقف في نفس الساعة نحسبه خسارة
function second(A,g,j0,base,hold,tx){const {P,f}=g,lv=base-REB_ADD*f.atr,st=base-STOP*f.atr;for(let j=j0;j<A.n&&A.t0+j*H1<tx;j++){if(A.l[j]<=lv){const en=Math.min(lv,A.o[j]),t=A.t0+(j+1)*H1;if(A.l[j]<=st)return {t,en,r:net(Math.min(st,A.o[j]),en)-1,tx:t};const r=result(A,g,j+1,en,base,hold-(j-j0+1));return r&&{t,en,...r}}if(A.h[j]>=base+P.t1*f.atr)return null}return null}
function sim(M,z,hours,lateH,from,to,useDip=true,useReb=true,v8=true,v9=true,v10=true,v11=true){const SG=surge(z),CD=cooling(z),a=Date.parse(from),b=Date.parse(to),sig=M.map(m=>m?{end:m.t+H4,g:signals(m,useDip,useReb,v8,v10)}:null),pos={},cool={},q={BTC:0,ETH:0},fast=[],rs=[];let cash=1,last=1,pk=1,dd=0,k=0,late=0;
  const px=(s,t)=>{const A=X[s];return A.c[Math.max(0,Math.min(Math.round((t-A.t0)/H1)-1,A.n-1))]};
  for(let t=a;t<b&&t<=X.BTC.t0+X.BTC.n*H1;t+=H1){while(k+1<sig.length&&(!sig[k+1]||sig[k+1].end<=t))k++;
    const eq=()=>{let e=cash;for(const s in pos){const p=pos[s];e+=p.amt*px(s,t)/p.en;if(p.b)e+=p.b.amt*px(s,t)/p.b.en}for(const s in q)e+=q[s]*px(s,t);return e},fu=()=>Object.values(pos).reduce((x,p)=>x+p.amt+(p.b?p.b.amt:0),0);
    for(const s in pos){const p=pos[s],x=p.ad;if(!x||x.t!==t)continue;p.ad=null;const e=eq(),amt=Math.min(cash,Math.max(0,e*NEW.add-fu()),e*WEAK.slot);if(amt>=e*WEAK.slot*.5){cash-=amt;p.b={amt,...x}}}
    for(const s in pos)if(pos[s].tx<=t&&!(pos[s].b&&pos[s].b.tx>t)){const p=pos[s],b=p.b,got=p.amt*(1+p.r)+(b?b.amt*(1+b.r):0),r=got/(p.amt+(b?b.amt:0))-1;cash+=got;fast.push(r*100);cool[s]=t+(r<-.015?24:8)*H1;delete pos[s]}
    const day=t%DAY===0,open=hours.includes(t%DAY/H1);if(!day&&!open)continue;
    if(open){let e=eq();
      for(const s of ['BTC','ETH']){const i=dayIdx(CORE[s],Math.floor(t/DAY)*DAY-DAY);if(i<51||i>=CORE[s].T.length)continue;const p=px(s,t),db=dayIdx(CORE.BTC,CORE[s].T[i]),g=SG[db]||(CORE[s].on[i]&&!(v11&&CD[db]))?.25:0,w=q[s]*p/e;if(Math.abs(g-w)<.05&&!(!g&&w>0))continue;
        if(g>w){const d=Math.min((g-w)*e,cash);if(d<.02*e)continue;cash-=d;q[s]+=d*(1-COST)/p}else{const x=g?Math.min(q[s],(w-g)*e/p):q[s];q[s]-=x;cash+=x*p*(1-COST)}}
      e=eq();const list=[],seen=new Set();
      for(let i=k;i>=0;i--){if(!sig[i])continue;const age=(t-sig[i].end)/H1;if(age>=Math.max(4,lateH))break;
        for(const g of sig[i].g){const f=g.f,A=X[f.s];if(seen.has(f.s))continue;seen.add(f.s);if(age>=4&&(!g.st||age>=lateH))continue;const j=Math.round((t-A.t0)/H1),j1=Math.round((g.end-A.t0)/H1);if(j>=A.n)continue;
          let dead=false;for(let x=j1;x<j;x++)if(A.l[x]<=f.c-STOP*f.atr||A.h[x]>=f.c+g.P.t1*f.atr)dead=true;const en=age?A.o[j]:f.c,dr=en/f.c-1;if(dead||dr>UP||(dr<-DOWN&&(lateH<=4||!g.st)))continue;
          list.push({...g,j,en,old:age>=4,age})}}
      list.sort((x,y)=>(x.ex-y.ex)||(x.old-y.old)||y.rk-x.rk);
      for(const g of list){const s=g.f.s,P=Object.values(pos);if(P.length>=5)break;if(pos[s]||cool[s]>t||(g.ex&&P.filter(p=>p.ex).length>=3))continue;const used=fu(),amt=Math.min(cash,Math.max(0,e*g.P.cap-used),e*g.P.slot);if(amt<e*g.P.slot*.5)continue;
        const base=g.old?g.f.c:g.en,hold=g.P.h-(g.old?Math.floor(g.age):0),R=result(X[s],g,g.j,g.en,base,hold);if(!R)continue;cash-=amt;pos[s]={amt,...R,en:g.en,ex:g.ex,ad:v9&&g.st===5?second(X[s],g,g.j,base,hold,R.tx):null};if(g.old)late++}}
    if(day){const e=eq();pk=Math.max(pk,e);dd=Math.max(dd,1-e/pk);rs.push(e/last-1);last=e}}
  const n=rs.length;return {cagr:(last**(365.25/n)-1)*100,dd:dd*100,n:fast.length,late,win:fast.filter(x=>x>0).length/fast.length*100,avg:fast.reduce((x,y)=>x+y,0)/fast.length}}
module.exports={sim,signals,SCHED};
if(require.main===module)(async()=>{const z=await premium(),M=market(z),s=r=>`${r.cagr.toFixed(1)}% سنوياً · تراجع ${r.dd.toFixed(0)}% · ${r.n} صفقة (${r.late} متأخرة) · ربح ${r.win.toFixed(0)}% · متوسط ${r.avg.toFixed(2)}%`,out={};
  for(const w of [['2019-03-15','2022-01-01'],['2022-01-01','2027-01-01']]){console.log('\n'+w.join(' → ')+' · إزاحة '+(process.env.OFF||0));const T=[0,0,0,0,0,0,0,0];
    for(const n in SCHED){const A=sim(M,z,SCHED[n],4,...w,false,false,false,false,false),B=sim(M,z,SCHED[n],LATE_H,...w,false,false,false,false,false),C=sim(M,z,SCHED[n],LATE_H,...w,true,false,false,false,false),D=sim(M,z,SCHED[n],LATE_H,...w,true,true,false,false,false),E=sim(M,z,SCHED[n],LATE_H,...w,true,true,true,false,false),F=sim(M,z,SCHED[n],LATE_H,...w,true,true,true,true,false),G=sim(M,z,SCHED[n],LATE_H,...w,true,true,true,true,true,false),H=sim(M,z,SCHED[n],LATE_H,...w);[A,B,C,D,E,F,G,H].forEach((r,i)=>T[i]+=r.cagr/5);console.log(n.padEnd(12),'\n   أ:',s(A),'\n   ب:',s(B),'\n   ج:',s(C),'\n   د:',s(D),'\n   هـ:',s(E),'\n   و:',s(F),'\n   ز:',s(G),'\n   ح:',s(H));out[w[0]+n]=[A,B,C,D,E,F,G,H]}
    console.log('المتوسط:',T.map(x=>x.toFixed(1)+'%').join(' → '))}
  if(process.env.OUT)require('fs').writeFileSync(process.env.OUT,JSON.stringify(out))})();
