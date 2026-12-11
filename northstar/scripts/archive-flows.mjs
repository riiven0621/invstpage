import {readFile,writeFile,mkdir,rename} from 'node:fs/promises';
import {gzipSync,gunzipSync} from 'node:zlib';
import {normalizeReport} from './sync-market.mjs';
import {pathToFileURL} from 'node:url';
import {randomUUID} from 'node:crypto';
import {reportURL} from '../public/js/services/reports.js';

const dir=new URL('../public/data/flows/',import.meta.url);
export async function archiveFlows(){
  const raw=await readFile(new URL('../public/data/exchange.js',import.meta.url),'utf8');
  const snapshot=JSON.parse(raw.slice('export default '.length).trimEnd().replace(/;$/,''));
  await mkdir(dir,{recursive:true});
  const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Taipei'}).format(new Date());
  const cutoff=new Date(today+'T00:00:00Z');
  cutoff.setUTCFullYear(cutoff.getUTCFullYear()-1);
  const start=cutoff.toISOString().slice(0,10);
  async function get(url){
    for(let i=0;;i++)try{
      const r=await fetch(url,{signal:AbortSignal.timeout(18000)});
      if(!r.ok)throw Error('HTTP '+r.status);
      return await r.json();
    }catch(e){if(i===2)throw Error(url+' '+e.message);await new Promise(ok=>setTimeout(ok,1200*(i+1)));}
  }
  const cal=await get('https://api.finmindtrade.com/api/v4/data?dataset=TaiwanStockTradingDate&start_date='+start);
  if(!cal.data?.length)throw Error('無法取得交易日曆');
  const manifest={};
  async function archive(venue){
    const market=snapshot[venue],allowed=new Set(market.directory.records.map(r=>r[0]));
    const dates=cal.data.map(d=>d.date).filter(d=>d>=start&&d<=today&&d<=market.history[0].date).sort();
    const months=Map.groupBy(dates,d=>d.slice(0,7));
    manifest[venue]=[];
    for(const [month,days] of months){
      const file=new URL(venue+'-'+month+'.js',dir);
      let entries={};
      try{entries=JSON.parse(gunzipSync(Buffer.from(JSON.parse((await readFile(file,'utf8')).slice(15)),'base64')));}catch(e){if(e.code!=='ENOENT')throw e;}
      for(const date of days){
        const bundled=market.history.find(r=>r.date===date);
        if(bundled?.amounts && bundled?.shares){entries[date]=bundled;continue;}
        if(entries[date]?.amounts && entries[date]?.shares)continue;
        const [amounts,shares]=await Promise.all(['amounts','shares'].map(async kind=>
          normalizeReport(venue,kind,date,await get(reportURL(venue,kind,date)),allowed)));
        if(amounts||shares)entries[date]={date,amounts,shares};
      }
      const temp=new URL(file.href+randomUUID()+'.tmp');
      await writeFile(temp,'export default '+JSON.stringify(gzipSync(JSON.stringify(entries)).toString('base64')));await rename(temp,file);
      manifest[venue].push(...days.filter(d=>entries[d]));
      console.log(venue,month,manifest[venue].length);
    }
  }
  await archive('TPEX');
  manifest.TWSE=cal.data.map(d=>d.date).filter(d=>d>=start && d<=snapshot.TWSE.history[0].date && d<=today).sort();
  const temp=new URL(randomUUID()+'.tmp',dir);
  await writeFile(temp,'export default '+JSON.stringify(manifest));
  await rename(temp,new URL('index.js',dir));
}
if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url)await archiveFlows();
