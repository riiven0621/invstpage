import { mkdir,readFile,writeFile,rename } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { exchanges,reportURL } from '../public/js/services/reports.js';

const out=new URL('../public/data/exchange.js',import.meta.url);
const prefix='export default ';
const historyDays=5;
const check=(ok,msg)=>{if(!ok)throw Error(msg);};
const plain=s=>s.replace(/<[^>]*>/g,'').replaceAll('&amp;','&').replaceAll('&nbsp;',' ').trim();
const number=s=>/^-?[\d,]+(?:\.\d+)?$/.test(String(s).trim())?Number(String(s).replaceAll(',','')):null;
const todayTW=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Taipei'}).format(new Date());
async function request(url,format) {
  for(let attempt=1;attempt<=3;attempt++) {
    try {
      const response=await fetch(url,{signal:AbortSignal.timeout(format==='html'?120000:35000)});
      check(response.ok,'官方來源 HTTP '+response.status);
      return format==='html'?new TextDecoder('big5').decode(await response.arrayBuffer()):await response.json();
    } catch(error) {
      console.error('讀取失敗',url,error.message);
      if(attempt===3)throw error;
      await new Promise(resolve=>setTimeout(resolve,attempt*1200));
    }
  }
}
export function parseDirectory(html,exchange) {
  const records=[], categories=new Set(['股票','特別股','創新板','ETF','臺灣存託憑證(TDR)']);
  const date=html.match(/最近更新日期\s*[:：]\s*(\d{4}\/\d{2}\/\d{2})/)?.[1]?.replaceAll('/','-');
  check(date,'無法辨識標的主檔日期');
  let category;
  for(const row of html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const cells=[...row[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(m=>plain(m[1]));
    if(cells.length===1) {category=cells[0];continue;}
    if(!categories.has(category)||cells.length<6)continue;
    const entry=cells[0].match(/^([A-Z\d]+)\s+(.+)$/u);
    check(entry,'無法辨識證券代號 '+cells[0]);
    records.push([entry[1],entry[2],exchange,category,cells[4]||category]);
  }
  check(records.some(r=>r[3]==='ETF')&&records.some(r=>r[3]==='股票'),'標的主檔不完整');
  return {date,records};
}
// All institutional values are exact integers in the exchange's original units.
function pair(row,buy,sell,net) {
  check(row,'法人欄位缺失');
  const values=[buy,sell,net].map(i=>number(row[i]));
  check(values.every(Number.isSafeInteger)&&values[0]>=0&&values[1]>=0&&values[0]-values[1]===values[2],'法人買賣超勾稽失敗');
  return values.slice(0,2);
}
const sumPairs=(x,y)=>[x[0]+y[0],x[1]+y[1]];
function balanced(groups,total) {
  const net=groups.reduce((sum,[buy,sell])=>sum+buy-sell,0);
  check(net===number(total),'與官方三大法人合計不符');
  return groups;
}
export function normalizeReport(exchange,kind,date,report,allowed) {
  if(!report.date && /沒有符合條件/.test(report.stat))return null;
  check(report.date===date.replaceAll('-','')&&/^ok$/i.test(report.stat),'報表日期或回應狀態不符 '+kind+' '+date);
  const tables=report.tables??[report];
  const t=kind==='quotes'&&exchange==='TWSE'?tables.find(t=>t.fields?.includes('收盤價')):tables[0];
  if(!t?.data?.length)return null;
  if(kind==='amounts') {
    const row=pattern=>t.data.find(r=>pattern.test(r[0].trim()));
    const get=pattern=>pair(row(pattern),1,2,3);
    const dealers=exchange==='TWSE'?sumPairs(get(/^自營商.*自行買賣/),get(/^自營商.*避險/)):get(/^自營商合計$/);
    return balanced([get(/^外資及陸資.*不含/),get(/^投信$/),dealers],row(/^(?:三大法人)?合計/)[3]);
  }
  const result={};
  if(kind==='quotes') {
    for(const table of tables) {
      const priceIndex=table.fields?.findIndex(f=>f==='收盤'||f==='收盤價');
      if(priceIndex==null||priceIndex<0)continue;
      for(const row of table.data)if(allowed.has(row[0].trim())) {
        const p=number(row[priceIndex]);
        result[row[0].trim()]=p>0?p:null;
      }
    }
  } else {
    for(const row of t.data) {
      const code=row[0].trim();
      if(!allowed.has(code))continue;
      let groups;
      if(exchange==='TWSE') {
        const fields=t.fields;
        const group=(prefix,suffix='')=>pair(row,...['買進','賣出','買賣超'].map(action=>fields.indexOf(prefix+action+'股數'+suffix)));
        groups=[group('外陸資','(不含外資自營商)'),group('投信'),sumPairs(group('自營商','(自行買賣)'),group('自營商','(避險)'))];
      } else {
        check(row.length===24 && t.fields[23]==='三大法人買賣超股數合計','櫃買法人欄位已變更');
        groups=[pair(row,2,3,4),pair(row,11,12,13),pair(row,20,21,22)];
      }
      result[code]=balanced(groups,row.at(-1));
    }
  }
  check(Object.keys(result).length>0,'報表沒有相符的證券');
  return result;
}
async function syncExchange(exchange,today,previous) {
  const mode=exchange==='TWSE'?2:4;
  const directory=previous?.directory.date===today?previous.directory:parseDirectory(
    await request('https://isin.twse.com.tw/isin/C_public.jsp?strMode='+mode,'html'),exchange);
  const allowed=new Set(directory.records.map(row=>row[0]));
  let quotes=previous?.quotes, history=[];
  const cursor=new Date(today+'T00:00:00Z');
  for(let offset=0;offset< thirtyDays && history.length<historyDays;offset++,cursor.setUTCDate(cursor.getUTCDate()-1)) {
    const date=cursor.toISOString().slice(0,10);
    if([0,6].includes(cursor.getUTCDay()))continue;
    const saved=previous?.history.find(entry=>entry.date===date);
    const get=async kind=>normalizeReport(exchange,kind,date,await request(reportURL(exchange,kind,date)),allowed);
    if(!quotes || quotes.date<date) {
      const prices=await get('quotes');
      if(prices)quotes={date,prices};
    }
    if(saved?.amounts && saved?.shares) {history.push(saved);continue;}
    if(!quotes||date>quotes.date)continue;
    const [amounts,shares]=await Promise.all([get('amounts'),get('shares')]);
    if(amounts||shares)history.push({date,amounts,shares});
  }
  check(quotes && history.length && history.some(d=>d.shares&&d.amounts),'缺少官方交易日資料 '+exchange);
  return {directory,quotes,history};
}
const thirtyDays=30;
let running;
export function syncMarket() {
  if(running)return running;
  running=(async()=>{
    let prior;
    try {const file=await readFile(out,'utf8');prior=JSON.parse(file.slice(prefix.length).trimEnd().replace(/;$/,''));}
    catch(error) {if(error.code!=='ENOENT')throw error;}
    const today=todayTW(), data={};
    const results=await Promise.allSettled(Object.keys(exchanges).map(async key=>{
      data[key]=await syncExchange(key,today,prior?.[key]);
    }));
    for(const [i,result] of results.entries())if(result.status==='rejected') {
      const key=Object.keys(exchanges)[i];
      console.error(key,result.reason.message);
      if(!prior?.[key])throw result.reason;
      data[key]=prior[key];
    }
    if(process.env.REQUIRE_BOTH_EXCHANGES==='true') {
      for(const result of results)if(result.status==='rejected')throw result.reason;
    }
    const text=prefix+JSON.stringify({TWSE:data.TWSE,TPEX:data.TPEX})+';\n';
    await mkdir(new URL('.',out),{recursive:true});
    const temp=new URL('exchange-'+randomUUID()+'.tmp',out);
    await writeFile(temp,text);await rename(temp,out);
    for(const [key,value] of Object.entries(data)) console.log(key,value.directory.records.length+' 檔',value.quotes.date,value.history.map(d=>d.date).join(', '));
    if(results.every(r=>r.status==='rejected'))throw Error('兩市場更新均失敗，已保留上次資料');
  })().finally(()=>{running=null;});
  return running;
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)await syncMarket();
