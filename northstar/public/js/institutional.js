import { flowDates,initFlowDates,historicalFlow } from './services/flow-history.js';
import { snapshot } from './services/catalog.js';
import { exchanges,reportURL } from './services/reports.js';
import { dateTime,esc,icon } from './ui.js';

const labels=['外資及陸資','投信','自營商'];
const format=new Intl.NumberFormat('zh-TW');
function row(label,[buy,sell],total=false) {
  const net=buy-sell, sign=net>0?'+':'';
  return `<tr class="${total?'flow-total':''}"><th scope="row">${label}</th><td data-label="買進">${format.format(buy)}</td><td data-label="賣出">${format.format(sell)}</td><td data-label="買賣超" class="${net<0?'net-sell':net>0?'net-buy':''}">${sign}${format.format(net)}</td></tr>`;
}
export function flowPanel(venue='TWSE',symbol='',selectedDay='',archive=null,state='') {
  const history=snapshot[venue].history;
  const kind=symbol?'shares':'amounts';
  const entry=archive||(selectedDay?{date:selectedDay}:null);
  const resolved=history.find(d=>d.date===selectedDay)||entry||history.find(d=>d[kind])||history[0];
  const groups=symbol?resolved?.shares?.[symbol]:resolved?.amounts;
  const unit=symbol?'股':'新臺幣元';
  const venueSelect=symbol?'':`<label>市場<select name="flow-venue"><option value="TWSE" ${venue==='TWSE'?'selected':''}>上市</option><option value="TPEX" ${venue==='TPEX'?'selected':''}>上櫃</option></select></label>`;
  const days=[...new Set([...history.map(d=>d.date),...flowDates(venue)])].sort().reverse();
  const dates=days.map(d=>`<option value="${d}" ${d===resolved?.date?'selected':''}>${dateTime(d)}</option>`).join('');
  const sum=groups?.reduce(([buy,sell],g)=>[buy+g[0],sell+g[1]],[0,0]);
  const table=groups?`<table class="flow-table" aria-label="${symbol?esc(symbol):venue==='TWSE'?'上市':'上櫃'}三大法人買賣，單位${unit}"><thead><tr><th scope="col">法人別</th><th scope="col">買進</th><th scope="col">賣出</th><th scope="col">買賣超</th></tr></thead><tbody>${groups.map((g,i)=>row(labels[i],g)).join('')}</tbody><tfoot>${row('三大法人合計',sum,true)}</tfoot></table>`:
    `<p class="flow-empty">${state || (resolved?.[kind]?'官方日報未列出這個標的。':'此交易日的官方報表尚無資料。')}</p>`;
  return `<section class="card flow-panel" data-venue="${venue}" data-stock="${esc(symbol)}"><header class="card-head"><h2><span class="iconbox">${icon('layers')}</span>三大法人每日買賣</h2><div class="flow-controls">${venueSelect}<label>交易日<select name="flow-date">${dates}</select></label></div></header>
    <div class="flow-caption">近一年交易日 · ${symbol?'個股買賣股數':'市場買賣金額'} · 單位：${unit}${archive && venue==='TWSE'?' · FinMind 彙整':''}</div>${table}
    <div class="flow-foot"><small>外資及陸資不含外資自營商，自營商包含自行買賣與避險。</small>${resolved?`<a href="${esc(reportURL(venue,kind,resolved.date))}" target="_blank" rel="noopener noreferrer">${exchanges[venue]}原表 ${icon('external',14)}</a>`:''}</div></section>`;
}

function replacePanel(panel,venue,symbol,date,entry,state){
  const template=document.createElement('template');
  template.innerHTML=flowPanel(venue,symbol,date,entry,state);
  const next=template.content.firstElementChild;
  panel.replaceWith(next);return next;
}
export async function wireFlowDates(panel){
  if(flowDates(panel.dataset.venue).length)return;
  try {
    await initFlowDates();
    if(panel.isConnected)replacePanel(panel,panel.dataset.venue,panel.dataset.stock,panel.querySelector('[name=flow-date]').value);
  } catch {
    if(!panel.isConnected)return;
    const retry=document.createElement('button');
    retry.className='text-btn';retry.textContent='重新載入一年交易日';
    retry.onclick=()=>{retry.remove();wireFlowDates(panel);};
    panel.querySelector('.flow-controls').append(retry);
  }
}
export async function updateFlow(panel,venue,date,focusName){
  const symbol=panel.dataset.stock;
  const bundled=!date || snapshot[venue].history.some(d=>d.date===date);
  const next=replacePanel(panel,venue,symbol,date,null,bundled?'':'歷史日報載入中…');
  next.querySelector('[name="'+focusName+'"]')?.focus();
  if(bundled){wireFlowDates(next);return;}
  try{
    const entry=await historicalFlow(venue,date,symbol);
    if(next.isConnected){
      const focused=next.contains(document.activeElement);
      const done=replacePanel(next,venue,symbol,date,entry);
      if(focused)done.querySelector('[name="'+focusName+'"]')?.focus();
    }
  }catch{
    if(!next.isConnected)return;
    const msg=next.querySelector('.flow-empty');
    msg.textContent='歷史日報暫時無法讀取。';
    const retry=document.createElement('button');retry.className='text-btn';retry.textContent='重試';
    retry.onclick=()=>updateFlow(next,venue,date,focusName);msg.append(retry);
  }
}
