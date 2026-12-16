import {archiveFlows} from './scripts/archive-flows.mjs';
import {exchangeQuote} from './exchange-quote.js';
import {exchangeFutures} from './exchange-futures.js';
import http from 'node:http';
import { readFile,stat } from 'node:fs/promises';
import { syncMarket } from './scripts/sync-market.mjs';
import { fileURLToPath,pathToFileURL } from 'node:url';
import path from 'node:path';
import { findInstrument,applySnapshot } from './public/js/services/catalog.js';

const root = fileURLToPath(new URL('./public/', import.meta.url));
const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml' };
const updatePeriod=30*60*1000;
let refreshing=false;
async function refresh() {
  if(refreshing)return;
  refreshing=true;
  try {
    await syncMarket();
    if(applySnapshot(await readFile(path.join(root,'data/exchange.js'),'utf8')))await archiveFlows();
  } catch(error) {
    console.error('官方資料暫未更新：',error.message);
  } finally {
    refreshing=false;
  }
}

export function createTrackinServer({
  getQuote=exchangeQuote,getFutures=exchangeFutures,browserOrigin=process.env.TRACKIN_PAGES_ORIGIN
}={}) {
  const quotes=new Map();
  const fetchQuote=symbol=>{
    const previous=quotes.get(symbol);
    if(previous && previous.until>Date.now())return previous.result;
    const request={until:Infinity,result:null};
    request.result=Promise.resolve().then(()=>getQuote(symbol)).then(quote=>{
      request.until=Date.now()+4000;
      return quote;
    },error=>{
      quotes.delete(symbol);
      throw error;
    });
    quotes.set(symbol,request);
    return request.result;
  };
  return http.createServer(async (req,res)=>{
    const json=(status,data)=>{
      res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});
      res.end(req.method==='HEAD'?undefined:JSON.stringify(data));
    };
    res.setHeader('X-Content-Type-Options','nosniff');
    if(!req.url.startsWith('/'))return res.writeHead(400).end();
    const url=new URL('http://localhost'+req.url);
    if(url.pathname.startsWith('/api/')){
      if(browserOrigin) {
        res.setHeader('Vary','Origin');
        if(req.headers.origin===browserOrigin)res.setHeader('Access-Control-Allow-Origin',browserOrigin);
      }
      if(!['GET','HEAD'].includes(req.method)){
        res.setHeader('Allow','GET, HEAD');
        return json(405,{error:'此端點只接受讀取請求。'});
      }
      if(url.pathname==='/api/health')return json(200,{status:'ok'});
      if(!['/api/quote','/api/futures'].includes(url.pathname))return json(404,{error:'找不到此端點。'});
      const symbol=url.searchParams.get('symbol')?.toUpperCase();
      if(url.pathname==='/api/quote' && !findInstrument(symbol))return json(400,{error:'找不到此股票代號。'});
      try {
        const data=url.pathname==='/api/futures'?await getFutures():await fetchQuote(symbol);
        return json(200,data);
      } catch {
        res.setHeader('Retry-After','5');
        return json(503,{error:'行情來源暫時無法回應。'});
      }
    }
    if(!['GET','HEAD'].includes(req.method))return res.writeHead(405,{Allow:'GET, HEAD'}).end();
    try {
      const pathname=decodeURIComponent(url.pathname);
      const file=path.resolve(root,'.'+(pathname==='/'?'/index.html':pathname));
      const relative=path.relative(root,file);
      const type=types[path.extname(file)];
      if(relative.startsWith('..') || path.isAbsolute(relative) || !type)return res.writeHead(404).end();
      const info=await stat(file);
      if(!info.isFile())return res.writeHead(404).end();
      const tag='"'+info.size+'-'+info.mtimeMs+'"';
      const cache={'Cache-Control':'no-cache',ETag:tag};
      if(req.headers['if-none-match']===tag)return res.writeHead(304,cache).end();
      const bytes=req.method==='HEAD'?undefined:await readFile(file);
      res.writeHead(200,{...cache,'Content-Type':type+'; charset=utf-8'}).end(bytes);
    } catch {
      res.writeHead(404).end();
    }
  });
}

if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url){
  const port=Number(process.env.PORT || 4173);
  const host=process.env.HOST || '127.0.0.1';
  createTrackinServer().listen(port,host,()=>{
    console.log(`Trackin http://${host}:${port}`);
    refresh();
    setInterval(refresh,updatePeriod).unref();
  });
}
