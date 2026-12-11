const cache=new Map();
const number=new Intl.NumberFormat('zh-TW',{maximumFractionDigits:2});
const colors={up:'#aa3941',down:'#087760',first:'#166293',second:'#a65317'};

const studies={
  kd:{name:'KD 隨機指標（9, 3, 3）',lines:[['k','K'],['d','D']],bounded:true},
  macd:{name:'MACD（12, 26, 9）',lines:[['dif','DIF'],['signal','DEA']]},
  rsi:{name:'RSI 相對強弱指標（14）',lines:[['rsi','RSI']],bounded:true},
  ma:{name:'MA 移動平均線（5、20）',lines:[['ma5','MA5'],['ma20','MA20']]},
  boll:{name:'布林通道（20, 2）',lines:[['upper','上軌'],['ma20','中軌'],['lower','下軌']]},
  roc:{name:'ROC 變動率（12 日，%）',lines:[['roc','ROC']]}
};
const lineColors=[colors.first,colors.second,'#725392'];

export function indicators(rows) {
  let k=50,d=50,fast=rows[0]?.close,slow=fast,signal=0;
  let gain=0,loss=0;
  return rows.map((bar,i)=>{
    fast+=(bar.close-fast)*2/13;
    slow+=(bar.close-slow)*2/27;
    const dif=fast-slow;
    signal+=(dif-signal)*2/10;
    if(i>=8) {
      const period=rows.slice(i-8,i+1);
      const high=Math.max(...period.map(b=>b.high)),low=Math.min(...period.map(b=>b.low));
      const rsv=high===low?50:100*(bar.close-low)/(high-low);
      k=(2*k+rsv)/3;
      d=(2*d+k)/3;
    }
    const change=i?bar.close-rows[i-1].close:0;
    const up=Math.max(change,0),down=Math.max(-change,0);
    if(i<=14){gain+=up/14;loss+=down/14;}
    else {gain=(gain*13+up)/14;loss=(loss*13+down)/14;}
    const rsi=i<14?null:loss===0?(gain===0?50:100):100-100/(1+gain/loss);
    const mean=days=>i+1<days?null:rows.slice(i-days+1,i+1).reduce((sum,b)=>sum+b.close,0)/days;
    const ma5=mean(5),ma20=mean(20);
    const sd=ma20===null?null:Math.sqrt(rows.slice(i-19,i+1).reduce((sum,b)=>sum+(b.close-ma20)**2,0)/20);
    const roc=i<12?null:100*(bar.close/rows[i-12].close-1);
    return {...bar,rsi,ma5,ma20,roc,upper:sd===null?null:ma20+2*sd,lower:sd===null?null:ma20-2*sd,k:i<8?null:k,d:i<8?null:d,dif,signal,osc:dif-signal};
  });
}

async function history(symbol) {
  const saved=cache.get(symbol);
  if(saved && Date.now()-saved.time<900000)return saved.rows;
  const start=new Date(Date.now()-3*365*86400000).toISOString().slice(0,10);
  const params=new URLSearchParams({dataset:'TaiwanStockPrice',data_id:symbol,start_date:start});
  const response=await fetch('https://api.finmindtrade.com/api/v4/data?'+params,{signal:AbortSignal.timeout(12000)});
  if(!response.ok)throw Error();
  const payload=await response.json();
  if(payload.status!==200 || !Array.isArray(payload.data))throw Error();
  const byDay=new Map();
  for(const row of payload.data) {
    const {date,open,max:high,min:low,close}=row;
    if(row.stock_id!==symbol || !/^\d{4}-\d\d-\d\d$/.test(date))continue;
    if(![open,high,low,close].every(n=>Number.isFinite(n)&&n>0) || high<Math.max(open,close) || low>Math.min(open,close))continue;
    byDay.set(date,{date,open,high,low,close});
  }
  const rows=indicators([...byDay.values()].sort((a,b)=>a.date.localeCompare(b.date)));
  if(rows.length)cache.set(symbol,{rows,time:Date.now()});
  return rows;
}

function plot(rows,width,height,kind,label) {
  const left=50,right=width-5,top=10,bottom=height-20;
  const step=(right-left)/rows.length,barWidth=Math.max(1,step*0.65);
  const x=i=>left+step*(i+0.5);
  let min=0,max=100;
  if(kind==='price'){min=Math.min(...rows.map(b=>b.low));max=Math.max(...rows.map(b=>b.high));}
  const study=studies[kind];
  if(study && !study.bounded){
    const values=rows.flatMap(b=>study.lines.map(([key])=>b[key])).filter(Number.isFinite);
    if(kind==='macd')values.push(0,...rows.map(b=>b.osc));
    if(kind==='roc')values.push(0);
    if(!values.length)values.push(0,1);
    min=Math.min(...values);max=Math.max(...values);
  }
  if(min===max){min-=1;max+=1;}
  const y=n=>bottom-(n-min)/(max-min)*(bottom-top);
  const line=(x1,y1,x2,y2,stroke)=>`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${stroke}"/>`;
  const path=(key,color)=>{
    const points=rows.flatMap((b,i)=>b[key]==null?[]:[x(i)+','+y(b[key])]);
    return `<polyline points="${points.join(' ')}" fill="none" stroke="${color}" stroke-width="1.6"/>`;
  };
  let shapes='';
  for(const value of [min,(min+max)/2,max]) {
    shapes+=line(left,y(value),right,y(value),'#d9e1e0')+`<text x="1" y="${y(value)+4}">${number.format(value)}</text>`;
  }
  if(kind==='macd')shapes+=line(left,y(0),right,y(0),'#889a98');
  rows.forEach((b,i)=>{
    const candle=kind==='price';
    if(!candle && kind!=='macd')return;
    const a=candle?b.open:0,z=candle?b.close:b.osc,color=z>=a?colors.up:colors.down;
    if(candle)shapes+=line(x(i),y(b.low),x(i),y(b.high),color);
    shapes+=`<rect x="${x(i)-barWidth/2}" y="${Math.min(y(a),y(z))}" width="${barWidth}" height="${Math.max(1,Math.abs(y(a)-y(z)))}" fill="${color}"><title>${b.date} · ${candle?'開 '+b.open+' 高 '+b.high+' 低 '+b.low+' 收 '+b.close:number.format(b.osc)}</title></rect>`;
  });
  study?.lines.forEach(([key],i)=>{shapes+=path(key,lineColors[i]);});
  return `<svg role="img" aria-label="${label}" viewBox="0 0 ${width} ${height}">${shapes}<text x="${left}" y="${height-2}">${rows[0].date}</text><text text-anchor="end" x="${right}" y="${height-2}">${rows.at(-1).date}</text></svg>`;
}

export async function mountTechnical(el,symbol) {
  let rows;
  try {rows=await history(symbol);} catch {}
  if(!el.isConnected)return;
  if(!rows?.length){
    el.textContent=rows?'此標的尚無可用日線。':'無法讀取 FinMind 日線，可能暫時限流或離線。';
    const retry=document.createElement('button');
    retry.className='text-btn';retry.textContent='重試';
    retry.onclick=()=>{el.textContent='日線載入中…';mountTechnical(el,symbol);};
    el.append(retry);return;
  }
  let end=rows.length;
  el.innerHTML='<label>顯示期間 <select><option value="30">30 個交易日</option><option selected value="60">60 個交易日</option><option value="120">120 個交易日</option></select></label><div class="technical-plots"></div>';
  const select=el.querySelector('select'),plots=el.lastElementChild;
  const label=document.createElement('label');
  label.innerHTML='技術指標 <select aria-label="技術指標">'+Object.entries(studies).map(([key,study])=>`<option value="${key}">${study.name}</option>`).join('')+'</select>';
  plots.before(label);
  const selector=label.querySelector('select');
  const nav=document.createElement('div');
  nav.className='chart-navigation';
  nav.innerHTML='<label for="chart-offset">歷史位置</label><input id="chart-offset" type="range" step="1"><button type="button" class="text-btn">回到最新</button>';
  el.append(nav);
  const slider=nav.querySelector('input'),latest=nav.querySelector('button');
  function draw(){
    const count=Math.min(Number(select.value),rows.length);
    end=Math.max(count,Math.min(rows.length,end));
    const series=rows.slice(end-count,end),last=series.at(-1),width=Math.max(230,Math.round(el.clientWidth));
    slider.min=count;slider.max=rows.length;slider.value=end;
    slider.setAttribute('aria-valuetext',series[0].date+' 至 '+last.date);
    latest.disabled=end===rows.length;
    const val=n=>n==null?'—':number.format(n);
    const kind=selector.value,study=studies[kind];
    const legend=study.lines.map(([key,name],i)=>`<span style="color:${lineColors[i]}">${name} ${val(last[key])}</span>`).join('　');
    const ready=study.lines.some(([key])=>last[key]!=null);
    plots.innerHTML=`<p>FinMind 日線 · ${last.date}　開 ${last.open}　高 ${last.high}　低 ${last.low}　收 ${last.close}</p><h3>日 K 線</h3>${plot(series,width,195,'price','日 K 線，紅漲綠跌')}<h3>${study.name}</h3><small>${legend}${kind==='macd'?'　柱 OSC '+val(last.osc):''}</small>${ready?plot(series,width,140,kind,study.name):'<p>可用交易日不足，尚無指標數值。</p>'}`;
  }
  draw();select.onchange=draw;selector.onchange=draw;
  slider.oninput=()=>{end=Number(slider.value);draw();};
  latest.onclick=()=>{end=rows.length;draw();};
  let drag;
  plots.onpointerdown=event=>{
    if(event.button!==0 || !event.target.closest('svg'))return;
    const width=event.target.closest('svg').getBoundingClientRect().width;
    drag={id:event.pointerId,x:event.clientX,end,step:(width-55)/Math.min(rows.length,Number(select.value))};
    plots.setPointerCapture(event.pointerId);plots.classList.add('is-dragging');
  };
  plots.onpointermove=event=>{
    if(!drag || drag.id!==event.pointerId)return;
    const next=Math.max(Math.min(rows.length,Number(select.value)),Math.min(rows.length,drag.end-Math.round((event.clientX-drag.x)/drag.step)));
    if(next!==end){end=next;draw();}
  };
  plots.onlostpointercapture=()=>{drag=null;plots.classList.remove('is-dragging');};
  const resize=new ResizeObserver(()=>{if(el.isConnected)draw();else resize.disconnect();});
  resize.observe(el);
}
