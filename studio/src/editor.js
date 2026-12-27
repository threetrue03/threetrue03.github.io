import { Crepe } from '@milkdown/crepe';
import { editorViewCtx, editorViewOptionsCtx } from '@milkdown/kit/core';
import { inlineCodeInputRule } from '@milkdown/kit/preset/commonmark';
import { toggleMark } from '@milkdown/kit/prose/commands';
import { $remark, replaceAll } from '@milkdown/kit/utils';
import { codePickerKeys, editingCommands, inlineCode } from './editor-input.js';
import { markdownLists, originalMarkdownLists, savedMarkupView } from './editor-markdown.js';
import { remarkJekyll } from './remark-jekyll.js';
import '@milkdown/crepe/theme/common/style.css';
import '@milkdown/crepe/theme/frame.css';

const jekyll = $remark('studioJekyll', () => remarkJekyll);

export async function mountEditor(root, onUpdate) {
  const editor = new Crepe({
    root, defaultValue: '',
    features: { [Crepe.Feature.TopBar]: true, [Crepe.Feature.ImageBlock]: false },
    featureConfigs: {
      [Crepe.Feature.CodeMirror]: { searchPlaceholder: '언어 검색', copyText: '복사', noResultText: '일치하는 언어가 없습니다.' },
      [Crepe.Feature.BlockEdit]: {
        textGroup: { label: '본문', text: { label: '본문' }, h1: { label: '제목 1' }, h2: { label: '제목 2' }, h3: { label: '제목 3' }, quote: { label: '인용문' }, divider: { label: '구분선' } },
        listGroup: { label: '목록', bulletList: { label: '글머리 기호 목록' }, orderedList: { label: '번호 목록' }, taskList: { label: '할 일 목록' } },
        advancedGroup: { label: '블록', codeBlock: { label: '코드 블록' }, table: { label: '표' }, math: { label: '수식' } },
      },
    },
  });
  await editor.editor.remove([inlineCodeInputRule, ...originalMarkdownLists]);
  editor.editor.config(ctx => {
    ctx.update(editorViewOptionsCtx, options => ({ ...options, attributes: { spellcheck: 'false' } }));
  }).use(markdownLists).use(savedMarkupView).use(jekyll).use(inlineCode).use(editingCommands(root));
  root.addEventListener('keydown', codePickerKeys, true);
  editor.on(listener => listener.markdownUpdated(onUpdate));
  await editor.create();
  return {
    getMarkdown: () => editor.getMarkdown(),
    setMarkdown: markdown => editor.editor.action(replaceAll(markdown, true)),
    setReadonly: readonly => editor.setReadonly(readonly),
    toggleCode: () => editor.editor.action(ctx => {
      const view = ctx.get(editorViewCtx);
      if (!view.editable) return;
      toggleMark(view.state.schema.marks.inlineCode)(view.state, view.dispatch);
      view.focus();
    }),
  };
}
