import {findInstrument} from './public/js/services/catalog.js';

export async function exchangeQuote(symbol) {
  const stock=findInstrument(symbol);
  if(!stock) throw Error('未知標的');
  const channel=(stock.venue==='TWSE'?'tse_':'otc_')+symbol+'.tw';
  const url='https://mis.twse.com.tw/stock/api/getStockInfo.jsp?json=1&delay=0&ex_ch='+channel+'&_='+Date.now();
  const response=await fetch(url,{signal:AbortSignal.timeout(4500)});
  if(!response.ok) throw Error('行情來源無法連線');
  const payload=await response.json();
  const row=payload.msgArray?.find(row=>row.c===symbol);
  const tick=row?.z>0?row:row?.trade;
  if(!(tick?.z>0 && /^\d{8}$/.test(row.d) && /^\d\d:\d\d:\d\d$/.test(tick.t))) throw Error('缺少成交資料');
  const day=row.d.replace(/^(....)(..)(..)$/,'$1-$2-$3');
  return {price:Number(tick.z),previousClose:Number(row.y)>0?Number(row.y):null,asOf:new Date(day+'T'+tick.t+'+08:00').toISOString(),source:'證交所基本市況報導',url:'https://mis.twse.com.tw/stock/fibest.jsp?stock='+symbol};
}
