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
import { useCan } from "../../auth/can";
import {
  DEFAULT_PAGE_SIZE,
  nextSearch,
  hasFilters,
  clearedSearch,
  useListSort,
  useSearchText,
  type ListColumn,
} from "../common/lists";
import { LocationConfirmDialog, LocationFormDialog } from "./LocationDialogs";
import type { ConfirmAction } from "./WarehouseDialogs";
import { WarehousePicker } from "./WarehousePicker";
import {
  LOCATION_TYPES,
  locationTypeLabel,
  placeOf,
  slotOf,
  toLocationQuery,
  useLocationList,
  type Location,
  type LocationSortField,
  type LocationType,
} from "./warehouses";
import { FilterBar, ListTable, LongCell } from "../common/ListTable";
import { ListEmpty } from "../common/ListEmpty";
import { MoreActions } from "../common/MoreActions";
import { StatusChip } from "../common/DetailList";

const COLUMNS: (ListColumn & { sort?: LocationSortField })[] = [
  { label: "코드", sort: "locationCode", kind: "code" },
  { label: "이름", sort: "locationName" },
  { label: "상태" },
  { label: "유형", sort: "locationType" },
  { label: "창고·상대 업체" },
  { label: "구역-랙-선반" },
  { label: "" },
];

type Action = "form" | ConfirmAction;

/** S-25 위치 탭. 창고·유형·상태로 필터한다. 삭제된 위치는 나오지 않는다. */
export function LocationTab() {
  const [search, setSearch] = useSearchParams();
  const query = toLocationQuery(search);
  const list = useLocationList(query);
  const canManage = useCan("MASTER_MANAGE");
  const keyword = useSearchText("keyword");
  const selectedTypes = query.locationType ?? [];
  const sort = useListSort(COLUMNS, "locationCode,asc", keyword.changes);
  const [target, setTarget] = useState<Location>();
  const [action, setAction] = useState<Action>();
  const [confirmAction, setConfirmAction] = useState<ConfirmAction>();

  function update(changes: Record<string, string | string[] | undefined>, keepPage = false) {
    setSearch(
      nextSearch(search, keepPage ? changes : { ...keyword.changes, ...changes }, keepPage),
    );
  }

  function start(next: Action, location: Location) {
    setTarget(location);
    setAction(next);
    if (next !== "form") setConfirmAction(next);
  }

  return (
    <Box>
      <FilterBar
        onSubmit={() => update({})}
        onClear={hasFilters(search) ? () => setSearch(clearedSearch(search)) : undefined}
      >
        <TextField
          label="위치 코드·이름"
          value={keyword.text}
          onChange={(e) => keyword.setText(e.target.value)}
        />
        <WarehousePicker
          value={query.warehouseId}
          onChange={(warehouseId) => update({ warehouseId })}
        />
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
        empty={<ListEmpty subject="위치가" />}
        sort={sort}
        pagination={{
          count: list.data?.totalCount ?? 0,
          page: query.page ?? 1,
          size: query.size ?? DEFAULT_PAGE_SIZE,
          onChange: (changes) => update(changes, !!changes.page),
        }}
      >
        {list.data?.items?.map((location) => (
          <TableRow key={location.id}>
            <TableCell>{location.locationCode}</TableCell>
            <LongCell text={location.locationName} maxWidth={240} />
            <TableCell>
              <StatusChip
                label={location.isActive ? "사용" : "사용 중지"}
                tone={location.isActive ? "positive" : "neutral"}
              />
            </TableCell>
            <TableCell>{locationTypeLabel(location.locationType)}</TableCell>
            <LongCell text={placeOf(location)} maxWidth={240} />
            <TableCell>{slotOf(location)}</TableCell>
            <TableCell align="right">
              {canManage && (
                <Stack direction="row" spacing={1} sx={{ justifyContent: "flex-end" }}>
                  <Button
                    aria-label={`${location.locationCode} 고치기`}
                    onClick={() => start("form", location)}
                  >
                    고치기
                  </Button>
                  <MoreActions
                    variant="text"
                    ariaLabel={`${location.locationCode} 더 보기`}
                    items={[
                      {
                        label: location.isActive ? "사용 중지" : "다시 사용",
                        onClick: () => start("toggle", location),
                      },
                      {
                        label: "삭제",
                        danger: true,
                        onClick: () => start("delete", location),
                        disabledReason: location.hasHistory
                          ? "기록이 있어 지울 수 없습니다. 사용 중지하세요"
                          : undefined,
                      },
                    ]}
                  />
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
