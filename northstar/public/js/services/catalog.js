import snapshot from '../../data/exchange.js';
export { snapshot };

const norm=value=>value.normalize('NFKC').toUpperCase().replaceAll('臺','台').replace(/\s+/g,'');
const instruments=markets=>Object.values(markets).flatMap(m=>m.directory.records).map(([symbol,name,venue,category,industry])=>({
  symbol,name,venue,category,industry,market:'TW',quantityStep:1,
  exchange:venue==='TWSE'?'上市':'上櫃',searchKey:norm(symbol+name)
})).sort((a,b)=>a.symbol.localeCompare(b.symbol,'en'));
export const catalog=instruments(snapshot);
const bySymbol=new Map(catalog.map(stock=>[stock.symbol,stock]));

export async function refreshSnapshot() {
  const response = await fetch(new URL('../../data/exchange.js', import.meta.url), {
    cache:'no-cache', signal:AbortSignal.timeout(10000)
  });
  if (!response.ok) return false;
  return applySnapshot(await response.text());
}

export function applySnapshot(body) {
  const prefix = 'export default ';
  if (!body.startsWith(prefix)) return false;
  const next = JSON.parse(body.slice(prefix.length).trimEnd().replace(/;$/, ''));
  const updated = Object.keys(snapshot).filter(venue => {
    const market = next[venue], previous = snapshot[venue];
    return market?.quotes?.date >= previous.quotes.date && market.history?.length
      && Array.isArray(market.directory?.records) && JSON.stringify(market) !== JSON.stringify(previous);
  });
  if (!updated.length) return false;
  for (const venue of updated) snapshot[venue] = next[venue];
  catalog.splice(0, catalog.length, ...instruments(snapshot));
  bySymbol.clear();
  for (const stock of catalog) bySymbol.set(stock.symbol, stock);
  return true;
}
export const findInstrument=symbol=>bySymbol.get(symbol);
export function searchInstruments(query) {
  const term=norm(query);
  const matches=catalog.filter(stock=>stock.searchKey.includes(term));
  const exact=matches.find(s=>s.symbol===term||norm(s.name)===term);
  return exact?[exact,...matches.filter(s=>s!==exact)]:matches;
}
export function closeCurrency(stock) {
  if(stock.category==='ETF' && /^[A-Z\d]{5}[KMSCV]$/.test(stock.symbol)) {
    if(/U$/i.test(stock.name))return 'USD';
    if(/R$/i.test(stock.name))return 'CNY';
    return '外幣（幣別待確認）';
  }
  return 'TWD';
}
