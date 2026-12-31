const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises'), os = require('node:os'), path = require('node:path');
const { _electron } = require('playwright');
const { expect } = require('@playwright/test');

test('preview and PDF preserve body styles and six independent headings with embedded icons', { timeout: 90000 }, async () => {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'markdoc-print-'));
  const env = { ...process.env, MARKDOC_TEST_USER_DATA: folder, MARKDOC_TEST_HIDDEN: '1' };
  delete env.ELECTRON_RUN_AS_NODE;
  const file = path.join(folder, 'document.md'), icon = path.join(folder, 'test.png');
  const theme = path.join(folder, 'test.mdtheme'), pdf = path.join(folder, 'test.pdf');
  const source = Array.from({ length: 6 }, (_, i) => '#'.repeat(i + 1) + ' Heading 제목 ' + (i + 1)).join('\n\n') + '\n\nBody\n'.repeat(80);
  await fs.writeFile(file, source);
  await fs.writeFile(path.join(folder, 'settings.json'), JSON.stringify({ paper: 'Letter', typography: { body: 13, lineHeight: 1.4 } }));
  let app;
  try {
    const launch = process.env.MARKDOC_TEST_PACKAGED
      ? { executablePath: path.resolve('release/win-unpacked/Markdoc.exe'), args: [file] }
      : { args: [path.resolve(__dirname, '..'), file] };
    app = await _electron.launch({ ...launch, env });
    const page = await app.firstWindow();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', msg => { if (msg.type() === 'error') console.error(msg.text()); });
    await expect(page.locator('.tiptap h6')).toHaveText('Heading 제목 6');
    const png = await page.evaluate(() => {
      const c = document.createElement('canvas');
      c.width = c.height = 64;
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#00ff00'; ctx.fillRect(0, 0, 64, 64);
      return c.toDataURL().split(',')[1];
    });
    await fs.writeFile(icon, Buffer.from(png, 'base64'));
    const choose = target => app.evaluate(({ dialog }, target) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: target });
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [target] });
      dialog.showMessageBox = async () => ({ response: 1 });
    }, target);
    await choose(icon);
    await app.evaluate(({ app }) => {
      app.on('browser-window-created', (_event, win) => {
        const print = win.webContents.printToPDF.bind(win.webContents);
        win.webContents.printToPDF = async options => {
          global.printMetrics = await win.webContents.executeJavaScript(`['article p', 'article h1'].map(selector => {
            const style = getComputedStyle(document.querySelector(selector));
            const pixels = parseFloat(style.fontSize);
            return [pixels * 0.75, parseFloat(style.lineHeight) / pixels].map(value => Number(value.toFixed(2)));
          })`);
          return print(options);
        };
      });
    });
    await page.click('[data-action=pdf]');
    const confirm = page.locator('#print-confirm');
    const ready = () => expect.poll(async () => await confirm.isEnabled() ? 'ready' : await page.innerText('#preview-status'), { timeout: 12000 }).toBe('ready');
    await ready();
    const ratio = () => page.locator('#preview-sheet canvas').evaluate(c => c.width / c.height);
    assert.ok(Math.abs(await ratio() - 210 / 297) < .002);
    await page.click('#preview-next');
    await expect(page.locator('#preview-count')).toHaveText(/^2 \/ /);
    await page.click('#preview-prev');
    await expect(page.locator('#preview-count')).toHaveText(/^1 \/ /);
    await page.selectOption('#print-paper', 'Letter');
    const bodyFont = page.locator('#print-body-font');
    const bodyColor = page.locator('#print-body-color');
    const bodySize = page.locator('#print-body-size');
    const bodySpacing = page.locator('#print-body-line-height');
    await expect(bodySize).toHaveValue('13');
    await expect(bodySpacing).toHaveValue('1.4');
    await bodySize.fill('73');
    await expect(page.locator('#theme-save')).toBeDisabled();
    await bodySize.fill('14.5');
    await bodySpacing.fill('0.9');
    await expect(confirm).toBeDisabled();
    await expect(page.locator('#theme-save')).toBeDisabled();
    await bodySpacing.fill('2.25');
    await bodyFont.selectOption('Arial');
    await bodyColor.fill('#0000ff');
    const rows = page.locator('#print-headings .heading-row');
    await expect(rows).toHaveCount(6);
    await rows.first().locator('select').selectOption('D2Coding');
    await rows.first().locator('input[type=number]').fill('32');
    await rows.first().locator('input[type=color]').fill('#ff0000');
    await rows.first().locator('.choose-icon').click();
    await expect(rows.first().locator('img')).toBeVisible();
    await rows.last().locator('input[type=color]').fill('#123456');
    await ready();
    assert.ok(Math.abs(await ratio() - 8.5 / 11) < .002);
    await choose(theme);
    await page.click('#theme-save');
    await expect(page.locator('#theme-status')).toContainText('test.mdtheme');
    const saved = JSON.parse(await fs.readFile(theme, 'utf8'));
    assert.deepEqual(saved.body, { font: 'Arial', color: '#0000ff', size: 14.5, lineHeight: 2.25 });
    assert.match(saved.headings[0].icon, /^data:image\/png;base64,/);
    assert.equal(saved.headings[5].color, '#123456');
    assert.equal(saved.headings[1].icon, '');
    assert.equal(saved.headings[1].font, 'Pretendard');
    await fs.unlink(icon);
    await page.click('#theme-reset');
    await expect(bodyFont).toHaveValue('Pretendard');
    await expect(bodyColor).toHaveValue('#000000');
    await expect(bodySize).toHaveValue('13');
    await expect(bodySpacing).toHaveValue('1.4');
    await expect(rows.first().locator('select')).toHaveValue('Pretendard');
    await expect(rows.first().locator('img')).toHaveCount(0);
    await expect(page.locator('#print-paper')).toHaveValue('A4');
    await page.click('#theme-load');
    await expect(bodyFont).toHaveValue('Arial');
    await expect(bodyColor).toHaveValue('#0000ff');
    await expect(bodySize).toHaveValue('14.5');
    await expect(bodySpacing).toHaveValue('2.25');
    await expect(rows.first().locator('select')).toHaveValue('D2Coding');
    await expect(rows.first().locator('input[type=number]')).toHaveValue('32');
    await expect(rows.first().locator('img')).toBeVisible();
    await ready();
    assert.deepEqual(await app.evaluate(() => global.printMetrics), [[14.5, 2.25], [32, 1.4]]);
    const pixels = await page.locator('#preview-sheet canvas').evaluate(c => {
      const rgba = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      let red = 0, green = 0, blue = 0;
      for (let i = 0; i < rgba.length; i += 4) {
        if (rgba[i] > 200 && rgba[i + 1] < 60 && rgba[i + 2] < 60) red++;
        if (rgba[i] < 60 && rgba[i + 1] > 200 && rgba[i + 2] < 60) green++;
        if (rgba[i] < 60 && rgba[i + 1] < 60 && rgba[i + 2] > 200) blue++;
      }
      return { red, green, blue };
    });
    assert.ok(pixels.red > 50 && pixels.green > 50 && pixels.blue > 50, JSON.stringify(pixels));
    const legacy = { version: 1, paper: saved.paper, headings: saved.headings };
    await fs.writeFile(theme, JSON.stringify(legacy));
    const restored = await page.evaluate(() => window.markdoc.action('load-theme'));
    assert.deepEqual(restored.body, { font: 'Pretendard', color: '#000000', size: 13, lineHeight: 1.4 });
    assert.deepEqual(restored.headings, saved.headings);
    await fs.writeFile(theme, JSON.stringify({ ...legacy, body: { font: 'Arial', color: '#0000ff' } }));
    const older = await page.evaluate(() => window.markdoc.action('load-theme'));
    assert.deepEqual(older.body, { font: 'Arial', color: '#0000ff', size: 13, lineHeight: 1.4 });
    for (const invalid of [{ size: 0 }, { lineHeight: 4 }]) {
      await fs.writeFile(theme, JSON.stringify({ ...saved, body: { ...saved.body, ...invalid } }));
      await assert.rejects(page.evaluate(() => window.markdoc.action('load-theme')), /올바른 .mdtheme/);
    }
    await fs.writeFile(theme, JSON.stringify({ ...saved, body: { font: 'Arial', color: 'invalid' } }));
    await assert.rejects(page.evaluate(() => window.markdoc.action('load-theme')), /올바른 .mdtheme/);
    saved.headings[0].icon = 'file:///missing.png';
    await fs.writeFile(theme, JSON.stringify(saved));
    await page.click('#theme-load');
    await expect(page.locator('#theme-status')).toContainText('올바른 .mdtheme');
    await expect(rows.first().locator('img')).toBeVisible();
    await choose(pdf);
    await confirm.click();
    await expect(page.locator('#print-dialog')).toBeHidden();
    const data = (await fs.readFile(pdf)).toString('latin1');
    assert.match(data, /\/MediaBox\s*\[0 0 612 792\]/);
    assert.match(data, /D2Coding/);
    assert.match(data, /Arial/);
    assert.equal(await fs.readFile(file, 'utf8'), source);
    const state = await page.evaluate(() => window.markdoc.initial());
    assert.equal(state.dirty, false);
    assert.equal(state.preferences.typography.body, 13);
    assert.equal(state.preferences.typography.lineHeight, 1.4);
    assert.deepEqual(errors, []);
  } finally {
    if (app) await app.close();
    await fs.rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});
