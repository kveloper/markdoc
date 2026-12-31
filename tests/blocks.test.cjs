const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises'), os = require('node:os'), path = require('node:path');
const { _electron } = require('playwright');
const { expect } = require('@playwright/test');

test('long code and quote blocks remain continuous; code uses embedded D2Coding', { timeout: 30000 }, async () => {
 const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'markdoc-blocks-'));
 const env = { ...process.env, MARKDOC_TEST_USER_DATA: folder, MARKDOC_TEST_HIDDEN: '1' }; delete env.ELECTRON_RUN_AS_NODE;
 let app;
 try {
  app = await _electron.launch({ args: [path.resolve(__dirname, '..')], env });
  app.process().stdout.on('data', () => {}); app.process().stderr.on('data', () => {});
  await app.evaluate(({ dialog }) => { dialog.showMessageBox = async () => ({ response: 1 }); dialog.showErrorBox = () => {}; });
  const page = await app.firstWindow(); await page.waitForSelector('.tiptap');
  const open = async text => {
   const file = path.join(folder, 'blocks.md'); await fs.writeFile(file, text);
   await app.evaluate(({ dialog, Menu }, file) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] }); Menu.getApplicationMenu().items[0].submenu.items.find(item => item.label === '열기…').click(); }, file);
   await page.waitForSelector(text.startsWith('```') ? '.tiptap pre' : '.tiptap blockquote');
   await page.evaluate(() => document.fonts.ready);
  };
  const continuous = async selector => {
   await expect(page.locator(selector)).toHaveCount(1);
   assert.ok((await page.locator(selector).boundingBox()).height > 2 * 297 * 96 / 25.4);
   await expect(page.locator('.page-break,.page-margin-mask')).toHaveCount(0);
  };
  const code = '```python\n' + Array.from({ length: 130 }, (_, i) => `print("line ${i} / 한글")`).join('\n') + '\n```\n\nAfter the code block.';
  await open(code);
  assert.equal(await page.locator('.tiptap pre code').evaluate(node => getComputedStyle(node).fontFamily), 'CodeFace, monospace');
  assert.ok(await page.evaluate(() => document.fonts.check('16px CodeFace')));
  await continuous('.tiptap pre');
  await expect(page.locator('.tiptap pre')).toContainText('line 129');
  const pdf = path.join(folder, 'code.pdf');
  await app.evaluate(({ dialog, Menu }, file) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: file }); Menu.getApplicationMenu().items[0].submenu.items.find(item => item.label === 'PDF로 저장…').click(); }, pdf);
  await page.click('#print-confirm');
  assert.ok(parseInt((await page.textContent('#preview-count')).split('/')[1]) >= 3);
  await expect.poll(async () => fs.readFile(pdf).then(buffer => buffer.toString('latin1')).catch(() => ''), { timeout: 15000 }).toContain('D2Coding');
  await open(Array.from({ length: 75 }, (_, i) => `> Quote ${i} / 인용문 테스트\n>`).join('\n') + '\n\nAfter the quote.');
  await continuous('.tiptap blockquote');
  await app.evaluate(({ Menu }) => Menu.getApplicationMenu().items.find(item => item.label === '설정').submenu.items.find(item => item.label === '다크 모드').click());
  await continuous('.tiptap blockquote');
 } finally { if (app) await app.close(); await fs.rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); }
});
