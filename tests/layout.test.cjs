const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises'), os = require('node:os'), path = require('node:path');
const { _electron } = require('playwright');

test('long paragraphs grow vertically at A4 width despite a legacy Letter setting', { timeout: 30000 }, async () => {
 const folder = await fs.mkdtemp(path.join(os.tmpdir(),'markdoc-layout-'));
 const env={...process.env,MARKDOC_TEST_USER_DATA:folder,MARKDOC_TEST_HIDDEN:'1'};delete env.ELECTRON_RUN_AS_NODE;
 let app;
 try {
  await fs.writeFile(path.join(folder,'settings.json'),JSON.stringify({paper:'Letter'}));
  app=await _electron.launch({args:[path.resolve(__dirname,'..')],env});app.process().stdout.on('data',()=>{});app.process().stderr.on('data',()=>{});
  const page=await app.firstWindow();await page.waitForSelector('.tiptap');await page.evaluate(()=>document.fonts.ready);
  const file=path.join(folder,'long.md');await fs.writeFile(file,'긴 문단 페이지 경계 테스트입니다. Hello world. '.repeat(300));
  await app.evaluate(({dialog,Menu},file)=>{dialog.showErrorBox=()=>{};dialog.showMessageBox=async()=>({response:1});dialog.showOpenDialog=async()=>({canceled:false,filePaths:[file]});Menu.getApplicationMenu().items[0].submenu.items.find(i=>i.label==='열기…').click();},file);
  await page.waitForFunction(()=>document.querySelector('.tiptap').textContent.includes('긴 문단'));
  const surface = await page.locator('#document-surface').boundingBox();
  assert.ok(Math.abs(surface.width - 210 * 96 / 25.4) < .1);
  assert.ok(surface.height > 3 * 297 * 96 / 25.4);
  assert.equal(await page.locator('.page-sheet,.page-break,.page-margin-mask,#paper').count(),0);
  assert.doesNotMatch(await page.innerText('#statistics'), /쪽/);
  const gaps = await page.evaluate(() => {
   const range = document.createRange();
   range.selectNodeContents(document.querySelector('.tiptap p'));
   const lines = Array.from(range.getClientRects());
   return lines.slice(1).map((r,i) => r.top - lines[i].bottom);
  });
  assert.ok(gaps.length > 100 && gaps.every(gap => gap < 20));
 } finally {if(app)await app.close();await fs.rm(folder,{recursive:true,force:true,maxRetries:10,retryDelay:100});}
});
