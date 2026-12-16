import {closeCurrency} from './catalog.js';
import {marketApiUrl} from './api.js';

async function json(url) {
  const response=await fetch(url,{cache:'no-store',signal:AbortSignal.timeout(6500)});
  if(!response.ok) throw Error('行情服務未回應');
  return response.json();
}

async function cnyesQuote(symbol) {
  const id='TWS:'+symbol+':STOCK';
  const payload=await json('https://ws.api.cnyes.com/ws/api/v1/quote/quotes/'+id+'?_='+Date.now());
  const row=payload.data?.find(row=>row[0]===id);
  if(!(row?.[6]>0 && row[200007]>0))throw Error('缺少成交資料');
  return {price:Number(row[6]),previousClose:Number(row[21])>0?Number(row[21]):null,
    asOf:new Date(row[200007]*1000).toISOString(),source:'鉅亨網',url:'https://www.cnyes.com/twstock/'+symbol};
}
const referenceCache=new Map();

export async function loadQuote(stock) {
  let quote;
  try {
    const url=marketApiUrl('quote');
    url.searchParams.set('symbol',stock.symbol);
    quote=await json(url);
  } catch {}
  if(!quote)quote=await cnyesQuote(stock.symbol);
  else if(!(quote.previousClose>0)){
    const day=quote.asOf.slice(0,10),saved=referenceCache.get(stock.symbol);
    if(saved?.day===day)quote.previousClose=saved.price;
    else try{
      const other=await cnyesQuote(stock.symbol);
      if(other.asOf.startsWith(day) && other.previousClose>0){
        quote.previousClose=other.previousClose;
        referenceCache.set(stock.symbol,{day,price:other.previousClose});
      }
    }catch{ /* Keep the observed trade if the reference price is unavailable. */ }
  }
  const status=Date.now()-Date.parse(quote.asOf)>120000?'lastTrade':'recentTrade';
  return {...quote,status,data:{price:quote.price,previousClose:quote.previousClose,currency:closeCurrency(stock)},loadedAt:new Date().toISOString()};
}
