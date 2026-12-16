import {snapshot,closeCurrency} from './catalog.js';

const api='https://api.finmindtrade.com/api/v4/data';
async function dataset(name,symbol,days) {
  const start=new Date(Date.now()-days*86400000).toISOString().slice(0,10);
  const params=new URLSearchParams({dataset:name,data_id:symbol,start_date:start});
  const response=await fetch(api+'?'+params,{signal:AbortSignal.timeout(12000)});
  if(!response.ok)throw Error('資料供應商暫時無法回應。');
  const payload=await response.json();
  if(payload.status!==200 || !Array.isArray(payload.data))throw Error('資料供應商暫時無法回應。');
  return payload.data.filter(r=>r.stock_id===symbol && /^\d{4}-\d\d-\d\d/.test(r.date))
    .sort((a,b)=>b.date.localeCompare(a.date));
}

async function marketCap(stock) {
  const id='TWS:'+stock.symbol+':STOCK';
  const response=await fetch('https://ws.api.cnyes.com/ws/api/v1/quote/quotes/'+id+'?column=ALL',{signal:AbortSignal.timeout(6000)});
  if(!response.ok)throw Error();
  const row=(await response.json()).data?.find(row=>row[0]===id);
  if(!(row?.[700005]>0 && row[200007]>0))return [];
  return [['市值',row[700005]/1e8,' 億 TWD',new Date(row[200007]*1000).toISOString().slice(0,10),'鉅亨網']];
}

const reportSource='FinMind 財報資料';
const reportDocs='https://finmind.github.io/tutor/TaiwanMarket/Fundamental/';
const quarterEnd=/^\d{4}-(03-31|06-30|09-30|12-31)$/;
const reportMetrics=[
  ['revenue','營業收入','money'],['grossProfit','營業毛利','money'],['grossMargin','毛利率','ratio'],
  ['operatingIncome','營業利益','money'],['operatingMargin','營益率','ratio'],
  ['netIncome','稅後淨利','money'],['eps','基本每股盈餘（EPS）','perShare'],
  ['roe','股東權益報酬率（ROE）','ratio'],['debtRatio','負債比率','ratio'],
  ['assets','資產總額','money'],['liabilities','負債總額','money'],['equity','權益總額','money']
];

function quarterOffset(date,offset) {
  const [year,month]=date.split('-').map(Number);
  return new Date(Date.UTC(year,month+offset*3,0)).toISOString().slice(0,10);
}

function reportByDate(rows) {
  const reports=new Map();
  for(const row of rows) {
    if(!quarterEnd.test(row.date) || !Number.isFinite(row.value))continue;
    if(!reports.has(row.date))reports.set(row.date,new Map());
    reports.get(row.date).set(row.type,row);
  }
  return reports;
}

const ratio=(numerator,denominator)=>Number.isFinite(numerator) && denominator>0 ? 100*numerator/denominator : null;

export function buildFinancialReport(incomeRows,balanceRows) {
  const income=reportByDate(incomeRows),balance=reportByDate(balanceRows);
  const latest=[...income.keys(),...balance.keys()].sort().at(-1);
  if(!latest)return null;
  const previous=quarterOffset(latest,-1),lastYear=quarterOffset(latest,-4);
  const get=(report,key)=>report?.get(key)?.value??null;
  function values(date) {
    const profit=income.get(date), financialPosition=balance.get(date);
    const revenue=get(profit,'Revenue'),grossProfit=get(profit,'GrossProfit'),operatingIncome=get(profit,'OperatingIncome');
    const netIncome=get(profit,'IncomeAfterTaxes')??get(profit,'IncomeAfterTax');
    const assets=get(financialPosition,'TotalAssets'),liabilities=get(financialPosition,'Liabilities'),equity=get(financialPosition,'Equity');
    const priorEquity=get(balance.get(quarterOffset(date,-1)),'Equity');
    const averageEquity=equity>0 && priorEquity>0 ? (equity+priorEquity)/2 : null;
    return {revenue,grossProfit,operatingIncome,netIncome,assets,liabilities,equity,eps:get(profit,'EPS'),
      grossMargin:ratio(grossProfit,revenue),operatingMargin:ratio(operatingIncome,revenue),
      roe:ratio(netIncome,averageEquity),debtRatio:ratio(liabilities,assets)};
  }
  const [now,prior,yearAgo]=[latest,previous,lastYear].map(values);
  const revenueName=income.get(latest)?.get('Revenue')?.origin_name;
  return {latest,previous,lastYear,rows:reportMetrics.map(([key,label,unit])=>({
    label:key==='revenue' && revenueName==='淨收益'?'淨收益':label,
    unit,direction:key==='debtRatio'?-1:['assets','liabilities','equity'].includes(key)?0:1,
    current:now[key],previous:prior[key],lastYear:yearAgo[key]
  }))};
}

export function buildMonthlyRevenue(records) {
  const months=new Map();
  for(const {revenue_year:year,revenue_month:month,revenue,create_time:updated} of records) {
    if(!Number.isInteger(year) || !Number.isInteger(month) || month<1 || month>12 || !Number.isFinite(revenue))continue;
    const key=year*12+month-1;
    const existing=months.get(key);
    if(!existing || (updated??'')>existing.updated)months.set(key,{year,month,revenue,updated:updated??''});
  }
  const growth=(current,base)=>base>0?100*(current-base)/base:null;
  return [...months.keys()].sort((a,b)=>b-a).slice(0,12).map(key=>{
    const {year,month,revenue}=months.get(key);
    return {period:`${year}-${String(month).padStart(2,'0')}`,revenue,
      mom:growth(revenue,months.get(key-1)?.revenue),yoy:growth(revenue,months.get(key-12)?.revenue)};
  });
}

async function monthlyRevenue(stock) {
  const rows=buildMonthlyRevenue(await dataset('TaiwanStockMonthRevenue',stock.symbol,760));
  const source='FinMind 月營收';
  if(!rows.length)return {status:'empty',source,url:reportDocs,message:'資料來源目前沒有此公司的月營收。'};
  return {status:'success',data:rows,asOf:rows[0].period,source,url:reportDocs};
}

async function financials(stock) {
  const results=await Promise.allSettled([
    dataset('TaiwanStockFinancialStatements',stock.symbol,740),
    dataset('TaiwanStockBalanceSheet',stock.symbol,740)
  ]);
  const data=buildFinancialReport(...results.map(result=>result.status==='fulfilled'?result.value:[]));
  const partial=results.some(result=>result.status==='rejected');
  if(!data) {
    if(partial)throw Error('公司財報暫時無法取得。');
    return {status:'empty',source:reportSource,url:reportDocs,message:'資料來源目前沒有此公司的財報。'};
  }
  return {status:partial?'partial':'success',data,asOf:data.latest,source:reportSource,url:reportDocs};
}

async function fundamentals(stock) {
  const symbol=stock.symbol,day=snapshot[stock.venue].directory.date;
  const metrics=[['名稱',stock.name,'',day,'ISIN'],['市場／類別',stock.exchange+' · '+stock.category,'',day,'ISIN'],['產業／分類',stock.industry || stock.category,'',day,'ISIN']];
  const requests=stock.category==='ETF'?[
    dataset('TaiwanStockPrice',symbol,45).then(([r])=>r?[['收盤價',r.close,' '+closeCurrency(stock),r.date],['成交量',r.Trading_Volume,' 受益權單位',r.date]]:[]),
    dataset('TaiwanStockDividendResult',symbol,730).then(rows=>{
      const r=rows.find(row=>row.stock_or_cache_dividend==='息');
      return r?[['最近每單位除息金額',r.stock_and_cache_dividend,' '+closeCurrency(stock),r.date]]:[];
    })
  ]:[
    dataset('TaiwanStockPER',symbol,90).then(([r])=>r?[['本益比',r.PER,' 倍',r.date],['股價淨值比',r.PBR,' 倍',r.date],['殖利率',r.dividend_yield,' %',r.date]]:[]),
    marketCap(stock)
  ];
  const results=await Promise.allSettled(requests);
  for(const result of results)if(result.status==='fulfilled')metrics.push(...result.value.filter(m=>Number.isFinite(m[1])));
  const partial=results.some(r=>r.status==='rejected');
  return {status:partial?'partial':'success',data:{metrics},asOf:day,source:'證券主檔與公開市場資料'};
}

export async function loadResearch(section,stock) {
  if(section==='fundamentals')return fundamentals(stock);
  if(section==='financials')return financials(stock);
  if(section==='monthly')return monthlyRevenue(stock);
  const seen=new Set(),data=[];
  // FinMind accepts a single UTC date per news request.
  for(let daysAgo=0;daysAgo<7 && data.length<4;daysAgo++){
   let rows;
   try {rows=await dataset('TaiwanStockNews',stock.symbol,daysAgo);}
   catch(error){if(data.length)break;throw error;}
   for(const r of rows){
    if(!r.title || !/^https:\/\//i.test(r.link) || seen.has(r.link) || /cmoney\.tw\/forum\//i.test(r.link))continue;
    const date=r.date.length===10?r.date:r.date.replace(' ','T')+'Z';
    if(!Number.isFinite(Date.parse(date)))continue;
    seen.add(r.link);
    data.push({title:r.title,url:r.link,source:r.source,publishedAt:date});
    if(data.length===10)break;
   }
  }
  return {status:data.length?'success':'empty',data,source:'FinMind 個股新聞',asOf:new Date().toISOString(),message:data.length?'':'最近 7 天，來源尚無此代號的新聞報導。'};
}
