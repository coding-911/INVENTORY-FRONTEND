import {
  Box,
  Button,
  Checkbox,
  FormControl,
  InputLabel,
  ListItemText,
  MenuItem,
  Select,
  TableCell,
} from "@mui/material";
import { Link, useSearchParams } from "react-router";
import { Can } from "../../auth/can";
import {
  DEFAULT_PAGE_SIZE,
  formatDateTime,
  nextSearch,
  hasFilters,
  clearedSearch,
} from "../common/lists";
import { ownerLabel } from "../inventory/inventory";
import { ProductPicker } from "../product/ProductPicker";
import { useProduct } from "../product/products";
import { ProjectPicker } from "../project/ProjectPicker";
import { useProject } from "../project/projects";
import { LoanPicker } from "../loan/LoanPicker";
import { useLoan } from "../loan/loans";
import {
  ALLOCATION_NEW_PATH,
  ALLOCATION_SOURCES,
  ALLOCATION_STATUSES,
  allocationPath,
  targetLabel,
  targetPath,
  allocationStatusLabel,
  allocationStatusText,
  allocationStatusTone,
  toAllocationQuery,
  useAllocationList,
} from "./allocations";
import { HubTabs, PageHeader } from "../common/PageHeader";
import { StatusChip } from "../common/DetailList";
import { FilterBar, ListTable, ListRow } from "../common/ListTable";
import { PROJECT_HUB } from "../common/menu";
import { AllocationSourceText, AllocationSummaryLine } from "./AllocationParts";

const COLUMNS = [
  { label: "배정 일시", sort: "createdAt" },
  { label: "배정 대상", sort: "projectCode" },
  { label: "Item Code", sort: "itemCode" },
  { label: "제품명" },
  { label: "출처" },
  { label: "소유" },
  { label: "장비" },
  { label: "배정" },
  { label: "소진·전환" },
  { label: "남은 수량" },
  { label: "상태" },
];

/**
 * S-50 배정 현황. 프로젝트·차입 상환(대차 문서)·제품·상태·출처로 배정을 찾는다. 상태를 고르지 않으면 활성만 본다. 조건은 주소에 담는다.
 * 표 위에 조건에 맞는 활성 배정의 남은 수량을 출처별로 보인다(상태 조건과 상관없이 활성만).
 * 배정 일시를 누르면 상세(이력, 수량 바꾸기·옮기기·해제)로 간다.
 */
export function AllocationListScreen() {
  const [search, setSearch] = useSearchParams();
  const query = toAllocationQuery(search);
  const list = useAllocationList(query);
  // 주소의 id로 고르기 칸에 보일 이름을 가져온다.
  const project = useProject(query.projectId ?? "");
  const loan = useLoan(query.loanDocumentId ?? "");
  const product = useProduct(query.productId ?? "", !!query.productId);
  const statuses = query.status ?? [];
  const [sortField, sortDir] = (query.sort?.[0] ?? "createdAt,desc").split(",");

  function update(changes: Record<string, string | string[] | undefined>, keepPage = false) {
    setSearch(nextSearch(search, changes, keepPage));
  }

  function sortBy(field: string) {
    const dir = sortField === field && sortDir !== "desc" ? "desc" : "asc";
    update({ sort: `${field},${dir}` });
  }

  const newSearch = new URLSearchParams();
  if (query.projectId) newSearch.set("projectId", query.projectId);
  if (query.loanDocumentId) newSearch.set("loanDocumentId", query.loanDocumentId);
  if (query.productId) newSearch.set("productId", query.productId);

  return (
    <Box>
      <PageHeader
        title="배정 현황"
        actions={
          <Can need="STOCK_OPERATE">
            <Button
              variant="contained"
              component={Link}
              to={`${ALLOCATION_NEW_PATH}${newSearch.size ? `?${newSearch}` : ""}`}
            >
              배정하기
            </Button>
          </Can>
        }
      />
      <HubTabs hub={PROJECT_HUB} />

      <FilterBar onClear={hasFilters(search) ? () => setSearch(clearedSearch(search)) : undefined}>
        <ProjectPicker
          anyStatus
          noStock
          value={query.projectId ? (project.data ?? { id: query.projectId }) : null}
          onChange={(p) => update({ projectId: p?.id })}
        />
        <LoanPicker
          label="차입 상환"
          direction="IN"
          value={
            query.loanDocumentId
              ? (loan.data ?? { id: query.loanDocumentId, direction: "IN" })
              : null
          }
          onChange={(l) => update({ loanDocumentId: l?.id })}
        />
        <ProductPicker
          includeInactive
          value={query.productId ? (product.data ?? { id: query.productId }) : null}
          onChange={(p) => update({ productId: p?.id })}
        />
        <FormControl sx={{ minWidth: 160 }}>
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
            renderValue={(values) => values.map(allocationStatusLabel).join(", ")}
          >
            {ALLOCATION_STATUSES.map((s) => (
              <MenuItem key={s.value} value={s.value}>
                <Checkbox size="small" checked={statuses.includes(s.value)} />
                <ListItemText primary={s.label} />
              </MenuItem>
            ))}
          </Select>
        </FormControl>
        <FormControl sx={{ minWidth: 140 }}>
          <InputLabel id="source-filter">출처</InputLabel>
          <Select
            labelId="source-filter"
            label="출처"
            value={query.sourceType ?? ""}
            onChange={(e) => update({ sourceType: e.target.value || undefined })}
          >
            <MenuItem value="">전체</MenuItem>
            {ALLOCATION_SOURCES.map((s) => (
              <MenuItem key={s.value} value={s.value}>
                {s.label}
              </MenuItem>
            ))}
          </Select>
        </FormControl>
      </FilterBar>
      <Box sx={{ mb: 1 }}>
        <AllocationSummaryLine summary={list.data?.summary} />
      </Box>

      <ListTable
        label="배정 목록"
        columns={COLUMNS}
        query={list}
        rowCount={list.data?.items?.length ?? 0}
        empty="조건에 맞는 배정이 없습니다."
        sort={{
          field: sortField,
          dir: sortDir === "desc" ? "desc" : "asc",
          onSort: sortBy,
        }}
        pagination={{
          count: list.data?.totalCount ?? 0,
          page: query.page ?? 1,
          size: query.size ?? DEFAULT_PAGE_SIZE,
          onChange: (changes) => update(changes, !!changes.page),
        }}
      >
        {list.data?.items?.map((a) => (
          <ListRow key={a.id} to={allocationPath(a.id!)}>
            <TableCell>
              <Link to={allocationPath(a.id!)}>{formatDateTime(a.createdAt)}</Link>
            </TableCell>
            <TableCell>
              <Link to={targetPath(a.target)}>{targetLabel(a.target)}</Link>
            </TableCell>
            <TableCell>{a.product?.itemCode}</TableCell>
            <TableCell>{a.product?.productName}</TableCell>
            <TableCell>
              <AllocationSourceText allocation={a} />
            </TableCell>
            <TableCell>{ownerLabel(a.ownerType, a.ownerPartner?.partnerName)}</TableCell>
            <TableCell>{a.equipment ? (a.equipment.serialNo ?? "미확인") : ""}</TableCell>
            <TableCell>{a.quantity}</TableCell>
            <TableCell>{a.consumedQuantity}</TableCell>
            <TableCell>{a.remainingQuantity}</TableCell>
            <TableCell>
              <StatusChip label={allocationStatusText(a)} tone={allocationStatusTone(a.status)} />
            </TableCell>
          </ListRow>
        ))}
      </ListTable>
    </Box>
  );
}
