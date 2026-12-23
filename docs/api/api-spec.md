# API 명세서

> 원본(노션): https://app.notion.com/p/408b82ca31e580d19b7ee382dacd572b  
> 내보낸 날짜: 2026-11-26. **노션이 원본이다.** 이 파일과 노션이 다르면 노션을 따른다.

> 🔌 재고관리 시스템 백엔드 API의 **설계용 명세**다. 최종본은 코드(springdoc)가 만든 OpenAPI이며, 개발 후 둘을 대조해 차이를 고친다. API 목록의 기준은 [기능별 가이드](https://app.notion.com/p/df42d680754d4861a1c741bff51dedfd)이고, 필드는 [테이블 정의서](https://app.notion.com/p/408b82ca31e58080bd5deb903f3026c6), 동작·검증은 [재고 원장 처리 규칙](https://app.notion.com/p/53340b01efa54f16a6217503509ca182)와 [불변 조건 목록](https://app.notion.com/p/795f92f07cab4e38860d4e9f1e6df2d0), 검수 기준은 [요구사항](https://app.notion.com/p/c6543c33806d46cf9c93e158c42ba650)를 따른다.

> 🎨 이 페이지는 전부 요구사항 정의서 v1.1 이후 새로 작성한 내용이라 파란 글씨로 표기한다.

## 1. 공통 규칙

### 1.1 경로

- 형식은 `/api/v1/{모듈}/{리소스}`, 리소스는 **단수형**, kebab-case다 (2026-11-23 결정).
- 모듈의 대표 리소스는 모듈 경로 자체를 쓴다. 예: 제품 목록 `/api/v1/product`, 제품 상세 `/api/v1/product/{id}`, 품목군 `/api/v1/product/category`. ID는 UUID라 하위 리소스 이름과 헷갈리지 않는다(2026-11-23 숫자 → UUID, 1.13절).
- 모듈 경로: user, product, warehouse, partner, inventory, equipment, project, allocation, delivery, loan, cost, dashboard, importing, admin(승인·확인 대기함, 알림, 정합성 점검 결과, 2026-11-23 추가). common 모듈은 API가 없고 중복 요청 키 테이블만 갖는다 ([디렉토리 구조](https://app.notion.com/p/408b82ca31e5802da847f03723e75a89) 3절).

| 구분 | 메서드 | 경로 예 |
|---|---|---|
| 목록 조회 | GET | `/api/v1/product` |
| 상세 조회 | GET | `/api/v1/product/{id}` |
| 등록 | POST | `/api/v1/product` |
| 수정 (바꾸는 항목만 보냄) | PATCH | `/api/v1/product/{id}` |
| 삭제 (소프트 삭제) | DELETE | `/api/v1/project/trade-document/{id}` |
| 업무 동작 (재고·장비·문서가 바뀌는 처리) | POST | `/api/v1/delivery/receipt`, `/api/v1/inventory/transfer` |
| 승인·반려 | POST | `/api/v1/admin/review/{id}/approve`, `…/reject`, `…/confirm`, `…/withdraw` (모든 승인·확인을 여기 하나로) |
| 처리 묶음 조회 | GET | `/api/v1/inventory/stock-transaction?type=RECEIPT` |

### 1.2 쓰기 API는 업무 동작별로 나눈다

- 입고, 출고, 이동, 검수 판정, 공급사 반품, 교체, 폐기처럼 업무 동작마다 API를 따로 둔다 (2026-11-23 결정). 동작마다 권한·필수 항목·검증이 다르기 때문이다.
- 동작 이름은 처리 유형 코드를 kebab-case로 바꾼 것을 기본으로 한다. 예: `SUPPLIER_RETURN` → `supplier-return` ([재고 원장 처리 규칙](https://app.notion.com/p/53340b01efa54f16a6217503509ca182) 4절).
- 조회는 처리 묶음 하나로 모아서 하고, 처리 유형으로 거른다.
- **경로의 모듈은 그 업무를 맡는 모듈이다** (2026-11-23). 거래 문서에 걸린 처리(발주 입고, 출고, 직납, 고객·공급사 반품)와 그 정정은 `delivery`, 재고만 움직이는 처리(이동, 검수 판정, 발주 없이 입고, 조정, 초기 재고)와 그 정정, 처리 취소는 `inventory`. 정정은 원래 처리 API 아래 `…/{transactionId}/correction`에 둔다. inventory는 거래 문서를 볼 수 없으므로(디렉토리 구조 5절) 발주 잔량을 확인하는 처리는 delivery가 맡고 원장은 InventoryCommands로 요청한다. inventory가 취소한 처리가 문서 수량에 영향을 주면 inventory api `TransactionReversals`를 위 모듈이 구현해 같은 트랜잭션에서 바꾼다(INV-75).
- 승인·반려·확인은 대기함 API(`/api/v1/admin/review`) 하나로 한다. 대상 모듈은 이벤트를 받아 반영한다 (2026-11-23).
- 요청한 사람은 대기 중인 승인 요청을 거둔다(`POST …/review/{id}/withdraw`, body `version`·`reason`(선택), `Idempotency-Key`). 승인 종류만이고 상태는 `WITHDRAWN`(거둠)이 된다. 대상은 요청 전으로 돌아간다: 폐기 묶음은 `WITHDRAWN`(묶였던 장비·수량이 풀림), 대여 승인은 `REQUIRED`, 동급 모델 정산 기록은 `WITHDRAWN`, 실사는 진행 중. 알림은 만들지 않는다. 요청한 사람이 아니면 403(볼 수 없는 요청은 404). 대상이 취소·삭제되거나 고쳐서 다시 요청하거나 다시 세게 되어 닫힌 요청도 `WITHDRAWN`이다. 여러 요청을 한 번에 승인하는 API는 두지 않는다 (INV-62).
- 확인 요청(발주 없이 입고·시리얼 수정·대차 기한 변경)은 변경마다 하나씩 만든다. 같은 대상에 확인 전인 요청이 있어도 새로 만든다 (INV-77).
- 기능별 가이드 하나가 API 여러 개가 될 수 있다. 예: 재고 실사 = 시작, 수량 입력, 대조, 승인, 반려.

### 1.3 인증과 권한

- 방식: **서버 세션 로그인** (2026-11-25 결정, OAuth2 + JWT에서 바꿈. ADR-17 "인증 방식: 세션 로그인", 결정마다 후보와 이유는 `docs/adr/adr-17-session-login.md`). 프론트 로그인 화면이 `POST /api/v1/user/login`으로 아이디·비밀번호를 보내면 서버가 세션을 만들어 HttpOnly 쿠키(`SESSION`)로 준다. 그 뒤 요청에는 브라우저가 쿠키를 자동으로 붙인다. 프론트는 토큰을 다루지 않는다. 로그아웃은 `POST /api/v1/user/logout`.
- 세션은 DB(`auth.spring_session`, Spring Session JDBC)에 둔다. 서버를 다시 켜도 로그인이 유지된다. **마지막 요청 뒤 8시간**이 지나면 끝나고 다시 로그인한다.
- 쿠키 `SESSION`은 HttpOnly·SameSite=Lax이고 HTTPS 요청이면 Secure다. 화면과 API는 같은 주소에서 쓴다(Nginx가 `/api`를 백엔드로 넘김). 그래서 CORS 설정이 없다. 개발 중에는 Vite 프록시로 같은 주소처럼 쓴다.
- CSRF: 쿠키를 자동으로 보내는 방식이라, 쓰기 요청(POST·PATCH·DELETE, 로그인·로그아웃 포함)은 `XSRF-TOKEN` 쿠키 값을 `X-XSRF-TOKEN` 헤더에 넣어 보낸다. 서버가 쿠키가 없는 응답마다 넣어 주고, 로그인하면 값을 바꾼다. 헤더가 없거나 다르면 403 `FORBIDDEN`.
- 없는 아이디·틀린 비밀번호는 모두 401 `LOGIN_FAILED`다. 어느 경우인지 알려 주면 있는 아이디를 알아낼 수 있어서 구분하지 않는다. 비밀번호는 맞는데 사용 중지된 계정은 403 `ACCOUNT_INACTIVE`다. 비밀번호를 아는 사람에게만 보이므로 아이디가 드러나지 않고, 다시 입력해도 소용없으니 관리자에게 문의하라고 알린다. 사용 중지 계정도 비밀번호가 틀리면 `LOGIN_FAILED`다 (2026-11-25). 성공하면 `users.last_login_at`을 기록하고 `Me`를 돌려준다.
- 세션에는 **사용자 ID와 로그인 시각만** 저장한다. 서버는 요청마다 DB에서 계정의 역할과 그 역할의 권한을 읽어 판단한다. 그래서 권한은 항상 DB의 최신 값이다 (2026-11-25). 프론트는 `Me`(로그인 응답, `GET /api/v1/user/me`)의 permissions로 메뉴를 그린다.
- `USER_MANAGE` 권한자가 계정의 역할·사용 여부·비밀번호를 바꾸면 그 사용자의 `tokens_valid_after`(세션 무효 기준 시각, 컬럼 이름은 그대로 둔다)를 지금으로 기록한다(INV-80). 서버는 요청마다 계정을 DB에서 다시 보고, 로그인 시각이 그보다 이르거나 계정이 사용 중지·삭제됐으면 세션을 끊고 401 `UNAUTHENTICATED`로 막는다. 그 사용자는 다시 로그인하면 바뀐 권한으로 일한다. 역할에 넣은 권한을 바꾸는 것은 세션을 끊지 않고 그 역할인 사람들의 다음 요청부터 적용된다 (2026-11-26).
- 첫 관리자: 앱이 켜질 때 사용 중인 관리자가 없으면 환경 변수 `ADMIN_LOGIN_ID`·`ADMIN_PASSWORD`로 관리자 한 명을 만든다(`must_change_password = true`, 1.14). 개발 편의 기본값 admin/1234는 개발 PC 설정(`application-local.yml`, `local` 프로필)에만 있다. 그 밖에서는 관리자가 없는데 값이 없거나 비밀번호가 1234면 앱이 켜지지 않는다. "처음 로그인하면 비밀번호를 바꿔야 한다"는 기본 비밀번호를 아는 사람이 먼저 로그인하는 것을 막지 못하기 때문이다 (2026-11-25).
- 권한은 서버가 요청마다 확인한다(2026-11-26: 권한 13개를 역할로 묶고 계정은 역할 하나, [권한 매트릭스](https://app.notion.com/p/40ea7b147db34b08b8bdfff1001cc500) 1절). 화면에 안 보이는 기능을 다른 방법으로 요청해도 막힌다 ([사용자 계정과 권한](https://app.notion.com/p/40cb82ca31e5811dbdd1f86d13354231)).
- `COST_VIEW`가 없으면 응답에 금액 필드 자체가 없다 (INV-50).

### 1.4 공통 응답 형식과 오류 코드

모든 응답은 성공·실패 모두 같은 틀을 쓴다 (2026-11-23 결정).

| 필드 | 뜻 |
|---|---|
| `status` | HTTP 상태. 실제 HTTP 상태와 항상 같다. 오류를 200으로 보내지 않는다 |
| `code` | 우리 코드. 성공은 모두 `OK`, 실패는 오류 코드(문자열) |
| `message` | 사용자에게 보여 줄 한국어 메시지. 기본은 오류 코드의 기본 메시지이고, 필요하면 구체적으로 바꾼다. 입력 항목 메시지(`errors[].message`)도 한국어로 고정하고 요청의 `Accept-Language`를 따르지 않는다 (2026-11-25) |
| `data` | 성공이면 결과 데이터, 실패면 오류 상세(아래) |
| `warnings` | 참고용 경고가 있을 때만 붙는다. `[{ "code", "message" }]`. 예: 원가 미확인 |

**성공**

```json
{ "status": 200, "code": "OK", "message": "정상 처리했습니다", "data": { "id": 15, "itemCode": "01230850" } }
```

**목록**: `data` 안에 `items`와 페이지 정보를 넣는다 (페이지 규칙은 1.7).

```json
{ "status": 200, "code": "OK", "message": "정상 처리했습니다",
  "data": { "items": [ ], "page": 1, "size": 50, "totalCount": 132 } }
```

**오류**: `data`에 오류 상세를 넣는다.

```json
{ "status": 400, "code": "STOCK_INSUFFICIENT", "message": "재고가 부족합니다",
  "data": {
    "invariant": "INV-03",
    "errors": [ { "field": "lines[0].quantity", "code": "TOO_LARGE", "message": "재고보다 많습니다" } ],
    "details": { "productId": "…", "locationId": "…", "stockCondition": "AVAILABLE", "ownerType": "OWN", "ownerPartnerId": null,
                 "itemCode": "UPS-10K", "productName": "UPS 10kVA", "locationCode": "B4-01", "locationName": "본사 지하 4층",
                 "quantity": 2, "requested": 3 },
    "traceId": "8f2c…"
  } }
```

| 오류 상세 필드 | 뜻 |
|---|---|
| `invariant` | 불변 조건 위반이면 그 INV 번호. 아니면 없음 |
| `errors` | 입력 항목별 오류 목록. 여러 개를 한 번에 돌려준다. `field`는 `lines[0].quantity`처럼 요청 본문의 위치 |
| `details` | 막힌 이유의 구체 내용. 오류 코드마다 모양을 정해 둔다. 예: 과거 날짜 입력으로 재고가 음수가 되는 날(9.2), 사용 중지를 막은 남은 항목(#78), 실사 승인을 막은 배정 목록(12.3), 이미 있는 문서(#77) |
| `traceId` | 문의할 때 서버 로그를 찾는 번호 |

**HTTP 상태**: 바깥(모니터링·재시도·브라우저)에는 "누구 잘못인지"를, 우리 `code`는 "무슨 일인지"를 알린다. 업무 규칙 위반을 500으로 보내지 않는다. 서버 오류 집계에 섞이고 자동 재시도 대상이 되기 때문이다.

| HTTP 상태 | 쓰는 경우 |
|---|---|
| 200 / 201 | 성공 / 등록 성공 |
| 400 | 입력 오류 + 업무 규칙 위반(재고 부족, 마감된 달 등) + 저장 전 확인 필요 |
| 401 | 로그인 안 됨 |
| 403 | 권한 없음 |
| 404 | 대상 없음 |
| 405 / 415 | 지원하지 않는 메서드(`Allow` 헤더에 허용 메서드) / 지원하지 않는 요청 본문 형식(Content-Type). 개발 중 실수에서만 난다 (2026-11-25) |
| 409 | 다른 사람이 먼저 수정함(version), 같은 요청이 처리 중. 프론트는 최신 내용을 다시 불러온다 |
| 500 | 서버 오류 |

**저장 전 확인이 필요한 경고** (예: 같은 PDF를 다시 올림, #77): 첫 요청은 400 `CONFIRMATION_REQUIRED`를 돌려주고 `data.details.warnings`에 확인할 내용을 담는다. 사용자가 확인하면 프론트가 요청 본문에 `confirmedWarnings: ["FILE_DUPLICATE"]`를 붙여 다시 보낸다. 참고용 경고는 성공 응답의 `warnings`로만 알린다.

**오류 코드 규칙**

- 문자열(영문 대문자 스네이크)이고, 백엔드 `ErrorCode` enum의 이름을 그대로 보낸다. 숫자 코드는 쓰지 않는다. 프론트도 같은 이름을 TypeScript 타입으로 쓴다.
- enum 하나에 HTTP 상태와 기본 메시지를 함께 둔다. 공통 예외 처리기(`@RestControllerAdvice`)가 이 값으로 응답을 만든다.
- 이름으로 어느 영역인지 알 수 있게 한다. 예: `STOCK_…`, `SERIAL_…`, `LOAN_…`. `INV-`는 불변 조건 번호라 쓰지 않는다.
- 한 번 정한 코드 이름은 바꾸지 않는다. 뜻이 달라지면 새 코드를 만들고 예전 것은 "사용 안 함"으로 표시한다.
- 업무 코드는 API를 쓸 때 추가하고 아래 목록에 올린다.

**오류 코드 목록** (공통 코드는 확정, 업무 코드는 예시로 몇 개만 먼저 적음)

| 코드 | HTTP | 기본 메시지 | 구분·관련 |
|---|---|---|---|
| `OK` | 200 / 201 | 정상 처리했습니다 | 공통 (성공) |
| `VALIDATION_FAILED` | 400 | 입력 내용을 확인해 주세요 | 공통. `errors`에 항목별 오류 |
| `CONFIRMATION_REQUIRED` | 400 | 확인이 필요합니다 | 공통. 확인 후 다시 보내기 |
| `UNAUTHENTICATED` | 401 | 로그인이 필요합니다 | 공통 |
| `LOGIN_FAILED` | 401 | 아이디 또는 비밀번호가 맞지 않습니다 | 로그인. 없는 아이디·틀린 비밀번호를 구분하지 않는다 (2026-11-25 추가) |
| `ACCOUNT_INACTIVE` | 403 | 사용 중지된 계정입니다. 관리자에게 문의해 주세요 | 로그인. 비밀번호가 맞을 때만 (2026-11-25 추가) |
| `FORBIDDEN` | 403 | 권한이 없습니다 | 공통. CSRF 토큰이 없거나 틀려도 이것 (1.3) |
| `PASSWORD_CHANGE_REQUIRED` | 403 | 비밀번호를 바꾼 뒤 사용할 수 있습니다 | 공통. 1.14 (2026-11-25 목록에 추가) |
| `NOT_FOUND` | 404 | 대상을 찾을 수 없습니다 | 공통 |
| `METHOD_NOT_ALLOWED` | 405 | 지원하지 않는 요청 방식입니다 | 공통. 2026-11-25 추가 |
| `UNSUPPORTED_MEDIA_TYPE` | 415 | 지원하지 않는 요청 형식입니다 | 공통. 2026-11-25 추가 |
| `VERSION_CONFLICT` | 409 | 다른 사용자가 먼저 수정했습니다. 다시 불러와 주세요 | 공통 |
| `REQUEST_IN_PROGRESS` | 409 | 같은 요청을 처리하고 있습니다 | 공통. INV-08 |
| `TOO_MANY_REQUESTS` | 429 | 요청이 너무 많습니다. 잠시 뒤 다시 시도해 주세요 | 운영 Nginx가 답한다(로그인 시도 제한, ADR-17). 같은 형식으로 Nginx가 본문 21MB 초과에 413 `FILE_TOO_LARGE`를 답한다 |
| `REQUEST_KEY_REUSED` | 400 | 이미 다른 요청에 쓴 키입니다 | 공통. INV-08, 2026-11-23 추가 |
| `INTERNAL_ERROR` | 500 | 서버 오류가 발생했습니다 | 공통. `traceId`로 문의 |
| `STOCK_INSUFFICIENT` | 400 | 재고가 부족합니다 | 예시. INV-03 |
| `STOCK_NEGATIVE_ON_PAST_DATE` | 400 | 지난 날짜 재고가 음수가 됩니다 | 예시. INV-14, `details`에 날짜 |
| `PERIOD_CLOSED` | 400 | 마감된 기간입니다 | 예시. INV-15·46 |
| `SERIAL_DUPLICATE` | 400 | 이미 등록된 시리얼입니다 | 예시. INV-17 |
| `DOCUMENT_NO_DUPLICATE` | 400 | 같은 문서번호가 이미 있습니다 | 예시. INV-31, `details`에 기존 문서 |

### 1.5 중복 요청 키

같은 요청이 두 번 와도 한 번만 반영한다 (INV-08, 2026-11-23 결정). 저장 버튼을 두 번 누르거나 네트워크가 끊겨 다시 보내는 경우를 막는다.

- 헤더 `Idempotency-Key`로 보낸다. 프론트가 "저장"을 누를 때 UUID를 하나 만들고, 다시 보낼 때는 같은 값을 쓴다. 서버는 `common.idempotency_keys`에 키·요청자·동작·요청 내용 해시·처음 응답을 저장하고, 재고 처리 묶음을 만드는 동작은 `stock_transactions.request_id`에도 같은 값을 넣는다 (2026-11-23, [테이블 정의서](https://app.notion.com/p/408b82ca31e58080bd5deb903f3026c6) 5.12).
- 재고·장비·문서 상태가 바뀌는 **업무 동작**(입고·출고·교체·승인 등)에는 필수다. 없으면 400 `VALIDATION_FAILED`. 일반 등록·수정에는 선택이다. 부대비용 넣기도 필수다(금액이 두 번 쌓이지 않게). API 목록의 "중복 요청 키" 칸에 표시한다.
- 같은 키로 다시 오면, 이미 끝난 요청은 처음 결과를 그대로 돌려주고, 아직 처리 중이면 요청 내용이 달라도 409 `REQUEST_IN_PROGRESS`를 돌려준다.
- 처리 중에 서버가 멈춰 2분 넘게 끝나지 않은 키는 버려진 것으로 본다. 같은 요청이면 다시 처리하고, 다르면 400 `REQUEST_KEY_REUSED`.
- 요청자가 다르거나, 끝난 요청과 동작·요청 내용이 다르면 400 `REQUEST_KEY_REUSED`. 프론트는 새 요청마다 키를 새로 만든다.
- 업무 오류(4xx)로 끝난 요청도 그 응답을 저장해 같은 키면 같은 오류를 돌려준다. 서버 오류(500)면 키를 지워 같은 키로 다시 보낼 수 있다. 키는 7일 동안 보관한다.

### 1.6 동시 수정 (version)

- 수정(PATCH)과 삭제(DELETE)는 요청 본문에 `version`을 함께 보낸다. 조회 응답에 들어 있는 값을 그대로 돌려보낸다 (감사 컬럼 `version`, 2026-11-23 결정).
- 그사이 다른 사람이 바꿨으면 409 `VERSION_CONFLICT`. 프론트는 최신 내용을 다시 불러온다.
- 입고·출고 같은 업무 동작에는 필요 없다. 재고 잠금과 불변 조건이 막는다.

### 1.7 목록 조회

| 항목 | 규칙 (2026-11-23 결정) |
|---|---|
| 페이지 번호 | **1부터** (`page=1`이 첫 페이지). Spring은 기본이 0부터라 설정으로 맞춘다(`spring.data.web.pageable.one-indexed-parameters=true`) |
| 한 페이지 건수 | `size` 기본 50, 최대 200 (200보다 크면 200으로 본다) |
| 정렬 | `sort=businessDate,desc` 형식, 여러 개 가능 |
| 정렬 항목 | API마다 정한 항목만 받는다(API 목록의 행에 적는다). 그 밖의 항목이면 400 `VALIDATION_FAILED`(`errors[].field`=`sort`, `code`=`NOT_SORTABLE`). 값이 같은 행은 id 순으로 이어 정렬해 페이지 사이에 겹치거나 빠지는 행이 없게 한다. 빈 값(null)은 오름차순·내림차순 모두 뒤에 둔다 |
| 검색 조건 | 쿼리 파라미터 camelCase(`productId`, `businessDateFrom`, `businessDateTo`). 여러 값은 반복(`status=CONFIRMED&status=COMPLETED`) |
| 똑같은 것 먼저 | 글자로 찾는 조건(프로젝트·제품·거래처 `keyword`, `documentNo`·`serialNo`·`loanNo`·`transactionNo`·`countNo`)을 주면 그 글자와 똑같은 행(대소문자 무시)을 정렬보다 먼저 둔다. 부분 일치가 많아도 첫 쪽에 똑같은 것이 빠지지 않는다 |
| 응답 | `data: { items, page, size, totalCount }`. `page`도 1부터 |
| 페이지 없는 목록 (예외) | 아래 셋만 페이지 없이 전부 준다(`data`가 배열이거나 응답 안의 배열). ① 몇 개로 정해져 거의 늘지 않는 기준 목록: 통화·역할·권한 ② 사용자 중 그 권한을 가진 사람을 고르는 목록: 승인자·재고 담당자 고르기 ③ 부모 하나에 딸리고 업무상 몇십 개를 넘지 않는 목록: 한 제품의 소유별 배정 가능 수량·예정 배정 후보, 한 프로젝트의 매입·매출 비교·마진 줄. 이 셋에 들지 않거나 수백 개까지 늘 수 있는 목록은 페이지로 준다(같은 부모에 딸려도 따로 떼어 페이지 API로. 예: 한 대상의 첨부, 배정할 수 있는 장비) |

### 1.8 표기

| 대상 | 규칙 (2026-11-23 결정) | 예 |
|---|---|---|
| JSON 필드 이름 | camelCase (DB의 snake_case를 바꿔서) | `businessDate`, `unitPriceKrw` |
| 업무 날짜 | 날짜만. 요청의 날짜(처리일·문서 일자·귀속일·대차 기한·보증 기간 등)는 2000-01-01부터 받는다. 앞이면 400 `VALIDATION_FAILED`, 항목 code `MIN_DATE` | `"2026-11-23"` |
| 기록 시각 | 시각과 시간대 포함 | `"2026-11-23T11:45:00+09:00"` |
| 수량 | 정수 숫자 | `3` |
| 단가·금액·환율 | **문자열**. JavaScript 숫자는 소수를 정확히 담지 못하므로 서버 값을 그대로 전달한다. 단가 소수 4자리, 금액은 그 통화의 소수 자리(최대 4, `currencies.minor_unit`), 원화 환산은 소수 2자리(COST-05, 2026-11-26 변경) | `"7000000.0000"`, `"1"` |
| 상태 같은 코드값 | 영문 코드 그대로. 한글 이름은 프론트 코드표로 표시 | `"RECEIPT"`, `"AVAILABLE"` |

### 1.9 등록·수정·삭제 (2026-11-23 결정)

- 사용자가 등록하는 모든 리소스에 목록·상세 조회·등록·수정·삭제 API를 둔다. 예외: 권한은 코드가 검사하므로 조회만(역할은 2026-11-26부터 만들기·수정·삭제 가능, 관리자 역할은 고정), 통화는 금액 기록이 참조하므로 삭제 없음.
- **삭제는 소프트 삭제**다(`deleted_at`, `deleted_by`). 삭제하면 목록·선택에서 사라지고 되돌리지 않는다. 다시 쓸 수 있어야 하는 것은 삭제하지 않고 사용 중지한다. 예외로 입력이 많은 거래 문서와 대차 문서는 되살릴 수 있다(`POST /api/v1/project/trade-document/{id}/restore`, `POST /api/v1/loan/{id}/restore`, PRJ-05). 되살릴 문서는 목록의 `deleted=true`로 고르고, 상세 조회는 삭제된 문서도 돌려준다(`deletedAt`·`deletedBy`를 채움). 문서는 지운 거래처·제품을 가리킨 채 되살아난다. 지운 거래처·제품은 사용 중지한 것과 같이 새 처리에 쓸 수 없다.
- **이력이 있으면 삭제할 수 없다.** 삭제된 것(거래 문서·대차 문서·위치·구성 묶음)만 가리키면 이력으로 보지 않는다(INV-79). 더 안 쓰는 것은 사용 중지(`isActive: false`)한다. 사용 중지한 것은 목록에 보이고 다시 켤 수 있다. 삭제는 잘못 만든 것을 지울 때 쓴다 (확정 사항 #78과 같은 원칙).
- 코드·번호(Item Code, 품목군 코드, 묶음 코드, 창고 코드, 위치 코드, 사업자등록번호, 로그인 ID, 역할 코드·이름, 거래처별 거래 문서번호)는 삭제된 것과도 겹치면 안 된다. 지운 것의 코드·번호는 다시 쓰지 못한다. 겹친 것이 지운 문서면 그 문서를 되살려서 쓴다.
- 운영 제한은 최대한 열어 둔다 (2026-11-23): 로그인 실패 잠금 없음, 품목군 코드 변경 가능, 재고가 남은 위치도 사용 중지 가능. 데이터가 틀어지는 변경(이력 있는 위치의 유형·창고·상대 업체, 통화 코드·소수 자리, 이력 있는 제품의 시리얼 관리 여부), 로그인 ID 변경, 마지막 관리자 보호만 막는다. 로그인 ID는 한번 정하면 관리자도 본인도 바꿀 수 없다(계정 수정 API가 받지 않는다).
- 목록의 `isActive` 필터는 주지 않으면 둘 다 돌려준다. 고르는 화면(발주 품목 선택 등)은 `isActive=true`를 보낸다.
- **수정(PATCH)에서 값 비우기**: 보내지 않거나 `null`이면 그대로 둔다. 선택 항목(설명·메모·주소·전화번호 등)에 빈 문자열(공백만 있어도)을 보내면 비운다. 등록에서도 선택 항목의 빈 문자열은 값이 없는 것으로 저장한다(DB는 NULL, 빈 문자열을 저장하지 않는다). 필수 항목(이름 등)에 빈 문자열을 보내면 400 `VALIDATION_FAILED`.
- 품목군·통화는 `MASTER_MANAGE` 권한자만 드물게 바꾸는 코드 표라서 `version`을 받지 않는다 (1.6의 예외).

**1단계 오류 코드** (모두 400)

| 코드 | 기본 메시지 | 언제 |
|---|---|---|
| `USER_LOGIN_ID_DUPLICATE` | 이미 있는 로그인 ID입니다 | 계정 만들기 |
| `USER_LAST_ADMIN` | 사용 중인 관리자가 한 명은 있어야 합니다 | 마지막 관리자 역할 계정의 역할을 바꾸거나 중지·삭제 |
| `USER_SELF_CHANGE` | 자기 계정의 역할·사용 여부는 바꿀 수 없습니다 | 자기 역할·사용 여부를 바꾸거나 계정 삭제로 자기를 지움(회원 탈퇴로) |
| ~~`USER_VIEWER_COST_EDIT`~~ | — | 2026-11-26 없앰(#106). 만들기 전에 없앴으므로 쓰이지 않는다 |
| `ROLE_CODE_DUPLICATE` | 이미 있는 역할 코드입니다 | 역할 만들기 (2026-11-26) |
| `ROLE_NAME_DUPLICATE` | 이미 있는 역할 이름입니다 | 역할 만들기·수정 (2026-11-26) |
| `ROLE_LOCKED` | 관리자 역할은 바꾸거나 지울 수 없습니다 | 관리자 역할 수정·삭제 (2026-11-26, R1) |
| `ROLE_IN_USE` | 이 역할을 쓰는 계정이 있어 지울 수 없습니다 | 역할 삭제 (2026-11-26, R4) |
| `ROLE_COST_EDIT_WITHOUT_VIEW` | 금액 수정에는 금액 보기가 함께 있어야 합니다 | 역할 만들기·수정 (2026-11-26, R3, INV-88) |
| `PASSWORD_MISMATCH` | 현재 비밀번호가 맞지 않습니다 | 본인 비밀번호 변경, 회원 탈퇴 |
| `PASSWORD_UNCHANGED` | 받은 비밀번호와 다른 비밀번호로 바꿔 주세요 | 비밀번호를 바꿔야 하는 상태(1.14)에서 받은 비밀번호를 그대로 넣음 (MS11) |
| `PRODUCT_ITEM_CODE_DUPLICATE` | 이미 있는 Item Code입니다 | 제품 등록·수정 (INV-31과 같은 방식) |
| `PRODUCT_IN_USE` | 남은 재고·문서·배정·대차가 있어 사용 중지할 수 없습니다 | 제품 사용 중지. `details`에 남은 항목 (INV-71) |
| `PRODUCT_HAS_HISTORY` | 이력이 있는 제품은 삭제할 수 없습니다. 사용 중지해 주세요 | 제품 삭제 |
| `PRODUCT_SERIAL_LOCKED` | 이력이 있는 제품은 시리얼 관리 여부를 바꿀 수 없습니다 | 제품 수정 (이력 있는 제품, A3) |
| `PRODUCT_CATEGORY_INACTIVE` | 사용 중지된 품목군입니다 | 제품 등록·품목군 변경 |
| `CATEGORY_CODE_DUPLICATE` / `CATEGORY_IN_USE` | 이미 있는 품목군 코드입니다 / 이 품목군의 제품이 있어 삭제할 수 없습니다 | 품목군 추가·수정 / 삭제 |
| `CURRENCY_CODE_DUPLICATE` / `CURRENCY_KRW_REQUIRED` | 이미 있는 통화입니다 / 원화는 끌 수 없습니다 | 통화 추가 / 원화 끄기 |
| `WAREHOUSE_CODE_DUPLICATE` / `WAREHOUSE_IN_USE` | 이미 있는 창고 코드입니다 / 이 창고에 위치가 있어 삭제할 수 없습니다 | 창고 등록·수정 / 삭제 |
| `LOCATION_CODE_DUPLICATE` | 이미 있는 위치 코드입니다 | 위치 등록·수정 |
| `LOCATION_TYPE_RULE` | 자사 창고 위치는 창고가, 외부 위치는 상대 업체가 필요합니다 | 위치 등록·수정 (`ck_locations_2`) |
| `LOCATION_WAREHOUSE_INACTIVE` / `LOCATION_PARTNER_INACTIVE` | 사용 중지된 창고입니다 / 사용 중지된 거래처입니다 | 위치 등록·수정 (새로 가리키는 창고·상대 업체) |
| `LOCATION_HAS_HISTORY` | 이력이 있는 위치는 삭제할 수 없습니다. 사용 중지해 주세요 | 위치 삭제, 이력 있는 위치의 유형·창고·상대 업체 변경 |
| `PARTNER_BIZ_NO_DUPLICATE` | 이미 등록된 사업자등록번호입니다 | 거래처 등록·수정. `details`에 기존 거래처 |
| `PARTNER_HAS_HISTORY` | 이력이 있는 거래처는 삭제할 수 없습니다. 사용 중지해 주세요 | 거래처 삭제 |

비밀번호 규칙(길이·조합)은 두지 않는다(2026-11-23 확정, #100). 그래서 `PASSWORD_POLICY` 오류는 없다. 단, 새로 정하는 비밀번호(계정 만들기·비밀번호 초기화·본인 비밀번호 변경·첫 관리자)는 해시(BCrypt)가 다룰 수 있는 UTF-8 72바이트(영문 72자, 한글 24자)까지만 받는다. 규칙이 아니라 기술 한도이고, 넘으면 400 `VALIDATION_FAILED`다. 로그인은 길이를 보지 않는다(비교는 앞 72바이트로 하므로 오류가 나지 않는다) (2026-11-25). 초기화·새 계정의 비밀번호 변경 강제는 1.14절.

### 1.10 업무 동작 공통 검사와 2단계 오류 코드 (2026-11-23)

재고를 움직이는 모든 업무 동작은 같은 순서로 검사한다: 중복 요청 키(1.5) → 권한 → 업무 날짜(미래 금지, `RECORD_CORRECT` 없으면 7일, 마감된 달 금지) → 실사 잠금 → (창고 출고면 그 프로젝트 배정 소진) → 재고 행 잠금 후 수량·배정·지난 날짜 음수 검사 → 장비 상태·날짜 순서. 하나라도 걸리면 묶음 전체가 저장되지 않는다(INV-07). 모두 400이다.

요청 본문의 형식 검사(필수·길이·형식, 400 `VALIDATION_FAILED`)는 이 순서보다, 그리고 권한보다 먼저 한다. 그래서 권한이 없어도 형식이 틀리면 400을 받는다. 위 순서는 형식이 맞는 요청의 검사 순서다. 업무 동작이 아닌 API(기준 정보·계정 등)도 같다.

| 코드 | 언제 | 관련 |
|---|---|---|
| `BUSINESS_DATE_FUTURE` / `BUSINESS_DATE_TOO_OLD` | 미래 날짜 / `RECORD_CORRECT` 없이 7일보다 지난 날짜(`STOCK_ADJUST` 동작은 제외) | INV-15·16 |
| `PERIOD_CLOSED` | 마감된 달의 날짜로 처리·취소 | INV-15·46 |
| `STOCK_COUNT_LOCKED` | 실사 중인 위치·제품. `details`에 실사 번호 | INV-48 |
| `STOCK_INSUFFICIENT` / `STOCK_NEGATIVE_ON_PAST_DATE` | 재고 부족 / 지난 날짜 이후 어느 날 음수. `details`에 재고 키, 제품·위치 이름(`itemCode`·`productName`·`locationCode`·`locationName`, 여러 줄 처리에서 어느 재고인지 알리게), 지금(또는 그날) 수량 `quantity`·필요 수량 `requested`, 지난 날짜면 `date` | INV-03·14 |
| `ALLOCATION_SHORTAGE` | 처리 후 그 제품·소유의 자사 창고 정상 재고가 활성 보유 배정보다 적어짐, 또는 배정된 장비가 정상 재고에서 나감. `details`에 제품·소유·남는 수량·배정 합·걸린 배정 | INV-35·36 |
| `ALLOCATED_TO_OTHER_PROJECT` | 창고 출고하려는 장비가 다른 프로젝트에 배정됨, 또는 그 프로젝트 배정을 소진한 뒤에도 남는 정상 재고가 다른 배정보다 적어짐 | INV-35 |
| `EQUIPMENT_STATE_INVALID` / `EQUIPMENT_DATE_ORDER` | 장비 상태 전이 불가 / 장비 마지막 처리일보다 앞선 날짜 | INV-21·22 |
| `SERIAL_DUPLICATE` / `SERIAL_COUNT_MISMATCH` | 이미 있는 시리얼 / 수량과 장비 수 다름 | INV-17·23 |
| `PRODUCT_INACTIVE` / `LOCATION_INACTIVE` | 사용 중지된 제품 / 사용 중지된 위치를 도착지로 고름 | INV-70, 1.9 |
| `RECEIPT_EXCEEDS_REMAINING` | 발주 잔량보다 많이 연결, 차입 전환이 매입 품목 잔량을 넘음. `details`에 잔량과 초과분 처리 방법 3가지 | INV-26, 8.2 |
| `TRADE_LINE_MISMATCH` / `TRADE_LINE_CLOSED` | 문서 품목과 제품·구분이 다름, 직납에 다른 프로젝트(스탁 제외)의 발주를 이음 / 마감된 품목·완료·취소 문서 | INV-26·27·28 |
| `LOAN_NO_PERMANENT_DELIVERY` | ③ 원물 반환 차입분을 고객에게 영구로 내보냄: 창고 출고·교체 대체품·차입 직납, ①② 차입을 고객사 현장으로 받음. `details`에 장비면 `equipmentIds`, 수량 제품이면 `productId`·`ownerPartnerId`·`heldQuantity`(그 업체 소유 재고)·`returnOriginalQuantity`(③ 차입에서 받고 정산하지 않은 수량) | INV-40 |
| `REVERSAL_NOT_ALLOWED` | 이미 취소된 줄, 취소 줄의 취소, 뒤 처리가 걸린 장비, 출고 일부 취소. `details.reason`: `NOT_POSTED`(승인 대기·반려 묶음), `ALREADY_REVERSED`(`lineIds`), `REVERSAL_LINE`, `LATER_TRANSACTIONS`(`transactions`: id·transactionNo·transactionType), `WHOLE_TRANSACTION_ONLY`(출고·고객 반품·교체해 주기·공급사 반품·대차 정산의 일부), `RETURNED`(반품 받은 출고), `TRADE_LINE_REMAINING`(되돌릴 문서 품목의 잔량 부족), `SUPPLIER_RETURNED`(공급사에 반품한 것보다 적게 남는 입고 취소), `LOAN_SETTLED`(`loanLineId`: 정산한 수량 아래로 대차 품목의 받은·내보낸 수량을 되돌림). 정산 취소: `USE_TRANSACTION_REVERSAL`(`transactionId`: 재고가 움직인 정산은 그 처리 묶음을 취소). 직납 회차 취소: `NOT_DIRECT`(창고 출고 회차), `ALREADY_REVERSED`, `RETURNED`(반품 받은 줄 있음), `EQUIPMENT_CHANGED`(`equipmentIds`: 납품 완료가 아닌 장비), `LOAN_SETTLED` | INV-10·11·12 |
| `OPENING_NOT_ALLOWED` | 기준일을 정하지 않음, 기준일과 다른 날짜, 첫 마감 뒤, 대차 품목에 연결하지 않은 타사 소유·대여처·고객사 현장 재고 | INV-58·60 |
| `CUTOVER_LOCKED` | 초기 재고·기준일 이전 납품 장비가 있거나 마감된 달이 있어 기준일을 바꿀 수 없음 | INV-58 |
| `INSPECTION_NOT_ALLOWED` | 불량 → 정상, 검수 대기·정상이 아닌 재고의 판정 | 5.2, #68 |
| `STOCK_COUNT_STATE_INVALID` | 실사 단계에 맞지 않는 요청 (예: 시작 전 수량 입력, 기준일이 아닌 날 시작, 세지 않은 품목이 있는데 제출). `details.status`, 제출이면 `details.uncountedLineIds` | 12.1 |
| `PERIOD_STATE_INVALID` | 마감할 수 없는 달(`details.reason`: `CUTOVER_NOT_SET`·`BEFORE_CUTOVER`·`NOT_ENDED`·`ALREADY_CLOSED`) / 마감되지 않은 달의 해제(`NOT_CLOSED`) | 9.3 |
| `PERIOD_ORDER` | 앞 달이 열려 있는데 마감 / 뒤 달이 마감돼 있는데 해제. `details.period`(마감이면 먼저 마감할 달) | 9.3 |
| `PERIOD_STOCK_COUNT_OPEN` | 그달 말일까지가 기준일인 실사가 끝나지 않음. `details.countNos` | INV-49 |
| `PERIOD_INTEGRITY_OPEN` | 마감 직전 다시 돌린 정합성 점검에 해결 안 된 결과. `details.openCount` | INV-78 |
| `REVIEW_ALREADY_DECIDED` / `REVIEW_KIND_MISMATCH` | 이미 처리된 승인·확인 요청 / 확인 요청을 승인·반려·거두거나 승인 요청을 확인 | INV-77 |
| `PROJECT_STOCK_PROTECTED` / `PROJECT_STATUS_BLOCKED` / `PROJECT_HAS_DOCUMENTS` | 스탁 프로젝트 변경 / 완료·취소 조건 미충족 / 문서가 있어 삭제 불가 | INV-65·66 |
| `TRADE_DOCUMENT_STATE_INVALID` | 상태에 맞지 않는 수정·확정·삭제·취소·잔량 마감·복사, 확정 문서가 아닌 대차 전환, 진행 중이 아닌 프로젝트의 문서 되살리기 | 11.1, INV-66 |
| `TRADE_LINE_REDUCE_BLOCKED` / `TRADE_DOCUMENT_HAS_PROCESSING` | 처리 + 예정 배정보다 작게 수량을 줄임. `details`에 lineNo·processedQuantity(예정 배정이 걸리면 plannedQuantity) / 처리(잔량 마감 포함)·배정이 있는 문서의 취소, 처리가 있는 문서의 거래처·프로젝트 변경, 처리가 있는 문서로 처음 대차 전환 | 11.2 |

### 1.11 3단계 오류 코드 (2026-11-23)

1.10의 검사 순서를 그대로 따른다. 모두 400이다.

| 코드 | 언제 | 관련 |
|---|---|---|
| `ALLOCATION_EXCEEDS_AVAILABLE` / `ALLOCATION_EXCEEDS_REMAINING` | 보유 배정이 배정 가능 수량(제품·소유마다)을 넘음 / 예정 배정이 발주 잔량을 넘음. `details`에 최신 수량(보유: productId·ownerType·ownerPartnerId·availableQuantity·requested, 예정: tradeLineId·lineNo·remainingQuantity·plannedQuantity·plannableQuantity·requested) | INV-35, #88 |
| `EQUIPMENT_ALREADY_ALLOCATED` | 다른 활성 배정이 있는 장비. `details`에 equipmentId·allocationId | INV-24 |
| `ALLOCATION_STATE_INVALID` | 활성이 아닌 배정을 바꾸기·옮기기·해제. `details.status` | INV-37 |
| `DELIVERY_EXCEEDS_REMAINING` / `RETURN_EXCEEDS_DELIVERED` | 창고 출고·직납·대여 전환이 매출·발주 잔량을 넘음. `details`에 줄 번호·잔량·요청 수량 / 반품이 납품·입고하고 남은 수량을 넘음. `details`에 납품 품목 `deliveryLineId`(고객 반품)·거래 품목 `tradeLineId`(공급사 반품)·제품 `productId`(발주 없이 입고 반품) 중 하나와 남은 수량 `returnable`·요청 수량 `requested` | F1, F2, G1, G2 |
| `LOAN_STATE_INVALID` / `LOAN_EXCEEDS_REMAINING` | 승인 전 대여 출고, 진행 중이 아닌 문서 변경·이동, 받거나 내보낸 문서의 상대 업체 변경, 요청할 수 없는 상태의 대여 승인 요청, 방향·방식에 맞지 않는 처리(대여 문서 받기, ③이 아닌 임시 설치, ①이 아닌 차입 상환 배정, 기준일 전 대차가 아닌 초기 재고 연결, 진행 중이 아닌 문서 정산, 확정이 아닌 정산 기록 취소). `details`에 direction·status·settlementMethod·approvalStatus / 대차 품목의 남은 수량(받기·내보내기: 수량 − 받은·내보낸 수량, 정산: 받은·내보낸 수량 − 정산 수량)을 넘음. `details`에 loanLineId·lineNo·remainingQuantity·requested | INV-39, #89 |
| `LOAN_HAS_HISTORY` | 받거나 내보내거나 정산한 대차 문서 삭제 | INV-54 |
| `BUNDLE_COMPONENT_DUPLICATE` | 한 묶음에 같은 구성품 두 줄 | A4 |
| `BUNDLE_CODE_DUPLICATE` / `BUNDLE_HAS_HISTORY` | 이미 있는 묶음 코드(삭제된 것 포함) / 납품에 쓴 묶음 삭제(사용 중지로 대신) | A4 |
| `TRADE_LINE_DUPLICATE_PRODUCT` | 비교 화면 복사 대상 문서에 같은 제품 줄이 이미 있음. `details`에 기존 줄(lineId·lineNo·productId) | B6, #99 |

자동 처리(오류 아님): 검수 불량·잔량 마감으로 배정이 풀리면 처리 상세 `data.allocations[]`(action `RELEASE`)·잔량 마감 응답 `data.releasedAllocations[]`와 알림 `ALLOCATION_RELEASED`로 알린다(#88).

### 1.12 4단계: 금액 응답과 오류 코드 (2026-11-23)

- 금액 필드는 `COST_VIEW` 권한자에게만 보낸다. 권한이 없으면 null이 아니라 필드 자체를 뺀다(INV-83). 금액 넣기·고치기는 그 영역 권한과 `COST_EDIT`을 함께 가진 사람만(권한 매트릭스 1.4).
- 금액은 문자열(1.7). 합계·마진은 원화 환산(KRW) 기준, 품목 줄마다 원 단위 반올림 후 합계.
- 금액 변경은 cost_changes에 남고(#91), 단가·대여료·초기 재고 단가·발주 없이 입고 단가의 비우기는 행 삭제(#92).
- 거래 문서 품목 단가·초기 재고 단가·대여료는 거래 문서·원장·대차 응답에 넣지 않고 `COST_VIEW` 전용 조회(`GET /api/v1/cost/trade-document/{id}/line-price`, `GET /api/v1/cost/opening-cost`, `GET /api/v1/cost/unplanned-receipt-cost`, `GET /api/v1/cost/loan-fee/{loanDocumentId}`)로 준다.
- 발주 없이 입고 단가(`/api/v1/cost/unplanned-receipt-cost`)는 요청·응답이 초기 재고 단가와 같다(`OpeningCost`). 귀속 기준은 `RECEIPT_DATE`(입고일)뿐이고 다른 값은 `VALIDATION_FAILED`. 두 목록은 `keyword`·`missing`·`transactionId`(그 처리 묶음의 행만)를 받는다.
- 거래 문서 목록의 `priceMissing=true`는 단가가 빠진 품목이 있는 문서만 준다(취소된 문서는 뺀다). 금액 정보라 `COST_VIEW`가 없으면 403.
- 거래 문서 목록의 `fulfilled=false`는 입고·납품한 품목이 없는 문서만 준다(기준일 이전 처리는 보지 않는다). 대차 거래 전환이 받는 문서와 같은 기준이라, 전환 정산에서 문서를 고를 때 쓴다.
- 창고 재고 평가액은 `unknownOnly=true`(단가 모르는 수량이 있는 제품만, 합계도 그 제품만)와 정렬 `itemCode`(기본)·`productName`·`quantity`·`movingAverageKrw`·`amountKrw`·`unknownQuantity`를 받는다. 단가 모름(이동평균 null)은 늘 뒤에 둔다. 기준일이 마감된 달의 말일이면 마감 때 저장한 값을 주고 `closedPeriod`에 그 달을 넣는다.
- 단가 쓰기 요청의 줄은 그 단가의 값 전체다(빠진 항목은 비운다). 이미 있는 단가는 받은 `version`을 함께 보낸다(없던 단가는 생략). 넣은 단가를 바꾸거나 비울 때 사유가 필요하다(거래 문서는 작성 중이 아닐 때). 대여료도 같다.
- 부대비용·대여료는 금액(단가 아님)이라 통화의 소수 자리(원화 0, 달러 2)까지만 받고(넘으면 `VALIDATION_FAILED` field `amount`), 원화 환산은 원 단위 반올림. 부대비용 고치기는 프로젝트 외 값 전체를 보내고, 바뀐 것이 있으면 사유가 필요하다. 삭제는 본문 {version, reason}(사유 필수).
- 귀속월 마감(#103): 부대비용은 마감된 달로 넣기도 막는다. 대여료는 마지막 정산일 기준인데 정산 전이면 귀속월이 없어 잠기지 않고, 비어 있던 대여료를 처음 넣는 것은 마감된 달에도 된다(단가와 같다).
- 금액 변경 이력(`GET /api/v1/cost/change`)은 단가·부대비용·대여료·초기 재고 단가·발주 없이 입고 단가의 기록만 준다. 한 번에 한 대상을 바꾼 항목들이 한 건이고(`fields[]`), 금액 항목의 통화를 바꾸기 전·후로 함께 준다. 통합 변경 이력(`GET /api/v1/admin/change`)에는 섞지 않는다.

| 코드 | 언제 | 관련 |
|---|---|---|
| `CURRENCY_INACTIVE` / `EXCHANGE_RATE_INVALID` | 켜지 않은 통화 / 원화인데 환율이 1이 아님, 환율 ≤ 0 | K4, P3 |
| `RENTAL_LOAN_REQUIRED` | 대여료 부대비용에 빌려 온(차입) 대차 문서가 없음(빌려준 문서도 안 됨) | INV-82 |
| `WARRANTY_DATE_ORDER` | 보증 만료일이 시작일보다 앞선다. (외화인데 환율 기준일이 없으면 `VALIDATION_FAILED`, INV-84) | L1 |

### 1.13 ID는 UUID (2026-11-23)

- 모든 id와 id 참조(`productId`, `{id}` 등)는 UUID 문자열이다. 예: `"0193f5c2-7a1e-7c3d-9b2a-4e6f8d1a2b3c"`. 서버가 UUID v7로 만든다.
- UUID 형식이 아닌 id는 400 `VALIDATION_FAILED`, 형식은 맞지만 없는 id는 404.
- 이 문서의 예시에 남아 있는 짧은 숫자 id는 자리 표시다. 실제로는 UUID다.
- 사람이 보는 번호(프로젝트 코드, 처리 번호, 납품 번호 등)는 id와 별도다. 정렬 기본값은 id가 아니라 createdAt이나 번호다.

### 1.14 비밀번호 변경 필요 상태 (2026-11-23)

- `USER_MANAGE` 권한자가 계정을 만들었거나 비밀번호를 초기화한 사용자는 본인 비밀번호를 바꿀 때까지 `GET /api/v1/user/me`, `POST /api/v1/user/me/password`, 로그아웃만 쓸 수 있다. 나머지는 403 `PASSWORD_CHANGE_REQUIRED` (#100).
- `Me`·`User` 응답에 `mustChangePassword`(boolean)를 더한다. 비밀번호 규칙·주기적 변경·로그인 실패 잠금은 없다.

### 1.15 5단계: 증빙 첨부 (2026-11-24)

- PDF를 읽어 문서를 채우는 기능은 보류했다. 거래 문서는 사람이 입력하고 파일은 증빙으로만 붙는다 (#104). API는 `/api/v1/importing/attachment` 아래 4개(목록·올리기·열기·삭제). 삭제한 첨부는 되돌리지 않는다(다시 올린다).
- 목록은 한 대상의 첨부를 올린 순서로 페이지(1.7)로 준다(정렬은 받지 않음). 장비별 사진처럼 문서 하나에 수백 개가 붙을 수 있어서다. 문서 상세(S-34)는 첨부 수 대신 이 목록을 부른다.
- 첫 대상은 거래 문서(`targetType=TRADE_DOCUMENT`) 하나다. 대상은 종류+ID라 나중에 납품·대차 등에 붙일 때는 종류 코드와 권한 규칙만 더한다.
- 형식 PDF·JPG·JPEG·PNG, 파일당 20MB. 확장자와 파일 앞부분 서명이 모두 맞아야 한다.
- 올리기는 `multipart/form-data` 하나로 보낸다: `file`과 `targetType`·`targetId`·`note`(1000자까지)·`confirmedWarnings`를 모두 본문 칸으로(주소에 넣으면 긴 메모가 주소 길이 한도에 걸린다). 파일 이름은 경로가 붙어 오면 마지막 이름만 남기고, 300자까지(넘으면 `VALIDATION_FAILED`, 필드 `file`).
- 열기·내려받기는 `COST_VIEW`가 있는 사람과 그 첨부를 올린 본인만(INV-86), 아니면 403. 목록(이름·크기·올린 사람)은 문서를 볼 수 있는 사람 모두.
- 열기(`GET /{id}/content?disposition=inline|attachment`)는 공통 응답 틀 대신 파일 자체를 보낸다(오류는 공통 틀). 헤더: `Content-Disposition`(`filename*=UTF-8''…`), `X-Content-Type-Options: nosniff`, `Cache-Control: private, no-store`, `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; sandbox`. 삭제했거나 문서가 삭제됐으면 404(삭제한 첨부를 보여 주는 화면이 없다). 디스크에 파일이 없으면 500 `INTERNAL_ERROR`이고 감사(`AUDIT_VIEW`) 권한자에게 `ATTACHMENT_MISSING` 알림(대상은 그 문서, 같은 알림을 아직 안 읽었으면 다시 보내지 않음).
- 삭제(`DELETE /{id}`, `DOCUMENT_MANAGE`)는 소프트 삭제이고 되돌리지 않는다. 디스크 파일은 지우지 않는다. 첨부는 올린 뒤 바뀌지 않아 `version`이 없고(1.6의 예외), 다시 보내면 404라 중복 요청 키도 받지 않는다. 문서가 삭제됐으면 404.
- 같은 내용(SHA-256)이 이미 붙어 있으면 1.4의 저장 전 확인 방식으로 경고한다(`FILE_DUPLICATE`). 확인하면 별도 파일로 저장한다. 파일 이름은 판별에 쓰지 않는다.
- 저장 위치: 리눅스 서버 디스크. 최상위 폴더는 설정 `asset.attachment.root`(환경 변수 `ATTACHMENT_ROOT`, 기본 `/srv/asset/files`), 그 아래 `{대상 종류}/{연}/{월}/{파일ID}.{확장자}`. 예: `trade-document/2026/11/0193f5c2-….pdf`. DB에는 이 상대 경로만 둔다. 영구 보관하고 덮어쓰거나 지우지 않는다. 백업 대상에 이 폴더를 넣는다(ISS-10).

| 코드 | 언제 | 관련 |
|---|---|---|
| `FILE_EMPTY` / `FILE_TOO_LARGE` | 0바이트 파일 / 20MB 초과. `details`에 한도 | #104, `ck_files_3` |
| `FILE_TYPE_NOT_ALLOWED` | PDF·JPG·JPEG·PNG가 아니거나 확장자와 내용이 다름. `details`에 허용 형식 | #104, `ck_files_2` |
| `CONFIRMATION_REQUIRED` (`FILE_DUPLICATE`) | 같은 내용의 첨부가 이미 있음. `details.warnings`에 그 첨부가 붙은 문서 | #77, PO-03 |

### 1.16 목록 내보내기 (CSV, TB11)

- 서버가 CSV를 만든다(새 라이브러리 없음). 경로는 목록 경로 + `/export`이고 권한·검색 조건·정렬(`sort`)은 그 목록과 같다. 페이지(`page`·`size`)는 받지 않고 조건에 맞는 전부를 준다.

| 내보내기 | 경로 | 열 (화면과 같음) |
|---|---|---|
| 재고 | `GET /api/v1/inventory/stock/export` | `groupBy=PRODUCT`: Item Code·제품명·단위·배정·배정 가능·상태별 수량·합계. `LOCATION`: 위치·위치 이름·창고·상태별 수량·합계. `NONE`(기본): Item Code·제품명·단위·위치·위치 이름·창고·상태·소유·수량 |
| 장비 | `GET /api/v1/equipment/export` | 시리얼(모르면 "미확인")·상태·Item Code·제품명·단위·현재 위치·소유·납품처·프로젝트·마지막 처리일 |
| 처리 이력(품목별) | `GET /api/v1/inventory/stock-transaction/line/export` | 처리 번호·유형·처리 날짜·Item Code·제품명·단위·위치·상태·소유·수량(부호)·시리얼·취소(취소됨·정정됨) |
| 재고 평가액 | `GET /api/v1/cost/stock-valuation/export` (`COST_VIEW`) | Item Code·제품명·품목군·수량·단위·이동평균 단가(원)·평가액(원)·단가 모름. 파일 날짜는 기준일 |
| 거래 문서 품목 | `GET /api/v1/project/trade-document/line/export` | 거래 문서 목록 조건에 맞는 문서의 품목이 한 줄씩(문서 순서 안에서 줄 번호 순): 문서번호·문서일·구분·상태·프로젝트 코드·프로젝트명·거래처·줄 번호·Item Code·제품명·단위·수량·처리 수량(기준일 이전 포함)·마감 수량·잔량·경로·품목 메모. 품목에 단가가 없어 금액 열은 없다 |

- 형식: UTF-8 + BOM(엑셀이 한글을 바로 연다), 줄 끝 CRLF, RFC 4180 따옴표. 머리 줄은 화면의 한글 열 이름, 코드값은 화면의 한글 이름. 수량은 정수, 금액은 천 단위 쉼표 없이 소수 그대로, 날짜 `yyyy-MM-dd`, 시각 `yyyy-MM-dd HH:mm`(서울).
- 글자 칸이 `=`·`+`·`-`·`@`·탭·CR로 시작하면 앞에 `'`를 붙인다(엑셀 수식 실행 막기). 숫자 칸은 그대로다.
- 응답: 공통 응답 틀 대신 파일 자체(오류는 공통 틀). `Content-Type: text/csv;charset=UTF-8`, `Content-Disposition: attachment; filename*=UTF-8''…`(예: `재고_제품별_2026-12-22.csv`, 날짜는 서울 오늘), `Cache-Control: private, no-store`.
- 50,000줄(머리 줄 빼고)이 넘으면 400 `EXPORT_TOO_LARGE`("내보낼 줄이 너무 많습니다. 조건을 좁혀 주세요 (최대 50,000줄)"). 목록은 1,000줄씩 읽고 첫 쪽의 전체 건수로 먼저 막는다. 거래 문서 품목은 쌓은 품목 수로 본다.

## 2. API 목록

API 하나가 한 행이다. 행을 열면 개요 → 요청 → 응답 → 오류 → 하고 나면 바뀌는 것 → 예시 순으로 쓴다. 관련 가이드·요구사항·협의 이슈와 양방향으로 연결돼 있다.

[API 목록](https://app.notion.com/p/421b82ca31e581898e3fe58ea8d40ecb) (노션 데이터베이스)

## 3. 응답 객체

여러 API가 같이 쓰는 응답 모양이다. API 행에서는 이름(예: `Product`)으로 가리킨다. 모든 객체에 `createdAt`, `updatedAt`(기록 시각)이 있고, 수정·삭제할 수 있는 객체에는 `version`이 있다. 다른 객체를 가리킬 때는 `{ id, code 또는 이름 }`만 넣는다. 제품을 가리키는 product는 {id, itemCode, productName, unit}이다(unit은 제품 단위, 화면이 수량 옆에 보인다).

| 객체 | 필드 |
|---|---|
| `Me` | id, loginId, name, role{id, code, name}, permissions[권한 코드, 역할의 권한], mustChangePassword (2026-11-26 roles[] → role) |
| `User` | id, loginId, name, email, isActive, role{id, code, name}, mustChangePassword, lastLoginAt, createdAt, updatedAt, version (2026-11-26 roles[]·permissions[] → role) |
| `Role` | id, code, name, description, permissions[권한 코드], createdAt, updatedAt, version (2026-11-26) |
| `Permission` | code, name, description (2026-11-26) |
| `Product` | id, itemCode, productName, modelName, category{id, code, name}, manufacturer, componentRole, specification, unit, serialManaged, isActive, hasHistory, note, createdAt, updatedAt, version. `hasHistory`는 처리 이력이 있는지(삭제·Item Code 변경·단위 변경·시리얼 관리 변경 가능 여부를 화면이 미리 알기 위함) |
| `ProductChange` | id, fieldName, oldValue, newValue, reason, changedBy{id, name}, changedAt |
| `Category` | id, code, name, sortOrder, isActive, hasProducts(이 품목군을 가리키는 제품이 있음, 삭제한 제품 포함. true면 지울 수 없다) |
| `Currency` | code, name, minorUnit(소수 자리), isActive |
| `Warehouse` | id, warehouseCode, warehouseName, address, isActive, note, hasLocations(지우지 않은 위치가 있음. true면 지울 수 없다), createdAt, updatedAt, version |
| `Location` | id, locationCode, locationName, locationType(`INTERNAL`·`REPAIR`·`LOAN_OUT`·`CUSTOMER_SITE`), warehouse{id, warehouseCode, warehouseName} 또는 null, partner{id, partnerName} 또는 null, zone, rack, shelf, isActive, hasHistory, note, createdAt, updatedAt, version |
| `Partner` | id, partnerName, businessRegNo, address, phone, roles[`CUSTOMER`·`SUPPLIER`], isActive, note, primaryContact(`Contact` 또는 null), createdAt, updatedAt, version. 상세 조회에서는 contacts[`Contact`]와 hasHistory(처리·문서 기록이 있음. true면 지울 수 없다)도 넣는다 |
| `Contact` | id, name, department, position, phone, email, isPrimary, version |

**2단계 객체** (2026-11-23)

| 객체 | 필드 |
|---|---|
| `Project` | id, projectCode, projectName, customer{id, partnerName}, status(`ACTIVE`·`COMPLETED`·`CANCELLED`), isStock, note, documents[{id, tradeType, partner, documentNo, documentDate, status}](상세·만들기·수정만, 삭제되지 않은 문서 중 문서일 최신 20건), documentCount(documents와 함께, 삭제되지 않은 문서 전체 수. 나머지는 거래 문서 목록의 `projectId`로 찾는다), createdAt, updatedAt, version |
| `TradeDocument` | id, project{id, projectCode, projectName}, tradeType(`PURCHASE`·`SALES`·`PRE_ORDER`), partner{id, partnerName}, documentNo, documentDate, status(`DRAFT`·`CONFIRMED`·`COMPLETED`·`CANCELLED`), note, copiedFromDocument{id, documentNo, tradeType, status}(매입·선발주를 복사한 매출 문서만), lines[`TradeLine`](목록에는 없음), createdAt, updatedAt, deletedAt·deletedBy(삭제된 문서만), version, progress{quantity, fulfilledQuantity, closedQuantity}(지우지 않은 품목의 수량·처리한 수량(기준일 전 처리 포함)·잔량 마감한 수량 합. 목록의 "처리 n/m"), releasedAllocations[{id, project 또는 loanDocument{id, loanNo}, product, quantity}](잔량 마감 응답만: 마감으로 풀린 예정 배정) |
| `TradeLine` | id, lineNo, product{id, itemCode, productName}, quantity, openingFulfilledQuantity, fulfilledQuantity, closedQuantity, remainingQuantity(계산), closedReason(잔량 마감한 품목만), route(`WAREHOUSE`·`DIRECT`), note, version |
| `PurchaseSalesComparison` | items[{product, purchaseQuantity, salesQuantity, unsoldQuantity, shortQuantity, result(`MATCH`·`QUANTITY_DIFF`·`PURCHASE_ONLY`·`SALES_ONLY`), purchaseLines[]·salesLines[]{id, lineNo, document{id, documentNo, tradeType, status}, quantity}}]. 매입 쪽은 매입·선발주, 취소·삭제된 문서는 빼고, 수량은 잔량 마감한 수량을 뺀 값. Item Code 순 |
| `Cutover` | cutoverDate(아직 안 정했으면 null), locked, setBy{id, name} 또는 null, setAt, version |
| `StockBalance` | product{id, itemCode, productName}, location{id, locationCode, locationName, locationType}, warehouse{id, warehouseCode, warehouseName} 또는 null, stockCondition(`AVAILABLE`·`INSPECTION`·`DEFECTIVE`·`IN_REPAIR`), ownerType(`OWN`·`THIRD_PARTY`), ownerPartner{id, partnerName} 또는 null, quantity, conditionQuantities{상태: 수량}, allocatedQuantity, allocatableQuantity. `groupBy=PRODUCT`면 location·warehouse·stockCondition·ownerType·ownerPartner가 null이고, allocatedQuantity = 활성 보유 배정의 남은 수량 합, allocatableQuantity = 배정 가능 수량 조회와 같은 값(자사 창고 정상 재고 − 활성 보유 배정, 소유마다 0 아래로 내려가지 않음). 둘은 필터와 상관없이 제품 전체 기준이다. `groupBy=LOCATION`이면 product·stockCondition·ownerType·ownerPartner가 null이고 allocatedQuantity·allocatableQuantity가 null. 묶지 않으면 conditionQuantities·allocatedQuantity·allocatableQuantity가 null |
| `WarehouseStock` | warehouse{id, warehouseCode, warehouseName}, address, isActive, quantity, conditionQuantities{상태: 수량}. 창고 하나와 그 창고 위치들의 재고 합(모든 상태·소유). 재고가 없는 창고는 모두 0 |
| `StockTransaction` | id, transactionNo, transactionType, businessDate, status(`POSTED`·`DRAFT` 승인 대기·`REJECTED` 반려·`WITHDRAWN` 거둠. 승인 대기·반려·거둠 묶음의 lines는 요청 줄이고 짝·취소 값이 없다), reasonCode, reason, referenceNo, counterpartyPartner, source{type(`TRADE_DOCUMENT`·`PROJECT`·`LOAN_DOCUMENT`·`STOCK_TRANSACTION`·`STOCK_COUNT`), id, label(문서 번호·"프로젝트 코드 이름"·대차 번호·원래 처리 번호·실사 번호, 없으면 null)}, relatedTransactionId, approvedBy, approvedAt, note, createdBy{id, name}, createdAt, quantity{lineCount, increase, decrease}(줄 수, 늘어난·줄어든 수량 합), lines[`LedgerLine`] (상세 조회에서만), reversedBy[{transactionId, lineNo}], correctedBy{transactionId, transactionNo} 또는 null(이 묶음을 정정해 다시 기록한 처리. 정정 때 생긴 취소 묶음에는 묶음 하나를 돌려주는 응답에만), allocations[{id, action(`CONSUME`·`CONVERT`·`RELEASE`), targetType, project 또는 loanDocument{id, loanNo}, sourceType, fromSourceType(전환만: 전환 전 출처), product, quantity}](상세 조회에서만: 이 처리가 소진·전환하거나 자동으로 푼 배정(#88). 배정·동작마다 처리 취소로 되돌린 만큼을 빼고, 전환은 전환 뒤 배정 한 줄), reviews[`ReviewSummary`](묶음 하나를 돌려주는 응답에만: 폐기 승인·발주 없이 입고 확인) |
| `LedgerLine` | id, lineNo, product, location, stockCondition, ownerType, ownerPartner, quantityDelta, equipment{id, serialNo} 또는 null, pairId, tradeLineId, reversalOfEntryId, itemCodeSnapshot, productNameSnapshot, note |
| `StockTransactionLine` | transaction{id, transactionNo, transactionType, businessDate, status}, line(`LedgerLine`), reversedByTransactionId 또는 null, correctedByTransactionId 또는 null(이 줄의 묶음을 정정해 다시 기록한 처리) |
| `Equipment` | id, product, serialNo, serialStatus(`CONFIRMED`·`UNKNOWN`), status, currentLocation, ownerType, ownerPartner, project, deliveredPartner, replacedByEquipmentId, replacedBySerialNo(이 장비를 바꿔 보증을 이어받은 새 장비와 그 시리얼, 없으면 null), replacesEquipmentId, originType(`LEDGER`·`PRE_CUTOVER_DELIVERY`), lastEventDate, note, warranty{status, startDate, endDate} 또는 null, version. 목록 조건 exchangeDocumentId는 교환 요청으로 그 매입 문서에 반품했고 아직 대체 장비가 없는 장비다. 발주 입고의 serials[].replacesEquipmentId로 그 장비를 고르면 새 장비와 잇고(replacedBy·replaces), 입고나 공급사 반품을 취소하면 끊는다. 보증은 잇지 않는다 |
| `EquipmentEvent` | id, eventType, businessDate, fromStatus, toStatus, fromLocation, toLocation, oldValue, newValue, source{type, id}, ledgerEntryId, transaction{id, transactionNo, transactionType, reversed(이 원장 줄을 처리 취소로 되돌렸는지)}(원장 처리 이력만, 현장 수리·기준일 전 납품·직납 등은 null), note, createdBy{id, name}, createdAt |
| `StockCount` | id, countNo(`SC-기준일-번호`), scopes[{warehouse{id, warehouseCode, warehouseName}, location{id, locationCode, locationName, locationType}, category{id, code, name}, product{id, itemCode, productName}}](창고와 위치, 품목군과 제품은 하나만 있고 다른 칸은 null. 위치 쪽·제품 쪽이 다 null이면 그쪽 전체. 창고·품목군은 그 안의 모든 위치·제품이고 실사 중에 생긴 것도 든다), baseDate, assignee{id, name}, status(`PREPARED`·`IN_PROGRESS`·`REVIEW`·`APPROVED`·`CANCELLED`), startedAt, approvedBy{id, name}(차이 없이 끝났으면 null), approvedAt, adjustmentTransactionId, note, createdBy{id, name}, createdAt, lines[{id, product, serialManaged, location, stockCondition, ownerType, ownerPartner, bookQuantity, countedQuantity(안 셌으면 null), difference(실물 − 장부, 안 셌으면 null), recounted, note, serials[{serialNo(미확인·읽지 못함이면 null), equipmentId(실물에만 있으면 null), result(`MATCHED`·`MISSING`·`UNEXPECTED`)}]}] (상세 조회에서만), reviews[`ReviewSummary`](실사 하나를 돌려주는 응답에만: 차이 승인), bookHidden, version. 세는 동안(`PREPARED`·`IN_PROGRESS`) 실사 담당자와 `APPROVE`가 없는 사람에게는 bookHidden=true이고 bookQuantity·difference가 null, serials는 넣은 것만 equipmentId·result 없이 온다(OP2). 제출 응답은 {stockCount, reviewRequestId(차이가 없으면 null)} |
| `PeriodClosing` | period(`"2026-11"`), status(`OPEN`·`CLOSED`), closedAt, closedBy{id, name}, snapshotVersion(마지막 스냅샷 버전, 없으면 0), closable(마감할 차례), reopenable(해제할 차례), unfinishedCountNos[기준일이 이 달인 끝나지 않은 실사 번호], events[{action(`CLOSE`·`REOPEN`), reason, actedBy{id, name}, actedAt}](오래된 것부터). 목록 응답은 {cutoverDate, openIntegrityCount, periods[`PeriodClosing`](기준일이 속한 달부터 이번 달까지, 최근 달부터)} |
| `ReviewRequest` | id, requestType, kind(`APPROVAL`·`CONFIRM`, 계산), target{type, id}, status(`PENDING`·`APPROVED`·`REJECTED`·`WITHDRAWN`·`CONFIRMED`), summary, requestedBy{id, name}, requestedAt, reviewer{id, name}(요청할 때 고른 승인자, V21 전 요청은 null), decidedBy, decidedAt, decisionReason, version |
| `ReviewSummary` | id, requestType, kind, status, requestedBy, requestedAt, reviewer, decidedBy, decidedAt, decisionReason. 대상 상세(실사·처리 묶음·대차 문서)의 `reviews`: 그 대상의 요청을 종류마다 가장 최근 것 하나씩, 최근 것부터. 대상을 볼 수 있으면 요청 상세 권한과 상관없이 보인다. 목록 응답에는 없다 |
| `Notification` | id, notificationType(`REVIEW_REQUESTED`·`REVIEW_APPROVED`·`REVIEW_REJECTED`·`INTEGRITY_ALERT`·`ALLOCATION_RELEASED`·`WARRANTY_EXPIRING`·`ATTACHMENT_MISSING`), title, message, target{type, id}(요청 알림은 그 요청 `REVIEW_REQUEST`. 승인 알림은 요청의 대상. 반려 알림은 요청자에게는 그 요청, 함께 받는 실사 담당자에게는 실사 `STOCK_COUNT`. 보증 만료 알림은 장비가 한 대면 `EQUIPMENT`, 여러 대면 null. 첨부 파일 없음 알림은 `TRADE_DOCUMENT`), createdAt, readAt. 내 알림 목록의 `data`는 페이지 목록에 unreadCount를 더한다. 목록은 `excludeTypes`(여러 개)로 종류를 빼고, 뺀 종류는 unreadCount에서도 빠진다 |
| `IntegrityResult` | id, checkCode(`C1`~`C16`), checkName, targetType, targetKey, targetLabel(사람이 읽는 대상: 재고 키는 "제품 · 위치 · 상태 · 소유", 장비는 "제품 · 시리얼", 처리는 처리 번호, 거래 품목은 "문서 번호 · 제품". 못 찾으면 "종류 키"), target{type, id}(열 화면: `STOCK_TRANSACTION`·`EQUIPMENT`·`PRODUCT`·`TRADE_DOCUMENT`, 없으면 null), summary(detail의 수량 등을 읽는 문장, 예: "현재 재고 17 · 원장 합계 12"), detail(점검마다 모양이 다른 JSON), firstFoundAt, lastFoundAt, resolvedAt(다음 점검에서 더 걸리지 않으면 채워짐). 실행 응답은 {openCount, newCount, resolvedCount} |

**3단계 객체** (2026-11-23)

| 객체 | 필드 |
|---|---|
| `Bundle` | id, bundleCode, bundleName, isActive, components[{product, quantityPerSet}], note, hasHistory(상세 조회), version |
| `Allocation` | id, target{type(`PROJECT`·`LOAN_REPAY`), project 또는 loanDocument{id, loanNo}}, product, sourceType(`STOCK`·`RECEIVED`·`PLANNED`), sourceTradeLine{id, lineNo, documentId, documentNo, tradeType, partner}(예정 배정과 그 전환 배정, 아니면 null), ownerType(예정 배정은 null), ownerPartner, equipment, quantity, consumedQuantity, remainingQuantity(활성이면 quantity − consumedQuantity, 아니면 0), status(`ACTIVE`·`RELEASED`·`CONSUMED`), note, createdBy, createdAt, updatedAt, lastAction(마지막 이력의 동작. 목록에서도 옮겨서 끝난 배정(`MOVE_OUT`)과 푼 배정(`RELEASE`)을 가린다), events[](상세·바꾸기·옮기기·해제 응답. action(`ALLOCATE`·`CHANGE`·`RELEASE`·`CONSUME`·`CONVERT`·`MOVE_OUT`·`MOVE_IN`)·quantity(변경은 늘거나 준 수량, 처리 취소로 되돌린 소진·전환은 음수)·reason·actedBy·actedAt·relatedAllocation{id, target, sourceType}(옮김·전환만: 내보냄·전환 전은 새 배정, 받음·전환 뒤는 원래 배정)·transaction{id, transactionNo, transactionType}(이 이력을 만든 재고 처리: 입고·검수 전환, 출고 소진, 자동 해제. 처리 취소로 되돌린 음수 줄은 취소된 원래 처리. 직접 배정·바꾸기·해제·옮기기는 null)), version. 목록 응답은 페이지에 summary{stockQuantity, receivedQuantity, plannedQuantity}(필터에 맞는 활성 배정의 남은 수량 합, 출처별)를 더한다. 배정 가능 조회 응답의 plannedCandidates[{tradeLine, project, remainingQuantity, plannedAllocated}]는 예정 배정할 수 있는 발주 품목(확정된 매입·선발주, 창고 경유, 잔량 있음)이다 |
| `Delivery` | id, deliveryNo, project, salesDocument{id, documentNo}, customer, deliveryDate, place, route(`WAREHOUSE`·`DIRECT`), bundle{id, bundleCode, bundleName}(구성 묶음 납품만), bundleSetQuantity(구성 묶음 납품만), componentShortage(구성품을 세트당 수량 × 세트 수보다 줄여 보낸 묶음 납품, 저장값), bundleComponents[{product, quantityPerSet}](구성 묶음 납품 때의 구성, 저장값. 아니면 빈 목록), status(`DRAFT`·`POSTED`·`CANCELLED`), transactionId(직납은 null), note, cancelReason(취소한 직납만), version(직납 회차 취소에 보냄), lines[{id, lineNo, product, quantity, returnedQuantity, salesLine{id, lineNo}, purchaseLine{id, lineNo, documentId, documentNo}(직납만), loanLineId(차입 직납만), equipment{id, serialNo}}], returns[{deliveryLineId, quantity, returnDate, reason, transactionId}](상세 조회·직납 응답). 목록 조건 productId(그 제품 품목이 있는 회차)·purchaseDocumentId(그 매입·선발주 문서 품목으로 직납한 회차)가 있다. 목록 응답은 salesDocumentId로 필터하면 페이지에 summary{lines[{salesLine, product, quantity, deliveredQuantity, closedQuantity, remainingQuantity}]}(매출 품목별 납품·잔량)를 더한다. |
| `LoanDocument` | id, loanNo(`LN-만든 날-번호`), direction(`IN`·`OUT`), partner, project(참고용, 없으면 null), settlementMethod(`IN_KIND`·`CONVERT`·`RETURN_ORIGINAL`), dueDate, overdueDays(진행 중이고 기한이 지났으면 지난 날 수, 아니면 null), status(`OPEN`·`SETTLED`·`CANCELLED`), preCutover(기준일 전 대차), approval{status(`REQUIRED`·`PENDING`·`APPROVED`·`REJECTED`), approvedBy, approvedAt}(대여만, 차입·기준일 전 대차는 null), convertedTradeDocument{id, documentNo, tradeType}(② 전환에 쓴 매입·매출 문서, 없으면 null), lines[{id, lineNo, product, quantity, movedQuantity, settledQuantity, remainingQuantity(quantity − settledQuantity), note}](목록에도 넣음), settlements[{id, lineNo, product(실제로 주고받은 제품), equipment{id, serialNo}(장비 한 대씩, 아니면 null), quantity, method, status(`PENDING_APPROVAL`·`POSTED`·`REJECTED`·`WITHDRAWN`·`CANCELLED`), settledDate, transaction{id, transactionNo}(재고가 움직였으면, 취소는 처리 이력에서), tradeDocument{id, documentNo, tradeType}(전환), note, cancelReason, reviewRequestId(동급 모델 승인 요청으로 만든 기록이면 그 요청), createdAt, createdBy}]·changes[{lineNo, field, oldValue, newValue, reason, changedBy, changedAt}](문서 하나를 돌려주는 응답. 값은 보일 글자: 상대 업체는 이름, 프로젝트는 "코드 이름", 제품은 "Item Code 제품명"), note, createdAt, createdBy, updatedAt, deletedAt·deletedBy(삭제된 문서만), version, reviewRequestId(승인·확인 요청을 만든 응답만), reviews[`ReviewSummary`](문서 하나를 돌려주는 응답에만: 대여 승인·동급 모델 정산 승인·기한 변경 확인). 장비는 받기·출고할 때 정한다(⑱-2) |
| `ChangeHistory` | id, targetType(`TRADE_DOCUMENT`·`LOAN`·`PRODUCT`·`EQUIPMENT`·`WARRANTY`·`ALLOCATION`·`PERIOD`·`USER`·`ROLE`), targetId(장비·보증은 장비 id, 마감은 null), targetLabel(문서·대차 번호, "제품", "제품 · 시리얼", "제품 → 프로젝트 또는 대차", 달, "이름 (로그인 ID)", 역할 이름). 제품은 Item Code·단위·제품명·시리얼 관리·사용 여부, 계정은 역할 배정(`roleId`, 값은 역할 이름)·사용 여부(`isActive`), 역할은 권한(`permissions`, 권한 코드를 쉼표로 이은 목록)을 남긴다. 거래처·창고·위치·품목군은 남기지 않는다, lineNo(문서 품목 변경만), field(필드 이름. 장비는 이력 유형, 보증은 `period`, 배정·마감은 동작), oldValue, newValue(제품·거래처·프로젝트 id는 이름으로, 배정은 수량, 현장 수리는 내용, 보증은 "시작일 ~ 만료일"), reason, changedBy, changedAt |

**4단계 객체** (2026-11-23)

| 객체 | 필드 |
|---|---|
| `TradeDocumentPrices` | documentId, totalAmountKrw(단가가 있는 품목 합계), missingCount(단가가 없는 품목 수), lines[`LinePrice`, 빼지 않은 품목 전부, 줄 번호 순] |
| `LinePrice` | tradeLineId, lineNo, lastFulfilledDate(이 품목으로 한 마지막 처리의 업무일. 귀속 기준이 마지막 처리일이면 이 날의 달에 귀속된다. 처리가 없으면 null), unitPrice, currency, exchangeRate, exchangeRateDate, unitPriceKrw, amountKrw, taxType(`TAXABLE`·`ZERO_RATED`·`EXEMPT`), attributionBasis(`DOCUMENT_DATE`·`FULFILLED_DATE`·`MANUAL`), attributionDate, attributionPeriod(`"2026-11"`, 마지막 처리일 기준인데 처리가 없으면 null), locked(귀속월 마감), version. 단가가 없는 품목은 tradeLineId·lineNo·lastFulfilledDate 외 null |
| `OpeningCost` | ledgerEntryId, transactionId, transactionNo, businessDate, product{id, itemCode, productName}, location{id, locationCode, locationName, locationType}, stockCondition, equipment{id, serialNo} 또는 null, quantity, unitCost, currency, exchangeRate, exchangeRateDate, unitCostKrw, amountKrw, note, attributionBasis(`CUTOVER_DATE`·`MANUAL`, 발주 없이 입고는 `RECEIPT_DATE`), attributionDate, attributionPeriod, locked, version. 단가가 없으면 금액 항목 null |
| `ExtraCost` | id, project{id, projectCode, projectName}, costType(`SHIPPING`·`INSTALL`·`RENTAL`·`OTHER`), amount, currency, exchangeRate, exchangeRateDate, amountKrw, costDate, tradeDocument{id, documentNo, tradeType} 또는 null, loanDocument{id, loanNo, direction} 또는 null, note, attributionBasis(`COST_DATE`·`MANUAL`), attributionDate, attributionPeriod, locked, version. 목록 `data`는 페이지 목록(1.7)에 totalKrw(조건에 맞는 전체 원화 합계)를 더한다 |
| `LoanFee` | loanDocumentId, amount, currency, exchangeRate, exchangeRateDate, amountKrw, attributionBasis(`SETTLED_DATE`·`DUE_DATE`·`MANUAL`), attributionDate, attributionPeriod(마지막 정산일 기준인데 정산 전이면 null), locked, version. 넣지 않았으면 loanDocumentId 외 null |
| `CostChange` | id, targetType(`LINE_PRICE`·`EXTRA_COST`·`LOAN_FEE`·`OPENING_COST`·`UNPLANNED_RECEIPT_COST`), targetId, targetLabel(예: "PO-1 1번 · 0123 UPS", "P-2026-000001 · 운송 · 2026-12-10"), link{type(`TRADE_DOCUMENT`·`PROJECT`·`LOAN`·`STOCK_TRANSACTION`), id} 또는 null, currencyBefore, currencyAfter(바꾸기 전·후 금액 항목의 통화), fields[{field, oldValue, newValue}], reason, changedBy{id, name}, changedAt. 한 번에 한 대상을 바꾼 항목들이 한 건. 바꾼 시각이 늦은 것부터 |
| `StockValuation` | asOfDate, closedPeriod(마감 때 저장한 값이면 그 달, 아니면 null), totalKrw, unknownQuantity, items[{product{id, itemCode, productName, categoryName}, quantity, movingAverageKrw(단가 아는 재고가 없으면 null), amountKrw, unknownQuantity}], page, size, totalCount. 자사 소유 재고(대여처·수리처 포함, 빌려 온 재고 제외) × 제품별 이동평균. 단가 모르는 수량은 평가액에 넣지 않는다. totalKrw·unknownQuantity는 조건에 맞는 전체 |
| `ProjectMargin` | projectId, planned·actual{salesKrw, costKrw(부대비용 포함), extraCostKrw, marginKrw, marginRate(소수 첫째 자리, 매출 0이면 null), unknownCostQuantity}, warnings[{type(COST_UNKNOWN·PRICE_MISSING), product, detail}], products[{product{id, itemCode, productName}, sales{quantity, amountKrw, deliveredQuantity, deliveredAmountKrw, lines[]}, purchase{quantity, amountKrw, lines[]}, allocatedStock{quantity, amountKrw, unknownQuantity}, actualCost{quantity, amountKrw, bases[](SERIAL_RECEIPT·OPENING·DIRECT·MOVING_AVERAGE·LOAN_CONVERT·LOAN_REPAY), unknownQuantity}, plannedMarginKrw, actualMarginKrw}]. 원가를 모르는 수량은 금액에 넣지 않고 수량·경고로 준다. 제품별 마진에는 부대비용을 넣지 않는다 |
| `Warranty` | equipment{id, serialNo, product, status, deliveredPartner, project, replacedByEquipmentId, replacedBySerialNo}(replacedBy…는 `Equipment`와 같은 뜻), status(`CONFIRMED`·`UNKNOWN`), startDate, endDate, basis(`DELIVERY`·`MANUFACTURER`·`PURCHASE`·`MANUAL`), inheritedFrom{equipmentId, serialNo}, note, changes[{oldStartDate, oldEndDate, newStartDate, newEndDate, reason, changedBy{id, name}, changedAt}](상세에서만, 늦은 것부터), version. 보증 기록이 없는 장비는 `UNKNOWN`이고 basis·version이 null(넣기·고치기에 version null을 보낸다) |
| `Home` | projectCounts{purchase, sales, preOrder}(진행 중 프로젝트, 스탁 제외. 그 구분의 문서(취소·삭제 제외)가 있는 프로젝트 수, 두 구분이 다 있으면 두 곳에, #96), categories[{category{id, code, name}, warehouseQuantity(자사 창고 재고, 상태·소유 전체), availableQuantity(정상 재고 − 활성 보유 배정, 제품·소유마다 0 아래로 내려가지 않음)}](품목군 정렬 순서대로, 사용 중인 것 전부와 사용 중지했어도 창고 재고가 남은 것, #76). 현재 재고에서 계산하고 사용자마다 같다. 승인·확인 대기 수는 없다(홈은 승인·확인 대기함 목록의 totalCount를 쓴다) |
| `ProjectProgress` | project{id, projectCode, projectName, isStock}, draftDocumentCount(작성 중 문서 수, 숫자에는 넣지 않음), documents[{id, quantity(수량 − 마감), fulfilledQuantity(기준일 이전 + 처리)}](확정·완료 문서별, 문서일 최신 20건), items[{product{id, itemCode, productName, serialManaged}, purchase{ordered, received, direct, remaining}, sales{ordered, delivered, directDelivered, remaining, directRemaining}, allocation{stock, received, planned}, shortage, state(`NO_SALES`·`SHORT`·`PURCHASE_LEFT`·`DONE`·`IN_PROGRESS`)}](제품당 한 줄, Item Code 순, 배정만 있는 제품 포함). 확정·완료 문서(삭제 제외)의 품목만 센다. 처리 수 = 기준일 이전 + 처리(매출은 반품 차감). purchase는 매입·선발주: ordered = 수량 − 마감, received·direct = 창고 경유·직납 품목의 처리 수, remaining = 잔량. sales: ordered = 수량 − 마감, delivered = 처리 수, directDelivered = 직납 품목(차입 직납 포함)의 처리 수, remaining·directRemaining = 잔량(전체·직납). allocation = 이 프로젝트 활성 배정의 남은 수량 합, 출처별. shortage = max(0, 남은 납품 − 남은 직납 − 배정 합) + max(0, 남은 직납 − 남은 직납 발주). 남은 직납 발주는 이 프로젝트 문서만 센다(스탁 프로젝트 발주로 채울 직납은 모자람으로 보인다). state는 매출 없음 → 모자람 → 납품 끝·발주 잔량 있음 → 둘 다 끝 → 그 밖 순으로 먼저 맞는 것. 금액은 없다 |
| `Attachment` (5단계) | id, target{type, id, label}, originalName, contentType(`application/pdf`·`image/jpeg`·`image/png`), sizeBytes, uploadedBy{id, name}, uploadedAt, note, canOpen(요청자가 열 수 있는지). 위치 키·해시는 응답에 넣지 않는다 |
