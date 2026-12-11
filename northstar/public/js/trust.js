import {snapshot} from './services/catalog.js';
import {dateTime,esc} from './ui.js';

const cache=new Map();
const fmt=new Intl.NumberFormat('zh-TW');
async function fetchTrust(symbol,venue){
  const end=snapshot[venue].history[0].date;
  const from=new Date(end+'T00:00:00Z');
  from.setUTCFullYear(from.getUTCFullYear()-1);
  const params=new URLSearchParams({dataset:'TaiwanStockInstitutionalInvestorsBuySell',data_id:symbol,start_date:from.toISOString().slice(0,10),end_date:end});
  const r=await fetch('https://api.finmindtrade.com/api/v4/data?'+params,{signal:AbortSignal.timeout(12000)});
  if(!r.ok)throw Error();
  const payload=await r.json();
  if(payload.status!==200||!Array.isArray(payload.data))throw Error();
  const dates=new Map();
  for(const row of payload.data){
    if(row.name==='Investment_Trust' && row.stock_id===symbol && /^\d{4}-\d\d-\d\d$/.test(row.date) && [row.buy,row.sell].every(n=>Number.isSafeInteger(n)&&n>=0))
      dates.set(row.date,row);
  }
  for(const day of snapshot[venue].history){
    const pair=day.shares?.[symbol]?.[1];
    if(pair)dates.set(day.date,{date:day.date,buy:pair[0],sell:pair[1]});
  }
  const rows=[...dates.values()].sort((a,b)=>b.date.localeCompare(a.date));
  if(rows.length)cache.set(symbol,rows);
  return rows;
}
export async function mountTrust(el){
  const {symbol,venue}=el.dataset;
  try{
    const rows=cache.get(symbol)||await fetchTrust(symbol,venue);
    if(!el.isConnected)return;
    if(!rows.length){el.textContent='來源尚未提供此標的的投信明細。';return;}
    const active=rows.filter(r=>r.buy||r.sell);
    const caption='FinMind 與交易所日報 · '+dateTime(rows.at(-1).date)+' 至 '+dateTime(rows[0].date)+' · 有紀錄 '+rows.length+' 日';
    el.innerHTML='<small>'+esc(caption)+'</small>'+(active.length?
      '<p>最近有投信買賣的交易日（股）</p><table class="flow-table"><thead><tr><th>交易日</th><th>買進</th><th>賣出</th><th>買賣超</th></tr></thead><tbody>'+active.slice(0,10).map(r=>'<tr><th>'+dateTime(r.date)+'</th><td>'+fmt.format(r.buy)+'</td><td>'+fmt.format(r.sell)+'</td><td>'+fmt.format(r.buy-r.sell)+'</td></tr>').join('')+'</tbody></table>':'<p>以上有紀錄的交易日，投信買進與賣出均為 0 股。</p>');
  }catch{
    if(!el.isConnected)return;
    el.innerHTML='投信歷史資料暫時無法讀取。<button class="text-btn" type="button">重試</button>';
    el.querySelector('button').onclick=()=>{el.textContent='讀取中…';mountTrust(el);};
  }
}
