import { listPosts, listTopics, loadPost, notePath, publishPost, RequestError, slug, validDate, koreanDay } from './github.js';

const ttl = 7 * 86400;
const now = () => Math.floor(Date.now() / 1000);
const cookieValue = (request, key) => request.headers.get('Cookie')?.split(';').map(part => part.trim())
  .find(part => part.startsWith(`${key}=`))?.slice(key.length + 1);
const cookie = (key, value, age) => `${key}=${value}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${age}`;
const encode = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const random = () => encode(crypto.getRandomValues(new Uint8Array(32)));
const digest = async value => encode(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))));
const idPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const userAgent = { 'User-Agent': 'sejin-studio', Accept: 'application/json' };
const json = (data, status = 200, headers = {}) => Response.json(data, {
  status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers },
});

export function postKey(value) {
  if (typeof value !== 'string') return null;
  const hit = /^\/posts\/([^/?#]+)\/$/.exec(value);
  if (!hit) return null;
  try {
    const segment = decodeURIComponent(hit[1]);
    if (!segment || ['.', '..'].includes(segment) || /[/\\\u0000-\u001f\u007f]/.test(segment)) return null;
    return `/posts/${encodeURIComponent(segment)}/`;
  } catch {
    return null;
  }
}

async function readJSON(request) {
  if (!request.headers.get('Content-Type')?.startsWith('application/json')) throw new RequestError(415, 'JSON 요청이 필요합니다.');
  if (!request.body) throw new RequestError(400, '요청 본문이 비어 있습니다.');
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let text = '';
  for (;;) {
    const part = await reader.read();
    if (part.done) break;
    size += part.value.length;
    if (size > 1_500_000) {
      await reader.cancel();
      throw new RequestError(413, '저장할 글이 너무 큽니다.');
    }
    text += decoder.decode(part.value, { stream: true });
  }
  try {
    const data = JSON.parse(text + decoder.decode());
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error();
    return data;
  } catch {
    throw new RequestError(400, '요청 형식이 올바르지 않습니다.');
  }
}

async function session(request, env) {
  const token = cookieValue(request, '__Host-sejin_session');
  if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const row = await env.DB.prepare('SELECT user_id, login FROM sessions WHERE id = ? AND expires > ?')
    .bind(await digest(token), now()).first();
  return row ? { id: row.user_id, login: row.login, admin: row.user_id === env.ADMIN_GITHUB_ID } : null;
}

function redirect(url, cookies = []) {
  const headers = new Headers({ Location: url, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
  for (const value of cookies) headers.append('Set-Cookie', value);
  return new Response(null, { status: 302, headers });
}

async function auth(request, env, url) {
  if (!env.GH_CLIENT_ID || !env.GH_CLIENT_SECRET) throw new RequestError(503, 'GitHub 로그인이 아직 설정되지 않았습니다.');
  const callback = `${url.origin}/auth/callback`;
  if (url.pathname === '/auth/login') {
    const comment = postKey(url.searchParams.get('comment'));
    const next = comment ? `/?comment=${encodeURIComponent(comment)}` : '/';
    const state = random();
    const verifier = random();
    await env.DB.batch([
      env.DB.prepare('DELETE FROM oauth_states WHERE expires <= ?').bind(now()),
      env.DB.prepare('INSERT INTO oauth_states VALUES (?, ?, ?, ?)').bind(state, verifier, next, now() + 600),
    ]);
    const authorize = new URL('https://github.com/login/oauth/authorize');
    authorize.search = new URLSearchParams({
      client_id: env.GH_CLIENT_ID, redirect_uri: callback, state,
      code_challenge: await digest(verifier), code_challenge_method: 'S256',
    });
    return redirect(authorize.href, [cookie('__Host-sejin_oauth', state, 600)]);
  }
  const state = url.searchParams.get('state');
  const code = url.searchParams.get('code');
  if (!code || !state || state !== cookieValue(request, '__Host-sejin_oauth')) throw new RequestError(400, '로그인 요청이 만료되었습니다. 다시 시작해 주세요.');
  const saved = await env.DB.prepare('DELETE FROM oauth_states WHERE state = ? AND expires > ? RETURNING verifier, next')
    .bind(state, now()).first();
  if (!saved) throw new RequestError(400, '로그인 요청이 만료되었습니다. 다시 시작해 주세요.');
  const exchange = await fetch('https://github.com/login/oauth/access_token', {
    method: 'POST', headers: userAgent,
    body: new URLSearchParams({
      client_id: env.GH_CLIENT_ID, client_secret: env.GH_CLIENT_SECRET,
      redirect_uri: callback, code, code_verifier: saved.verifier,
    }),
    signal: AbortSignal.timeout(12000),
  });
  const { access_token: token } = await exchange.json();
  if (!exchange.ok || !token) throw new RequestError(401, 'GitHub 로그인에 실패했습니다.');
  const profile = await fetch('https://api.github.com/user', {
    headers: { ...userAgent, Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(12000),
  });
  const user = await profile.json();
  if (!profile.ok || !Number.isSafeInteger(user.id) || typeof user.login !== 'string') throw new RequestError(401, 'GitHub 계정을 확인할 수 없습니다.');
  const sessionToken = random();
  const previous = cookieValue(request, '__Host-sejin_session');
  const queries = [env.DB.prepare('DELETE FROM sessions WHERE expires <= ?').bind(now())];
  if (previous) queries.push(env.DB.prepare('DELETE FROM sessions WHERE id = ?').bind(await digest(previous)));
  queries.push(env.DB.prepare('INSERT INTO sessions VALUES (?, ?, ?, ?)').bind(await digest(sessionToken), String(user.id), user.login, now() + ttl));
  await env.DB.batch(queries);
  return redirect(saved.next, [cookie('__Host-sejin_session', sessionToken, ttl), cookie('__Host-sejin_oauth', '', 0)]);
}

const draftView = row => ({ id: row.id, revision: row.revision, updated: row.updated, ...JSON.parse(row.data) });

const fields = { title: 200, description: 1000, body: 1_000_000, date: 10, category: 160 };
function draftFields(data) {
  const result = {};
  for (const [key, max] of Object.entries(fields)) {
    const value = data[key];
    if (typeof value !== 'string' || value.length > max) throw new RequestError(400, '입력 값의 길이나 형식을 확인해 주세요.');
    result[key] = key === 'body' ? value : value.trim();
  }
  if (result.date && !validDate(result.date)) throw new RequestError(400, '작성일을 확인해 주세요.');
  if (data.path && (!notePath(data.path) || !/^[0-9a-f]{40}$/i.test(data.sha ?? ''))) throw new RequestError(400, '기존 글의 버전을 확인해 주세요.');
  return { ...result, path: data.path || null, sha: data.path ? data.sha : null };
}

function assertPublishable(draft) {
  if (!draft.title || !draft.description || !draft.category || !draft.body.trim() || !validDate(draft.date)) {
    throw new RequestError(400, '제목, 설명, 토픽, 작성일, 본문을 확인해 주세요.');
  }
  if (draft.date > koreanDay()) throw new RequestError(400, '바로 공개할 글의 작성일은 오늘까지 선택할 수 있습니다.');
}

async function admin(request, env, url) {
  const { pathname } = url;
  const method = request.method;
  const db = env.DB;
  if (pathname === '/api/admin/topics') {
    if (method === 'GET') return json(await listTopics(env));
    if (method === 'POST') {
      const { title } = await readJSON(request);
      const name = typeof title === 'string' ? title.trim().normalize('NFC') : '';
      const key = slug(name);
      if (!key || name.length > 60) throw new RequestError(400, '토픽 이름을 60자 이하로 입력해 주세요.');
      const topics = await listTopics(env);
      if (topics.some(topic => topic.slug === key || topic.title.toLowerCase() === name.toLowerCase())) {
        throw new RequestError(409, '이미 있는 토픽입니다.');
      }
      const result = await db.prepare('INSERT OR IGNORE INTO topics (key, slug, title) VALUES (?, ?, ?)')
        .bind(key, key, name).run();
      if (!result.meta.changes) throw new RequestError(409, '이미 있는 토픽입니다.');
      return json({ key, slug: key, title: name }, 201);
    }
  }
  if (pathname === '/api/admin/posts' && method === 'GET') return json(await listPosts(env));
  if (pathname === '/api/admin/post' && method === 'GET') {
    const path = url.searchParams.get('path');
    if (!notePath(path)) throw new RequestError(400, '기술 노트 경로가 올바르지 않습니다.');
    const row = await db.prepare('SELECT * FROM drafts WHERE path = ?').bind(path).first();
    if (row?.has_changes) return json(draftView(row));
    const post = await loadPost(env, path);
    return json(row ? { ...post, id: row.id, revision: row.revision } : post);
  }
  if (pathname === '/api/admin/drafts' && method === 'GET') {
    const { results } = await db.prepare('SELECT * FROM drafts WHERE has_changes = 1 ORDER BY updated DESC').all();
    return json(results.map(row => {
      const { id, updated, title, category, date } = draftView(row);
      return { id, updated, title, category, date };
    }));
  }
  if (pathname === '/api/admin/comments' && method === 'GET') {
    const { results } = await db.prepare("SELECT id, post, author, body, created FROM comments WHERE status = 'pending' ORDER BY created DESC LIMIT 100").all();
    return json(results);
  }
  if (pathname === '/api/admin/comments' && method === 'PATCH') {
    const { id, status } = await readJSON(request);
    if (typeof id !== 'string' || !idPattern.test(id) || !['approved', 'rejected'].includes(status)) throw new RequestError(400, '댓글 상태가 올바르지 않습니다.');
    const result = await db.prepare("UPDATE comments SET status = ? WHERE id = ? AND status = 'pending'").bind(status, id).run();
    if (!result.meta.changes) throw new RequestError(409, '이미 처리한 댓글입니다.');
    return json({ ok: true });
  }

  const match = /^\/api\/admin\/drafts\/([^/]+)(\/publish)?$/.exec(pathname);
  if (!match || !idPattern.test(match[1])) throw new RequestError(404, '요청을 찾을 수 없습니다.');
  const [, id, publishing] = match;
  if (!publishing && method === 'GET') {
    const row = await db.prepare('SELECT * FROM drafts WHERE id = ?').bind(id).first();
    if (!row) throw new RequestError(404, '초안을 찾을 수 없습니다.');
    return json(draftView(row));
  }
  if (!publishing && method === 'PUT') {
    const data = await readJSON(request);
    const { revision } = data;
    if (!Number.isSafeInteger(revision) || revision < 0) throw new RequestError(400, '초안 버전이 올바르지 않습니다.');
    const draft = draftFields(data);
    const updated = now();
    const serialized = JSON.stringify(draft);
    const query = revision === 0
      ? db.prepare('INSERT OR IGNORE INTO drafts (id, path, revision, data, updated) VALUES (?, ?, 1, ?, ?)')
        .bind(id, draft.path, serialized, updated)
      : db.prepare('UPDATE drafts SET data = ?, updated = ?, has_changes = 1, revision = revision + 1 WHERE id = ? AND path IS ? AND revision = ? AND locked_until <= ?')
        .bind(serialized, updated, id, draft.path, revision, updated);
    const { meta } = await query.run();
    if (!meta.changes) throw new RequestError(409, '다른 기기에서 초안이 변경되었거나 게시 중입니다. 편집 내용을 복사하고 최신 초안을 열어 주세요.');
    return json({ id, revision: revision + 1, updated });
  }
  if (publishing && method === 'POST') {
    const { revision } = await readJSON(request);
    const deadline = now() + 180;
    const row = await db.prepare('UPDATE drafts SET locked_until = ? WHERE id = ? AND revision = ? AND locked_until <= ? RETURNING *')
      .bind(deadline, id, Number.isSafeInteger(revision) ? revision : -1, now()).first();
    if (!row) throw new RequestError(409, '초안이 변경되었거나 게시 중입니다.');
    try {
      const draft = draftView(row);
      assertPublishable(draft);
      const published = await publishPost(env, draft);
      const updated = now();
      const data = draftFields({ ...draft, ...published });
      await db.prepare('UPDATE drafts SET data = ?, path = ?, has_changes = 0, revision = revision + 1, updated = ?, locked_until = 0 WHERE id = ? AND locked_until = ?')
        .bind(JSON.stringify(data), published.path, updated, id, deadline).run();
      return json({ ...published, revision: revision + 1, updated });
    } finally {
      await db.prepare('UPDATE drafts SET locked_until = 0 WHERE id = ? AND locked_until = ?').bind(id, deadline).run();
    }
  }
  throw new RequestError(404, '요청을 찾을 수 없습니다.');
}

async function comments(request, env, url, user) {
  const post = postKey(url.searchParams.get('post'));
  if (!post) throw new RequestError(400, '댓글을 읽을 글 주소를 확인해 주세요.');
  if (request.method === 'GET') {
    const { results } = await env.DB.prepare("SELECT id, author, body, created FROM comments WHERE post = ? AND status = 'approved' ORDER BY created DESC LIMIT 100")
      .bind(post).all();
    return json(results, 200, { 'Access-Control-Allow-Origin': new URL(env.SITE_URL).origin, Vary: 'Origin' });
  }
  if (request.method !== 'POST') throw new RequestError(405, '허용하지 않는 요청입니다.');
  if (!user) throw new RequestError(401, '댓글을 쓰려면 GitHub 로그인이 필요합니다.');
  const { body } = await readJSON(request);
  const text = typeof body === 'string' ? body.trim() : '';
  if (!text || text.length > 2000) throw new RequestError(400, '댓글은 1자 이상 2,000자 이하로 입력해 주세요.');
  const date = now();
  const result = await env.DB.prepare(`INSERT INTO comments (id, post, user_id, author, body, status, created)
    SELECT ?, ?, ?, ?, ?, 'pending', ?
    WHERE NOT EXISTS (SELECT 1 FROM comments WHERE user_id = ? AND created > ?)`)
    .bind(crypto.randomUUID(), post, user.id, user.login, text, date, user.id, date - 30).run();
  if (!result.meta.changes) throw new RequestError(429, '잠시 후 다시 작성해 주세요.');
  return json({ status: 'pending' }, 201);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    try {
      if (request.method === 'GET' && ['/auth/login', '/auth/callback'].includes(url.pathname)) return await auth(request, env, url);
      if (!['GET', 'HEAD'].includes(request.method) && request.headers.get('Origin') !== url.origin) {
        throw new RequestError(403, '같은 사이트에서만 요청할 수 있습니다.');
      }
      const user = url.pathname === '/api/comments' && request.method === 'GET' ? null : await session(request, env);
      if (url.pathname === '/api/session' && request.method === 'GET') return json({ user, siteUrl: env.SITE_URL });
      if (url.pathname === '/auth/logout' && request.method === 'POST') {
        const token = cookieValue(request, '__Host-sejin_session');
        if (token) await env.DB.prepare('DELETE FROM sessions WHERE id = ?').bind(await digest(token)).run();
        return json({ ok: true }, 200, { 'Set-Cookie': cookie('__Host-sejin_session', '', 0) });
      }
      if (url.pathname === '/api/comments') return await comments(request, env, url, user);
      if (url.pathname.startsWith('/api/admin/')) {
        if (!user?.admin) throw new RequestError(user ? 403 : 401, '블로그 관리자만 사용할 수 있습니다.');
        return await admin(request, env, url);
      }
      throw new RequestError(404, '요청을 찾을 수 없습니다.');
    } catch (error) {
      if (error instanceof RequestError) return json({ error: error.message }, error.status);
      console.error('Studio request failed', error.name, url.pathname);
      return json({ error: '요청을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.' }, 500);
    }
  },
};
