const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises'), os = require('node:os'), path = require('node:path');
const { _electron } = require('playwright');
const { expect } = require('@playwright/test');

test('long tables retain readable rows, plain images stay Markdown, and immediate save flushes typing', { timeout: 45000 }, async () => {
 const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'markdoc-regressions-'));
 const env = { ...process.env, MARKDOC_TEST_USER_DATA: folder, MARKDOC_TEST_HIDDEN: '1' }; delete env.ELECTRON_RUN_AS_NODE;
 let app;
 try {
  const file = path.join(folder, 'long.md');
  await fs.writeFile(file, '# Regression\n\n![description](image.png)\n\n| A | B |\n| --- | --- |\n' + Array.from({length: 65}, (_, i) => `| Row ${i} | value |`).join('\n'));
  app = await _electron.launch({ args: [path.resolve(__dirname, '..'), file], env });
  const page = await app.firstWindow(); await expect(page.locator('.tiptap tr:not(.page-break)')).toHaveCount(66);
  await expect.poll(() => page.locator('.page-break[data-table]').count()).toBeGreaterThan(0);
  const layout = await page.locator('.tiptap tr:not(.page-break)').evaluateAll(rows => {
   const root = document.querySelector('.tiptap').getBoundingClientRect();
   const css = getComputedStyle(document.documentElement), height = parseFloat(css.getPropertyValue('--page-height')), margin = parseFloat(css.getPropertyValue('--page-margin'));
   return rows.map(row => { const r = row.getBoundingClientRect(); return {font: parseFloat(getComputedStyle(row.cells[0]).fontSize), y: ((r.top-root.top + .1) % (height+24)), height:r.height, capacity:height-2*margin}; });
  });
  assert.ok(layout.every(r => r.font >= 12 && r.y + r.height <= r.capacity + 3), JSON.stringify(layout));
  await app.evaluate(({dialog}) => { dialog.showMessageBox = async () => ({response:1}); });
  await page.locator('.tiptap h1').click(); await page.keyboard.press('End'); await page.keyboard.type(' immediate');
  await app.evaluate(({Menu}) => Menu.getApplicationMenu().items[0].submenu.items.find(i => i.label === '저장').click());
  await expect.poll(() => fs.readFile(file, 'utf8')).toContain('immediate');
  const saved = await fs.readFile(file, 'utf8'); assert.match(saved, /!\[description\]\(<image.png>\)/); assert.doesNotMatch(saved, /<img/);
  const second = path.join(folder, 'second.md'); await fs.writeFile(second, '# Forwarded');
  const forwarded = app.waitForEvent('window', { timeout: 15000 });
  const exit = await new Promise((resolve, reject) => { const child = require('node:child_process').spawn(require('electron'), [path.resolve(__dirname, '..'), second], {env, windowsHide:true}); child.on('error', reject); child.on('exit', resolve); });
  assert.equal(exit, 0);
  await expect((await forwarded).locator('.tiptap h1')).toHaveText('Forwarded');
  await expect(page.locator('.tiptap h1')).toHaveText('Regression immediate');
 } finally { if (app) await app.close(); await fs.rm(folder, {recursive:true,force:true,maxRetries:10,retryDelay:100}); }
});
