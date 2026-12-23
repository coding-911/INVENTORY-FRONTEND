# 프론트엔드 기술 스택

> 원본(노션): https://app.notion.com/p/425b82ca31e5815eba66ff0b66bd1d51  
> 내보낸 날짜: 2026-11-27. **노션이 원본이다.** 이 파일과 노션이 다르면 노션을 따른다.

> 🎨 프론트엔드에서 쓰는 기술과 버전, 쓰지 않는 기술이다 (2026-11-27, ADR-18). 기준은 세 가지다: 사내 업무 시스템(표·입력 폼 중심, 한국어, 한 대의 서버)에 맞을 것, 생소하지 않을 것, 쓰는 사람이 많아 유지보수가 쉬울 것. 코드 규칙은 [프론트엔드 개발 컨벤션](conventions.md), 화면별 기능은 [화면 목록](../screens/screen-list.md)을 본다.

## 1. 기술과 버전

버전은 2026-11-27 기준 최신 안정판이다. 주 버전을 정하고, 정확한 버전은 설치할 때 `package-lock.json`으로 고정한다. 버전을 적지 않은 것은 설치 시점의 최신 안정판을 쓴다.

| 분류 | 기술 | 버전 | 쓰는 이유 |
|---|---|---|---|
| 실행 환경 | Node.js | 26 (Active LTS) | 개발 PC와 GitHub Actions에서 빌드할 때만 쓴다. 운영 서버는 빌드 결과(정적 파일)만 받으므로 Node가 필요 없다 |
| 패키지 관리 | npm | Node 포함 | 따로 설치할 것이 없고 가장 널리 쓴다 |
| 언어 | TypeScript | 5.x (strict) | 타입 생성 도구(openapi-typescript)가 공식 지원하는 버전이다. 6·7은 도구가 지원하면 다시 검토한다 |
| 화면 | React | 19.3 | 가장 많이 쓰는 화면 라이브러리(허브 기술 스택에서 이미 결정) |
| 빌드·개발 서버 | Vite | 8 | 빠른 개발 서버와 빌드. 개발 중 `/api` 요청을 백엔드로 넘긴다(4절) |
| 화면 이동 | React Router (데이터 모드) | 8 | React에서 가장 많이 쓰는 라우터. 브라우저에서만 도는 SPA로 쓰고 프레임워크 모드·서버 렌더링은 쓰지 않는다. 주소의 검색 조건은 Zod로 검사해 읽는다 |
| 서버 데이터 | TanStack Query | 5 | 캐시 공유, 업무 처리 뒤 무효화(컨벤션 1절) |
| 화면 부품 | Material UI (MUI) + MUI X Date Pickers(무료 버전) | 9 | React 부품 라이브러리 중 가장 널리 쓴다. 자동완성(Autocomplete)이 "고르기", 날짜 막기(shouldDisableDate)가 "업무 날짜 선택기"에 맞고, 표·입력창을 조밀하게(UI-05) 만들 수 있다. 디자인은 테마로 입힌다 |
| 글꼴 | Fontsource (Noto Sans KR·Imbue) | 5 | 운영 보안 설정(CSP)이 외부 글꼴을 막아 앱에 함께 싣는다. 한글은 쓰는 글자 조각만 받는다. 둘 다 OFL-1.1 |
| 날짜 | Day.js | | MUI 날짜 부품의 어댑터. 업무 날짜는 Asia/Seoul 기준 |
| 입력 폼·검증 | React Hook Form + Zod | 7 / 4 | 품목 줄이 많은 폼(거래 문서·입고)을 다루기 쉽고 널리 쓴다. 화면은 형식만 검사하고 업무 규칙은 서버가 검사한다 |
| API 타입·호출 | openapi-typescript + openapi-fetch | | 백엔드 `openapi.json`에서 타입을 만들고, 그 타입으로 fetch를 부른다(3절). 만들어지는 코드가 적고 단순하다 |
| 테스트 | Vitest + React Testing Library, MSW, Playwright | MSW 2 | 부품·화면 테스트, 가짜 서버(백엔드 없이 화면 개발), 검수 시나리오 자동 테스트 |
| 코드 품질 | ESLint + typescript-eslint, Prettier | | 커밋 전 형식 정리, CI에서 검사 |

## 2. 쓰지 않는 것

| 기술 | 쓰지 않는 이유 |
|---|---|
| Next.js, React Router 프레임워크 모드, 서버 렌더링 | 로그인해야 쓰는 사내 시스템이라 검색 노출이 필요 없다. Nginx가 정적 파일만 주면 되고 서버에 Node를 두지 않는다 |
| Redux, Zustand 등 전역 상태 라이브러리 | 서버 데이터는 TanStack Query, 검색 조건은 주소, 로그인 정보는 내 정보 API로 충분하다 |
| axios | openapi-fetch가 브라우저 fetch를 쓴다 |
| Tailwind 등 다른 CSS 프레임워크, 다른 부품 라이브러리 | MUI 스타일과 섞으면 모양과 규칙이 두 갈래가 된다 |
| Moment.js | 더 이상 개발되지 않는다. Day.js를 쓴다 |
| 다국어 라이브러리 | 한국어만 쓴다 |
| 차트 라이브러리 | 지금 화면에 차트가 없다(홈은 숫자). 필요해지면 그때 정한다 |
| TypeScript 6·7 | 1절 이유. 도구가 지원하면 다시 검토 |
| TanStack Table | 목록은 서버가 페이지·정렬을 하고 검색 조건은 주소에 둔다. 화면이 할 일은 열을 그리고 금액 열을 권한에 따라 빼는 것뿐이라 MUI 표와 공통 목록 표(`ListTable`)로 충분하다. 클라이언트 정렬·열 숨기기가 필요해지면 다시 검토 |

## 3. API 타입이 오는 길

백엔드와 프론트는 GitHub 저장소가 다르다. 프론트는 백엔드 코드를 보지 않고 OpenAPI 파일만 본다 (2026-11-27 확정).

1. 백엔드: API를 바꾸는 PR에 `docs/api/openapi.json`을 함께 커밋한다. 파일은 빌드가 만들고, CI가 커밋된 파일이 최신인지 비교한다. PR 리뷰에서 API 변경이 파일 차이로 보인다.
2. 프론트: `npm run gen:api`가 로컬의 `../backend/docs/api/openapi.json`을 `src/api/openapi.json`으로 복사하고 `src/api/schema.d.ts`를 만든다. 두 파일 모두 커밋한다. 어느 백엔드 버전 기준인지는 커밋 메시지에 백엔드 PR 번호로 적는다.
3. 프론트 CI는 커밋된 타입으로 타입 검사·테스트·빌드를 한다. 백엔드 저장소에 접근할 필요가 없다.

## 4. 개발 PC에서 같이 띄우기

- Vite 개발 서버가 `/api` 요청을 로컬 백엔드로 넘긴다(proxy). 화면과 API가 같은 주소가 되어 로그인 쿠키가 그대로 따라간다. CORS 설정이 필요 없다.
- 백엔드 없이 작업할 때는 MSW 가짜 서버를 켠다.

## 5. 저장소 구조

```txt
frontend/
├── CLAUDE.md
├── docs/                노션 사본 (api, rules, screens, dev)
├── src/
│   ├── main.tsx
│   ├── router.tsx       라우트 정의. 라우트 id = 화면 ID(S-41 등). 화면은 열 때 불러온다(lazyScreen)
│   ├── theme.ts         MUI 테마 (색·글꼴·크기·부품 모양·한국어)
│   ├── api/             openapi.json, schema.d.ts(생성), client.ts, invalidation.ts(무효화 목록)
│   ├── auth/            내 정보(useMe), 권한 상수, Can·useCan
│   └── screens/         화면 폴더 = 그 화면이 주로 부르는 백엔드 모듈
│       ├── common/      화면 틀·왼쪽 메뉴·공통 부품(공통 컴포넌트 문서)·로그인·비밀번호 (S-01–S-03)
│       ├── user/        사용자·역할 (S-91, S-97)
│       ├── product/     제품·구성 묶음·품목군 (S-20–S-24, S-92)
│       ├── cost/        금액·통화 (S-86–S-87, S-93)
│       └── …            나머지 화면도 같은 규칙 (partner, warehouse, project, inventory 등)
├── e2e/                 Playwright (묶음별 스모크, 검수 시나리오 AT-xx). 로컬 백엔드에 대고 PC의 Edge로 돈다
├── deploy/nginx.conf    운영 Nginx 설정 (6절)
├── Dockerfile           운영 화면 이미지 (6절)
└── package.json
```

화면 파일은 `router.tsx`의 `lazyScreen`으로만 불러온다. 바로 import하면 모든 화면이 앱의 첫 묶음과 화면 테스트마다 딸려 온다. 다른 화면이 쓰는 주소는 화면 파일이 아니라 옆의 `.ts`에 둔다. 나머지 화면은 첫 화면이 뜬 뒤 미리 받아 두어 옮길 때 기다리지 않고, 앱을 열어 둔 채 새 버전이 배포돼도 받아 둔 화면은 그대로 열린다. 파일을 못 받으면 `ScreenError`가 새로고침을 안내한다.

화면 폴더는 화면 번호대·메뉴가 아니라 백엔드 모듈로 나눈다. 메뉴는 업무로 묶어서 한 묶음(예: 설정)에 사용자·통화·초기 재고처럼 다른 모듈 화면이 섞인다. 같은 모듈의 화면은 API 타입·캐시 키·조회 함수를 같이 쓰므로 한 폴더에 둔다.

## 6. 배포

- 화면은 Nginx 이미지 `asset-frontend:X.Y.Z`(Nginx stable + `dist/` + `deploy/nginx.conf`)로 낸다. main의 커밋에 `vX.Y.Z` 태그를 올리면 Release 워크플로가 검사·빌드 뒤 이미지 파일(tar.gz)을 결과물로 남긴다. 서버에는 Node를 두지 않는다.
- 서버에서는 백엔드 `deploy/deploy.sh`가 백엔드 이미지와 함께 띄우고 되돌린다(백엔드 기술 스택 3.1, `deploy/README.md`).
- Nginx 설정을 이 저장소에 두는 이유: 화면 주소 처리(SPA)·캐시·보안 헤더가 화면 빌드와 함께 바뀐다. 이미지 하나로 버전을 맞추고 되돌린다.
- `nginx.conf`: 80 → 443, `/api/`만 앱(`app:8080`)으로 넘긴다(Docker DNS로 매번 찾음), 본문 21MB, 로그인 경로 IP마다 1분 5번(연속 5번까지 더). 막히면 API 오류 형식으로 429 `TOO_MANY_REQUESTS`, 본문 초과는 413 `FILE_TOO_LARGE`. 화면에는 `Content-Security-Policy`(스크립트는 같은 출처만, 스타일은 MUI 때문에 인라인 허용)·`Referrer-Policy: same-origin`·`X-Frame-Options: DENY`. `/assets/`는 1년 캐시, `index.html`은 매번 확인.
- CSP가 `new Function`을 막으므로 Zod의 JIT를 끈다(`src/zodConfig.ts`, `main.tsx`가 맨 먼저 불러온다).
