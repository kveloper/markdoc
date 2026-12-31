import workerURL from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import './print-dialog.css';

const bundled = ['Pretendard', 'D2Coding'];
const fallback = ['Malgun Gothic', 'Gulim', 'Batang', 'Arial', 'Georgia', 'Times New Roman', 'Consolas', 'Segoe UI'];

function defaults(type) {
  return {
    version: 1, paper: 'A4',
    body: { font: 'Pretendard', color: '#000000', size: type.body, lineHeight: type.lineHeight },
    headings: Array.from({ length: 6 }, (_, i) => ({
      font: 'Pretendard', size: type['h' + (i + 1)], color: '#000000', icon: '',
    })),
  };
}

export function setupPrintDialog(api, t) {
  const dialog = document.querySelector('#print-dialog');
  const find = selector => dialog.querySelector(selector);
  const paper = find('#print-paper'), headings = find('#print-headings');
  const viewport = find('#preview-viewport'), sheet = find('#preview-sheet');
  const prev = find('#preview-prev'), next = find('#preview-next'), zoom = find('#preview-zoom');
  const status = find('#preview-status'), message = find('#theme-status');
  const save = find('#theme-save'), confirm = find('#print-confirm');
  let mode, html, type, theme, fonts = fallback;
  let revision = 0, timer, pdf, id, current = 0, pageNumber, worker, port;
  let customized = false;

  function report(error) {
    return error.message.replace(/^Error invoking remote method .+?: Error: /, '');
  }

  function bindTextStyle(style, font, color) {
    const families = new Set([...bundled, ...fonts, style.font]);
    font.replaceChildren(...Array.from(families, name => new Option(name)));
    font.value = style.font;
    color.value = style.color;
    font.onchange = () => { style.font = font.value; refresh(); };
    color.oninput = () => { style.color = color.value; refresh(); };
  }

  function bindNumber(style, key, input) {
    input.value = style[key];
    input.oninput = () => {
      if (input.validity.valid) style[key] = input.valueAsNumber;
      refresh();
    };
  }

  function renderRows() {
    paper.value = theme.paper;
    bindTextStyle(theme.body, find('#print-body-font'), find('#print-body-color'));
    bindNumber(theme.body, 'size', find('#print-body-size'));
    bindNumber(theme.body, 'lineHeight', find('#print-body-line-height'));
    headings.replaceChildren(...theme.headings.map((style, i) => {
      const row = document.createElement('div');
      row.className = 'heading-row';
      const level = 'H' + (i + 1);
      row.innerHTML = '<strong></strong><select></select><input type="number" required min="8" max="72" step="0.5"><input type="color"><div><button class="choose-icon"></button><button class="remove-icon">×</button></div>';
      row.querySelector('strong').textContent = level;
      const [font, size, color, icon, remove] = row.querySelectorAll('select,input,button');
      [font, size, color, icon, remove].forEach((field, index) => {
        const label = level + ' ' + t(['글꼴', '크기 (pt)', '색상', '아이콘 선택', '아이콘 제거'][index]);
        field.setAttribute('aria-label', label);
        field.title = label;
      });
      bindTextStyle(style, font, color);
      bindNumber(style, 'size', size);
      const showIcon = () => {
        remove.disabled = !style.icon;
        icon.textContent = '+';
        if (style.icon) {
          const img = new Image();
          img.src = style.icon;
          img.alt = '';
          icon.replaceChildren(img);
        }
      };
      showIcon();
      icon.onclick = async () => {
        try {
          const data = await api.action('pick-icon');
          if (data) { style.icon = data; showIcon(); refresh(); }
        } catch (error) { message.textContent = report(error); }
      };
      remove.onclick = () => { style.icon = ''; showIcon(); refresh(); };
      return row;
    }));
  }

  async function draw(number) {
    const source = pdf;
    const drawId = ++current;
    prev.disabled = next.disabled = confirm.disabled = true;
    try {
      const page = await source.getPage(number);
      if (drawId !== current) return;
      const view = page.getViewport({ scale: 2 });
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(view.width);
      canvas.height = Math.ceil(view.height);
      await page.render({ canvas, viewport: view }).promise;
      if (drawId !== current) return;
      pageNumber = number;
      sheet.replaceChildren(canvas);
      resize();
      viewport.scrollTo(0, 0);
      find('#preview-count').textContent = number + ' / ' + source.numPages;
      prev.disabled = number === 1;
      next.disabled = number === source.numPages;
      confirm.disabled = false;
      sheet.classList.remove('pending');
      status.textContent = '';
    } catch (error) {
      if (drawId === current) status.textContent = report(error);
    }
  }

  function resize() {
    const canvas = sheet.firstChild;
    if (!canvas) return;
    const fitWidth = viewport.clientWidth - 32;
    const fitHeight = (viewport.clientHeight - 32) * canvas.width / canvas.height;
    const width = zoom.value === 'fit' ? Math.min(fitWidth, fitHeight) :
      zoom.value === 'width' ? fitWidth : canvas.width * 2 / 3 * parseInt(zoom.value) / 100;
    canvas.style.width = Math.max(1, Math.floor(width)) + 'px';
  }

  async function generate(request) {
    try {
      const [result, pdfjs] = await Promise.all([api.action('preview-pdf', { html, theme }), import('pdfjs-dist')]);
      if (request !== revision || !result) return;
      if (!worker) {
        port = new Worker(workerURL, { type: 'module' });
        worker = new pdfjs.PDFWorker({ port });
      }
      const source = await pdfjs.getDocument({ data: result.pdf, worker, useWasm: false }).promise;
      if (request !== revision) { await source.destroy(); return; }
      pdf = source;
      id = result.id;
      await draw(Math.min(pageNumber, pdf.numPages));
    } catch (error) {
      if (request === revision) status.textContent = report(error);
    }
  }

  function refresh(changed = true) {
    if (changed) customized = true;
    message.textContent = '';
    clearTimeout(timer);
    const request = ++revision;
    current++;
    pdf?.destroy();
    pdf = null;
    prev.disabled = next.disabled = confirm.disabled = true;
    sheet.classList.add('pending');
    const invalid = find('.print-options input:invalid');
    save.disabled = !!invalid;
    if (invalid) {
      status.textContent = t(invalid.id === 'print-body-line-height'
        ? '본문 행간은 1~3배 범위에서 0.05 단위로 입력하세요.' : '글자 크기는 8~72pt로 입력하세요.');
      return;
    }
    status.textContent = t('미리보기 준비 중…');
    timer = setTimeout(() => generate(request), changed ? 250 : 0);
  }

  new ResizeObserver(resize).observe(viewport);
  zoom.onchange = resize;
  prev.onclick = () => draw(pageNumber - 1);
  next.onclick = () => draw(pageNumber + 1);
  paper.onchange = () => { theme.paper = paper.value; refresh(false); };
  find('#theme-reset').onclick = () => {
    theme = defaults(type);
    customized = false;
    renderRows();
    refresh(false);
  };
  find('#theme-load').onclick = async () => {
    try {
      const loaded = await api.action('load-theme');
      if (!loaded) return;
      theme = loaded;
      renderRows();
      refresh();
    } catch (error) { message.textContent = report(error); }
  };
  save.onclick = async () => {
    try {
      const file = await api.action('save-theme', theme);
      if (file) message.textContent = t('저장 완료: {path}', { path: file });
    } catch (error) { message.textContent = report(error); }
  };
  confirm.onclick = async () => {
    confirm.disabled = true;
    try {
      if (await api.action(mode, { id })) closePreview();
    } catch (error) { status.textContent = report(error); }
    finally { confirm.disabled = false; }
  };
  find('#print-cancel').onclick = closePreview;
  dialog.oncancel = event => { event.preventDefault(); closePreview(); };
  // A dialog's close event can arrive after a subsequent preview has opened.
  function closePreview() {
    clearTimeout(timer);
    revision++;
    current++;
    const oldWorker = worker, oldPort = port;
    const cleanup = pdf?.destroy() ?? Promise.resolve();
    cleanup.finally(() => {
      oldWorker?.destroy();
      oldPort?.terminate();
    });
    pdf = null;
    worker = port = null;
    html = '';
    sheet.replaceChildren();
    api.action('close-preview');
    dialog.close();
  }

  return (action, markup, typography) => {
    mode = action;
    html = markup;
    type = typography;
    if (!customized) theme = { ...defaults(type), paper: theme?.paper || 'A4' };
    pageNumber = 1;
    find('#preview-count').textContent = '– / –';
    find('#print-title').textContent = t(mode === 'pdf' ? 'PDF 미리보기' : '인쇄 미리보기');
    confirm.textContent = t(mode === 'pdf' ? 'PDF로 저장…' : '인쇄…');
    renderRows();
    dialog.showModal();
    refresh(false);
    // The local font API requires an active window. Keep common choices available otherwise.
    if (fonts === fallback && window.queryLocalFonts) {
      window.queryLocalFonts().then(list => {
        if (!list.length) return;
        fonts = [...new Set(list.map(item => item.family))].sort((a, b) => a.localeCompare(b));
        if (dialog.open) renderRows();
      }).catch(() => {});
    }
  };
}
