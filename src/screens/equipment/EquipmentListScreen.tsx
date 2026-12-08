import {
  Box,
  Checkbox,
  FormControl,
  InputLabel,
  ListItemText,
  MenuItem,
  Select,
  TableCell,
  TextField,
} from "@mui/material";
import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { DEFAULT_PAGE_SIZE, nextSearch, hasFilters, clearedSearch } from "../common/lists";
import { ownerLabel } from "../inventory/inventory";
import {
  EQUIPMENT_PATH,
  EQUIPMENT_STATUSES,
  equipmentStatusLabel,
  equipmentStatusTone,
  MIN_SERIAL_SEARCH,
  serialLabel,
  toEquipmentQuery,
  useEquipmentList,
} from "./equipment";
import { FilterBar, ListTable, ListRow } from "../common/ListTable";
import { StatusChip } from "../common/DetailList";
import { HubTabs, PageHeader } from "../common/PageHeader";
import { STOCK_HUB } from "../common/menu";

const COLUMNS = [
  { label: "시리얼", sort: "serialNo" },
  { label: "Item Code", sort: "itemCode" },
  { label: "제품명", sort: "productName" },
  { label: "상태", sort: "status" },
  { label: "현재 위치" },
  { label: "소유" },
  { label: "납품처" },
  { label: "마지막 처리일", sort: "lastEventDate" },
];

/**
 * S-45 장비 목록. 시리얼 일부(3자 이상, 대소문자 무시)와 상태로 장비를 찾는다. 조건은 주소에 담는다.
 */
export function EquipmentListScreen() {
  const [search, setSearch] = useSearchParams();
  const query = toEquipmentQuery(search);
  const list = useEquipmentList(query);
  const [serialNo, setSerialNo] = useState(search.get("serialNo") ?? "");
  const [tooShort, setTooShort] = useState(false);
  const statuses = query.status ?? [];
  const [sortField, sortDir] = (query.sort?.[0] ?? "itemCode,asc").split(",");

  function update(changes: Record<string, string | string[] | undefined>, keepPage = false) {
    setSearch(nextSearch(search, changes, keepPage));
  }

  function submit() {
    const value = serialNo.trim();
    // 서버도 1~2자는 받지 않는다(시리얼 인덱스가 3글자 조각으로 찾는다).
    if (value && value.length < MIN_SERIAL_SEARCH) {
      setTooShort(true);
      return;
    }
    setTooShort(false);
    update({ serialNo: value || undefined });
  }

  function sortBy(field: string) {
    const dir = sortField === field && sortDir !== "desc" ? "desc" : "asc";
    update({ sort: `${field},${dir}` });
  }

  return (
    <Box>
      <PageHeader title="장비" />
      <HubTabs hub={STOCK_HUB} />

      <FilterBar
        onSubmit={submit}
        onClear={hasFilters(search) ? () => setSearch(clearedSearch(search)) : undefined}
      >
        <TextField
          label="시리얼"
          value={serialNo}
          onChange={(e) => setSerialNo(e.target.value)}
          error={tooShort}
          helperText={tooShort ? `${MIN_SERIAL_SEARCH}자 이상 넣어 주세요` : undefined}
        />
        <FormControl sx={{ minWidth: 180, maxWidth: 360 }}>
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
            renderValue={(values) => values.map(equipmentStatusLabel).join(", ")}
          >
            {EQUIPMENT_STATUSES.map((s) => (
              <MenuItem key={s.value} value={s.value}>
                <Checkbox size="small" checked={statuses.includes(s.value)} />
                <ListItemText primary={s.label} />
              </MenuItem>
            ))}
          </Select>
        </FormControl>
        <FormControl sx={{ minWidth: 150 }}>
          <InputLabel id="serial-status-filter">시리얼 확인</InputLabel>
          <Select
            labelId="serial-status-filter"
            label="시리얼 확인"
            value={query.serialStatus ?? ""}
            onChange={(e) => update({ serialStatus: e.target.value || undefined })}
          >
            <MenuItem value="">전체</MenuItem>
            <MenuItem value="CONFIRMED">확인됨</MenuItem>
            <MenuItem value="UNKNOWN">미확인</MenuItem>
          </Select>
        </FormControl>
      </FilterBar>

      <ListTable
        label="장비 목록"
        columns={COLUMNS}
        query={list}
        rowCount={list.data?.items?.length ?? 0}
        empty="조건에 맞는 장비가 없습니다."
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
        {list.data?.items?.map((e) => (
          <ListRow key={e.id} to={`${EQUIPMENT_PATH}/${e.id}`}>
            <TableCell>
              <Link to={`${EQUIPMENT_PATH}/${e.id}`}>{serialLabel(e.serialNo)}</Link>
            </TableCell>
            <TableCell>{e.product?.itemCode}</TableCell>
            <TableCell>{e.product?.productName}</TableCell>
            <TableCell>
              <StatusChip
                label={equipmentStatusLabel(e.status)}
                tone={equipmentStatusTone(e.status)}
              />
            </TableCell>
            <TableCell>
              {e.currentLocation
                ? `${e.currentLocation.locationCode} ${e.currentLocation.locationName}`
                : ""}
            </TableCell>
            <TableCell>{ownerLabel(e.ownerType, e.ownerPartner?.partnerName)}</TableCell>
            <TableCell>{e.deliveredPartner?.partnerName ?? ""}</TableCell>
            <TableCell>{e.lastEventDate}</TableCell>
          </ListRow>
        ))}
      </ListTable>
    </Box>
  );
}
