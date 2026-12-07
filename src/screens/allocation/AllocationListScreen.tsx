import {
  Alert,
  Box,
  Button,
  Checkbox,
  FormControl,
  InputLabel,
  LinearProgress,
  ListItemText,
  MenuItem,
  Select,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TablePagination,
  TableRow,
  TableSortLabel,
  Typography,
} from "@mui/material";
import { Link, useSearchParams } from "react-router";
import { errorMessage } from "../../api/errors";
import { Can } from "../../auth/can";
import { DEFAULT_PAGE_SIZE, formatDateTime, nextSearch, PAGE_SIZES } from "../common/lists";
import { ownerLabel } from "../inventory/inventory";
import { ProductPicker } from "../product/ProductPicker";
import { useProduct } from "../product/products";
import { ProjectPicker } from "../project/ProjectPicker";
import { projectLabel, PROJECTS_PATH, useProject } from "../project/projects";
import {
  ALLOCATION_NEW_PATH,
  ALLOCATION_SOURCES,
  ALLOCATION_STATUSES,
  allocationPath,
  allocationSourceLabel,
  allocationStatusLabel,
  toAllocationQuery,
  useAllocationList,
} from "./allocations";

const COLUMNS = [
  { label: "배정 일시", sort: "createdAt" },
  { label: "프로젝트", sort: "projectCode" },
  { label: "Item Code", sort: "itemCode" },
  { label: "제품명" },
  { label: "출처" },
  { label: "소유" },
  { label: "장비" },
  { label: "배정" },
  { label: "소진" },
  { label: "남은 수량" },
  { label: "상태" },
];

/**
 * S-50 배정 현황. 프로젝트·제품·상태·출처로 배정을 찾는다. 상태를 고르지 않으면 활성만 본다. 조건은 주소에 담는다.
 * 배정 일시를 누르면 상세(이력, 수량 바꾸기·옮기기·해제)로 간다.
 */
export function AllocationListScreen() {
  const [search, setSearch] = useSearchParams();
  const query = toAllocationQuery(search);
  const list = useAllocationList(query);
  // 주소의 id로 고르기 칸에 보일 이름을 가져온다.
  const project = useProject(query.projectId ?? "");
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
  if (query.productId) newSearch.set("productId", query.productId);

  return (
    <Box>
      <Stack direction="row" sx={{ mb: 2, alignItems: "center" }}>
        <Typography variant="h5" component="h1" sx={{ flexGrow: 1 }}>
          배정 현황
        </Typography>
        <Can need="STOCK_OPERATE">
          <Button
            variant="contained"
            component={Link}
            to={`${ALLOCATION_NEW_PATH}${newSearch.size ? `?${newSearch}` : ""}`}
          >
            배정하기
          </Button>
        </Can>
      </Stack>

      <Stack
        direction="row"
        spacing={2}
        sx={{ mb: 2, flexWrap: "wrap", alignItems: "flex-start" }}
        role="search"
      >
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
      </Stack>

      {list.isError && <Alert severity="error">{errorMessage(list.error)}</Alert>}
      {list.isFetching && <LinearProgress />}

      <TableContainer>
        <Table size="small" aria-label="배정 목록" sx={{ whiteSpace: "nowrap" }}>
          <TableHead>
            <TableRow>
              {COLUMNS.map((col) => (
                <TableCell key={col.label}>
                  {col.sort ? (
                    <TableSortLabel
                      active={sortField === col.sort}
                      direction={sortField === col.sort && sortDir === "desc" ? "desc" : "asc"}
                      onClick={() => sortBy(col.sort)}
                    >
                      {col.label}
                    </TableSortLabel>
                  ) : (
                    col.label
                  )}
                </TableCell>
              ))}
            </TableRow>
          </TableHead>
          <TableBody>
            {list.data?.items?.map((a) => (
              <TableRow key={a.id} hover>
                <TableCell>
                  <Link to={allocationPath(a.id!)}>{formatDateTime(a.createdAt)}</Link>
                </TableCell>
                <TableCell>
                  <Link to={`${PROJECTS_PATH}/${a.target?.project?.id}`}>
                    {projectLabel(a.target?.project)}
                  </Link>
                </TableCell>
                <TableCell>{a.product?.itemCode}</TableCell>
                <TableCell>{a.product?.productName}</TableCell>
                <TableCell>{allocationSourceLabel(a.sourceType)}</TableCell>
                <TableCell>{ownerLabel(a.ownerType, a.ownerPartner?.partnerName)}</TableCell>
                <TableCell>{a.equipment ? (a.equipment.serialNo ?? "미확인") : ""}</TableCell>
                <TableCell>{a.quantity}</TableCell>
                <TableCell>{a.consumedQuantity}</TableCell>
                <TableCell>{a.remainingQuantity}</TableCell>
                <TableCell>{allocationStatusLabel(a.status)}</TableCell>
              </TableRow>
            ))}
            {list.data?.items?.length === 0 && (
              <TableRow>
                <TableCell colSpan={COLUMNS.length}>조건에 맞는 배정이 없습니다.</TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </TableContainer>
      <TablePagination
        component="div"
        count={list.data?.totalCount ?? 0}
        page={(query.page ?? 1) - 1}
        rowsPerPage={query.size ?? DEFAULT_PAGE_SIZE}
        rowsPerPageOptions={PAGE_SIZES}
        labelRowsPerPage="한 페이지"
        onPageChange={(_, page) => update({ page: String(page + 1) }, true)}
        onRowsPerPageChange={(e) => update({ size: e.target.value })}
      />
    </Box>
  );
}
