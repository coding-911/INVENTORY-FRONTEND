import {
  Alert,
  Box,
  Button,
  CardActionArea,
  LinearProgress,
  List,
  ListItemButton,
  ListItemText,
  Paper,
  Skeleton,
  Typography,
} from "@mui/material";
import { useId, type ReactNode } from "react";
import { Link } from "react-router";
import { errorMessage } from "../../api/errors";
import { Can, useCan } from "../../auth/can";
import { useMe } from "../../auth/me";
import { REVIEWS_PATH, requestTypeLabel, useReviewList } from "../admin/reviews";
import { INTEGRITY_PATH, useIntegrityResults } from "../admin/integrity";
import { formatDateTime, formatQuantity } from "../common/lists";
import { PageHeader } from "../common/PageHeader";
import {
  INSPECTION_PATH,
  ISSUE_PATH,
  RECEIPT_PATH,
  STOCK_PATH,
  useStockList,
} from "../inventory/inventory";
import {
  STOCK_COUNTS_PATH,
  stockCountStatusLabel,
  useStockCountList,
} from "../inventory/stockCounts";
import {
  projectLabel,
  tradeTypeLabel,
  PROJECTS_PATH,
  PURCHASE_SIDE,
  useTradeDocumentList,
  type TradeDocument,
  type TradeType,
} from "../project/projects";
import { useHome, type CategoryStock, type Home } from "./home";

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
 * 목록 캐시와 함께 다시 센다. 오래된 것부터 보인다. 작업대 아래에 진행 중 프로젝트 수와 품목군별 창고 재고를
 * 홈 화면 집계 API로 보인다(#76·#96).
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
      <StockSummary />
    </Box>
  );
}

const tileGrid = (min: number) => ({
  display: "grid",
  gap: 2,
  gridTemplateColumns: `repeat(auto-fill, minmax(min(100%, ${min}px), 1fr))`,
});

/** 누르면 S-30 프로젝트 목록을 같은 기준(진행 중, 스탁 제외, 그 구분의 취소되지 않은 문서가 있음)으로 연다. */
const PROJECT_TILES: {
  key: keyof NonNullable<Home["projectCounts"]>;
  tradeType: TradeType;
}[] = [
  { key: "purchase", tradeType: "PURCHASE" },
  { key: "sales", tradeType: "SALES" },
  { key: "preOrder", tradeType: "PRE_ORDER" },
];

/** 진행 중 프로젝트 수와 품목군별 창고 재고. 사용자마다 같고 홈을 열 때마다 다시 읽는다. */
function StockSummary() {
  const home = useHome();
  const projectsId = useId();
  const categoriesId = useId();
  if (home.error) {
    return (
      <Alert severity="error" sx={{ mt: 3 }}>
        {errorMessage(home.error)}
      </Alert>
    );
  }
  const data = home.data;
  const categories = data?.categories ?? [];
  return (
    <>
      <Box component="section" aria-labelledby={projectsId} sx={{ mt: 4 }}>
        <SummaryHeading id={projectsId}>진행 중 프로젝트</SummaryHeading>
        <Box sx={tileGrid(160)}>
          {PROJECT_TILES.map(({ key, tradeType }) => (
            <Paper key={key} variant="outlined">
              <CardActionArea
                component={Link}
                to={`${PROJECTS_PATH}?tradeType=${tradeType}&status=ACTIVE&includeStock=false`}
                aria-label={`${tradeTypeLabel(tradeType)} 프로젝트 보기`}
                sx={{ px: 2, py: 1.5 }}
              >
                <Typography variant="body2" color="text.secondary">
                  {tradeTypeLabel(tradeType)}
                </Typography>
                <BigNumber
                  value={data?.projectCounts?.[key]}
                  label={`${tradeTypeLabel(tradeType)} 프로젝트`}
                  unit="개"
                />
              </CardActionArea>
            </Paper>
          ))}
        </Box>
      </Box>
      <Box component="section" aria-labelledby={categoriesId} sx={{ mt: 4 }}>
        <SummaryHeading id={categoriesId}>품목군별 창고 재고</SummaryHeading>
        {data && categories.length === 0 ? (
          <Typography variant="body2" color="text.secondary">
            품목군이 없습니다
          </Typography>
        ) : (
          <Box sx={tileGrid(200)}>
            {data
              ? categories.map((c) => <CategoryCard key={c.category?.id} stock={c} />)
              : [0, 1, 2].map((i) => <Skeleton key={i} variant="rounded" height={92} />)}
          </Box>
        )}
      </Box>
    </>
  );
}

function SummaryHeading({ id, children }: { id: string; children: ReactNode }) {
  return (
    <Typography id={id} component="h2" variant="subtitle1" sx={{ fontWeight: 600, mb: 1 }}>
      {children}
    </Typography>
  );
}

function BigNumber({
  value,
  label,
  unit,
}: {
  value: number | undefined;
  label: string;
  unit: string;
}) {
  return (
    <Typography
      variant="h5"
      component="p"
      aria-label={value === undefined ? undefined : `${label} ${formatQuantity(value)}${unit}`}
      sx={{ fontVariantNumeric: "tabular-nums" }}
    >
      {formatQuantity(value)}
    </Typography>
  );
}

/** 큰 숫자는 자사 창고에 있는 재고 전부(상태·소유 전체), 작은 숫자는 그중 배정 가능. 누르면 S-40을 그 품목군·자사 창고만으로(같은 범위). */
function CategoryCard({ stock }: { stock: CategoryStock }) {
  const name = stock.category?.name ?? "";
  return (
    <Paper variant="outlined">
      <CardActionArea
        component={Link}
        to={`${STOCK_PATH}?categoryId=${stock.category?.id}&internalOnly=true`}
        aria-label={`${name} 재고 보기`}
        sx={{ px: 2, py: 1.5 }}
      >
        <Typography variant="body2" color="text.secondary" noWrap>
          {name}
        </Typography>
        <BigNumber value={stock.warehouseQuantity} label={`${name} 창고 재고`} unit="개" />
        <Typography
          variant="body2"
          color="text.secondary"
          sx={{ fontVariantNumeric: "tabular-nums" }}
        >
          배정 가능 {formatQuantity(stock.availableQuantity ?? 0)}
        </Typography>
      </CardActionArea>
    </Paper>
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

/** 창고 경유 품목에 잔량이 남은 확정 문서(직납 품목만 남은 문서는 입고·출고할 것이 없다). */
const openDocuments = {
  status: ["CONFIRMED" as const],
  route: "WAREHOUSE" as const,
  hasRemaining: true,
  page: 1,
  size: ROWS,
  sort: ["documentDate,asc"],
};

/** 입고 대기: 잔량이 남은 확정 발주서·선발주(S-41 입고 대기 목록과 같다). */
function ReceiptTask() {
  const documents = useTradeDocumentList({ ...openDocuments, tradeType: PURCHASE_SIDE });
  return (
    <TaskCard
      title="입고 대기"
      count={documents.data?.totalCount}
      loading={documents.isFetching}
      error={documents.error}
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
      loading={sales.isFetching}
      error={sales.error}
      rows={(sales.data?.items ?? []).map((d) => documentRow(d, ISSUE_PATH))}
      empty="잔량이 남은 확정 매출서가 없습니다"
      allTo={ISSUE_PATH}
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
        secondary: `${s.warehouse?.warehouseName ?? ""} ${s.location?.locationCode ?? ""} · ${formatQuantity(s.quantity ?? 0)}개`,
        to: INSPECTION_PATH,
      }))}
      empty="검수를 기다리는 재고가 없습니다"
      allTo={INSPECTION_PATH}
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
}: {
  title: string;
  count: number | undefined;
  loading: boolean;
  error: unknown;
  rows: Row[];
  empty: ReactNode;
  allTo: string;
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
          aria-label={count === undefined ? undefined : `${formatQuantity(count)}건`}
          sx={{ ml: "auto", fontVariantNumeric: "tabular-nums" }}
        >
          {formatQuantity(count)}
        </Typography>
      </Box>
      <Box sx={{ height: 4 }}>
        {loading && <LinearProgress aria-label={`${title} 불러오는 중`} />}
      </Box>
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
        <Button size="small" component={Link} to={allTo} aria-label={`${title} 모두 보기`}>
          모두 보기
        </Button>
      </Box>
    </Paper>
  );
}
