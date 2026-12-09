import {
  Alert,
  Box,
  Button,
  Checkbox,
  FormControl,
  InputLabel,
  ListItemText,
  MenuItem,
  Paper,
  Select,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
  Stack,
} from "@mui/material";
import { Link, useSearchParams } from "react-router";
import { StatusChip } from "../common/DetailList";
import { clearedSearch, DEFAULT_PAGE_SIZE, hasFilters, nextSearch } from "../common/lists";
import { FilterBar, ListRow, ListTable } from "../common/ListTable";
import { PROJECT_HUB } from "../common/menu";
import { HubTabs, PageHeader } from "../common/PageHeader";
import { ProjectPicker } from "../project/ProjectPicker";
import {
  projectLabel,
  PROJECTS_PATH,
  TRADE_DOCUMENTS_PATH,
  useProject,
  useTradeDocument,
} from "../project/projects";
import {
  DELIVERY_ROUTES,
  DELIVERY_STATUSES,
  deliveryItemsLabel,
  deliveryPath,
  deliveryQuantity,
  deliveryBundleLabel,
  deliveryRouteLabel,
  deliveryStatusLabel,
  deliveryStatusTone,
  toDeliveryQuery,
  useDeliveryList,
  type DeliverySummaryLine,
} from "./deliveries";

const COLUMNS = [
  { label: "납품일", sort: "deliveryDate" },
  { label: "납품 번호", sort: "deliveryNo" },
  { label: "경로" },
  { label: "프로젝트" },
  { label: "매출 문서" },
  { label: "고객사" },
  { label: "장소" },
  { label: "품목" },
  { label: "수량" },
  { label: "상태" },
];

/**
 * S-62 납품 현황. 납품 회차를 프로젝트·경로·상태·납품일로 찾는다. 상태를 고르지 않으면 납품만 본다. 매출 문서에서
 * 들어오면(?salesDocumentId=) 그 문서의 품목별 수량·납품·마감·잔량을 위에 보인다(F3). 납품 번호를 누르면 회차 상세.
 */
export function DeliveryListScreen() {
  const [search, setSearch] = useSearchParams();
  const query = toDeliveryQuery(search);
  const list = useDeliveryList(query);
  const project = useProject(query.projectId ?? "");
  const statuses = query.status ?? [];
  const [sortField, sortDir] = (query.sort?.[0] ?? "deliveryDate,desc").split(",");

  function update(changes: Record<string, string | string[] | undefined>, keepPage = false) {
    setSearch(nextSearch(search, changes, keepPage));
  }

  function sortBy(field: string) {
    const dir = sortField === field && sortDir !== "desc" ? "desc" : "asc";
    update({ sort: `${field},${dir}` });
  }

  return (
    <Box>
      <PageHeader title="납품 현황" />
      <HubTabs hub={PROJECT_HUB} />

      <FilterBar onClear={hasFilters(search) ? () => setSearch(clearedSearch(search)) : undefined}>
        <ProjectPicker
          anyStatus
          noStock
          value={query.projectId ? (project.data ?? { id: query.projectId }) : null}
          onChange={(p) => update({ projectId: p?.id })}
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
        <TextField
          label="납품일부터"
          type="date"
          value={query.deliveryDateFrom ?? ""}
          onChange={(e) => update({ deliveryDateFrom: e.target.value || undefined })}
          slotProps={{ inputLabel: { shrink: true } }}
        />
        <TextField
          label="납품일까지"
          type="date"
          value={query.deliveryDateTo ?? ""}
          onChange={(e) => update({ deliveryDateTo: e.target.value || undefined })}
          slotProps={{ inputLabel: { shrink: true } }}
        />
      </FilterBar>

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
        sort={{ field: sortField, dir: sortDir === "desc" ? "desc" : "asc", onSort: sortBy }}
        pagination={{
          count: list.data?.totalCount ?? 0,
          page: query.page ?? 1,
          size: query.size ?? DEFAULT_PAGE_SIZE,
          onChange: (changes) => update(changes, !!changes.page),
        }}
      >
        {list.data?.items?.map((d) => (
          <ListRow key={d.id} to={deliveryPath(d.id!)}>
            <TableCell>{d.deliveryDate}</TableCell>
            <TableCell>
              <Link to={deliveryPath(d.id!)}>{d.deliveryNo}</Link>
            </TableCell>
            <TableCell>
              {deliveryRouteLabel(d.route)}
              {d.bundle && ` · 묶음 ${deliveryBundleLabel(d)}`}
            </TableCell>
            <TableCell>
              <Link to={`${PROJECTS_PATH}/${d.project?.id}`}>{projectLabel(d.project)}</Link>
            </TableCell>
            <TableCell>
              {d.salesDocument && (
                <Link to={`${TRADE_DOCUMENTS_PATH}/${d.salesDocument.id}`}>
                  {d.salesDocument.documentNo ?? "(번호 없음)"}
                </Link>
              )}
            </TableCell>
            <TableCell>{d.customer?.partnerName}</TableCell>
            <TableCell>{d.place}</TableCell>
            <TableCell>{deliveryItemsLabel(d.lines)}</TableCell>
            <TableCell>{deliveryQuantity(d.lines)}</TableCell>
            <TableCell>
              <Stack direction="row" spacing={0.5}>
                <StatusChip
                  label={deliveryStatusLabel(d.status)}
                  tone={deliveryStatusTone(d.status)}
                />
                {d.componentShortage && <StatusChip label="구성품 부족" tone="warning" />}
              </Stack>
            </TableCell>
          </ListRow>
        ))}
      </ListTable>
    </Box>
  );
}

/** 매출 문서의 품목별 납품 진행. 납품 = 기준일 전 + 처리 수량(반품 차감), 잔량 = 수량 − 납품 − 마감. */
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
    <Paper variant="outlined" sx={{ p: 2, mb: 2 }}>
      <Typography sx={{ mb: 1 }}>
        매출 문서 <Link to={`${TRADE_DOCUMENTS_PATH}/${documentId}`}>{title}</Link>의 납품 진행{" "}
        <Button size="small" onClick={onClear}>
          모든 문서 보기
        </Button>
      </Typography>
      {lines && lines.length === 0 ? (
        <Alert severity="info">품목이 없습니다.</Alert>
      ) : (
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
              {lines?.map((l) => (
                <TableRow key={l.salesLine?.id}>
                  <TableCell>{l.salesLine?.lineNo}</TableCell>
                  <TableCell>{l.product?.itemCode}</TableCell>
                  <TableCell>{l.product?.productName}</TableCell>
                  <TableCell align="right">{l.quantity}</TableCell>
                  <TableCell align="right">{l.deliveredQuantity}</TableCell>
                  <TableCell align="right">{l.closedQuantity}</TableCell>
                  <TableCell align="right">
                    <b>{l.remainingQuantity}</b>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}
    </Paper>
  );
}
