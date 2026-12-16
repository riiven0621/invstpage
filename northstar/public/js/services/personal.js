import { findInstrument } from './catalog.js';

export const zones = ['Asia/Taipei','Asia/Tokyo','Asia/Hong_Kong','America/New_York','Europe/London','UTC'];
const now = () => new Date().toISOString();
const requireValue = (ok, message) => { if (!ok) throw new Error(message); };
const nameOf = value => {
  const name = String(value ?? '').trim();
  requireValue(name && [...name].length <= 60, '請輸入 1 至 60 字的名稱。');
  return name;
};
const stockOf = symbol => {
  const stock = findInstrument(symbol);
  requireValue(stock, '請從標的主檔選擇代碼或名稱。');
  return stock;
};
const getAccount = (data, id) => {
  const account = data.accounts.find(item => item.id === id);
  requireValue(account, '找不到這個帳戶，請重新整理清單。');
  return account;
};
export function validQuantity(input, stock) {
  const quantity = Number(input);
  requireValue(Number.isFinite(quantity) && quantity > 0 && Number.isSafeInteger(quantity / stock.quantityStep),
    '持有數量須為大於零的整股數，可輸入 1 股零股，且不可超過安全整數範圍。');
  return quantity;
}

function parseBuyPrice(input) {
  const value = String(input ?? '').trim();
  if (!value) return null;
  const price = Number(value);
  requireValue(/^(?:\d+(?:\.\d{0,6})?|\.\d{1,6})$/.test(value) && price > 0 && price < 1e9,
    '買入價格須大於 0、小於 10 億，最多輸入 6 位小數。');
  return price;
}

export function emptyWorkspace(user) {
  const at = now();
  return {profile:{displayName:user.displayName || user.email || 'Google 使用者',email:user.email ?? '',createdAt:at,updatedAt:at},
    settings:{timezone:'Asia/Taipei',locale:'zh-TW',createdAt:at,updatedAt:at}, accounts:[],watchlist:[]};
}

export function createPersonalService(persistent,current,locks=globalThis.navigator?.locks) {
  const owner = () => {
    const user = current();
    requireValue(user, '請先登入工作區。');
    return user;
  };
  const key = user => 'northstar.user.v1.' + user.uid;
  const load = user => {
    const saved = persistent.getItem(key(user));
    if (saved !== null) return JSON.parse(saved);
    return emptyWorkspace(user);
  };
  async function change(fn) {
    const user = owner();
    const write = () => {
      requireValue(owner().uid === user.uid, '登入身分已變更，請重新操作。');
      const data = load(user);
      const result = fn(data);
      persistent.setItem(key(user), JSON.stringify(data));
      return result;
    };
    return locks ? locks.request(key(user), write) : write();
  }
  return {
    current,
    read() { return load(owner()); },
    ...workspaceActions(change)
  };
}

export function workspaceActions(change) {
  return {
    saveSettings(displayName, timezone) {
      return change(data => {
        requireValue(zones.includes(timezone), '請選擇有效時區。');
        Object.assign(data.profile, {displayName:nameOf(displayName),updatedAt:now()});
        Object.assign(data.settings, {timezone,updatedAt:now()});
      });
    },
    saveAccount(id, name) {
      const accountId = id || crypto.randomUUID();
      return change(data => {
        const clean = nameOf(name);
        if (id) Object.assign(getAccount(data,id), {name:clean,updatedAt:now()});
        else {
          data.accounts.push({id:accountId,name:clean,status:'active',createdAt:now(),updatedAt:now(),holdings:[]});
        }
        return accountId;
      });
    },
    archive(id) { return change(data => Object.assign(getAccount(data,id), {status:'archived',updatedAt:now()})); },
    deleteAccount(id) { return change(data => { getAccount(data,id); data.accounts = data.accounts.filter(a => a.id !== id); }); },
    saveHolding(id,symbol,input,{edit=false,buyPrice}={}) {
      return change(data => {
        const stock = stockOf(symbol), account = getAccount(data,id);
        const quantity = validQuantity(input,stock);
        const price = buyPrice === undefined ? undefined : parseBuyPrice(buyPrice);
        const existing = account.holdings.find(h => h.symbol === symbol);
        if (edit) {
          requireValue(existing, '找不到這筆持倉。');
          Object.assign(existing,{quantity,updatedAt:now()});
          if (price === null) delete existing.buyPrice;
          else if (price !== undefined) existing.buyPrice = price;
        } else {
          requireValue(account.status === 'active', '封存帳戶無法新增持倉。');
          requireValue(!existing,'此帳戶已有這個標的，請使用編輯持倉調整數量。');
          const holding = {id:'TW-'+symbol,market:'TW',symbol,instrumentName:stock.name,quantity,createdAt:now(),updatedAt:now()};
          if (price != null) holding.buyPrice = price;
          account.holdings.push(holding);
        }
      });
    },
    removeHolding(id,symbol) { return change(data => {
      const account = getAccount(data,id);
      requireValue(account.holdings.some(h => h.symbol === symbol),'找不到這筆持倉。');
      account.holdings = account.holdings.filter(h => h.symbol !== symbol);
    }); },
    setWatch(symbol, enabled) { return change(data => {
      if (!enabled) data.watchlist = data.watchlist.filter(item => item.symbol !== symbol);
      else if (!data.watchlist.some(item => item.symbol === symbol)) {
        const stock=stockOf(symbol);
        data.watchlist.push({id:'TW-'+symbol,symbol,market:'TW',instrumentName:stock.name,createdAt:now(),sortOrder:(data.watchlist.at(-1)?.sortOrder ?? -1)+1});
      }
    }); }
  };
}
