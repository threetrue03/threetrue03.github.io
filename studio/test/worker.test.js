import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker, { postKey } from '../worker/index.js';
import { splitPost } from '../worker/github.js';

const origin = 'https://studio.example.test';
const post = '/posts/ADC-Class/';
const hash = value => Buffer.from(value, 'hex').toString('base64url');

function setup() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(readFileSync(new URL('../migrations/0001.sql', import.meta.url), 'utf8'));
  const DB = {
    prepare(sql) {
      const statement = sqlite.prepare(sql);
      const bind = (...values) => ({
        first: async () => statement.get(...values),
        all: async () => ({ results: statement.all(...values) }),
        run: async () => ({ meta: statement.run(...values) }),
      });
      return { ...bind(), bind };
    },
    async batch(queries) {
      return Promise.all(queries.map(query => query.run()));
    },
  };
  const env = {
    DB, SITE_URL: 'https://blog.example.test', ADMIN_GITHUB_ID: '42',
    GITHUB_REPOSITORY: 'owner/site', GITHUB_BRANCH: 'main', GH_PUBLISH_TOKEN: 'mock',
    GITHUB_AUTHOR: 'Owner', GITHUB_AUTHOR_EMAIL: 'owner@example.test',
  };
  const users = { admin: [42, 'owner'], phone: [42, 'owner'], guest: [99, 'visitor'] };
  async function as(user, path, method = 'GET', payload, caller = origin) {
    const headers = new Headers({ Origin: caller });
    if (user) {
      const token = hash(user === 'admin' ? 'a1'.repeat(32) : user === 'phone' ? 'b2'.repeat(32) : 'c3'.repeat(32));
      const id = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))).toString('base64url');
      sqlite.prepare('INSERT OR IGNORE INTO sessions VALUES (?, ?, ?, ?)').run(
        id, String(users[user][0]), users[user][1], Math.floor(Date.now() / 1000) + 60,
      );
      headers.set('Cookie', `__Host-sejin_session=${token}`);
    }
    if (payload) headers.set('Content-Type', 'application/json');
    const response = await worker.fetch(new Request(origin + path, {
      method, headers, body: payload ? JSON.stringify(payload) : undefined,
    }), env);
    return { status: response.status, body: await response.json(), headers: response.headers };
  }
  return { as, env, sqlite };
}

test('normalizes a public post path and rejects ambiguous or external paths', () => {
  assert.equal(postKey('/posts/글/'), '/posts/%EA%B8%80/');
  for (const path of ['//example.org', '/posts/../', '/posts/%2f/', '/posts/abc/?query=1']) assert.equal(postKey(path), null);
});

test('drafts sync across owner devices and reject other accounts and stale writers', async () => {
  const { as, sqlite } = setup();
  const id = crypto.randomUUID();
  const endpoint = `/api/admin/drafts/${id}`;
  const draft = { title: 'ADC', description: '설명', category: 'Python', date: '2026-06-25', body: '# 본문', revision: 0 };
  assert.equal((await as(null, endpoint)).status, 401);
  assert.equal((await as('guest', endpoint, 'PUT', draft)).status, 403);
  assert.equal((await as('admin', endpoint, 'PUT', draft, 'https://unrelated.example')).status, 403);
  assert.equal((await as('admin', endpoint, 'PUT', draft)).body.revision, 1);
  assert.equal((await as('phone', endpoint)).body.body, '# 본문');
  assert.equal((await as('phone', endpoint, 'PUT', { ...draft, date: '2025-12-31', revision: 1 })).body.revision, 2);
  assert.equal((await as('admin', endpoint, 'PUT', { ...draft, revision: 1 })).status, 409);
  assert.equal((await as('admin', endpoint)).body.date, '2025-12-31');
  sqlite.close();
});

test('comments remain private until approval and public responses expose only comment fields', async () => {
  const { as, sqlite } = setup();
  const endpoint = `/api/comments?post=${encodeURIComponent(post)}`;
  assert.equal((await as(null, endpoint, 'POST', { body: 'hi' })).status, 401);
  assert.equal((await as('guest', endpoint, 'POST', { body: '<b>텍스트 댓글</b>' })).status, 201);
  assert.deepEqual((await as(null, endpoint)).body, []);
  assert.equal((await as('guest', '/api/admin/comments')).status, 403);
  const pending = (await as('admin', '/api/admin/comments')).body;
  assert.equal(pending.length, 1);
  assert.equal((await as('admin', '/api/admin/comments', 'PATCH', { id: pending[0].id, status: 'approved' })).status, 200);
  const visible = await as(null, endpoint);
  assert.equal(visible.headers.get('Access-Control-Allow-Origin'), 'https://blog.example.test');
  assert.deepEqual(Object.keys(visible.body[0]).sort(), ['author', 'body', 'created', 'id']);
  assert.equal(visible.body[0].body, '<b>텍스트 댓글</b>');
  sqlite.close();
});

test('the owner sees published notes with front matter titles, topics, dates, and tags', async t => {
  const { as, sqlite } = setup();
  const path = '_posts/notes/2026-06-25-ADC Class.md';
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const route = new URL(url).pathname;
    if (route.endsWith('/git/ref/heads/main')) return Response.json({ object: { sha: 'head' } });
    if (route.endsWith('/git/commits/head')) return Response.json({ tree: { sha: 'tree' } });
    if (route.endsWith('/git/trees/tree')) return Response.json({ tree: [
      { path, sha: 'a'.repeat(40), type: 'blob' },
      { path: '_posts/notes/2026-08-01-another.md', sha: 'b'.repeat(40), type: 'blob' },
    ] });
    assert.equal(route, '/graphql');
    const { query } = JSON.parse(init.body);
    assert.match(query, /note0: object/);
    assert.match(query, /note1: object/);
    return Response.json({ data: { repository: {
      note0: { text: '---\ntitle: ADC 사용법\ncategory: AI-mobility\ndate: 2026-12-12 00:00:00 +0900\ntags: [센서]\n---\n\n내용' },
      note1: { text: '---\ntitle: Another\ncategory: Python\n---\n\nBody' },
    } } });
  });
  assert.equal((await as('guest', '/api/admin/posts')).status, 403);
  const { status, body } = await as('admin', '/api/admin/posts');
  assert.equal(status, 200);
  assert.deepEqual(body[0], { path, title: 'ADC 사용법', description: '', category: 'AI-mobility', date: '2026-12-12', tags: ['센서'] });
  assert.equal(body[1].date, '2026-08-01');
  sqlite.close();
});

test('publishes date and a new topic in one Git commit while keeping the existing note path', async t => {
  const { as, sqlite } = setup();
  const id = crypto.randomUUID();
  const endpoint = `/api/admin/drafts/${id}`;
  const path = '_posts/notes/2026/06/25/2026-06-25-ADC Class.md';
  const postSha = 'a'.repeat(40);
  const updatedSha = 'b'.repeat(40);
  const topicSource = '- key: Python\n  title: Python\n  slug: python\n';
  const original = '---\ntitle: ADC Class\ncategory: Python\ndescription: Original\ndate: 2026-06-25\ncustom: keep\n---\n\nWriting.\n';
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const route = new URL(url).pathname.split('/repos/owner/site/')[1];
    const get = init.method === 'GET';
    if (get && route === 'git/ref/heads/main') return Response.json({ object: { sha: 'head' } });
    if (get && route === 'git/commits/head') return Response.json({ tree: { sha: 'tree' } });
    if (get && route === 'git/trees/tree') return Response.json({ tree: [
      { path, sha: postSha, type: 'blob' }, { path: '_data/topics.yml', sha: 'topics', type: 'blob' },
    ] });
    if (get && route.startsWith('git/blobs/')) {
      const value = route.endsWith('/topics') ? topicSource : original;
      return Response.json({ encoding: 'base64', content: Buffer.from(value).toString('base64') });
    }
    const payload = JSON.parse(init.body);
    calls.push({ route, payload });
    if (route === 'git/trees') return Response.json({ sha: 'changedTree', tree: [{ path, sha: updatedSha }] });
    if (route === 'git/commits') return Response.json({ sha: 'commit' });
    if (route === 'git/refs/heads/main') return Response.json({ object: { sha: 'commit' } });
    throw new Error(route);
  });
  assert.equal((await as('admin', '/api/admin/topics', 'POST', { title: 'Computer Architecture' })).body.key, 'computer-architecture');
  const draft = { title: 'ADC Class', description: '설명', category: 'computer-architecture', date: '2025-12-31', body: 'Writing.', path, sha: postSha, revision: 0 };
  assert.equal((await as('admin', endpoint, 'PUT', draft)).status, 200);
  assert.equal((await as('phone', `/api/admin/post?path=${encodeURIComponent(path)}`)).body.id, id);
  const published = await as('phone', `${endpoint}/publish`, 'POST', { revision: 1 });
  assert.equal(published.status, 200);
  assert.equal(published.body.url, post);
  const files = calls[0].payload.tree;
  assert.deepEqual(files.map(entry => entry.path), ['_data/topics.yml', 'topics/computer-architecture/index.html', path]);
  const { meta } = splitPost(files[2].content);
  assert.equal(meta.custom, 'keep');
  assert.equal(meta.category, 'computer-architecture');
  assert.equal(meta.date, '2025-12-31 00:00:00 +0900');
  assert.equal(calls[2].payload.force, false);
  assert.equal((await as('admin', endpoint)).body.sha, updatedSha);
  assert.deepEqual((await as('admin', '/api/admin/drafts')).body, []);
  sqlite.close();
});
