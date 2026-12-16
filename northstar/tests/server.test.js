import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import { createTrackinServer } from '../server.js';

test('行情後端回應健康檢查、網站、授權來源及行情錯誤',async t=>{
  const githubOrigin='https://riiven0621.github.io';
  let stockCalls=0, futuresOffline=false;
  const server=createTrackinServer({
    browserOrigin:githubOrigin,
    getQuote:symbol=>{
      stockCalls++;
      return {symbol,price:100,previousClose:98};
    },
    getFutures:()=>{
      if(futuresOffline)throw Error('行情來源逾時');
      return {contract:'2027/01',price:36500,sessions:[{type:'day'},{type:'night'}]};
    }
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve())));
  const root=`http://127.0.0.1:${server.address().port}`;
  const get=(url,options)=>fetch(root+url,options);

  assert.deepEqual(await (await get('/api/health')).json(),{status:'ok'});
  const home=await get('/');
  assert.match(await home.text(),/<title>Trackin/);
  assert.equal((await get('/',{headers:{'If-None-Match':home.headers.get('etag')}})).status,304);
  const quotes=await Promise.all([1,2].map(()=>get('/api/quote?symbol=2330',{headers:{Origin:githubOrigin}})));
  for(const quote of quotes){
    assert.equal(quote.headers.get('access-control-allow-origin'),githubOrigin);
    assert.deepEqual(await quote.json(),{symbol:'2330',price:100,previousClose:98});
  }
  assert.equal(stockCalls,1);
  assert.equal((await get('/api/quote')).status,400);
  assert.equal((await get('/api/missing')).status,404);
  assert.equal((await get('/api/futures',{method:'POST'})).status,405);
  const futures=await get('/api/futures',{headers:{Origin:'https://example.com'}});
  assert.equal(futures.headers.get('access-control-allow-origin'),null);
  assert.deepEqual((await futures.json()).sessions.map(session=>session.type),['day','night']);
  futuresOffline=true;
  const unavailable=await get('/api/futures');
  assert.equal(unavailable.status,503);
  assert.equal(unavailable.headers.get('retry-after'),'5');
  assert.deepEqual(await unavailable.json(),{error:'行情來源暫時無法回應。'});
});
