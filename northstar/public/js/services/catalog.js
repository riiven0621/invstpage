import snapshot from '../../data/exchange.js';
export { snapshot };

const norm=value=>value.normalize('NFKC').toUpperCase().replaceAll('臺','台').replace(/\s+/g,'');
const instruments=Object.values(snapshot).flatMap(m=>m.directory.records).map(([symbol,name,venue,category,industry])=>({
  symbol,name,venue,category,industry,market:'TW',quantityStep:1,
  exchange:venue==='TWSE'?'上市':'上櫃',searchKey:norm(symbol+name)
}));
export const catalog=instruments.sort((a,b)=>a.symbol.localeCompare(b.symbol,'en'));
const bySymbol=new Map(catalog.map(stock=>[stock.symbol,stock]));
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
