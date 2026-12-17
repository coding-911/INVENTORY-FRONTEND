import {
  Alert,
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
import { StatusChip } from "../common/DetailList";
import {
  DEFAULT_PAGE_SIZE,
  clearedSearch,
  hasFilters,
  nextSearch,
  useListSort,
} from "../common/lists";
import { FilterBar, ListRow, ListTable, LongCell, type ListColumn } from "../common/ListTable";
import { STOCK_HUB } from "../common/menu";
import { HubTabs, PageHeader } from "../common/PageHeader";
import { today } from "../common/work";
import { ProjectPicker } from "../project/ProjectPicker";
import { useProject } from "../project/projects";
import {
  EQUIPMENT_PATH,
  EQUIPMENT_STATUSES,
  equipmentStatusLabel,
  equipmentStatusTone,
  MIN_SERIAL_SEARCH,
  serialLabel,
} from "./equipment";
import {
  basisLabel,
  EXPIRING_CHOICES,
  NOTICE_DAYS,
  toWarrantyQuery,
  useWarrantyList,
  warrantyState,
} from "./warranties";

// 보증 상태·만료일을 시리얼 바로 뒤에 둔다(좁은 화면에서도 먼저 보이게).
const COLUMNS: ListColumn[] = [
  { label: "시리얼", sort: "serialNo" },
  { label: "보증" },
  { label: "만료일", sort: "endDate" },
  { label: "시작일", sort: "startDate" },
  { label: "Item Code", sort: "itemCode" },
  { label: "제품명", sort: "productName" },
  { label: "장비 상태" },
  { label: "납품처" },
  { label: "프로젝트" },
  { label: "시작 기준" },
  { label: "이어받은 장비" },
];

/**
 * S-47 보증 목록. 만료일이 다가오거나 보증이 미확인인 장비를 찾는다. 보증 기록이 없는 장비도 미확인으로 나온다.
 * 기본 정렬은 만료일이 이른 것부터(만료일 모름은 뒤). "만료 임박 30일"은 만료 알림과 같은 목록(납품 완료·임시
 * 설치 장비)이고, 여러 대를 알린 만료 알림이 이 조건으로 연다. 행을 누르면 장비 상세(S-46)의 보증으로 간다.
 */
export function WarrantyListScreen() {
  const [search, setSearch] = useSearchParams();
  const query = toWarrantyQuery(search);
  const list = useWarrantyList(query);
  const project = useProject(query.projectId ?? "");
  const [serialNo, setSerialNo] = useState(search.get("serialNo") ?? "");
  const [tooShort, setTooShort] = useState(false);
  const statuses = query.equipmentStatus ?? [];
  const sort = useListSort(COLUMNS, "endDate,asc");
  const now = today();

  function update(changes: Record<string, string | string[] | undefined>, keepPage = false) {
    setSearch(nextSearch(search, changes, keepPage));
  }

  function submit() {
    const value = serialNo.trim();
    if (value && value.length < MIN_SERIAL_SEARCH) {
      setTooShort(true);
      return;
    }
    setTooShort(false);
    update({ serialNo: value || undefined });
  }

  function sortBy(field: string) {
    // 날짜 열은 최근 것부터지만, 만료일은 곧 끝나는 것부터 본다.
    if (field === "endDate" && sort.field !== field) update({ sort: "endDate,asc" });
    else sort.onSort(field);
  }

  function clear() {
    setSerialNo("");
    setTooShort(false);
    setSearch(clearedSearch(search));
  }

  return (
    <Box>
      <PageHeader title="보증" />
      <HubTabs hub={STOCK_HUB} />

      <FilterBar onSubmit={submit} onClear={hasFilters(search) ? clear : undefined}>
        <TextField
          label="시리얼"
          value={serialNo}
          onChange={(e) => setSerialNo(e.target.value)}
          error={tooShort}
          helperText={tooShort ? `${MIN_SERIAL_SEARCH}자 이상 넣어 주세요` : undefined}
        />
        <FormControl sx={{ minWidth: 130 }}>
          <InputLabel id="warranty-status-filter">보증</InputLabel>
          <Select
            labelId="warranty-status-filter"
            label="보증"
            value={query.status ?? ""}
            onChange={(e) => update({ status: e.target.value || undefined })}
          >
            <MenuItem value="">전체</MenuItem>
            <MenuItem value="CONFIRMED">확인됨</MenuItem>
            <MenuItem value="UNKNOWN">미확인</MenuItem>
          </Select>
        </FormControl>
        <FormControl sx={{ minWidth: 150 }}>
          <InputLabel id="expiring-filter">만료 임박</InputLabel>
          <Select
            labelId="expiring-filter"
            label="만료 임박"
            value={query.expiringWithinDays?.toString() ?? ""}
            onChange={(e) => update({ expiringWithinDays: e.target.value || undefined })}
          >
            <MenuItem value="">전체</MenuItem>
            {[...new Set([...EXPIRING_CHOICES, query.expiringWithinDays ?? NOTICE_DAYS])]
              .sort((a, b) => a - b)
              .map((days) => (
                <MenuItem key={days} value={days.toString()}>
                  {days}일 안
                </MenuItem>
              ))}
          </Select>
        </FormControl>
        <TextField
          label="만료일부터"
          type="date"
          value={query.endDateFrom ?? ""}
          onChange={(e) => update({ endDateFrom: e.target.value || undefined })}
          slotProps={{ inputLabel: { shrink: true } }}
        />
        <TextField
          label="만료일까지"
          type="date"
          value={query.endDateTo ?? ""}
          onChange={(e) => update({ endDateTo: e.target.value || undefined })}
          slotProps={{ inputLabel: { shrink: true } }}
        />
        <FormControl sx={{ minWidth: 160, maxWidth: 320 }}>
          <InputLabel id="equipment-status-filter">장비 상태</InputLabel>
          <Select<string[]>
            multiple
            labelId="equipment-status-filter"
            label="장비 상태"
            value={statuses}
            onChange={(e) => {
              const value = e.target.value;
              update({ equipmentStatus: typeof value === "string" ? value.split(",") : value });
            }}
            renderValue={(values) => values.map(equipmentStatusLabel).join(", ")}
          >
            {EQUIPMENT_STATUSES.filter((s) => s.value !== "RECEIPT_CANCELLED").map((s) => (
              <MenuItem key={s.value} value={s.value}>
                <Checkbox size="small" checked={statuses.includes(s.value)} />
                <ListItemText primary={s.label} />
              </MenuItem>
            ))}
          </Select>
        </FormControl>
        <ProjectPicker
          anyStatus
          noStock
          value={query.projectId ? (project.data ?? { id: query.projectId }) : null}
          onChange={(p) => update({ projectId: p?.id })}
        />
        <FormControl sx={{ minWidth: 150 }}>
          <InputLabel id="inherited-filter">이어받은 보증</InputLabel>
          <Select
            labelId="inherited-filter"
            label="이어받은 보증"
            value={query.inherited === undefined ? "" : String(query.inherited)}
            onChange={(e) => update({ inherited: e.target.value || undefined })}
          >
            <MenuItem value="">전체</MenuItem>
            <MenuItem value="true">이어받은 것만</MenuItem>
            <MenuItem value="false">이어받지 않은 것만</MenuItem>
          </Select>
        </FormControl>
      </FilterBar>

      {query.expiringWithinDays !== undefined && (
        <Alert severity="info" sx={{ mb: 2 }}>
          납품 완료·임시 설치 장비 중 오늘부터 {query.expiringWithinDays}일 안에 보증이 끝나는
          것입니다.
        </Alert>
      )}

      <ListTable
        label="보증 목록"
        columns={COLUMNS}
        query={list}
        rowCount={list.data?.items?.length ?? 0}
        empty="조건에 맞는 장비가 없습니다."
        sort={{ ...sort, onSort: sortBy }}
        pagination={{
          count: list.data?.totalCount ?? 0,
          page: query.page ?? 1,
          size: query.size ?? DEFAULT_PAGE_SIZE,
          onChange: (changes) => update(changes, !!changes.page),
        }}
      >
        {list.data?.items?.map((w) => {
          const e = w.equipment;
          const state = warrantyState(w, now);
          return (
            <ListRow key={e?.id} to={`${EQUIPMENT_PATH}/${e?.id}`}>
              <TableCell>
                <Link to={`${EQUIPMENT_PATH}/${e?.id}`}>{serialLabel(e?.serialNo)}</Link>
              </TableCell>
              <TableCell>
                <StatusChip label={state.label} tone={state.tone} />
              </TableCell>
              <TableCell>{w.endDate ?? ""}</TableCell>
              <TableCell>{w.startDate ?? ""}</TableCell>
              <TableCell>{e?.product?.itemCode}</TableCell>
              <LongCell text={e?.product?.productName} />
              <TableCell>
                <StatusChip
                  label={equipmentStatusLabel(e?.status)}
                  tone={equipmentStatusTone(e?.status)}
                />
              </TableCell>
              <TableCell>{e?.deliveredPartner?.partnerName ?? ""}</TableCell>
              <LongCell text={e?.project?.projectName} />
              <TableCell>{basisLabel(w.basis)}</TableCell>
              <TableCell>
                {w.inheritedFrom && (
                  <Link to={`${EQUIPMENT_PATH}/${w.inheritedFrom.equipmentId}`}>
                    {serialLabel(w.inheritedFrom.serialNo)}
                  </Link>
                )}
              </TableCell>
            </ListRow>
          );
        })}
      </ListTable>
    </Box>
  );
}
