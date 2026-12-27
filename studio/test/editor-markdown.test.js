import test from 'node:test';
import assert from 'node:assert/strict';
import remarkParse from 'remark-parse';
import remarkStringify from 'remark-stringify';
import { unified } from 'unified';
import { remarkJekyll } from '../src/remark-jekyll.js';

test('Jekyll markup survives a Markdown round trip next to editable text and code', () => {
  const processor = unified().use(remarkParse).use(remarkStringify).use(remarkJekyll);
  const markdown = [
    '# Section',
    '{: #section .lead }',
    '',
    'Before {% include figure.html label="a_b_" %} after {{ site.title }}.',
    '',
    '`{{ expression }}`',
    '',
  ].join('\n');
  const tree = processor.parse(markdown);
  assert.equal(tree.children[2].children[1].type, 'html');
  assert.equal(tree.children[2].children[1].value, '{% include figure.html label="a_b_" %}');
  assert.equal(tree.children[3].children[0].type, 'inlineCode');
  assert.equal(processor.stringify(tree), markdown);
});
