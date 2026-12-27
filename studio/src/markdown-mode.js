export function requiresSourceMode(markdown) {
  let fence;
  for (const line of markdown.split(/\r?\n/)) {
    const marker = /^ {0,3}(\x60{3,}|~{3,})(.*)$/.exec(line);
    if (fence) {
      if (marker && marker[1][0] === fence[0] && marker[1].length >= fence.length && !marker[2].trim()) fence = undefined;
      continue;
    }
    if (marker) {
      fence = marker[1];
      continue;
    }
    if (/^(?: {4}|\t)/.test(line)) continue;
    const prose = line.replace(/(\x60+)(?!\x60).*?(?<!\x60)\1(?!\x60)/g, '');
    if (/<(?:\/?[a-z][\w-]*(?=\s|\/?>)|!).*?>|\{[%{]|^\s*\{:[^}]*\}/i.test(prose)) return true;
  }
  return false;
}
