import test from 'node:test';
import assert from 'node:assert/strict';
import { createPersonalService,validQuantity } from '../public/js/services/personal.js';
import { createMarketService,delayedClose,snapshotAt } from '../public/js/services/market.js';
import { normalizeFuturesSession } from '../exchange-futures.js';
import { futuresDailyBars,indicators,loadPriceHistory } from '../public/js/technical.js';
import { catalog,searchInstruments,findInstrument,snapshot } from '../public/js/services/catalog.js';
import { safeURL,esc,dateTime } from '../public/js/ui.js';
import { holdingsTotalView,marketView } from '../public/js/pages.js';
import { buildFinancialReport,buildMonthlyRevenue } from '../public/js/services/research.js';

const memory=()=>{const map=new Map();return {getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)};};
test('持倉買入均價相容於舊資料，允許更新及清除',async()=>{
  const storage=memory();
  const user=()=>({uid:'cost-test',email:'test@example.com'});
  const service=createPersonalService(storage,user);
  const id=await service.saveAccount(null,'測試帳戶');
  const saved=()=>createPersonalService(storage,user).read().accounts[0].holdings[0];
  await service.saveHolding(id,'2330',5);
  assert.equal(saved().buyPrice,undefined);
  await service.saveHolding(id,'2330',5,{edit:true,buyPrice:'102.123456'});
  await service.saveHolding(id,'2330',10,{edit:true});
  assert.equal(saved().buyPrice,102.123456);
  for (const buyPrice of ['0','-10','1e2','1.0000001','1000000000']) {
    await assert.rejects(service.saveHolding(id,'2330',11,{edit:true,buyPrice}),/買入價格/);
  }
  assert.equal(saved().quantity,10);
  await service.saveHolding(id,'2330',10,{edit:true,buyPrice:''});
  assert.equal(saved().buyPrice,undefined);
  await service.saveHolding(id,'0050',2,{buyPrice:'45.25'});
  assert.equal(service.read().accounts[0].holdings[1].buyPrice,45.25);
});

test('持倉損益以買入均價、股數和當筆報價計算',()=>{
  const holding={quantity:10,buyPrice:100};
  const quote=(price,status='recentTrade')=>marketView('quote',{
    status,data:{price,previousClose:120,currency:'TWD'},source:'測試來源'
  },'Asia/Taipei',true,holding);
  assert.match(quote(110),/net-buy">\+100\.00 TWD（\+10\.00%）/);
  assert.match(quote(90,'cached'),/net-sell">-100\.00 TWD（-10\.00%）/);
  assert.match(quote(100),/<strong class="">0\.00 TWD（0\.00%）/);
  assert.match(marketView('quote',{status:'empty'},'Asia/Taipei',true,holding),/目前無可用報價/);
  assert.match(marketView('quote',{status:'empty'},'Asia/Taipei',true,{quantity:10}),/補填買入均價/);
});

test('損益合計包含各帳戶部位，按幣別合計並揭露缺資料',()=>{
  const holdings=[
    {symbol:'2330',buyPrice:100,quantity:10},
    {symbol:'2330',buyPrice:140,quantity:2},
    {symbol:'2222',buyPrice:12,quantity:3},
    {symbol:'0050',buyPrice:40,quantity:1},
    {symbol:'0077',buyPrice:40,quantity:3},
    {symbol:'1234',quantity:1}
  ];
  const quotes=new Map([
    ['2330',{data:{price:110,currency:'TWD'}}],
    ['2222',{status:'cached',data:{price:10,currency:'USD'}}],
    ['0077',{data:{price:44,currency:'外幣（幣別待確認）'}}]
  ]);
  const html=holdingsTotalView(holdings,quotes);
  assert.match(html,/net-buy">\+40\.00 <small>TWD/);
  assert.match(html,/net-sell">-6\.00 <small>USD/);
  assert.match(html,/3／6 筆.*1 筆缺買入均價.*1 筆無可用報價.*1 筆報價幣別待確認.*快取/);
  assert.match(holdingsTotalView([],quotes),/目前沒有持倉/);
});

test('個股日 K 從供應商最早日期取得並保留早期有效 K 棒',async()=>{
  const symbol='2330';
  const bar=date=>({date,stock_id:symbol,open:30,max:32,min:28,close:31});
  const fetchData=async url=>{
    const params=new URL(url).searchParams;
    assert.equal(params.get('dataset'),'TaiwanStockPrice');
    assert.equal(params.get('data_id'),symbol);
    assert.equal(params.get('start_date'),'1994-10-01');
    return {ok:true,json:async()=>({status:200,data:[
      bar('2026-10-08'),bar('1994-10-01'),{...bar('1994-10-02'),open:0}
    ]})};
  };
  const rows=await loadPriceHistory(symbol,fetchData);
  assert.deepEqual(rows.map(row=>row.date),['1994-10-01','2026-10-08']);
  assert.strictEqual(await loadPriceHistory(symbol,()=>{throw Error('應沿用快取');}),rows);
});

test('個股技術指標沿用長期日線並保留暖機期間的缺值',()=>{
  const rows=Array.from({length:35},(_,i)=>({open:100+i,low:99+i,high:101+i,close:100+i}));
  const values=indicators(rows), latest=values.at(-1);
  assert.equal(values[7].k,null);
  assert.equal(values[13].rsi,null);
  assert.equal(values[18].upper,null);
  assert.equal(latest.rsi,100);
  assert.equal(latest.ma5,132);
  assert.equal(latest.ma20,124.5);
  assert.equal(latest.roc,100*(134/122-1));
  assert.ok(latest.upper>latest.ma20 && latest.lower<latest.ma20);
  assert.ok(latest.k>0 && latest.d>0 && latest.dif>0 && latest.osc>0);
});

test('台指期日 K 查到資料來源起點，並保留早期只有日盤的紀錄',async()=>{
  const row=(date,contract)=>({
    date,futures_id:'TX',contract_date:contract,trading_session:'position',open:8100,max:8200,min:8000,close:8120
  });
  const rows=await loadPriceHistory('TX',async url=>{
    const params=new URL(url).searchParams;
    assert.equal(params.get('dataset'),'TaiwanFuturesDaily');
    assert.equal(params.get('data_id'),'TX');
    assert.equal(params.get('start_date'),'1998-07-01');
    return {ok:true,json:async()=>({status:200,data:[row('2026-10-08','202610'),row('1998-07-21','199808')]})};
  });
  assert.deepEqual(rows.map(({date,open})=>[date,open]),[['1998-07-21',8100],['2026-10-08',8100]]);
});

test('財報用相同期別計算毛利率、營益率、ROE 與負債比率',()=>{
  const record=(date,types)=>Object.entries(types).map(([type,value])=>({date,type,value}));
  const current='2026-09-30',previous='2026-06-30';
  const report=buildFinancialReport([
    ...record(current,{Revenue:200e8,GrossProfit:40e8,OperatingIncome:30e8,IncomeAfterTax:10e8,EPS:3}),
    ...record(previous,{Revenue:160e8,GrossProfit:24e8,EPS:2})
  ],[
    ...record(current,{TotalAssets:210e8,Liabilities:100e8,Equity:110e8}),
    ...record(previous,{TotalAssets:200e8,Liabilities:110e8,Equity:90e8})
  ]);
  const row=label=>report.rows.find(item=>item.label===label);
  assert.equal(row('毛利率').current,20);
  assert.equal(row('營益率').current,15);
  assert.equal(row('股東權益報酬率（ROE）').current,10);
  assert.equal(row('負債比率').current,100*100/210);
  assert.equal(row('營益率').previous,null);
  assert.equal(row('營業收入').lastYear,null);
  const html=marketView('financials',{status:'success',data:report,asOf:current,source:'FinMind'},'Asia/Taipei',false);
  assert.match(html,/\+5 個百分點/);
  assert.match(html,/\+25%/);
  assert.match(html,/<td class="net-buy">-7\.38 個百分點<\/td>/);
});
test('月營收以營收月份比較年增率，缺上個月時月增率留空',()=>{
  const record=(year,month,revenue,updated)=>({
    revenue_year:year,revenue_month:month,revenue,create_time:updated
  });
  const data=buildMonthlyRevenue([
    record(2025,11,100),record(2026,9,100),record(2026,11,140,'2026-12-08'),record(2026,11,130,'2026-12-05')
  ]);
  assert.deepEqual(data[0],{period:'2026-11',revenue:140,mom:null,yoy:40});
  const html=marketView('monthly',{status:'success',data,asOf:'2026-11',source:'FinMind'},'Asia/Taipei',false);
  assert.match(html,/2026\/11/);
  assert.match(html,/<td class="net-buy">\+40%<\/td>/);
});
test('收盤報表的延遲判斷略過週末並保留公布時間',()=>{
  const lastClose = '2026-12-11';
  assert.equal(delayedClose(lastClose, Date.parse('2026-12-14T19:00:00+08:00')),false);
  assert.equal(delayedClose(lastClose, Date.parse('2026-12-15T17:59:00+08:00')),false);
  assert.equal(delayedClose(lastClose, Date.parse('2026-12-15T18:00:00+08:00')),true);
});
test('台指期夜盤跨日並排除時段外的成交',()=>{
  const night = normalizeFuturesSession({
    Quote:{CDate:'20261216',CRefPrice:'36914'}, Info:{Sessions:[{Start:'1500',End:'0500'}]},
    Ticks:[['003100',0,0,0,'37050'],['160000',0,0,0,'36940'],['100000',0,0,0,'36000']]
  },'night',Date.parse('2026-12-17T01:00:00+08:00'));
  assert.equal(night.reference,36914);
  assert.deepEqual(night.points,[
    [Date.parse('2026-12-16T16:00:00+08:00'),36940],
    [Date.parse('2026-12-17T00:31:00+08:00'),37050]
  ]);
});
test('台指期日 K 只合併同一交易日同一近月契約的夜盤與日盤',()=>{
  const quote=(contract_date,trading_session,open,max,min,close)=>({
    date:'2026-12-16',futures_id:'TX',contract_date,trading_session,open,max,min,close
  });
  assert.deepEqual(futuresDailyBars([
    quote('202701','position',120,133,105,122),
    quote('202701','after_market',121,138,106,129),
    quote('202612','position',100,110,92,106),
    quote('202612','after_market',97,108,90,98)
  ]),[{date:'2026-12-16',contract:'202612',open:97,high:110,low:90,close:106}]);
});
function repo(db=memory()){
  let user=null;
  return {...createPersonalService(db,()=>user,null),
    async signIn(uid){assert.ok(['demo-a','demo-b'].includes(uid));user={uid,displayName:uid,email:uid+'@example.test'};},
    signOut(){user=null;}
  };
}
function market(scenario,online=()=>true,storage=memory(),clock=()=>Date.parse(snapshotAt)) {
  return createMarketService({storage,online,scenario,clock,wait:async()=>{}});
}
test('本人、跨 UID、未登入與重新登入',async()=>{
  const db=memory(), a=repo(db), b=repo(db);
  assert.throws(()=>a.read());
  await assert.rejects(a.saveAccount('','拒絕'));
  await assert.rejects(a.signIn('unknown'));
  await a.signIn('demo-a');await b.signIn('demo-b');
  assert.deepEqual(a.read().accounts,[]);assert.deepEqual(a.read().watchlist,[]);
  const id=await a.saveAccount('','私人清單');
  await a.saveHolding(id,'0050',5);await a.setWatch('2330',true);
  await a.saveSettings('A 的名字','UTC');
  assert.equal(b.read().accounts.length,0);assert.equal(b.read().watchlist.length,0);
  assert.equal(b.read().settings.timezone,'Asia/Taipei');
  for(const op of [()=>b.saveAccount(id,'B'),()=>b.archive(id),()=>b.saveHolding(id,'0050',10,{edit:true}),()=>b.removeHolding(id,'0050'),()=>b.deleteAccount(id)]) await assert.rejects(op());
  a.signOut();assert.throws(()=>a.read());
  await a.signIn('demo-a');assert.equal(a.read().accounts[0].holdings[0].quantity,5);
  assert.equal(a.read().profile.displayName,'A 的名字');assert.equal(a.read().settings.timezone,'UTC');
});
test('帳戶驗證、持倉唯一鍵與封存約束',async()=>{
  const p=repo();await p.signIn('demo-a');
  for(const name of [' ','字'.repeat(61)]) await assert.rejects(p.saveAccount('',name));
  const id=await p.saveAccount('',' 原名稱 ');await p.saveAccount(id,'新名稱');
  assert.equal(p.read().accounts[0].name,'新名稱');
  await assert.rejects(p.saveHolding(id,'XXXX',1));
  for(const q of [0,-1,1.5,'',NaN,Infinity,Number.MAX_SAFE_INTEGER+1]) assert.throws(()=>validQuantity(q,findInstrument('2330')));
  await p.saveHolding(id,'2330',1);await assert.rejects(p.saveHolding(id,'2330',2));
  await p.saveHolding(id,'2330',31,{edit:true});
  assert.equal(p.read().accounts[0].holdings[0].quantity,31);
  await p.archive(id);await assert.rejects(p.saveHolding(id,'0050',1));
  await p.removeHolding(id,'2330');await p.deleteAccount(id);
  assert.equal(p.read().accounts.length,0);
});
test('追蹤去重、移除與設定驗證',async()=>{
  const p=repo();await p.signIn('demo-a');
  await Promise.all([p.setWatch('2330',true),p.setWatch('2330',true)]);
  assert.equal(p.read().watchlist.length,1);
  await p.setWatch('2330',false);assert.equal(p.read().watchlist.length,0);
  await assert.rejects(p.setWatch('99999',true));
  await assert.rejects(p.saveSettings(' ','UTC'));await assert.rejects(p.saveSettings('A','invalid'));
});
test('寫入失敗不留下部分變更',async()=>{
  const db=memory(),p=repo(db);await p.signIn('demo-a');
  await p.setWatch('2330',true);
  const before=p.read();db.setItem=()=>{throw Error('空間不足');};
  await assert.rejects(p.saveAccount('','失敗'));assert.deepEqual(p.read(),before);
});
test('部分代碼、名稱、上櫃 ETF 與無結果',()=>{
  assert.ok(searchInstruments('23').length>1);
  assert.equal(searchInstruments('臺積')[0].symbol,'2330');
  assert.equal(searchInstruments('６７９ｂ')[0].exchange,'上櫃');
  assert.ok(searchInstruments('環球').some(s=>s.symbol==='6488'));
  assert.equal(searchInstruments('無此名稱').length,0);
});
for(const mode of ['timeout','rate','auth','empty','stale']) test('獨立區塊與重試：'+mode,async()=>{
  const svc=market(section=>section==='quote'?mode:null);
  const [q,f,n]=await Promise.all(['quote','fundamentals','news'].map(s=>svc.load(s,'2330')));
  assert.equal(q.status,['empty','stale'].includes(mode)?mode:'error');
  assert.equal(f.status,'success');assert.equal(n.data.length,2);
  assert.match(marketView('quote',q,'Asia/Taipei',false),/重試/);
  assert.equal((await svc.load('quote','2330')).status,'close');
});
test('離線快取保留原始時間，無快取則回報錯誤',async()=>{
  let online=true;const svc=market(()=>null,()=>online);
  const first=await svc.load('quote','2330');online=false;
  const cached=await svc.load('quote','2330');assert.equal(cached.status,'cached');
  assert.equal(cached.asOf,first.asOf);assert.equal(cached.data.observedAt,first.data.observedAt);
  const none=await svc.load('quote','0050');assert.equal(none.code,'offline');
  const old=market(()=>null,()=>true,memory(),()=>Date.parse(snapshot.TWSE.quotes.date)+5*86400000);
  assert.equal((await old.load('quote','2330')).status,'stale');
});
test('缺漏行情與基本面、新聞來源、時間與安全連結',async()=>{
  const svc=market(()=>null);
  const missing=catalog.find(s=>snapshot[s.venue].quotes.prices[s.symbol]==null);
  if(missing)assert.equal((await svc.load('quote',missing.symbol)).status,'empty');
  assert.equal((await svc.load('news','0050')).status,'empty');
  const etf=await svc.load('fundamentals','0050');
  assert.equal(etf.data.eps,null);assert.match(marketView('fundamentals',etf,'UTC',false),/目前無資料/);
  const n=await svc.load('news','2330');assert.ok(n.data[0].publishedAt>n.data[1].publishedAt);
  assert.match(marketView('news',n,'UTC',false),/target="_blank" rel="noopener noreferrer"/);
  assert.equal(safeURL('javascript:alert(1)'),'');assert.equal(safeURL('http://example.com'),'');
  assert.equal(esc('<img>'),'&lt;img&gt;');assert.match(dateTime(snapshotAt,'Asia/Taipei'),/13:30/);
});
