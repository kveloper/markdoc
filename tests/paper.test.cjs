const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises'), os = require('node:os'), path = require('node:path');
const { _electron } = require('playwright');
const { expect } = require('@playwright/test');

test('saved dark mode and live toggles cover the full paper, text and caret in every window', { timeout: 45000 }, async () => {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'markdoc-paper-'));
  const env = { ...process.env, MARKDOC_TEST_USER_DATA: folder, MARKDOC_TEST_HIDDEN: '1' };
  delete env.ELECTRON_RUN_AS_NODE;
  const file = path.join(folder, 'paper.md');
  const source = '# 제목\n\n본문\n\n| 열 |\n| --- |\n| 값 |\n\n' + '~~~\ncode\n~~~\n\n' + '긴 문서\n\n'.repeat(80);
  await fs.writeFile(file, source);
  await fs.writeFile(path.join(folder, 'settings.json'), JSON.stringify({ dark: true }));
  let app;
  try {
    const launch = process.env.MARKDOC_TEST_PACKAGED
      ? { executablePath: path.resolve('release/win-unpacked/Markdoc.exe'), args: [file] }
      : { args: [path.resolve(__dirname, '..'), file] };
    app = await _electron.launch({ ...launch, env });
    const first = await app.firstWindow();
    await expect(first.locator('.tiptap h1')).toHaveText('제목');
    const check = async (page, dark) => {
      const paper = dark ? 'rgb(36, 36, 36)' : 'rgb(255, 255, 255)';
      const ink = dark ? 'rgb(255, 255, 255)' : 'rgb(0, 0, 0)';
      await expect(page.locator('html')).toHaveAttribute('data-theme', dark ? 'dark' : 'light');
      for (const selector of ['#document-surface', '#editor', '.document-body']) {
        await expect(page.locator(selector)).toHaveCSS('background-color', paper);
        await expect(page.locator(selector)).toHaveCSS('color', ink);
      }
      await expect(page.locator('.document-body p').last()).toHaveCSS('caret-color', ink);
    };
    await check(first, true);
    await expect(first.locator('.tiptap th')).toHaveCSS('background-color', 'rgb(51, 51, 51)');
    await expect(first.locator('.tiptap pre')).toHaveCSS('background-color', 'rgb(51, 51, 51)');
    const opened = app.waitForEvent('window');
    await first.keyboard.press('Control+n');
    const second = await opened;
    await check(second, true);
    for (const dark of [false, true]) {
      await app.evaluate(({ Menu }) => Menu.getApplicationMenu().items[2].submenu.items.find(item => item.label === '다크 모드').click());
      await check(first, dark);
      await check(second, dark);
    }
    const snapshot = await first.evaluate(() => window.markdoc.initial());
    assert.equal(snapshot.text, source);
    assert.equal(snapshot.dirty, false);
    assert.equal((await fs.readFile(file, 'utf8')), source);
  } finally {
    if (app) await app.close();
    await fs.rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});
