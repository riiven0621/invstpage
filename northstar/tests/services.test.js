import test from 'node:test';
import assert from 'node:assert/strict';
import { createPersonalService,validQuantity } from '../public/js/services/personal.js';
import { createMarketService,snapshotAt } from '../public/js/services/market.js';
import { catalog,searchInstruments,findInstrument,snapshot } from '../public/js/services/catalog.js';
import { safeURL,esc,dateTime } from '../public/js/ui.js';
import { marketView } from '../public/js/pages.js';

const memory=()=>{const map=new Map();return {getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)};};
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
