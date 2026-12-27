import { bulletListSchema, htmlSchema, listItemSchema, orderedListSchema } from '@milkdown/kit/preset/commonmark';
import { extendListItemSchemaForTask } from '@milkdown/kit/preset/gfm';
import { $node, $view } from '@milkdown/kit/utils';

// Milkdown 7.20 validates spread as a boolean, but its Markdown list parsers
// pass strings and silently drop the affected nodes. Keep the same schemas and
// supply consistent attribute types for parsing, editing and saving.
function fixList(name, schema, parseAttrs, markdownAttrs) {
  return $node(name, ctx => {
    const base = ctx.get(schema.key)(ctx);
    return {
      ...base,
      parseDOM: base.parseDOM.map(rule => ({
        ...rule,
        getAttrs: dom => {
          const attrs = rule.getAttrs(dom);
          return attrs === false ? false : { ...attrs, spread: attrs?.spread === true || attrs?.spread === 'true' };
        },
      })),
      parseMarkdown: {
        ...base.parseMarkdown,
        runner: (state, node, type) => state.openNode(type, parseAttrs(node)).next(node.children).closeNode(),
      },
      toMarkdown: {
        ...base.toMarkdown,
        runner: (state, node) => {
          const [type, attrs] = markdownAttrs(node.attrs);
          state.openNode(type, undefined, attrs).next(node.content).closeNode();
        },
      },
    };
  });
}

export const originalMarkdownLists = [
  bulletListSchema.node, orderedListSchema.node, listItemSchema.node, extendListItemSchemaForTask.node,
];

export const markdownLists = [
  fixList('bullet_list', bulletListSchema, node => ({ spread: node.spread ?? false }),
    ({ spread }) => ['list', { ordered: false, spread }]),
  fixList('ordered_list', orderedListSchema, node => ({ order: node.start ?? 1, spread: node.spread ?? true }),
    ({ order, spread }) => ['list', { ordered: true, start: order, spread: spread === true || spread === 'true' }]),
  fixList('list_item', extendListItemSchemaForTask, node => ({
    label: node.label == null ? '•' : `${node.label}.`,
    listType: node.label == null ? 'bullet' : 'ordered',
    spread: node.spread ?? true,
    checked: node.checked ?? null,
  }), ({ spread, checked }) => ['listItem', { spread, checked }]),
];

export const savedMarkupView = $view(htmlSchema.node, () => node => {
  const raw = node.attrs.value;
  const dom = document.createElement('span');
  dom.className = 'studio-saved-markup';
  dom.dataset.type = 'html';
  dom.dataset.value = raw;
  dom.title = raw;

  const anchor = /^<a\s+(?:id|name)=["']([^"']+)["']\s*><\/a>$/i.exec(raw);
  const link = /^<a\s+[^>]*\bhref\s*=[^>]+>([^<>]+)<\/a>$/i.exec(raw);
  if (anchor) dom.textContent = `앵커 #${anchor[1]}`;
  else if (link) dom.textContent = link[1].trim();
  else dom.textContent = raw.includes('\n') ? 'HTML 블록' : raw;

  return { dom };
});
