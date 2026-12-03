# INVENTORY-FRONTEND

재고관리 시스템 프론트엔드 (React + TypeScript + Vite). 기술 스택: [`docs/dev/tech-stack.md`](docs/dev/tech-stack.md)

- 백엔드: [coding-911/INVENTORY-BACKEND](https://github.com/coding-911/INVENTORY-BACKEND)
- 설계 문서: [`docs/`](docs/README.md) (노션 사본. `api/`·`rules/`는 백엔드 `docs/`와 같은 내용)
- 설계 원본: 노션 [재고관리](https://app.notion.com/p/408b82ca31e58069b467c00b694e7eee)

## 명령

```bash
npm install
npm run gen:api    # ../backend/docs/api/openapi.json → src/api/openapi.json, schema.d.ts
npm run dev        # http://localhost:5173, /api는 로컬 백엔드(localhost:8080)로 넘긴다
npm run lint && npm run typecheck && npm test && npm run build
npm run e2e        # Playwright 스모크. 로컬 백엔드(admin / 1234)를 먼저 띄운다. 개발 서버는 알아서 띄운다
```

백엔드와 같이 띄울 때는 백엔드 저장소에서 `./gradlew bootRun`(local 프로필)을 먼저 켠다.
