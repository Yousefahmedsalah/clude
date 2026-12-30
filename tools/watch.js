// يفتح الموقع نفسه في متصفح بلا واجهة، يستخدم نفس محرك التحليل، ويبعت تنبيهات عامة عبر ntfy.
// state/mkt.json: آخر حكم على العملات الصغيرة (احتفاظ أو كاش)، لنبعت تنبيهاً واحداً عند تغيّره.
const {chromium}=require('playwright');const fs=require('fs');const http=require('http');
const TOPIC=process.env.NTFY_TOPIC,STATE='state/seen.json',MKT='state/mkt.json';
const seen=fs.existsSync(STATE)?JSON.parse(fs.readFileSync(STATE,'utf8')):{};
const srv=http.createServer((q,r)=>{const f='.'+(q.url.split('?')[0]==='/'?'/index.html':q.url.split('?')[0]);
  fs.readFile(f,(e,d)=>{if(e){r.writeHead(404);r.end();return}r.writeHead(200,{'content-type':f.endsWith('.json')?'application/json':'text/html; charset=utf-8'});r.end(d)})}).listen(8124);
if(process.env.TEST==='1'){(async()=>{const r=await fetch('https://ntfy.sh/'+TOPIC,{method:'POST',body:'اختبار: الاشتراك شغال ✅',headers:{Title:'Crypto Observatory',Priority:'4'}});console.log('test sent',r.status);srv.close();process.exit(r.ok?0:1)})();}else
(async()=>{const b=await chromium.launch();const p=await b.newPage();
  await p.goto('http://localhost:8124/index.html');
  await p.waitForFunction(()=>Object.values(S.data).filter(d=>d.src==='live').length>=5,null,{timeout:90000}).catch(()=>{});
  await p.waitForTimeout(8000);await p.waitForFunction(()=>COREC.d||COREC.err>0,null,{timeout:15000}).catch(()=>{});
  let PF=null;try{PF=process.env.PORTFOLIO_JSON?JSON.parse(process.env.PORTFOLIO_JSON):null}catch(e){console.log('PORTFOLIO_JSON invalid')}
  const out=await p.evaluate(PF=>{const r=[];if(PF&&Array.isArray(PF.holds))S.pf={cash:+PF.cash||0,holds:PF.holds.map((h,i)=>({id:'w'+i,sym:h.sym,qty:+h.qty,avg:+h.avg,...(h.star&&h.star.stop?{star:h.star}:{}),...(+h.em?{em:+h.em}:{})}))};
    if(S.pf.holds.length){const P=pfAnalyze(),ov={};for(const h of (PF&&PF.holds)||[])ov[h.sym]=h;
      for(const q of P.rows){if(q.core&&!(+(ov[q.p.sym]||{}).stop))continue;const o=ov[q.p.sym]||{},px=q.px,sym=q.p.sym,stop=+o.stop||q.stop,tg=[['الهدف 1',+o.t1||q.tp1],['الهدف 2',+o.t2||q.tp2]];
        if(px<=stop)r.push({k:'hitstop:'+sym,t:'وصلت وقف الخسارة: '+sym+' عند '+fp(px)+' (الوقف '+fp(stop)+'). راجع أوامرك الآن.',pri:5,ttl:12});
        else if(px<=stop*1.015)r.push({k:'nearstop:'+sym,t:'قربت من وقف الخسارة: '+sym+' عند '+fp(px)+' والوقف '+fp(stop)+'.',pri:5});
        for(const [n,v] of tg){if(!(v>0))continue;
          if(px>=v)r.push({k:'hit'+n+':'+sym,t:'وصلت '+n+': '+sym+' عند '+fp(px)+' (الهدف '+fp(v)+'). فكّر بجني الربح.',pri:5,ttl:12});
          else if(px>=v*.985)r.push({k:'near'+n+':'+sym,t:'قربت من '+n+': '+sym+' عند '+fp(px)+' والهدف '+fp(v)+'.',pri:4})}}}
    // التوصيات تُحسب على آخر شمعة مغلقة (نفس منطق الاختبار التاريخي) لتفادي الإشارات الوهمية من الشمعة المفتوحة
    const bak={};for(const k in S.data){const d=S.data[k];if(d.base&&d.base.length&&d.base[d.base.length-1].t+(d.baseMs||36e5)>Date.now()){bak[k]=d.base;d.base=d.base.slice(0,-1)}}CACHE.clear();
    const B=buildRecs();for(const k in bak)S.data[k].base=bak[k];CACHE.clear();
    for(const x of B.core)if(x.st.since&&Date.now()-x.st.since<1728e5)r.push({k:'core:'+x.sym+':'+x.st.since,t:x.st.via==='prem'?'الجزء الأساسي: اشترِ '+x.sym+'. قفزت علاوة Coinbase (طلب أمريكي قوي)، دخول مؤقت لعشرة أيام.':x.st.via==='cool'?'الجزء الأساسي: بِع كل '+x.sym+' مؤقتاً. تبريد بعد انتهاء قوة السوق، حتى '+fmtD(x.st.until)+' على الأكثر.':x.st.on?'الجزء الأساسي: اشترِ '+x.sym+'. '+(x.st.exCool?'انتهى التبريد والسعر فوق متوسط 50 يوماً.':'أغلقت اليومية فوق متوسط 50 يوماً.'):'الجزء الأساسي: بِع كل '+x.sym+'. '+(x.st.exPrem?'انتهت قفزة علاوة Coinbase والسعر تحت متوسط 50 يوماً.':'أغلقت اليومية تحت متوسط 50 يوماً.'),pri:5,ttl:72});
    for(const x of B.sells)if(!r.some(y=>/^hit/.test(y.k)&&y.k.endsWith(':'+x.o.sym)))r.push({k:'sell:'+x.o.sym,t:'توصية بيع: '+x.o.sym+(x.pct>=99?' (كل الكمية)':' (بيع '+Math.round(x.pct)+'%)')+'. '+x.r.act+'. افتح الموقع للتفاصيل.',pri:4,ttl:48});
    for(const h of S.pf.holds){const d=retOver(h.sym,24);if(isFinite(d)&&d<=-.08)r.push({k:'drop:'+h.sym,t:'تحذير: '+h.sym+' نازلة '+(d*100).toFixed(1)+'% خلال 24 ساعة.',pri:5})}
    for(const x of B.buys)r.push({k:'buy:'+x.sym,t:'فرصة شراء: '+x.sym+' (إشارة '+x.conf+'، قوة '+x.conv+(x.late?'، من '+hrsAr(Math.floor(x.Q.age))+' ولسا صالحة':'')+'). '+(x.amt2?'على شراءين: الآن، وأمر Limit عند '+fp(x.add)+'. ':'')+'افتح الموقع للمبلغ والهدف والوقف.',pri:x.str&&x.str!==3?5:4,ttl:x.late?12:6});
    if(B.SN&&B.SN.dip)r.push({k:'dip',t:'فرصة نادرة: متوسط السوق نزل '+Math.abs(B.SN.r6*100).toFixed(1)+'% خلال 24 ساعة '+(B.SN.z>=1.25?'والمستثمر الأمريكي يشتري بقوة':'والسوق قبلها قوي جداً')+'. إشارات «هبطة» مفتوحة، افتح الموقع.',pri:5,ttl:24});
    if(B.SN&&B.SN.reb)r.push({k:'reb',t:'فرصة نادرة: '+(B.SN.deep?'متوسط السوق نزل '+Math.abs(B.SN.r42*100).toFixed(1)+'% خلال 7 أيام':'العملات تحت قمة 30 يوماً بـ'+Math.abs(B.SN.dhm*100).toFixed(0)+'% والمستثمر الأمريكي يشتري')+'. إشارات «ارتداد» مفتوحة بمبلغ صغير، افتح الموقع.',pri:5,ttl:24});
    const dn=Object.keys(S.data).filter(k=>retOver(k,24)<=-.05).length,tot=Object.keys(S.data).length;if(dn>=tot*.6)r.push({k:'breadth',t:'نزول قوي في السوق: '+dn+' من '+tot+' عملة نازلة 5% أو أكثر خلال 24 ساعة.',pri:5});
    const bt=retOver('BTC',24);if(isFinite(bt)&&bt<=-.06)r.push({k:'btc',t:'تحذير: البيتكوين نازل '+(bt*100).toFixed(1)+'% خلال 24 ساعة.',pri:5});
    const live=Object.values(S.data).filter(d=>d.src==='live').length,k=dayState(),mkt=k<0?null:{cash:k>HOLD_MAX,t:k>HOLD_MAX?'حالة السوق صارت «'+FC_ST[k]+'»: العملات الصغيرة صعدت خلال 7 أيام في '+FC.o[k][2]+'% فقط من أسابيع كهذه. لو عندك عملات صغيرة خارج صفقات ★، الكاش أفضل الآن.':'حالة السوق صارت «'+FC_ST[k]+'»: العملات الصغيرة صعدت خلال 7 أيام في '+FC.o[k][2]+'% من أسابيع كهذه (المعتاد '+FC.base.o[0]+'%). مناسبة للاحتفاظ بها.'};return {r,live,mkt,buys:B.buys.filter(x=>!x.late).map(x=>({sym:x.sym,c:x.c,stop:x.stop,t1:x.t1,t2:x.t2,conv:x.conv,conf:x.conf,str:x.str,h:x.holdH}))}},PF);
  console.log('live coins',out.live,'alerts',out.r.length);
  const now=Date.now();fs.mkdirSync('state',{recursive:true});
  if(out.mkt&&out.live>=5){let last=null;try{last=JSON.parse(fs.readFileSync(MKT,'utf8'))}catch(e){}if(last&&last.cash!==out.mkt.cash)out.r.push({k:'mkt:'+now,t:out.mkt.t,pri:4});if(!last||last.cash!==out.mkt.cash)fs.writeFileSync(MKT,JSON.stringify({cash:out.mkt.cash,at:now}))}
  for(const a of out.r){if(seen[a.k]&&now-seen[a.k]<(a.ttl||6)*36e5)continue;seen[a.k]=now;
    if(TOPIC){await fetch('https://ntfy.sh/'+TOPIC,{method:'POST',body:a.t,headers:{Title:'Crypto Observatory',Priority:String(a.pri),Tags:'chart_with_upwards_trend'}});console.log('sent',a.k)}else console.log('would send',a.t)}
  fs.writeFileSync(STATE,JSON.stringify(seen));fs.writeFileSync('state/recs.json',JSON.stringify({ts:Date.now(),live:out.live,buys:out.live>=5?out.buys:[]}));
  await b.close();srv.close()})().catch(e=>{console.error(e);process.exit(1)});
