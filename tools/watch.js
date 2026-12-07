// يفتح الموقع نفسه في متصفح بلا واجهة، يستخدم نفس محرك التحليل، ويبعت تنبيهات عامة عبر ntfy.
const {chromium}=require('playwright');const fs=require('fs');const http=require('http');
const TOPIC=process.env.NTFY_TOPIC,STATE='state/seen.json';
const seen=fs.existsSync(STATE)?JSON.parse(fs.readFileSync(STATE,'utf8')):{};
const srv=http.createServer((q,r)=>{const f='.'+(q.url.split('?')[0]==='/'?'/index.html':q.url.split('?')[0]);
  fs.readFile(f,(e,d)=>{if(e){r.writeHead(404);r.end();return}r.writeHead(200,{'content-type':f.endsWith('.json')?'application/json':'text/html; charset=utf-8'});r.end(d)})}).listen(8124);
(async()=>{const b=await chromium.launch();const p=await b.newPage();
  await p.goto('http://localhost:8124/index.html');
  await p.waitForFunction(()=>Object.values(S.data).filter(d=>d.src==='live').length>=5,null,{timeout:90000}).catch(()=>{});
  await p.waitForTimeout(8000);
  const out=await p.evaluate(()=>{const B=buildRecs();const r=[];
    for(const x of B.buys)if(x.conv>=45&&x.conf!=='منخفضة')r.push({k:'buy:'+x.sym,t:'فرصة شراء: '+x.sym+' (قوة '+x.conv+'). افتح الموقع للتفاصيل.',pri:4});
    const bt=retOver('BTC',24);if(isFinite(bt)&&bt<=-.06)r.push({k:'btc',t:'تحذير: البيتكوين نازل '+(bt*100).toFixed(1)+'% خلال 24 ساعة.',pri:5});
    const live=Object.values(S.data).filter(d=>d.src==='live').length;return {r,live}});
  console.log('live coins',out.live,'alerts',out.r.length);
  const now=Date.now();
  for(const a of out.r){if(seen[a.k]&&now-seen[a.k]<6*36e5)continue;seen[a.k]=now;
    if(TOPIC){await fetch('https://ntfy.sh/'+TOPIC,{method:'POST',body:a.t,headers:{Title:'Crypto Observatory',Priority:String(a.pri),Tags:'chart_with_upwards_trend'}});console.log('sent',a.k)}else console.log('would send',a.t)}
  fs.mkdirSync('state',{recursive:true});fs.writeFileSync(STATE,JSON.stringify(seen));
  await b.close();srv.close()})().catch(e=>{console.error(e);process.exit(1)});
