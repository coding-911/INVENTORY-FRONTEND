import {
  Box,
  Button,
  Checkbox,
  FormControl,
  InputLabel,
  ListItemText,
  MenuItem,
  Select,
  Stack,
  TableCell,
  TableRow,
  TextField,
} from "@mui/material";
import { useState } from "react";
import { useSearchParams } from "react-router";
import { Can, useCan } from "../../auth/can";
import { DEFAULT_PAGE_SIZE, nextSearch, hasFilters, clearedSearch } from "../common/lists";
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
import { FilterBar, ListTable } from "../common/ListTable";
import { StatusChip } from "../common/DetailList";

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

  function submitKeyword() {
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
      <FilterBar
        onSubmit={submitKeyword}
        actions={
          <Can need="MASTER_MANAGE">
            <Button variant="contained" onClick={() => start("form")}>
              위치 추가
            </Button>
          </Can>
        }
        onClear={
          hasFilters(search)
            ? () => {
                setKeyword("");
                setSearch(clearedSearch(search));
              }
            : undefined
        }
      >
        <TextField
          label="위치 코드·이름"
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
        />
        <FormControl sx={{ minWidth: 180 }}>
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
        <FormControl sx={{ minWidth: 160 }}>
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
        <FormControl sx={{ minWidth: 140 }}>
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
      </FilterBar>

      <ListTable
        label="위치 목록"
        columns={COLUMNS}
        query={list}
        rowCount={list.data?.items?.length ?? 0}
        empty="조건에 맞는 위치가 없습니다."
        sort={{
          field: sortField,
          dir: sortDir === "desc" ? "desc" : "asc",
          onSort: (f) => sortBy(f as LocationSortField),
        }}
        pagination={{
          count: list.data?.totalCount ?? 0,
          page: query.page ?? 1,
          size: query.size ?? DEFAULT_PAGE_SIZE,
          onChange: (changes) => update(changes, !!changes.page),
        }}
      >
        {list.data?.items?.map((location) => (
          <TableRow key={location.id} hover>
            <TableCell>{location.locationCode}</TableCell>
            <TableCell>{location.locationName}</TableCell>
            <TableCell>{locationTypeLabel(location.locationType)}</TableCell>
            <TableCell>{placeOf(location)}</TableCell>
            <TableCell>{slotOf(location)}</TableCell>
            <TableCell>
              <StatusChip
                label={location.isActive ? "사용" : "사용 중지"}
                tone={location.isActive ? "positive" : "neutral"}
              />
            </TableCell>
            <TableCell align="right">
              {canManage && (
                <Stack direction="row" spacing={1} sx={{ justifyContent: "flex-end" }}>
                  <Button
                    aria-label={`${location.locationCode} 고치기`}
                    onClick={() => start("form", location)}
                  >
                    고치기
                  </Button>
                  <Button
                    aria-label={`${location.locationCode} ${location.isActive ? "사용 중지" : "다시 사용"}`}
                    onClick={() => start("toggle", location)}
                  >
                    {location.isActive ? "사용 중지" : "다시 사용"}
                  </Button>
                  <Button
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
      </ListTable>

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
