# INVENTORY-FRONTEND

INVENFOLD(재고관리 시스템) 프론트엔드 (React + TypeScript + Vite). 기술 스택: [`docs/dev/tech-stack.md`](docs/dev/tech-stack.md)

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

## 검수용 자료

화면 검수에 필요한 상태를 빈 DB에 API로 넣는다(`scripts/review-data.ts`): 마감된 달 2개(기준일이 든 달·지난달, 지난달에 입고·검수·출고·옮기기), 진행 중 실사, 검수 대기, 발주 없이 입고 확인 대기, 폐기 승인 대기, 만료 임박 보증, 정합성 문제 1건(C9, 이것만 SQL), 기본 역할마다 계정 하나(비밀번호는 모두 `review1234`, 관리자 포함).

```bash
# 1. 로컬 DB 컨테이너에 빈 DB를 만든다
docker exec asset-local-postgres-1 psql -U asset -d postgres -c "CREATE DATABASE asset_review_data"
# 2. 백엔드를 그 DB에 붙여 띄운다(백엔드 저장소, local 프로필). 예: 8083
#    SPRING_DATASOURCE_URL=jdbc:postgresql://localhost:5432/asset_review_data SERVER_PORT=8083 ./gradlew bootRun
# 3. 자료를 넣고, 화면은 그 백엔드로 띄운다
BACKEND_URL=http://localhost:8083 npm run review-data
BACKEND_URL=http://localhost:8083 npm run dev
```

빈 DB가 아니면 멈춘다. 날짜는 실행한 날 기준이다(기준일 = 두 달 전 말일). 보증 만료 알림은 local 프로필의 10분마다 작업이 만든다. 환경 변수 `REVIEW_DB`·`PG_CONTAINER`·`REVIEW_PASSWORD`로 DB·컨테이너 이름·비밀번호를 바꾼다.
