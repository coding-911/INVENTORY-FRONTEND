import {
  Box,
  Button,
  Checkbox,
  FormControlLabel,
  FormControl,
  InputLabel,
  ListItemText,
  MenuItem,
  Select,
  TableCell,
  TextField,
} from "@mui/material";
import { Link, useSearchParams } from "react-router";
import { Can, useCan } from "../../auth/can";
import {
  DEFAULT_PAGE_SIZE,
  nextSearch,
  hasFilters,
  clearedSearch,
  useListSort,
  useSearchText,
  formatQuantity,
  type ListColumn,
} from "../common/lists";
import { DateFilter } from "../common/DateFilter";
import { MoreFilters } from "../common/MoreFilters";
import { PartnerPicker } from "../partner/PartnerPicker";
import { usePartner } from "../partner/partners";
import { ProductPicker } from "../product/ProductPicker";
import { useProduct } from "../product/products";
import { ProjectPicker } from "./ProjectPicker";
import {
  DELETED_DOCUMENTS_PATH,
  DOCUMENT_STATUSES,
  documentStatusLabel,
  PROJECTS_PATH,
  projectLabel,
  toDocumentQuery,
  TRADE_DOCUMENT_NEW_PATH,
  TRADE_DOCUMENTS_PATH,
  TRADE_TYPES,
  tradeTypeLabel,
  useProject,
  useTradeDocumentList,
  type DocumentSortField,
  type TradeDocument,
  type TradeDocumentStatus,
  type TradeType,
  documentStatusTone,
  DOCUMENT_STATUS_HELP,
} from "./projects";
import { ExportButton } from "../common/ExportButton";
import { PageHeader } from "../common/PageHeader";
import { FilterBar, ListRow, ListTable, LongCell } from "../common/ListTable";
import { StatusChip } from "../common/DetailList";

const COLUMNS: (ListColumn & { sort?: DocumentSortField })[] = [
  { label: "문서번호", sort: "documentNo", kind: "code" },
  { label: "상태" },
  { label: "구분" },
  { label: "문서일", sort: "documentDate", kind: "date" },
  { label: "처리", numeric: true },
  { label: "거래처" },
  { label: "프로젝트" },
];

/**
 * "처리" 열: 품목 수량 합 중 처리한 수량(기준일 전 처리 포함). 잔량 마감한 수량이 있으면 덧붙인다. 품목이 없으면 비운다.
 * 예: "3/5", "3/5 · 마감 2".
 */
function progressText(progress?: TradeDocument["progress"]): string {
  const quantity = progress?.quantity ?? 0;
  if (quantity === 0) return "";
  const done = `${formatQuantity(progress?.fulfilledQuantity)}/${formatQuantity(quantity)}`;
  return progress?.closedQuantity
    ? `${done} · 마감 ${formatQuantity(progress.closedQuantity)}`
    : done;
}

/**
 * S-32 거래 문서 목록. 검색 조건·페이지·정렬은 주소에 담는다 (컨벤션 2절). 삭제된 문서는 나오지 않는다.
 * 프로젝트·거래처·제품은 고르기 칸으로 걸고, 다른 화면(프로젝트·거래처 상세, 진행표)에서 넘어올 때도 주소에 담겨 온다.
 * 제품·잔량·문서일은 "조건 더 보기" 안에 접어 둔다. "단가 빠진 문서만"은 금액 보기
 * 권한(COST_VIEW)이 있을 때만 보인다(RL9).
 */
export function TradeDocumentListScreen() {
  const [search, setSearch] = useSearchParams();
  const canViewCost = useCan("COST_VIEW");
  const fromSearch = toDocumentQuery(search);
  // 금액 보기 권한이 없으면 주소에 있어도 보내지 않는다(서버가 403을 준다).
  const query = canViewCost ? fromSearch : { ...fromSearch, priceMissing: undefined };
  const list = useTradeDocumentList(query);
  const documentNo = useSearchText("documentNo");
  // 주소의 id로 고르기 칸에 보일 이름을 가져온다.
  const project = useProject(query.projectId ?? "");
  const partner = usePartner(query.partnerId ?? "", !!query.partnerId);
  const product = useProduct(query.productId ?? "", !!query.productId);
  const selectedStatuses = query.status ?? [];
  const selectedTypes = query.tradeType ?? [];
  const sort = useListSort(COLUMNS, "documentDate,desc", documentNo.changes);

  function update(changes: Record<string, string | string[] | undefined>, keepPage = false) {
    setSearch(
      nextSearch(search, keepPage ? changes : { ...documentNo.changes, ...changes }, keepPage),
      { flushSync: true },
    );
  }

  return (
    <Box>
      <PageHeader
        title="거래 문서"
        actions={
          <>
            <Button component={Link} to={DELETED_DOCUMENTS_PATH} sx={{ mr: 1 }}>
              삭제된 문서
            </Button>
            <Can need="DOCUMENT_MANAGE">
              <Button variant="contained" component={Link} to={TRADE_DOCUMENT_NEW_PATH}>
                거래 문서 만들기
              </Button>
            </Can>
          </>
        }
      />

      <FilterBar
        onSubmit={() => update({})}
        onClear={hasFilters(search) ? () => setSearch(clearedSearch(search)) : undefined}
      >
        <TextField
          label="문서번호"
          value={documentNo.text}
          onChange={(e) => documentNo.setText(e.target.value)}
        />
        <FormControl sx={{ minWidth: 130 }}>
          <InputLabel id="type-filter">구분</InputLabel>
          <Select<string[]>
            multiple
            labelId="type-filter"
            label="구분"
            value={selectedTypes}
            onChange={(e) => {
              const value = e.target.value;
              update({ tradeType: typeof value === "string" ? value.split(",") : value });
            }}
            renderValue={(values) =>
              (values as TradeType[]).map((v) => tradeTypeLabel(v)).join(", ")
            }
          >
            {TRADE_TYPES.map((t) => (
              <MenuItem key={t.value} value={t.value}>
                <Checkbox size="small" checked={selectedTypes.includes(t.value)} />
                <ListItemText primary={t.label} />
              </MenuItem>
            ))}
          </Select>
        </FormControl>
        <FormControl sx={{ minWidth: 160 }}>
          <InputLabel id="status-filter">상태</InputLabel>
          <Select<string[]>
            multiple
            labelId="status-filter"
            label="상태"
            value={selectedStatuses}
            onChange={(e) => {
              const value = e.target.value;
              update({ status: typeof value === "string" ? value.split(",") : value });
            }}
            renderValue={(values) =>
              (values as TradeDocumentStatus[]).map((v) => documentStatusLabel(v)).join(", ")
            }
          >
            {DOCUMENT_STATUSES.map((s) => (
              <MenuItem key={s.value} value={s.value}>
                <Checkbox size="small" checked={selectedStatuses.includes(s.value)} />
                <ListItemText primary={s.label} />
              </MenuItem>
            ))}
          </Select>
        </FormControl>
        <ProjectPicker
          anyStatus
          value={query.projectId ? (project.data ?? { id: query.projectId }) : null}
          onChange={(p) => update({ projectId: p?.id })}
        />
        <PartnerPicker
          label="거래처"
          value={query.partnerId ? (partner.data ?? { id: query.partnerId }) : null}
          onChange={(p) => update({ partnerId: p?.id })}
        />
        {/* 금액 정보라 금액 보기 권한이 있을 때만 보인다(서버도 403, RL9). */}
        {canViewCost && (
          <FormControlLabel
            label="단가 빠진 문서만"
            control={
              <Checkbox
                checked={!!query.priceMissing}
                onChange={(e) => update({ priceMissing: e.target.checked ? "true" : undefined })}
              />
            }
          />
        )}
        <MoreFilters
          count={
            [
              query.productId,
              query.hasRemaining !== undefined,
              query.documentDateFrom,
              query.documentDateTo,
            ].filter(Boolean).length
          }
        >
          <ProductPicker
            includeInactive
            value={query.productId ? (product.data ?? { id: query.productId }) : null}
            onChange={(p) => update({ productId: p?.id })}
          />
          <FormControl sx={{ minWidth: 140 }}>
            <InputLabel id="remaining-filter">잔량</InputLabel>
            <Select
              labelId="remaining-filter"
              label="잔량"
              value={query.hasRemaining === undefined ? "" : String(query.hasRemaining)}
              onChange={(e) => update({ hasRemaining: e.target.value || undefined })}
            >
              <MenuItem value="">전체</MenuItem>
              <MenuItem value="true">잔량 있음</MenuItem>
              <MenuItem value="false">잔량 없음</MenuItem>
            </Select>
          </FormControl>
          <DateFilter
            label="문서일 부터"
            value={query.documentDateFrom}
            onChange={(date) => update({ documentDateFrom: date || undefined })}
          />
          <DateFilter
            label="문서일 까지"
            value={query.documentDateTo}
            onChange={(date) => update({ documentDateTo: date || undefined })}
          />
        </MoreFilters>
      </FilterBar>

      <ListTable
        label="거래 문서 목록"
        columns={COLUMNS}
        query={list}
        rowCount={list.data?.items?.length ?? 0}
        empty="조건에 맞는 거래 문서가 없습니다."
        actions={
          <ExportButton
            path="/api/v1/project/trade-document/line/export"
            query={query}
            label="품목 내보내기(CSV)"
            fileName="거래 문서 품목.csv"
            disabled={list.isPending}
          />
        }
        sort={sort}
        pagination={{
          count: list.data?.totalCount ?? 0,
          page: query.page ?? 1,
          size: query.size ?? DEFAULT_PAGE_SIZE,
          onChange: (changes) => update(changes, !!changes.page),
        }}
      >
        {list.data?.items?.map((doc) => (
          <ListRow key={doc.id} to={`${TRADE_DOCUMENTS_PATH}/${doc.id}`}>
            <TableCell>
              <Link to={`${TRADE_DOCUMENTS_PATH}/${doc.id}`}>
                {doc.documentNo || "(번호 없음)"}
              </Link>
            </TableCell>
            <TableCell>
              <StatusChip
                label={documentStatusLabel(doc.status)}
                tone={documentStatusTone(doc.status)}
                description={doc.status ? DOCUMENT_STATUS_HELP[doc.status] : undefined}
              />
            </TableCell>
            <TableCell>{tradeTypeLabel(doc.tradeType)}</TableCell>
            <TableCell>{doc.documentDate}</TableCell>
            <TableCell align="right">{progressText(doc.progress)}</TableCell>
            <TableCell>{doc.partner?.partnerName ?? ""}</TableCell>
            <LongCell text={projectLabel(doc.project)}>
              <Link to={`${PROJECTS_PATH}/${doc.project?.id}`}>{projectLabel(doc.project)}</Link>
            </LongCell>
          </ListRow>
        ))}
      </ListTable>
    </Box>
  );
}
