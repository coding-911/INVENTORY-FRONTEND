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
  formatQuantity,
  nextSearch,
  hasFilters,
  clearedSearch,
  useListSort,
} from "../common/lists";
import { serialLabel } from "../equipment/equipment";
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
  allocationStatusHelp,
  allocationStatusText,
  allocationStatusTone,
  toAllocationQuery,
  useAllocationList,
} from "./allocations";
import { PageHeader } from "../common/PageHeader";
import { StatusChip } from "../common/DetailList";
import { FilterBar, ListTable, ListRow, LongCell, type ListColumn } from "../common/ListTable";
import { AllocationSourceText, AllocationSummaryLine } from "./AllocationParts";

const COLUMNS: ListColumn[] = [
  { label: "배정한 때", sort: "createdAt", kind: "date" },
  { label: "배정 대상", sort: "projectCode" },
  { label: "상태" },
  { label: "Item Code", sort: "itemCode", kind: "code" },
  { label: "제품명" },
  { label: "배정", numeric: true },
  // 머리를 접을 때 가운뎃점에서 끊기지 않게 한다.
  {
    label: (
      <Box component="span" sx={{ whiteSpace: "nowrap" }}>
        소진·전환
      </Box>
    ),
    key: "consumed",
    numeric: true,
  },
  { label: "남은 수량", numeric: true },
  { label: "출처" },
  { label: "소유" },
  { label: "장비", kind: "code" },
];

/**
 * S-50 배정 현황. 프로젝트·차입 상환(대차 문서)·제품·상태·출처로 배정을 찾는다. 상태를 고르지 않으면 활성만 본다. 조건은 주소에 담는다.
 * 표 위에 조건에 맞는 활성 배정의 남은 수량을 출처별로 보인다(상태 조건과 상관없이 활성만).
 * 줄을 누르면 상세(이력, 수량 바꾸기·옮기기·해제)로 간다.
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
  const sort = useListSort(COLUMNS, "createdAt,desc");

  function update(changes: Record<string, string | string[] | undefined>, keepPage = false) {
    setSearch(nextSearch(search, changes, keepPage));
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
        sort={sort}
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
            <LongCell text={targetLabel(a.target)}>
              <Link to={targetPath(a.target)}>{targetLabel(a.target)}</Link>
            </LongCell>
            <TableCell>
              <StatusChip
                label={allocationStatusText(a)}
                tone={allocationStatusTone(a.status)}
                description={allocationStatusHelp(a)}
              />
            </TableCell>
            <TableCell>{a.product?.itemCode}</TableCell>
            <LongCell text={a.product?.productName} />
            <TableCell>{formatQuantity(a.quantity)}</TableCell>
            <TableCell>{formatQuantity(a.consumedQuantity)}</TableCell>
            <TableCell>{formatQuantity(a.remainingQuantity)}</TableCell>
            {/* 괄호 안의 링크가 글처럼 이어지게 한다. 태블릿에서 링크가 따로 한 덩어리가 되면 괄호만 남은 줄이 생긴다. */}
            <TableCell sx={{ "&& a:only-child:not(.MuiButtonBase-root)": { display: "inline" } }}>
              <AllocationSourceText allocation={a} />
            </TableCell>
            <TableCell>{ownerLabel(a.ownerType, a.ownerPartner?.partnerName)}</TableCell>
            <TableCell>{a.equipment ? serialLabel(a.equipment.serialNo) : ""}</TableCell>
          </ListRow>
        ))}
      </ListTable>
    </Box>
  );
}
