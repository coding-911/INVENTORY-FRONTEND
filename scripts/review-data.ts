/// <reference types="node" />
// 검수용 자료. 빈 DB에 붙은 로컬 백엔드에 API로 넣는다: 마감된 달(지난 두 달), 진행 중 실사, 승인 대기, 검수 대기,
// 만료 임박 보증, 정합성 문제 한 건, 기본 역할마다 계정 하나. 쓰는 법은 README "검수용 자료".
// 정합성 문제는 API로 만들 수 없어(원장이 막는다) 그 한 건만 DB 컨테이너에서 SQL로 만든다.
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import createClient, { type Middleware } from "openapi-fetch";
import type { paths } from "../src/api/schema";

const BASE_URL = process.env.BACKEND_URL ?? "http://localhost:8080";
const DB = process.env.REVIEW_DB ?? "asset_review_data";
const PG_CONTAINER = process.env.PG_CONTAINER ?? "asset-local-postgres-1";
/** 검수 계정 비밀번호(검수용 자료에만 쓴다). */
const REVIEW_PASSWORD = process.env.REVIEW_PASSWORD ?? "review1234";

// ---- 날짜 (서울 기준) ----
const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Seoul" });
const [year, month] = today.split("-").map(Number) as [number, number];
const ymd = (d: Date) => d.toISOString().slice(0, 10);
/** 이번 달에서 delta달 옮긴 달의 day일(0이면 그 앞 달 말일). */
const dayOf = (delta: number, day: number) => ymd(new Date(Date.UTC(year, month - 1 + delta, day)));
const plusDays = (days: number) => {
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return ymd(d);
};
const cutoverDate = dayOf(-1, 0); // 두 달 전 말일
const lastMonth = (day: number) => dayOf(-1, day);
const period = (delta: number) => dayOf(delta, 1).slice(0, 7);

// ---- 세션 하나로 부르는 클라이언트 ----
function session(label: string) {
  const cookies = new Map<string, string>();
  const middleware: Middleware = {
    onRequest({ request }) {
      if (cookies.size > 0) {
        request.headers.set("Cookie", [...cookies].map(([k, v]) => `${k}=${v}`).join("; "));
      }
      if (request.method !== "GET") {
        const token = cookies.get("XSRF-TOKEN");
        if (token) request.headers.set("X-XSRF-TOKEN", decodeURIComponent(token));
      }
      return request;
    },
    onResponse({ response }) {
      for (const line of response.headers.getSetCookie()) {
        const [pair] = line.split(";");
        const at = pair!.indexOf("=");
        const name = pair!.slice(0, at);
        const value = pair!.slice(at + 1);
        if (value === "" || /Max-Age=0/i.test(line)) cookies.delete(name);
        else cookies.set(name, value);
      }
      return response;
    },
  };
  const client = createClient<paths>({ baseUrl: BASE_URL });
  client.use(middleware);
  return { client, label };
}

type Result<T> = { data?: { data?: T }; error?: unknown; response: Response };

/** 응답 본문의 data. 실패하면 무엇이 막혔는지 보이고 멈춘다. */
async function ok<T>(what: string, call: Promise<Result<T>>): Promise<NonNullable<T>> {
  const { data, error, response } = await call;
  if (!response.ok || data?.data === undefined || data.data === null) {
    throw new Error(`${what}: ${response.status} ${JSON.stringify(error ?? data)}`);
  }
  return data.data;
}

async function login(s: ReturnType<typeof session>, loginId: string, password: string) {
  await s.client.GET("/api/v1/user/me"); // 로그인 전에 XSRF-TOKEN 쿠키를 받는다
  const { response, error } = await s.client.POST("/api/v1/user/login", {
    body: { loginId, password },
  });
  if (!response.ok)
    throw new Error(`${loginId} 로그인: ${response.status} ${JSON.stringify(error)}`);
  await s.client.GET("/api/v1/user/me"); // 로그인으로 바뀐 토큰을 받는다
}

/** 비밀번호 바꾸기. 성공 응답에는 data가 없어 상태만 본다. */
async function changePassword(
  s: ReturnType<typeof session>,
  currentPassword: string,
  newPassword: string,
) {
  const { response, error } = await s.client.POST("/api/v1/user/me/password", {
    body: { currentPassword, newPassword },
  });
  if (!response.ok)
    throw new Error(`${s.label} 비밀번호 바꾸기: ${response.status} ${JSON.stringify(error)}`);
}

function psql(sql: string) {
  execFileSync(
    "docker",
    [
      "exec",
      "-i",
      PG_CONTAINER,
      "sh",
      "-c",
      `psql -v ON_ERROR_STOP=1 -q -U "$POSTGRES_USER" -d ${DB}`,
    ],
    { input: sql, stdio: ["pipe", "inherit", "inherit"] },
  );
}

/** 업무 동작의 중복 요청 키(API 명세서 1.5). */
const key = () => ({ "Idempotency-Key": randomUUID() });

const step = (text: string) => console.log(`- ${text}`);

async function main() {
  const admin = session("admin");
  const api = admin.client;
  // 새 DB의 첫 관리자(admin / 1234)는 비밀번호를 바꿔야 쓸 수 있다. 검수 계정과 같은 비밀번호로 바꾸고(세션이 끝난다) 다시 들어간다.
  await login(admin, "admin", "1234");
  await changePassword(admin, "1234", REVIEW_PASSWORD);
  await login(admin, "admin", REVIEW_PASSWORD);
  const me = await ok("내 정보", api.GET("/api/v1/user/me"));

  // ---- 기준일 ----
  const cutover = await ok("기준일", api.GET("/api/v1/inventory/cutover"));
  const products = await ok(
    "제품 목록",
    api.GET("/api/v1/product", { params: { query: { size: 1 } } }),
  );
  if ((products.totalCount ?? 0) > 0) {
    throw new Error(
      `빈 DB가 아닙니다(제품 ${products.totalCount}개). README "검수용 자료"대로 새 DB에 붙여 주세요.`,
    );
  }
  await ok(
    "기준일 정하기",
    api.PATCH("/api/v1/inventory/cutover", {
      body: { cutoverDate, version: cutover.version ?? 0 },
    }),
  );
  step(`기준일 ${cutoverDate}`);

  // ---- 기준 정보 ----
  // UPS는 처음부터 있는 품목군을 쓴다.
  const categories = await ok(
    "품목군 목록",
    api.GET("/api/v1/product/category", { params: { query: { size: 50 } } }),
  );
  const upsCategory = (categories.items ?? []).find((c) => c.code === "UPS");
  if (!upsCategory) throw new Error("기본 품목군 UPS가 없습니다");
  const partsCategory = await ok(
    "품목군 부속",
    api.POST("/api/v1/product/category", { body: { code: "RV-PART", name: "배터리·부속" } }),
  );
  const ups = await ok(
    "제품 UPS",
    api.POST("/api/v1/product", {
      body: {
        categoryId: upsCategory.id!,
        itemCode: "RV-UPS-3K",
        productName: "검수 UPS 3kVA",
        serialManaged: true,
      },
    }),
  );
  const battery = await ok(
    "제품 배터리",
    api.POST("/api/v1/product", {
      body: {
        categoryId: partsCategory.id!,
        itemCode: "RV-BAT-12V",
        productName: "검수 배터리 12V",
        serialManaged: false,
      },
    }),
  );
  const cable = await ok(
    "제품 케이블",
    api.POST("/api/v1/product", {
      body: {
        categoryId: partsCategory.id!,
        itemCode: "RV-CBL-5M",
        productName: "검수 전원 케이블 5m",
        serialManaged: false,
      },
    }),
  );
  const supplier = await ok(
    "공급사",
    api.POST("/api/v1/partner", { body: { partnerName: "검수 공급사", roles: ["SUPPLIER"] } }),
  );
  const customer = await ok(
    "고객사",
    api.POST("/api/v1/partner", { body: { partnerName: "검수 고객사", roles: ["CUSTOMER"] } }),
  );
  const warehouse = await ok(
    "창고",
    api.POST("/api/v1/warehouse", {
      body: { warehouseCode: "RV-WH", warehouseName: "검수 본사 창고" },
    }),
  );
  const location = (code: string, name: string) =>
    ok(
      `위치 ${code}`,
      api.POST("/api/v1/warehouse/location", {
        body: {
          warehouseId: warehouse.id!,
          locationCode: code,
          locationName: name,
          locationType: "INTERNAL",
        },
      }),
    );
  const shelfA = await location("RV-A01", "검수 선반 A-01");
  const shelfB = await location("RV-A02", "검수 선반 A-02");
  const countShelf = await location("RV-C01", "검수 실사 선반 C-01");
  step("품목군 1(UPS는 기본 품목군)·제품 3·거래처 2·창고 1·위치 3");

  // ---- 초기 재고 (기준일) ----
  await ok(
    "초기 재고",
    api.POST("/api/v1/inventory/opening", {
      params: { header: key() },
      body: {
        businessDate: cutoverDate,
        lines: [
          {
            productId: ups.id!,
            locationId: shelfA.id!,
            quantity: 4,
            serials: ["RV-UPS-001", "RV-UPS-002", "RV-UPS-003", "RV-UPS-004"].map((serialNo) => ({
              serialNo,
            })),
            stockCondition: "AVAILABLE",
          },
          {
            productId: battery.id!,
            locationId: shelfA.id!,
            quantity: 40,
            stockCondition: "AVAILABLE",
          },
          {
            productId: cable.id!,
            locationId: shelfA.id!,
            quantity: 100,
            stockCondition: "AVAILABLE",
          },
          {
            productId: battery.id!,
            locationId: countShelf.id!,
            quantity: 10,
            stockCondition: "AVAILABLE",
          },
          {
            productId: cable.id!,
            locationId: countShelf.id!,
            quantity: 30,
            stockCondition: "AVAILABLE",
          },
        ],
      },
    }),
  );
  step("초기 재고: UPS 4대, 배터리 50, 케이블 130");

  // ---- 프로젝트·거래 문서 ----
  const project = await ok(
    "프로젝트",
    api.POST("/api/v1/project", {
      body: { projectName: "검수 데이터센터 구축", customerId: customer.id! },
    }),
  );
  const document = async (
    tradeType: "PURCHASE" | "SALES",
    documentDate: string,
    lines: { productId: string; quantity: number }[],
    note?: string,
  ) => {
    const created = await ok(
      `${tradeType} 문서`,
      api.POST("/api/v1/project/trade-document", {
        body: {
          projectId: project.id!,
          tradeType,
          partnerId: tradeType === "PURCHASE" ? supplier.id! : customer.id!,
          documentDate,
          note,
          lines: lines.map((l) => ({ ...l, route: "WAREHOUSE" as const })),
        },
      }),
    );
    return ok(
      `${tradeType} 문서 확정`,
      api.POST("/api/v1/project/trade-document/{id}/confirm", {
        params: { path: { id: created.id! }, header: key() },
        body: { version: created.version ?? 0 },
      }),
    );
  };
  const purchase = await document("PURCHASE", lastMonth(10), [
    { productId: ups.id!, quantity: 3 },
    { productId: battery.id!, quantity: 20 },
  ]);
  const sales = await document("SALES", lastMonth(10), [
    { productId: ups.id!, quantity: 3 },
    { productId: battery.id!, quantity: 12 },
  ]);
  const lineOf = (doc: typeof purchase, productId: string) =>
    doc.lines!.find((l) => l.product?.id === productId)!.id!;

  // ---- 지난달 처리 (마감될 달) ----
  const receipt = await ok(
    "지난달 입고",
    api.POST("/api/v1/delivery/receipt", {
      params: { header: key() },
      body: {
        businessDate: lastMonth(15),
        tradeDocumentId: purchase.id!,
        lines: [
          {
            tradeLineId: lineOf(purchase, ups.id!),
            locationId: shelfA.id!,
            quantity: 2,
            serials: [{ serialNo: "RV-UPS-101" }, { serialNo: "RV-UPS-102" }],
          },
          {
            tradeLineId: lineOf(purchase, battery.id!),
            locationId: shelfA.id!,
            quantity: 20,
            stockCondition: "AVAILABLE",
          },
        ],
      },
    }),
  );
  const received = receipt
    .lines!.filter((l) => l.product?.id === ups.id)
    .map((l) => l.equipment!.id!);
  await ok(
    "지난달 검수",
    api.POST("/api/v1/inventory/inspection-result", {
      params: { header: key() },
      body: {
        businessDate: lastMonth(15),
        lines: [
          {
            productId: ups.id!,
            locationId: shelfA.id!,
            quantity: 2,
            equipmentIds: received,
            fromCondition: "INSPECTION",
            toCondition: "AVAILABLE",
          },
        ],
      },
    }),
  );
  const openingUps = await ok(
    "초기 재고 장비",
    api.GET("/api/v1/equipment", { params: { query: { productId: ups.id!, size: 50 } } }),
  );
  const serialId = (serial: string) => openingUps.items!.find((e) => e.serialNo === serial)!.id!;
  await ok(
    "지난달 출고",
    api.POST("/api/v1/delivery/issue", {
      params: { header: key() },
      body: {
        businessDate: lastMonth(16),
        tradeDocumentId: sales.id!,
        place: "검수 고객사 전산실",
        lines: [
          {
            tradeLineId: lineOf(sales, ups.id!),
            locationId: shelfA.id!,
            quantity: 2,
            equipmentIds: [serialId("RV-UPS-001"), serialId("RV-UPS-002")],
          },
          { tradeLineId: lineOf(sales, battery.id!), locationId: shelfA.id!, quantity: 10 },
        ],
      },
    }),
  );
  await ok(
    "지난달 옮기기",
    api.POST("/api/v1/inventory/transfer", {
      params: { header: key() },
      body: {
        businessDate: lastMonth(17),
        lines: [
          {
            productId: cable.id!,
            fromLocationId: shelfA.id!,
            toLocationId: shelfB.id!,
            quantity: 10,
            stockCondition: "AVAILABLE",
          },
        ],
      },
    }),
  );
  step(`지난달(${period(-1)}) 입고·검수·출고·옮기기`);

  // ---- 보증: 납품한 장비 하나는 만료 임박 ----
  const warranty = (serial: string, endDate: string) =>
    ok(
      `보증 ${serial}`,
      api.PATCH("/api/v1/equipment/{id}/warranty", {
        params: { path: { id: serialId(serial) } },
        body: { startDate: lastMonth(16), endDate },
      }),
    );
  await warranty("RV-UPS-001", plusDays(20));
  await warranty("RV-UPS-002", plusDays(365));
  step("보증: RV-UPS-001 만료 임박(20일 뒤), RV-UPS-002 보증 중");

  // ---- 마감: 기준일이 든 달과 지난달 ----
  await ok("정합성 점검", api.POST("/api/v1/admin/integrity-check/run"));
  for (const p of [period(-2), period(-1)]) {
    await ok(
      `${p} 마감`,
      api.POST("/api/v1/inventory/period-closing/{period}/close", {
        params: { path: { period: p }, header: key() },
      }),
    );
  }
  step(`마감: ${period(-2)}, ${period(-1)}`);

  // ---- 검수 계정: 기본 역할마다 하나 ----
  const roles = await ok("역할 목록", api.GET("/api/v1/user/role"));
  const accounts: { loginId: string; role: string }[] = [];
  const userIds = new Map<string, string>();
  for (const role of roles) {
    if (role.code === "ADMIN") continue;
    const loginId = `review-${role.code!.toLowerCase().replaceAll("_", "-")}`;
    const user = await ok(
      `계정 ${loginId}`,
      api.POST("/api/v1/user", {
        body: {
          loginId,
          name: `검수 ${role.name}`,
          password: `${REVIEW_PASSWORD}-first`,
          roleId: role.id!,
        },
      }),
    );
    userIds.set(role.code!, user.id!);
    const s = session(loginId);
    await login(s, loginId, `${REVIEW_PASSWORD}-first`);
    await changePassword(s, `${REVIEW_PASSWORD}-first`, REVIEW_PASSWORD);
    await login(s, loginId, REVIEW_PASSWORD);
    accounts.push({ loginId, role: role.name! });
  }
  step(`계정 ${accounts.length}개`);

  // ---- 이번 달: 검수 대기·승인 대기 ----
  const purchase2 = await document(
    "PURCHASE",
    today,
    [{ productId: ups.id!, quantity: 1 }],
    "검수 대기로 남김",
  );
  await ok(
    "이번 달 입고(검수 대기)",
    api.POST("/api/v1/delivery/receipt", {
      params: { header: key() },
      body: {
        businessDate: today,
        tradeDocumentId: purchase2.id!,
        lines: [
          {
            tradeLineId: lineOf(purchase2, ups.id!),
            locationId: shelfB.id!,
            quantity: 1,
            serials: [{ serialNo: "RV-UPS-103" }],
          },
        ],
      },
    }),
  );
  await ok(
    "발주 없이 입고(확인 대기)",
    api.POST("/api/v1/inventory/unplanned-receipt", {
      params: { header: key() },
      body: {
        businessDate: today,
        counterpartyPartnerId: supplier.id!,
        reasonCode: "SAMPLE",
        reason: "검수용 샘플 입고",
        reviewerId: me.id!,
        lines: [{ productId: cable.id!, locationId: shelfB.id!, quantity: 5 }],
      },
    }),
  );
  // 폐기는 불량 재고에서 한다. 배터리 2개를 불량으로 돌린다.
  await ok(
    "불량 판정",
    api.POST("/api/v1/inventory/inspection-result", {
      params: { header: key() },
      body: {
        businessDate: today,
        lines: [
          {
            productId: battery.id!,
            locationId: shelfA.id!,
            quantity: 2,
            fromCondition: "AVAILABLE",
            toCondition: "DEFECTIVE",
            reason: "검수용 파손",
          },
        ],
      },
    }),
  );
  await ok(
    "폐기 요청(승인 대기)",
    api.POST("/api/v1/inventory/disposal", {
      params: { header: key() },
      body: {
        reason: "검수용 파손 배터리",
        reviewerId: me.id!,
        lines: [{ productId: battery.id!, locationId: shelfA.id!, quantity: 2 }],
      },
    }),
  );
  step("이번 달: 검수 대기 UPS 1대, 발주 없이 입고 확인 대기, 폐기 승인 대기");

  // ---- 진행 중 실사: 실사 선반, 담당은 일반 운영자 ----
  const operator = userIds.get("OPERATOR_BASIC") ?? me.id!;
  const count = await ok(
    "실사 준비",
    api.POST("/api/v1/inventory/stock-count", {
      body: {
        baseDate: today,
        assigneeId: operator,
        scopes: [{ locationId: countShelf.id! }],
      },
    }),
  );
  const started = await ok(
    "실사 시작",
    api.POST("/api/v1/inventory/stock-count/{id}/start", {
      params: { path: { id: count.id! }, header: key() },
      body: { version: count.version ?? 0 },
    }),
  );
  const cableLine = started.lines!.find((l) => l.product?.id === cable.id)!;
  await ok(
    "실사 수량 하나 넣기",
    api.PATCH("/api/v1/inventory/stock-count/{id}/line", {
      params: { path: { id: count.id! } },
      body: {
        version: started.version ?? 0,
        lines: [{ lineId: cableLine.id!, countedQuantity: 28 }],
      },
    }),
  );
  step("진행 중 실사: RV-C01, 케이블만 셈(28/30), 배터리는 세기 전");

  // ---- 정합성 문제 한 건 (SQL) ----
  const broken = await document(
    "PURCHASE",
    today,
    [{ productId: cable.id!, quantity: 5 }],
    "검수 정합성 문제(C9)",
  );
  psql(
    `UPDATE project.trade_lines SET fulfilled_quantity = 1 WHERE id = '${broken.lines![0]!.id}';`,
  );
  const run = await ok("정합성 점검", api.POST("/api/v1/admin/integrity-check/run"));
  step(`정합성 문제 ${run.openCount}건(거래 품목 처리 수량 C9). 알림은 점검 권한자에게`);

  console.log("\n검수용 자료를 넣었습니다.");
  console.log(`- 관리자: admin / ${REVIEW_PASSWORD}`);
  for (const a of accounts) console.log(`- ${a.role}: ${a.loginId} / ${REVIEW_PASSWORD}`);
  console.log("- 보증 만료 알림은 10분 안에 생깁니다(로컬 프로필의 보증 알림 작업).");
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
