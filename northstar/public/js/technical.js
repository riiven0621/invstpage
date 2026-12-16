const cache=new Map();
const inFlight=new Map();
const mountedCharts=new WeakMap();
const number=new Intl.NumberFormat('zh-TW',{maximumFractionDigits:2});
const validBar = ({open,high,low,close}) => [open,high,low,close].every(n=>Number.isFinite(n)&&n>0)
  && high>=Math.max(open,close) && low<=Math.min(open,close);

export function futuresDailyBars(rows) {
  const nearMonth=new Map();
  const night=new Map();
  for(const row of rows) {
    const {date,contract_date:contract,open,max:high,min:low,close}=row;
    const bar={date,contract,open,high,low,close};
    if(row.futures_id!=='TX' || !/^\d{4}-\d\d-\d\d$/.test(date)
      || !/^\d{6}$/.test(contract) || contract<date.slice(0,7).replace('-','') || !validBar(bar))continue;
    if(row.trading_session==='after_market')night.set(date+contract,bar);
    if(row.trading_session==='position' && (!nearMonth.has(date) || contract<nearMonth.get(date).contract))nearMonth.set(date,bar);
  }
  return [...nearMonth.values()].map(day=>{
    const earlier=night.get(day.date+day.contract);
    return earlier ? {...day,open:earlier.open,high:Math.max(day.high,earlier.high),low:Math.min(day.low,earlier.low)} : day;
  });
}

async function fetchHistory(symbol,saved,fetchData) {
  const futures=symbol==='TX';
  const start=futures ? new Date(Date.now()-260*86400000).toISOString().slice(0,10)
    : saved?.rows.at(-1).date ?? '1994-10-01';
  const params=new URLSearchParams({dataset:futures?'TaiwanFuturesDaily':'TaiwanStockPrice',data_id:symbol,start_date:start});
  const response=await fetchData('https://api.finmindtrade.com/api/v4/data?'+params,{signal:AbortSignal.timeout(20000)});
  if(!response.ok)throw Error();
  const payload=await response.json();
  if(payload.status!==200 || !Array.isArray(payload.data))throw Error();
  const byDay=new Map(futures ? [] : saved?.rows.map(bar=>[bar.date,bar]));
  if(futures)for(const bar of futuresDailyBars(payload.data))byDay.set(bar.date,bar);
  else for(const row of payload.data) {
    const {date,open,max:high,min:low,close}=row;
    if(row.stock_id!==symbol || !/^\d{4}-\d\d-\d\d$/.test(date))continue;
    if(!validBar({open,high,low,close}))continue;
    byDay.set(date,{date,open,high,low,close});
  }
  const rows=[...byDay.values()].sort((a,b)=>a.date.localeCompare(b.date));
  if(rows.length) {
    cache.delete(symbol);
    cache.set(symbol,{rows,time:Date.now()});
    if (cache.size>20) cache.delete(cache.keys().next().value);
  }
  return rows;
}

export function loadPriceHistory(symbol,fetchData=fetch) {
  const saved=cache.get(symbol);
  if (saved && Date.now()-saved.time<900000) return Promise.resolve(saved.rows);
  if (!inFlight.has(symbol)) {
    inFlight.set(symbol,fetchHistory(symbol,saved,fetchData).catch(error=>{
      if (saved) return saved.rows;
      throw error;
    }).finally(()=>inFlight.delete(symbol)));
  }
  return inFlight.get(symbol);
}

function plot(rows,width,height) {
  const left=50,right=width-5,top=10,bottom=height-20;
  const step=(right-left)/rows.length,barWidth=Math.max(1,step*.65);
  let min=Math.min(...rows.map(bar=>bar.low)),max=Math.max(...rows.map(bar=>bar.high));
  if(min===max){min-=1;max+=1;}
  const y=price=>bottom-(price-min)/(max-min)*(bottom-top);
  let shapes='';
  for(const value of [min,(min+max)/2,max]) {
    shapes+=`<line x1="${left}" y1="${y(value)}" x2="${right}" y2="${y(value)}" stroke="#e0e0e0"/><text x="1" y="${y(value)+4}">${number.format(value)}</text>`;
  }
  rows.forEach((bar,index)=>{
    const x=left+step*(index+.5);
    const direction=bar.close>bar.open?'rise':bar.close<bar.open?'fall':'flat';
    const caption=direction==='rise'?'上漲':direction==='fall'?'下跌':'平盤';
    shapes+=`<g class="candle ${direction}"><line x1="${x}" y1="${y(bar.high)}" x2="${x}" y2="${y(bar.low)}"/>
      <rect x="${x-barWidth/2}" y="${Math.min(y(bar.open),y(bar.close))}" width="${barWidth}" height="${Math.max(1,Math.abs(y(bar.open)-y(bar.close)))}"><title>${bar.date} · ${caption} · 開 ${bar.open} 高 ${bar.high} 低 ${bar.low} 收 ${bar.close}</title></rect></g>`;
  });
  return `<svg role="img" aria-label="日 K 線，紅色為上漲，綠色為下跌" viewBox="0 0 ${width} ${height}">${shapes}<text x="${left}" y="${height-2}">${rows[0].date}</text><text text-anchor="end" x="${right}" y="${height-2}">${rows.at(-1).date}</text></svg>`;
}

export async function mountTechnical(el,symbol) {
  if(el.getAttribute('aria-busy')==='true')return;
  el.setAttribute('aria-busy','true');
  let rows;
  try {rows=await loadPriceHistory(symbol);} catch {} finally {el.removeAttribute('aria-busy');}
  if(!el.isConnected)return;
  const update=mountedCharts.get(el);
  if(update) {
    if(rows?.length)update(rows);
    return;
  }
  if(!rows?.length){
    el.textContent=rows?'此標的尚無可用日線。':'無法讀取 FinMind 日線，可能暫時限流或離線。';
    const retry=document.createElement('button');
    retry.className='text-btn';retry.textContent='重試';
    retry.onclick=()=>{el.textContent='日線載入中…';mountTechnical(el,symbol);};
    el.append(retry);return;
  }
  let end=rows.length;
  el.innerHTML=`<label>顯示期間 <select><option value="30">30 個交易日</option><option selected value="60">60 個交易日</option><option value="120">120 個交易日</option>${symbol==='TX'?'':'<option value="250">250 個交易日</option>'}</select></label><div class="technical-plots"></div>`;
  const select=el.querySelector('select'),plots=el.lastElementChild;
  const nav=document.createElement('div');
  nav.className='chart-navigation';
  nav.innerHTML='<button type="button" class="text-btn" data-oldest>最早紀錄</button><label for="chart-offset">歷史位置</label><input id="chart-offset" type="range" step="1"><button type="button" class="text-btn" data-latest>回到最新</button>';
  el.append(nav);
  const slider=nav.querySelector('input'),oldest=nav.querySelector('[data-oldest]'),latest=nav.querySelector('[data-latest]');
  const range=document.createElement('small');
  el.append(range);
  const windowSize=()=>Math.min(Number(select.value),rows.length);
  function draw(){
    const count=windowSize();
    end=Math.max(count,Math.min(rows.length,end));
    const series=rows.slice(end-count,end),last=series.at(-1),width=Math.max(230,Math.round(el.clientWidth));
    slider.min=count;slider.max=rows.length;slider.value=end;
    slider.setAttribute('aria-valuetext',series[0].date+' 至 '+last.date);
    oldest.disabled=end===count;
    latest.disabled=end===rows.length;
    range.textContent='可查期間 '+rows[0].date+' 至 '+rows.at(-1).date;
    const seriesLabel=symbol==='TX'?'台指期近月連續 · 日夜盤合計':'FinMind 日線';
    plots.innerHTML=`<p>${seriesLabel} · ${last.date}　開 ${last.open}　高 ${last.high}　低 ${last.low}　收 ${last.close}</p><div class="chart-heading"><h3>日 K 線</h3><span class="chart-legend"><span class="chart-key rise">收高於開</span><span class="chart-key fall">收低於開</span></span></div>${plot(series,width,195)}`;
  }
  draw();
  select.onchange=draw;
  mountedCharts.set(el,next=>{
    if(rows===next)return;
    const atLatest=end===rows.length;
    const lastDay=rows[end-1]?.date;
    rows=next;
    const previousEnd=rows.findIndex(row=>row.date===lastDay);
    end=atLatest || previousEnd<0 ? rows.length : previousEnd+1;
    draw();
  });
  slider.oninput=()=>{end=Number(slider.value);draw();};
  oldest.onclick=()=>{end=windowSize();draw();};
  latest.onclick=()=>{end=rows.length;draw();};
  let drag;
  plots.onpointerdown=event=>{
    if(event.button!==0 || !event.target.closest('svg'))return;
    const width=event.target.closest('svg').getBoundingClientRect().width;
    drag={id:event.pointerId,x:event.clientX,end,step:(width-55)/windowSize()};
    plots.setPointerCapture(event.pointerId);plots.classList.add('is-dragging');
  };
  plots.onpointermove=event=>{
    if(!drag || drag.id!==event.pointerId)return;
    const next=Math.max(windowSize(),Math.min(rows.length,drag.end-Math.round((event.clientX-drag.x)/drag.step)));
    if(next!==end){end=next;draw();}
  };
  plots.onlostpointercapture=()=>{drag=null;plots.classList.remove('is-dragging');};
  const resize=new ResizeObserver(()=>{if(el.isConnected)draw();else resize.disconnect();});
  resize.observe(el);
}
