export const exchanges = {TWSE:'臺灣證券交易所', TPEX:'證券櫃檯買賣中心'};
export function reportURL(exchange,kind,date) {
  const compact=date.replaceAll('-','');
  if(exchange==='TWSE') {
    const endpoints={
      quotes:'afterTrading/MI_INDEX?type=ALLBUT0999&date=',
      shares:'fund/T86?selectType=ALLBUT0999&date=',
      amounts:'fund/BFI82U?type=day&dayDate='
    };
    return 'https://www.twse.com.tw/rwd/zh/'+endpoints[kind]+compact+'&response=json';
  }
  const endpoints={quotes:'afterTrading/dailyQuotes',shares:'insti/dailyTrade',amounts:'insti/summary'};
  return 'https://www.tpex.org.tw/www/zh-tw/'+endpoints[kind]+'?type=Daily&sect=EW&date='+encodeURIComponent(date.replaceAll('-','/'))+'&response=json';
}
