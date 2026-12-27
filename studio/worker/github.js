import { parse, stringify } from 'yaml';

export class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const postName = /^\d{4}-\d{2}-\d{2}-(.+)\.(?:md|markdown)$/i;
export const notePath = (path) => typeof path === 'string' && path.startsWith('_posts/notes/') &&
  !path.split('/').some(part => !part || part === '.' || part === '..' || /[\\\u0000-\u001f]/.test(part)) &&
  postName.test(path.split('/').at(-1));
export const slug = value => value.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');
export const koreanDay = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(new Date());

export function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value);
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

export function splitPost(text) {
  const header = text.match(/^\uFEFF?---[ \t]*\r?\n([\s\S]*?)^---[ \t]*(?:\r?\n|$)/m);
  if (!header || header.index !== 0) throw new RequestError(422, '기존 글의 Markdown 메타데이터를 읽을 수 없습니다.');
  const meta = parse(header[1], { maxAliasCount: 30 });
  if (!meta || typeof meta !== 'object' || Array.isArray(meta)) throw new RequestError(422, '글 메타데이터 형식이 올바르지 않습니다.');
  return { meta, body: text.slice(header[0].length).replace(/^\r?\n/, '') };
}

export function postOutput(path, meta) {
  if (typeof meta.permalink === 'string' && /^\/posts\/[^/?#]+\/$/.test(meta.permalink) && !meta.permalink.includes(':')) {
    return encodeURI(meta.permalink).replace(/%25([\da-f]{2})/gi, '%$1');
  }
  const name = postName.exec(path.split('/').at(-1))[1];
  const pretty = String(meta.slug || name).replace(/[^\p{L}\p{N}._~!$&'()+,;=@-]+/gu, '-').replace(/^-|-$/g, '');
  return `/posts/${encodeURIComponent(pretty)}/`;
}

async function github(env, endpoint, method = 'GET', payload) {
  if (!env.GH_PUBLISH_TOKEN) throw new RequestError(503, 'GitHub 게시 연결이 설정되지 않았습니다.');
  const url = endpoint === 'graphql' ? 'https://api.github.com/graphql'
    : `https://api.github.com/repos/${env.GITHUB_REPOSITORY}/${endpoint}`;
  const response = await fetch(url, {
    method, headers: {
      Authorization: `Bearer ${env.GH_PUBLISH_TOKEN}`, 'User-Agent': 'sejin-studio',
      Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28',
      ...(payload ? { 'Content-Type': 'application/json' } : {}),
    },
    body: payload ? JSON.stringify(payload) : undefined,
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) {
    if ([409, 422].includes(response.status)) throw new RequestError(409, 'GitHub 저장소가 동시에 변경되었습니다.');
    if (response.status === 404) throw new RequestError(404, 'GitHub에서 파일 또는 저장소를 찾을 수 없습니다.');
    throw new RequestError(502, 'GitHub 연결을 확인해 주세요.');
  }
  return response.json();
}

async function snapshot(env) {
  const branch = encodeURIComponent(env.GITHUB_BRANCH);
  const { object: { sha } } = await github(env, `git/ref/heads/${branch}`);
  const { tree } = await github(env, `git/commits/${sha}`);
  const result = await github(env, `git/trees/${tree.sha}?recursive=1`);
  if (result.truncated) throw new RequestError(502, '저장소의 전체 파일 목록을 읽을 수 없습니다.');
  return { head: sha, tree: tree.sha, files: new Map(result.tree.filter(item => item.type === 'blob').map(item => [item.path, item.sha])) };
}

async function blob(env, sha) {
  const file = await github(env, `git/blobs/${sha}`);
  if (file.encoding !== 'base64') throw new RequestError(502, 'GitHub 파일 인코딩을 읽을 수 없습니다.');
  return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(atob(file.content), char => char.charCodeAt(0)));
}

async function readTopics(env, repository) {
  return parse(await blob(env, repository.files.get('_data/topics.yml')));
}

export async function listTopics(env) {
  const repository = await snapshot(env);
  const [published, pending] = await Promise.all([
    readTopics(env, repository), env.DB.prepare('SELECT key, slug, title FROM topics ORDER BY title').all(),
  ]);
  const keys = new Set(published.map(topic => topic.key));
  return [...published, ...pending.results.filter(topic => !keys.has(topic.key))];
}

export async function listPosts(env) {
  const { files } = await snapshot(env);
  const notes = [...files].filter(([path]) => notePath(path));
  const [owner, name] = env.GITHUB_REPOSITORY.split('/');
  const results = [];
  for (let offset = 0; offset < notes.length; offset += 25) {
    const batch = notes.slice(offset, offset + 25);
    const fields = batch.map(([, sha], index) => `note${index}: object(oid: ${JSON.stringify(sha)}) { ... on Blob { text } }`);
    const query = `query($owner: String!, $name: String!) { repository(owner: $owner, name: $name) { ${fields.join(' ')} } }`;
    const response = await github(env, 'graphql', 'POST', { query, variables: { owner, name } });
    const repository = response.data?.repository;
    if (!repository) throw new RequestError(502, '게시된 글의 분류를 읽을 수 없습니다.');
    for (const [index, [path]] of batch.entries()) {
      const filename = path.split('/').at(-1);
      const fallback = { path, title: postName.exec(filename)[1], description: '', category: '', date: filename.slice(0, 10) };
      const text = repository[`note${index}`]?.text;
      try {
        const { meta } = splitPost(text ?? '');
        const date = String(meta.date ?? '').slice(0, 10);
        results.push({
          ...fallback, title: String(meta.title ?? fallback.title), description: String(meta.description ?? ''),
          category: String(meta.category ?? ''), date: validDate(date) ? date : fallback.date,
          tags: Array.isArray(meta.tags) ? meta.tags.map(String) : String(meta.tags ?? '').split(/\s+/),
        });
      } catch (error) {
        if (!(error instanceof RequestError) && error.name !== 'YAMLParseError') throw error;
        results.push(fallback);
      }
    }
  }
  return results.sort((left, right) => right.date.localeCompare(left.date) || left.title.localeCompare(right.title, 'ko'));
}

export async function loadPost(env, path) {
  if (!notePath(path)) throw new RequestError(400, '기술 노트 경로가 올바르지 않습니다.');
  const { files } = await snapshot(env);
  const sha = files.get(path);
  if (!sha) throw new RequestError(404, '글을 찾을 수 없습니다.');
  const { meta, body } = splitPost(await blob(env, sha));
  return {
    path, sha, body, title: String(meta.title ?? ''), description: String(meta.description ?? ''),
    category: String(meta.category ?? ''), date: String(meta.date ?? path.split('/').at(-1)).slice(0, 10),
    url: postOutput(path, meta),
  };
}

async function makePublication(env, repository, draft) {
  const identifier = slug(draft.title);
  if (!draft.path && (!identifier || new TextEncoder().encode(identifier).length > 160)) {
    throw new RequestError(400, '글 주소를 만들 수 있도록 제목에 글자나 숫자를 입력해 주세요.');
  }
  const path = draft.path || `_posts/notes/${draft.date}-${identifier}.md`;
  const previous = repository.files.get(path);
  const original = previous ? await blob(env, previous) : null;
  if (draft.path && !original) throw new RequestError(409, '기존 글을 찾을 수 없습니다.');
  const originalMeta = original ? splitPost(original).meta : {};
  const permalink = postOutput(path, originalMeta);
  const topics = await readTopics(env, repository);
  let topic = topics.find(item => item.key === draft.category);
  const entries = [];
  if (!topic && draft.category !== originalMeta.category) {
    const pending = await env.DB.prepare('SELECT key, slug, title FROM topics WHERE key = ?').bind(draft.category).first();
    if (!pending) throw new RequestError(400, '등록된 토픽을 선택해 주세요.');
    const topicPath = `topics/${pending.slug}/index.html`;
    if (topics.some(item => item.slug === pending.slug) || repository.files.has(topicPath)) {
      throw new RequestError(409, '같은 주소의 토픽이 있습니다.');
    }
    const heading = `${pending.title} 기술 노트`;
    topic = { ...pending, heading, description: heading };
    entries.push({ path: '_data/topics.yml', content: stringify([...topics, topic]) });
    entries.push({ path: topicPath, content: `---\n${stringify({
      layout: 'topics', title: pending.title, heading, description: heading,
      topic_key: pending.key, permalink: `/topics/${pending.slug}/`,
    })}---\n` });
  }

  const meta = {
    ...originalMeta, layout: 'post', type: 'note', title: draft.title, description: draft.description,
    category: draft.category, date: `${draft.date} 00:00:00 +0900`,
  };
  if (!original) meta.slug = identifier;
  const content = `---\n${stringify(meta, { lineWidth: 0 })}---\n\n${draft.body.trimEnd()}\n`;
  const url = original ? permalink : postOutput(path, meta);
  if (previous && original === content) return { path, sha: previous, url, entries: [] };
  if (draft.path && previous !== draft.sha) throw new RequestError(409, 'GitHub에서 이 글이 변경되었습니다. 편집 내용을 복사한 후 최신 글을 다시 열어 주세요.');
  if (!draft.path && [...repository.files.keys()].some(file => file.startsWith('_posts/') &&
      postName.exec(file.split('/').at(-1))?.[1].toLowerCase() === identifier.toLowerCase())) {
    throw new RequestError(409, '동일한 주소의 글이 있습니다. 기존 글을 수정하거나 제목을 바꿔 주세요.');
  }
  entries.push({ path, content });
  return { path, url, entries };
}

export async function publishPost(env, draft) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const repository = await snapshot(env);
    const publication = await makePublication(env, repository, draft);
    const { path, url, entries } = publication;
    if (!entries.length) return { path, url, sha: publication.sha };
    const tree = await github(env, 'git/trees', 'POST', {
      base_tree: repository.tree,
      tree: entries.map(entry => ({ ...entry, mode: '100644', type: 'blob' })),
    });
    const identity = { name: env.GITHUB_AUTHOR, email: env.GITHUB_AUTHOR_EMAIL };
    const commit = await github(env, 'git/commits', 'POST', {
      message: draft.path ? 'docs: update technical note' : 'docs: publish technical note',
      tree: tree.sha, parents: [repository.head], author: identity, committer: identity,
    });
    try {
      await github(env, `git/refs/heads/${encodeURIComponent(env.GITHUB_BRANCH)}`, 'PATCH', { sha: commit.sha, force: false });
    } catch (error) {
      if (attempt === 0 && error.status === 409) continue;
      throw error;
    }
    return { path, url, sha: tree.tree.find(entry => entry.path === path)?.sha ||
      (await snapshot(env)).files.get(path) };
  }
}
