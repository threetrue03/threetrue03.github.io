const themeKey = 'sejin-theme';
const root = document.documentElement;
const media = matchMedia('(prefers-color-scheme: dark)');
const valid = theme => theme === 'dark' || theme === 'light';
const current = new URL(location.href);
const incoming = current.searchParams.get('theme');

function readTheme() {
  try {
    return localStorage.getItem(themeKey);
  } catch {
    return null;
  }
}

function themeLink(link) {
  const url = new URL(link.href, location.href);
  url.searchParams.set('theme', root.dataset.theme);
  link.href = url.href;
}

function setTheme(theme, persist = false) {
  root.dataset.theme = theme;
  if (persist) {
    try { localStorage.setItem(themeKey, theme); } catch { /* Preference still applies to this page. */ }
  }
  for (const button of document.querySelectorAll('[data-theme-toggle]')) {
    const dark = theme === 'dark';
    button.setAttribute('aria-pressed', String(dark));
    button.setAttribute('aria-label', dark ? '낮 모드로 전환' : '밤 모드로 전환');
  }
  for (const link of document.querySelectorAll('a[data-sejin-theme-link][href]')) themeLink(link);
}

const saved = readTheme();
setTheme(valid(incoming) ? incoming : valid(saved) ? saved : media.matches ? 'dark' : 'light', valid(incoming));
if (valid(incoming)) {
  current.searchParams.delete('theme');
  history.replaceState(history.state, '', current);
}
document.querySelectorAll('[data-theme-toggle]').forEach(button => {
  button.addEventListener('click', () => setTheme(root.dataset.theme === 'dark' ? 'light' : 'dark', true));
});
media.addEventListener('change', event => {
  if (!valid(readTheme())) setTheme(event.matches ? 'dark' : 'light');
});
for (const eventName of ['pointerdown', 'focusin', 'click']) {
  document.addEventListener(eventName, event => {
    const link = event.target.closest?.('a[data-sejin-theme-link][href]');
    if (link) themeLink(link);
  }, true);
}
