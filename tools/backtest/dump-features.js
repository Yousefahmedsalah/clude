// Walk-forward feature dump: runs the app's own engine at past points in time.
const {chromium}=require('playwright');const fs=require('fs');
const STEP=+process.env.STEP||8, SYMS=(process.env.SYMS||'').split(',').filter(Boolean);
(async()=>{const b=await chromium.launch();const p=await b.newPage();
  await p.route('**/*',r=>{const u=r.request().url();if(u.startsWith('http://localhost:8123/'))r.continue();else r.abort()});
  await p.goto('http://localhost:8123/index.html');await p.waitForTimeout(2500);
  const H={};for(const f of fs.readdirSync((process.env.HIST||'hist')))H[f.replace('.json','')]=JSON.parse(fs.readFileSync((process.env.HIST||'hist')+'/'+f));
  const syms=SYMS.length?SYMS:Object.keys(H);
  await p.evaluate(H=>{window.__H={};for(const k in H)window.__H[k]=H[k].map(x=>({t:x[0],o:x[1],h:x[2],l:x[3],c:x[4],v:x[5],tb:x[6]}))},H);
  const T0=+process.env.TFROM||H.BTC[2000][0],T1=+process.env.TTO||H.BTC[H.BTC.length-1][0]-24*36e5;const rows=[];const t0=Date.now();
  for(let T=T0;T<=T1;T+=STEP*36e5){
    const r=await p.evaluate(([T,syms])=>{
      const cut=a=>{let lo=0,hi=a.length;while(lo<hi){const m=(lo+hi)>>1;if(a[m].t<T)lo=m+1;else hi=m}return a.slice(Math.max(0,lo-2000),lo)};
      S.data={};for(const k in __H){const b=cut(__H[k]);if(b.length>=600)S.data[k]={name:k,base:b,baseMs:36e5,src:'snapshot'}}
      CACHE.clear();S.events=[];S.whales=[];const out=[];
      for(const sym of syms){const d=S.data[sym];if(!d)continue;
        let K;try{K=readChart(sym,4)}catch(e){continue}
        const R=K.R,NS=R.NS,WS=R.WS,c=K.c,atr=K.atr;
        const conv=clamp(Math.round(.4*R.score+.35*K.cs+.15*K.conf*100+.1*clamp((NS.s+WS.s)*12.5,-50,50)),-100,100);
        const bearDiv=!!(K.div&&K.div.t==='bear'),supBroken=!!(K.tl.sup&&c<K.tl.sup.at);
        const okSig=conv>=28&&K.cs>=10&&!!R.plan&&R.plan.dir>0&&K.rsi<74&&K.conf>=0&&R.agree>=.5&&K.bos>=0&&((!bearDiv&&!supBroken)||conv>=45);
        let stop=NaN;if(R.plan){stop=(K.chartStop<c-.8*atr&&K.chartStop>c-4*atr)?K.chartStop:R.plan.stop;if(stop>=c)stop=c-1.5*atr}
        const Ad=getA(sym,24),i=Ad.n-1,dts=trendSign(Ad),Bd=getA('BTC',24),j=Bd.n-1,B4=getA('BTC',4),k4=B4.n-1;
        out.push({sym,T,c,atr,conv,cs:K.cs,rs:Math.round(R.score),kc:+K.conf.toFixed(2),rsi:+K.rsi.toFixed(1),agree:+R.agree.toFixed(2),bos:K.bos,st:K.struct,adx:+(K.adx||0).toFixed(1),dip:K.pdi>K.mdi?1:-1,
          bearDiv,supBroken,sq:K.squeeze?1:0,brk:K.brk?K.brk.t:'',vr:+K.vr.toFixed(2),rs30:+(K.rs30||0).toFixed(3),rs7:+(K.rs7||0).toFixed(3),okSig,stop,cstop:K.chartStop,resP:R.res?R.res.p:NaN,resN:R.res?R.res.n:0,supP:R.sup?R.sup.p:NaN,supN:R.sup?R.sup.n:0,ns:+NS.s.toFixed(2),ws:+WS.s.toFixed(2),pstop:R.plan?R.plan.stop:NaN,
          dts,d200:isNaN(Ad.e200[i])?0:(Ad.C[i].c>Ad.e200[i]?1:-1),d50:isNaN(Ad.e50[i])?0:(Ad.C[i].c>Ad.e50[i]?1:-1),
          bts:trendSign(B4),bdts:trendSign(Bd),b50:isNaN(Bd.e50[j])?0:(Bd.C[j].c>Bd.e50[j]?1:-1),b200:isNaN(Bd.e200[j])?0:(Bd.C[j].c>Bd.e200[j]?1:-1),
          r7:retOver(sym,168),r30:retOver(sym,720),b7:retOver('BTC',168),b30:retOver('BTC',720),d1rsi:Ad.rs[i]})}
      return out},[T,syms]);
    rows.push(...r);
    if(rows.length%400<r.length)console.error(new Date(T).toISOString().slice(0,10),rows.length,((Date.now()-t0)/1000|0)+'s');
  }
  fs.writeFileSync(process.env.OUT||'feat.json',JSON.stringify(rows));await b.close()})();
