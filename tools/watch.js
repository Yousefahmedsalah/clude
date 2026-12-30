// يفتح الموقع نفسه في متصفح بلا واجهة، يستخدم نفس محرك التحليل، ويبعت التنبيهات عبر ntfy. رسالتان كحد أقصى في كل تشغيل:
//   🔴 عاجل: هبطة، ارتداد، إشارة قوية، وخطوة لازمة في صفقة مفتوحة (رفع الوقف، الشراء الثاني، موعد البيع)
//   🟡 يمكن الانتظار: عادية ومساندة، الجزء الأساسي، وتغيّر حالة السوق
// state/seen.json: ما أُرسل ومتى. state/sent.json: إشارات الشراء المرسلة، لنذكّر بخطواتها حتى تنتهي. state/mkt.json: آخر حكم على العملات الصغيرة
const {chromium}=require('playwright');const fs=require('fs');const http=require('http');
const TOPIC=process.env.NTFY_TOPIC,STATE='state/seen.json',MKT='state/mkt.json',SENT='state/sent.json',URL_='https://yousefahmedsalah.github.io/clude/#recs',MIN_LIVE=20;
const read=(f,d)=>{try{return fs.existsSync(f)?JSON.parse(fs.readFileSync(f,'utf8')):d}catch(e){return d}};
const seen=read(STATE,{}),sent=read(SENT,{});
const cairoH=()=>{const [h,m]=new Date().toLocaleTimeString('en-GB',{timeZone:'Africa/Cairo',hour:'2-digit',minute:'2-digit'}).split(':');return +h%24+m/60};
// ntfy يحوّل أي رسالة أطول من 4096 بايت إلى ملف مرفق، والحرف العربي بايتان
const fit=L=>{let o='';for(let i=0;i<L.length;i++){const n=o+(o?'\n\n':'')+L[i];if(Buffer.byteLength(n)>3900)return o+'\n\nو'+(L.length-i)+' غيرها في الموقع.';o=n}return o};
async function post(title,message,priority){
  if(!TOPIC){console.log('would send ['+priority+']',title+'\n'+message);return true}
  for(let i=0;i<2;i++){try{const r=await fetch('https://ntfy.sh/',{method:'POST',body:JSON.stringify({topic:TOPIC,title,message,priority,click:URL_})});if(r.ok)return true;console.log('ntfy',r.status)}catch(e){console.log('ntfy',e.message)}await new Promise(r=>setTimeout(r,5e3))}
  return false}
const srv=http.createServer((q,r)=>{const f='.'+(q.url.split('?')[0]==='/'?'/index.html':q.url.split('?')[0]);
  fs.readFile(f,(e,d)=>{if(e){r.writeHead(404);r.end();return}r.writeHead(200,{'content-type':f.endsWith('.json')?'application/json':'text/html; charset=utf-8'});r.end(d)})}).listen(8124);
if(process.env.TEST==='1'){(async()=>{const ok=await post('مرصد العملات','اختبار: الاشتراك شغال ✅',4);console.log('test sent',ok);srv.close();process.exit(ok?0:1)})()}else
(async()=>{const b=await chromium.launch();const p=await b.newPage({timezoneId:'Africa/Cairo'}); // المواعيد في الرسائل بتوقيت القاهرة
  await p.goto('http://localhost:8124/index.html');
  const live=n=>p.waitForFunction(n=>Object.values(S.data).filter(d=>d.src==='live').length>=n,n,{timeout:45000}).catch(()=>{});
  await live(28);await p.waitForTimeout(4000);await p.waitForFunction(()=>COREC.d||COREC.err>0,null,{timeout:15000}).catch(()=>{});
  let PF=null;try{PF=process.env.PORTFOLIO_JSON?JSON.parse(process.env.PORTFOLIO_JSON):null}catch(e){console.log('PORTFOLIO_JSON invalid')}
  // كل تنبيه: k مفتاحه، u عاجل، h عنوان قصير، t التفاصيل، pri أولويته لو مش عاجل، ttl بعد كم ساعة يجوز تكراره
  const out=await p.evaluate(([PF,sent])=>{const r=[],px=lastPx;if(PF&&Array.isArray(PF.holds))S.pf={cash:+PF.cash||0,holds:PF.holds.map((h,i)=>({id:'w'+i,sym:h.sym,qty:+h.qty,avg:+h.avg,...(h.star&&h.star.stop?{star:h.star}:{}),...(+h.em?{em:+h.em}:{})}))};
    if(S.pf.holds.length){const P=pfAnalyze(),ov={};for(const h of (PF&&PF.holds)||[])ov[h.sym]=h;
      for(const q of P.rows){if(q.core&&!(+(ov[q.p.sym]||{}).stop))continue;const o=ov[q.p.sym]||{},c=q.px,sym=q.p.sym,stop=+o.stop||q.stop,tg=[['الهدف 1',+o.t1||q.tp1],['الهدف 2',+o.t2||q.tp2]];
        if(c<=stop)r.push({k:'hitstop:'+sym,u:1,h:sym+' وصلت الوقف',t:sym+' عند '+fp(c)+'، والوقف '+fp(stop)+'. راجع أوامرك الآن.',ttl:12});
        else if(c<=stop*1.015)r.push({k:'nearstop:'+sym,u:1,h:sym+' قربت من الوقف',t:sym+' عند '+fp(c)+'، والوقف '+fp(stop)+'.',ttl:12});
        for(const [n,v] of tg){if(!(v>0))continue;
          if(c>=v)r.push({k:'hit'+n+':'+sym,u:1,h:sym+' وصلت '+n,t:sym+' عند '+fp(c)+' ('+n+' '+fp(v)+'). تأكد أن أمر البيع تنفذ.',ttl:24});
          else if(c>=v*.985)r.push({k:'near'+n+':'+sym,h:sym+' قربت من '+n,t:sym+' عند '+fp(c)+'، و'+n+' '+fp(v)+'.',pri:3,ttl:24})}}}
    // خطوات الصفقات التي أرسلنا إشارتها، من شموع الساعة منذ الإرسال. الوقف والهدف الأخير أوامر على المنصة فلا رسالة لهما
    const done=[],upd={};for(const y in sent){const x=sent[y],d=S.data[y];if(!d||d.src!=='live')continue;let end='',hit=!!x.hit,add=!!x.added;const B=d.base.filter(q=>q.t+(d.baseMs||H1)>x.t);
      for(const q of B){if(q.t<x.t-H1)continue;const st=hit&&x.be?x.be:x.stop;if(q.l<=st){end='stop';break}if(x.add&&!add&&q.l<=x.add)add=true;if(x.t2){if(!hit&&q.h>=x.t1)hit=true;if(hit&&q.h>=x.t2){end='t2';break}}else if(x.t1&&q.h>=x.t1){end='t1';break}}
      if(!end&&Date.now()>=x.until){end='time';r.push({k:'time:'+y+':'+x.t,u:1,g:'موعد بيع %',sym:y,t:y+' ('+STR_AR[x.str]+'): انتهت مدتها. لو لسا معك، بِع الكل بسعر السوق وألغِ أمر الوقف'+(x.t1?' والهدف':'')+'. السعر الآن '+fp(px(y))+'، وكان وقت الإشارة '+fp(x.px)+'.',ttl:240,del:y})}
      if(end){if(end!=='time')done.push(y);continue}
      if(hit&&!x.hit&&x.be)r.push({k:'be:'+y+':'+x.t,u:1,g:'وصلت الهدف 1: %',sym:y,t:y+': تأكد أن النصف الأول انباع عند '+fp(x.t1)+'، وارفع وقف النصف الباقي إلى '+fp(x.be)+'.',ttl:240,set:[y,'hit']});
      if(add&&!x.added)r.push({k:'add:'+y+':'+x.t,u:1,g:'الشراء الثاني: %',sym:y,t:y+': السعر وصل مستوى الشراء الثاني '+fp(x.add)+'. لو أمرك تنفذ، ضع للكمية الجديدة نفس الهدف '+fp(x.t1)+' ونفس الوقف '+fp(x.stop)+'.',ttl:240,set:[y,'added']})}
    const B=buildRecs(),nLive=Object.values(S.data).filter(d=>d.src==='live').length;
    for(const x of B.core)if(x.st.since&&Date.now()-x.st.since<1728e5)r.push({k:'core:'+x.sym+':'+x.st.since,pri:4,h:(x.st.on?'اشترِ ':'بِع ')+x.sym+' (أساسي)',t:x.st.via==='prem'?'الجزء الأساسي: اشترِ '+x.sym+'. قفزت علاوة Coinbase (طلب أمريكي قوي)، دخول مؤقت لعشرة أيام.':x.st.via==='cool'?'الجزء الأساسي: بِع كل '+x.sym+' مؤقتاً. تبريد بعد انتهاء قوة السوق، حتى '+fmtD(x.st.until)+' على الأكثر.':x.st.on?'الجزء الأساسي: اشترِ '+x.sym+'. '+(x.st.exCool?'انتهى التبريد والسعر فوق متوسط 50 يوماً.':'أغلقت اليومية فوق متوسط 50 يوماً.'):'الجزء الأساسي: بِع كل '+x.sym+'. '+(x.st.exPrem?'انتهت قفزة علاوة Coinbase والسعر تحت متوسط 50 يوماً.':'أغلقت اليومية تحت متوسط 50 يوماً.'),ttl:72});
    for(const x of B.sells)if(!r.some(y=>/^hit/.test(y.k)&&y.k.endsWith(':'+x.o.sym)))r.push({k:'sell:'+x.o.sym,u:x.r.star?1:0,pri:4,h:'بِع '+x.o.sym,t:'توصية بيع: '+x.o.sym+(x.pct>=99?' (كل الكمية)':' ('+Math.round(x.pct)+'%)')+'. '+x.r.act+'.',ttl:48});
    for(const h of S.pf.holds){const d=retOver(h.sym,24);if(isFinite(d)&&d<=-.08)r.push({k:'drop:'+h.sym,pri:3,h:h.sym+' نازلة',t:h.sym+' نازلة '+(d*100).toFixed(1)+'% خلال 24 ساعة.',ttl:24})}
    // إشارات الشراء بكل تفاصيلها. ما أرسلناه ولم ينتهِ يُحسب صفقة مفتوحة: نفس حدود الموقع لعدد الصفقات وحصتها، حتى لا نرسل أكثر من الخطة
    const LM=limits(),mine=new Set(S.pf.holds.map(h=>h.sym)),act=Object.keys(sent).filter(y=>!done.includes(y)&&Date.now()<sent[y].until),cnt=act.filter(y=>!mine.has(y)).map(y=>sent[y]).concat(S.pf.holds.filter(h=>h.star).map(h=>({str:h.star.str,slot:0})));
    let nO=cnt.length,nE=cnt.filter(o=>o.str===3).length,used=cnt.reduce((a,o)=>a+(+o.slot||0)*(o.added?2:1),0);const idle=Math.min(1,B.core.filter(x=>!x.st.on).length)*LM.core/2; // كاش الجزء الأساسي الفاضي، للإشارات القوية فقط
    if(nLive>=20)for(const x of B.buys){if(act.includes(x.sym)||nO>=LM.maxCoins||x.str===3&&nE>=EXTRA_MAX)continue;
      const sl=Math.min(x.slot,100-LM.core+(weakPlan(x.str)?0:idle)-used);if(sl<x.slot*.5)continue;nO++;used+=sl;if(x.str===3)nE++;
      const u=x.str===3||x.str===0?0:1,mx=x.Q.c4*(1+driftMax(x.str)),left=Math.max(1,validH(x.str)-x.Q.age),pc=v=>(v*100).toFixed(1).replace(/\.0$/,'')+'%';
      r.push({k:'buy:'+x.sym,u,pri:2,g:'اشترِ % ('+STR_AR[x.str]+')',sym:x.sym,ttl:12,t:[x.sym+' · '+STR_AR[x.str]+' · بـ'+pc(sl/100)+' من رأس مالك'+(x.Q.age>=1?' · ظهرت قبل '+hrsAr(Math.floor(x.Q.age)):''),'السعر '+fp(x.c)+'، ولا تشترِ فوق '+fp(mx),'الوقف '+fp(x.stop)+' (-'+pc(x.risk/x.c)+')، '+tgTxt(x),x.t1?'لو ما وصل خلال '+hrsAr(x.holdH)+'، بِع بسعر السوق':'بِع الكل '+endAt(x.holdH),...(x.add?['ومعه أمر Limit ثانٍ عند '+fp(x.add)+' بنفس المبلغ والهدف والوقف']:[]),'الإشارة صالحة حتى '+whenAt(Date.now()+left*H1)].join('\n'),
        rec:[x.sym,{t:Date.now(),until:Date.now()+x.holdH*H1,str:x.str,slot:+sl.toFixed(2),px:x.c,stop:x.stop,t1:x.t1||0,t2:x.t2||0,be:x.beStop||0,add:x.add||0}]})}
    const dn=Object.keys(S.data).filter(k=>retOver(k,24)<=-.05).length,tot=Object.keys(S.data).length;if(dn>=tot*.6)r.push({k:'breadth',pri:4,h:'السوق نازل بقوة',t:dn+' من '+tot+' عملة نازلة 5% أو أكثر خلال 24 ساعة. لا تبع صفقات ★ من الخوف: خطتها فيها الوقف. وشروط «هبطة» تُفحص كل ساعة.',ttl:24});
    const bt=retOver('BTC',24);if(isFinite(bt)&&bt<=-.06)r.push({k:'btc',pri:4,h:'BTC نازل '+(bt*100).toFixed(1)+'%',t:'البيتكوين نازل '+(bt*100).toFixed(1)+'% خلال 24 ساعة.',ttl:24});
    const k=dayState(),mkt=k<0?null:{cash:k>HOLD_MAX,h:'السوق: '+FC_ST[k],t:'حالة السوق صارت «'+FC_ST[k]+'». العملات الصغيرة صعدت خلال 7 أيام في '+FC.o[k][2]+'% من أسابيع كهذه (المعتاد '+FC.base.o[0]+'%). '+(k>HOLD_MAX?'لو عندك عملات صغيرة خارج صفقات ★، الكاش أفضل الآن.':'مناسبة للاحتفاظ بها.')};
    return {r,done,live:nLive,mkt,buys:B.buys.filter(x=>!x.late).map(x=>({sym:x.sym,c:x.c,stop:x.stop,t1:x.t1,t2:x.t2,conv:x.conv,conf:x.conf,str:x.str,h:x.holdH}))}},[PF,sent]);
  console.log('live coins',out.live,'alerts',out.r.length);
  const now=Date.now(),good=out.live>=MIN_LIVE;fs.mkdirSync('state',{recursive:true});
  if(out.mkt&&good){const last=read(MKT,null);if(last&&last.cash!==out.mkt.cash)out.r.push({k:'mkt:'+(out.mkt.cash?1:0),pri:3,h:out.mkt.h,t:out.mkt.t,ttl:24,mkt:1});else if(!last)fs.writeFileSync(MKT,JSON.stringify({cash:out.mkt.cash,at:now}))}
  for(const y of out.done)delete sent[y];
  const todo=out.r.filter(a=>!(seen[a.k]&&now-seen[a.k]<(a.ttl||6)*36e5)),h=cairoH(),quiet=h>=1&&h<8.5;
  for(const u of [1,0]){const L=todo.filter(a=>!!a.u===!!u);if(!L.length)continue;
    const G={};for(const a of L)if(a.g)(G[a.g]||=[]).push(a.sym); // g: عنوان مشترك و% مكان أسماء العملات، مثل «اشترِ FIL وDOT (ارتداد)»
    const heads=[...new Set(L.map(a=>a.g?a.g.replace('%',G[a.g].join(' و')):a.h))],title=(u?'🔴 عاجل: ':'🟡 يمكن الانتظار: ')+heads.slice(0,3).join('، ')+(heads.length>3?' و'+(heads.length-3)+' غيرها':'');
    if(!await post(title,fit(L.map(a=>a.t)),u?quiet?3:5:Math.min(quiet?2:5,Math.max(...L.map(a=>a.pri||2))))){console.log('not sent, will retry next run');continue}
    for(const a of L){seen[a.k]=now;if(a.rec)sent[a.rec[0]]=a.rec[1];if(a.set&&sent[a.set[0]])sent[a.set[0]][a.set[1]]=1;if(a.del)delete sent[a.del];if(a.mkt)fs.writeFileSync(MKT,JSON.stringify({cash:out.mkt.cash,at:now}));console.log('sent',a.k)}}
  for(const k in seen)if(now-seen[k]>30*864e5)delete seen[k];
  fs.writeFileSync(STATE,JSON.stringify(seen));fs.writeFileSync(SENT,JSON.stringify(sent));fs.writeFileSync('state/recs.json',JSON.stringify({ts:Date.now(),live:out.live,buys:good?out.buys:[]}));
  await b.close();srv.close()})().catch(e=>{console.error(e);process.exit(1)});
