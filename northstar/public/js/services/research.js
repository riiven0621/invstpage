import {snapshot,closeCurrency} from './catalog.js';

const api='https://api.finmindtrade.com/api/v4/data';
async function dataset(name,symbol,days) {
  const start=new Date(Date.now()-days*86400000).toISOString().slice(0,10);
  const params=new URLSearchParams({dataset:name,data_id:symbol,start_date:start});
  const response=await fetch(api+'?'+params,{signal:AbortSignal.timeout(12000)});
  if(!response.ok)throw Error('資料供應商暫時無法回應。');
  const payload=await response.json();
  if(payload.status!==200 || !Array.isArray(payload.data))throw Error('資料供應商暫時無法回應。');
  return payload.data.filter(r=>r.stock_id===symbol && /^\d{4}-\d\d-\d\d/.test(r.date))
    .sort((a,b)=>b.date.localeCompare(a.date));
}

async function marketCap(stock) {
  const id='TWS:'+stock.symbol+':STOCK';
  const response=await fetch('https://ws.api.cnyes.com/ws/api/v1/quote/quotes/'+id+'?column=ALL',{signal:AbortSignal.timeout(6000)});
  if(!response.ok)throw Error();
  const row=(await response.json()).data?.find(row=>row[0]===id);
  if(!(row?.[700005]>0 && row[200007]>0))return [];
  return [['市值',row[700005]/1e8,' 億 TWD',new Date(row[200007]*1000).toISOString().slice(0,10),'鉅亨網']];
}

async function fundamentals(stock) {
  const symbol=stock.symbol,day=snapshot[stock.venue].directory.date;
  const metrics=[['名稱',stock.name,'',day,'ISIN'],['市場／類別',stock.exchange+' · '+stock.category,'',day,'ISIN'],['產業／分類',stock.industry || stock.category,'',day,'ISIN']];
  const requests=stock.category==='ETF'?[
    dataset('TaiwanStockPrice',symbol,45).then(([r])=>r?[['收盤價',r.close,' '+closeCurrency(stock),r.date],['成交量',r.Trading_Volume,' 受益權單位',r.date]]:[]),
    dataset('TaiwanStockDividendResult',symbol,730).then(rows=>{
      const r=rows.find(row=>row.stock_or_cache_dividend==='息');
      return r?[['最近每單位除息金額',r.stock_and_cache_dividend,' '+closeCurrency(stock),r.date]]:[];
    })
  ]:[
    dataset('TaiwanStockPER',symbol,90).then(([r])=>r?[['本益比',r.PER,' 倍',r.date],['股價淨值比',r.PBR,' 倍',r.date],['殖利率',r.dividend_yield,' %',r.date]]:[]),
    dataset('TaiwanStockFinancialStatements',symbol,550).then(rows=>{
      const eps=rows.find(r=>r.type==='EPS');
      return eps?[['基本每股盈餘',eps.value,' 元',eps.date]]:[];
    }),
    marketCap(stock)
  ];
  const results=await Promise.allSettled(requests);
  for(const result of results)if(result.status==='fulfilled')metrics.push(...result.value.filter(m=>Number.isFinite(m[1])));
  const partial=results.some(r=>r.status==='rejected');
  return {status:partial?'partial':'success',data:{metrics},asOf:day,source:'證券主檔與公開市場資料'};
}

export async function loadResearch(section,stock) {
  if(section==='fundamentals')return fundamentals(stock);
  const seen=new Set(),data=[];
  // FinMind accepts a single UTC date per news request.
  for(let daysAgo=0;daysAgo<7 && data.length<4;daysAgo++){
   let rows;
   try {rows=await dataset('TaiwanStockNews',stock.symbol,daysAgo);}
   catch(error){if(data.length)break;throw error;}
   for(const r of rows){
    if(!r.title || !/^https:\/\//i.test(r.link) || seen.has(r.link) || /cmoney\.tw\/forum\//i.test(r.link))continue;
    const date=r.date.length===10?r.date:r.date.replace(' ','T')+'Z';
    if(!Number.isFinite(Date.parse(date)))continue;
    seen.add(r.link);
    data.push({title:r.title,url:r.link,source:r.source,publishedAt:date});
    if(data.length===10)break;
   }
  }
  return {status:data.length?'success':'empty',data,source:'FinMind 個股新聞',asOf:new Date().toISOString(),message:data.length?'':'最近 7 天，來源尚無此代號的新聞報導。'};
}
