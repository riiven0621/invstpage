import { brand,icon,esc,chip,action,stockLink,empty,picker,number,dateTime,safeURL } from './ui.js';
import { findInstrument,snapshot } from './services/catalog.js';
import { flowPanel } from './institutional.js';
import { zones } from './services/personal.js';
const savedStock=item=>findInstrument(item.symbol)??{symbol:item.symbol,name:item.instrumentName};

const button = action;
const navItems = [['home','研究總覽','home'],['watch','追蹤清單','bookmark'],['holdings','我的持倉','wallet'],['settings','設定','settings']];
export const pageName = key => navItems.find(i=>i[0]===key)?.[1] || '標的研究';
const hint = (label,ico) => `<span class="tag">${icon(ico,16)}${esc(label)}</span>`;
const title = (heading,text,actions='') => `<header class="page-title"><div><h1>${esc(heading)}</h1><p>${esc(text)}</p></div><div class="actions">${actions}</div></header>`;
const cardHead = (label,ico,extra='') => `<header class="card-head"><h2><span class="iconbox">${icon(ico)}</span>${esc(label)}</h2>${extra}</header>`;
const attrs = (symbol,account='') => `data-symbol="${esc(symbol)}" data-account="${esc(account)}"`;
const quoteSlot = (symbol,holding) => `<div class="quote-slot" data-block="quote" data-symbol="${esc(symbol)}" data-compact="1"${holding?` data-holding-quantity="${esc(holding.quantity)}" data-buy-price="${esc(holding.buyPrice)}"`:''} aria-live="polite">行情載入中…</div>`;
const sampleNote = '個股頁每 5 秒查詢最新成交，清單每 30 秒更新。首頁台指期每 30 秒查詢期交所日夜盤分時。個股日 K 使用 FinMind 日線。收盤價與三大法人統計採證交所、櫃買中心公告。';
export function loginPage() {
  return `<div class="entry"><header class="entry-head">${brand}${hint('Google 帳號','layers')}</header>
  <main class="entry-main"><section class="atlas-panel"><div class="atlas-title"><p class="overline">TAIWAN EQUITY RESEARCH</p><h1>台股研究工作區</h1><p>查閱台股行情、基本面與新聞，<br>整理你的追蹤標的與持倉。</p></div>
  <img class="atlas-image" src="./assets/taiwan-atlas.svg" alt="" width="520" height="370"><div class="atlas-legend"><span><i></i>台灣市場</span><span>TWSE / TPEx</span></div></section>
  <section class="entry-form"><div class="form-wrap"><span class="entry-icon">${icon('wallet',29)}</span><h2>登入工作區</h2><p>使用 Google 帳號登入，開啟你的個人研究空間。</p>
  <button class="google" data-action="login"><svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24"><path fill="#4285f4" d="M22.6 12.2c0-.7-.1-1.4-.2-2.1H12v4h6a5.2 5.2 0 0 1-2.2 3.4v2.8h3.6c2.1-1.9 3.2-4.7 3.2-8.1Z"/><path fill="#34a853" d="M12 23c3 0 5.5-1 7.4-2.7l-3.6-2.8c-1 .6-2.2.9-3.8.9a6.7 6.7 0 0 1-6.3-4.6H2v2.9A11 11 0 0 0 12 23Z"/><path fill="#fbbc05" d="M5.7 13.8a6.9 6.9 0 0 1 0-3.6v-3H2a11.1 11.1 0 0 0 0 9.5Z"/><path fill="#ea4335" d="M12 5.6c1.7 0 3.1.6 4.3 1.7l3.2-3.1A10.7 10.7 0 0 0 12 1 11 11 0 0 0 2 7.3l3.7 2.9A6.7 6.7 0 0 1 12 5.6Z"/></svg>使用 Google 登入</button>
  <div class="privacy-note">${icon('shield',19)}<span>帳戶、持倉和追蹤清單會儲存在你的 Firebase 工作區。</span></div></div></section></main>
  <footer class="entry-foot"><span>Trackin · 台股投資組合與研究平台</span><nav aria-label="使用說明">${button('privacy','隱私說明','text-btn')}<span>／</span>${button('source','資料來源','text-btn')}</nav></footer></div>`;
}
export function shell(page,data,body) {
  const nav=navItems.map(([key,label,ico])=>`<a href="#/${key}" title="${label}" ${key===page?'aria-current="page"':''}>${icon(ico)}<span>${label}</span></a>`).join('');
  return `<a class="skip" href="#main">跳至主要內容</a><div class="workspace"><aside id="sidebar"><a href="#/home" class="brand-link" aria-label="Trackin 研究總覽">${brand}</a><p class="side-caption">台股研究工作區</p><nav aria-label="主要導覽">${nav}</nav>
  <div class="side-user"><span class="avatar">${esc([...data.profile.displayName][0])}</span><div><b>${esc(data.profile.displayName)}</b><small>Google 帳號</small></div></div></aside>
  <div class="work"><header class="top"><button class="mobile-menu" aria-label="開啟導覽" aria-controls="sidebar" aria-expanded="false" data-action="menu">${icon('menu')}</button><span class="crumb">工作區 <i>/</i> <b>${pageName(page)}</b></span><div class="top-search">${picker('全站搜尋','global-search','搜尋台股代碼或名稱')}</div>${hint('Google 帳號','layers')}</header>
  <main id="main" tabindex="-1">${body}</main><footer class="work-foot"><span>Trackin · 台股研究工作區</span><span>${esc(data.settings.timezone)} · TWD</span></footer></div></div>`;
}
const trackedEmpty = () => empty('bookmark','還沒有追蹤標的','使用上方全站搜尋，在研究頁將標的加入追蹤。');
const holdingsEmpty = (hasAccount) => empty('wallet','還沒有持倉','先建立帳戶，再記錄標的與持有股數。',hasAccount?'<a class="btn" href="#/holdings">管理持倉</a>':button('add-account','建立帳戶','btn','plus'));
function watchRows(list,manage=false) {
  return list.map(item=>`<div class="list-row">${stockLink(savedStock(item))}${quoteSlot(item.symbol)}${manage?button('remove-watch','移除','text-btn','trash',attrs(item.symbol)):''}</div>`).join('');
}
export function homePage(data,chartMode='line') {
  const holdings = data.accounts.flatMap(a=>a.holdings.map(h=>({...h,accountName:a.name})));
  return `<h1 class="home-title">研究總覽</h1>
  <section class="card futures-card" aria-labelledby="futures-title"><header class="futures-head"><h2 id="futures-title">台指期 <span>TX</span></h2><div class="futures-view" role="group" aria-label="台指期圖表"><button type="button" data-action="futures-mode" data-mode="line" aria-pressed="${chartMode==='line'}">日夜盤分時</button><button type="button" data-action="futures-mode" data-mode="candle" aria-pressed="${chartMode==='candle'}">日 K 線</button></div></header><div data-futures><p class="futures-feedback" role="status">正在載入台指期行情…</p></div><div data-futures-technical ${chartMode==='candle'?'':'hidden'}>日線載入中…</div></section>
  <div class="summary-grid">${[[data.watchlist.length,'追蹤標的','bookmark','watch'],[data.accounts.length,'個人帳戶','layers','holdings'],[holdings.length,'持倉筆數','wallet','holdings']].map(([value,label,ico,link])=>`<a class="stat" href="#/${link}"><span><i class="iconbox">${icon(ico)}</i>${label}</span><b>${value}</b></a>`).join('')}</div>
  ${flowPanel()}
  <div class="two-col"><section class="card">${cardHead('追蹤清單','bookmark','<a href="#/watch">查看全部</a>')}${data.watchlist.length?watchRows(data.watchlist.slice(0,3)):trackedEmpty()}</section>
  <section class="card">${cardHead('我的持倉','wallet','<a href="#/holdings">管理持倉</a>')}${holdings.length?holdings.slice(0,3).map(h=>`<div class="list-row">${stockLink(savedStock(h))}<div class="row-end"><b>${number(h.quantity)} 股</b><small>${esc(h.accountName)}</small></div></div>`).join(''):holdingsEmpty(data.accounts.length)}</section></div>
  <aside class="source-note">${icon('clock')}<div><b>官方收盤資料${!navigator.onLine?' · 離線快照':''}</b><span>上市 ${dateTime(snapshot.TWSE.quotes.date)} · 上櫃 ${dateTime(snapshot.TPEX.quotes.date)}</span></div>${button('source','資料說明','text-btn')}</aside>`;
}
export function watchPage(data) {
  return title('追蹤清單','查看已收藏的台股標的與行情狀態。',button('search','搜尋標的','btn primary','search'))+
    `<section class="card">${cardHead('已追蹤標的','bookmark',chip(data.watchlist.length+' 檔'))}${data.watchlist.length?watchRows(data.watchlist,true):trackedEmpty()}</section>`;
}
export function holdingsPage(data,accountId) {
  const account=data.accounts.find(a=>a.id===accountId) || data.accounts[0];
  const head=title('我的持倉','依帳戶管理台股標的與持有股數。',button('add-account','建立帳戶','btn primary','plus'))+
    `<section class="card holdings-summary">${cardHead('未實現損益合計','wallet',chip('全部帳戶'))}<div data-holdings-total aria-live="polite">正在計算持倉損益…</div></section>`;
  if(!account) return head+'<section class="card">'+holdingsEmpty(false)+'</section>';
  return head+`<div class="accounts-layout"><section class="card account-list">${cardHead('帳戶列表','layers',chip(data.accounts.length+' 個'))}${data.accounts.map(a=>`<a href="#/holdings/${a.id}" ${a.id===account.id?'aria-current="true"':''}><strong>${esc(a.name)}</strong><small>${a.status==='archived'?'已封存':'使用中'} · ${a.holdings.length} 筆持倉</small></a>`).join('')}</section>
  <section class="card"><div class="account-head"><div>${chip(account.status==='active'?'使用中':'已封存')}<h2>${esc(account.name)}</h2></div><div class="actions">${button('edit-account','編輯','text-btn','edit',attrs('',account.id))}${account.status==='active'?button('archive','封存','text-btn','archive',attrs('',account.id)):''}${button('delete-account','刪除','text-btn danger','trash',attrs('',account.id))}</div></div>
  ${cardHead('帳戶持倉','wallet',account.status==='active'?button('add-holding','新增持倉','btn','plus',attrs('',account.id)):'')}
  ${account.holdings.length?account.holdings.map(h=>`<div class="holding-row"><div>${stockLink(savedStock(h))}<small>持有 ${number(h.quantity)} 股</small>${h.buyPrice>0?`<small>買入均價 ${unitPrice.format(h.buyPrice)}</small>`:''}</div>${quoteSlot(h.symbol,h)}<div class="actions">${button('edit-holding','編輯','text-btn','edit',attrs(h.symbol,account.id))}${button('delete-holding','移除','text-btn danger','trash',attrs(h.symbol,account.id))}</div></div>`).join(''):empty('wallet','這個帳戶尚無持倉',account.status==='active'?'選擇「新增持倉」，輸入台股標的與持有數量。':'此帳戶已封存。')}</section></div>`;
}
export function stockPage(stock,data) {
  const watched=data.watchlist.some(w=>w.symbol===stock.symbol);
  const card=(key,label,ico,extra='')=>`<section class="card research-card">${cardHead(label,ico,extra)}<div data-block="${key}" data-symbol="${esc(stock.symbol)}" aria-live="polite" class="block-body">資料載入中…</div></section>`;
  const newsLink=`<a href="https://news.google.com/search?q=${encodeURIComponent(stock.symbol+' '+stock.name)}&amp;hl=zh-TW&amp;gl=TW&amp;ceid=TW%3Azh-Hant" target="_blank" rel="noopener noreferrer">搜尋更多報導</a>`;
  return `<div class="stock-title"><div>${chip(stock.exchange+' · '+stock.category)}<h1>${esc(stock.name)} <span>${stock.symbol}</span></h1></div><div class="actions">${button(watched?'remove-watch':'add-watch',watched?'移出追蹤':'加入追蹤','btn',watched?'check':'bookmark',attrs(stock.symbol))}${button('add-holding','加入持倉','btn primary','plus',attrs(stock.symbol))}</div></div>
  ${card('quote','最新成交價','clock')}
  <section class="card research-card"><h2>價格走勢</h2><div data-technical>日線載入中…</div></section>
  ${flowPanel(stock.venue,stock.symbol)}
  ${stock.category==='ETF'?'':card('financials','公司財報','file')+card('monthly','月營收','file')}
  ${card('fundamentals','基本面','layers')}
  ${card('news','最新新聞','file',newsLink)}`;
}
export const sourceDescription = `<p>${sampleNote}</p><p>標的名單依 ISIN 上市、上櫃股票與 ETF 主檔更新。收盤價保留報價幣別。法人市場總表以新臺幣元、個股明細以股呈現。</p><p>交易日以臺灣時間為準。頁面定期檢查新報表；來源暫時中斷時，保留最後可用的資料與原始日期。</p>`;
export const privacyDescription = '<p>Firebase Authentication 管理 Google 登入。個人設定、投資帳戶、持倉和追蹤清單儲存在 Firestore，並依登入帳號隔離。</p>';
export function settingsPage(data) {
  return title('設定','管理個人資料、顯示時區與工作區設定。')+`<div class="two-col"><section class="card">${cardHead('個人資料','user')}<form id="settings-form" class="fields"><label for="display-name">顯示名稱</label><input id="display-name" name="displayName" required maxlength="60" value="${esc(data.profile.displayName)}"><label for="email">Google 帳號電子郵件</label><input id="email" readonly value="${esc(data.profile.email)}"><label for="timezone">顯示時區</label><select id="timezone" name="timezone">${zones.map(z=>`<option ${z===data.settings.timezone?'selected':''}>${z}</option>`).join('')}</select><small>基準顯示幣別為 TWD。</small><p class="form-error" role="alert"></p><button class="btn primary">儲存設定</button></form></section>
  <div><section class="card">${cardHead('資料來源與更新','globe')}<div class="prose">${sourceDescription}</div></section><section class="card">${cardHead('登入狀態','shield')}<div class="prose"><p>目前以 ${esc(data.profile.displayName)} 登入。</p>${button('logout','登出工作區','btn','out')}</div></section></div></div>`;
}
const statusNames={recentTrade:'近期成交',lastTrade:'最後成交',close:'官方收盤價',success:'已更新',partial:'部分來源暫時無法讀取',stale:'資料過期',cached:'快取資料',empty:'目前無資料',error:'讀取失敗'};
const signedFinancial = new Intl.NumberFormat('zh-TW',{signDisplay:'exceptZero',maximumFractionDigits:2});
function financialValue(value,unit) {
  if(value==null)return '—';
  if(unit==='ratio')return number(value)+'%';
  if(unit==='perShare')return number(value)+' 元';
  return number(value/1e8)+' 億';
}
function financialChange(current,base,unit) {
  if(current==null || base==null)return '—';
  const difference=current-base;
  if(unit==='ratio')return signedFinancial.format(difference)+' 個百分點';
  if(unit==='perShare')return signedFinancial.format(difference)+' 元';
  return base>0?signedFinancial.format(100*difference/base)+'%':signedFinancial.format(difference/1e8)+' 億';
}
const changeTone = value => value>0?'net-buy':value<0?'net-sell':'';
function financeChangeCell(current,base,unit,direction) {
  const tone=current==null || base==null?'':changeTone((current-base)*direction);
  return `<td class="${tone}">${financialChange(current,base,unit)}</td>`;
}
function financialTable(data) {
  return `<div class="financial-table-wrap" tabindex="0" role="region" aria-label="公司財報期別比較">
  <table class="financial-table" aria-label="公司財報">
    <thead><tr><th scope="col">財務項目</th><th scope="col">最新 <small>${dateTime(data.latest)}</small></th><th scope="col">上季 <small>${dateTime(data.previous)}</small></th><th scope="col">季變動</th><th scope="col">去年同期 <small>${dateTime(data.lastYear)}</small></th><th scope="col">年變動</th></tr></thead>
    <tbody>${data.rows.map(({label,unit,direction,current,previous,lastYear})=>`<tr><th scope="row">${esc(label)}</th><td>${financialValue(current,unit)}</td><td>${financialValue(previous,unit)}</td>${financeChangeCell(current,previous,unit,direction)}<td>${financialValue(lastYear,unit)}</td>${financeChangeCell(current,lastYear,unit,direction)}</tr>`).join('')}</tbody>
  </table></div>
  <p class="financial-note">金額以新臺幣列示。ROE 為本期稅後淨利除以平均權益，未年化。負債比率為總負債除以總資產。比率變動以百分點表示。營收、獲利及報酬率改善標紅，轉弱標綠。負債比率下降標紅。— 表示未提供或無法比較。</p>`;
}
function monthlyTable(rows) {
  const growth=value=>`<td class="${changeTone(value)}">${value==null?'—':signedFinancial.format(value)+'%'}</td>`;
  return `<div class="financial-table-wrap" tabindex="0" role="region" aria-label="近十二個月營收">
  <table class="financial-table" aria-label="月營收">
    <thead><tr><th scope="col">營收月份</th><th scope="col">營收</th><th scope="col">月增率</th><th scope="col">年增率</th></tr></thead>
    <tbody>${rows.map(({period,revenue,mom,yoy})=>`<tr><th scope="row">${esc(period.replace('-','/'))}</th><td>${financialValue(revenue,'money')}</td>${growth(mom)}${growth(yoy)}</tr>`).join('')}</tbody>
  </table></div><p class="financial-note">營收以新臺幣列示。月增率比較上個月，年增率比較去年同月。— 表示缺少可比較的基期。</p>`;
}
const unitPrice = new Intl.NumberFormat('zh-TW',{maximumFractionDigits:6});
const signedReturn = new Intl.NumberFormat('zh-TW',{signDisplay:'exceptZero',minimumFractionDigits:2,maximumFractionDigits:2});
function holdingProfit({buyPrice,quantity}, quote) {
  return Number((quote.price-buyPrice).toFixed(6))*quantity;
}
function holdingReturn(holding, quote) {
  if (!holding) return '';
  if (!(holding.buyPrice > 0)) return '<small class="holding-return">未實現損益 · 請在編輯持倉補填買入均價</small>';
  if (!(quote?.price > 0)) return '<small class="holding-return">未實現損益 · 目前無可用報價</small>';
  const profit = holdingProfit(holding,quote);
  const rate = 100*profit/(holding.quantity*holding.buyPrice);
  return `<small class="holding-return">未實現損益 <strong class="${changeTone(profit)}">${signedReturn.format(profit)} ${esc(quote.currency)}（${signedReturn.format(rate)}%）</strong></small>`;
}

export function holdingsTotalView(holdings,quotes) {
  if (!holdings.length) return '<p>目前沒有持倉。</p>';
  const totals=new Map();
  let missingCost=0, missingQuote=0, unknownCurrency=0, included=0, oldQuote=false;
  for (const holding of holdings) {
    if (!(holding.buyPrice>0)) {missingCost++;continue;}
    const result=quotes.get(holding.symbol), quote=result?.data;
    if (!(quote?.price>0)) {missingQuote++;continue;}
    if (!/^[A-Z]{3}$/.test(quote.currency)) {unknownCurrency++;continue;}
    totals.set(quote.currency,(totals.get(quote.currency) ?? 0)+holdingProfit(holding,quote));
    included++;
    oldQuote ||= ['cached','stale'].includes(result.status);
  }
  const detail=[`已計入 ${included}／${holdings.length} 筆`];
  if (missingCost) detail.push(`${missingCost} 筆缺買入均價`);
  if (missingQuote) detail.push(`${missingQuote} 筆無可用報價`);
  if (unknownCurrency) detail.push(`${unknownCurrency} 筆報價幣別待確認`);
  if (oldQuote) detail.push('部分使用快取或延遲報價');
  const amounts=[...totals].sort(([a],[b])=>(a!=='TWD')-(b!=='TWD') || a.localeCompare(b));
  return `<div class="holdings-total-values">${amounts.length ? amounts.map(([currency,profit])=>
    `<strong class="${changeTone(profit)}">${signedReturn.format(profit)} <small>${currency}</small></strong>`).join('') :
    '<strong>暫無可計算損益</strong>'}</div><small>${detail.join(' · ')}</small>`;
}
export function marketView(section,result,zone,compact,holding) {
  const {status,data,asOf,message,lastSuccessAt}=result;
  const badge=chip(statusNames[status],['cached','stale','error'].includes(status)?'amber':'');
  const retry=button('retry','重試','text-btn');
  const reportDate=section==='monthly' && asOf?asOf.replace('-','/')+' 營收月份':
    dateTime(asOf || lastSuccessAt,zone)+(asOf?.length===10?(section==='financials'?' 期末':' 交易日'):asOf||lastSuccessAt?' · '+zone:'');
  const meta=`<small class="meta">${result.url?`<a href="${esc(result.url)}" target="_blank" rel="noopener noreferrer">${esc(result.source)}</a>`:esc(result.source)} · ${esc(reportDate)}</small>`;
  if(status==='error'||status==='empty') return `<div class="status-line">${badge} ${retry}</div>${message?'<small>'+esc(message)+'</small>':''}${holdingReturn(holding)}${status==='error'&&!lastSuccessAt?'':(lastSuccessAt?'<small>最後成功資料時間</small>':'')+meta}`;
  const statusLine=`<div class="status-line">${badge}${['cached','stale','partial'].includes(status)?retry:''}</div>`;
  if(section==='financials')return statusLine+financialTable(data)+meta;
  if(section==='monthly')return statusLine+monthlyTable(data)+meta;
  if(section==='quote') {
    const change=Number((data.price-data.previousClose).toFixed(6));
    const signed=(n,digits)=>new Intl.NumberFormat('zh-TW',{signDisplay:'exceptZero',maximumFractionDigits:digits}).format(n);
    const reference=data.previousClose>0?`<span class="quote-delta ${change>0?'rise':change<0?'fall':''}">漲跌 ${signed(change,6)}（${signed(100*change/data.previousClose,2)}%）</span>${compact?'':`<small>昨收參考價 ${number(data.previousClose)}</small>`}`:compact?'':'<small>缺少昨收參考價，無法計算漲跌。</small>';
    return `<div class="quote ${compact?'compact':''}"><b>${unitPrice.format(data.price)} <small>${esc(data.currency)}</small></b>${reference}${statusLine}</div>${holdingReturn(holding,data)}${meta}`;
  }
  if(section==='news') return statusLine+data.map(n=>{
    const url=safeURL(n.url);
    return `<article class="news"><div><small>${esc(n.source)} · ${dateTime(n.publishedAt,zone)}${n.precision==='date'?'（來源僅提供日期）':''}</small><h3>${esc(n.title)}</h3></div>${url?`<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">原文 ${icon('external',15)}</a>`:''}</article>`;
  }).join('')+meta;
  if(data.metrics)return statusLine+'<div class="metrics">'+data.metrics.map(([label,value,unit,date,source])=>`<div><span>${esc(label)}</span><b>${esc(typeof value==='number'?number(value):value)}${esc(unit)}</b><small>${esc(source||'FinMind')} · ${dateTime(date)}</small></div>`).join('')+'</div>';
  const metrics=[['公司／基金名稱',data.name,''],['產業／類別',data.industry,''],['市值',data.marketCapitalization,' 億 TWD'],['每股盈餘 EPS',data.eps,' TWD'],['本益比',data.peRatio,' 倍'],['股價淨值比',data.pbRatio,' 倍'],['殖利率',data.dividendYield,' %']];
  return statusLine+`<div class="metrics">${metrics.map(([label,val,unit])=>`<div><span>${label}</span><b>${val==null?'目前無資料':esc(typeof val==='number'?number(val):val)+unit}</b><small>${val==null?'資料未提供':'截至 '+dateTime(data.periodEnd)}</small></div>`).join('')}</div>`+meta;
}
