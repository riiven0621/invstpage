import { closeCurrency,findInstrument,snapshot } from './catalog.js';
import { exchanges,reportURL } from './reports.js';

export const source = 'Trackin 模擬資料集';
export const snapshotAt = '2026-12-04T05:30:00.000Z';
const periodEnd = '2026-09-30';
const sampleMetrics = {
  '2330':[267100,39.2,26.28,7.6,1.56],'2317':[28970,11.4,18.33,2.1,2.59],
  '2454':[22320,59.1,23.6,5.7,3.48],'2308':[10700,14.2,29.01,4.6,1.62],
  '2881':[12200,7.1,12.75,1.5,3.87],'6488':[2060,19.1,22.51,2.4,2.09],'8069':[3260,8.4,34.05,6.3,1.75]
};
const errors = {
  timeout:'資料請求逾時，請稍後重試。',
  rate:'資料請求次數已達上限，請稍後重試。',
  auth:'資料服務授權失敗，請稍後重試。',
  offline:'目前離線，恢復連線後可重試。'
};
const news = [
  { title:'台積公司公布 2026 年第三季財務報告', day:'2026-10-15', url:'https://pr.tsmc.com/chinese/news/3346' },
  { title:'台積公司公布 2026 年第二季財務報告', day:'2026-07-16', url:'https://pr.tsmc.com/chinese/news/3326' }
].map(item => ({...item,source:'台積公司新聞中心',publishedAt:item.day,precision:'date'}));

export function delayedClose(date, clock) {
  // Allow the exchange to publish today's report, and skip weekends.
  const threshold = new Date(clock - 18 * 3600000 + 8 * 3600000).toISOString().slice(0,10);
  const day = new Date(date + 'T00:00:00Z');
  let sessions = 0;
  while (day.toISOString().slice(0,10) < threshold) {
    day.setUTCDate(day.getUTCDate() + 1);
    if (![0,6].includes(day.getUTCDay()) && ++sessions === 2) return true;
  }
  return false;
}

function normalized(section, stock) {
  const receivedAt = new Date().toISOString();
  if (section === 'quote') {
    const {prices,date}=snapshot[stock.venue].quotes;
    const price=prices[stock.symbol];
    return price==null?null:{price,currency:closeCurrency(stock),source:exchanges[stock.venue],observedAt:date,receivedAt,status:'close'};
  }
  const [cap,eps,pe,pb,yieldPct]=sampleMetrics[stock.symbol]??[];
  if (section === 'fundamentals') return {
    name:stock.name,industry:stock.industry,marketCapitalization:cap??null,
    eps:eps??null,peRatio:pe??null,pbRatio:pb??null,dividendYield:yieldPct??null,periodEnd,source
  };
  if (section === 'news') return stock.symbol === '2330' ? [...news].sort((a,b) => b.publishedAt.localeCompare(a.publishedAt)) : null;
  throw Error('未知的資料區塊。');
}

// Test overrides are per section, per instrument, and consumed once so retry can recover.
export function createMarketService({storage,online,liveQuote,research,scenario = () => null,wait = ms => new Promise(resolve => setTimeout(resolve,ms)),clock = Date.now}) {
  const used = new Set();
  const inFlight = new Map();
  async function fetchBlock(section,symbol) {
    const stock = findInstrument(symbol);
    if (!stock) throw Error('找不到此標的。');
    const id = section + '.' + symbol;
    const key = (section==='financials'?'northstar.research.v2.':research && section!=='quote'?'northstar.research.v1.':'northstar.market.v2.') + id;
    let cached;
    try { cached = JSON.parse(storage.getItem(key)); } catch { /* Cache is optional. */ }
    const fault = used.has(id) ? null : scenario(section,symbol);
    if (fault) used.add(id);
    await wait(({quote:120,financials:200,monthly:200,fundamentals:200,news:280})[section]);
    if (!online() || errors[fault]) {
      const code = !online() ? 'offline' : fault;
      if (cached && code === 'offline') return {...cached,status:'cached',message:errors[code]};
      return {status:'error',code,message:errors[code],lastSuccessAt:cached?.loadedAt ?? cached?.asOf,source};
    }
    if(section!=='quote' && research) {
      if(fault==='empty')return {status:'empty',source:'FinMind'};
      if(!fault && cached?.status==='success' && clock()-Date.parse(cached.loadedAt)<900000)return cached;
      try {
        const latest=await research(section,stock);
        latest.loadedAt=new Date(clock()).toISOString();
        if(fault==='stale')latest.status='stale';
        if(latest.status==='partial' && cached?.status==='success'
          && (section!=='financials' || latest.asOf<=cached.asOf))return {...cached,status:'cached'};
        if(latest.status==='success')try {storage.setItem(key,JSON.stringify(latest));} catch {}
        return latest;
      } catch {
        return cached?{...cached,status:'cached'}:{status:'error',source:'FinMind',message:'資料來源暫時無法連線，請稍後重試。'};
      }
    }
    if(section==='quote' && liveQuote && !fault) {
      const officialDay = snapshot[stock.venue].quotes.date;
      try {
        const latest=await liveQuote(stock);
        const tradeDay = new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Taipei'}).format(new Date(latest.asOf));
        if (tradeDay >= officialDay) {
          if(cached?.data?.price && Date.parse(cached.asOf)>Date.parse(latest.asOf))return {...cached,status:'cached'};
          try {storage.setItem(key,JSON.stringify(latest));} catch {}
          return latest;
        }
      } catch {
        if(cached?.data && Date.parse(cached.asOf)>Date.parse(snapshot[stock.venue].quotes.date+'T13:30:00+08:00'))
          return {...cached,status:'cached'};
      }
    }
    const data = fault === 'empty' ? null : normalized(section,stock);
    const quote=section==='quote';
    const asOf=quote?snapshot[stock.venue].quotes.date:snapshotAt;
    const meta={asOf,source:quote?exchanges[stock.venue]:source};
    if(quote)meta.url=reportURL(stock.venue,'quotes',asOf);
    if (data === null) return {status:'empty',...meta};
    const expired=quote?delayedClose(asOf,clock()):clock()-Date.parse(asOf)>86400000;
    const status = fault==='stale'||expired?'stale':(quote?'close':'success');
    if (section === 'quote') data.status = status;
    const result = {status,data,...meta,loadedAt:new Date(clock()).toISOString()};
    try { storage.setItem(key,JSON.stringify(result)); } catch { /* Render available data even if full. */ }
    return result;
  }
  return {load(section,symbol) {
    const key = section + '.' + symbol;
    if (!inFlight.has(key)) inFlight.set(key,fetchBlock(section,symbol).finally(() => inFlight.delete(key)));
    return inFlight.get(key);
  }};
}
