import { Crepe } from '@milkdown/crepe';
import { replaceAll } from '@milkdown/kit/utils';
import '@milkdown/crepe/theme/common/style.css';
import '@milkdown/crepe/theme/frame.css';

export async function mountEditor(root, onUpdate) {
  const editor = new Crepe({
    root, defaultValue: '',
    features: { [Crepe.Feature.TopBar]: true, [Crepe.Feature.ImageBlock]: false },
  });
  editor.on(listener => listener.markdownUpdated(onUpdate));
  await editor.create();
  return {
    getMarkdown: () => editor.getMarkdown(),
    setMarkdown: markdown => editor.editor.action(replaceAll(markdown, true)),
    setReadonly: readonly => editor.setReadonly(readonly),
  };
}
