import {loadResearch} from './services/research.js';
import {loadQuote} from './services/live.js';
import {mountTechnical} from './technical.js';
import {loadFutures} from './futures.js';
import { createMarketService } from './services/market.js';
import { wireFlowDates,updateFlow } from './institutional.js';
import { findInstrument,refreshSnapshot } from './services/catalog.js';
import { action,esc,flashPrice,icon,picker,wirePicker } from './ui.js';
import { shell,loginPage,homePage,watchPage,stockPage,holdingsPage,holdingsTotalView,settingsPage,marketView,pageName,sourceDescription,privacyDescription } from './pages.js';

const app = document.querySelector('#app'), modal = document.querySelector('#modal');
let personal, startupError, futuresChartMode='line';
const market = createMarketService({storage:localStorage,liveQuote:loadQuote,research:loadResearch,online:()=>navigator.onLine,
  scenario:(section,symbol)=>{const query=new URLSearchParams(location.search);return (!query.has('symbol')||query.get('symbol')===symbol)?query.get('mock-'+section):null;}});
let toastTimer, timezone='Asia/Taipei', returnFocus;
function toast(message) {
  const box=document.querySelector('#toast');
  clearTimeout(toastTimer);box.textContent=message;box.classList.add('visible');
  toastTimer=setTimeout(()=>box.classList.remove('visible'),4200);
}
function readable(error) {
  switch(error?.code) {
    case 'auth/popup-closed-by-user': return '已取消 Google 登入。';
    case 'auth/popup-blocked': return '請允許此網站開啟 Google 登入視窗。';
    case 'auth/unauthorized-domain': return '這個網址尚未加入 Firebase 的授權網域。';
    case 'auth/operation-not-allowed': return 'Firebase 尚未啟用 Google 登入。';
    case 'auth/network-request-failed':
    case 'unavailable': return '目前無法連線到 Firebase，請確認網路後重試。';
    case 'permission-denied': return 'Firebase 拒絕存取工作區，請確認登入狀態後重試。';
  }
  if(error instanceof DOMException || error instanceof SyntaxError) return '無法讀寫瀏覽器資料，請確認儲存空間與權限後重試。';
  return error instanceof Error ? error.message : '操作未完成，請重試。';
}
function navigate(path,replace=false) {
  const hash='#/'+path;
  if(replace) history.replaceState(null,'',location.pathname+location.search+hash);
  else if(location.hash!==hash) {location.hash=hash;return;}
  render(true);
}
function closeDialog() {if(modal.open) modal.close();}
function dialog(heading,body) {
  if(!modal.open) returnFocus=document.activeElement;
  modal.innerHTML=`<div class="modal-head"><h2 id="modal-title">${esc(heading)}</h2><button class="icon-btn" type="button" data-action="close" aria-label="關閉">${icon('close')}</button></div>${body}`;
  if(!modal.open) modal.showModal();
  const first=modal.querySelector('input:not([readonly]),select,.identity,button[data-action="cancel"]');
  first?.focus();
}
modal.addEventListener('close',()=>{if(!modal.open && returnFocus?.isConnected) returnFocus.focus();});
function form(heading,fields,submitLabel,handler,danger=false) {
  dialog(heading,`<form class="fields" id="modal-form">${fields}<p class="form-error" role="alert"></p><div class="modal-actions">${action('cancel','取消')}<button class="btn ${danger?'destructive':'primary'}" type="submit">${esc(submitLabel)}</button></div></form>`);
  const el=document.querySelector('#modal-form');
  el.addEventListener('submit',async e=>{
    e.preventDefault();
    const submit=el.querySelector('[type=submit]'); if(submit.disabled)return;
    submit.disabled=true;
    try {await handler(new FormData(el));} catch(error) {el.querySelector('.form-error').textContent=readable(error);}
    finally {submit.disabled=false;}
  });
}
async function loadSlot(el) {
  if(el.getAttribute('aria-busy')==='true')return;
  if(!el.children.length)el.textContent='資料載入中…';el.setAttribute('aria-busy','true');
  try {
    const result=await market.load(el.dataset.block,el.dataset.symbol);
    if(el.isConnected) {
      const holding=el.dataset.holdingQuantity
        ? {quantity:Number(el.dataset.holdingQuantity),buyPrice:Number(el.dataset.buyPrice)}
        : undefined;
      const html=marketView(el.dataset.block,result,timezone,!!el.dataset.compact,holding);
      if(el.innerHTML!==html)el.innerHTML=html;
      if(el.dataset.block==='quote' && result.data?.price!=null){
        const old=Number(el.dataset.price),price=result.data.price;
        flashPrice(el.querySelector('.quote>b'),old,price);
        el.dataset.price=price;
      }
    }
  } catch {
    el.innerHTML='資料暫時無法載入。 '+action('retry','重試','text-btn');
  } finally {el.removeAttribute('aria-busy');}
}
async function refreshHoldingsTotal() {
  const panel=document.querySelector('[data-holdings-total]');
  if (!panel || panel.getAttribute('aria-busy')==='true') return;
  const holdings=personal.read().accounts.flatMap(account=>account.holdings);
  const symbols=new Set(holdings.filter(holding=>holding.buyPrice>0).map(holding=>holding.symbol));
  panel.setAttribute('aria-busy','true');
  try {
    const quotes=await Promise.all([...symbols].map(async symbol=>[
      symbol,await market.load('quote',symbol).catch(()=>null)
    ]));
    if (!panel.isConnected) return;
    const html=holdingsTotalView(holdings,new Map(quotes));
    if (panel.innerHTML!==html) panel.innerHTML=html;
  } finally {panel.removeAttribute('aria-busy');}
}
function render(focus=false) {
  closeDialog();
  try {
    if(startupError) throw startupError;
    if(!personal?.ready()) {
      app.innerHTML='<main class="boot" role="status">正在載入工作區…</main>';
      return;
    }
    const user=personal.current();
    const [,raw,id]=location.hash.split('/');
    const page=user ? (['home','watch','holdings','stock','settings'].includes(raw)?raw:'home'):'login';
    if(page!==raw || !user && id) history.replaceState(null,'',location.pathname+location.search+'#/'+page);
    document.title=(user?pageName(page):'登入工作區')+' · Trackin';
    if(!user) {app.innerHTML=loginPage();return;}
    const data=personal.read();timezone=data.settings.timezone;
    let view;
    switch(page) {
      case 'watch': view=watchPage(data);break;
      case 'holdings': view=holdingsPage(data,id);break;
      case 'settings': view=settingsPage(data);break;
      case 'stock': {
        const stock=findInstrument(id);
        if(!stock){navigate('home',true);toast('找不到此標的，請重新搜尋。');return;}
        view=stockPage(stock,data);document.title=stock.name+' '+stock.symbol+' · Trackin';break;
      }
      default:view=homePage(data,futuresChartMode);
    }
    app.innerHTML=shell(page,data,view);
    wirePicker(document.querySelector('#global-search'),stock=>navigate('stock/'+stock.symbol));
    document.querySelectorAll('.flow-panel').forEach(wireFlowDates);
    document.querySelectorAll('[data-block]').forEach(loadSlot);
    refreshHoldingsTotal();
    const chart=document.querySelector('[data-technical]');
    if(chart)mountTechnical(chart,id);
    const futures=document.querySelector('[data-futures]');
    if(futures) {
      loadFutures(futures);
      updateFuturesChart();
    }
    if(focus) {document.querySelector('#main').focus({preventScroll:true});window.scrollTo(0,0);}
  } catch(error) {app.innerHTML=`<main class="boot"><h1>工作區暫時無法開啟</h1><p>${esc(readable(error))}</p>${action('reload','重試')}</main>`;}
}
function refreshQuotes(selector){
  if(!document.hidden && navigator.onLine)document.querySelectorAll(selector).forEach(loadSlot);
}
setInterval(()=>refreshQuotes('[data-block="quote"]:not([data-compact])'),5000);
setInterval(()=>{
  refreshQuotes('[data-block="quote"][data-compact]');
  if (!document.hidden && navigator.onLine) refreshHoldingsTotal();
},30000);
document.addEventListener('visibilitychange',()=>{
  refreshQuotes('[data-block="quote"]');
  if (!document.hidden && navigator.onLine) refreshHoldingsTotal();
});
let checkingSnapshot = false, marketViewPending = false;
function refreshFutures(){
  const panel=document.querySelector('[data-futures]');
  if(panel && !document.hidden && navigator.onLine) {
    loadFutures(panel);
    if(futuresChartMode==='candle')updateFuturesChart();
  }
}
function updateFuturesChart(){
  const technical=document.querySelector('[data-futures-technical]');
  if(!technical)return;
  document.querySelectorAll('[data-action="futures-mode"]').forEach(button=>{
    button.setAttribute('aria-pressed',String(button.dataset.mode===futuresChartMode));
  });
  technical.hidden=futuresChartMode==='line';
  const line=document.querySelector('[data-futures-line]');
  if(line)line.hidden=!technical.hidden;
  if(!technical.hidden)mountTechnical(technical,'TX');
}
setInterval(refreshFutures,30000);
document.addEventListener('visibilitychange',refreshFutures);
async function refreshPublishedMarket(){
  if(checkingSnapshot || document.hidden || !navigator.onLine || !personal?.current())return;
  const technical=document.querySelector('[data-technical]');
  if(technical)mountTechnical(technical,location.hash.split('/')[2]);
  refreshQuotes('[data-block="financials"],[data-block="monthly"],[data-block="fundamentals"],[data-block="news"]');
  checkingSnapshot=true;
  try {
    if(await refreshSnapshot())marketViewPending=true;
    if(marketViewPending && !modal.open && !document.activeElement?.matches('input,select,textarea')) {
      marketViewPending=false;
      render();
    }
  } catch {
    // Keep dated data available through a transient connection failure.
  } finally {
    checkingSnapshot=false;
  }
}
setInterval(refreshPublishedMarket,5*60*1000);
document.addEventListener('visibilitychange',refreshPublishedMarket);
function done(message,route) {
  closeDialog();
  if(route) navigate(route);else render();
  toast(message);
}
function accountForm(id='',nextSymbol='') {
  const account=personal.read().accounts.find(a=>a.id===id);
  form(id?'編輯帳戶':'建立帳戶',`${nextSymbol?'<p>請先建立使用中的帳戶，再加入這筆持倉。</p>':''}<label for="account-name">帳戶名稱</label><input id="account-name" name="name" maxlength="60" required placeholder="例如：我的台股帳戶" value="${esc(account?.name)}">`,id?'儲存變更':'建立帳戶',async values=>{
    const savedId=await personal.saveAccount(id,values.get('name'));
    if(nextSymbol) {toast('已建立帳戶');holdingForm(savedId,nextSymbol,false);}
    else done(id?'已更新帳戶名稱':'已建立帳戶','holdings/'+savedId);
  });
}
function holdingForm(id,symbol,edit) {
  const data=personal.read();
  const accounts=data.accounts.filter(a=>edit?a.id===id:a.status==='active');
  if(!accounts.length) {accountForm('',symbol);return;}
  const holding=edit?accounts[0].holdings.find(h=>h.symbol===symbol):null;
  const stock=findInstrument(symbol);
  let selected=stock;
  const stockField=stock?`<label for="fixed-stock">台股標的</label><input id="fixed-stock" readonly value="${stock.symbol} ${esc(stock.name)}">`:picker('台股標的','holding-stock','搜尋代碼或名稱');
  form(edit?'編輯持倉':'新增持倉',`<label for="account-id">所屬帳戶</label><select id="account-id" name="account">${accounts.map(a=>`<option value="${esc(a.id)}" ${a.id===id?'selected':''}>${esc(a.name)}</option>`).join('')}</select>${stockField}<label for="quantity">持有數量（股）</label><input id="quantity" type="number" inputmode="numeric" required min="1" step="1" max="9007199254740991" name="quantity" value="${esc(holding?.quantity)}" placeholder="請輸入股數"><small>最小單位為 1 股。</small>
  <label for="buy-price">平均買入價格（每股，選填）</label><input id="buy-price" name="buyPrice" type="number" inputmode="decimal" min="0.000001" max="999999999.999999" step="0.000001" value="${esc(holding?.buyPrice)}" aria-describedby="buy-price-help"><small id="buy-price-help">請使用標的的報價幣別。未實現損益未計入手續費、交易稅或股利。</small>`,'儲存持倉',async values=>{
    if(!selected) throw Error('請從搜尋結果選擇台股標的。');
    const enteredPrice = values.get('buyPrice');
    const buyPrice = edit && enteredPrice === String(holding?.buyPrice ?? '') ? undefined : enteredPrice;
    await personal.saveHolding(values.get('account'),selected.symbol,values.get('quantity'),{edit,buyPrice});
    done(edit?'已更新持倉':'已加入持倉','holdings/'+values.get('account'));
  });
  const input=document.querySelector('#holding-stock');
  if(input) {
    input.addEventListener('input',()=>{selected=null;});
    wirePicker(input,s=>{selected=s;input.value=s.symbol+' '+s.name;document.querySelector('#quantity').focus();});
  }
}
function confirmAction(heading,detail,label,operation,success,route) {
  form(heading,`<p>${esc(detail)}</p>`,label,async()=>{await operation();done(success,route);},true);
}
function setMenu(open) {
  const area=document.querySelector('.workspace');
  area?.classList.toggle('menu-open',open);
  const toggle=document.querySelector('[data-action=menu]');
  toggle?.setAttribute('aria-expanded',String(open));toggle?.setAttribute('aria-label',open?'關閉導覽':'開啟導覽');
  if(open) document.querySelector('#sidebar nav a')?.focus();
}
document.addEventListener('click',async event=>{
  const button=event.target.closest('[data-action]');
  if(!button) {
    if(event.target.closest('.skip')) {event.preventDefault();document.querySelector('#main').focus();return;}
    if(document.querySelector('.menu-open')&&!event.target.closest('#sidebar'))setMenu(false);
    if(event.target.closest('#sidebar a'))setMenu(false);
    return;
  }
  const {action:act,account:id,symbol}=button.dataset;
  try {
    switch(act) {
      case 'close':case 'cancel':closeDialog();break;
      case 'menu':setMenu(button.getAttribute('aria-expanded')==='false');break;
      case 'reload':location.reload();break;
      case 'privacy':dialog('隱私說明','<div class="prose">'+privacyDescription+'</div>');break;
      case 'source':dialog('資料來源與更新','<div class="prose">'+sourceDescription+'</div>');break;
      case 'login':
        if(button.disabled)break;
        button.disabled=true;
        try {await personal.signIn();toast('已登入個人工作區');} finally {button.disabled=false;}
        break;
      case 'logout':await personal.signOut();done('已登出','login');break;
      case 'search':document.querySelector('#global-search').focus();break;
      case 'retry':{
        const slot=button.closest('[data-block]');
        const request=loadSlot(slot);
        if (slot.dataset.holdingQuantity) refreshHoldingsTotal();
        await request;
        break;
      }
      case 'retry-futures':await loadFutures(button.closest('[data-futures]'));break;
      case 'futures-mode':
        futuresChartMode=button.dataset.mode;
        updateFuturesChart();
        break;
      case 'add-account':accountForm();break;
      case 'edit-account':accountForm(id);break;
      case 'archive':confirmAction('封存帳戶','封存後仍可查看持倉，此帳戶將停止接受新增持倉。','確認封存',()=>personal.archive(id),'已封存帳戶');break;
      case 'delete-account':{
        const a=personal.read().accounts.find(a=>a.id===id);
        confirmAction('刪除帳戶',`將刪除「${a.name}」與其中全部 ${a.holdings.length} 筆持倉。刪除後無法復原。`,'確認刪除',()=>personal.deleteAccount(id),'已刪除帳戶','holdings');break;
      }
      case 'add-watch':await personal.setWatch(symbol,true);done('已加入追蹤清單');break;
      case 'remove-watch':confirmAction('移除追蹤標的',`將 ${symbol} ${findInstrument(symbol)?.name??''} 移出追蹤清單？`,'確認移除',()=>personal.setWatch(symbol,false),'已移出追蹤清單');break;
      case 'edit-holding':case 'add-holding':holdingForm(id,symbol,act==='edit-holding');break;
      case 'delete-holding':confirmAction('移除持倉',`確定從這個帳戶移除 ${symbol} ${findInstrument(symbol)?.name??''} 的持倉紀錄？`,'確認移除',()=>personal.removeHolding(id,symbol),'已移除持倉');break;
    }
  } catch(error) {
    if(modal.open) {
      let feedback=modal.querySelector('[role=alert]');
      if(!feedback) {feedback=document.createElement('p');feedback.className='form-error';feedback.setAttribute('role','alert');modal.append(feedback);}
      feedback.textContent=readable(error);
    } else toast(readable(error));
  }
});
document.addEventListener('change',event=>{
  const select=event.target;
  const panel=select.closest('.flow-panel');
  if(!panel || !['flow-venue','flow-date'].includes(select.name))return;
  const venue=panel.querySelector('[name=flow-venue]')?.value||panel.dataset.venue;
  const day=select.name==='flow-date'?select.value:'';
  updateFlow(panel,venue,day,select.name);
});
document.addEventListener('submit',async e=>{
  if(e.target.id!=='settings-form')return;
  e.preventDefault(); const form=e.target, values=new FormData(form);
  try {await personal.saveSettings(values.get('displayName'),values.get('timezone'));done('已儲存個人設定');}
  catch(error) {form.querySelector('.form-error').textContent=readable(error);}
});
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&document.querySelector('.menu-open')){setMenu(false);document.querySelector('[data-action=menu]').focus();}
});
window.addEventListener('hashchange',()=>render(true));
function updateConnection() {
  document.querySelectorAll('[data-block]').forEach(loadSlot);
  refreshHoldingsTotal();
  if(navigator.onLine) {
    refreshPublishedMarket();
    refreshFutures();
  }
}
window.addEventListener('online',updateConnection);window.addEventListener('offline',updateConnection);
async function start() {
  render();
  try {
    const {createFirebasePersonalService} = await import('./services/firebase-personal.js');
    personal = createFirebasePersonalService(first => {
      const editing = document.activeElement?.closest('#settings-form');
      if(first || (!modal.open && !editing)) render();
    });
  } catch {
    startupError = new Error('無法啟動 Firebase，請確認網路連線後重試。');
  }
  render();
}
start();
