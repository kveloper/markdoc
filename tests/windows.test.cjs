const { test } = require('node:test');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { _electron } = require('playwright');
const { expect } = require('@playwright/test');

test('editor windows keep independent documents, recovery copies and close actions', { timeout: 60000 }, async () => {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'markdoc-windows-'));
  const env = { ...process.env, MARKDOC_TEST_USER_DATA: folder, MARKDOC_TEST_HIDDEN: '1' };
  delete env.ELECTRON_RUN_AS_NODE;
  const app = await _electron.launch({ args: [path.resolve(__dirname, '..')], env });
  try {
    await app.evaluate(({ dialog }) => { dialog.showMessageBox = async () => ({ response: 1 }); });
    const first = await app.firstWindow();
    await first.locator('.tiptap').fill('First');
    const next = app.waitForEvent('window');
    await first.keyboard.press('Control+n');
    const second = await next;
    await second.locator('.tiptap').fill('Second');
    for (const page of [first, second]) {
      await page.evaluate(async () => window.markdoc.autosave((await window.markdoc.initial()).text));
    }
    const copies = async () => Promise.all((await fs.readdir(folder)).filter(n => /^unsaved-recovery-.*\.md$/.test(n))
      .map(async n => (await fs.readFile(path.join(folder, n), 'utf8')).trim()));
    await expect.poll(copies).toEqual(expect.arrayContaining(['First', 'Second']));
    const secondWindow = await app.browserWindow(second);
    await secondWindow.evaluate(win => win.close());
    await expect.poll(copies).toEqual(['First']);
    await expect(first.locator('.tiptap')).toHaveText('First');
    const file = path.join(folder, 'example.md');
    await fs.writeFile(file, '# Example');
    await app.evaluate(({ dialog }, file) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] });
    }, file);
    const opened = app.waitForEvent('window');
    await first.keyboard.press('Control+Shift+o');
    await expect((await opened).locator('.tiptap h1')).toHaveText('Example');
    await expect(first.locator('.tiptap')).toHaveText('First');
  } finally {
    await app.close();
    await fs.rm(folder, { recursive: true, force: true });
  }
});
