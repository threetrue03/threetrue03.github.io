// Parse Jekyll expressions as preserved source fragments so ordinary Markdown
// formatting inside a Liquid tag cannot alter its arguments.
function tokenizeJekyll(effects, ok, nok) {
  const braces = 123;
  const endBrace = 125;
  const percent = 37;
  const colon = 58;
  let closer;
  return start;

  function start(code) {
    effects.enter('studioJekyll');
    effects.consume(code);
    return open;
  }

  function open(code) {
    if (code !== braces && code !== percent && code !== colon) return nok(code);
    closer = code === percent ? percent : endBrace;
    effects.consume(code);
    return code === colon ? attribute : content;
  }

  function content(code) {
    if (code === null || code <= -3) return nok(code);
    effects.consume(code);
    return code === closer ? close : content;
  }

  function close(code) {
    if (code === endBrace) return finish(code);
    return content(code);
  }

  function attribute(code) {
    if (code === endBrace) return finish(code);
    if (code === null || code <= -3) return nok(code);
    effects.consume(code);
    return attribute;
  }

  function finish(code) {
    effects.consume(code);
    effects.exit('studioJekyll');
    return ok;
  }
}

export function remarkJekyll() {
  const data = this.data();
  (data.micromarkExtensions ??= []).push({ text: { 123: { tokenize: tokenizeJekyll } } });
  (data.fromMarkdownExtensions ??= []).push({
    enter: { studioJekyll(token) { this.enter({ type: 'html', value: this.sliceSerialize(token) }, token); } },
    exit: { studioJekyll(token) { this.exit(token); } },
  });
  (data.toMarkdownExtensions ??= []).push({
    join: [(_left, right) => {
      const first = right.type === 'paragraph' ? right.children?.[0] : right;
      if (first?.type === 'html' && first.value.startsWith('{:')) return 0;
    }],
  });
}
