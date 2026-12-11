const archiveURL=new URL('../../data/flows/',import.meta.url);
let calendar,pendingCalendar;
const blocks=new Map();

async function fetchOK(url){
  const r=await fetch(url,{signal:AbortSignal.timeout(15000)});
  if(!r.ok)throw Error('歷史資料暫時無法讀取');
  return r;
}
export function flowDates(venue){return calendar?.[venue]||[];}
export function initFlowDates(){
  if(!pendingCalendar)pendingCalendar=import(new URL('index.js',archiveURL)).then(module=>{calendar=module.default;})
    .catch(e=>{pendingCalendar=null;throw e;});
  return pendingCalendar;
}

async function twseDay(date,symbol){
  const dataset=symbol?'TaiwanStockInstitutionalInvestorsBuySell':'TaiwanStockTotalInstitutionalInvestors';
  const params=new URLSearchParams({dataset,start_date:date,end_date:date});
  if(symbol)params.set('data_id',symbol);
  const payload=await (await fetchOK('https://api.finmindtrade.com/api/v4/data?'+params)).json();
  if(payload.status!==200 || !Array.isArray(payload.data))throw Error('法人資料暫時無法讀取');
  const rows=payload.data.filter(r=>r.date===date && (!symbol || r.stock_id===symbol));
  if(!rows.length)return {date,shares:symbol?{}:null,amounts:null};
  const pair=name=>{
    const row=rows.find(r=>r.name===name);
    if(!row || ![row.buy,row.sell].every(n=>Number.isSafeInteger(n)&&n>=0))throw Error('法人欄位不完整');
    return [row.buy,row.sell];
  };
  const self=pair('Dealer_self'),hedge=pair('Dealer_Hedging');
  const groups=[pair('Foreign_Investor'),pair('Investment_Trust'),[self[0]+hedge[0],self[1]+hedge[1]]];
  return symbol?{date,shares:{[symbol]:groups}}:{date,amounts:groups};
}

export async function historicalFlow(venue,date,symbol){
  const month=date.slice(0,7);
  const key=venue==='TWSE'?[venue,date,symbol].join('/'):venue+month;
  if(!blocks.has(key)){
    const request=venue==='TWSE'?twseDay(date,symbol):import(new URL(venue+'-'+month+'.js',archiveURL)).then(async module=>{
      const bytes=Uint8Array.from(atob(module.default),c=>c.charCodeAt(0));
      return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).json();
    });
    if(blocks.size>=20)blocks.delete(blocks.keys().next().value);
    blocks.set(key,request.catch(e=>{blocks.delete(key);throw e;}));
  }
  const result=await blocks.get(key);
  return venue==='TWSE'?result:result[date];
}
