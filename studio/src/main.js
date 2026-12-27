import { parse } from 'yaml';
import { requiresSourceMode } from './markdown-mode.js';
import '../../assets/js/site-theme.js';
import './style.css';

const get = id => document.getElementById(id);
const node = (name, text, className) => {
  const element = document.createElement(name);
  if (text) element.textContent = text;
  if (className) element.className = className;
  return element;
};
const controls = Object.fromEntries(['title', 'description', 'category', 'date'].map(key => [key, get(key)]));
const source = get('source');
const editor = get('rich-editor');
const toolbar = get('toggle-source');
const notice = get('notice');
const list = get('drafts');
const commentsPath = new URLSearchParams(location.search).get('comment');
let rich;
let sourceMode = false;
let swapping = false;
let renderedMarkdown = '';
let busy = false;
let active;
let topics = [];
let publishedPosts = [];
let postsLoaded = false;
const expandedTopics = new Set();
let timer;
let writes = Promise.resolve();
let dirty = false;
let draftConflict = false;
let generation = 0;
let site;

const day = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(new Date());
const emptyDraft = () => ({
  id: crypto.randomUUID(), revision: 0, title: '', description: '', category: '', date: day(), body: '', path: null, sha: null,
});

async function api(path, method = 'GET', data) {
  const response = await fetch(path, {
    method, ...(data === undefined ? {} : { body: JSON.stringify(data), headers: { 'Content-Type': 'application/json' } }),
  });
  const output = await response.json();
  if (!response.ok) {
    const error = new Error(output.error || '요청에 실패했습니다.');
    error.status = response.status;
    throw error;
  }
  return output;
}

function show(message = '', error = false) {
  notice.textContent = message;
  notice.classList.toggle('error', error);
}

function setBusy(value) {
  busy = value;
  for (const control of [
    ...Object.values(controls), source, toolbar, get('toggle-inline-code'), get('save'), get('publish'), get('import'), get('new-topic'),
    get('new-note'), get('notes-tab'), get('comments-tab'), get('logout'),
  ]) control.disabled = value;
  rich?.setReadonly(value);
}

function value() {
  return {
    path: active.path, sha: active.sha, body: active.body,
    ...Object.fromEntries(Object.entries(controls).map(([key, control]) => [key, control.value])),
  };
}

function loadRich(body) {
  swapping = true;
  try {
    rich.setMarkdown(body);
    renderedMarkdown = rich.getMarkdown();
  } finally {
    swapping = false;
  }
}

function syncRich() {
  if (!active || swapping || sourceMode) return;
  const markdown = rich.getMarkdown();
  if (markdown === renderedMarkdown) return;
  renderedMarkdown = markdown;
  active.body = markdown;
  markDirty();
}

function markDirty() {
  dirty = true;
  generation++;
  get('save-state').textContent = '저장 대기';
  clearTimeout(timer);
  timer = setTimeout(() => saveDraft().catch(error => show(error.message, true)), 900);
}

function syncTopics(selected = '') {
  controls.category.replaceChildren(new Option('토픽 선택', ''));
  for (const topic of topics) controls.category.add(new Option(topic.title, topic.key));
  if (selected && !topics.some(topic => topic.key === selected)) controls.category.add(new Option(selected, selected));
  controls.category.value = selected;
}

function setSourceMode(enabled) {
  sourceMode = enabled;
  source.hidden = !enabled;
  editor.hidden = enabled;
  get('toggle-inline-code').hidden = enabled;
  toolbar.setAttribute('aria-pressed', String(enabled));
  toolbar.textContent = enabled ? '서식 편집' : 'Markdown 원문';
}

function openDocument(draft) {
  clearTimeout(timer);
  active = draft;
  generation++;
  dirty = false;
  draftConflict = false;
  for (const [key, control] of Object.entries(controls)) {
    if (key !== 'category') control.value = draft[key];
  }
  syncTopics(draft.category);
  source.value = draft.body;
  const raw = requiresSourceMode(draft.body);
  setSourceMode(raw);
  if (!raw) loadRich(draft.body);
  get('save-state').textContent = draft.revision ? '초안 저장됨' : draft.path ? '게시된 글 편집' : '새 기술 노트';
  get('publish').textContent = draft.path ? '변경 사항 게시' : '게시';
  const link = get('posted-link');
  link.hidden = !draft.url;
  if (draft.url) link.href = new URL(draft.url, site);
  renderPosts();
  show(raw ? '이 글의 HTML 또는 Jekyll 문법을 보존하기 위해 Markdown 원문을 열었습니다.' : '');
}

function saveDraft(force = false) {
  syncRich();
  clearTimeout(timer);
  const action = writes.catch(() => {}).then(async () => {
    if (!active || !dirty && !force) return;
    const intent = active;
    const edited = generation;
    const data = value();
    get('save-state').textContent = '초안 저장 중…';
    let receipt;
    try {
      receipt = await api(`/api/admin/drafts/${intent.id}`, 'PUT', { ...data, revision: intent.revision });
    } catch (error) {
      draftConflict = error.status === 409;
      get('save-state').textContent = '초안 저장 실패';
      throw error;
    }
    intent.revision = receipt.revision;
    draftConflict = false;
    if (edited === generation) {
      dirty = false;
      get('save-state').textContent = '초안 저장됨';
    }
    if (!busy) refreshDrafts().catch(() => {});
    return receipt;
  });
  writes = action;
  return action;
}

async function navigate(load) {
  if (busy) return;
  const replaceConflictingDraft = draftConflict && dirty;
  if (replaceConflictingDraft && !window.confirm('현재 편집 내용을 버리고 선택한 글을 열까요?')) return;
  setBusy(true);
  try {
    if (replaceConflictingDraft) {
      clearTimeout(timer);
      await writes.catch(() => {});
    } else {
      await saveDraft();
    }
    openDocument(await load());
    await refreshDrafts();
  } catch (error) {
    show(error.message, true);
  } finally {
    setBusy(false);
  }
}

function renderList(target, entries, label, select) {
  target.replaceChildren();
  if (!entries.length) return target.append(node('li', '항목 없음', 'muted'));
  for (const entry of entries) {
    const item = node('li');
    const button = node('button', label(entry), 'quiet');
    button.type = 'button';
    button.addEventListener('click', () => select(entry));
    item.append(button);
    target.append(item);
  }
}

let listRequest = 0;
async function refreshDrafts() {
  const request = ++listRequest;
  const records = await api('/api/admin/drafts');
  if (request !== listRequest) return;
  renderList(list, records, record => record.title || '제목 없는 글',
    record => navigate(() => api(`/api/admin/drafts/${record.id}`)));
}

async function refreshPosts() {
  publishedPosts = await api('/api/admin/posts');
  postsLoaded = true;
  renderPosts();
}

const normalizeSearch = value => value.normalize('NFKC').toLowerCase();
function renderPosts() {
  const target = get('posts');
  const status = get('post-result-count');
  const words = normalizeSearch(get('post-search').value.trim()).split(/\s+/).filter(Boolean);
  const topicNames = new Map(topics.map(topic => [topic.key, topic.title]));
  const groups = new Map();
  let matched = 0;
  for (const post of publishedPosts) {
    const label = topicNames.get(post.category) || post.category || '미분류';
    const searchable = normalizeSearch([post.title, post.description, label, post.category, post.date, ...(post.tags ?? [])].join(' '));
    if (!words.every(word => searchable.includes(word))) continue;
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label).push(post);
    matched++;
  }
  target.replaceChildren();
  status.textContent = postsLoaded ? words.length ? `검색 결과 ${matched}개` : `전체 ${matched}개` : '글 목록 불러오는 중…';
  if (postsLoaded && !matched) target.append(node('p', words.length ? '일치하는 글이 없습니다.' : '게시된 글이 없습니다.', 'muted'));
  for (const [label, posts] of [...groups].sort(([left], [right]) => left.localeCompare(right, 'ko'))) {
    const group = node('details', '', 'posted-topic');
    group.open = Boolean(words.length || expandedTopics.has(label) || posts.some(post => post.path === active?.path));
    group.addEventListener('toggle', () => {
      if (words.length || !group.isConnected) return;
      if (group.open) expandedTopics.add(label);
      else expandedTopics.delete(label);
    });
    const summary = node('summary');
    summary.append(node('span', label), node('span', String(posts.length), 'topic-count'));
    const items = node('ul');
    for (const post of posts) {
      const item = node('li');
      const button = node('button', '', 'quiet posted-note');
      button.type = 'button';
      if (post.path === active?.path) button.setAttribute('aria-current', 'true');
      const date = node('time', post.date);
      date.dateTime = post.date;
      button.append(node('span', post.title), date);
      button.addEventListener('click', () => navigate(async () => ({
        ...emptyDraft(), ...await api(`/api/admin/post?path=${encodeURIComponent(post.path)}`),
      })));
      item.append(button);
      items.append(item);
    }
    group.append(summary, items);
    target.append(group);
  }
}

function displayComments(target, records, moderate = false) {
  target.replaceChildren();
  if (!records.length) target.append(node('p', moderate ? '승인 대기 중인 댓글이 없습니다.' : '아직 댓글이 없습니다.', 'muted'));
  for (const row of records) {
    const article = node('article', '', 'comment');
    article.append(node('strong', row.author));
    const time = node('small', ` · ${new Date(row.created * 1000).toLocaleDateString('ko-KR', { timeZone: 'Asia/Seoul' })}`);
    article.append(time, node('p', row.body));
    if (moderate) {
      const link = node('a', '게시물 보기');
      link.href = new URL(row.post, site);
      const actions = node('div', '', 'actions');
      actions.append(link);
      for (const [label, status] of [['승인', 'approved'], ['거절', 'rejected']]) {
        const button = node('button', label, status === 'approved' ? 'primary' : '');
        button.type = 'button';
        button.addEventListener('click', async () => {
          for (const control of actions.querySelectorAll('button')) control.disabled = true;
          try {
            await api('/api/admin/comments', 'PATCH', { id: row.id, status });
            await refreshModeration();
            show(status === 'approved' ? '댓글을 공개했습니다.' : '댓글을 거절했습니다.');
          } catch (error) {
            show(error.message, true);
            for (const control of actions.querySelectorAll('button')) control.disabled = false;
          }
        });
        actions.append(button);
      }
      article.append(actions);
    }
    target.append(article);
  }
}

async function refreshModeration() {
  displayComments(get('moderation'), await api('/api/admin/comments'), true);
}

async function openComments(user) {
  const endpoint = `/api/comments?post=${encodeURIComponent(commentsPath)}`;
  displayComments(get('public-comments'), await api(endpoint));
  const back = new URL(commentsPath, site);
  back.hash = 'comments';
  get('back-to-post').href = back.href;
  get('comment-page').hidden = false;
  const form = get('comment-form');
  form.hidden = !user;
  get('comment-login').hidden = Boolean(user);
  get('comment-login').href = `/auth/login?comment=${encodeURIComponent(commentsPath)}`;
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const submit = form.querySelector('button');
    submit.disabled = true;
    try {
      await api(endpoint, 'POST', { body: get('comment-body').value });
      form.reset();
      show('댓글을 접수했습니다. 관리자 승인 뒤 공개됩니다.');
    } catch (error) {
      show(error.message, true);
    } finally {
      submit.disabled = false;
    }
  });
}

async function openStudio() {
  const { mountEditor } = await import('./editor.js');
  rich = await mountEditor(editor, syncRich);
  controls.date.max = day();
  get('studio').hidden = false;
  openDocument(emptyDraft());
  setBusy(true);
  try {
    const result = await Promise.allSettled([api('/api/admin/topics'), refreshPosts(), refreshDrafts()]);
    if (result[0].status === 'fulfilled') {
      topics = result[0].value;
      syncTopics();
      renderPosts();
    }
    if (result[1].status === 'rejected') get('post-result-count').textContent = '글 목록을 불러오지 못했습니다.';
    const failure = result.find(entry => entry.status === 'rejected');
    if (failure) show(failure.reason.message, true);
  } finally {
    setBusy(false);
  }
}

for (const control of Object.values(controls)) control.addEventListener('input', markDirty);
source.addEventListener('input', () => { active.body = source.value; markDirty(); });
get('toggle-inline-code').addEventListener('click', () => rich?.toggleCode());
toolbar.addEventListener('click', () => {
  if (sourceMode && requiresSourceMode(active.body)) {
    show('HTML이나 Jekyll 문법이 포함된 글은 Markdown 원문에서 수정할 수 있습니다.', true);
    return;
  }
  if (sourceMode) {
    loadRich(active.body);
  } else {
    syncRich();
    source.value = active.body;
  }
  setSourceMode(!sourceMode);
  show();
});
get('new-note').addEventListener('click', () => navigate(emptyDraft));
get('post-search').addEventListener('input', renderPosts);
get('save').addEventListener('click', () => saveDraft(true).then(() => show()).catch(error => show(error.message, true)));
get('publish').addEventListener('click', async () => {
  if (busy) return;
  setBusy(true);
  try {
    await saveDraft(!active.revision);
    get('save-state').textContent = 'GitHub에 게시 중…';
    const result = await api(`/api/admin/drafts/${active.id}/publish`, 'POST', { revision: active.revision });
    openDocument({ ...active, ...value(), ...result });
    get('save-state').textContent = 'GitHub 저장 완료';
    show('저장했습니다. GitHub Pages 빌드가 끝나면 공개 사이트에 반영됩니다.');
    Promise.allSettled([refreshDrafts(), refreshPosts()]);
  } catch (error) {
    get('save-state').textContent = dirty ? '저장 실패' : '게시 실패';
    show(error.message, true);
  } finally {
    setBusy(false);
  }
});
get('import').addEventListener('click', () => get('import-file').click());
get('import-file').addEventListener('change', async event => {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file || busy) return;
  if (file.size > 1_000_000) return show('1MB 이하의 Markdown 파일을 선택해 주세요.', true);
  if (active.body.trim() && !window.confirm('지금 편집 중인 본문을 선택한 Markdown으로 바꿀까요?')) return;
  try {
    const text = (await file.text()).replace(/^\uFEFF/, '');
    const header = text.match(/^---[ \t]*\r?\n([\s\S]*?)^---[ \t]*(?:\r?\n|$)/m);
    const hasHeader = header?.index === 0;
    const meta = hasHeader ? parse(header[1], { maxAliasCount: 30 }) : {};
    const body = hasHeader ? text.slice(header[0].length).replace(/^\r?\n/, '') : text;
    const replacement = Object.fromEntries(['title', 'description', 'category'].filter(key => typeof meta?.[key] === 'string').map(key => [key, meta[key]]));
    openDocument({ ...active, ...value(), ...replacement, body });
    markDirty();
  } catch (error) {
    show(error.message, true);
  }
});
get('new-topic').addEventListener('click', () => {
  get('topic-form').reset();
  get('topic-error').hidden = true;
  get('topic-dialog').showModal();
});
get('cancel-topic').addEventListener('click', () => get('topic-dialog').close());
get('topic-form').addEventListener('submit', async event => {
  event.preventDefault();
  const submit = event.target.querySelector('[type=submit]');
  submit.disabled = true;
  try {
    const topic = await api('/api/admin/topics', 'POST', { title: get('topic-name').value });
    topics.push(topic);
    syncTopics(topic.key);
    markDirty();
    get('topic-dialog').close();
  } catch (error) {
    get('topic-error').textContent = error.message;
    get('topic-error').hidden = false;
  } finally {
    submit.disabled = false;
  }
});

function setTab(moderating) {
  get('notes-panel').hidden = moderating;
  get('moderation').hidden = !moderating;
  get('notes-tab').setAttribute('aria-pressed', String(!moderating));
  get('comments-tab').setAttribute('aria-pressed', String(moderating));
  show();
  if (moderating) refreshModeration().catch(error => show(error.message, true));
}

get('notes-tab').addEventListener('click', () => setTab(false));
get('comments-tab').addEventListener('click', () => setTab(true));
get('logout').addEventListener('click', async () => {
  setBusy(true);
  try {
    await saveDraft();
    await api('/auth/logout', 'POST', {});
    setBusy(false);
    location.reload();
  } catch (error) {
    show(error.message, true);
    setBusy(false);
  }
});
window.addEventListener('beforeunload', event => {
  syncRich();
  if (dirty || busy && active) {
    event.preventDefault();
    event.returnValue = '';
  }
});

try {
  const { user, siteUrl } = await api('/api/session');
  site = siteUrl;
  get('site-link').href = site;
  if (user) {
    get('account').textContent = `@${user.login}`;
    get('logout').hidden = false;
  }
  const mobileNav = document.querySelector('.studio-mobile-nav');
  document.addEventListener('click', event => {
    if (mobileNav.open && !mobileNav.contains(event.target)) mobileNav.open = false;
  });
  mobileNav.addEventListener('keydown', event => {
    if (event.key === 'Escape' && mobileNav.open) {
      mobileNav.open = false;
      mobileNav.querySelector('summary').focus();
    }
  });
  show();
  if (commentsPath) {
    await openComments(user);
  } else if (user?.admin) {
    await openStudio();
  } else {
    if (user) {
      get('gate-copy').textContent = '이 계정에는 글 관리 권한이 없습니다.';
      get('login').hidden = true;
    }
    get('gate').hidden = false;
  }
} catch (error) {
  show(error.message, true);
}
