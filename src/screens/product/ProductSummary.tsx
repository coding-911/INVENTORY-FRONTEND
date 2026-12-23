import { Link } from "react-router";
import { ALLOCATIONS_PATH, useAllocationList } from "../allocation/allocations";
import { DetailItem, DetailList } from "../common/DetailList";
import { GLOSSARY } from "../common/glossary";
import { formatQuantity } from "../common/lists";
import { STOCK_PATH, useStockList } from "../inventory/inventory";
import { LOANS_PATH, useLoanList } from "../loan/loans";
import { TRADE_DOCUMENTS_PATH, useTradeDocumentList } from "../project/projects";
import { BUNDLES_PATH, useBundleList } from "./bundles";

/** 건수만 알면 되는 목록 조회. 첫 쪽 한 건의 totalCount를 쓴다. */
const ONE = { page: 1, size: 1 } as const;

/** 진행 중인 거래 문서: 작성 중·확정(완료·취소는 끝났다). 사용 중지를 막는 문서와 같다(INV-71). */
const OPEN_DOCUMENTS = ["DRAFT", "CONFIRMED"] as const;

/**
 * 제품 하나가 어디에 쓰이고 있는지(U5-12). 재고는 재고 목록 제품별 한 줄, 나머지는 각 목록의 productId 조건 건수다. 숫자는 그
 * 조건의 목록으로 간다. 사용 중지 대화상자도 같은 값(같은 캐시)으로 막는 것을 먼저 보인다. 최종 판단은 서버가 한다.
 */
export function useProductUsage(productId: string) {
  const stock = useStockList({ productId, groupBy: "PRODUCT", ...ONE });
  const documents = useTradeDocumentList({ productId, status: [...OPEN_DOCUMENTS], ...ONE });
  const allocations = useAllocationList({ productId, status: ["ACTIVE"], ...ONE });
  const loans = useLoanList({ productId, status: ["OPEN"], ...ONE });
  const bundles = useBundleList({ productId, ...ONE });
  const row = stock.data?.items?.find((r) => r.product?.id === productId);
  const count = (q: { data?: { totalCount?: number } }) => q.data?.totalCount;
  return {
    /** 재고를 읽었으면 값(재고가 없으면 0), 못 읽었으면 undefined. */
    stock: stock.data
      ? {
          total: row?.quantity ?? 0,
          available: row?.conditionQuantities?.AVAILABLE ?? 0,
          inspection: row?.conditionQuantities?.INSPECTION ?? 0,
          allocatable: row?.allocatableQuantity ?? 0,
        }
      : undefined,
    documents: count(documents),
    allocations: count(allocations),
    loans: count(loans),
    bundles: count(bundles),
  };
}

export type ProductUsage = ReturnType<typeof useProductUsage>;

/** 사용 중지를 막는 것과 그 수. 서버가 막는 것과 같은 항목이다(남은 재고·진행 중인 문서·배정·대차). */
export function blockingUsage(usage: ProductUsage): { label: string; value: number }[] {
  return [
    { label: "남은 재고", value: usage.stock?.total ?? 0 },
    { label: "진행 중인 거래 문서", value: usage.documents ?? 0 },
    { label: "활성 배정", value: usage.allocations ?? 0 },
    { label: "열린 대차", value: usage.loans ?? 0 },
  ].filter((b) => b.value > 0);
}

/** 읽은 수는 그 조건의 목록 링크. 못 읽었으면 undefined라 칸에 "—"가 보인다. */
function countLink(value: number | undefined, to: string, unit = "건") {
  return value === undefined ? undefined : <Link to={to}>{`${formatQuantity(value)}${unit}`}</Link>;
}

/** 제품 상세 위의 요약 줄(U5-12): 재고(정상·검수 대기·배정 가능), 진행 중인 거래 문서, 활성 배정, 열린 대차, 든 구성 묶음. */
export function ProductSummary({
  productId,
  usage,
  unit,
}: {
  productId: string;
  usage: ProductUsage;
  /** 재고 수 뒤에 붙일 제품 단위. */
  unit?: string;
}) {
  const each = unit?.trim() ? ` ${unit.trim()}` : "";
  const stockTo = `${STOCK_PATH}?productId=${productId}`;
  return (
    <DetailList label="사용 현황" ruled>
      <DetailItem label="정상 재고">{countLink(usage.stock?.available, stockTo, each)}</DetailItem>
      <DetailItem label="검수 대기" hint={GLOSSARY.received}>
        {countLink(usage.stock?.inspection, stockTo, each)}
      </DetailItem>
      <DetailItem label="배정 가능" hint={GLOSSARY.allocatable}>
        {countLink(usage.stock?.allocatable, stockTo, each)}
      </DetailItem>
      <DetailItem label="진행 중인 거래 문서" hint="작성 중이거나 확정된 문서입니다.">
        {countLink(
          usage.documents,
          `${TRADE_DOCUMENTS_PATH}?productId=${productId}&${OPEN_DOCUMENTS.map((s) => `status=${s}`).join("&")}`,
        )}
      </DetailItem>
      <DetailItem label="활성 배정" hint={GLOSSARY.allocation}>
        {countLink(usage.allocations, `${ALLOCATIONS_PATH}?productId=${productId}`)}
      </DetailItem>
      <DetailItem label="열린 대차">
        {countLink(usage.loans, `${LOANS_PATH}?productId=${productId}&status=OPEN`)}
      </DetailItem>
      <DetailItem label="든 구성 묶음">
        {countLink(usage.bundles, `${BUNDLES_PATH}?productId=${productId}`)}
      </DetailItem>
    </DetailList>
  );
}
