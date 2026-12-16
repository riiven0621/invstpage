import { action, dateTime, esc, flashPrice, number } from './ui.js';
import { marketApiUrl } from './services/api.js';

const source = 'https://mis.taifex.com.tw/futures/';
const signed = new Intl.NumberFormat('zh-TW', {signDisplay:'exceptZero', maximumFractionDigits:2});
const clock = new Intl.DateTimeFormat('zh-TW', {timeZone:'Asia/Taipei', hour:'2-digit', minute:'2-digit',hourCycle:'h23'});
const cacheKey = 'northstar.futures.tx.intraday.v1';
const sessions = {day:{label:'日盤'}, night:{label:'夜盤'}};
let inFlight, chartObserver;

async function fetchFutures() {
  const url = marketApiUrl('futures');
  const signal = AbortSignal.timeout(65000);
  for (let attempt = 0; ; attempt++) {
    let response;
    try {
      response = await fetch(url, {signal});
    } catch (error) {
      if (attempt || signal.aborted || !(error instanceof TypeError)) throw error;
    }
    if (response?.ok) {
      const data = await response.json();
      if (!data?.sessions?.length) throw new Error('期交所尚未回傳分時資料');
      return data;
    }
    if (attempt || (response && ![502,503,504].includes(response.status))) {
      throw new Error(response ? '行情服務回應 HTTP '+response.status : '瀏覽器無法連線到行情服務');
    }
    await new Promise(resolve=>setTimeout(resolve,2000));
  }
}

function plot(canvas, series) {
  const width = canvas.clientWidth, height = canvas.clientHeight;
  if (!width || !height) return;
  const ratio = window.devicePixelRatio || 1;
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  const ctx = canvas.getContext('2d');
  ctx.scale(ratio, ratio);
  const left = 53, right = width - 5, top = 13, bottom = height - 26;
  const values = series.flatMap(session=>[
    ...session.points.map(([,price])=>price), ...(session.reference?[session.reference]:[])
  ]);
  const low = Math.min(...values), high = Math.max(...values);
  const padding = Math.max(10, (high - low) * .12);
  const start = Math.min(...series.map(s=>s.start)), end = Math.max(...series.map(s=>s.end));
  const x = time => left + (time - start) * (right - left) / (end - start);
  const y = price => bottom - (price - low + padding) / (high - low + 2 * padding) * (bottom - top);
  ctx.font = '11px system-ui';
  ctx.fillStyle = '#5f5f5f';
  for (let i = 0; i < 4; i++) {
    const line = top + (bottom - top) * i / 3;
    const value = high + padding - (high - low + 2 * padding) * i / 3;
    ctx.fillText(number(Math.round(value)), 0, line + 4);
    ctx.strokeStyle = '#e8e8e8';
    ctx.beginPath();
    ctx.moveTo(left,line);
    ctx.lineTo(right,line);
    ctx.stroke();
  }
  const styles=getComputedStyle(canvas);
  const up=styles.getPropertyValue('--rise').trim(), down=styles.getPropertyValue('--fall').trim();
  for (const session of series) {
    const {points,type,reference} = session;
    const trace = () => {
      ctx.beginPath();
      points.forEach(([time,price],i) => i ? ctx.lineTo(x(time),y(price)) : ctx.moveTo(x(time),y(price)));
    };
    const endY=reference?y(reference):bottom;
    if(reference) {
      ctx.beginPath();
      ctx.moveTo(x(session.start),endY);
      ctx.lineTo(x(session.end),endY);
      ctx.setLineDash([2,4]);
      ctx.strokeStyle='#a7b1bf';
      ctx.lineWidth=1;
      ctx.stroke();
    }
    ctx.setLineDash(type==='night'?[5,3]:[]);
    ctx.lineWidth = 2;
    ctx.lineJoin = 'round';
    const bands=reference?[[top,endY,up],[endY,bottom,down]]:[[top,bottom,'#586579']];
    for(const [upper,lower,color] of bands) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(left-2,upper,right-left+4,lower-upper);
      ctx.clip();
      trace();
      ctx.strokeStyle=color;
      ctx.stroke();
      ctx.lineTo(x(points.at(-1)[0]),endY);
      ctx.lineTo(x(points[0][0]),endY);
      ctx.fillStyle=color+'14';
      ctx.fill();
      ctx.restore();
    }
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.arc(x(points.at(-1)[0]),y(points.at(-1)[1]),3,0,2*Math.PI);
    const last=points.at(-1)[1];
    ctx.fillStyle = !reference || last===reference?'#586579':last>reference?up:down;
    ctx.fill();
  }
  ctx.fillStyle = '#5f5f5f';
  ctx.fillText(clock.format(start),left,height-6);
  const mid = series.find(s=>s.start>start)?.start;
  if (mid && x(mid)>left+39 && x(mid)<right-39) {
    ctx.textAlign = 'center';
    ctx.fillText(clock.format(mid),x(mid),height-6);
  }
  ctx.textAlign = 'right';
  ctx.fillText(clock.format(end),right,height-6);
}

export async function loadFutures(panel) {
  if (panel.getAttribute('aria-busy') === 'true') return;
  panel.setAttribute('aria-busy','true');
  let data, errorMessage, cached = false;
  if (!panel.querySelector('canvas')) {
    panel.innerHTML = '<p class="futures-feedback" role="status">正在連線至行情服務…</p>';
  }
  try {
    inFlight ??= fetchFutures().finally(()=>{inFlight=undefined;});
    data = await inFlight;
    try {localStorage.setItem(cacheKey,JSON.stringify(data));} catch {}
  } catch (error) {
    cached = true;
    errorMessage = error.name === 'TimeoutError' ? '行情服務連線逾時' : error.message;
    console.warn('台指期分時更新失敗', error);
    try {data = JSON.parse(localStorage.getItem(cacheKey));} catch {}
  } finally {
    panel.removeAttribute('aria-busy');
  }
  if (!panel.isConnected) return;
  if (!data?.sessions?.length) {
    panel.innerHTML = '<p class="futures-feedback">'+esc(errorMessage || '目前無法取得日夜盤分時')+'。<a href="'+source+'" target="_blank" rel="noopener noreferrer">查看期交所即時行情</a></p>' + action('retry-futures','重試','text-btn');
    return;
  }
  const {price, reference, time, contract, type} = data;
  const previous = panel.dataset.contract === contract && time >= Number(panel.dataset.quoteTime) && !cached
    ? Number(panel.dataset.price) : NaN;
  const signature = JSON.stringify([time,price,reference,contract,cached,data.sessions.map(session=>[session.type,session.points.length])]);
  if (panel.dataset.signature === signature && panel.querySelector('canvas')) return;
  Object.assign(panel.dataset,{signature,price,quoteTime:time,contract});
  const asOf = dateTime(new Date(time).toISOString());
  const change = reference ? price-reference : null;
  const trend = change > 0 ? 'rise' : change < 0 ? 'fall' : '';
  const range = Object.entries(sessions).map(([name,session])=>{
    const hasData = data.sessions.some(item=>item.type===name);
    return `<span class="futures-session ${name}">${session.label}${hasData?'':' · 暫無分時'}</span>`;
  }).join('');
  panel.innerHTML = `<div class="futures-reading"><strong>${number(price)}</strong><span class="futures-change ${trend}">${change==null?'漲跌幅未公布':signed.format(change)+' 點 · '+signed.format(100*change/reference)+'%'}</span></div>
    <div data-futures-line ${panel.closest('.futures-card').querySelector('[data-futures-technical]').hidden?'':'hidden'}>
    <canvas class="futures-chart" role="img" aria-label="台指期日夜盤分時走勢，${esc(asOf)}，${number(price)} 點"></canvas>
    <div class="futures-meta"><span class="futures-legend">${range}<span class="chart-key rise">高於參考價</span><span class="chart-key fall">低於參考價</span></span><a href="${source}" target="_blank" rel="noopener noreferrer">期交所行情</a></div></div>
    <p class="futures-asof">${esc(contract)} 近月 · ${sessions[type].label} ${esc(asOf)}${cached?' · 上次可用資料':''}</p>`;
  const canvas = panel.querySelector('canvas');
  chartObserver?.disconnect();
  chartObserver = new ResizeObserver(()=>plot(canvas,data.sessions));
  chartObserver.observe(canvas);
  flashPrice(panel.querySelector('.futures-reading strong'),previous,price);
}
