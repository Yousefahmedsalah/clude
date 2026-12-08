// يفتح الموقع نفسه في متصفح بلا واجهة، يستخدم نفس محرك التحليل، ويبعت تنبيهات عامة عبر ntfy.
const {chromium}=require('playwright');const fs=require('fs');const http=require('http');
const TOPIC=process.env.NTFY_TOPIC,STATE='state/seen.json';
const seen=fs.existsSync(STATE)?JSON.parse(fs.readFileSync(STATE,'utf8')):{};
const srv=http.createServer((q,r)=>{const f='.'+(q.url.split('?')[0]==='/'?'/index.html':q.url.split('?')[0]);
  fs.readFile(f,(e,d)=>{if(e){r.writeHead(404);r.end();return}r.writeHead(200,{'content-type':f.endsWith('.json')?'application/json':'text/html; charset=utf-8'});r.end(d)})}).listen(8124);
if(process.env.TEST==='1'){(async()=>{const r=await fetch('https://ntfy.sh/'+TOPIC,{method:'POST',body:'اختبار: الاشتراك شغال ✅',headers:{Title:'Crypto Observatory',Priority:'4'}});console.log('test sent',r.status);srv.close();process.exit(r.ok?0:1)})();}else
(async()=>{const b=await chromium.launch();const p=await b.newPage();
  await p.goto('http://localhost:8124/index.html');
  await p.waitForFunction(()=>Object.values(S.data).filter(d=>d.src==='live').length>=5,null,{timeout:90000}).catch(()=>{});
  await p.waitForTimeout(8000);
  const PF=fs.existsSync('alerts-portfolio.json')?JSON.parse(fs.readFileSync('alerts-portfolio.json','utf8')):null;
  const out=await p.evaluate(PF=>{if(PF&&Array.isArray(PF.holds))S.pf={cash:+PF.cash||0,holds:PF.holds.map((h,i)=>({id:'w'+i,sym:h.sym,qty:+h.qty,avg:+h.avg}))};
    const B=buildRecs();const r=[];
    for(const x of B.sells)r.push({k:'sell:'+x.o.sym,t:'توصية بيع: '+x.o.sym+' (بيع '+x.pct+'%). افتح الموقع للتفاصيل.',pri:4});
    for(const h of S.pf.holds){const d=retOver(h.sym,24);if(isFinite(d)&&d<=-.08)r.push({k:'drop:'+h.sym,t:'تحذير: '+h.sym+' نازلة '+(d*100).toFixed(1)+'% خلال 24 ساعة.',pri:5})}
    for(const x of B.buys)if(x.conv>=45&&x.conf!=='منخفضة')r.push({k:'buy:'+x.sym,t:'فرصة شراء: '+x.sym+' (قوة '+x.conv+'). افتح الموقع للتفاصيل.',pri:4});
    const bt=retOver('BTC',24);if(isFinite(bt)&&bt<=-.06)r.push({k:'btc',t:'تحذير: البيتكوين نازل '+(bt*100).toFixed(1)+'% خلال 24 ساعة.',pri:5});
    const live=Object.values(S.data).filter(d=>d.src==='live').length;return {r,live}},PF);
  console.log('live coins',out.live,'alerts',out.r.length);
  const now=Date.now();
  for(const a of out.r){if(seen[a.k]&&now-seen[a.k]<6*36e5)continue;seen[a.k]=now;
    if(TOPIC){await fetch('https://ntfy.sh/'+TOPIC,{method:'POST',body:a.t,headers:{Title:'Crypto Observatory',Priority:String(a.pri),Tags:'chart_with_upwards_trend'}});console.log('sent',a.k)}else console.log('would send',a.t)}
  fs.mkdirSync('state',{recursive:true});fs.writeFileSync(STATE,JSON.stringify(seen));
  await b.close();srv.close()})().catch(e=>{console.error(e);process.exit(1)});
