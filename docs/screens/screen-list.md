# 화면 목록

> 원본(노션): https://app.notion.com/p/425b82ca31e581c49f6bd4044e665efa  
> 내보낸 날짜: 2026-11-27. **노션이 원본이다.** 이 파일과 노션이 다르면 노션을 따른다. 17절(API별로 쓰는 화면)은 노션에 없고 이 파일에서 만든 표다.

> 🖥️ 화면마다 무엇을 하고, 어떤 API를 부르고, 누가 쓸 수 있는지를 정한 기능 목록이다 (화면 59개, API 158개). 레이아웃·디자인은 다루지 않는다(화면 틀은 [공통 컴포넌트](components.md)). 근거는 노션의 기능별 가이드, [API 목록](../api/api-list.md), [권한 매트릭스](../rules/permissions.md), 요구사항 명세서의 UI 항목이다.

> 메뉴는 3절로 정했다(ⓓ 디자인 기반). 화면 틀·공통 부품은 [공통 컴포넌트](components.md)에 있다.

## 1. 읽는 법

- 화면 하나 = 사용자가 한 가지 일을 하는 단위. ID는 `S-번호`이고 앞자리가 영역이다(0 공통, 1 홈, 2 기준 정보, 3 프로젝트·거래 문서, 4 입고·재고, 5 배정, 6 출고·납품·문제 처리, 7 차입·대여, 8 정기 업무·처음 시작·금액, 9 관리·운영).
- **들어가는 권한**: 이 화면을 메뉴에 보여 줄 조건. 표기는 권한 매트릭스 1.8절과 같다(모두 = 로그인한 사람 누구나 / 권한 코드 = 그 권한이 있는 사람 / A 그리고 B). 조회가 되는 화면은 모두, 쓰기만 하는 화면은 그 쓰기 권한이다.
- **쓰는 API**: 화면이 부르는 API와 그 API의 권한 조건. 들어가는 권한보다 좁은 API는 해당 버튼·영역을 그 권한이 있는 사람에게만 보여 준다.
- 여러 화면에서 고르기용으로 쓰는 조회 API(제품·품목군·창고·위치·거래처·프로젝트·통화 목록, 고른 창고 이름을 읽는 창고 상세)는 그 API가 주인공인 화면에만 적었다. 다른 입력 화면에서도 선택 목록으로 부른다.
- 근거 칸의 A1·B2 같은 코드는 노션 기능별 가이드, UI-xx는 요구사항이다.

## 2. 모든 화면 공통 규칙

- 화면에서 메뉴·버튼을 숨기는 것은 편의다. 권한은 서버가 요청마다 검사한다(권한 매트릭스 1절).
- 메뉴와 버튼은 `GET /api/v1/user/me`의 permissions(권한 코드 목록)로 정한다. 역할 이름으로 판단하지 않는다(역할은 `USER_MANAGE` 권한자가 바꿀 수 있는 묶음이다). 화면을 새로 열 때 이 API로 로그인 여부를 확인한다.
- `COST_VIEW` 권한이 없으면 응답에 금액 필드 자체가 없다. 화면은 금액 열·칸을 그리지 않는다(INV-83). 값이 비어 있는 것과 권한이 없는 것을 구분한다.
- 업무 날짜를 넣는 모든 화면: 오늘부터 7일 전까지. `RECORD_CORRECT`가 있으면 마감되지 않은 달까지. `STOCK_ADJUST` 동작(재고 조정·초기 재고·기준일 전 납품 장비 등록)은 7일 제한이 없다. 미래 날짜는 안 된다(가이드 I2, 권한 매트릭스 4절, `BUSINESS_DATE_TOO_OLD`).
- 재고를 움직이는 업무 동작은 `Idempotency-Key`가 필수다. 버튼을 한 번 누를 때 키를 하나 만들고, 다시 보낼 때는 같은 키를 쓴다(API 명세서 1.5).
- 수정 요청에는 화면이 받은 `version`을 함께 보낸다. 그사이 다른 사람이 고쳤으면 충돌 오류가 오므로 새로 읽게 한다(API 명세서 1.6).
- 승인이 필요한 동작(폐기, 대여 출고, 동급 모델 정산, 차이가 있는 실사 제출)은 누르면 "요청됨"이 되고 `APPROVE` 권한자가 승인한 뒤에 반영된다. 사후 확인 동작(발주 없이 입고, 대차 기한 변경, 확인된 시리얼 수정)은 누가 하든 바로 반영되고 확인 요청이 따로 생긴다(권한 매트릭스 4절).
- 실사 중인 범위의 제품은 다른 처리가 막힌다(INV-48). 막힌 이유를 오류 코드로 보여 준다.
- **주소(주소창)에 넣는 것**: 목록의 검색 조건(상태·기간·품목군·id·코드·검색어·페이지·정렬)과 상세 화면의 id는 주소에 넣는다. 새로고침·뒤로 가기·링크 공유가 되고, 홈 숫자를 눌러 조건 목록으로 가는 것(UI-02)도 링크로 된다. 주소를 알아도 권한은 서버가 검사하므로 데이터가 열리지 않는다. **토큰·비밀번호·비밀번호 초기화 키·개인정보(전화번호 등)는 주소에 넣지 않는다.** 주소는 방문 기록·서버 로그에 남기 때문이다. 주소가 외부 사이트로 넘어가지 않게 Nginx에 `Referrer-Policy: same-origin`을 둔다.

## 3. 메뉴

왼쪽 메뉴는 **승인·확인 + 바로가기 + 홈 + 큰 메뉴 4개**다. 물건 하나가 거치는 흐름(발주 → 입고 → 보관 → 배정 → 출고)을 단계마다 따로 떼어 놓지 않으려고, 큰 메뉴는 "사고파는 약속과 돈"(프로젝트)과 "물건이 어디 있고 어떻게 움직였나"(재고) 두 중심에 기준 정보·관리를 더했다. 입고·출고 같은 처리 화면은 가는 곳이 아니라 하는 일이라 메뉴에 두지 않고, 바로가기·재고 머리·문서 상세에서 연다.

- **큰 메뉴 안의 화면은 탭**이다("A | B"). 탭마다 주소가 따로 있다(링크·새로고침·권한 검사가 화면 단위로 된다). 권한 없는 탭은 숨기고, 탭이 하나만 남으면 탭 줄을 그리지 않는다. 큰 메뉴는 보이는 첫 탭으로 가고, 보이는 탭이 없으면 메뉴에서 숨긴다.
- **승인·확인**(S-90): 메뉴 맨 위에 모두에게 늘 있다. 바로가기에 넣고 빼지 않는다. 옆에 대기 건수 배지(대기함을 열면 처음 보이는 대기 중 요청 수, `APPROVE`가 없으면 내가 낸 요청)를 단다. `APPROVE`가 있으면 빨강, 없으면 회색. 0이면 그리지 않고 1분마다 다시 센다.
- **바로가기**: 승인·확인 아래. 자주 하는 처리 화면을 사람마다 고른다(편집, 이 브라우저에 사용자별로 저장). 저장한 적이 없으면 권한으로 정한다: `STOCK_OPERATE`면 입고·검수·출고, `DOCUMENT_MANAGE`면 거래 문서 등록. 고를 수 있는 것: 입고, 검수, 위치 옮기기, 출고, 배정하기(`STOCK_OPERATE`), 거래 문서 등록(`DOCUMENT_MANAGE`).
- 화면 안의 보기 전환(재고 줄 | 제품별 | 위치별, 창고 | 위치)은 탭이 아니라 단추 묶음이다. 큰 메뉴의 탭과 헷갈리지 않게 한다.
- 동그라미 번호는 그 화면을 만드는 묶음이다. 만들 때 탭에 더한다.

| 큰 메뉴 | 탭 (화면) | 보이는 조건 |
|---|---|---|
| 승인·확인 | 승인·확인 (S-90) | 모두 |
| 홈 | 홈 (S-10) | 모두 |
| 프로젝트 | 프로젝트 (S-30·S-31, 부대비용 S-36은 S-31 안의 칸) | 거래 문서 (S-32–S-35) | 배정 (S-50·S-51) | 납품 현황 (S-62) ⑯ | 모두 |
| 재고 | 재고: 수량 (S-40) | 장비 (S-45·S-46) | 보증 (S-47) | 대차 (S-70–S-72) ⑱ | 처리 이력 (S-48·S-49) | 실사 (S-80·S-81) | 금액 (S-86) | 금액 탭은 `COST_VIEW` |
| 기준 정보 | 제품 (S-20–S-22) | 품목군 (S-92) | 구성 묶음 (S-23·S-24) ⑯ | 거래처 (S-26·S-27) | 창고·위치 (S-25) | 품목군 탭은 `MASTER_MANAGE` |
| 관리 | 월 마감 (S-82) | 정합성 점검 (S-95) | 변경 이력: 전체 (S-94) · 금액 (S-87) ⑲ | 사용자 (S-91) | 역할 (S-97) | 통화 (S-93) | 초기 재고 (S-84) | 기준일 전 납품 장비 (S-85) | 탭마다: 월 마감 `CLOSING` 또는 `STOCK_ADJUST`(화면은 모두 연다), 정합성 점검·변경 이력 `AUDIT_VIEW`(금액 이력은 `COST_VIEW`), 사용자·역할 `USER_MANAGE`, 통화 `MASTER_MANAGE`, 초기 재고·기준일 전 납품 장비 `STOCK_ADJUST`(초기 단가 S-84-cost는 `COST_VIEW`) |

대차는 빌려 오고 빌려준 물건을 맡는 재고 업무라 재고에 둔다. 프로젝트가 있는 대차는 S-31에서도 보인다.

메뉴에 두지 않고 여는 화면:

- 입고 (발주 입고 S-41 | 발주 없이 입고 S-42), 검수 S-44, 위치 옮기기 S-43, 출고 (창고 출고 S-60 | 구성 묶음 S-63 | 현장 직납 S-61 ⑯): 바로가기, 재고 머리의 처리 버튼(`STOCK_OPERATE`), 거래 문서 상세의 입고·출고 버튼
- 배정하기 S-51: 바로가기, 프로젝트 상세·배정 현황·재고 줄
- 거래 문서 등록 S-33: 바로가기, 거래 문서 목록·프로젝트 상세
- S-96 삭제된 문서: 거래 문서 목록·대차 목록의 "삭제된 문서" 버튼
- S-64–S-68 반품·수리·교체·폐기: 바로가기, 재고 머리의 처리 버튼, 장비 상세(상태에 맞는 처리를 그 장비로 채워 연다), 수리 보낸 처리(S-49 → 수리 받기), 납품 회차(S-62 → 반품 받기), 거래 문서 상세·발주 없이 입고한 처리(→ 공급사 반품). 반품·교체 세 화면은 한 탭 묶음이다
- S-83 재고 조정: 처리 상세(마감된 달의 처리)
- S-35 매입·매출 비교: 프로젝트 상세·거래 문서 상세
- S-01–S-03: 로그인 전 화면과 위 막대(알림·내 계정 메뉴의 비밀번호 변경·로그아웃)

UI-06에 따라 제품 선정·경쟁사 비교·추천 메뉴는 만들지 않는다.

## 4. 공통

| ID | 화면 | 하는 일 | 들어가는 권한 | 쓰는 API (권한) | 근거 | 알아둘 것 |
|---|---|---|---|---|---|---|
| S-01 | **로그인** | 아이디·비밀번호로 로그인하고 로그아웃한다 | 로그인 전 | [로그인·로그아웃](https://app.notion.com/p/421b82ca31e5811c9b4bf2988866f304) `POST` · 모두<br>[내 정보](https://app.notion.com/p/421b82ca31e581f5a9dde4ac17f79776) `GET` · 모두 | O2 | 로그인 직후 내 정보로 권한 목록(permissions)을 받아 메뉴를 만든다. 비밀번호 변경이 필요한 사용자는 S-02로 보낸다 |
| S-02 | **비밀번호 변경** | 본인 비밀번호를 바꾸거나 회원 탈퇴한다 | 모두 | [본인 비밀번호 변경](https://app.notion.com/p/421b82ca31e581c4987cdfe99e58da44) `POST` · 모두<br>[회원 탈퇴](https://app.notion.com/p/42ab82ca31e5817e9201ca695c10d0e6) `DELETE` · 모두 | O2 | 새 계정·초기화 직후에는 이 화면과 로그아웃만 쓸 수 있다(나머지 API는 403 PASSWORD_CHANGE_REQUIRED) |
| S-03 | **알림** | 읽지 않은 알림 수를 보여 주고 알림 목록을 열어 읽음 처리한다 | 모두 | [내 알림 목록](https://app.notion.com/p/421b82ca31e581c3ac9cfeb7dac53cc4) `GET` · 모두<br>[알림 읽음 표시](https://app.notion.com/p/421b82ca31e581298181f48b93204922) `POST` · 모두 | O1, O5 | 화면 안 알림만 둔다(#98). 모든 화면 상단에 붙는 공통 영역이다. 1분마다 다시 불러오고, 알림을 누르면 읽음으로 바꾸고 대상 화면으로 간다(대상 없는 정합성 점검 알림은 S-95, 여러 대 보증 만료 알림은 S-47 만료 30일 안 목록) |

## 5. 홈

| ID | 화면 | 하는 일 | 들어가는 권한 | 쓰는 API (권한) | 근거 | 알아둘 것 |
|---|---|---|---|---|---|---|
| S-10 | **홈** | 작업대: 내가 할 일 중 기다리는 것을 칸마다 수와 오래된 5건으로 본다. 입고 대기·출고 대기·검수 대기·내 실사(`STOCK_OPERATE`), 승인·확인 대기(모두, `APPROVE`가 없으면 "승인 기다리는 내 요청"), 정합성 문제(`AUDIT_VIEW`). 줄을 누르면 그 건이 골라진 처리 화면(입고·출고는 `?documentId=`)으로, "모두 보기"는 같은 조건의 목록(입고·출고는 S-41·S-60의 대기 문서 목록)으로 간다 | 모두 | 거래 문서 목록·재고 목록·실사 목록·승인·확인 대기함 목록·정합성 점검 결과 목록 `GET`. 재고 요약: [홈 화면 집계](https://app.notion.com/p/421b82ca31e58126a37ac501216a1268) `GET` · 모두 | M1, UI-01–04 | 작업대는 새 API 없이 각 목록의 전체 수(`totalCount`)를 쓴다(처리하면 목록 캐시와 함께 다시 센다). 작업대 아래에 홈 화면 집계로 진행 중 프로젝트 수(매입·매출·선발주, 누르면 S-30을 같은 기준으로)와 품목군별 창고 재고 카드(큰 숫자 창고 재고, 작은 숫자 배정 가능, 누르면 S-40 `?categoryId=…&internalOnly=true`)를 보인다(#76·#96). 집계는 홈을 열 때마다 다시 읽는다. 확정 전: UI-02 협의 필요 |

## 6. 기준 정보

| ID | 화면 | 하는 일 | 들어가는 권한 | 쓰는 API (권한) | 근거 | 알아둘 것 |
|---|---|---|---|---|---|---|
| S-20 | **제품 목록** | 제품을 찾고 등록 화면으로 간다 | 모두 | [제품 목록](https://app.notion.com/p/421b82ca31e5815281c6ea56861a7f22) `GET` · 모두<br>[품목군 목록](https://app.notion.com/p/421b82ca31e58171a1d3f727dbee00d7) `GET` · 모두 | A1 |  |
| S-21 | **제품 등록** | Item Code·제품명·품목군·시리얼 관리 여부를 넣어 제품을 만든다 | `PRODUCT_MANAGE` | [제품 등록](https://app.notion.com/p/421b82ca31e581bfb5b5ca6688e79ff0) `POST` · `PRODUCT_MANAGE` | A1, A3 |  |
| S-22 | **제품 상세** | 제품 정보를 보고 고치거나 지우고, 사용 중지·다시 사용, 변경 이력을 본다 | 모두 | [제품 상세](https://app.notion.com/p/421b82ca31e58117ac44fab5619de40e) `GET` · 모두<br>[제품 수정](https://app.notion.com/p/421b82ca31e581539055ff7c030b7cd4) `PATCH` · `PRODUCT_MANAGE`<br>[제품 삭제](https://app.notion.com/p/421b82ca31e5819ca427df70027d6b01) `DELETE` · `PRODUCT_MANAGE`<br>[제품 사용 중지](https://app.notion.com/p/421b82ca31e5811298b9cae9e543895b) `POST` · `MASTER_MANAGE`<br>[제품 다시 사용](https://app.notion.com/p/421b82ca31e58175aa28c80640d9f1a7) `POST` · `MASTER_MANAGE`<br>[제품 변경 이력](https://app.notion.com/p/421b82ca31e581a083e1f7da9d5c95b2) `GET` · `AUDIT_VIEW` | A1, A2, A3, O4 | 이력 있는 제품의 Item Code 변경은 `PRODUCT_MANAGE` 그리고 `RECORD_CORRECT`, 사유 필수(INV-72). 이력 있는 제품은 삭제 대신 사용 중지. 이력 있는 제품은 시리얼 관리 여부를 바꿀 수 없다. 잘못 정했으면 새 제품으로 등록한다(A3) |
| S-23 | **구성 묶음 목록** | 구성 묶음(세트)을 묶음 코드·이름·들어간 제품·상태로 찾는다 | 모두 | [구성 묶음 목록](https://app.notion.com/p/421b82ca31e581be97a4c5748ef5c78e) `GET` · 모두 | A4 | 기준 정보의 "구성 묶음" 탭. 구성품을 "UPS ×1 · 배터리 ×4"처럼 펼쳐 보인다. 만들기(`/bundles/new`)는 `MASTER_MANAGE` |
| S-24 | **구성 묶음 상세** | 묶음을 만들고 구성품·세트당 수량을 고치거나 지운다 | 모두 | [구성 묶음 상세](https://app.notion.com/p/421b82ca31e581b2a5b1df475f37c51c) `GET` · 모두<br>[구성 묶음 만들기](https://app.notion.com/p/421b82ca31e581c388d7d72dddc01e19) `POST` · `MASTER_MANAGE`<br>[구성 묶음 수정](https://app.notion.com/p/421b82ca31e5819a8bdae1e5d6d34ad1) `PATCH` · `MASTER_MANAGE`<br>[구성 묶음 삭제](https://app.notion.com/p/421b82ca31e58140ab5bf6e4fed084bf) `DELETE` · `MASTER_MANAGE` | A4 | 묶음 자체에는 재고가 없다. 구성품은 비워 둘 수 있고(구성비 확정 전) 같은 제품은 한 줄만. 구성품 고르기는 사용 중인 제품만(이미 든 사용 중지 제품은 둘 수 있다). 사용 중지·다시 사용은 수정 API의 `isActive`. 납품에 쓴 묶음(`hasHistory`)은 삭제 버튼이 없고 사용 중지한다. 구성을 바꿔도 지난 납품은 그대로다 |
| S-25 | **창고·위치 관리** | 창고와 보관 위치, 외부 위치(수리처·대여처·고객사 현장)를 등록·수정·삭제한다 | 모두 | [창고 목록](https://app.notion.com/p/421b82ca31e581a8bbfbc7e2d036084d) `GET` · 모두<br>[창고 상세](https://app.notion.com/p/421b82ca31e5818b8b34ead618857a12) `GET` · 모두<br>[창고 등록](https://app.notion.com/p/421b82ca31e5819185c8f27f835b468c) `POST` · `MASTER_MANAGE`<br>[창고 수정](https://app.notion.com/p/421b82ca31e5811ba5f6daab90fe27c8) `PATCH` · `MASTER_MANAGE`<br>[창고 삭제](https://app.notion.com/p/421b82ca31e581c494f0cdc060de62d0) `DELETE` · `MASTER_MANAGE`<br>[위치 목록](https://app.notion.com/p/421b82ca31e5815391f9e090560c08c7) `GET` · 모두<br>[위치 등록](https://app.notion.com/p/421b82ca31e5813d8937fc4d149a2c4e) `POST` · `MASTER_MANAGE`<br>[위치 수정](https://app.notion.com/p/421b82ca31e581feba10c61fda87f526) `PATCH` · `MASTER_MANAGE`<br>[위치 삭제](https://app.notion.com/p/421b82ca31e581749572c392075524d7) `DELETE` · `MASTER_MANAGE` | A5 | 조회는 모두, 등록·수정·삭제는 `MASTER_MANAGE` |
| S-26 | **거래처 목록** | 거래처를 찾는다 | 모두 | [거래처 목록](https://app.notion.com/p/421b82ca31e581d0b0cfed044585962f) `GET` · 모두 | A6, B7 |  |
| S-27 | **거래처 등록·상세** | 거래처를 구분·담당자와 함께 등록하고, 수정·삭제하고 담당자를 관리한다. 연결된 프로젝트를 본다 | 모두 | [거래처 등록 (구분·담당자 함께)](https://app.notion.com/p/421b82ca31e58116be08e12aea345309) `POST` · `PARTNER_MANAGE`<br>[거래처 상세 (담당자 포함)](https://app.notion.com/p/421b82ca31e58197abe2dea4b504587d) `GET` · 모두<br>[거래처 수정 (구분 포함)](https://app.notion.com/p/421b82ca31e5811c98c8cd5c79a489f0) `PATCH` · `PARTNER_MANAGE`<br>[거래처 삭제](https://app.notion.com/p/421b82ca31e5818aa05aeef51dcbb480) `DELETE` · `PARTNER_MANAGE`<br>[담당자 추가](https://app.notion.com/p/421b82ca31e58172a4fcfed371073aef) `POST` · `PARTNER_MANAGE`<br>[담당자 수정](https://app.notion.com/p/421b82ca31e581e0806ee08cc34e90de) `PATCH` · `PARTNER_MANAGE`<br>[담당자 삭제](https://app.notion.com/p/421b82ca31e581dea469f667a470429d) `DELETE` · `PARTNER_MANAGE`<br>[프로젝트 목록](https://app.notion.com/p/421b82ca31e58173b92dec331201910a) `GET` · 모두<br>[거래 문서 목록](https://app.notion.com/p/421b82ca31e5813c92fcfe3d74a402eb) `GET` · 모두 | A6, B7 | 지운 거래처는 되살리지 않는다. 다시 쓸 수 있어야 하면 사용 중지한다. 연결된 프로젝트(B7)는 프로젝트 목록 `partnerId`(고객사이거나 거래 문서의 거래처인 프로젝트)와 거래 문서 목록 `partnerId`로 보여 준다 |

## 7. 프로젝트·거래 문서

| ID | 화면 | 하는 일 | 들어가는 권한 | 쓰는 API (권한) | 근거 | 알아둘 것 |
|---|---|---|---|---|---|---|
| S-30 | **프로젝트 목록** | 프로젝트를 찾고 새로 만든다 | 모두 | [프로젝트 목록](https://app.notion.com/p/421b82ca31e58173b92dec331201910a) `GET` · 모두<br>[프로젝트 만들기](https://app.notion.com/p/421b82ca31e58101af6ef5116ba4774b) `POST` · `DOCUMENT_MANAGE` | B1, UI-02 |  |
| S-31 | **프로젝트 상세** | 프로젝트 정보·상태를 고치거나 지우고, 연결된 거래 문서·배정·납품 진행과 금액·마진을 본다 | 모두 | [프로젝트 상세](https://app.notion.com/p/421b82ca31e5818e891dca89ac6c50c6) `GET` · 모두<br>[프로젝트 수정 (이름·고객사·상태)](https://app.notion.com/p/421b82ca31e58165a80ff7cd0803bb4e) `PATCH` · `DOCUMENT_MANAGE`<br>[프로젝트 삭제](https://app.notion.com/p/421b82ca31e58133810ecafeadf970e7) `DELETE` · `DOCUMENT_MANAGE`<br>[거래 문서 목록](https://app.notion.com/p/421b82ca31e5813c92fcfe3d74a402eb) `GET` · 모두<br>[배정 목록 (프로젝트 배정 현황)](https://app.notion.com/p/421b82ca31e58158918ced8bf7e4d1a3) `GET` · 모두<br>[납품 현황 (회차 목록)](https://app.notion.com/p/421b82ca31e581f4b0f2c4ffdcc6bcbc) `GET` · 모두<br>[프로젝트 금액·마진 (예정·실제, 품목별)](https://app.notion.com/p/421b82ca31e581e08629cb392c145835) `GET` · `COST_VIEW` | B1, K3, M1 | 발주·납품 진행은 이 화면에서 본다(M1). 금액·마진은 `COST_VIEW`가 있고 스탁이 아닐 때만 부르고 보여 준다: 예정·실제 합계, 원가 모름·단가 없음 경고(제품마다 한 줄), 제품별 예정·실제 마진과 원가 근거, 펼치면 문서 품목. 금액을 모르는 수량은 0원으로 보이지 않고 수량으로 따로 보인다. 연결 문서가 없을 때만 삭제(INV-66). 스탁이 아닌 프로젝트는 활성 배정을 100건까지 보여 주고, 나머지·끝난 배정은 S-50에서 본다 |
| S-32 | **거래 문서 목록** | 발주서·매출·선발주 문서를 찾는다. 구분·상태는 여러 개를 함께 고른다 | 모두 | [거래 문서 목록](https://app.notion.com/p/421b82ca31e5813c92fcfe3d74a402eb) `GET` · 모두 | B2 | 응답에 금액 필드가 섞인다. `COST_VIEW`가 없으면 금액 열을 그리지 않는다 |
| S-33 | **거래 문서 등록·수정** | 문서를 품목·수량과 함께 등록하고, 확정 전 문서를 고친다 | `DOCUMENT_MANAGE` | [거래 문서 등록 (품목 포함)](https://app.notion.com/p/421b82ca31e5810e8e00fe3a695be147) `POST` · `DOCUMENT_MANAGE`<br>[거래 문서 수정](https://app.notion.com/p/421b82ca31e5817f8dbde2189d324cb4) `PATCH` · `DOCUMENT_MANAGE` | B2, B8, N1 | 등록만으로 재고는 바뀌지 않는다. 매출 문서는 프로젝트 고객사를 거래처로 미리 넣는다(바꿀 수 있다). 다른 프로젝트·거래처로 옮기기는 `RECORD_CORRECT`, 기준일 이전 처리 수량 입력은 `STOCK_ADJUST`가 함께 있어야 한다 |
| S-34 | **거래 문서 상세** | 문서와 품목·잔량을 보고 확정·취소·삭제, 잔량 마감, 매출로 복사, 단가 입력, 증빙 파일 첨부를 한다 | 모두 | [거래 문서 상세 (품목·잔량 포함)](https://app.notion.com/p/421b82ca31e581558cb4ccff6c6c7315) `GET` · 모두<br>[거래 문서 확정](https://app.notion.com/p/421b82ca31e5816d8ce4dd96de2462a8) `POST` · `DOCUMENT_MANAGE`<br>[거래 문서 취소](https://app.notion.com/p/421b82ca31e5816280d9de0921c99c78) `POST` · `DOCUMENT_MANAGE`<br>[거래 문서 삭제](https://app.notion.com/p/421b82ca31e581568b52fbd2dca1b6a3) `DELETE` · `DOCUMENT_MANAGE`<br>[거래 품목 잔량 마감](https://app.notion.com/p/421b82ca31e581d3bb1bc8540a02a6f5) `POST` · `CLOSING`<br>[매입을 매출로 복사](https://app.notion.com/p/421b82ca31e58140834fd1f683204e54) `POST` · `DOCUMENT_MANAGE`<br>[거래 문서 품목 단가](https://app.notion.com/p/432b82ca31e58165828fd3d502fe01e1) `GET` · `COST_VIEW`<br>[거래 문서 품목 단가 넣기·고치기·비우기](https://app.notion.com/p/421b82ca31e581dda05ecfa0716d31c3) `PATCH` · `DOCUMENT_MANAGE` 그리고 `COST_EDIT`<br>[첨부 파일 목록](https://app.notion.com/p/422b82ca31e58153bff9e05a4496cfd7) `GET` · 모두<br>[첨부 파일 올리기](https://app.notion.com/p/422b82ca31e58105a93af81e2e4f1540) `POST` · `DOCUMENT_MANAGE`<br>[첨부 파일 떼기](https://app.notion.com/p/422b82ca31e581fca0a3d2cab3eb3e0f) `DELETE` · `DOCUMENT_MANAGE`<br>[첨부 파일 열기·내려받기](https://app.notion.com/p/422b82ca31e581ddbb51df921c427a14) `GET` · `COST_VIEW` | B2, B4, B5, B8, B9, K1, K4 | "단가" 칸은 `COST_VIEW`에게만 보이고(삭제된 문서는 없음) 품목마다 단가·통화·환율·원화 단가·금액·과세·귀속월과 합계·단가 없는 품목 수를 보인다. `DOCUMENT_MANAGE` 그리고 `COST_EDIT`는 취소되지 않은 문서에서 품목마다 넣고 고치고 비운다(귀속월이 마감된 단가는 버튼 없음). 작성 중이 아닌 문서에서 넣은 단가를 고치거나 비우면 사유를 받는다. "증빙 첨부" 칸(삭제된 문서는 없음)은 모두에게 파일 이름·크기·올린 사람·올린 때·메모를 올린 순서로 20개씩 페이지로 보인다. `DOCUMENT_MANAGE`는 문서 상태·마감과 상관없이 파일(PDF·JPG·PNG, 20MB까지, 미리 막고 최종 검사는 서버)과 메모를 올리고, 같은 내용의 파일이 이미 붙어 있으면 그 문서 링크를 보고 확인해 따로 올린다(#77). `COST_VIEW`(첨부 목록의 canOpen)는 파일 이름을 눌러 새 창에서 열고 "내려받기"로 원래 이름으로 받는다(파일을 받아 담지 않고 브라우저가 서버 주소를 직접 연다). `DOCUMENT_MANAGE`는 "떼기"로 첨부를 뗀다(확인 후, 되돌리지 않음, 파일은 서버에 보관). 완료된 문서는 메모(`DOCUMENT_MANAGE`)와 금액(`DOCUMENT_MANAGE` 그리고 `COST_EDIT`)만 바뀐다(INV-67). 잔량 마감으로 예정 배정이 풀리면 마감한 뒤 풀린 배정을 대화상자로 알린다(#88). 입고한 창고 경유 품목이 있는 확정·완료 매입·선발주 문서는 "공급사 반품"(S-65)을 이 문서로 채워 연다(`STOCK_OPERATE`). 확정 전: 단가 입력(K1) 가이드 확정 전 `AUDIT_VIEW`는 "변경 이력"으로 이 문서의 S-94를 연다. |
| S-35 | **매입·매출 비교** | 같은 프로젝트의 매입과 매출을 나란히 보고, 한쪽에만 있는 품목을 반대쪽으로 복사한다 | 모두 | [매입·매출 비교](https://app.notion.com/p/421b82ca31e58167a077ff0107ad77ab) `GET` · 모두<br>[한쪽에만 있는 품목 반대쪽으로 복사](https://app.notion.com/p/421b82ca31e581619cebdb97dc41a997) `POST` · `DOCUMENT_MANAGE` | B6 |  |
| S-36 | **부대비용** | 운송·설치비 같은 부대비용을 보고 넣고 고치고 지운다 | `COST_VIEW` | [부대비용 목록](https://app.notion.com/p/421b82ca31e5811d9e7fcded6a9792ac) `GET` · `COST_VIEW`<br>[부대비용 상세](https://app.notion.com/p/421b82ca31e581768495f6a1e9c02867) `GET` · `COST_VIEW`<br>[부대비용 넣기](https://app.notion.com/p/421b82ca31e5819c8450d814110bf9b8) `POST` · `DOCUMENT_MANAGE` 그리고 `COST_EDIT`<br>[부대비용 고치기](https://app.notion.com/p/421b82ca31e5812e8e3fe940a5e99a22) `PATCH` · `DOCUMENT_MANAGE` 그리고 `COST_EDIT`<br>[부대비용 삭제](https://app.notion.com/p/421b82ca31e581fd8f02dd65ea7ca98d) `DELETE` · `DOCUMENT_MANAGE` 그리고 `COST_EDIT` | K2 | 보기는 `COST_VIEW`, 넣기·고치기·삭제는 `DOCUMENT_MANAGE` 그리고 `COST_EDIT`. 확정 전: K2 가이드 확정 전. 프로젝트 상세(S-31) 안의 칸. 비용 발생일이 늦은 것부터 보고 원화 합계를 본다. 비용 발생일은 오늘로 채워 열고 미래는 못 고른다. 고치기·삭제는 사유. 귀속월이 마감된 비용은 바꿀 수 없고 마감된 달로 새로 넣을 수도 없다(#103). 연결 거래 문서는 이 프로젝트 문서만, 대여료(차입)는 빌려 온 대차(진행 중·정산 끝)를 고른다. "금액 변경 이력"은 이 프로젝트만(S-87) 연다 |

## 8. 입고·재고

| ID | 화면 | 하는 일 | 들어가는 권한 | 쓰는 API (권한) | 근거 | 알아둘 것 |
|---|---|---|---|---|---|---|
| S-40 | **재고 목록** | 제품·위치·상태별 재고와 배정 수량을 본다 | 모두 | [재고 목록](https://app.notion.com/p/421b82ca31e581139e11d95d3ff22c03) `GET` · 모두 | D1, M1 | 홈 품목군 숫자는 이 화면을 그 품목군·"자사 창고만"(`internalOnly`)으로 본 합계와 같다(홈 카드가 그 조건으로 연다). 제품별로 묶으면 배정 수량을 눌러 그 제품의 배정 현황(S-50)으로 간다. 배정·배정 가능은 필터와 상관없이 제품 전체 수량이고, 배정 가능은 배정하기(S-51)와 같은 값이다(머리에 뜻을 보인다) |
| S-41 | **발주 입고** | 입고할 문서 목록(창고 경유 품목에 잔량이 남은 확정 발주서·선발주, 오래된 것부터, 문서번호 검색·쪽 번호)에서 문서를 고르고(`?documentId=`), 여러 품목을 한 번에(부분 입고 포함) 입고한다. 시리얼 제품은 한 대씩 번호를 넣는다 | `STOCK_OPERATE` | [발주 입고 (시리얼·부분 입고 포함)](https://app.notion.com/p/421b82ca31e5812e8d9ed05f9dae4448) `POST` · `STOCK_OPERATE`<br>[거래 문서 목록](https://app.notion.com/p/421b82ca31e5813c92fcfe3d74a402eb) `GET` · 모두 | C1, C2, C3, C5 | 대체품이면 발주 품목을 먼저 바꾼다(C5, S-33). 덜 온 잔량을 입고하며 마감하려면 `STOCK_OPERATE` 그리고 `CLOSING`, 사유 필수(권한 매트릭스 4절). 확정 전: 시리얼 입고(C2) 가이드 확정 전 |
| S-42 | **발주 없이 입고** | 발주 없는 물건·다른 물건·파손된 물건을 입고한다 | `STOCK_OPERATE` | [발주 없이 입고 (비정상 입고)](https://app.notion.com/p/421b82ca31e581108c75fb33ccf50fba) `POST` · `STOCK_OPERATE`<br>[승인자 목록](https://app.notion.com/p/42cb82ca31e58154bd3ef3fb25c94a2a) `GET` · 모두 | C4 | 자사 창고 위치에 검수 대기로만 넣는다. 누가 하든 사후 확인 요청이 함께 생긴다. 승인자(`APPROVE` 권한자, 본인 가능)를 골라야 하고 그 사람에게 요청 알림이 간다. 확인은 `APPROVE` 권한자 누구나 S-90에서 한다. 관련 발주(매입·선발주, 상태·거래처 무관)를 고르면 출처로만 남고 발주 잔량은 그대로다 |
| S-43 | **위치 옮기기** | 창고·위치 사이에서 물건을 옮긴다 | `STOCK_OPERATE` | [위치 옮기기](https://app.notion.com/p/421b82ca31e5810a8305df31610eabf9) `POST` · `STOCK_OPERATE` | D3 |  |
| S-44 | **검수 판정** | 검수 대기 물건을 정상·불량으로 판정하고, 보관 중 고장 난 정상 물건을 사유와 함께 불량으로 바꾼다 | `STOCK_OPERATE` | [검수 판정](https://app.notion.com/p/421b82ca31e581d1a8e4f44cb6f2ff12) `POST` · `STOCK_OPERATE`<br>[재고 목록](https://app.notion.com/p/421b82ca31e581139e11d95d3ff22c03) `GET` · 모두 | D4 | Item Code·제품명과 창고로 찾는다(재고 목록의 `keyword`·`warehouseId`, 주소에). 검수 대기 | 정상 → 불량은 보기 단추 |
| S-45 | **장비 목록** | 시리얼로 장비를 찾는다 | 모두 | [장비 목록 (시리얼 찾기)](https://app.notion.com/p/421b82ca31e58190abdbf1112f5b48df) `GET` · 모두 | D2 |  |
| S-46 | **장비 상세** | 장비 한 대의 위치·상태·납품처·이력과 보증을 보고, 시리얼·메모·보증을 고치고 현장 수리를 기록한다 | 모두 | [장비 상세 (이력 포함)](https://app.notion.com/p/421b82ca31e5811bb99ce89ed8cf52fa) `GET` · 모두<br>[장비 시리얼·메모 수정](https://app.notion.com/p/421b82ca31e581a8a69af8cfea884055) `PATCH` · `STOCK_OPERATE`<br>[현장 수리 기록](https://app.notion.com/p/421b82ca31e581c9970de60cb6399111) `POST` · `STOCK_OPERATE`<br>[장비 보증 상세 (변경 이력 포함)](https://app.notion.com/p/421b82ca31e581dcaf4ec9ce62ec8ce4) `GET` · 모두<br>[장비 보증 넣기·고치기](https://app.notion.com/p/421b82ca31e5813cb73fea9600446859) `PATCH` · `STOCK_OPERATE`<br>[승인자 목록](https://app.notion.com/p/42cb82ca31e58154bd3ef3fb25c94a2a) `GET` · 모두 | D2, G5, L1, L2, N3 | 납품한 적 있는 장비의 시리얼은 `STOCK_OPERATE` 그리고 `RECORD_CORRECT`로 고친다. 확인된 시리얼을 바꾸면 누가 고치든 사후 확인 요청이 생겨 사유와 승인자를 넣는다(INV-61·77). 활성 배정이 있으면 배정된 프로젝트를 보여 준다(배정 목록 `equipmentId`). 자사 소유 장비는 상태에 맞는 처리(정상·불량 → 수리 보내기, 수리 중 → 수리 받기, 불량 → 폐기 요청)를 이 장비로 채워 연다. 현장 수리는 납품됨·임시 설치 장비만 기록한다(중복 요청 키 없음). 다른 시리얼로 수리 받아 교체된 장비와 새 장비는 서로 링크한다. 납품 완료 장비는 "고객 반품"(S-64)·"교체해 주기"(S-67)를 이 장비로 채워 연다. 보증은 상태(미확인·보증 중·만료 임박(30일 안)·만료)와 날짜 변경 이력을 보이고, 보증 기록이 없으면 "보증 넣기", 있으면 "보증 고치기"(넣어 둔 날짜를 바꾸거나 지우면 사유 필수, #75). 확정 전: 시리얼 모르는 장비(N3) 가이드 확정 전 |
| S-47 | **보증 목록** | 만료일이 다가오거나 보증이 미확인인 장비를 찾는다 | 모두 | [보증 목록 (만료일·미확인 찾기)](https://app.notion.com/p/421b82ca31e58133b239d331d63cdaa1) `GET` · 모두 | L1 | 재고 허브의 "보증" 탭. 보증 기록이 없는 장비도 미확인으로 나온다. 기본 정렬은 만료일이 이른 것부터. "만료 임박 N일 안"은 만료 알림과 같은 조건(납품 완료·임시 설치)이고, 여러 대를 알린 만료 알림(WARRANTY_EXPIRING)이 `expiringWithinDays=30`으로 연다(한 대면 S-46). 행을 누르면 S-46 |
| S-48 | **처리 이력** | 처리 묶음별·품목별로 언제 누가 무엇을 처리했는지 찾는다 | 모두 | [처리 묶음 목록 (처리 이력)](https://app.notion.com/p/421b82ca31e5814bbb63dd560a67dd26) `GET` · 모두<br>[처리 줄 목록 (품목별 처리 이력)](https://app.notion.com/p/42bb82ca31e581aab45eeefb0cf4afa2) `GET` · 모두 | M2 | 장비 상세(S-46)는 장비 조건(`?equipmentId=`), 대차 상세(S-72)는 출처 문서 조건(`?sourceId=`)으로 연다. 걸린 조건은 칩으로 보이고 지울 수 있다 |
| S-49 | **처리 상세** | 처리 묶음 하나와 줄을 보고, 잘못 넣은 처리를 취소하거나 정정한다 | 모두 | [처리 묶음 상세 (줄 포함)](https://app.notion.com/p/421b82ca31e581659081f3d08b8d1eda) `GET` · 모두<br>[처리 취소](https://app.notion.com/p/421b82ca31e581ccb512dd0c88ef126c) `POST` · `STOCK_OPERATE`<br>[초기 재고 정정](https://app.notion.com/p/42cb82ca31e58139b709c41c9cf2b6ea) `POST` · `STOCK_ADJUST`<br>[위치 옮기기 정정](https://app.notion.com/p/421b82ca31e581b1a129d48fd320779e) `POST` · `STOCK_OPERATE`<br>[검수 판정 정정](https://app.notion.com/p/42cb82ca31e581dfa515fc94b6b5a6f3) `POST` · `STOCK_OPERATE`<br>[발주 입고 정정](https://app.notion.com/p/42cb82ca31e58183b2feecdd4bccc417) `POST` · `STOCK_OPERATE`<br>[창고 출고 정정](https://app.notion.com/p/42cb82ca31e5813abb85c6c060df4e41) `POST` · `STOCK_OPERATE` | I1, M2 | 지우지 않고 취소·정정한다. 정정은 유형별 입력 화면(S-84·S-43·S-44·S-41·S-60)을 원래 값으로 채워 연다(`/stock/transactions/{id}/correction`). 구성 묶음 납품(S-63)의 출고 정정은 같은 묶음·세트 수와 납품 때 구성(`Delivery.bundleComponents`)으로 다시 낸다(묶음이 그 뒤 바뀌었거나 사용 중지돼도 된다). 마감된 달의 처리는 취소·정정 대신 재고 조정(S-83)을 연다. 처리로 자동으로 풀린 배정이 있으면 "풀린 배정"으로 보인다(#88). 승인 대기·반려 묶음(폐기)은 요청한 줄만 보이고 취소·정정이 없다. 수리 보낸 처리에서 "수리 받기"(S-66)를 그 처리로 보낸 것 중 수리처에 남은 것으로 채워 연다(남은 것이 없으면 버튼 없음). 승인으로 확정된 묶음은 승인한 사람을 보인다. 출고·고객 반품·교체·공급사 반품은 묶음 전체만 취소한다(반품을 받은 출고는 반품을 먼저 취소). 고객 반품·교체의 출처는 프로젝트로 이어진다. 발주 없이 입고한 처리에서 "공급사 반품"(S-65)을 그 입고로 채워 연다 |

## 9. 배정

| ID | 화면 | 하는 일 | 들어가는 권한 | 쓰는 API (권한) | 근거 | 알아둘 것 |
|---|---|---|---|---|---|---|
| S-50 | **배정 현황** | 프로젝트·차입 상환별 배정을 보고 수량을 바꾸거나 다른 대상으로 옮기거나 푼다 | 모두 | [배정 목록 (프로젝트 배정 현황)](https://app.notion.com/p/421b82ca31e58158918ced8bf7e4d1a3) `GET` · 모두<br>[배정 상세 (이력 포함)](https://app.notion.com/p/421b82ca31e581d6a772f9432f5ac29e) `GET` · 모두<br>[배정 수량 바꾸기](https://app.notion.com/p/421b82ca31e581e5bcdffc91f3b8859b) `PATCH` · `STOCK_OPERATE`<br>[배정 다른 프로젝트로 옮기기](https://app.notion.com/p/421b82ca31e5810c9682d9dddd2693ab) `POST` · `STOCK_OPERATE`<br>[배정 해제](https://app.notion.com/p/421b82ca31e581b9be54cff9fb0f3c9a) `POST` · `STOCK_OPERATE` | E1, E3 | 상태를 고르지 않으면 활성 배정만 본다. 목록에서 배정 상세(이력)로 가서 수량·비고 바꾸기·옮기기·해제를 한다(활성만). 옮기면 같은 출처·소유·장비로 새 배정이 생기고, 남은 수량 전부면 원래 배정은 해제된다. 이력의 옮김·전환은 상대 배정으로 가는 링크와 방향(→ 나감, ← 들어옴; 전환은 출처 단계 발주 예정 → 검수 대기 → 보유로 가린다)을 단다. 검수 대기·발주 예정 배정의 소진은 전환이라 "전환 수량"·"전환됨"으로, 소유가 없는 예정 배정은 소유를 "—"로 보인다. 늘린 수량은 +로 보인다. 차입 상환 배정(대상 "차입 상환 LN-…", 대차 문서로 가는 링크)도 같은 목록에 보이고 대차 문서로 찾는다(`loanDocumentId`). 옮기기는 프로젝트 또는 차입 상환(자사 소유 배정만)으로 한다. 표 위에 조건에 맞는 활성 배정의 남은 수량을 출처별로 보인다. 예정 배정과 그 전환 배정의 출처에는 발주 품목(문서로 가는 링크)을 붙인다 |
| S-51 | **배정하기** | 배정 가능 수량과 배정할 수 있는 장비를 보고 보유 재고 또는 발주 예정 물량을 프로젝트나 차입 상환에 배정한다 | `STOCK_OPERATE` | [배정 가능 수량 조회](https://app.notion.com/p/421b82ca31e58111bd30c173d0547661) `GET` · 모두<br>[배정할 수 있는 장비 목록](https://app.notion.com/p/436b82ca31e5816e8bb1eb0a17e97479) `GET` · 모두<br>[보유 재고 배정 (수량·장비)](https://app.notion.com/p/421b82ca31e581cebaa3e872d1df1c9f) `POST` · `STOCK_OPERATE`<br>[발주 예정 물량 배정](https://app.notion.com/p/421b82ca31e5815a843beea4722faac9) `POST` · `STOCK_OPERATE` | E1, E2, E3, B3 | 발주 예정 물량은 보유 재고와 구분해 보여 준다. 보유 재고는 소유별 배정 가능 수량에서 소유를 골라 수량으로, 시리얼 제품은 장비 한 대로도 배정한다(장비는 시리얼 3자 이상으로 찾고 페이지로 넘긴다). 프로젝트 고르기에는 진행 중인 스탁이 아닌 프로젝트만 나온다. "발주 예정으로"를 고르면 아직 받지 않은 확정 발주 품목(창고 경유)과 예정 배정 가능 수량(발주 잔량 − 예정 배정)을 보이고, 품목을 골라 그 수량까지 배정한다(#88). 대상 "차입 상환"은 현물로 갚을 진행 중인 차입을 고르고 자사 소유만 보인다(원장 규칙 13.5). S-72의 "상환 배정하기"로 그 차입을 골라 연다(`?loanDocumentId=`) |

## 10. 출고·납품

| ID | 화면 | 하는 일 | 들어가는 권한 | 쓰는 API (권한) | 근거 | 알아둘 것 |
|---|---|---|---|---|---|---|
| S-60 | **창고 출고** | 출고할 문서 목록(창고 경유 품목에 잔량이 남은 확정 매출 문서, 오래된 것부터, 문서번호 검색·쪽 번호)에서 문서를 고르고(`?documentId=`), 창고 재고를 고객사로 내보낸다 | `STOCK_OPERATE` | [창고 출고](https://app.notion.com/p/421b82ca31e58111ac4be64270d6c240) `POST` · `STOCK_OPERATE`<br>[거래 문서 목록](https://app.notion.com/p/421b82ca31e5813c92fcfe3d74a402eb) `GET` · 모두 | F1 | 시리얼 제품은 문서 프로젝트에 배정된 장비를 앞에 두고, 다른 프로젝트에 배정된 장비는 배정된 곳을 보이며 고를 수 없다(서버 `ALLOCATED_TO_OTHER_PROJECT`). 확정 전: 출고(F1) 가이드 확정 전 |
| S-61 | **현장 직납** | 직납할 문서 목록(직납 품목에 잔량이 남은 확정 매출 문서)에서 문서를 고르고(`?documentId=`), 공급사에서 고객사로 바로 간 물건을 직납 품목마다 공급사 발주 품목·받은 수량·시리얼과 함께 기록한다(차입 직납 포함) | `STOCK_OPERATE` | [현장 직납 기록 (차입 직납 포함)](https://app.notion.com/p/421b82ca31e5811abf2ff7e3dd61fd16) `POST` · `STOCK_OPERATE`<br>[거래 문서 목록](https://app.notion.com/p/421b82ca31e5813c92fcfe3d74a402eb) `GET` · 모두 | F2, H1 | 창고 재고는 바뀌지 않는다. 출고 화면의 탭(창고 출고 \| 구성 묶음 \| 현장 직납)이고 매출 문서 상세의 "현장 직납" 버튼으로도 연다. 발주 문서는 그 제품의 직납 품목에 잔량이 남은 확정 매입·선발주를 찾고, 직납 품목이 하나면 바로 고른다. 모르는 시리얼은 비워 미확인 장비로 넣는다. 품목마다 받은 곳을 "공급사 발주 / 차입"으로 고른다. 차입은 그 제품이 든 진행 중인 차입(현물·전환)을 골라 대차 품목과 남은 수량까지 넣는다 |
| S-62 | **납품 현황** | 회차별 납품과 남은 수량을 보고, 회차 상세에서 현장 직납 회차를 취소한다 | 모두 | [납품 현황 (회차 목록)](https://app.notion.com/p/421b82ca31e581f4b0f2c4ffdcc6bcbc) `GET` · 모두<br>[납품 회차 상세](https://app.notion.com/p/421b82ca31e581dea3bdc98a3f3e072e) `GET` · 모두<br>[직납 회차 취소](https://app.notion.com/p/430b82ca31e5818281f3cf91d8d4725f) `POST` · `STOCK_OPERATE` | F3, F4, G1 | 프로젝트 허브의 "납품" 탭. 프로젝트·경로·상태·납품일로 찾고, 상태를 고르지 않으면 납품만 본다. 매출 문서 상세의 "납품 현황"으로 들어오면(`?salesDocumentId=`) 품목별 수량·납품·마감·잔량을 위에 보인다. 창고 출고 회차는 처리 보기(S-49)에서 취소·정정하고, 직납 회차는 상세에서 사유를 넣어 취소한다. 구성 묶음 납품은 경로 옆에 묶음 코드·세트 수를 보이고, 구성품을 덜 보낸 회차는 목록·상세에 "구성품 부족"으로 표시한다(S-63). 반품 받을 수 있는 품목이 남은 납품 회차는 "반품 받기"(S-64)를 연다. 반품 기록은 취소된 것을 빼고 보인다 |
| S-63 | **구성 묶음 납품** | 출고할 문서 목록에서 매출 문서를 고르고(`?documentId=`), 사용 중인 구성 묶음과 세트 수를 고르면 문서의 구성품 품목에 세트당 수량 × 세트 수(잔량까지)를 채운다. 위치·장비를 넣어 창고 출고로 한 번에 내보낸다 | `STOCK_OPERATE` | [창고 출고](https://app.notion.com/p/421b82ca31e58111ac4be64270d6c240) `POST` · `STOCK_OPERATE` (`bundle`)<br>[구성 묶음 목록](https://app.notion.com/p/421b82ca31e581be97a4c5748ef5c78e) `GET` · 모두 | F4 | 출고 화면의 탭(창고 출고 \| 구성 묶음 \| 현장 직납). 고른 문서는 묶음을 고르기 전부터 보인다. 구성품마다 보낼 수와 넣은 수를 보이고, 덜 보내면 "구성품 부족" 납품이 된다고 알린다(덜 보낸 수량은 매출 잔량으로 남는다). 더 많이 넣으면 막는다. 시리얼 구성품은 장비를 고른다. 세트 수를 바꾸면 직접 고치지 않은 수량만 다시 채우고(위치·장비·고친 수량은 남는다), "수량 다시 채우기"로 모두 맞춘다. 묶음을 바꾸면 품목을 처음부터 다시 보인다. 구성품이 없는 묶음은 고를 수 없다 |

## 11. 문제 처리

| ID | 화면 | 하는 일 | 들어가는 권한 | 쓰는 API (권한) | 근거 | 알아둘 것 |
|---|---|---|---|---|---|---|
| S-64 | **고객 반품 받기** | 고객 반품을 검수 대기로 받는다 | `STOCK_OPERATE` | [고객 반품 받기](https://app.notion.com/p/421b82ca31e581469f12db808f5ef068) `POST` · `STOCK_OPERATE` | G1 | 납품 회차(S-62 "반품 받기", `?delivery=`)에서 열면 그 회차의 남은 품목을 보여 수량 제품은 수량, 시리얼 장비는 고르기만 한다. 회차 없이 열면(장비 상세 `?equipment=`, 바로가기) 납품 완료 장비를 시리얼로 찾아 한 대씩 고른다(기준일 이전 납품 장비 포함, 납품 품목은 서버가 찾는다). 한 번에 한 프로젝트·납품처라 둘째 장비부터는 먼저 고른 장비의 프로젝트로 좁혀 찾는다. 받을 위치에 검수 대기로 들어오고 납품 회차의 반품 수량이 늘고 매출 처리 수량이 준다. 취소는 S-49에서 묶음 전체 |
| S-65 | **공급사에 반품** | 교환 요청 또는 반품 환불로 공급사에 돌려보낸다 | `STOCK_OPERATE` | [공급사에 반품](https://app.notion.com/p/421b82ca31e581ad8214ca79e0898d53) `POST` · `STOCK_OPERATE` | G2 | 출처 하나에서 돌려보낸다: 확정·완료된 매입·선발주 문서(거래 문서 상세 "공급사 반품", `?purchase=`)의 창고 경유 품목, 또는 발주 없이 입고한 처리(S-49 "공급사 반품", `?unplanned=`)의 제품(그 입고 위치·검수 대기로 채움). 정상·검수 대기·불량 재고, 시리얼 제품은 장비를 고른다. 교환 요청은 발주 처리 수량, 반품 환불은 품목 수량이 준다(발주 없이 입고는 문서 그대로). 취소는 S-49에서 묶음 전체 |
| S-66 | **수리 보내기·받기** | 수리처로 보내고, 돌아오면(다른 시리얼 포함) 받는다 | `STOCK_OPERATE` | [수리 보내기](https://app.notion.com/p/421b82ca31e581a891ead2f9411a2435) `POST` · `STOCK_OPERATE`<br>[수리 받기 (다른 시리얼 포함)](https://app.notion.com/p/421b82ca31e581119c90e765e4a4a566) `POST` · `STOCK_OPERATE` | G3 | 자사 소유 재고만 다룬다. 수리 받기는 수리처의 수리 중 재고에서 받고, 다른 시리얼로 돌아온 장비는 새 시리얼을 넣는다(원래 장비 교체됨, 보증 승계). 수리 보낸 처리에서 열면 그 처리가 출처로 남는다 |
| S-67 | **교체해 주기** | 불량품 회수와 대체품 출고를 한 번에 처리한다 | `STOCK_OPERATE` | [교체해 주기 (회수 + 대체품 출고)](https://app.notion.com/p/421b82ca31e5818db327ffd30ada0fa6) `POST` · `STOCK_OPERATE` | G4 | 장비 상세(`?equipment=`)에서 회수 장비를 채워 연다. 건마다 회수 장비(납품 완료)·받을 위치(검수 대기로 들어옴)·대체 장비(같은 제품의 정상 재고, 시리얼로 찾음)를 고르고, 보증은 이어받거나 기간을 직접 넣는다. 한 번에 한 프로젝트·납품처(둘째 건부터 먼저 고른 회수 장비의 프로젝트로 좁힘), 배정된 대체 장비는 서버가 막는다. 매출 문서·납품 회차는 바뀌지 않는다. 취소는 S-49에서 묶음 전체 |
| S-68 | **폐기 요청** | 사유를 넣고 폐기를 요청한다 | `STOCK_OPERATE` | [폐기 요청](https://app.notion.com/p/421b82ca31e5813cadfdff45a160fa40) `POST` · `STOCK_OPERATE` | G6 | 자사 창고의 자사 소유 불량 재고만. 처리 날짜를 받지 않는다: `APPROVE` 권한자가 승인한 날로 반영된다(S-90). 요청하면 승인 대기 묶음(S-49)으로 간다. 승인 대기 요청에 든 장비·수량은 다시 요청할 수 없다 |

## 12. 차입·대여

| ID | 화면 | 하는 일 | 들어가는 권한 | 쓰는 API (권한) | 근거 | 알아둘 것 |
|---|---|---|---|---|---|---|
| S-70 | **대차 목록** | 차입·대여 문서를 찾고 기한 지난 대차를 본다 | 모두 | [대차 문서 목록 (기한 지난 목록 포함)](https://app.notion.com/p/421b82ca31e58186b438e10754c19349) `GET` · 모두 | H1, H6 |  |
| S-71 | **대차 문서 만들기·수정** | 차입·대여 문서를 만들고 고친다 | `STOCK_OPERATE` | [대차 문서 만들기 (차입·대여)](https://app.notion.com/p/421b82ca31e581b6b316feca2f7d6de9) `POST` · `STOCK_OPERATE`<br>[대차 문서 수정](https://app.notion.com/p/421b82ca31e5818fab32c5963ecec1df) `PATCH` · `STOCK_OPERATE` | H1, H4 |  |
| S-72 | **대차 문서 상세** | 대차와 정산·변경 이력을 보고, 받기·임시 설치·대여 출고·기한 변경·대여 승인 다시 요청·정산·정산 방식 변경·삭제, 대여료 입력을 한다 | 모두 | [대차 문서 상세 (정산·변경 이력 포함)](https://app.notion.com/p/421b82ca31e5810f92dff346ed5689b9) `GET` · 모두<br>[대차 문서 삭제](https://app.notion.com/p/421b82ca31e581e39133d539c6182c21) `DELETE` · `STOCK_OPERATE`<br>[차입 받기 (차입 입고·직접 임시 설치)](https://app.notion.com/p/421b82ca31e581438e74ea880414b3c8) `POST` · `STOCK_OPERATE`<br>[빌려 온 장비 임시 설치](https://app.notion.com/p/421b82ca31e58143bd10c511521b34c2) `POST` · `STOCK_OPERATE`<br>[대여 출고](https://app.notion.com/p/421b82ca31e58171ac2cf8bb3c17789f) `POST` · `STOCK_OPERATE`<br>[대차 기한 바꾸기](https://app.notion.com/p/421b82ca31e58158b3e5c5a4c6b12ecc) `POST` · `STOCK_OPERATE`<br>[대여 승인 다시 요청](https://app.notion.com/p/431b82ca31e58175bd26cb95cdca0e10) `POST` · `STOCK_OPERATE`<br>[대차 정산 (차입·대여 3가지 방식)](https://app.notion.com/p/421b82ca31e5812f8d55d53734b8ffe9) `POST` · `STOCK_OPERATE`<br>[정산 취소 (재고 없이 한 전환)](https://app.notion.com/p/432b82ca31e581dabf83ed5e1ec32343) `POST` · `STOCK_OPERATE`<br>[정산 방식 바꾸기](https://app.notion.com/p/421b82ca31e581d68df7cc02d06ecd61) `POST` · `STOCK_OPERATE` 그리고 `RECORD_CORRECT`<br>[대여료](https://app.notion.com/p/432b82ca31e5818a9f6cd6d66f034675) `GET` · `COST_VIEW`<br>[대여료 넣기·고치기·비우기 (빌려준 경우)](https://app.notion.com/p/421b82ca31e58116b02be148a6c1decc) `PATCH` · `STOCK_OPERATE` 그리고 `COST_EDIT`<br>[부대비용 목록](https://app.notion.com/p/421b82ca31e5811d9e7fcded6a9792ac) `GET` · `COST_VIEW` | H1–H6, K2 | `COST_VIEW`는 대여면 대여료(귀속 기준 마지막 정산일·기한·직접 고름, 기한 없는 대여는 기한 기준을 못 고름, 정산 전이면 귀속월 없음)를 보고, `STOCK_OPERATE` 그리고 `COST_EDIT`이 취소되지 않은 대여에 넣고 고치고 비운다(넣은 것을 바꾸면 사유). 차입이면 이 대차에 연결한 부대비용(대여료 비용)과 합계를 본다(넣기는 S-36). 대여료는 대차 문서 응답에 없고 따로 부른다. 받기(`/receive`)·대여 출고(`/issue`)·임시 설치(`/temp-install`)는 따로 화면을 열어 기록하고 처리 묶음으로 간다. 받기는 차입의 남은 품목을 자사 창고(원물 반환은 고객사 현장도)로, 대여 출고는 승인된(또는 기준일 전) 대여를 그 업체의 대여처 위치로, 임시 설치는 원물 반환 차입으로 받은 재고(받은 것이 있을 때만)를 고객사 현장으로 옮긴다. 장비는 대여 출고면 자사, 임시 설치면 빌려준 업체 소유만 고른다. 대차 처리의 S-49는 대차 문서로 이어진다. 현물 차입은 "상환 배정하기"(S-51)·"상환 배정 보기"(S-50)로 간다. 기준일 전 대차는 `STOCK_ADJUST`에게 "초기 재고 넣기"(S-84)를 보인다. 정산(`/settle`)은 받거나 내보낸 것 중 정산하지 않은 수량이 있을 때 따로 화면을 열어 기록하고 대차 상세로 돌아간다. 방향·방식대로 품목마다 나가는 위치(대여는 그 업체 대여처)와 수량·장비를 넣고(차입 전환은 위치를 비우면 재고 없이 수량만), 대여 현물 회수·회수는 받을 자사 창고(검수 대기), 현물 회수는 새로 받는 시리얼, 전환은 그 업체의 확정 매입·매출 문서(이미 전환한 문서가 있으면 그 문서)와 같은 제품 품목을 고른다. ① 현물(상환·현물 회수)은 품목마다 동급 모델(상환은 보내는 제품, 현물 회수는 받는 제품)을 고를 수 있고, 고르면 승인자를 골라 정산 전체를 승인 요청한다(승인한 날 반영, 문서마다 대기 하나, 대기 수량은 정산할 수 있는 수량에서 뺌). 정산 기록은 처리 묶음·거래 문서로 이어지고, 동급 모델 정산은 승인 대기·반려로 남는다. 재고 없이 한 정산만 여기서 사유를 넣어 정산 취소하고, 재고가 움직인 정산은 S-49에서 묶음 전체를 취소한다. "이 대차의 처리 이력 보기"는 S-48을 출처 문서 조건(`?sourceId=`)으로 연다. 대여 출고·동급 모델 정산은 `APPROVE` 승인 후 반영, 기한 변경은 사후 확인 요청이 생긴다. 정산 방식 바꾸기(`/settlement-method`)는 정산 전인 진행 중 문서에서 `STOCK_OPERATE` 그리고 `RECORD_CORRECT`에게만 보이고 따로 화면을 연다. 새 방식과 사유를 넣는다. 차입 원물 반환을 현물·거래 전환으로 바꾸면 이 대차로 임시 설치된 장비(서버에서 읽어 제품·현장별로 채움)와 수량 제품의 현장·수량을 확정 매출 문서(대차 프로젝트)의 창고 경로 품목에 연결해 같은 요청에서 납품으로 바꾼다. 변경 이력에는 방식 이름으로 보인다. 확정 전: K2 가이드 확정 전 |

## 13. 정기 업무·처음 시작

| ID | 화면 | 하는 일 | 들어가는 권한 | 쓰는 API (권한) | 근거 | 알아둘 것 |
|---|---|---|---|---|---|---|
| S-80 | **실사 목록** | 실사를 찾고 새로 준비한다 | 모두 | [실사 목록](https://app.notion.com/p/421b82ca31e581f586e9e44a7609cc93) `GET` · 모두<br>[실사 준비 (만들기)](https://app.notion.com/p/421b82ca31e5814b9b87c12554bd950b) `POST` · `STOCK_OPERATE`<br>[재고 담당자 목록](https://app.notion.com/p/42fb82ca31e58133997bd439540f31bf) `GET` · 모두 | J1 | 범위는 줄마다 (창고·위치·전체) × (품목군·제품·전체), 기준일은 오늘 이후, 담당자는 `STOCK_OPERATE`가 있는 사람(처음엔 나). 만들면 S-81로 간다 |
| S-81 | **실사 상세** | 실사를 시작(잠금)하고 수량·시리얼을 넣어 제출하거나 취소한다 | 모두 | [실사 상세 (줄·시리얼 포함)](https://app.notion.com/p/421b82ca31e5811493d7feb02bbd04c8) `GET` · 모두<br>[실사 시작 (잠금)](https://app.notion.com/p/421b82ca31e581078c45f5d90f3ede5b) `POST` · `STOCK_OPERATE`<br>[실사 수량 입력](https://app.notion.com/p/421b82ca31e581efa51ae563863ec0b0) `PATCH` · `STOCK_OPERATE`<br>[실사 제출](https://app.notion.com/p/421b82ca31e581fe894edaeb07585868) `POST` · `STOCK_OPERATE`<br>[실사 취소](https://app.notion.com/p/421b82ca31e581069ab5f9804e03bd5d) `POST` · `STOCK_OPERATE`<br>[승인자 목록](https://app.notion.com/p/42cb82ca31e58154bd3ef3fb25c94a2a) `GET` · 모두 | J1 | 시작은 기준일 당일. 실사 중인 범위는 다른 처리가 막힌다(`RECORD_CORRECT`가 있으면 예외 처리, INV-48). 시리얼 아닌 품목은 표에서 수량을 넣어 한 번에 저장하고, 시리얼 품목은 수량과 시리얼(모자란 만큼 미확인)을 넣고 대조 결과를 펼쳐 본다. 세지 않은 품목이 있으면 낼 수 없다. 표에 저장하지 않은 수량이 있으면 제출 대화상자에서 먼저 저장하게 한다("저장하고 계속"). 차이가 있으면 승인자를 골라 내고 `APPROVE` 승인 후 실사 조정으로 반영. 대기함(S-90)의 실사 차이 요청은 여기로 온다 |
| S-82 | **월 마감** | 달 목록(최근 달부터, 페이지)에서 달을 골라 그 달의 마감 상태·이력·끝나지 않은 실사를 보고(S-82-detail `/admin/closing/:period`) 마감·해제하고, 마감 전 정합성 점검을 돌린다 | 모두 | [월 마감 목록](https://app.notion.com/p/421b82ca31e581aaa06bfc1f65a8d51b) `GET` · 모두<br>[월 마감 조회](https://app.notion.com/p/436b82ca31e5811c82adccf28289e999) `GET` · 모두<br>[월 마감 하기](https://app.notion.com/p/421b82ca31e581c5b5a4e40838092c76) `POST` · `CLOSING`<br>[월 마감 해제](https://app.notion.com/p/421b82ca31e58188bea5cb6acbc03fb3) `POST` · `CLOSING`<br>[정합성 점검 지금 실행](https://app.notion.com/p/421b82ca31e581ac8236c41f39c1754e) `POST` · `AUDIT_VIEW` | J2, N4, I3 | 마감·해제는 `CLOSING`, 점검 실행은 `AUDIT_VIEW` |
| S-83 | **재고 조정** | 마감된 달의 오류를 이번 달 조정으로 바로잡는다 | `STOCK_ADJUST` | [재고 조정 (이번 달 조정)](https://app.notion.com/p/421b82ca31e581bb999cf3743045cb49) `POST` · `STOCK_ADJUST` | I3 | 처리 상세(S-49)에서 마감된 달의 확정된 처리를 원래 처리로 정해 연다(`/stock/transactions/{id}/adjustment`). 원래 처리의 줄로 채우고 고칠 행에만 늘리거나 줄일 수량을 넣는다. 다른 위치·제품은 행을 더한다 |
| S-84 | **초기 재고 넣기** | 기준일을 정하고, 기준일 현재 재고를 초기 재고로 한 번 넣는다 | `STOCK_ADJUST` | [기준일 조회](https://app.notion.com/p/42bb82ca31e581aebe9fef102d8f731f) `GET` · 모두<br>[기준일 정하기](https://app.notion.com/p/42bb82ca31e581e0b6a0f6aa02e6b0f2) `PATCH` · `STOCK_ADJUST`<br>[초기 재고 넣기](https://app.notion.com/p/421b82ca31e58137aedee31705e33b4b) `POST` · `STOCK_ADJUST` | N2 | 기준일은 보통 달의 마지막 날로 정한다고 안내한다. S-72에서 기준일 전 대차로 열면(`?loanId=`) 그 문서의 품목으로 넣고 차입은 그 업체 소유, 대여는 그 업체 대여처 위치로 넣는다(INV-60). 이렇게 넣은 초기 재고는 정정하지 않고 취소한 뒤 다시 넣는다. 초기 재고를 넣으면 기준일은 잠긴다. 위에 최근 넣은 초기 재고 20줄(넣은 시각 순, 취소된 줄은 표시)과 처리 이력으로 가는 길을 보인다. 줄마다 그 제품·위치의 초기 재고를 찾아, 같은 상태·소유로 이미 넣었으면(취소된 것 빼고) 수량이 더해진다고 경고한다. 찾지 못하면 줄과 확인 창에 알리고 다시 확인하게 한다(넣기는 막지 않는다). 넣기 전에 줄 수·수량 합계·미확인 장비를 확인받고, 넣은 뒤에는 이어서 넣을 수 있게 화면에 남는다. `COST_VIEW`에게 "초기 단가"(S-84-cost)를 보인다 |
| S-84-cost | **초기 단가** | 초기 재고 줄마다 평가 단가를 보고 넣고 고치고 비운다 | `COST_VIEW` | [초기 재고 단가 목록](https://app.notion.com/p/432b82ca31e581a29086d29816e818a3) `GET` · `COST_VIEW`<br>[초기 재고 단가 넣기·고치기·비우기](https://app.notion.com/p/421b82ca31e581dab6fdc95927b5a3f7) `PATCH` · `STOCK_ADJUST` 그리고 `COST_EDIT` | N3 | `/admin/opening/costs`. Item Code·제품명·시리얼과 "단가 없는 줄만"으로 찾는다. 줄마다 처리 번호(S-49)·제품·위치·상태·시리얼·수량·단가·통화·원화 단가·금액·평가 근거·귀속월. 넣기·고치기·비우기는 `STOCK_ADJUST` 그리고 `COST_EDIT`(INV-74), 넣은 값을 고치거나 비우면 사유를 받는다. 귀속월이 마감된 단가는 버튼 없음. 처음 넣는 단가의 귀속월이 마감된 달이면 저장하자마자 잠긴다고 알리고 확인을 받는다. 마감됐는지 못 읽으면 다시 확인할 때까지 저장하지 않는다(S-34 단가도 같다. 마지막 처리일 기준이면 그 품목의 마지막 처리일로 본다) |
| S-85 | **기준일 전 납품 장비 등록** | 보증이 남은 예전 납품 장비를 재고 없이 납품 완료로 등록한다 | `STOCK_ADJUST` | [기준일 전 납품 장비 등록](https://app.notion.com/p/421b82ca31e581149965e7f715074ffc) `POST` · `STOCK_ADJUST` | N5 |  |

## 14. 금액

| ID | 화면 | 하는 일 | 들어가는 권한 | 쓰는 API (권한) | 근거 | 알아둘 것 |
|---|---|---|---|---|---|---|
| S-86 | **창고 재고 평가액** | 창고 재고의 금액을 본다 | `COST_VIEW` | [창고 재고 평가액](https://app.notion.com/p/421b82ca31e5817eae09ffe8cafebdc3) `GET` · `COST_VIEW` | K3 | 재고 허브 "금액" 탭(`/stock/valuation`). 기준일(오늘까지)·Item Code·제품명·품목군·창고로 찾는다. 위에 평가액 합계(모든 페이지), 단가 모르는 수량이 있으면 평가액에 넣지 않았다고 알린다. 제품마다 Item Code·제품명·품목군·수량·이동평균 단가·평가액·단가 모르는 수량. 창고 전체는 대여처·수리처에 있는 자사 재고를 포함하고 빌려 온 재고는 뺀다. 계산은 재고 원장 처리 규칙 14절 |
| S-87 | **금액 변경 이력** | 단가·부대비용·대여료를 누가 언제 바꿨는지 본다 | `COST_VIEW` | [금액 변경 이력](https://app.notion.com/p/421b82ca31e5815b90d9e1b65e6043f4) `GET` · `COST_VIEW` | K1, O4 | 관리 허브 탭(`/admin/cost-changes`). 대상 종류(품목 단가·부대비용·대여료·초기 재고 단가)·바꾼 날로 찾고 최근 것부터 바꾼 때·대상·항목·전·후·사유·바꾼 사람을 본다. 대상은 거래 문서·프로젝트·대차·처리로 링크. S-31(`?projectId=`)·S-34(`?tradeDocumentId=`)·S-72(`?targetId=`)에서 그것만 연다. 금액은 `COST_VIEW`만 보므로 S-94에 섞지 않는다(INV-83) |

## 15. 관리·운영

| ID | 화면 | 하는 일 | 들어가는 권한 | 쓰는 API (권한) | 근거 | 알아둘 것 |
|---|---|---|---|---|---|---|
| S-90 | **승인·확인 대기함** | 승인·확인할 일을 모아 보고 승인·반려·확인한다 | 모두 | [승인·확인 대기함 목록](https://app.notion.com/p/421b82ca31e5810b8eb9d82dee799cdf) `GET` · 모두 (`APPROVE`면 전부)<br>[승인·확인 요청 상세](https://app.notion.com/p/421b82ca31e58194a3dad8e4a0f4d7be) `GET` · 모두 (`APPROVE`면 전부)<br>[승인](https://app.notion.com/p/421b82ca31e5813eb0ccf31711b71e1c) `POST` · `APPROVE`<br>[반려](https://app.notion.com/p/421b82ca31e58105a0b7e4b47ba15c4c) `POST` · `APPROVE`<br>[확인 (사후 확인)](https://app.notion.com/p/421b82ca31e581b0be96ca4aaaf1ba67) `POST` · `APPROVE` | O1, UI-07 | 자기가 낸 요청만 보이고 `APPROVE`가 있으면 전부 보인다. `APPROVE`가 있으면 "나에게 온 요청만" 필터(나를 승인자로 고른 것)를 쓸 수 있다. 승인·반려·확인은 `APPROVE`. 반려하면 요청자에게 알림. 대상은 그 상세 화면(S-49·S-46)에서 본다. 확정 전: O1 가이드 확정 전, UI-07 협의 필요 |
| S-91 | **사용자 관리** | 계정을 만들고 역할·사용 여부를 바꾸고, 비밀번호를 초기화하고 지운다 | `USER_MANAGE` | [사용자 목록](https://app.notion.com/p/421b82ca31e5814f9187cbe31feb571b) `GET` · `USER_MANAGE`<br>[사용자 상세](https://app.notion.com/p/421b82ca31e5818a92e4d674f278dcda) `GET` · `USER_MANAGE`<br>[역할 목록](https://app.notion.com/p/421b82ca31e581eda913d6ec29659923) `GET` · 모두<br>[계정 만들기](https://app.notion.com/p/421b82ca31e5810f9f5ce2173c86476a) `POST` · `USER_MANAGE`<br>[계정 수정 (역할·사용 여부 포함)](https://app.notion.com/p/421b82ca31e5810db1ebd8793e79eb2c) `PATCH` · `USER_MANAGE`<br>[계정 삭제](https://app.notion.com/p/421b82ca31e581daba0fd798a319516a) `DELETE` · `USER_MANAGE`<br>[비밀번호 초기화](https://app.notion.com/p/421b82ca31e58186aca5c2a5534654a2) `POST` · `USER_MANAGE` | O2 | 자기 역할·사용 여부 변경, 자기 삭제, 마지막 관리자 역할 계정 삭제는 막는다(권한 매트릭스 1.6 R2). 계정의 역할을 바꾸면 그 계정의 세션이 끊긴다(R5). 역할 자체는 S-97에서 관리한다. 확정 전: O2 가이드 확정 전 |
| S-92 | **품목군 관리** | 품목군을 추가하고 이름·순서·사용 여부를 바꾸고 지운다 | `MASTER_MANAGE` | [품목군 목록](https://app.notion.com/p/421b82ca31e58171a1d3f727dbee00d7) `GET` · 모두<br>[품목군 추가](https://app.notion.com/p/421b82ca31e581f4a07ef2a60c9103cf) `POST` · `MASTER_MANAGE`<br>[품목군 수정 (이름·순서·사용 여부)](https://app.notion.com/p/421b82ca31e581338cefd75249c8cf47) `PATCH` · `MASTER_MANAGE`<br>[품목군 삭제](https://app.notion.com/p/421b82ca31e5812297c1cc28b322b7c6) `DELETE` · `MASTER_MANAGE` | O3 | 코드·이름 검색, 상태 필터, 페이지(기본 표시 순서). 품목군을 고르는 칸(S-20·S-21·S-22·S-40·S-80·S-86)은 코드·이름으로 서버에서 찾는다 |
| S-93 | **통화 관리** | 통화를 추가하고 켜고 끈다 | `MASTER_MANAGE` | [통화 목록](https://app.notion.com/p/421b82ca31e581319c6af94efb6c80a4) `GET` · 모두<br>[통화 추가](https://app.notion.com/p/421b82ca31e5814eac28c515d8557d38) `POST` · `MASTER_MANAGE`<br>[통화 수정 (이름·켜기·끄기)](https://app.notion.com/p/421b82ca31e5812b862fdce833d06dcc) `PATCH` · `MASTER_MANAGE` | O3, K4 | 지금은 원화만 쓴다. 외화를 켜면 거래 문서에 통화·환율 칸이 보인다(K4) |
| S-94 | **변경 이력** | 거래 문서·대차·배정·장비·보증·제품·마감을 누가 언제 바꿨는지 찾는다 | `AUDIT_VIEW` | [변경 이력 조회 (통합)](https://app.notion.com/p/421b82ca31e581b5b05ffd2fa61314b6) `GET` · `AUDIT_VIEW` | O4 | 관리 허브 탭(`/admin/changes`). 대상 종류(여러 개)·검색어(문서·대차 번호, 제품, 시리얼, 달)·바꾼 날로 찾고, 최근 것부터 바꾼 때·대상·항목·전·후·사유·바꾼 사람을 본다. 거래 문서·대차·제품·장비·보증 대상은 그 화면으로 링크. S-34 "변경 이력"(`AUDIT_VIEW`)은 그 문서만(`?targetId=`) 연다. 재고 처리는 S-48, 금액 변경은 S-87에서 본다 |
| S-95 | **정합성 점검** | 매일 점검 결과를 보고 지금 다시 돌린다 | `AUDIT_VIEW` | [정합성 점검 결과 목록](https://app.notion.com/p/421b82ca31e58192ad6edb7066e78e0f) `GET` · `AUDIT_VIEW`<br>[정합성 점검 지금 실행](https://app.notion.com/p/421b82ca31e581ac8236c41f39c1754e) `POST` · `AUDIT_VIEW` | O5 |  |
| S-96 | **삭제된 문서** | 지운 거래 문서·대차 문서를 보고 되살린다 | 모두 | [거래 문서 목록](https://app.notion.com/p/421b82ca31e5813c92fcfe3d74a402eb) `GET` · 모두 (`deleted=true`)<br>[거래 문서 상세 (품목·잔량 포함)](https://app.notion.com/p/421b82ca31e581558cb4ccff6c6c7315) `GET` · 모두<br>[거래 문서 복구](https://app.notion.com/p/421b82ca31e5814fadabcce614fe47a0) `POST` · `DOCUMENT_MANAGE`<br>[대차 문서 목록 (기한 지난 목록 포함)](https://app.notion.com/p/421b82ca31e58186b438e10754c19349) `GET` · 모두 (`deleted=true`)<br>[대차 문서 상세 (정산·변경 이력 포함)](https://app.notion.com/p/421b82ca31e5810f92dff346ed5689b9) `GET` · 모두<br>[대차 문서 복구](https://app.notion.com/p/42ab82ca31e581c5b7a0f642dc7ecc57) `POST` · `STOCK_OPERATE` | B9, UI-01 | 거래 문서·대차 문서를 탭으로 나눈다. 되살릴 수 있는 것은 입력이 많은 거래 문서·대차 문서다. 기준 정보·첨부·부대비용은 지우면 되돌리지 않는다. 문서는 지운 거래처·제품을 가리킨 채 되살아나고, 문서번호는 삭제된 문서와도 겹치지 않아 번호 때문에 막히지 않는다 |
| S-97 | **역할 관리** | 역할(권한 묶음)을 만들고 이름·설명·권한을 고치고 지운다 | `USER_MANAGE` | [역할 목록](https://app.notion.com/p/421b82ca31e581eda913d6ec29659923) `GET` · 모두<br>[권한 목록](https://app.notion.com/p/424b82ca31e581efa2ebf99c147804ff) `GET` · 모두<br>[역할 만들기](https://app.notion.com/p/424b82ca31e581f4b5aaea20e692c8bd) `POST` · `USER_MANAGE`<br>[역할 수정 (이름·설명·권한)](https://app.notion.com/p/424b82ca31e581d1a006d990ed15cd08) `PATCH` · `USER_MANAGE`<br>[역할 삭제](https://app.notion.com/p/424b82ca31e581f3ab81d321880c2f41) `DELETE` · `USER_MANAGE` | O2, 권한 매트릭스 1.5·1.6 | 관리자 역할(ADMIN)은 고치거나 지울 수 없다(R1, ROLE_LOCKED). `COST_EDIT`을 고르면 `COST_VIEW`도 골라야 한다(R3). 그 역할인 계정이 있으면 지울 수 없다(R4). 권한을 바꾸면 다음 요청부터 적용된다(R5) |

## 16. 화면이 없는 가이드와 확인할 것

| 항목 | 내용 |
|---|---|
| 가이드 I2 지난 날짜로 입력 | 따로 화면이 없다. 업무 날짜를 넣는 모든 화면의 공통 규칙이다(2절). |
| 가이드 O6 백업·복구·내보내기 | 운영 담당이 서버에서 하는 일이라 화면이 없다. 엑셀 내보내기를 화면에 둘지는 미정이다(협의 이슈). |
| 가이드 N1 처음 등록 순서 | 순서 안내다. 쓰는 화면은 S-20–S-27(기준 정보) → S-84(초기 재고) → S-33(진행 중인 거래 문서) → S-85다. |

점검(2026-12-10): API 목록의 170개가 모두 한 화면 이상에 들어 있다. API를 새로 만들거나 화면을 나누고 합치면 이 표를 함께 고친다.

## 17. API별로 쓰는 화면

API 목록 순서다. API를 바꾸면 여기서 영향받는 화면을 찾는다. "없음"은 화면이 목록 응답으로 충분해 부르지 않는 API다(위치·역할 상세). 다른 시스템 연동·한 건 다시 읽기용으로 남긴다.

| 모듈 | API | 메서드·경로 | 권한 | 쓰는 화면 |
|---|---|---|---|---|
| cost | [통화 목록](https://app.notion.com/p/421b82ca31e581319c6af94efb6c80a4) | `GET` `/api/v1/cost/currency` | 모두 | S-93 |
| cost | [통화 추가](https://app.notion.com/p/421b82ca31e5814eac28c515d8557d38) | `POST` `/api/v1/cost/currency` | `MASTER_MANAGE` | S-93 |
| cost | [통화 수정 (이름·켜기·끄기)](https://app.notion.com/p/421b82ca31e5812b862fdce833d06dcc) | `PATCH` `/api/v1/cost/currency/{code}` | `MASTER_MANAGE` | S-93 |
| partner | [거래처 목록](https://app.notion.com/p/421b82ca31e581d0b0cfed044585962f) | `GET` `/api/v1/partner` | 모두 | S-26 |
| partner | [거래처 등록 (구분·담당자 함께)](https://app.notion.com/p/421b82ca31e58116be08e12aea345309) | `POST` `/api/v1/partner` | `PARTNER_MANAGE` | S-27 |
| partner | [담당자 수정](https://app.notion.com/p/421b82ca31e581e0806ee08cc34e90de) | `PATCH` `/api/v1/partner/contact/{id}` | `PARTNER_MANAGE` | S-27 |
| partner | [담당자 삭제](https://app.notion.com/p/421b82ca31e581dea469f667a470429d) | `DELETE` `/api/v1/partner/contact/{id}` | `PARTNER_MANAGE` | S-27 |
| partner | [거래처 상세 (담당자 포함)](https://app.notion.com/p/421b82ca31e58197abe2dea4b504587d) | `GET` `/api/v1/partner/{id}` | 모두 | S-27 |
| partner | [거래처 수정 (구분 포함)](https://app.notion.com/p/421b82ca31e5811c98c8cd5c79a489f0) | `PATCH` `/api/v1/partner/{id}` | `PARTNER_MANAGE` | S-27 |
| partner | [거래처 삭제](https://app.notion.com/p/421b82ca31e5818aa05aeef51dcbb480) | `DELETE` `/api/v1/partner/{id}` | `PARTNER_MANAGE` | S-27 |
| partner | [담당자 추가](https://app.notion.com/p/421b82ca31e58172a4fcfed371073aef) | `POST` `/api/v1/partner/{id}/contact` | `PARTNER_MANAGE` | S-27 |
| product | [제품 목록](https://app.notion.com/p/421b82ca31e5815281c6ea56861a7f22) | `GET` `/api/v1/product` | 모두 | S-20 |
| product | [제품 등록](https://app.notion.com/p/421b82ca31e581bfb5b5ca6688e79ff0) | `POST` `/api/v1/product` | `PRODUCT_MANAGE` | S-21 |
| product | [품목군 목록](https://app.notion.com/p/421b82ca31e58171a1d3f727dbee00d7) | `GET` `/api/v1/product/category` | 모두 | S-20, S-21, S-22, S-40, S-80, S-86, S-92 |
| product | [품목군 조회](https://app.notion.com/p/436b82ca31e58169ab6af54c63a27a3b) | `GET` `/api/v1/product/category/{id}` | 모두 | S-20, S-21, S-22, S-40, S-80, S-86 |
| product | [품목군 추가](https://app.notion.com/p/421b82ca31e581f4a07ef2a60c9103cf) | `POST` `/api/v1/product/category` | `MASTER_MANAGE` | S-92 |
| product | [품목군 수정 (이름·순서·사용 여부)](https://app.notion.com/p/421b82ca31e581338cefd75249c8cf47) | `PATCH` `/api/v1/product/category/{id}` | `MASTER_MANAGE` | S-92 |
| product | [품목군 삭제](https://app.notion.com/p/421b82ca31e5812297c1cc28b322b7c6) | `DELETE` `/api/v1/product/category/{id}` | `MASTER_MANAGE` | S-92 |
| product | [제품 상세](https://app.notion.com/p/421b82ca31e58117ac44fab5619de40e) | `GET` `/api/v1/product/{id}` | 모두 | S-22 |
| product | [제품 수정](https://app.notion.com/p/421b82ca31e581539055ff7c030b7cd4) | `PATCH` `/api/v1/product/{id}` | `PRODUCT_MANAGE` | S-22 |
| product | [제품 삭제](https://app.notion.com/p/421b82ca31e5819ca427df70027d6b01) | `DELETE` `/api/v1/product/{id}` | `PRODUCT_MANAGE` | S-22 |
| product | [제품 다시 사용](https://app.notion.com/p/421b82ca31e58175aa28c80640d9f1a7) | `POST` `/api/v1/product/{id}/activate` | `MASTER_MANAGE` | S-22 |
| product | [제품 변경 이력](https://app.notion.com/p/421b82ca31e581a083e1f7da9d5c95b2) | `GET` `/api/v1/product/{id}/change` | `AUDIT_VIEW` | S-22 |
| product | [제품 사용 중지](https://app.notion.com/p/421b82ca31e5811298b9cae9e543895b) | `POST` `/api/v1/product/{id}/deactivate` | `MASTER_MANAGE` | S-22 |
| user | [사용자 목록](https://app.notion.com/p/421b82ca31e5814f9187cbe31feb571b) | `GET` `/api/v1/user` | `USER_MANAGE` | S-91 |
| user | [계정 만들기](https://app.notion.com/p/421b82ca31e5810f9f5ce2173c86476a) | `POST` `/api/v1/user` | `USER_MANAGE` | S-91 |
| user | [내 정보](https://app.notion.com/p/421b82ca31e581f5a9dde4ac17f79776) | `GET` `/api/v1/user/me` | 모두 | S-01 |
| user | [본인 비밀번호 변경](https://app.notion.com/p/421b82ca31e581c4987cdfe99e58da44) | `POST` `/api/v1/user/me/password` | 모두 | S-02 |
| user | [회원 탈퇴](https://app.notion.com/p/42ab82ca31e5817e9201ca695c10d0e6) | `DELETE` `/api/v1/user/me` | 모두 | S-02 |
| user | [역할 목록](https://app.notion.com/p/421b82ca31e581eda913d6ec29659923) | `GET` `/api/v1/user/role` | 모두 | S-91, S-97 |
| user | [권한 목록](https://app.notion.com/p/424b82ca31e581efa2ebf99c147804ff) | `GET` `/api/v1/user/permission` | 모두 | S-97 |
| user | [역할 만들기](https://app.notion.com/p/424b82ca31e581f4b5aaea20e692c8bd) | `POST` `/api/v1/user/role` | `USER_MANAGE` | S-97 |
| user | [역할 상세](https://app.notion.com/p/424b82ca31e581c9aceccbaddb5357cb) | `GET` `/api/v1/user/role/{id}` | 모두 | 없음 |
| user | [역할 수정 (이름·설명·권한)](https://app.notion.com/p/424b82ca31e581d1a006d990ed15cd08) | `PATCH` `/api/v1/user/role/{id}` | `USER_MANAGE` | S-97 |
| user | [역할 삭제](https://app.notion.com/p/424b82ca31e581f3ab81d321880c2f41) | `DELETE` `/api/v1/user/role/{id}` | `USER_MANAGE` | S-97 |
| user | [사용자 상세](https://app.notion.com/p/421b82ca31e5818a92e4d674f278dcda) | `GET` `/api/v1/user/{id}` | `USER_MANAGE` | S-91 |
| user | [계정 수정 (역할·사용 여부 포함)](https://app.notion.com/p/421b82ca31e5810db1ebd8793e79eb2c) | `PATCH` `/api/v1/user/{id}` | `USER_MANAGE` | S-91 |
| user | [계정 삭제](https://app.notion.com/p/421b82ca31e581daba0fd798a319516a) | `DELETE` `/api/v1/user/{id}` | `USER_MANAGE` | S-91 |
| user | [비밀번호 초기화](https://app.notion.com/p/421b82ca31e58186aca5c2a5534654a2) | `POST` `/api/v1/user/{id}/password-reset` | `USER_MANAGE` | S-91 |
| user | [로그인·로그아웃](https://app.notion.com/p/421b82ca31e5811c9b4bf2988866f304) | `POST` `/api/v1/user/login, /api/v1/user/logout` | 모두 | S-01 |
| warehouse | [창고 목록](https://app.notion.com/p/421b82ca31e581a8bbfbc7e2d036084d) | `GET` `/api/v1/warehouse` | 모두 | S-25 |
| warehouse | [창고 등록](https://app.notion.com/p/421b82ca31e5819185c8f27f835b468c) | `POST` `/api/v1/warehouse` | `MASTER_MANAGE` | S-25 |
| warehouse | [위치 목록](https://app.notion.com/p/421b82ca31e5815391f9e090560c08c7) | `GET` `/api/v1/warehouse/location` | 모두 | S-25 |
| warehouse | [위치 등록](https://app.notion.com/p/421b82ca31e5813d8937fc4d149a2c4e) | `POST` `/api/v1/warehouse/location` | `MASTER_MANAGE` | S-25 |
| warehouse | [위치 상세](https://app.notion.com/p/421b82ca31e581118220e918d73f0271) | `GET` `/api/v1/warehouse/location/{id}` | 모두 | 없음 |
| warehouse | [위치 수정](https://app.notion.com/p/421b82ca31e581feba10c61fda87f526) | `PATCH` `/api/v1/warehouse/location/{id}` | `MASTER_MANAGE` | S-25 |
| warehouse | [위치 삭제](https://app.notion.com/p/421b82ca31e581749572c392075524d7) | `DELETE` `/api/v1/warehouse/location/{id}` | `MASTER_MANAGE` | S-25 |
| warehouse | [창고 상세](https://app.notion.com/p/421b82ca31e5818b8b34ead618857a12) | `GET` `/api/v1/warehouse/{id}` | 모두 | S-25 |
| warehouse | [창고 수정](https://app.notion.com/p/421b82ca31e5811ba5f6daab90fe27c8) | `PATCH` `/api/v1/warehouse/{id}` | `MASTER_MANAGE` | S-25 |
| warehouse | [창고 삭제](https://app.notion.com/p/421b82ca31e581c494f0cdc060de62d0) | `DELETE` `/api/v1/warehouse/{id}` | `MASTER_MANAGE` | S-25 |
| admin | [정합성 점검 결과 목록](https://app.notion.com/p/421b82ca31e58192ad6edb7066e78e0f) | `GET` `/api/v1/admin/integrity-check` | `AUDIT_VIEW` | S-10, S-95 |
| admin | [정합성 점검 지금 실행](https://app.notion.com/p/421b82ca31e581ac8236c41f39c1754e) | `POST` `/api/v1/admin/integrity-check/run` | `AUDIT_VIEW` | S-82, S-95 |
| admin | [내 알림 목록](https://app.notion.com/p/421b82ca31e581c3ac9cfeb7dac53cc4) | `GET` `/api/v1/admin/notification` | 모두 | S-03 |
| admin | [알림 읽음 표시](https://app.notion.com/p/421b82ca31e581298181f48b93204922) | `POST` `/api/v1/admin/notification/read` | 모두 | S-03 |
| admin | [승인·확인 대기함 목록](https://app.notion.com/p/421b82ca31e5810b8eb9d82dee799cdf) | `GET` `/api/v1/admin/review` | 모두 (`APPROVE`면 전부) | S-10, S-90 |
| admin | [승인·확인 요청 상세](https://app.notion.com/p/421b82ca31e58194a3dad8e4a0f4d7be) | `GET` `/api/v1/admin/review/{id}` | 모두 (`APPROVE`면 전부) | S-90 |
| admin | [승인](https://app.notion.com/p/421b82ca31e5813eb0ccf31711b71e1c) | `POST` `/api/v1/admin/review/{id}/approve` | `APPROVE` | S-90 |
| admin | [확인 (사후 확인)](https://app.notion.com/p/421b82ca31e581b0be96ca4aaaf1ba67) | `POST` `/api/v1/admin/review/{id}/confirm` | `APPROVE` | S-90 |
| admin | [반려](https://app.notion.com/p/421b82ca31e58105a0b7e4b47ba15c4c) | `POST` `/api/v1/admin/review/{id}/reject` | `APPROVE` | S-90 |
| delivery | [창고 출고](https://app.notion.com/p/421b82ca31e58111ac4be64270d6c240) | `POST` `/api/v1/delivery/issue` | `STOCK_OPERATE` | S-60, S-63 |
| delivery | [창고 출고 정정](https://app.notion.com/p/42cb82ca31e5813abb85c6c060df4e41) | `POST` `/api/v1/delivery/issue/{transactionId}/correction` | `STOCK_OPERATE` | S-49 |
| delivery | [발주 입고 (시리얼·부분 입고 포함)](https://app.notion.com/p/421b82ca31e5812e8d9ed05f9dae4448) | `POST` `/api/v1/delivery/receipt` | `STOCK_OPERATE` | S-41 |
| delivery | [발주 입고 정정](https://app.notion.com/p/42cb82ca31e58183b2feecdd4bccc417) | `POST` `/api/v1/delivery/receipt/{transactionId}/correction` | `STOCK_OPERATE` | S-49 |
| equipment | [장비 목록 (시리얼 찾기)](https://app.notion.com/p/421b82ca31e58190abdbf1112f5b48df) | `GET` `/api/v1/equipment` | 모두 | S-45 |
| equipment | [기준일 전 납품 장비 등록](https://app.notion.com/p/421b82ca31e581149965e7f715074ffc) | `POST` `/api/v1/equipment/pre-cutover-delivery` | `STOCK_ADJUST` | S-85 |
| equipment | [장비 상세 (이력 포함)](https://app.notion.com/p/421b82ca31e5811bb99ce89ed8cf52fa) | `GET` `/api/v1/equipment/{id}` | 모두 | S-46 |
| equipment | [장비 시리얼·메모 수정](https://app.notion.com/p/421b82ca31e581a8a69af8cfea884055) | `PATCH` `/api/v1/equipment/{id}` | `STOCK_OPERATE` | S-46 |
| inventory | [재고 조정 (이번 달 조정)](https://app.notion.com/p/421b82ca31e581bb999cf3743045cb49) | `POST` `/api/v1/inventory/adjustment` | `STOCK_ADJUST` | S-83 |
| inventory | [검수 판정](https://app.notion.com/p/421b82ca31e581d1a8e4f44cb6f2ff12) | `POST` `/api/v1/inventory/inspection-result` | `STOCK_OPERATE` | S-44 |
| inventory | [검수 판정 정정](https://app.notion.com/p/42cb82ca31e581dfa515fc94b6b5a6f3) | `POST` `/api/v1/inventory/inspection-result/{transactionId}/correction` | `STOCK_OPERATE` | S-49 |
| inventory | [기준일 조회](https://app.notion.com/p/42bb82ca31e581aebe9fef102d8f731f) | `GET` `/api/v1/inventory/cutover` | 모두 | S-84 |
| inventory | [기준일 정하기](https://app.notion.com/p/42bb82ca31e581e0b6a0f6aa02e6b0f2) | `PATCH` `/api/v1/inventory/cutover` | `STOCK_ADJUST` | S-84 |
| inventory | [초기 재고 넣기](https://app.notion.com/p/421b82ca31e58137aedee31705e33b4b) | `POST` `/api/v1/inventory/opening` | `STOCK_ADJUST` | S-84 |
| inventory | [초기 재고 정정](https://app.notion.com/p/42cb82ca31e58139b709c41c9cf2b6ea) | `POST` `/api/v1/inventory/opening/{transactionId}/correction` | `STOCK_ADJUST` | S-49 |
| inventory | [월 마감 목록](https://app.notion.com/p/421b82ca31e581aaa06bfc1f65a8d51b) | `GET` `/api/v1/inventory/period-closing` | 모두 | S-82 |
| inventory | [월 마감 조회](https://app.notion.com/p/436b82ca31e5811c82adccf28289e999) | `GET` `/api/v1/inventory/period-closing/{period}` | 모두 | S-82, S-49, S-83 |
| inventory | [월 마감 하기](https://app.notion.com/p/421b82ca31e581c5b5a4e40838092c76) | `POST` `/api/v1/inventory/period-closing/{period}/close` | `CLOSING` | S-82 |
| inventory | [월 마감 해제](https://app.notion.com/p/421b82ca31e58188bea5cb6acbc03fb3) | `POST` `/api/v1/inventory/period-closing/{period}/reopen` | `CLOSING` | S-82 |
| inventory | [재고 목록](https://app.notion.com/p/421b82ca31e581139e11d95d3ff22c03) | `GET` `/api/v1/inventory/stock` | 모두 | S-10, S-40, S-44 |
| inventory | [실사 목록](https://app.notion.com/p/421b82ca31e581f586e9e44a7609cc93) | `GET` `/api/v1/inventory/stock-count` | 모두 | S-10, S-80 |
| inventory | [실사 준비 (만들기)](https://app.notion.com/p/421b82ca31e5814b9b87c12554bd950b) | `POST` `/api/v1/inventory/stock-count` | `STOCK_OPERATE` | S-80 |
| inventory | [실사 상세 (줄·시리얼 포함)](https://app.notion.com/p/421b82ca31e5811493d7feb02bbd04c8) | `GET` `/api/v1/inventory/stock-count/{id}` | 모두 | S-81 |
| inventory | [실사 취소](https://app.notion.com/p/421b82ca31e581069ab5f9804e03bd5d) | `POST` `/api/v1/inventory/stock-count/{id}/cancel` | `STOCK_OPERATE` | S-81 |
| inventory | [실사 수량 입력](https://app.notion.com/p/421b82ca31e581efa51ae563863ec0b0) | `PATCH` `/api/v1/inventory/stock-count/{id}/line` | `STOCK_OPERATE` | S-81 |
| inventory | [실사 시작 (잠금)](https://app.notion.com/p/421b82ca31e581078c45f5d90f3ede5b) | `POST` `/api/v1/inventory/stock-count/{id}/start` | `STOCK_OPERATE` | S-81 |
| inventory | [실사 제출](https://app.notion.com/p/421b82ca31e581fe894edaeb07585868) | `POST` `/api/v1/inventory/stock-count/{id}/submit` | `STOCK_OPERATE` | S-81 |
| inventory | [처리 묶음 목록 (처리 이력)](https://app.notion.com/p/421b82ca31e5814bbb63dd560a67dd26) | `GET` `/api/v1/inventory/stock-transaction` | 모두 | S-48 |
| inventory | [처리 줄 목록 (품목별 처리 이력)](https://app.notion.com/p/42bb82ca31e581aab45eeefb0cf4afa2) | `GET` `/api/v1/inventory/stock-transaction/line` | 모두 | S-48 |
| inventory | [처리 묶음 상세 (줄 포함)](https://app.notion.com/p/421b82ca31e581659081f3d08b8d1eda) | `GET` `/api/v1/inventory/stock-transaction/{id}` | 모두 | S-49 |
| inventory | [처리 취소](https://app.notion.com/p/421b82ca31e581ccb512dd0c88ef126c) | `POST` `/api/v1/inventory/stock-transaction/{id}/reversal` | `STOCK_OPERATE` | S-49 |
| inventory | [위치 옮기기](https://app.notion.com/p/421b82ca31e5810a8305df31610eabf9) | `POST` `/api/v1/inventory/transfer` | `STOCK_OPERATE` | S-43 |
| inventory | [위치 옮기기 정정](https://app.notion.com/p/421b82ca31e581b1a129d48fd320779e) | `POST` `/api/v1/inventory/transfer/{transactionId}/correction` | `STOCK_OPERATE` | S-49 |
| inventory | [발주 없이 입고 (비정상 입고)](https://app.notion.com/p/421b82ca31e581108c75fb33ccf50fba) | `POST` `/api/v1/inventory/unplanned-receipt` | `STOCK_OPERATE` | S-42 |
| project | [프로젝트 목록](https://app.notion.com/p/421b82ca31e58173b92dec331201910a) | `GET` `/api/v1/project` | 모두 | S-27, S-30 |
| project | [프로젝트 만들기](https://app.notion.com/p/421b82ca31e58101af6ef5116ba4774b) | `POST` `/api/v1/project` | `DOCUMENT_MANAGE` | S-30 |
| project | [거래 문서 목록](https://app.notion.com/p/421b82ca31e5813c92fcfe3d74a402eb) | `GET` `/api/v1/project/trade-document` | 모두 | S-10, S-27, S-31, S-32, S-41, S-60, S-96 |
| project | [거래 문서 등록 (품목 포함)](https://app.notion.com/p/421b82ca31e5810e8e00fe3a695be147) | `POST` `/api/v1/project/trade-document` | `DOCUMENT_MANAGE` | S-33 |
| project | [거래 문서 상세 (품목·잔량 포함)](https://app.notion.com/p/421b82ca31e581558cb4ccff6c6c7315) | `GET` `/api/v1/project/trade-document/{id}` | 모두 | S-34, S-96 |
| project | [거래 문서 수정](https://app.notion.com/p/421b82ca31e5817f8dbde2189d324cb4) | `PATCH` `/api/v1/project/trade-document/{id}` | `DOCUMENT_MANAGE` | S-33 |
| project | [거래 문서 삭제](https://app.notion.com/p/421b82ca31e581568b52fbd2dca1b6a3) | `DELETE` `/api/v1/project/trade-document/{id}` | `DOCUMENT_MANAGE` | S-34 |
| project | [거래 문서 확정](https://app.notion.com/p/421b82ca31e5816d8ce4dd96de2462a8) | `POST` `/api/v1/project/trade-document/{id}/confirm` | `DOCUMENT_MANAGE` | S-34 |
| project | [프로젝트 상세](https://app.notion.com/p/421b82ca31e5818e891dca89ac6c50c6) | `GET` `/api/v1/project/{id}` | 모두 | S-31 |
| project | [프로젝트 수정 (이름·고객사·상태)](https://app.notion.com/p/421b82ca31e58165a80ff7cd0803bb4e) | `PATCH` `/api/v1/project/{id}` | `DOCUMENT_MANAGE` | S-31 |
| project | [프로젝트 삭제](https://app.notion.com/p/421b82ca31e58133810ecafeadf970e7) | `DELETE` `/api/v1/project/{id}` | `DOCUMENT_MANAGE` | S-31 |
| user | [승인자 목록](https://app.notion.com/p/42cb82ca31e58154bd3ef3fb25c94a2a) | `GET` `/api/v1/user/approver` | 모두 | S-42, S-46, S-81 |
| user | [재고 담당자 목록](https://app.notion.com/p/42fb82ca31e58133997bd439540f31bf) | `GET` `/api/v1/user/stock-operator` | 모두 | S-80 |
| admin | [변경 이력 조회 (통합)](https://app.notion.com/p/421b82ca31e581b5b05ffd2fa61314b6) | `GET` `/api/v1/admin/change-history` | `AUDIT_VIEW` | S-94 |
| allocation | [배정 목록 (프로젝트 배정 현황)](https://app.notion.com/p/421b82ca31e58158918ced8bf7e4d1a3) | `GET` `/api/v1/allocation` | 모두 | S-31, S-50 |
| allocation | [보유 재고 배정 (수량·장비)](https://app.notion.com/p/421b82ca31e581cebaa3e872d1df1c9f) | `POST` `/api/v1/allocation` | `STOCK_OPERATE` | S-51 |
| allocation | [배정 가능 수량 조회](https://app.notion.com/p/421b82ca31e58111bd30c173d0547661) | `GET` `/api/v1/allocation/available` | 모두 | S-51 |
| allocation | [배정할 수 있는 장비 목록](https://app.notion.com/p/436b82ca31e5816e8bb1eb0a17e97479) | `GET` `/api/v1/allocation/available/equipment` | 모두 | S-51 |
| allocation | [발주 예정 물량 배정](https://app.notion.com/p/421b82ca31e5815a843beea4722faac9) | `POST` `/api/v1/allocation/planned` | `STOCK_OPERATE` | S-51 |
| allocation | [배정 상세 (이력 포함)](https://app.notion.com/p/421b82ca31e581d6a772f9432f5ac29e) | `GET` `/api/v1/allocation/{id}` | 모두 | S-50 |
| allocation | [배정 수량 바꾸기](https://app.notion.com/p/421b82ca31e581e5bcdffc91f3b8859b) | `PATCH` `/api/v1/allocation/{id}` | `STOCK_OPERATE` | S-50 |
| allocation | [배정 다른 프로젝트로 옮기기](https://app.notion.com/p/421b82ca31e5810c9682d9dddd2693ab) | `POST` `/api/v1/allocation/{id}/move` | `STOCK_OPERATE` | S-50 |
| allocation | [배정 해제](https://app.notion.com/p/421b82ca31e581b9be54cff9fb0f3c9a) | `POST` `/api/v1/allocation/{id}/release` | `STOCK_OPERATE` | S-50 |
| delivery | [납품 현황 (회차 목록)](https://app.notion.com/p/421b82ca31e581f4b0f2c4ffdcc6bcbc) | `GET` `/api/v1/delivery` | 모두 | S-31, S-62 |
| delivery | [고객 반품 받기](https://app.notion.com/p/421b82ca31e581469f12db808f5ef068) | `POST` `/api/v1/delivery/customer-return` | `STOCK_OPERATE` | S-64 |
| delivery | [현장 직납 기록 (차입 직납 포함)](https://app.notion.com/p/421b82ca31e5811abf2ff7e3dd61fd16) | `POST` `/api/v1/delivery/direct` | `STOCK_OPERATE` | S-61 |
| delivery | [교체해 주기 (회수 + 대체품 출고)](https://app.notion.com/p/421b82ca31e5818db327ffd30ada0fa6) | `POST` `/api/v1/delivery/exchange` | `STOCK_OPERATE` | S-67 |
| delivery | [공급사에 반품](https://app.notion.com/p/421b82ca31e581ad8214ca79e0898d53) | `POST` `/api/v1/delivery/supplier-return` | `STOCK_OPERATE` | S-65 |
| delivery | [납품 회차 상세](https://app.notion.com/p/421b82ca31e581dea3bdc98a3f3e072e) | `GET` `/api/v1/delivery/{id}` | 모두 | S-62 |
| delivery | [직납 회차 취소](https://app.notion.com/p/430b82ca31e5818281f3cf91d8d4725f) | `POST` `/api/v1/delivery/{id}/cancel` | `STOCK_OPERATE` | S-62 |
| equipment | [현장 수리 기록](https://app.notion.com/p/421b82ca31e581c9970de60cb6399111) | `POST` `/api/v1/equipment/{id}/field-repair` | `STOCK_OPERATE` | S-46 |
| inventory | [폐기 요청](https://app.notion.com/p/421b82ca31e5813cadfdff45a160fa40) | `POST` `/api/v1/inventory/disposal` | `STOCK_OPERATE` | S-68 |
| inventory | [수리 받기 (다른 시리얼 포함)](https://app.notion.com/p/421b82ca31e581119c90e765e4a4a566) | `POST` `/api/v1/inventory/repair-in` | `STOCK_OPERATE` | S-66 |
| inventory | [수리 보내기](https://app.notion.com/p/421b82ca31e581a891ead2f9411a2435) | `POST` `/api/v1/inventory/repair-out` | `STOCK_OPERATE` | S-66 |
| loan | [대차 문서 목록 (기한 지난 목록 포함)](https://app.notion.com/p/421b82ca31e58186b438e10754c19349) | `GET` `/api/v1/loan` | 모두 | S-50, S-51, S-61, S-70, S-96 |
| loan | [대차 문서 만들기 (차입·대여)](https://app.notion.com/p/421b82ca31e581b6b316feca2f7d6de9) | `POST` `/api/v1/loan` | `STOCK_OPERATE` | S-71 |
| loan | [대차 문서 상세 (정산·변경 이력 포함)](https://app.notion.com/p/421b82ca31e5810f92dff346ed5689b9) | `GET` `/api/v1/loan/{id}` | 모두 | S-50, S-51, S-61, S-72, S-84, S-96 |
| loan | [대차 문서 수정](https://app.notion.com/p/421b82ca31e5818fab32c5963ecec1df) | `PATCH` `/api/v1/loan/{id}` | `STOCK_OPERATE` | S-71 |
| loan | [대차 문서 삭제](https://app.notion.com/p/421b82ca31e581e39133d539c6182c21) | `DELETE` `/api/v1/loan/{id}` | `STOCK_OPERATE` | S-72 |
| loan | [대차 문서 복구](https://app.notion.com/p/42ab82ca31e581c5b7a0f642dc7ecc57) | `POST` `/api/v1/loan/{id}/restore` | `STOCK_OPERATE` | S-96 |
| loan | [대차 기한 바꾸기](https://app.notion.com/p/421b82ca31e58158b3e5c5a4c6b12ecc) | `POST` `/api/v1/loan/{id}/due-date` | `STOCK_OPERATE` | S-72 |
| loan | [대여 승인 다시 요청](https://app.notion.com/p/431b82ca31e58175bd26cb95cdca0e10) | `POST` `/api/v1/loan/{id}/approval-request` | `STOCK_OPERATE` | S-72 |
| loan | [대여 출고](https://app.notion.com/p/421b82ca31e58171ac2cf8bb3c17789f) | `POST` `/api/v1/loan/{id}/issue` | `STOCK_OPERATE` | S-72 |
| loan | [차입 받기 (차입 입고·직접 임시 설치)](https://app.notion.com/p/421b82ca31e581438e74ea880414b3c8) | `POST` `/api/v1/loan/{id}/receive` | `STOCK_OPERATE` | S-72 |
| loan | [대차 정산 (차입·대여 3가지 방식)](https://app.notion.com/p/421b82ca31e5812f8d55d53734b8ffe9) | `POST` `/api/v1/loan/{id}/settle` | `STOCK_OPERATE` | S-72 |
| loan | [정산 취소 (재고 없이 한 전환)](https://app.notion.com/p/432b82ca31e581dabf83ed5e1ec32343) | `POST` `/api/v1/loan/{id}/settlements/{settlementId}/cancel` | `STOCK_OPERATE` | S-72 |
| loan | [정산 방식 바꾸기](https://app.notion.com/p/421b82ca31e581d68df7cc02d06ecd61) | `POST` `/api/v1/loan/{id}/settlement-method` | `STOCK_OPERATE` 그리고 `RECORD_CORRECT` | S-72 |
| loan | [빌려 온 장비 임시 설치](https://app.notion.com/p/421b82ca31e58143bd10c511521b34c2) | `POST` `/api/v1/loan/{id}/temp-install` | `STOCK_OPERATE` | S-72 |
| product | [구성 묶음 목록](https://app.notion.com/p/421b82ca31e581be97a4c5748ef5c78e) | `GET` `/api/v1/product/bundle` | 모두 | S-23 |
| product | [구성 묶음 만들기](https://app.notion.com/p/421b82ca31e581c388d7d72dddc01e19) | `POST` `/api/v1/product/bundle` | `MASTER_MANAGE` | S-24 |
| product | [구성 묶음 상세](https://app.notion.com/p/421b82ca31e581b2a5b1df475f37c51c) | `GET` `/api/v1/product/bundle/{id}` | 모두 | S-24 |
| product | [구성 묶음 수정](https://app.notion.com/p/421b82ca31e5819a8bdae1e5d6d34ad1) | `PATCH` `/api/v1/product/bundle/{id}` | `MASTER_MANAGE` | S-24 |
| product | [구성 묶음 삭제](https://app.notion.com/p/421b82ca31e58140ab5bf6e4fed084bf) | `DELETE` `/api/v1/product/bundle/{id}` | `MASTER_MANAGE` | S-24 |
| project | [거래 문서 취소](https://app.notion.com/p/421b82ca31e5816280d9de0921c99c78) | `POST` `/api/v1/project/trade-document/{id}/cancel` | `DOCUMENT_MANAGE` | S-34 |
| project | [매입을 매출로 복사](https://app.notion.com/p/421b82ca31e58140834fd1f683204e54) | `POST` `/api/v1/project/trade-document/{id}/copy-to-sales` | `DOCUMENT_MANAGE` | S-34 |
| project | [거래 품목 잔량 마감](https://app.notion.com/p/421b82ca31e581d3bb1bc8540a02a6f5) | `POST` `/api/v1/project/trade-document/{id}/line/{lineId}/close` | `CLOSING` | S-34 |
| project | [거래 문서 복구](https://app.notion.com/p/421b82ca31e5814fadabcce614fe47a0) | `POST` `/api/v1/project/trade-document/{id}/restore` | `DOCUMENT_MANAGE` | S-96 |
| project | [매입·매출 비교](https://app.notion.com/p/421b82ca31e58167a077ff0107ad77ab) | `GET` `/api/v1/project/{id}/purchase-sales-comparison` | 모두 | S-35 |
| project | [한쪽에만 있는 품목 반대쪽으로 복사](https://app.notion.com/p/421b82ca31e581619cebdb97dc41a997) | `POST` `/api/v1/project/{id}/purchase-sales-comparison/copy-line` | `DOCUMENT_MANAGE` | S-35 |
| cost | [금액 변경 이력](https://app.notion.com/p/421b82ca31e5815b90d9e1b65e6043f4) | `GET` `/api/v1/cost/change` | `COST_VIEW` | S-87 |
| cost | [부대비용 목록](https://app.notion.com/p/421b82ca31e5811d9e7fcded6a9792ac) | `GET` `/api/v1/cost/extra-cost` | `COST_VIEW` | S-36, S-72 |
| cost | [부대비용 넣기](https://app.notion.com/p/421b82ca31e5819c8450d814110bf9b8) | `POST` `/api/v1/cost/extra-cost` | `DOCUMENT_MANAGE` 그리고 `COST_EDIT` | S-36 |
| cost | [부대비용 상세](https://app.notion.com/p/421b82ca31e581768495f6a1e9c02867) | `GET` `/api/v1/cost/extra-cost/{id}` | `COST_VIEW` | S-36 |
| cost | [부대비용 고치기](https://app.notion.com/p/421b82ca31e5812e8e3fe940a5e99a22) | `PATCH` `/api/v1/cost/extra-cost/{id}` | `DOCUMENT_MANAGE` 그리고 `COST_EDIT` | S-36 |
| cost | [부대비용 삭제](https://app.notion.com/p/421b82ca31e581fd8f02dd65ea7ca98d) | `DELETE` `/api/v1/cost/extra-cost/{id}` | `DOCUMENT_MANAGE` 그리고 `COST_EDIT` | S-36 |
| cost | [대여료](https://app.notion.com/p/432b82ca31e5818a9f6cd6d66f034675) | `GET` `/api/v1/cost/loan-fee/{loanDocumentId}` | `COST_VIEW` | S-72 |
| cost | [대여료 넣기·고치기·비우기 (빌려준 경우)](https://app.notion.com/p/421b82ca31e58116b02be148a6c1decc) | `PATCH` `/api/v1/cost/loan-fee/{loanDocumentId}` | `STOCK_OPERATE` 그리고 `COST_EDIT` | S-72 |
| cost | [초기 재고 단가 목록](https://app.notion.com/p/432b82ca31e581a29086d29816e818a3) | `GET` `/api/v1/cost/opening-cost` | `COST_VIEW` | S-84-cost |
| cost | [초기 재고 단가 넣기·고치기·비우기](https://app.notion.com/p/421b82ca31e581dab6fdc95927b5a3f7) | `PATCH` `/api/v1/cost/opening-cost` | `STOCK_ADJUST` 그리고 `COST_EDIT` | S-84-cost |
| cost | [프로젝트 금액·마진 (예정·실제, 품목별)](https://app.notion.com/p/421b82ca31e581e08629cb392c145835) | `GET` `/api/v1/cost/project/{projectId}/margin` | `COST_VIEW` | S-31 |
| cost | [창고 재고 평가액](https://app.notion.com/p/421b82ca31e5817eae09ffe8cafebdc3) | `GET` `/api/v1/cost/stock-valuation` | `COST_VIEW` | S-86 |
| cost | [거래 문서 품목 단가](https://app.notion.com/p/432b82ca31e58165828fd3d502fe01e1) | `GET` `/api/v1/cost/trade-document/{id}/line-price` | `COST_VIEW` | S-34 |
| cost | [거래 문서 품목 단가 넣기·고치기·비우기](https://app.notion.com/p/421b82ca31e581dda05ecfa0716d31c3) | `PATCH` `/api/v1/cost/trade-document/{id}/line-price` | `DOCUMENT_MANAGE` 그리고 `COST_EDIT` | S-34 |
| dashboard | [홈 화면 집계](https://app.notion.com/p/421b82ca31e58126a37ac501216a1268) | `GET` `/api/v1/dashboard/home` | 모두 | S-10 |
| equipment | [보증 목록 (만료일·미확인 찾기)](https://app.notion.com/p/421b82ca31e58133b239d331d63cdaa1) | `GET` `/api/v1/equipment/warranty` | 모두 | S-47 |
| equipment | [장비 보증 상세 (변경 이력 포함)](https://app.notion.com/p/421b82ca31e581dcaf4ec9ce62ec8ce4) | `GET` `/api/v1/equipment/{id}/warranty` | 모두 | S-46 |
| equipment | [장비 보증 넣기·고치기](https://app.notion.com/p/421b82ca31e5813cb73fea9600446859) | `PATCH` `/api/v1/equipment/{id}/warranty` | `STOCK_OPERATE` | S-46 |
| importing | [첨부 파일 목록](https://app.notion.com/p/422b82ca31e58153bff9e05a4496cfd7) | `GET` `/api/v1/importing/attachment` | 모두 | S-34 |
| importing | [첨부 파일 올리기](https://app.notion.com/p/422b82ca31e58105a93af81e2e4f1540) | `POST` `/api/v1/importing/attachment` | `DOCUMENT_MANAGE` | S-34 |
| importing | [첨부 파일 떼기](https://app.notion.com/p/422b82ca31e581fca0a3d2cab3eb3e0f) | `DELETE` `/api/v1/importing/attachment/{id}` | `DOCUMENT_MANAGE` | S-34 |
| importing | [첨부 파일 열기·내려받기](https://app.notion.com/p/422b82ca31e581ddbb51df921c427a14) | `GET` `/api/v1/importing/attachment/{id}/content` | `COST_VIEW` | S-34 |
