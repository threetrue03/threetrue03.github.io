import { commandsCtx } from '@milkdown/kit/core';
import { setBlockTypeCommand, wrapInBlockTypeCommand, addBlockTypeCommand } from '@milkdown/kit/preset/commonmark';
import { createTable } from '@milkdown/kit/preset/gfm';
import { toggleMark } from '@milkdown/kit/prose/commands';
import { InputRule } from '@milkdown/kit/prose/inputrules';
import { Plugin, TextSelection } from '@milkdown/kit/prose/state';
import { canSplit } from '@milkdown/kit/prose/transform';
import { $inputRule, $prose } from '@milkdown/kit/utils';

export const inlineCode = $inputRule(() => new InputRule(
  /(^|[^\\\x60])(\x60+)(?!\x60)([^\r\n]+?)\2$/,
  (state, match, start, end) => {
    const [, prefix, fence, content] = match;
    if (content.includes(fence)) return null;
    const from = start + prefix.length;
    const mark = state.schema.marks.inlineCode;
    const tr = state.tr.replaceWith(from, end, state.schema.text(content, [mark.create()]));
    tr.setSelection(TextSelection.create(tr.doc, from + content.length));
    tr.removeStoredMark(mark);
    return tr;
  },
));

const entries = [
  { label: '본문', keys: 'text paragraph', type: 'paragraph' },
  { label: '제목 1', keys: 'h1 heading', type: 'heading', attrs: { level: 1 } },
  { label: '제목 2', keys: 'h2 heading', type: 'heading', attrs: { level: 2 } },
  { label: '제목 3', keys: 'h3 heading', type: 'heading', attrs: { level: 3 } },
  { label: '코드 블록', keys: 'code cpp python javascript 코드블록', type: 'code_block' },
  { label: '글머리 기호 목록', keys: 'list bullet 글머리', type: 'bullet_list', wrap: true },
  { label: '번호 목록', keys: 'number ordered list', type: 'ordered_list', wrap: true },
  { label: '할 일 목록', keys: 'todo task checklist 체크', type: 'list_item', attrs: { checked: false }, wrap: true },
  { label: '인용문', keys: 'quote', type: 'blockquote', wrap: true },
  { label: '표', keys: 'table', type: 'table' },
  { label: '구분선', keys: 'divider hr', type: 'hr' },
];

function commandAtCursor(view) {
  const { $head, empty } = view.state.selection;
  if (!empty || view.composing || !view.editable || !['paragraph', 'heading'].includes($head.parent.type.name) ||
      $head.marks().some(mark => mark.type.spec.code || mark.type.name === 'link')) return null;
  const before = $head.parent.textBetween(0, $head.parentOffset, '', '\ufffc');
  const match = /\/([\p{L}\p{N}-]*)$/u.exec(before);
  if (!match || match.index === 0 || /[:/\\]$/.test(before.slice(0, match.index))) return null;
  return { from: $head.pos - match[0].length, to: $head.pos, query: match[1].toLowerCase() };
}

function insertBlock(view, ctx, trigger, entry) {
  const { schema } = view.state;
  const paragraph = schema.nodes.paragraph;
  const tr = view.state.tr.delete(trigger.from, trigger.to);
  const point = tr.doc.resolve(trigger.from);
  if (point.depth === 1 && trigger.from < point.end() && canSplit(tr.doc, trigger.from)) tr.split(trigger.from);
  const insertion = tr.doc.resolve(trigger.from).after(1);
  tr.insert(insertion, paragraph.create());
  tr.setSelection(TextSelection.create(tr.doc, insertion + 1));
  view.dispatch(tr);
  const commands = ctx.get(commandsCtx);
  if (entry.type === 'table' || entry.type === 'hr') {
    commands.call(addBlockTypeCommand.key, { nodeType: entry.type === 'table' ? createTable(ctx, 3, 3) : schema.nodes.hr });
  } else if (entry.type !== 'paragraph') {
    commands.call(entry.wrap ? wrapInBlockTypeCommand.key : setBlockTypeCommand.key, {
      nodeType: schema.nodes[entry.type], attrs: entry.attrs,
    });
  }
  view.focus();
}

export const editingCommands = root => $prose(ctx => {
  const menu = document.createElement('div');
  menu.id = 'studio-slash-menu';
  menu.className = 'studio-slash-menu';
  menu.hidden = true;
  menu.setAttribute('role', 'listbox');
  menu.setAttribute('aria-label', '블록 삽입');
  menu.addEventListener('pointerdown', event => event.preventDefault());
  let trigger = null;
  let dismissed = null;
  let matches = [];
  let selected = 0;

  function close(view) {
    trigger = null;
    menu.hidden = true;
    view.dom.removeAttribute('aria-controls');
    view.dom.removeAttribute('aria-activedescendant');
  }

  function highlight(view) {
    for (const [index, option] of [...menu.children].entries()) {
      option.setAttribute('aria-selected', String(index === selected));
    }
    const option = menu.children[selected];
    view.dom.setAttribute('aria-activedescendant', option.id);
    if (option.offsetTop < menu.scrollTop) menu.scrollTop = option.offsetTop;
    if (option.offsetTop + option.offsetHeight > menu.scrollTop + menu.clientHeight) {
      menu.scrollTop = option.offsetTop + option.offsetHeight - menu.clientHeight;
    }
  }

  function update(view) {
    const next = commandAtCursor(view);
    if (!next) dismissed = null;
    if (!next || !view.hasFocus() || next.from === dismissed) return close(view);
    if (next.from === trigger?.from && next.to === trigger.to && next.query === trigger.query) return;
    trigger = next;
    selected = 0;
    matches = entries.filter(entry => `${entry.label} ${entry.keys}`.includes(next.query));
    if (!matches.length) return close(view);
    menu.replaceChildren(...matches.map((entry, index) => {
      const option = document.createElement('button');
      option.type = 'button';
      option.tabIndex = -1;
      option.id = `studio-slash-option-${index}`;
      option.setAttribute('role', 'option');
      option.textContent = entry.label;
      option.addEventListener('click', () => {
        const current = trigger;
        close(view);
        if (current) insertBlock(view, ctx, current, entry);
      });
      return option;
    }));
    const caret = view.coordsAtPos(next.to);
    const bounds = root.getBoundingClientRect();
    menu.style.left = `${Math.max(0, Math.min(caret.left - bounds.left, bounds.width - 220))}px`;
    menu.hidden = false;
    const above = window.innerHeight - caret.bottom < menu.offsetHeight + 12 && caret.top > menu.offsetHeight + 12;
    menu.style.top = `${(above ? caret.top - menu.offsetHeight - 5 : caret.bottom + 5) - bounds.top}px`;
    view.dom.setAttribute('aria-controls', menu.id);
    highlight(view);
  }

  return new Plugin({
    view(view) {
      root.append(menu);
      const onBlur = () => close(view);
      view.dom.addEventListener('blur', onBlur);
      return { update, destroy() { view.dom.removeEventListener('blur', onBlur); menu.remove(); } };
    },
    props: {
      handleKeyDown(view, event) {
        if (event.isComposing || view.composing) return false;
        if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'e' && view.state.selection.empty) {
          return toggleMark(view.state.schema.marks.inlineCode)(view.state, view.dispatch);
        }
        if (!trigger) return false;
        if (['ArrowDown', 'ArrowUp'].includes(event.key)) {
          selected = (selected + (event.key === 'ArrowDown' ? 1 : -1) + matches.length) % matches.length;
          highlight(view);
          return true;
        }
        if (event.key === 'Escape') {
          dismissed = trigger.from;
          close(view);
          return true;
        }
        if (event.key === 'Enter' && !event.shiftKey && !event.ctrlKey && !event.metaKey) {
          const current = trigger;
          close(view);
          insertBlock(view, ctx, current, matches[selected]);
          return true;
        }
        return false;
      },
    },
  });
});

export function codePickerKeys(event) {
  const picker = event.target.closest?.('.language-picker');
  if (!picker || event.isComposing) return;
  const options = [...picker.querySelectorAll('[data-language]')];
  const search = picker.querySelector('.search-input');
  const index = options.indexOf(event.target);
  if (event.key === 'Escape') {
    const button = picker.parentElement.querySelector('.language-button');
    button.click();
    button.focus();
  } else if (event.key === 'ArrowDown' && options.length) {
    options[(index + 1) % options.length].focus();
  } else if (event.key === 'ArrowUp' && options.length) {
    (index === 0 ? search : options[index < 0 ? options.length - 1 : index - 1]).focus();
  } else if (event.key === 'Enter' && (index >= 0 || event.target === search && options.length)) {
    (options[index] || options[0]).click();
    picker.closest('.milkdown-code-block').querySelector('.language-button')?.focus();
  } else {
    return;
  }
  event.preventDefault();
  event.stopPropagation();
}
