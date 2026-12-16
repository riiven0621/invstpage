import assert from 'node:assert/strict';
import snapshot from '../public/data/exchange.js';
import { createRequire } from 'node:module';
import path from 'node:path';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLAYWRIGHT_PATH || 'playwright');
const base=process.env.PREVIEW_URL || 'http://127.0.0.1:4173/';
const channel=process.env.BROWSER_CHANNEL || 'chrome';
const browser=await chromium.launch({channel,headless:true});
const log=[];
try {
  for(const width of [1440,360]) {
    const context=await browser.newContext({viewport:{width,height:900}});
    // Substitute the Firebase adapter only in this isolated browser test context.
    await context.route('**/services/firebase-personal.js',route=>route.fulfill({contentType:'text/javascript',body:[
      "import { createPersonalService } from './personal.js';",
      "export function createFirebasePersonalService(changed) {",
      "  const current = () => JSON.parse(sessionStorage.getItem('fixture-user'));",
      "  return { ...createPersonalService(localStorage, current), ready: () => true,",
      "    async signIn() {",
      "      const uid = sessionStorage.getItem('fixture-next');",
      "      sessionStorage.setItem('fixture-user', JSON.stringify({uid, displayName: uid, email: uid + '@example.test'}));",
      "      changed(true);",
      "    },",
      "    async signOut() { sessionStorage.removeItem('fixture-user'); changed(true); }",
      "  };",
      "}"
    ].join('\n') }));
    const page=await context.newPage();
    page.setDefaultTimeout(6000);
    page.on('pageerror',error=>log.push(error.message));
    const click=async(name,root=page)=>root.getByRole('button',{name,exact:true}).first().click();
    const modal=page.locator('dialog[open]');
    async function layout() {
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'頁面超出 '+width+'px');
      if(process.env.SCREENSHOT_DIR) {
        const view=page.url().split('#/').pop().split('/')[0];
        await page.screenshot({path:path.join(process.env.SCREENSHOT_DIR,channel+'-'+width+'-'+view+'.png')});
      }
    }
    async function nav(name) {
      if(width<761) await click('開啟導覽');
      await page.getByRole('navigation',{name:'主要導覽'}).getByRole('link',{name,exact:true}).click();
    }
    async function signIn(uid) {
      await page.evaluate(uid=>sessionStorage.setItem('fixture-next',uid),uid);await click('使用 Google 登入');
      await page.getByRole('heading',{name:'研究總覽',exact:true}).waitFor();
    }
    async function research(query) {
      const search=page.getByRole('combobox',{name:'全站搜尋'});
      await search.fill(query);await search.press('ArrowDown');await search.press('Enter');
      await page.locator('.research-card').first().waitFor();
    }
    await page.goto(base+'#/settings');
    await page.getByRole('heading',{name:'登入工作區'}).waitFor();
    assert.ok(page.url().endsWith('#/login'));await layout();
    await click('隱私說明');await modal.getByText(/儲存在 Firestore/).waitFor();await page.keyboard.press('Escape');
    await click('資料來源');await modal.getByText(/收盤價與三大法人/).waitFor();await click('關閉',modal);
    await signIn('demo-a');await layout();
    assert.equal(await page.locator('#main [data-action=search]').count(),0);
    const flow=page.locator('.flow-panel');
    await flow.getByLabel('市場').selectOption('TPEX');
    const latest=snapshot.TPEX.history.find(d=>d.amounts);
    const foreignNet=latest.amounts[0][0]-latest.amounts[0][1];
    assert.equal((await flow.locator('tbody tr').first().locator('td').last().textContent()).replaceAll(',',''),(foreignNet>0?'+':'')+foreignNet);
    await flow.getByLabel('交易日').selectOption({index:1});
    assert.ok((await flow.getByRole('link').getAttribute('href')).includes('summary'));
    await research('長榮');await page.getByRole('heading',{name:/長榮 2603/}).waitFor();
    await page.locator('.flow-panel tbody').waitFor();
    await nav('研究總覽');
    await page.getByRole('heading',{name:'還沒有追蹤標的'}).waitFor();
    const search=page.getByRole('combobox',{name:'全站搜尋'});
    await search.fill('找不到的標的');await page.getByText(/查無相符標的/).waitFor();
    await research('台積');await layout();
    const asNumber=text=>Number(text.replaceAll(',','').replace('TWD','').trim());
    assert.ok(asNumber(await page.locator('[data-block=quote] .quote>b').innerText())>0);
    await page.getByRole('img',{name:/日 K 線/}).waitFor({timeout:16000});
    const study=page.getByRole('combobox',{name:'技術指標',exact:true});
    assert.deepEqual(await study.locator('option').evaluateAll(options=>options.map(option=>option.value)),
      ['kd','macd','rsi','ma','boll','roc']);
    await study.selectOption('macd');
    await page.getByRole('img',{name:'MACD（12, 26, 9）'}).waitFor();
    const period=page.getByLabel('顯示期間');
    await period.selectOption('30');
    assert.equal(await page.locator('.technical-plots svg').first().locator('rect').count(),30);
    await layout();
    await flow.getByLabel('交易日').selectOption({index:1});
    const stockDate=await flow.getByLabel('交易日').inputValue();
    const stockPair=snapshot.TWSE.history.find(d=>d.date===stockDate).shares['2330'][0];
    assert.equal(asNumber(await flow.locator('tbody tr').first().locator('td').last().textContent()),stockPair[0]-stockPair[1]);
    await page.getByRole('link',{name:'原文'}).first().waitFor();
    assert.match(await page.getByRole('link',{name:'原文'}).first().getAttribute('href'),/^https:\/\//);
    await click('加入追蹤');await page.getByRole('button',{name:'移出追蹤'}).waitFor();
    await click('加入持倉');await modal.getByLabel('帳戶名稱').fill('驗收帳戶');
    await click('建立帳戶',modal);await modal.getByLabel('持有數量（股）').fill('0.5');
    await click('儲存持倉',modal);
    assert.equal(await modal.locator('#quantity').evaluate(el=>el.validity.valid),false);
    await modal.locator('#quantity').fill('17');await click('儲存持倉',modal);
    await page.getByText('持有 17 股',{exact:true}).waitFor();await layout();
    await click('編輯',page.locator('.holding-row'));await modal.locator('#quantity').fill('19');await click('儲存持倉',modal);
    await page.getByText('持有 19 股',{exact:true}).waitFor();
    await click('編輯',page.locator('.account-head'));await modal.getByLabel('帳戶名稱').fill('更新名稱');await click('儲存變更',modal);
    await page.getByRole('heading',{name:'更新名稱'}).waitFor();
    await click('新增持倉');await modal.getByRole('combobox',{name:'台股標的'}).fill('8299');
    await modal.getByRole('listbox').getByRole('option',{name:/8299/}).click();await modal.locator('#quantity').fill('1');await click('儲存持倉',modal);
    const missing=page.locator('.holding-row').filter({hasText:'8299'});
    await missing.locator('.quote>b').waitFor();
    await missing.getByText('持有 1 股',{exact:true}).waitFor();
    await click('移除',missing);await click('取消',modal);assert.equal(await missing.count(),1);
    await click('移除',missing);await click('確認移除',modal);await missing.waitFor({state:'detached'});
    await nav('追蹤清單');await page.locator('.list-row').getByText('台積電').waitFor();await layout();
    await nav('設定');await layout();
    await page.getByLabel('顯示名稱').fill('測試使用者');await page.getByLabel('顯示時區').selectOption('UTC');
    await click('儲存設定');await page.getByText('目前以 測試使用者 登入。').waitFor();
    await page.reload();await page.getByText('目前以 測試使用者 登入。').waitFor();
    await click('登出工作區');await signIn('demo-b');await nav('我的持倉');
    await page.getByRole('heading',{name:'還沒有持倉'}).waitFor();
    await nav('追蹤清單');await page.getByRole('heading',{name:'還沒有追蹤標的'}).waitFor();
    await nav('設定');await click('登出工作區');await signIn('demo-a');
    await nav('我的持倉');await page.getByText('持有 19 股',{exact:true}).waitFor();
    await click('封存');await click('確認封存',modal);
    await page.locator('.account-head').getByText('已封存',{exact:true}).waitFor();
    assert.equal(await page.getByRole('button',{name:'新增持倉'}).count(),0);
    await click('刪除');await modal.getByText(/全部 1 筆持倉/).waitFor();await click('取消',modal);
    await nav('追蹤清單');await click('移除');await click('確認移除',modal);
    await page.getByRole('heading',{name:'還沒有追蹤標的'}).waitFor();
    for(const [fault,label] of [['timeout','讀取失敗'],['auth','讀取失敗'],['rate','讀取失敗'],['empty','目前無資料'],['stale','資料過期']]) {
      await page.goto(base+'?mock-quote='+fault+'#/stock/2330');
      const q=page.locator('[data-block=quote]'),n=page.locator('[data-block=news]');
      await q.getByText(label,{exact:true}).waitFor();await n.getByRole('link',{name:'原文'}).first().waitFor();
      const initialNews=await n.innerHTML();
      await click('重試',q);await q.locator('.quote>b').waitFor();
      assert.equal(await n.innerHTML(),initialNews);
    }
    await context.setOffline(true);await page.locator('[data-block=quote]').getByText('快取資料',{exact:true}).waitFor();
    await nav('我的持倉');await page.getByText('持有 19 股',{exact:true}).waitFor();
    await context.setOffline(false);
    await click('刪除');await click('確認刪除',modal);await page.getByRole('heading',{name:'還沒有持倉'}).waitFor();
    await context.close();console.log(channel+' '+width+'px — 六頁操作、隔離、驗證、故障與離線通過');
  }
  assert.deepEqual(log,[]);console.log('無頁面執行錯誤');
} finally {await browser.close();}
