import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

const key = new PluginKey('documentSearch');

function findMatches(doc, query) {
  const matches = [];
  if (!query) return matches;
  doc.descendants((node, position) => {
    if (!node.isTextblock) return;
    const text = node.textBetween(0, node.content.size, '', '\ufffc');
    let start = 0, index;
    while ((index = text.indexOf(query, start)) !== -1) {
      matches.push({ from: position + 1 + index, to: position + 1 + index + query.length });
      start = index + query.length;
    }
    return false;
  });
  return matches;
}

export function documentSearch() {
  return Extension.create({
    name: 'documentSearch',
    addProseMirrorPlugins() {
      return [new Plugin({
        key,
        state: {
          init: () => ({ query: '', matches: [], active: 0 }),
          apply(transaction, previous) {
            const change = transaction.getMeta(key);
            if (!change && !transaction.docChanged) return previous;
            const query = change?.query ?? previous.query;
            const matches = findMatches(transaction.doc, query);
            const active = query !== previous.query ? 0 : Math.min(change?.active ?? previous.active, Math.max(0, matches.length - 1));
            return { query, matches, active };
          },
        },
        props: {
          decorations(state) {
            const { matches, active } = key.getState(state);
            return DecorationSet.create(state.doc, matches.map((match, index) => Decoration.inline(match.from, match.to, {
              class: `search-match${index === active ? ' search-current' : ''}`,
            })));
          },
        },
      })];
    },
  });
}

export function setupSearch(editor, t) {
  const bar = document.querySelector('#search-bar');
  const input = document.querySelector('#search-input');
  const toggle = document.querySelector('#search-toggle');
  const previous = document.querySelector('#search-previous');
  const next = document.querySelector('#search-next');
  const refresh = () => {
    const { matches, active } = key.getState(editor.state);
    document.querySelector('#search-count').textContent = t('{current} / {total}개', { current: matches.length ? active + 1 : 0, total: matches.length });
    previous.disabled = next.disabled = !matches.length;
  };
  const dispatch = change => editor.view.dispatch(editor.state.tr.setMeta(key, change).setMeta('addToHistory', false));
  const reveal = () => editor.view.dom.querySelector('.search-current')?.scrollIntoView({ block: 'center', inline: 'nearest' });
  const move = delta => {
    const { matches, active } = key.getState(editor.state);
    if (!matches.length) return;
    dispatch({ active: (active + delta + matches.length) % matches.length });
    reveal();
  };
  const open = () => {
    bar.hidden = false;
    toggle.setAttribute('aria-expanded', 'true');
    dispatch({ query: input.value });
    input.focus(); input.select(); reveal();
  };
  const close = () => {
    bar.hidden = true;
    toggle.setAttribute('aria-expanded', 'false');
    dispatch({ query: '' });
    editor.commands.focus();
  };
  toggle.addEventListener('click', () => bar.hidden ? open() : close());
  document.querySelector('#search-close').addEventListener('click', close);
  input.addEventListener('input', () => { dispatch({ query: input.value, active: 0 }); reveal(); });
  previous.addEventListener('click', () => move(-1));
  next.addEventListener('click', () => move(1));
  bar.addEventListener('keydown', event => {
    if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); move(event.shiftKey ? -1 : 1); }
    if (event.key === 'Escape') { event.preventDefault(); close(); }
  });
  document.addEventListener('keydown', event => {
    if (!document.querySelector('dialog[open]') && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') { event.preventDefault(); open(); }
  });
  editor.on('transaction', refresh);
  editor.view.dom.addEventListener('ui-language', refresh);
  refresh();
}
