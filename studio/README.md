# sejin.dev 글 관리

관리자 전용 Markdown 편집, 기기 간 초안 저장, 토픽 추가, 댓글 승인을 처리하는 Cloudflare Worker입니다. 공개 사이트는 기존 Jekyll과 GitHub Pages에서 서비스합니다. 게시된 글의 작성일은 Notes의 아카이브와 기록 활동에 사용됩니다.

## 배포

1. Node.js 22.12 이상에서 이 디렉터리의 의존성을 `npm ci`로 설치합니다. `npx wrangler login`으로 Cloudflare 계정에 연결한 뒤 `npx wrangler d1 create sejin-studio`를 실행합니다. 생성된 DB ID를 `wrangler.jsonc`의 `d1_databases[0].database_id`에 입력합니다.
2. Cloudflare에서 사용할 Worker HTTPS 주소를 정합니다. GitHub에 OAuth App을 등록하고 홈페이지 주소는 Worker 주소로, Authorization callback URL은 해당 주소의 `/auth/callback`으로 설정합니다. GitHub 앱은 사용자 식별에만 사용합니다.
3. GitHub의 fine-grained personal access token에서 `threetrue03/threetrue03.github.io` 하나에 **Contents · Read and write**를 줍니다. Worker의 `GH_CLIENT_ID`, `GH_CLIENT_SECRET`, `GH_PUBLISH_TOKEN`은 각각 `npx wrangler secret put 이름`으로 등록합니다. `ADMIN_GITHUB_ID`는 저장소 소유자의 GitHub 계정 ID입니다.
4. `npx wrangler d1 migrations apply DB --remote`를 실행하고 `npm run deploy`로 배포합니다. Worker에서 관리자 및 일반 계정의 권한, 초안 저장과 댓글 승인을 확인합니다.
5. 블로그의 `_config.yml`에서 `studio_url`을 Worker HTTPS 주소로 설정하고 `main`에 반영합니다. 사이트 헤더에 글 관리 링크가, 개별 글에는 댓글이 나타납니다.

Worker의 `GITHUB_AUTHOR_EMAIL`은 사이트의 게시 소스에 Push 권한이 있는 계정에 연결된 주소여야 합니다. 운영 배포에서는 GitHub 저장 테스트 후 Pages 빌드 상태도 확인합니다.

## 확인

`npm test`는 초안 동기화와 충돌, 접근 권한, 댓글 승인, 기존 글의 주소와 날짜, 새 토픽 게시를 검사합니다. `npm run build`로 배포용 화면을 빌드합니다.
