// Exercise the packaged panel in a disposable browser, with a synthetic
// ONLYOFFICE host and the real stdio bridge. Never load a personal profile.
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join,dirname,resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { chromium } from 'playwright-core';
import { unzipSync } from 'fflate';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { connect } from './production.mjs';

const root=await mkdtemp(join(tmpdir(),'clippendence-panel-'));
const ui=join(root,'ui');
const config=process.env.CHROME_PATH ? {executablePath:process.env.CHROME_PATH} : {channel:'chrome'};
const axe=createRequire(import.meta.url).resolve('axe-core/axe.min.js');
const server=resolve('dist/clippendence-day.mjs');
const entries=unzipSync(await readFile('dist/Clippendence-Day.plugin'));
const languages=['en','fr','es','de','pt','ja','zh'];
const samples=process.argv.includes('--screenshots');
const issues=new Set();
let browser, client;
try {
  for(const [file,bytes] of Object.entries(entries)) {
    assert.match(file,/^(?:[\w-]+\/)*[\w@-][\w@.-]*\.[a-z0-9]+$/);
    const dest=join(ui,file);
    await mkdir(dirname(dest),{recursive:true});
    await writeFile(dest,bytes);
  }
  await mkdir(join(root,'v1'));
  await writeFile(join(root,'v1/plugins.js'), 'window.Asc={plugin:{info:{editorType:"word",lang:"en"}}}');
  browser=await chromium.launch({...config,headless:true});
  const page=await browser.newPage({viewport:{width:370,height:900}});
  page.on('pageerror',e=>issues.add(e.message));
  await page.goto(pathToFileURL(join(ui,'index.html')).href);
  await page.addScriptTag({path:axe});
  await page.evaluate(async()=>{
    const host=window.Asc.plugin;
    host.callCommand=(_f,_c,_r,done)=>done('Quarterly review.docx');
    host.executeMethod=(method,args,done)=>done(method==='GetSelectedText'?'The launch is scheduled for Monday.':method==='GetSelectionType'?'text':true);
    await host.init();
  });
  async function check(theme,lang,width,scan) {
    await page.setViewportSize({width,height:940});
    const result=await page.evaluate(async({theme,lang,scan})=>{
      const {plugin}=window.Asc;
      plugin.info.lang=lang;
      plugin.onTranslate();
      plugin.onThemeChanged({type:theme});
      const rules=scan?(await window.axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa']}})).violations:[];
      return {locale:document.documentElement.lang,overflow:document.documentElement.scrollWidth>innerWidth,
        rules:rules.map(x=>x.id+' '+x.nodes.map(n=>n.target.join(' ')).join(', '))};
    },{theme,lang,scan});
    assert.ok(result.locale.startsWith(lang));
    if(result.overflow)issues.add('Overflow '+lang+' '+width);
    for(const rule of result.rules)issues.add(theme+' '+rule);
  }
  for (const lang of languages) for(const theme of ['light','dark']) await check(theme,lang,246,lang==='en');
  await check('light','en',370,true);
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(()=>document.activeElement.tagName),'SUMMARY');
  await page.locator('#diagnose').click();
  await page.locator('#diagnostics').waitFor({state:'visible'});
  await page.evaluate(()=>window.scrollTo(0,0));
  if(samples) await page.screenshot({path:'dist/sidebar-pairing.png',fullPage:true});
  process.env.CLIPPENDENCE_TEST_SERVER=server;
  const probe=createServer().listen(0,'127.0.0.1');
  await once(probe,'listening');
  const port=String(probe.address().port);
  await new Promise(resolve=>probe.close(resolve));
  const connection=await connect(join(root,'profile'),{CLIPPENDENCE_DISCOVERY_PORT:port},'Demo assistant');
  client=connection.client;
  const {call}=connection;
  await page.locator('#code').fill((await call('get_pairing_code')).code);
  await page.locator('#connect').click();
  await page.locator('#connected').waitFor({state:'visible',timeout:6000});
  const {documents:[doc]}=await call('list_documents');
  assert.equal((await call('read_selection',{id:doc.id})).text,'The launch is scheduled for Monday.');
  assert.equal((await call('write_text',{id:doc.id,text:'We launch Monday.'})).applied,true);
  await page.locator('#history summary').click();
  await page.locator('#diagnose').click();
  await page.evaluate(()=>window.scrollTo(0,0));
  await page.waitForFunction(()=>document.getElementById('diagnostics').textContent.includes('Local clients found'),null,{timeout:4000});
  await page.mouse.move(0,0);
  await check('dark','en',370,true);
  if(samples) await page.screenshot({path:'dist/sidebar-live.png',fullPage:true});
  const examples = page.locator('#examples summary');
  await examples.focus();
  await page.keyboard.press('Enter');
  await page.locator('#examples[open]').waitFor({state:'visible'});
  if(samples) await page.screenshot({path:'dist/sidebar-examples.png',fullPage:true});
  for(const lang of languages) for(const theme of ['light','dark']) await check(theme,lang,246,lang==='en');
  await page.locator('#disconnect').click();
  assert.deepEqual([...issues],[]);
  console.log('Passed keyboard, overflow, 7 locales × 2 themes × 2 states, WCAG A/AA scans and a real MCP edit against the simulated editor.');
} finally {
  await browser?.close();
  await client?.close();
  await rm(root,{recursive:true,force:true,maxRetries:3});
}
