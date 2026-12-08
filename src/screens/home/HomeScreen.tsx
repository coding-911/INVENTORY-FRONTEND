import {
  Alert,
  Box,
  Button,
  LinearProgress,
  List,
  ListItemButton,
  ListItemText,
  Paper,
  Typography,
} from "@mui/material";
import { useId, type ReactNode } from "react";
import { Link } from "react-router";
import { errorMessage } from "../../api/errors";
import { Can, useCan } from "../../auth/can";
import { useMe } from "../../auth/me";
import { REVIEWS_PATH, requestTypeLabel, useReviewList } from "../admin/reviews";
import { INTEGRITY_PATH, useIntegrityResults } from "../admin/integrity";
import { formatDateTime } from "../common/lists";
import { PageHeader } from "../common/PageHeader";
import { INSPECTION_PATH, ISSUE_PATH, RECEIPT_PATH, useStockList } from "../inventory/inventory";
import {
  STOCK_COUNTS_PATH,
  stockCountStatusLabel,
  useStockCountList,
} from "../inventory/stockCounts";
import {
  projectLabel,
  TRADE_DOCUMENTS_PATH,
  tradeTypeLabel,
  useTradeDocumentList,
  type TradeDocument,
} from "../project/projects";

/** 칸마다 보여 주는 줄 수. 더 있으면 "모두 보기"로 간다. */
const ROWS = 5;

interface Row {
  key: string;
  primary: string;
  secondary?: string;
  to: string;
}

/**
 * S-10 홈 = 작업대. 내 권한으로 할 수 있는 일 중 기다리는 것을 칸마다 수와 앞쪽 몇 건으로 보여 주고, 줄을
 * 누르면 그 건이 골라진 처리 화면으로 간다. 새 API 없이 각 목록 API의 전체 수(totalCount)를 쓰므로 처리하면
 * 목록 캐시와 함께 다시 센다. 오래된 것부터 보인다.
 */
export function HomeScreen() {
  return (
    <Box>
      <PageHeader title="홈" />
      <Box
        sx={{
          display: "grid",
          gap: 2,
          gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 360px), 1fr))",
          alignItems: "start",
        }}
      >
        <Can need="STOCK_OPERATE">
          <ReceiptTask />
          <IssueTask />
          <InspectionTask />
          <MyStockCountTask />
        </Can>
        <ReviewTask />
        <Can need="AUDIT_VIEW">
          <IntegrityTask />
        </Can>
      </Box>
    </Box>
  );
}

const documentLine = (d: TradeDocument) =>
  [d.partner?.partnerName, projectLabel(d.project)].filter(Boolean).join(" · ");

const documentRow = (d: TradeDocument, path: string): Row => ({
  key: d.id ?? "",
  primary: `${tradeTypeLabel(d.tradeType)} ${d.documentNo ?? "(번호 없음)"}`,
  secondary: `${d.documentDate ?? ""} · ${documentLine(d)}`,
  to: `${path}?documentId=${d.id}`,
});

const openDocuments = {
  status: ["CONFIRMED" as const],
  hasRemaining: true,
  page: 1,
  size: ROWS,
  sort: ["documentDate,asc"],
};

/** 입고 대기: 잔량이 남은 확정 발주서·선발주(S-41이 고르는 문서와 같다). */
function ReceiptTask() {
  const purchases = useTradeDocumentList({ ...openDocuments, tradeType: "PURCHASE" });
  const preOrders = useTradeDocumentList({ ...openDocuments, tradeType: "PRE_ORDER" });
  const rows = [...(purchases.data?.items ?? []), ...(preOrders.data?.items ?? [])]
    .sort((a, b) => (a.documentDate ?? "").localeCompare(b.documentDate ?? ""))
    .slice(0, ROWS)
    .map((d) => documentRow(d, RECEIPT_PATH));
  const ready = purchases.data && preOrders.data;
  return (
    <TaskCard
      title="입고 대기"
      count={
        ready ? (purchases.data.totalCount ?? 0) + (preOrders.data.totalCount ?? 0) : undefined
      }
      loading={purchases.isFetching || preOrders.isFetching}
      error={purchases.error ?? preOrders.error}
      rows={rows}
      empty="잔량이 남은 확정 발주서·선발주가 없습니다"
      allTo={RECEIPT_PATH}
      allLabel="입고 화면"
    />
  );
}

/** 출고 대기: 잔량이 남은 확정 매출 문서(S-60이 고르는 문서와 같다). */
function IssueTask() {
  const sales = useTradeDocumentList({ ...openDocuments, tradeType: "SALES" });
  return (
    <TaskCard
      title="출고 대기"
      count={sales.data?.totalCount}
      loading={sales.isFetching}
      error={sales.error}
      rows={(sales.data?.items ?? []).map((d) => documentRow(d, ISSUE_PATH))}
      empty="잔량이 남은 확정 매출 문서가 없습니다"
      allTo={`${TRADE_DOCUMENTS_PATH}?tradeType=SALES&status=CONFIRMED&hasRemaining=true`}
    />
  );
}

/** 검수 대기: 상태가 검수 대기인 재고 줄(S-44 첫 탭과 같다). */
function InspectionTask() {
  const stock = useStockList({ stockCondition: ["INSPECTION"], page: 1, size: ROWS });
  return (
    <TaskCard
      title="검수 대기"
      count={stock.data?.totalCount}
      loading={stock.isFetching}
      error={stock.error}
      rows={(stock.data?.items ?? []).map((s) => ({
        key: `${s.product?.id}-${s.location?.id}-${s.ownerType}-${s.ownerPartner?.id ?? ""}`,
        primary: `${s.product?.itemCode ?? ""} ${s.product?.productName ?? ""}`.trim(),
        secondary: `${s.warehouse?.warehouseName ?? ""} ${s.location?.locationCode ?? ""} · ${s.quantity ?? 0}개`,
        to: INSPECTION_PATH,
      }))}
      empty="검수를 기다리는 재고가 없습니다"
      allTo={INSPECTION_PATH}
      allLabel="검수 화면"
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
      loading={counts.isFetching}
      error={counts.error}
      rows={(counts.data?.items ?? []).map((c) => ({
        key: c.id ?? "",
        primary: c.countNo ?? "",
        secondary: `${stockCountStatusLabel(c.status)} · 기준일 ${c.baseDate ?? ""}`,
        to: `${STOCK_COUNTS_PATH}/${c.id}`,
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
  const reviews = useReviewList({
    status: ["PENDING"],
    page: 1,
    size: ROWS,
    sort: ["requestedAt,asc"],
  });
  return (
    <TaskCard
      title={canApprove ? "승인·확인 대기" : "승인 기다리는 내 요청"}
      count={reviews.data?.totalCount}
      loading={reviews.isFetching}
      error={reviews.error}
      rows={(reviews.data?.items ?? []).map((r) => ({
        key: r.id ?? "",
        primary: `${requestTypeLabel(r.requestType)} · ${r.summary || "요청"}`,
        secondary: `${r.requestedBy?.name ?? ""} · ${formatDateTime(r.requestedAt)}`,
        to: `${REVIEWS_PATH}/${r.id}`,
      }))}
      empty={canApprove ? "기다리는 요청이 없습니다" : "승인을 기다리는 내 요청이 없습니다"}
      allTo={REVIEWS_PATH}
    />
  );
}

/** 정합성 문제: 해결 안 된 점검 결과(S-95 기본 목록과 같다). */
function IntegrityTask() {
  const results = useIntegrityResults({ openOnly: true, page: 1, size: ROWS });
  return (
    <TaskCard
      title="정합성 문제"
      count={results.data?.totalCount}
      loading={results.isFetching}
      error={results.error}
      rows={(results.data?.items ?? []).map((r, i) => ({
        key: `${r.checkCode}-${r.targetKey ?? i}`,
        primary: `${r.checkCode ?? ""} ${r.checkName ?? ""}`.trim(),
        secondary: r.targetLabel ?? `${r.targetType ?? ""} ${r.targetKey ?? ""}`.trim(),
        to: INTEGRITY_PATH,
      }))}
      empty="해결 안 된 문제가 없습니다"
      allTo={INTEGRITY_PATH}
    />
  );
}

function TaskCard({
  title,
  count,
  loading,
  error,
  rows,
  empty,
  allTo,
  allLabel = "모두 보기",
}: {
  title: string;
  count: number | undefined;
  loading: boolean;
  error: unknown;
  rows: Row[];
  empty: ReactNode;
  allTo: string;
  allLabel?: string;
}) {
  const headingId = useId();
  return (
    <Paper
      component="section"
      variant="outlined"
      aria-labelledby={headingId}
      sx={{ display: "flex", flexDirection: "column", minHeight: 0 }}
    >
      <Box sx={{ display: "flex", alignItems: "baseline", gap: 1, px: 2, pt: 1.5, pb: 1 }}>
        <Typography id={headingId} component="h2" variant="subtitle1" sx={{ fontWeight: 600 }}>
          {title}
        </Typography>
        <Typography
          component="span"
          variant="h6"
          aria-label={count === undefined ? undefined : `${count}건`}
          sx={{ ml: "auto", fontVariantNumeric: "tabular-nums" }}
        >
          {count ?? "—"}
        </Typography>
      </Box>
      <Box sx={{ height: 4 }}>{loading && <LinearProgress />}</Box>
      {error ? (
        <Alert severity="error" sx={{ m: 2 }}>
          {errorMessage(error)}
        </Alert>
      ) : rows.length === 0 ? (
        count !== undefined && (
          <Typography variant="body2" color="text.secondary" sx={{ px: 2, py: 1.5 }}>
            {empty}
          </Typography>
        )
      ) : (
        <List dense disablePadding>
          {rows.map((row) => (
            <ListItemButton key={row.key} component={Link} to={row.to}>
              <ListItemText
                primary={row.primary}
                secondary={row.secondary}
                slotProps={{ primary: { noWrap: true }, secondary: { noWrap: true } }}
              />
            </ListItemButton>
          ))}
        </List>
      )}
      <Box sx={{ px: 1, pb: 1, mt: "auto" }}>
        <Button size="small" component={Link} to={allTo} aria-label={`${title} ${allLabel}`}>
          {allLabel}
        </Button>
      </Box>
    </Paper>
  );
}
