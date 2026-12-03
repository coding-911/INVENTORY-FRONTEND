import {
  Alert,
  Box,
  Button,
  Checkbox,
  Chip,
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
  TextField,
} from "@mui/material";
import { useState, type FormEvent } from "react";
import { useSearchParams } from "react-router";
import { errorMessage } from "../../api/errors";
import { Can, useCan } from "../../auth/can";
import { DEFAULT_PAGE_SIZE, nextSearch, PAGE_SIZES } from "../common/lists";
import { LocationConfirmDialog, LocationFormDialog } from "./LocationDialogs";
import type { ConfirmAction } from "./WarehouseDialogs";
import {
  LOCATION_TYPES,
  locationTypeLabel,
  placeOf,
  slotOf,
  toLocationQuery,
  useLocationList,
  useWarehouseOptions,
  type Location,
  type LocationSortField,
  type LocationType,
} from "./warehouses";

const COLUMNS: { label: string; sort?: LocationSortField }[] = [
  { label: "코드", sort: "locationCode" },
  { label: "이름", sort: "locationName" },
  { label: "유형", sort: "locationType" },
  { label: "창고·상대 업체" },
  { label: "구역-랙-선반" },
  { label: "상태" },
  { label: "" },
];

type Action = "form" | ConfirmAction;

/** S-25 위치 탭. 창고·유형·상태로 필터한다. 삭제된 위치는 나오지 않는다. */
export function LocationTab() {
  const [search, setSearch] = useSearchParams();
  const query = toLocationQuery(search);
  const list = useLocationList(query);
  const warehouses = useWarehouseOptions();
  const canManage = useCan("MASTER_MANAGE");
  const [keyword, setKeyword] = useState(query.keyword ?? "");
  const selectedTypes = query.locationType ?? [];
  const [sortField, sortDir] = (query.sort?.[0] ?? "locationCode,asc").split(",");
  const [target, setTarget] = useState<Location>();
  const [action, setAction] = useState<Action>();
  const [confirmAction, setConfirmAction] = useState<ConfirmAction>();

  function update(changes: Record<string, string | string[] | undefined>, keepPage = false) {
    setSearch(nextSearch(search, changes, keepPage));
  }

  function submitKeyword(event: FormEvent) {
    event.preventDefault();
    update({ keyword: keyword.trim() || undefined });
  }

  function sortBy(field: LocationSortField) {
    const dir = sortField === field && sortDir !== "desc" ? "desc" : "asc";
    update({ sort: `${field},${dir}` });
  }

  function start(next: Action, location?: Location) {
    setTarget(location);
    setAction(next);
    if (next !== "form") setConfirmAction(next);
  }

  return (
    <Box>
      <Stack
        direction="row"
        spacing={2}
        sx={{ mb: 2, flexWrap: "wrap", alignItems: "center" }}
        component="form"
        role="search"
        onSubmit={submitKeyword}
      >
        <TextField
          label="위치 코드·이름"
          size="small"
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
        />
        <FormControl size="small" sx={{ minWidth: 180 }}>
          <InputLabel id="location-warehouse-filter">창고</InputLabel>
          <Select
            labelId="location-warehouse-filter"
            label="창고"
            value={
              warehouses.data?.some((w) => w.id === query.warehouseId) ? query.warehouseId : ""
            }
            onChange={(e) => update({ warehouseId: e.target.value || undefined })}
          >
            <MenuItem value="">전체</MenuItem>
            {warehouses.data?.map((w) => (
              <MenuItem key={w.id} value={w.id}>
                {`${w.warehouseCode} ${w.warehouseName}`}
              </MenuItem>
            ))}
          </Select>
        </FormControl>
        <FormControl size="small" sx={{ minWidth: 160 }}>
          <InputLabel id="location-type-filter">유형</InputLabel>
          <Select<string[]>
            multiple
            labelId="location-type-filter"
            label="유형"
            value={selectedTypes}
            onChange={(e) => {
              const value = e.target.value;
              update({ locationType: typeof value === "string" ? value.split(",") : value });
            }}
            renderValue={(types) =>
              types.map((t) => locationTypeLabel(t as LocationType)).join(", ")
            }
          >
            {LOCATION_TYPES.map((type) => (
              <MenuItem key={type.value} value={type.value}>
                <Checkbox size="small" checked={selectedTypes.includes(type.value)} />
                <ListItemText primary={type.label} />
              </MenuItem>
            ))}
          </Select>
        </FormControl>
        <FormControl size="small" sx={{ minWidth: 140 }}>
          <InputLabel id="location-active-filter">상태</InputLabel>
          <Select
            labelId="location-active-filter"
            label="상태"
            value={query.isActive === undefined ? "" : String(query.isActive)}
            onChange={(e) => update({ isActive: e.target.value || undefined })}
          >
            <MenuItem value="">전체</MenuItem>
            <MenuItem value="true">사용</MenuItem>
            <MenuItem value="false">사용 중지</MenuItem>
          </Select>
        </FormControl>
        <Button type="submit" variant="outlined">
          검색
        </Button>
        <Box sx={{ flexGrow: 1 }} />
        <Can need="MASTER_MANAGE">
          <Button variant="contained" onClick={() => start("form")}>
            위치 추가
          </Button>
        </Can>
      </Stack>

      {list.isError && <Alert severity="error">{errorMessage(list.error)}</Alert>}
      {list.isFetching && <LinearProgress />}

      <TableContainer>
        <Table size="small" aria-label="위치 목록" sx={{ whiteSpace: "nowrap" }}>
          <TableHead>
            <TableRow>
              {COLUMNS.map((col) => (
                <TableCell key={col.label}>
                  {col.sort ? (
                    <TableSortLabel
                      active={sortField === col.sort}
                      direction={sortField === col.sort && sortDir === "desc" ? "desc" : "asc"}
                      onClick={() => sortBy(col.sort!)}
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
            {list.data?.items?.map((location) => (
              <TableRow key={location.id} hover>
                <TableCell>{location.locationCode}</TableCell>
                <TableCell>{location.locationName}</TableCell>
                <TableCell>{locationTypeLabel(location.locationType)}</TableCell>
                <TableCell>{placeOf(location)}</TableCell>
                <TableCell>{slotOf(location)}</TableCell>
                <TableCell>
                  <Chip
                    size="small"
                    label={location.isActive ? "사용" : "사용 중지"}
                    color={location.isActive ? "success" : "default"}
                  />
                </TableCell>
                <TableCell align="right">
                  {canManage && (
                    <Stack direction="row" spacing={1} sx={{ justifyContent: "flex-end" }}>
                      <Button
                        size="small"
                        aria-label={`${location.locationCode} 고치기`}
                        onClick={() => start("form", location)}
                      >
                        고치기
                      </Button>
                      <Button
                        size="small"
                        aria-label={`${location.locationCode} ${location.isActive ? "사용 중지" : "다시 사용"}`}
                        onClick={() => start("toggle", location)}
                      >
                        {location.isActive ? "사용 중지" : "다시 사용"}
                      </Button>
                      <Button
                        size="small"
                        color="error"
                        aria-label={`${location.locationCode} 삭제`}
                        onClick={() => start("delete", location)}
                      >
                        삭제
                      </Button>
                    </Stack>
                  )}
                </TableCell>
              </TableRow>
            ))}
            {list.data?.items?.length === 0 && (
              <TableRow>
                <TableCell colSpan={COLUMNS.length}>조건에 맞는 위치가 없습니다.</TableCell>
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

      <LocationFormDialog
        open={action === "form"}
        location={target}
        onClose={() => setAction(undefined)}
      />
      <LocationConfirmDialog
        open={action === "toggle" || action === "delete"}
        action={confirmAction}
        location={target}
        onClose={() => setAction(undefined)}
      />
    </Box>
  );
}
