import {archiveFlows} from './scripts/archive-flows.mjs';
import {exchangeQuote} from './exchange-quote.js';
import {exchangeFutures} from './exchange-futures.js';
import http from 'node:http';
import { readFile,stat } from 'node:fs/promises';
import { syncMarket } from './scripts/sync-market.mjs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('./public/', import.meta.url));
const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml' };
const port = Number(process.env.PORT || 4173);
// Keep the bundled static snapshot usable while either public exchange is unavailable.
const updatePeriod=30*60*1000;
async function refresh() {
  try {
    const current=await stat(path.join(root,'data/exchange.js')).catch(()=>null);
    if(!current || Date.now()-current.mtimeMs>=updatePeriod){await syncMarket();await archiveFlows();}
  } catch(error) {console.error('官方資料暫未更新：',error.message);}
}
refresh();
setInterval(refresh,updatePeriod).unref();
http.createServer(async (req, res) => {
  try {
    const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    if(pathname==='/api/quote' || pathname==='/api/futures') {
      try {
        const quote=pathname==='/api/futures' ? await exchangeFutures()
          : await exchangeQuote(new URL(req.url,'http://localhost').searchParams.get('symbol'));
        res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});
        res.end(JSON.stringify(quote));
      } catch {res.writeHead(503);res.end();}
      return;
    }
    const file = path.resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname));
    if (path.relative(root, file).startsWith('..') || !types[path.extname(file)]) throw Error();
    const info = await stat(file);
    const tag = '"' + info.size + '-' + info.mtimeMs + '"';
    const cache = {'Cache-Control':'no-cache', ETag:tag};
    if (req.headers['if-none-match'] === tag) {
      res.writeHead(304,cache).end();
      return;
    }
    const bytes = await readFile(file);
    res.writeHead(200, { ...cache, 'Content-Type': types[path.extname(file)] + '; charset=utf-8' });
    res.end(bytes);
  } catch {
    res.writeHead(404);
    res.end();
  }
}).listen(port, '127.0.0.1', () => console.log('Trackin http://127.0.0.1:' + port));
