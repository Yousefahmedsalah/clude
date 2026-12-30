// إحصاء v11 وv12 لمحاذاة واحدة (OFF=0..3) في st0..3.json، ثم rh.js يجمعها في REC_HIST لصفحة التوصيات. يُشغَّل من مجلد فاضي:
//   for o in 0 1 2 3; do OFF=$o HIST=hist9y node tools/backtest/stats.js & done; wait; node tools/backtest/rh.js
const P=require('./plan.js');(async()=>{const z=await P.premium(),M=P.market(z),W19=['2019-03-15','2027-01-01'],W22=['2022-01-01','2027-01-01'];
const g=(o,w)=>{const r=P.run(M,o,...w),by=r.bySt.map(a=>[a.length,a.filter(x=>x>0).length,a.reduce((x,y)=>x+y,0)]),s=r.log;
  const why=[4,5,7].map(t=>[0,1,2].map(w=>s.filter(x=>x[2]===t&&x[4]===w).length));
  return {cagr:r.cagr,dd:r.dd,sh:r.sharpe,n:r.n,win:r.win,avg:r.avg,pf:r.pf,by,yr:Object.fromEntries(Object.entries(r.yr).map(([y,v])=>[y,[v.n,v.w,(v.e/v.s-1)*100]])),core:[r.core.length,r.core.filter(x=>x>0).length,r.core.reduce((a,b)=>a+b,0)],nAdd:r.nAdd,why,log:o.v12?s:undefined}};
require('fs').writeFileSync('st'+(process.env.OFF||0)+'.json',JSON.stringify({last:M[M.length-1].t,a19:g(P.V11,W19),b19:g(P.NEW,W19),a22:g(P.V11,W22),b22:g(P.NEW,W22),b1921:g(P.NEW,['2019-03-15','2022-01-01'])}))})()
