// يشغّل tools/agents.js نفسه على التاريخ، بعلاوة Coinbase وعلاوة العقود والتبريد كما كانت في كل ساعة.
//   HIST=hist8y node tools/backtest/agents-hist.js 2022-01-01 2027-01-01                 -> فحص الدخول كل ساعة (الحالي)
//   AG_GRID=0 HIST=hist8y node tools/backtest/agents-hist.js 2022-01-01 2027-01-01       -> القديم: كل 4 ساعات. قارن بمتوسط AG_GRID من 0 إلى 3، فمحاذاة واحدة قد تكون محظوظة
// النتيجة لحساب الفريق (سنوياً): منذ 2022: 82.4% ← 81.0% وأقصى تراجع 25% ← 22%، ومتوسط الصفقة 2.41% ← 2.62%. 2019-2021: 249% ← 250%. أربعة من الوكلاء الخمسة تحسنوا منذ 2022.
const fs=require('fs'),PL=require('./plan.js'),AG=require('../agents.js');const {CORE,dayIdx}=PL,DAY=864e5,H1=36e5,FROM=process.argv[2]||'2022-01-01',TO=process.argv[3]||'2027-01-01',DIR=process.env.HIST||'hist9y';
(async()=>{const z=await PL.premium(),SG=PL.surge(z),CD=PL.cooling(z),a=Date.parse(FROM),b=Date.parse(TO),H={};
  for(const s in PL.X){const K=JSON.parse(fs.readFileSync(`${DIR}/${s}.json`)).filter(k=>k[0]>=a-150*DAY&&k[0]<b);if(K.length>600)H[s]=K}
  const P=AG.prep(H),st=AG.newState(),end=Math.min(b-H1,P.BTC.K[P.BTC.K.length-1][0]);st.t=a-H1;st.team=AG.newTeam(st.t);
  for(let t=a;t<=end;t+=H1){const dc=Math.floor((t+H1)/DAY)*DAY-DAY,i=dayIdx(CORE.BTC,dc),g=Math.floor((t+H1)/144e5)*144e5-144e5,pv=PL.perpAt(g);
    AG.step(st,P,t,{prem:{z:i>=0&&i<z.length?z[i]:0,z1:i>0&&i<=z.length?z[i-1]:null,day:dc,boost:!!SG[i],cool:!!CD[i],strong:1},...(pv==null?{}:{perp:{med:pv,t:g}})},null)}
  const yrs=(end-a)/DAY/365.25,F=x=>(x>=0?'+':'')+x.toFixed(2),row=(n,eq,T)=>{let p=0,d=0;for(const v of eq){p=Math.max(p,v);d=Math.max(d,1-v/p)}console.log(n.padEnd(10),'سنوياً',F((Math.pow(eq[eq.length-1]/500,1/yrs)-1)*100)+'%','· تراجع',(d*100).toFixed(0)+'%','· صفقات',T.length,'· ربحت',(T.filter(x=>x.pct>0).length/T.length*100).toFixed(1)+'%','· متوسط',F(T.reduce((x,y)=>x+y.pct,0)/T.length)+'%')};
  console.log(process.env.AG_GRID!=null?'كل 4 ساعات، محاذاة '+process.env.AG_GRID:'كل ساعة',FROM,TO);row('الفريق',st.team.eq.map(x=>x[1]),st.team.trades.filter(x=>x.st!=null));for(const k in st.agents)row(k,st.agents[k].eq.map(x=>x[1]),st.agents[k].trades)})();
