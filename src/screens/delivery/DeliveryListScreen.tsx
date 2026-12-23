import {
  Alert,
  Box,
  Button,
  Checkbox,
  FormControl,
  InputLabel,
  ListItemText,
  MenuItem,
  Select,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Stack,
} from "@mui/material";
import { Link, useSearchParams } from "react-router";
import { StatusChip } from "../common/DetailList";
import { DateFilter } from "../common/DateFilter";
import {
  clearedSearch,
  DEFAULT_PAGE_SIZE,
  formatQuantity,
  hasFilters,
  nextSearch,
  useListSort,
  type ListColumn,
} from "../common/lists";
import { FilterBar, ListRow, ListTable, LongCell } from "../common/ListTable";
import { PageHeader } from "../common/PageHeader";
import { Quantity } from "../common/Quantity";
import { SubjectBar } from "../common/SubjectBar";
import { ProjectPicker } from "../project/ProjectPicker";
import {
  projectLabel,
  PROJECTS_PATH,
  TRADE_DOCUMENTS_PATH,
  tradeTypeLabel,
  useProject,
  useTradeDocument,
} from "../project/projects";
import { ProductPicker, productLabel } from "../product/ProductPicker";
import { useProduct } from "../product/products";
import {
  DELIVERY_ROUTES,
  DELIVERY_STATUSES,
  deliveryItemsLabel,
  deliveryPath,
  deliveryQuantity,
  deliveryReturned,
  deliveryBundleLabel,
  deliveryRouteLabel,
  deliveryStatusLabel,
  deliveryStatusTone,
  toDeliveryQuery,
  useDeliveryList,
  type DeliverySummaryLine,
} from "./deliveries";

const COLUMNS: ListColumn[] = [
  { label: "납품 번호", sort: "deliveryNo", kind: "code" },
  { label: "상태" },
  { label: "납품일", sort: "deliveryDate", kind: "date" },
  { label: "경로" },
  { label: "품목" },
  { label: "수량", numeric: true },
  { label: "프로젝트" },
  { label: "매출서", kind: "code" },
  { label: "고객사" },
  { label: "장소" },
];

/**
 * S-62 납품 현황. 납품 회차를 프로젝트·제품·경로·상태·납품일로 찾는다. 상태를 고르지 않으면 납품만 본다. 매출서에서
 * 들어오면(?salesDocumentId=) 그 문서의 품목별 수량·납품·마감·잔량을 위에 보인다(F3). 발주서·선발주에서 들어오면
 * (?purchaseDocumentId=) 그 문서 품목으로 직납한 회차만 본다. 진행표(S-31)는 프로젝트·제품 조건으로 연다. 제품 조건이면
 * 품목·수량은 그 제품 줄만 센다. 수량은 보낸 수량이고 반품은 따로 적으므로, 보낸 수량에서 반품을 빼면 진행표의 "납품"과
 * 같다(기준일 전 처리 수량은 회차가 없어 빠진다). 품목·수량은 경로 바로 뒤에 두어 노트북 폭에서도
 * 가로로 밀지 않고 보인다. 납품 번호를 누르면 회차 상세.
 */
export function DeliveryListScreen() {
  const [search, setSearch] = useSearchParams();
  const query = toDeliveryQuery(search);
  const list = useDeliveryList(query);
  const project = useProject(query.projectId ?? "");
  const product = useProduct(query.productId ?? "");
  const purchase = useTradeDocument(query.purchaseDocumentId ?? "");
  const statuses = query.status ?? [];
  const sort = useListSort(COLUMNS, "deliveryDate,desc");

  function update(changes: Record<string, string | string[] | undefined>, keepPage = false) {
    setSearch(nextSearch(search, changes, keepPage), { flushSync: true });
  }

  return (
    <Box>
      <PageHeader title="납품 현황" />

      <FilterBar onClear={hasFilters(search) ? () => setSearch(clearedSearch(search)) : undefined}>
        <ProjectPicker
          anyStatus
          noStock
          value={query.projectId ? (project.data ?? { id: query.projectId }) : null}
          onChange={(p) => update({ projectId: p?.id })}
        />
        <ProductPicker
          includeInactive
          value={query.productId ? (product.data ?? { id: query.productId }) : null}
          onChange={(p) => update({ productId: p?.id })}
        />
        <FormControl sx={{ minWidth: 140 }}>
          <InputLabel id="route-filter">경로</InputLabel>
          <Select
            labelId="route-filter"
            label="경로"
            value={query.route ?? ""}
            onChange={(e) => update({ route: e.target.value || undefined })}
          >
            <MenuItem value="">전체</MenuItem>
            {DELIVERY_ROUTES.map((r) => (
              <MenuItem key={r.value} value={r.value}>
                {r.label}
              </MenuItem>
            ))}
          </Select>
        </FormControl>
        <FormControl sx={{ minWidth: 140 }}>
          <InputLabel id="status-filter">상태</InputLabel>
          <Select<string[]>
            multiple
            labelId="status-filter"
            label="상태"
            value={statuses}
            onChange={(e) => {
              const value = e.target.value;
              update({ status: typeof value === "string" ? value.split(",") : value });
            }}
            renderValue={(values) => values.map(deliveryStatusLabel).join(", ")}
          >
            {DELIVERY_STATUSES.map((s) => (
              <MenuItem key={s.value} value={s.value}>
                <Checkbox size="small" checked={statuses.includes(s.value)} />
                <ListItemText primary={s.label} />
              </MenuItem>
            ))}
          </Select>
        </FormControl>
        <DateFilter
          label="납품일부터"
          value={query.deliveryDateFrom}
          onChange={(date) => update({ deliveryDateFrom: date || undefined })}
        />
        <DateFilter
          label="납품일까지"
          value={query.deliveryDateTo}
          onChange={(date) => update({ deliveryDateTo: date || undefined })}
        />
      </FilterBar>

      {query.productId && (
        <Alert
          severity="info"
          sx={{ mb: 2 }}
          action={
            <Button color="inherit" onClick={() => update({ productId: undefined })}>
              조건 빼기
            </Button>
          }
        >
          한 제품({product.data ? productLabel(product.data) : "고른 제품"})만 보고 있습니다. 품목과
          수량은 이 제품 것만 셉니다.
        </Alert>
      )}

      {query.purchaseDocumentId && (
        <Alert
          severity="info"
          sx={{ mb: 2 }}
          action={
            <Button color="inherit" onClick={() => update({ purchaseDocumentId: undefined })}>
              모든 문서 보기
            </Button>
          }
        >
          {tradeTypeLabel(purchase.data?.tradeType) || "발주 문서"}{" "}
          <Link to={`${TRADE_DOCUMENTS_PATH}/${query.purchaseDocumentId}`}>
            {purchase.data?.documentNo ?? "(번호 없음)"}
          </Link>
          의 품목으로 현장 직납한 회차만 보고 있습니다.
        </Alert>
      )}

      {query.salesDocumentId && (
        <SalesDocumentSummary
          documentId={query.salesDocumentId}
          lines={list.data?.summary?.lines}
          onClear={() => update({ salesDocumentId: undefined })}
        />
      )}

      <ListTable
        label="납품 회차 목록"
        columns={COLUMNS}
        query={list}
        rowCount={list.data?.items?.length ?? 0}
        empty="조건에 맞는 납품이 없습니다."
        sort={sort}
        pagination={{
          count: list.data?.totalCount ?? 0,
          page: query.page ?? 1,
          size: query.size ?? DEFAULT_PAGE_SIZE,
          onChange: (changes) => update(changes, !!changes.page),
        }}
      >
        {list.data?.items?.map((d) => {
          // 제품 조건이면 그 제품 줄만 센다(같은 회차에 다른 제품이 함께 나갔어도).
          const lines = query.productId
            ? d.lines?.filter((l) => l.product?.id === query.productId)
            : d.lines;
          const returned = deliveryReturned(lines);
          return (
            <ListRow key={d.id} to={deliveryPath(d.id!)}>
              <TableCell>
                <Link to={deliveryPath(d.id!)}>{d.deliveryNo}</Link>
              </TableCell>
              <TableCell>
                <Stack direction="row" spacing={0.5}>
                  <StatusChip
                    label={deliveryStatusLabel(d.status)}
                    tone={deliveryStatusTone(d.status)}
                  />
                  {d.componentShortage && <StatusChip label="구성품 부족" tone="warning" />}
                </Stack>
              </TableCell>
              <TableCell>{d.deliveryDate}</TableCell>
              <TableCell>
                {deliveryRouteLabel(d.route)}
                {d.bundle && ` · 묶음 ${deliveryBundleLabel(d)}`}
              </TableCell>
              <LongCell text={deliveryItemsLabel(lines)} maxWidth={200} />
              <TableCell>
                {formatQuantity(deliveryQuantity(lines))}
                {returned > 0 && (
                  <Box component="span" sx={{ whiteSpace: "nowrap" }}>
                    {` (반품 ${formatQuantity(returned)})`}
                  </Box>
                )}
              </TableCell>
              <LongCell text={projectLabel(d.project)} maxWidth={200}>
                <Link to={`${PROJECTS_PATH}/${d.project?.id}`}>{projectLabel(d.project)}</Link>
              </LongCell>
              <TableCell>
                {d.salesDocument && (
                  <Link to={`${TRADE_DOCUMENTS_PATH}/${d.salesDocument.id}`}>
                    {d.salesDocument.documentNo ?? "(번호 없음)"}
                  </Link>
                )}
              </TableCell>
              <LongCell text={d.customer?.partnerName} maxWidth={200} />
              <LongCell text={d.place} maxWidth={200} />
            </ListRow>
          );
        })}
      </ListTable>
    </Box>
  );
}

/** 매출서의 품목별 납품 진행. 납품 = 기준일 전 + 처리 수량(반품 차감), 잔량 = 수량 − 납품 − 마감. */
function SalesDocumentSummary({
  documentId,
  lines,
  onClear,
}: {
  documentId: string;
  lines: DeliverySummaryLine[] | undefined;
  onClear: () => void;
}) {
  const document = useTradeDocument(documentId);
  const title = document.data?.documentNo ?? "(번호 없음)";
  return (
    <Box sx={{ mb: 4 }}>
      <SubjectBar
        actions={
          <Button size="small" onClick={onClear}>
            모든 문서 보기
          </Button>
        }
      >
        매출서 <Link to={`${TRADE_DOCUMENTS_PATH}/${documentId}`}>{title}</Link>의 납품 진행
      </SubjectBar>
      {lines?.length === 0 && <Alert severity="info">품목이 없습니다.</Alert>}
      {/* 아직 못 읽었으면 그리지 않는다. 오류는 아래 목록이 알린다. */}
      {!!lines?.length && (
        <TableContainer>
          <Table size="small" aria-label="품목별 납품 진행" sx={{ whiteSpace: "nowrap" }}>
            <TableHead>
              <TableRow>
                <TableCell>번호</TableCell>
                <TableCell>Item Code</TableCell>
                <TableCell>제품명</TableCell>
                <TableCell align="right">수량</TableCell>
                <TableCell align="right">납품</TableCell>
                <TableCell align="right">마감</TableCell>
                <TableCell align="right">잔량</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {lines.map((l) => (
                <TableRow key={l.salesLine?.id}>
                  <TableCell>{l.salesLine?.lineNo}</TableCell>
                  <TableCell>{l.product?.itemCode}</TableCell>
                  <TableCell>{l.product?.productName}</TableCell>
                  <TableCell align="right">{formatQuantity(l.quantity)}</TableCell>
                  <TableCell align="right">
                    <Quantity value={l.deliveredQuantity} />
                  </TableCell>
                  <TableCell align="right">
                    <Quantity value={l.closedQuantity} />
                  </TableCell>
                  <TableCell align="right">
                    <b>
                      <Quantity value={l.remainingQuantity} />
                    </b>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}
    </Box>
  );
}
