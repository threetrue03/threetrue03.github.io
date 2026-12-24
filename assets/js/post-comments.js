const comments = document.getElementById('comments');
const status = comments.querySelector('.post-comments-status');
const list = comments.querySelector('.post-comments-list');
const api = new URL('/api/comments', comments.dataset.studio);
api.searchParams.set('post', comments.dataset.post);
const writeLink = new URL('/', comments.dataset.studio);
writeLink.searchParams.set('comment', comments.dataset.post);
comments.querySelector('a').href = writeLink.href;

try {
  const response = await fetch(api, { credentials: 'omit' });
  if (!response.ok) throw new Error();
  const entries = await response.json();
  status.textContent = entries.length ? '' : '아직 댓글이 없습니다.';
  for (const entry of entries) {
    const article = document.createElement('article');
    const author = document.createElement('strong');
    author.textContent = entry.author;
    const time = document.createElement('time');
    const date = new Date(entry.created * 1000);
    time.dateTime = date.toISOString();
    time.textContent = ` · ${date.toLocaleDateString('ko-KR', { timeZone: 'Asia/Seoul' })}`;
    const message = document.createElement('p');
    message.textContent = entry.body;
    article.append(author, time, message);
    list.append(article);
  }
} catch {
  status.textContent = '지금은 댓글을 불러올 수 없습니다.';
}
