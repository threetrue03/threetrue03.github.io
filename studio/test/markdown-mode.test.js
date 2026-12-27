import test from 'node:test';
import assert from 'node:assert/strict';
import { requiresSourceMode } from '../src/markdown-mode.js';

test('Markdown code and autolinks remain editable as rich text', () => {
  const tick = String.fromCharCode(96);
  const fence = tick.repeat(3);
  assert.equal(requiresSourceMode(fence + 'cpp\n#include <stdio.h>\n' + fence), false);
  assert.equal(requiresSourceMode(`Read ${tick}<tag>${tick} or <https://example.com>.`), false);
  assert.equal(requiresSourceMode('~~~\n{% raw %}<tag>\n~~~~'), false);
});

test('raw HTML and Jekyll tags keep their source editing mode', () => {
  assert.equal(requiresSourceMode('<details open>\n<summary>Source</summary>\n</details>'), true);
  assert.equal(requiresSourceMode("{% include figure.html %}"), true);
  assert.equal(requiresSourceMode('<!-- Preserve this comment -->'), true);
});
