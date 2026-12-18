import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { expect, it } from "vitest";
import { ME_KEY } from "../../auth/me";
import { createQueryClient } from "../../queryClient";
import { ReviewNotice } from "./ReviewNotice";
import type { ReviewSummary } from "./reviews";

// 승인 요청 안내(U4-5): 대상 상세 위에 그 대상의 최근 승인·확인 요청을 한 줄씩.

const ME = "0195f0b2-0000-7000-8000-000000000001";
const OTHER = { id: "0195f0b2-0000-7000-8000-0000000000e2", name: "최재고" };
const APPROVER = { id: "0195f0b2-0000-7000-8000-0000000000e1", name: "박승인" };
const REQ = "0195f0b2-0000-7000-8000-0000000000a1";

const PENDING: ReviewSummary = {
  id: REQ,
  requestType: "DISPOSAL",
  kind: "APPROVAL",
  status: "PENDING",
  requestedBy: OTHER,
  requestedAt: "2026-12-01T09:00:00+09:00",
  reviewer: APPROVER,
};
const REJECTED: ReviewSummary = {
  ...PENDING,
  status: "REJECTED",
  decidedBy: APPROVER,
  decidedAt: "2026-12-01T15:04:00+09:00",
  decisionReason: "수량을 다시 확인해 주세요",
};

function open(
  reviews: ReviewSummary[] | undefined,
  permissions: string[] = [],
  follow?: (r: ReviewSummary) => string | undefined,
) {
  const queryClient = createQueryClient();
  queryClient.setQueryData(ME_KEY, { id: ME, name: "김조회", permissions });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <ReviewNotice reviews={reviews} follow={follow} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

it("대기면 승인자를 보이고, APPROVE면 그 요청으로 가는 링크를 단다", () => {
  open([PENDING], ["APPROVE"]);
  expect(screen.getByRole("alert")).toHaveTextContent("폐기 승인 대기 · 승인자 박승인");
  expect(screen.getByRole("link", { name: "승인 요청 보기" })).toHaveAttribute(
    "href",
    `/admin/review/${REQ}`,
  );
});

it("대상 화면이 덧붙인 문장은 그 요청 줄 아래에 보인다", () => {
  open([PENDING], [], (r) => (r.status === "PENDING" ? "승인되면 내보낼 수 있습니다." : undefined));
  expect(screen.getByRole("alert")).toHaveTextContent(
    "폐기 승인 대기 · 승인자 박승인승인되면 내보낼 수 있습니다.",
  );
  expect(screen.getByText("승인되면 내보낼 수 있습니다.")).toBeVisible();
});

it("반려면 사유·결정한 사람·때를 보인다", () => {
  open([REJECTED], ["APPROVE"]);
  expect(screen.getByRole("alert")).toHaveTextContent(
    "폐기 반려됨 · 사유: 수량을 다시 확인해 주세요 · 박승인 · 2026-12-01 15:04",
  );
});

it("서버가 대상의 변화로 닫은 요청은 결정한 사람이 누구든 반려 색 없이 '요청 닫힘'으로 보인다", () => {
  open([
    {
      ...REJECTED,
      requestType: "COUNT_DIFFERENCE",
      decidedBy: APPROVER,
      decisionReason: "실사 취소: 다시 준비",
    },
    {
      ...REJECTED,
      id: "r2",
      requestType: "COUNT_DIFFERENCE",
      decidedBy: APPROVER,
      decisionReason: "실사 중 예외 처리로 다시 셉니다",
    },
    { ...REJECTED, id: "r3", requestType: "LOAN_OUT", decisionReason: "대차 문서 삭제" },
  ]);
  const [cancelled, recount, deleted] = screen.getAllByRole("alert");
  expect(cancelled).toHaveTextContent(
    "실사 차이 요청 닫힘 · 사유: 실사 취소: 다시 준비 · 박승인 · 2026-12-01 15:04",
  );
  expect(recount).toHaveTextContent(/^실사 차이 요청 닫힘 · 사유: 실사 중 예외 처리로 다시 셉니다/);
  expect(deleted).toHaveTextContent(/^대여 출고 요청 닫힘 · 사유: 대차 문서 삭제/);
  for (const alert of [cancelled, recount, deleted]) {
    expect(alert).not.toHaveTextContent("반려");
    expect(alert).toHaveClass("MuiAlert-colorInfo");
  }
});

it("요청자가 자신을 승인자로 골라 스스로 반려한 요청은 닫힘이 아니라 반려다", () => {
  open([
    {
      ...REJECTED,
      requestType: "COUNT_DIFFERENCE",
      reviewer: OTHER,
      decidedBy: OTHER,
      decisionReason: "수량 다시",
    },
    {
      ...REJECTED,
      id: "r2",
      requestType: "EQUIVALENT_SETTLEMENT",
      reviewer: OTHER,
      decidedBy: OTHER,
      decisionReason: "모델 다시",
    },
  ]);
  const [count, settlement] = screen.getAllByRole("alert");
  expect(count).toHaveTextContent(/^실사 차이 반려됨 · 사유: 수량 다시 · 최재고/);
  expect(settlement).toHaveTextContent(/^동급 모델 정산 반려됨 · 사유: 모델 다시 · 최재고/);
  expect(count).toHaveClass("MuiAlert-colorWarning");
  expect(settlement).toHaveClass("MuiAlert-colorWarning");
});

it("승인자가 반려한 요청은 반려 색으로 보이고, 대상 화면이 closed로 닫힘 여부를 정할 수 있다", () => {
  open([REJECTED]);
  expect(screen.getByRole("alert")).toHaveClass("MuiAlert-colorWarning");

  const queryClient = createQueryClient();
  queryClient.setQueryData(ME_KEY, { id: ME, name: "김조회", permissions: [] });
  const byOther = { ...REJECTED, id: "r2", decisionReason: "대차 문서 삭제" };
  const ownReject = { ...REJECTED, id: "r3", decidedBy: OTHER };
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <ReviewNotice reviews={[byOther, ownReject]} closed={(r) => r === byOther} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  const [, closedByScreen, keptRejected] = screen.getAllByRole("alert");
  expect(closedByScreen).toHaveTextContent(/^폐기 요청 닫힘 · 사유: 대차 문서 삭제 · 박승인/);
  expect(closedByScreen).toHaveClass("MuiAlert-colorInfo");
  expect(keptRejected).toHaveTextContent(/^폐기 반려됨 · 사유: 수량을 다시 확인해 주세요 · 최재고/);
  expect(keptRejected).toHaveClass("MuiAlert-colorWarning");
});

it("승인이면 승인한 때를, 사후 확인이면 확인 대기·확인한 때를 보인다", () => {
  open([
    { ...PENDING, status: "APPROVED", decidedBy: APPROVER, decidedAt: "2026-12-02T10:30:00+09:00" },
    { ...PENDING, id: "r2", requestType: "UNPLANNED_RECEIPT", kind: "CONFIRM" },
    {
      ...PENDING,
      id: "r3",
      requestType: "SERIAL_CHANGE",
      kind: "CONFIRM",
      status: "CONFIRMED",
      decidedAt: "2026-12-03T08:00:00+09:00",
    },
  ]);
  const alerts = screen.getAllByRole("alert");
  expect(alerts.map((a) => a.textContent)).toEqual([
    "폐기 승인됨 · 2026-12-02 10:30",
    "발주 없이 입고 사후 확인 대기 · 확인자 박승인",
    "시리얼 변경 확인됨 · 2026-12-03 08:00",
  ]);
});

it("APPROVE가 없어도 내가 낸 요청이면 링크를 단다", () => {
  open([{ ...REJECTED, requestedBy: { id: ME, name: "김조회" } }], ["STOCK_OPERATE"]);
  expect(screen.getByRole("link", { name: "승인 요청 보기" })).toBeInTheDocument();
});

it("APPROVE도 없고 남이 낸 요청이면(열면 404) 링크 없이 글만 보인다", () => {
  open([REJECTED], ["STOCK_OPERATE"]);
  expect(screen.getByRole("alert")).toHaveTextContent(
    "폐기 반려됨 · 사유: 수량을 다시 확인해 주세요",
  );
  expect(screen.queryByRole("link")).not.toBeInTheDocument();
});

it("모르는 값(승인자·사유·결정한 사람·때)은 빼고 잇는다", () => {
  open([
    { ...PENDING, reviewer: undefined },
    { ...PENDING, id: "r2", status: "REJECTED" },
  ]);
  expect(screen.getAllByRole("alert").map((a) => a.textContent)).toEqual([
    "폐기 승인 대기",
    "폐기 반려됨",
  ]);
});

it("요청이 없으면 아무것도 그리지 않는다", () => {
  const { container } = open([]);
  expect(container).toBeEmptyDOMElement();
  open(undefined);
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});
