const { app, BrowserWindow, dialog, nativeImage, shell } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { pathToFileURL } = require('node:url');
const { atomicWrite } = require('./storage.cjs');

const ROOT = path.resolve(__dirname, '..');
const filters = [{ name: 'Markdoc Theme', extensions: ['mdtheme'] }];
const pngPrefix = 'data:image/png;base64,';

function validIcon(icon) {
  if (icon === '') return true;
  if (typeof icon !== 'string' || icon.length > 2_000_000 || !icon.startsWith(pngPrefix)) return false;
  const data = icon.slice(pngPrefix.length);
  if (!/^[a-zA-Z0-9+/]+={0,2}$/.test(data)) return false;
  const bytes = Buffer.from(data, 'base64');
  return bytes.length > 24 && bytes.toString('hex', 0, 8) === '89504e470d0a1a0a' &&
    bytes.readUInt32BE(16) <= 512 && bytes.readUInt32BE(20) <= 512 &&
    !nativeImage.createFromBuffer(bytes).isEmpty();
}

// Only these values may reach the print stylesheet or be written to a theme file.
function validateTheme(theme, t, type) {
  const invalid = () => { throw new Error(t('올바른 .mdtheme 파일이 아닙니다.')); };
  if (theme?.version !== 1 || !['A4', 'Letter'].includes(theme.paper) ||
      !Array.isArray(theme.headings) || theme.headings.length !== 6) invalid();
  function textStyle(entry) {
    const { font, color } = entry || {};
    if (typeof font !== 'string' || !/^[\p{L}\p{N}\p{M} ._()&'+-]{1,128}$/u.test(font) ||
        typeof color !== 'string' || !/^#[0-9a-f]{6}$/i.test(color)) invalid();
    return { font, color };
  }
  // Earlier themes used the editor's body size and line spacing.
  const body = theme.body === undefined ? { font: 'Pretendard', color: '#000000' } : textStyle(theme.body);
  const { size = type.body, lineHeight = type.lineHeight } = theme.body || {};
  if (!Number.isFinite(size) || size < 8 || size > 72 ||
      !Number.isFinite(lineHeight) || lineHeight < 1 || lineHeight > 3) invalid();
  body.size = size;
  body.lineHeight = lineHeight;
  const headings = theme.headings.map(entry => {
    const { size, icon } = entry || {};
    if (!Number.isFinite(size) || size < 8 || size > 72 || !validIcon(icon)) invalid();
    return { ...textStyle(entry), size, icon };
  });
  return { version: 1, paper: theme.paper, body, headings };
}

async function themeAction(window, name, payload, t, type) {
  if (name === 'pick-icon') {
    const result = await dialog.showOpenDialog(window, { title: t('아이콘 선택'), properties: ['openFile'],
      filters: [{ name: t('이미지'), extensions: ['png', 'jpg', 'jpeg', 'bmp', 'gif', 'webp', 'ico'] }] });
    if (result.canceled) return null;
    let image = nativeImage.createFromPath(result.filePaths[0]);
    if (image.isEmpty()) throw new Error(t('이 이미지를 읽을 수 없습니다. PNG/JPEG/GIF/BMP/WebP/ICO를 선택하세요.'));
    const { width, height } = image.getSize();
    if (Math.max(width, height) > 512) image = image.resize(width >= height ? { width: 512 } : { height: 512 });
    return pngPrefix + image.toPNG().toString('base64');
  }
  if (name === 'load-theme') {
    const result = await dialog.showOpenDialog(window, { title: t('테마 불러오기…'), properties: ['openFile'], filters });
    if (result.canceled) return null;
    const file = result.filePaths[0];
    if ((await fs.stat(file)).size > 13_000_000) throw new Error(t('올바른 .mdtheme 파일이 아닙니다.'));
    const text = await fs.readFile(file, 'utf8');
    let theme;
    try { theme = JSON.parse(text); } catch { throw new Error(t('올바른 .mdtheme 파일이 아닙니다.')); }
    return validateTheme(theme, t, type);
  }
  const theme = validateTheme(payload, t, type);
  const result = await dialog.showSaveDialog(window, { title: t('테마 저장…'), defaultPath: 'Markdoc.mdtheme', filters });
  if (result.canceled) return null;
  const file = /\.mdtheme$/i.test(result.filePath) ? result.filePath : result.filePath + '.mdtheme';
  await atomicWrite(file, JSON.stringify(theme, null, 2));
  return path.basename(file);
}

function printStyles(theme, type) {
  const height = theme.paper === 'A4' ? 257 : 239.4;
  function textCSS({ font, color, size, lineHeight = type.lineHeight }) {
    const family = font === 'Pretendard' ? 'PrintFace' : font === 'D2Coding' ? 'CodeFace' : '"' + font + '",PrintFace';
    return `font-family:${family};font-size:${size}pt;color:${color};line-height:${lineHeight}`;
  }
  const headings = theme.headings.map((heading, index) => {
    const { icon } = heading;
    const selector = '.markdown-body h' + (index + 1);
    return `${selector}{${textCSS(heading)}}` +
      (icon ? `${selector}::before{content:"";display:inline-block;width:1em;height:1em;margin-right:.32em;vertical-align:-.12em;background:center/contain no-repeat url("${icon}")}` : '');
  });
  return `@page{size:${theme.paper};margin:20mm}
    .markdown-body{${textCSS(theme.body)}}
    .image-block img{width:100%;max-height:${height}mm;object-fit:contain;object-position:left top}
    ${headings.join('\n')}`;
}

async function generatePDF({ html, theme }, prefs, t, secureWindow) {
  if (typeof html !== 'string' || html.length > 25_000_000) throw new Error(t('인쇄 문서가 너무 큽니다.'));
  const settings = validateTheme(theme, t, prefs.typography);
  const fontURL = name => pathToFileURL(path.join(ROOT, 'data', 'fonts', name)).href;
  const css = await fs.readFile(path.join(ROOT, 'dist', 'print.css'), 'utf8');
  const mathCSS = (await fs.readFile(path.join(ROOT, 'dist', 'katex', 'katex.min.css'), 'utf8')).replace(/url\(fonts\//g, `url(${pathToFileURL(path.join(ROOT, 'dist', 'katex', 'fonts')).href}/`);
  const page = `<!doctype html><html lang="${prefs.language}"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src file:; img-src file: https: data:; script-src 'none'; object-src 'none'; base-uri 'none'"><title>Markdoc ${t('인쇄 문서')}</title><style>
    @font-face{font-family:PrintFace;src:url('${fontURL('Pretendard-Medium.otf')}');font-weight:400}
    @font-face{font-family:PrintFace;src:url('${fontURL('Pretendard-Bold.otf')}');font-weight:700}
    @font-face{font-family:CodeFace;src:url('${fontURL('D2Coding-Ver1.4.0-20261003.ttf')}');font-weight:400;font-style:normal}
    ${css} ${mathCSS} ${printStyles(settings, prefs.typography)}
  </style></head><body><article class="markdown-body">${html}</article></body></html>`;
  const temporary = path.join(app.getPath('userData'), `print-${randomUUID()}.html`);
  const printWindow = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } });
  secureWindow(printWindow);
  try {
    await fs.writeFile(temporary, page, 'utf8');
    await printWindow.loadFile(temporary);
    await printWindow.webContents.executeJavaScript('document.fonts.ready.then(() => true)');
    return await printWindow.webContents.printToPDF({ printBackground: true, pageSize: settings.paper, preferCSSPageSize: true });
  } finally {
    printWindow.destroy();
    await fs.rm(temporary, { force: true });
  }
}

async function outputPDF(window, mode, pdf, documentPath, t, notify) {
  if (mode === 'pdf') {
    const base = documentPath ? path.basename(documentPath, path.extname(documentPath)) : 'Untitled';
    const result = await dialog.showSaveDialog(window, { defaultPath: base + '.pdf', filters: [{ name: 'PDF', extensions: ['pdf'] }] });
    if (result.canceled) return false;
    await atomicWrite(result.filePath, pdf);
    notify(t('PDF 저장 완료: {path}', { path: result.filePath }));
  } else {
    const folder = await fs.mkdtemp(path.join(app.getPath('temp'), 'markdoc-print-'));
    const file = path.join(folder, 'Markdoc.pdf');
    await fs.writeFile(file, pdf);
    const error = await shell.openPath(file);
    if (error) throw new Error(t('PDF 인쇄 앱을 열 수 없습니다: {message}', { message: error }));
    notify(t('기본 PDF 앱에서 문서를 확인한 뒤 인쇄하세요.'));
  }
  return true;
}

module.exports = { themeAction, generatePDF, outputPDF };
