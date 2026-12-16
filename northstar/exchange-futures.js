const api = 'https://mis.taifex.com.tw/futures/api/';
const venue = 'https://mis.taifex.com.tw/futures/';
const dayMs = 86400000;
const contracts = /^TXF([A-L]\d)-(F|M)$/;
const sessions = [
  {name:'day', market:'0', suffix:'F'},
  {name:'night', market:'1', suffix:'M'}
];

async function request(method, body) {
  const response = await fetch(api + method, {
    method:'POST', headers:{'Content-Type':'application/json', Referer:venue},
    body:JSON.stringify(body), signal:AbortSignal.timeout(6500)
  });
  if (!response.ok) throw new Error('期交所暫時無法連線');
  const output = await response.json();
  if (output.RtCode !== '0') throw new Error('期交所尚未提供行情');
  return output.RtData;
}

function wallTime(day, time) {
  if (!/^\d{8}$/.test(day) || !/^(?:[01]\d|2[0-3])[0-5]\d(?:[0-5]\d)?$/.test(time)) return NaN;
  const isoDay = day.replace(/^(....)(..)(..)$/, '$1-$2-$3');
  return Date.parse(`${isoDay}T${time.slice(0,2)}:${time.slice(2,4)}:${time.slice(4) || '00'}+08:00`);
}

export function normalizeFuturesSession(data, type, now = Date.now()) {
  const date = data?.Quote?.CDate;
  const hours = data?.Info?.Sessions?.[0];
  if (!hours) return null;
  let start = wallTime(date, hours.Start);
  let end = wallTime(date, hours.End);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
  const overnight = end < start;
  if (overnight) end += dayMs;
  const rows = new Map();
  for (const tick of data.Ticks ?? []) {
    let time = wallTime(date, tick[0]);
    if (overnight && time < start) time += dayMs;
    const price = Number(tick[4]);
    if (time >= start && time <= end && Number.isFinite(price) && price > 0) rows.set(time, price);
  }
  let points = [...rows].sort(([a],[b]) => a-b);
  if (overnight && points.at(-1)?.[0] > now + 120000 && points.some(([time])=>time >= start + 9*3600000)) {
    start -= dayMs;
    end -= dayMs;
    points = points.map(([time,price])=>[time-dayMs,price]);
  }
  points = points.filter(([time])=>time <= now + 120000);
  return {type, start, end, reference:Number(data.Quote.CRefPrice) || null, points};
}

const marketList = async session => {
  const data = await request('getQuoteList', {
    MarketType:session.market, SymbolType:'F', KindID:'1', CID:'TXF', ExpireMonth:'',
    RowSize:'全部', PageNo:'', SortColumn:'', AscDesc:'A'
  });
  return (data.QuoteList ?? []).filter(row => contracts.exec(row.SymbolID)?.[2] === session.suffix);
};

function latestTrade(list, overnight = false) {
  const row = list[0];
  if (!(Number(row?.CLastPrice) > 0)) return NaN;
  const time = wallTime(row.CDate, row.CTime);
  const next = time + dayMs;
  return overnight && Number(row.CTime?.slice(0,2)) < 6 && next <= Date.now() + 120000 ? next : time;
}

let cached, inFlight, fetchedAt = 0;
export async function exchangeFutures() {
  if (cached && Date.now() - fetchedAt < 25000) return cached;
  inFlight ??= (async () => {
    const [day, night] = await Promise.all(sessions.map(session=>marketList(session).catch(()=>[])));
    const nightTime = latestTrade(night,true), dayTime = latestTrade(day);
    const selectNight = Number.isFinite(nightTime) && (!Number.isFinite(dayTime) || nightTime > dayTime);
    const front = (selectNight ? night[0] : day[0]) ?? night[0];
    if (!front) throw new Error('暫無台指期行情');
    const contract = contracts.exec(front.SymbolID)[1];
    const charts = await Promise.all(sessions.map(async session => {
      const symbol = `TXF${contract}-${session.suffix}`;
      try {
        const data = await request('getChartData1M', {SymbolID:symbol});
        return normalizeFuturesSession(data,session.name);
      } catch {
        return null;
      }
    }));
    const available = charts.filter(chart=>chart?.points.length)
      .sort((a,b)=>a.points.at(-1)[0]-b.points.at(-1)[0]);
    const latest = available.at(-1);
    if (!latest) throw new Error('暫無台指期分時資料');
    const [time,price] = latest.points.at(-1);
    const visible = available.filter(chart=>chart.end > time - dayMs);
    const month = contract.charCodeAt(0) - 64;
    const marketYear = Number(new Intl.DateTimeFormat('en',{year:'numeric',timeZone:'Asia/Taipei'}).format(new Date(time)));
    const year = marketYear + (Number(contract[1]) - marketYear % 10 + 10) % 10;
    fetchedAt = Date.now();
    cached = {contract:`${year}/${String(month).padStart(2,'0')}`, sessions:visible, time, price, reference:latest.reference, type:latest.type};
    return cached;
  })().finally(()=>{inFlight=undefined;});
  return inFlight;
}
