import { searchInstruments } from './services/catalog.js';

export const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const paths = {
  home:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  bookmark:'M6 4h12v17l-6-4-6 4z',
  wallet:'M3 7h17v13H3z M3 7V5l14-3v5 M15 11h6v5h-6z',
  settings:'M4 6h8m4 0h4M4 12h2m4 0h10M4 18h10m4 0h2 M12 3v6M7 9v6m9 0v6',
  search:'m16 16 5 5 M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0z',
  layers:'m3 8 9-5 9 5-9 5z M3 12l9 5 9-5M3 16l9 5 9-5',
  file:'M5 3h10l4 4v14H5z M14 3v5h5 M8 12h8M8 16h6',
  clock:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z M12 6v6l4 2',
  shield:'M12 3 4 6v6c0 5 5 8 8 10 3-2 8-5 8-10V6z M8 12l3 3 5-6',
  menu:'M3 6h18M3 12h18M3 18h18', close:'m5 5 14 14M19 5 5 19',
  plus:'M12 4v16M4 12h16', check:'m4 12 5 5L20 6', out:'M10 4H4v16h6m-1-8h12m-5-5 5 5-5 5',
  info:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z M12 11v6M12 7v1',
  edit:'m4 16 11-11 4 4L8 20l-5 1z M13 7l4 4', trash:'M3 6h18M6 6l1 15h10l1-15M9 6V3h6v3',
  archive:'M3 4h18v5H3z M5 9v12h14V9 M9 13h6', user:'M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0z M4 21a8 8 0 0 1 16 0',
  external:'M13 4h7v7m0-7-10 10M9 5H4v15h15v-5', globe:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z M3 12h18 M12 3q-9 9 0 18 9-9 0-18z'
};
export const icon = (key,size=20) => '<svg aria-hidden="true" width="'+size+'" height="'+size+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="'+paths[key]+'"/></svg>';
export const brand = '<span class="brand"><img src="./assets/star.svg" width="38" height="38" alt="">Trackin</span>';
export const number = value => new Intl.NumberFormat('zh-TW',{maximumFractionDigits:2}).format(value);
export function flashPrice(element, previous, current) {
  if (!element || !Number.isFinite(previous) || previous === current
    || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const rising = current > previous;
  const styles = getComputedStyle(element);
  const highlight = styles.getPropertyValue(rising?'--rise-bg':'--fall-bg').trim();
  const color = styles.getPropertyValue(rising?'--rise':'--fall').trim();
  element.animate([
    {backgroundColor:highlight,color,transform:`translateY(${rising?4:-4}px) scale(.98)`},
    {backgroundColor:highlight,color,transform:'translateY(0) scale(1.025)',offset:.19},
    {backgroundColor:'transparent',color:styles.color,transform:'none'}
  ],{duration:850,easing:'ease-out'});
}
export function dateTime(value,zone='Asia/Taipei') {
  if (!value) return '目前無資料';
  if (value.length === 10) return value.replaceAll('-','/');
  return new Intl.DateTimeFormat('zh-TW',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(value));
}
export const safeURL = raw => {
  try { const url = new URL(raw); return url.protocol === 'https:' ? url.href : ''; } catch {return '';}
};
export const chip = (text,tone='') => '<span class="chip '+tone+'">'+esc(text)+'</span>';
export const action = (act,label,style='btn',ico='',attrs='') => '<button type="button" class="'+style+'" data-action="'+act+'" '+attrs+'>'+(ico ? icon(ico,17):'')+esc(label)+'</button>';
export const stockLink = stock => '<a class="stock-link" href="#/stock/'+esc(stock.symbol)+'"><span class="stock-code">'+esc(stock.symbol)+'</span><strong>'+esc(stock.name)+'</strong></a>';
export const empty = (ico,title,detail,cta='') => '<div class="empty"><span class="empty-icon">'+icon(ico,24)+'</span><h3>'+esc(title)+'</h3><p>'+esc(detail)+'</p>'+cta+'</div>';
export function picker(label, id, placeholder, initial='') {
  return '<div class="picker"><label for="'+id+'">'+esc(label)+'</label><div class="searchbox">'+icon('search')+
    '<input type="search" id="'+id+'" autocomplete="off" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="'+id+'-list" placeholder="'+esc(placeholder)+'" value="'+esc(initial)+'"></div><div id="'+id+'-list" role="listbox" aria-label="相符標的" class="results" hidden></div></div>';
}
export function wirePicker(input, onChoose) {
  const box = document.getElementById(input.getAttribute('aria-controls'));
  let matches=[], selected=-1;
  const close = () => {box.hidden=true;input.setAttribute('aria-expanded','false');input.removeAttribute('aria-activedescendant');};
  function show() {
    selected=-1;
    matches=input.value.trim()?searchInstruments(input.value):[];
    box.innerHTML=matches.length ? matches.map((s,i) => '<div role="option" aria-selected="false" id="'+input.id+'-option-'+i+'" data-index="'+i+'"><b>'+esc(s.symbol)+'</b><span>'+esc(s.name)+'</span><small>'+s.exchange+' · '+esc(s.category)+'</small></div>').join('') : (input.value.trim()?'<p>查無相符標的，請更換代碼或名稱。</p>':'<p>輸入上市或上櫃標的代碼、名稱。</p>');
    box.hidden=false;input.setAttribute('aria-expanded','true'); input.removeAttribute('aria-activedescendant');
  }
  function choose(index) { if(matches[index]) {close();onChoose(matches[index]);} }
  input.addEventListener('focus',show);
  input.addEventListener('click',show);
  input.addEventListener('input',show);
  input.addEventListener('blur',close);
  box.addEventListener('pointerdown',e=>e.preventDefault());
  box.addEventListener('click',e=>{const item=e.target.closest('[data-index]');if(item) choose(Number(item.dataset.index));});
  input.addEventListener('keydown',e=>{
    if(e.isComposing) return;
    if(e.key==='Escape' && !box.hidden) {e.preventDefault();e.stopPropagation();close();return;}
    if(e.key==='Enter' && !box.hidden) {e.preventDefault();choose(selected<0?0:selected);return;}
    if(!['ArrowDown','ArrowUp'].includes(e.key)) return;
    e.preventDefault(); if(box.hidden) show();
    if(!matches.length) return;
    if (selected < 0) selected=e.key==='ArrowDown'?0:matches.length-1;
    else selected=(selected+(e.key==='ArrowDown'?1:-1)+matches.length)%matches.length;
    [...box.children].forEach((el,i)=>el.setAttribute('aria-selected',String(i===selected)));
    const item=box.children[selected];input.setAttribute('aria-activedescendant',item.id);item.scrollIntoView({block:'nearest'});
  });
}
