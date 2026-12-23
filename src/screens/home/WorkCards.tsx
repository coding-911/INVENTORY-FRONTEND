import { Box, Button, LinearProgress, List, ListItemText, Typography } from "@mui/material";
import { useId, type ComponentProps, type ReactNode } from "react";
import { Link } from "react-router";
import { Can, useCan } from "../../auth/can";
import { useMe } from "../../auth/me";
import { requestLine, REVIEWS_PATH, usePendingReviews } from "../admin/reviews";
import { formatDateTime, formatQuantity } from "../common/lists";
import { QueryNotice } from "../common/QueryState";
import { INSPECTION_PATH, ISSUE_PATH, RECEIPT_PATH, useStockList } from "../inventory/inventory";
import {
  STOCK_COUNTS_PATH,
  stockCountStatusLabel,
  useStockCountList,
} from "../inventory/stockCounts";
import {
  projectLabel,
  tradeTypeLabel,
  PURCHASE_SIDE,
  TRADE_DOCUMENTS_PATH,
  useTradeDocumentList,
  type TradeDocument,
} from "../project/projects";
import { DOT } from "../../theme";
import { lateDays } from "./home";
import { BigNumber, LinkRow, RowsPlaceholder, TOP_RULE } from "./parts";

/** 칸마다 보여 주는 줄 수. 더 있으면 "모두 보기"로 간다. */
const ROWS = 5;
/** 두 글줄짜리 한 줄의 높이. 읽는 동안에도 이만큼 자리를 잡는다. */
const ROW_HEIGHT = 52;

interface Row {
  key: string;
  primary: string;
  secondary?: string;
  to: string;
  /** 나를 기다린 날수(7일을 넘을 때만). */
  late?: number;
}

/**
 * 내 할 일: 내 권한으로 할 수 있는 일 중 기다리는 것을 칸마다 수와 앞쪽 몇 건으로 보여 주고, 줄을 누르면 그 건이 골라진 처리
 * 화면으로 간다. 각 목록 API의 전체 수(totalCount)를 쓰므로 처리하면 목록 캐시와 함께 다시 센다. 오래된 것부터 보인다.
 * 남의 일을 막고 있는 승인을 맨 앞에 두고, 승인을 받는 쪽이면 내가 할 일이 아니라 맨 뒤에 둔다.
 */
export function WorkCards() {
  const canApprove = useCan("APPROVE");
  return (
    <Box
      sx={{
        display: "grid",
        columnGap: 3.5,
        rowGap: 3.75,
        // 1280 폭에서 세 칸, 태블릿 폭에서 두 칸.
        gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 300px), 1fr))",
        alignItems: "start",
      }}
    >
      {canApprove && <ReviewTask />}
      <Can need="STOCK_OPERATE">
        <ReceiptTask />
        <IssueTask />
        <InspectionTask />
        <MyStockCountTask />
      </Can>
      <Can need="DOCUMENT_MANAGE">
        <DraftTask />
        <OpenSalesTask />
      </Can>
      <Can need={["DOCUMENT_MANAGE", "COST_VIEW", "COST_EDIT"]}>
        <PriceMissingTask />
      </Can>
      {!canApprove && <ReviewTask />}
    </Box>
  );
}

const documentLine = (d: TradeDocument) =>
  [d.partner?.partnerName, projectLabel(d.project)].filter(Boolean).join(" · ");

const documentName = (d: TradeDocument) =>
  `${tradeTypeLabel(d.tradeType)} ${d.documentNo ?? "(번호 없음)"}`;

/** detail이면 그 문서 상세로, 아니면 그 문서가 골라진 처리 화면으로 간다. */
const documentRow = (d: TradeDocument, path: string, detail = false): Row => ({
  key: d.id ?? "",
  primary: documentName(d),
  secondary: `${d.documentDate ?? ""} · ${documentLine(d)}`,
  to: detail ? `${path}/${d.id}` : `${path}?documentId=${d.id}`,
});

/** 창고 경유 품목에 잔량이 남은 확정 문서(직납 품목만 남은 문서는 입고·출고할 것이 없다). */
const openDocuments = {
  status: ["CONFIRMED" as const],
  route: "WAREHOUSE" as const,
  hasRemaining: true,
  page: 1,
  size: ROWS,
  sort: ["documentDate,asc"],
};

/**
 * 입고 대기: 잔량이 남은 확정 발주서·선발주(S-41 입고 대기 목록과 같다). 문서 날짜는 기한이 아니라 며칠 지났는지
 * 재촉하지 않는다. 출고 대기도 같다.
 */
function ReceiptTask() {
  const documents = useTradeDocumentList({ ...openDocuments, tradeType: PURCHASE_SIDE });
  return (
    <TaskCard
      title="입고 대기"
      count={documents.data?.totalCount}
      query={documents}
      rows={(documents.data?.items ?? []).map((d) => documentRow(d, RECEIPT_PATH))}
      empty="잔량이 남은 확정 발주서·선발주가 없습니다"
      allTo={RECEIPT_PATH}
    />
  );
}

/** 출고 대기: 잔량이 남은 확정 매출서(S-60 출고 대기 목록과 같다). */
function IssueTask() {
  const sales = useTradeDocumentList({ ...openDocuments, tradeType: ["SALES"] });
  return (
    <TaskCard
      title="출고 대기"
      count={sales.data?.totalCount}
      query={sales}
      rows={(sales.data?.items ?? []).map((d) => documentRow(d, ISSUE_PATH))}
      empty="잔량이 남은 확정 매출서가 없습니다"
      allTo={ISSUE_PATH}
    />
  );
}

/**
 * 검수 대기: 상태가 검수 대기인 재고 줄(S-44 첫 탭과 같다). 재고 줄에는 들어온 날이 없어 Item Code 순이고, 줄을 누르면 그
 * 제품·창고로 찾은 목록이 열린다.
 */
function InspectionTask() {
  const stock = useStockList({ stockCondition: ["INSPECTION"], page: 1, size: ROWS });
  return (
    <TaskCard
      title="검수 대기"
      count={stock.data?.totalCount}
      query={stock}
      rows={(stock.data?.items ?? []).map((s) => ({
        key: `${s.product?.id}-${s.location?.id}-${s.ownerType}-${s.ownerPartner?.id ?? ""}`,
        primary: `${s.product?.itemCode ?? ""} ${s.product?.productName ?? ""}`.trim(),
        secondary: `${s.warehouse?.warehouseName ?? ""} ${s.location?.locationCode ?? ""} · ${formatQuantity(s.quantity ?? 0)}개`,
        to: `${INSPECTION_PATH}?${new URLSearchParams({
          keyword: s.product?.itemCode ?? "",
          warehouseId: s.warehouse?.id ?? "",
        })}`,
      }))}
      empty="검수를 기다리는 재고가 없습니다"
      allTo={INSPECTION_PATH}
    />
  );
}

/** 확정할 문서: 작성 중인 거래 문서. 만든 지 오래된 것부터. */
function DraftTask() {
  const drafts = useTradeDocumentList({
    status: ["DRAFT"],
    page: 1,
    size: ROWS,
    sort: ["createdAt,asc"],
  });
  return (
    <TaskCard
      title="확정할 문서"
      count={drafts.data?.totalCount}
      query={drafts}
      rows={(drafts.data?.items ?? []).map((d) => ({
        key: d.id ?? "",
        primary: documentName(d),
        secondary: [`만든 때 ${formatDateTime(d.createdAt)}`, documentLine(d)]
          .filter(Boolean)
          .join(" · "),
        to: `${TRADE_DOCUMENTS_PATH}/${d.id}`,
        late: lateDays(d.createdAt),
      }))}
      empty="작성 중인 문서가 없습니다"
      allTo={`${TRADE_DOCUMENTS_PATH}?status=DRAFT&sort=createdAt,asc`}
    />
  );
}

/**
 * 잔량 남은 매출 문서: 확정했는데 아직 다 납품하지 않은 매출서(창고 출고·현장 직납 모두). 출고 대기는 창고에서 내보낼
 * 사람의 일이고, 이 칸은 문서를 맡은 사람이 납품이 밀린 문서를 챙기는 곳이다. 문서일이 오래된 것부터.
 */
function OpenSalesTask() {
  const sales = useTradeDocumentList({
    tradeType: ["SALES"],
    status: ["CONFIRMED"],
    hasRemaining: true,
    page: 1,
    size: ROWS,
    sort: ["documentDate,asc"],
  });
  return (
    <TaskCard
      title="잔량 남은 매출 문서"
      count={sales.data?.totalCount}
      query={sales}
      rows={(sales.data?.items ?? []).map((d) => documentRow(d, TRADE_DOCUMENTS_PATH, true))}
      empty="잔량이 남은 확정 매출서가 없습니다"
      allTo={`${TRADE_DOCUMENTS_PATH}?tradeType=SALES&status=CONFIRMED&hasRemaining=true&sort=documentDate,asc`}
    />
  );
}

/** 단가 빠진 문서: 단가가 없는 품목이 있는 작성 중·확정·완료 문서(RL9). 단가를 넣을 수 있는 사람에게만 보인다. */
function PriceMissingTask() {
  const documents = useTradeDocumentList({
    priceMissing: true,
    page: 1,
    size: ROWS,
    sort: ["documentDate,asc"],
  });
  return (
    <TaskCard
      title="단가 빠진 문서"
      count={documents.data?.totalCount}
      query={documents}
      rows={(documents.data?.items ?? []).map((d) => documentRow(d, TRADE_DOCUMENTS_PATH, true))}
      empty="단가가 빠진 문서가 없습니다"
      allTo={`${TRADE_DOCUMENTS_PATH}?priceMissing=true&sort=documentDate,asc`}
    />
  );
}

/** 내 실사: 내가 담당인 준비·진행 중 실사. */
function MyStockCountTask() {
  const meId = useMe().data?.id ?? "";
  const statuses = ["PREPARED" as const, "IN_PROGRESS" as const];
  const counts = useStockCountList({
    assigneeId: meId,
    status: statuses,
    page: 1,
    size: ROWS,
    sort: ["baseDate,asc"],
  });
  return (
    <TaskCard
      title="내 실사"
      count={counts.data?.totalCount}
      query={counts}
      rows={(counts.data?.items ?? []).map((c) => ({
        key: c.id ?? "",
        primary: c.countNo ?? "",
        secondary: `${stockCountStatusLabel(c.status)} · 기준일 ${c.baseDate ?? ""}`,
        to: `${STOCK_COUNTS_PATH}/${c.id}`,
        late: lateDays(c.baseDate),
      }))}
      empty="맡은 실사가 없습니다"
      allTo={`${STOCK_COUNTS_PATH}?assigneeId=${meId}&${statuses.map((s) => `status=${s}`).join("&")}`}
    />
  );
}

/**
 * 승인·확인 대기. APPROVE가 있으면 처리할 요청 전부, 없으면 서버가 내가 낸 요청만 준다(S-90과 같다). 메뉴
 * 배지와 같은 수다.
 */
function ReviewTask() {
  const canApprove = useCan("APPROVE");
  const reviews = usePendingReviews();
  return (
    <TaskCard
      title={canApprove ? "승인·확인 대기" : "승인 기다리는 내 요청"}
      count={reviews.data?.totalCount}
      query={reviews}
      rows={(reviews.data?.items ?? []).map((r) => ({
        key: r.id ?? "",
        primary: requestLine(r),
        secondary: `${r.requestedBy?.name ?? ""} · ${formatDateTime(r.requestedAt)}`,
        to: `${REVIEWS_PATH}/${r.id}`,
        late: lateDays(r.requestedAt),
      }))}
      empty={canApprove ? "기다리는 요청이 없습니다" : "승인을 기다리는 내 요청이 없습니다"}
      allTo={`${REVIEWS_PATH}?sort=requestedAt,asc`}
    />
  );
}

function TaskCard({
  title,
  count,
  query,
  rows,
  empty,
  allTo,
}: {
  title: string;
  count: number | undefined;
  query: ComponentProps<typeof QueryNotice>["query"];
  rows: Row[];
  empty: ReactNode;
  allTo: string;
}) {
  const headingId = useId();
  const loading = count === undefined && !query.isError;
  return (
    <Box component="section" aria-labelledby={headingId} sx={{ minWidth: 0, ...TOP_RULE }}>
      <Box
        sx={{
          position: "relative",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 1,
          height: 63,
          borderBottom: 1,
          borderColor: "divider",
        }}
      >
        <Typography id={headingId} component="h3" variant="subtitle1">
          {title}
        </Typography>
        <BigNumber value={count} label={`${formatQuantity(count)}건`} />
        {query.isFetching && (
          <LinearProgress
            aria-label={`${title} 불러오는 중`}
            sx={{
              position: "absolute",
              insetInline: 0,
              bottom: -1,
              height: 2,
              // 여러 칸이 함께 움직이므로 분홍 대신 조용한 색을 쓴다.
              "& .MuiLinearProgress-bar": { bgcolor: DOT.active },
            }}
          />
        )}
      </Box>
      {query.isError && (
        <Box sx={{ mt: 1.5 }}>
          <QueryNotice query={query} />
        </Box>
      )}
      {loading && <RowsPlaceholder rows={ROWS} height={ROW_HEIGHT} />}
      {rows.length === 0 ? (
        count !== undefined && (
          <Typography variant="body2" color="text.secondary" sx={{ pt: 1.25, pb: 0.5 }}>
            {empty}
          </Typography>
        )
      ) : (
        <List dense disablePadding>
          {rows.map((row) => (
            <LinkRow key={row.key} to={row.to} minHeight={ROW_HEIGHT - 1}>
              <ListItemText
                primary={row.primary}
                secondary={row.secondary}
                sx={{ my: 0 }}
                slotProps={{
                  primary: { noWrap: true, sx: { fontWeight: 500, lineHeight: "20px" } },
                  secondary: { noWrap: true, variant: "caption", sx: { lineHeight: "18px" } },
                }}
              />
              {row.late !== undefined && (
                <Typography
                  variant="body2"
                  sx={{ color: "error.main", fontWeight: 700, flexShrink: 0 }}
                >
                  {formatQuantity(row.late)}일 지남
                </Typography>
              )}
            </LinkRow>
          ))}
        </List>
      )}
      <Button
        component={Link}
        to={allTo}
        aria-label={`${title} 모두 보기`}
        sx={{ mt: 0.25, ml: -1, fontWeight: 700 }}
      >
        모두 보기
      </Button>
    </Box>
  );
}
