import {
  Alert,
  Box,
  Button,
  Checkbox,
  FormControl,
  InputLabel,
  ListItemText,
  MenuItem,
  Select,
  TableCell,
  TextField,
} from "@mui/material";
import { useEffect, useState } from "react";
import { Link, useLocation, useNavigationType, useSearchParams } from "react-router";
import { useCan } from "../../auth/can";
import { useMe } from "../../auth/me";
import { StatusChip } from "../common/DetailList";
import { DateFilter } from "../common/DateFilter";
import {
  DEFAULT_PAGE_SIZE,
  clearedSearch,
  hasFilters,
  nextSearch,
  useListSort,
} from "../common/lists";
import { FilterBar, ListRow, ListTable, LongCell, type ListColumn } from "../common/ListTable";
import { PageHeader } from "../common/PageHeader";
import { today } from "../common/work";
import { PartnerPicker } from "../partner/PartnerPicker";
import { usePartner } from "../partner/partners";
import { ProjectPicker } from "../project/ProjectPicker";
import { useProject } from "../project/projects";
import {
  EQUIPMENT_PATH,
  EQUIPMENT_STATUSES,
  equipmentStatusLabel,
  equipmentStatusHelp,
  equipmentStatusTone,
  MIN_SERIAL_SEARCH,
  serialLabel,
  useSerialSearch,
} from "./equipment";
import {
  basisLabel,
  EXPIRING_CHOICES,
  NOTICE_DAYS,
  toWarrantyQuery,
  useWarrantyList,
  warrantyHolder,
  warrantyState,
  type Warranty,
} from "./warranties";
import { WarrantyBulkDialog, type BulkResult } from "./WarrantyBulkDialog";

// 보증 상태·만료일을 시리얼 바로 뒤에 둔다(좁은 화면에서도 먼저 보이게).
const COLUMNS: ListColumn[] = [
  { label: "시리얼", sort: "serialNo" },
  { label: "보증" },
  // 날짜지만 곧 끝나는 것부터 본다.
  { label: "만료일", sort: "endDate", firstDir: "asc" },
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
 * 설치 장비)이고, 여러 대를 알린 만료 알림이 이 조건으로 연다. 납품처·프로젝트로도 찾는다. 보증 칩은 고객에게 있는 장비만
 * 보증 중·만료 임박으로 보이고, 고객에게 없거나 교체된 장비는 회색이다(미확인·만료는 그대로). 행을 누르면 장비 상세(S-46)의 보증으로 간다.
 * STOCK_OPERATE면 장비를 골라 같은 보증을 한 번에 넣는다(행마다 상세로 들어가지 않게). 고른 것은 쪽을 넘겨도 남고,
 * 장비 상세에 다녀와도("← "·뒤로 가기) 남는다. 메뉴 등으로 새로 열면 비운다.
 */
export function WarrantyListScreen() {
  const [search, setSearch] = useSearchParams();
  const query = toWarrantyQuery(search);
  const list = useWarrantyList(query);
  const project = useProject(query.projectId ?? "");
  const partner = usePartner(query.deliveredPartnerId ?? "", !!query.deliveredPartnerId);
  const serialNo = useSerialSearch();
  const statuses = query.equipmentStatus ?? [];
  const sort = useListSort(COLUMNS, "endDate,asc", serialNo.changes);
  const now = today();
  const canEdit = useCan("STOCK_OPERATE");
  // 장비 id → 고른 때의 보증. 넣을 때는 대화상자가 장비마다 새로 읽은 값을 쓴다.
  const [picked, setPicked] = usePicked();
  const [bulk, setBulk] = useState({ open: false, key: 0 });
  const [result, setResult] = useState<BulkResult | null>(null);
  const items = list.data?.items ?? [];
  const idOf = (w: Warranty) => w.equipment?.id ?? "";
  const allPicked = items.length > 0 && items.every((w) => picked.has(idOf(w)));
  function toggle(rows: Warranty[], on: boolean) {
    setPicked((before) => {
      const next = new Map(before);
      for (const w of rows) {
        if (on) next.set(idOf(w), w);
        else next.delete(idOf(w));
      }
      return next;
    });
  }
  const columns: ListColumn[] = canEdit
    ? [
        {
          key: "pick",
          label: (
            <Checkbox
              checked={allPicked}
              indeterminate={!allPicked && items.some((w) => picked.has(idOf(w)))}
              onChange={(e) => toggle(items, e.target.checked)}
              slotProps={{ input: { "aria-label": "이 쪽 장비 모두 고르기" } }}
            />
          ),
        },
        ...COLUMNS,
      ]
    : COLUMNS;

  function update(changes: Record<string, string | string[] | undefined>, keepPage = false) {
    setSearch(
      nextSearch(search, keepPage ? changes : { ...serialNo.changes, ...changes }, keepPage),
      { flushSync: true },
    );
  }

  return (
    <Box>
      <PageHeader
        title="보증"
        actions={
          canEdit && (
            <Button
              variant="contained"
              disabled={picked.size === 0}
              onClick={() => {
                setResult(null);
                setBulk((b) => ({ open: true, key: b.key + 1 }));
              }}
            >
              고른 장비에 보증 넣기 ({picked.size}대)
            </Button>
          )
        }
      />
      {result && <BulkResultAlert result={result} onClose={() => setResult(null)} />}
      {bulk.key > 0 && (
        <WarrantyBulkDialog
          key={bulk.key}
          open={bulk.open}
          targets={[...picked.values()]}
          onClose={() => setBulk((b) => ({ ...b, open: false }))}
          onDone={(done) => {
            setBulk((b) => ({ ...b, open: false }));
            setResult(done);
            // 실패한 장비만 고른 채로 남겨 다시 넣을 수 있게 한다.
            setPicked((before) => {
              const failed = new Set(done.failed.map((f) => f.equipmentId));
              return new Map([...before].filter(([id]) => failed.has(id)));
            });
          }}
        />
      )}

      <FilterBar
        onSubmit={() => serialNo.check() && update({})}
        onClear={hasFilters(search) ? () => setSearch(clearedSearch(search)) : undefined}
      >
        <TextField
          label="시리얼"
          value={serialNo.text}
          onChange={(e) => serialNo.setText(e.target.value)}
          error={serialNo.tooShort}
          helperText={serialNo.tooShort ? `${MIN_SERIAL_SEARCH}자 이상 넣어 주세요` : undefined}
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
        <DateFilter
          label="만료일부터"
          value={query.endDateFrom}
          onChange={(date) => update({ endDateFrom: date || undefined })}
        />
        <DateFilter
          label="만료일까지"
          value={query.endDateTo}
          onChange={(date) => update({ endDateTo: date || undefined })}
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
        <PartnerPicker
          label="납품처"
          preferRole="CUSTOMER"
          value={
            query.deliveredPartnerId ? (partner.data ?? { id: query.deliveredPartnerId }) : null
          }
          onChange={(p) => update({ deliveredPartnerId: p?.id })}
        />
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
        columns={columns}
        query={list}
        rowCount={list.data?.items?.length ?? 0}
        empty="조건에 맞는 장비가 없습니다."
        sort={sort}
        pagination={{
          count: list.data?.totalCount ?? 0,
          page: query.page ?? 1,
          size: query.size ?? DEFAULT_PAGE_SIZE,
          onChange: (changes) => update(changes, !!changes.page),
        }}
      >
        {list.data?.items?.map((w) => {
          const e = w.equipment;
          // 고객에게 없는 장비·교체로 보증을 넘긴 장비는 만료 임박을 알리지 않는다. 미확인·만료는 보증 필터와 맞게 그대로
          // 보인다. 판정은 장비 상세·거래처 상세와 같다(warrantyHolder).
          const state = warrantyState(w, now, warrantyHolder(e));
          return (
            <ListRow key={e?.id} to={`${EQUIPMENT_PATH}/${e?.id}`}>
              {canEdit && (
                <TableCell
                  padding="checkbox"
                  // 칸 어디를 눌러도 고르기만 바뀌고, 줄을 누른 것으로 보아 상세로 가지 않는다.
                  onClick={(event) => {
                    event.stopPropagation();
                    // 체크박스를 누른 것은 onChange가 바꾼다.
                    if (event.target instanceof HTMLInputElement) return;
                    toggle([w], !picked.has(idOf(w)));
                  }}
                >
                  <Checkbox
                    checked={picked.has(idOf(w))}
                    onChange={(event) => toggle([w], event.target.checked)}
                    slotProps={{ input: { "aria-label": `${serialLabel(e?.serialNo)} 고르기` } }}
                  />
                </TableCell>
              )}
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
                  description={equipmentStatusHelp(e?.status)}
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

/** 사람마다 따로 둔다. 같은 탭에서 다음 사람이 로그인해도 앞사람이 고른 것이 나오지 않는다. */
const pickedKey = (userId: string) => `warrantyPicked.${userId}`;

function readPicked(userId: string): Map<string, Warranty> {
  try {
    const value: unknown = JSON.parse(sessionStorage.getItem(pickedKey(userId)) ?? "[]");
    if (!Array.isArray(value)) return new Map();
    return new Map(
      value.filter(
        (entry): entry is [string, Warranty] =>
          Array.isArray(entry) &&
          typeof entry[0] === "string" &&
          !!entry[1] &&
          typeof entry[1] === "object",
      ),
    );
  } catch {
    return new Map();
  }
}

/**
 * 고른 장비. 장비 상세에 다녀오면 이 화면을 새로 그리므로 탭(sessionStorage)에 둔다. history state에는 두지 않는다: "← "
 * 링크는 새 기록으로 돌아와 읽을 수 없고, 고를 때마다 기록을 바꾸면 치고 아직 검색하지 않은 시리얼이 지워진다. 돌아온 것
 * (뒤로 가기·"← ")일 때만 되살리고, 새로 열면 비운다.
 */
function usePicked() {
  const userId = useMe().data?.id ?? "";
  const { state } = useLocation();
  const returned =
    useNavigationType() === "POP" || (!!state && typeof state === "object" && "goingBack" in state);
  const picks = useState(() => (returned ? readPicked(userId) : new Map<string, Warranty>()));
  const picked = picks[0];
  useEffect(() => {
    try {
      sessionStorage.setItem(pickedKey(userId), JSON.stringify([...picked]));
    } catch {
      // 저장하지 못해도 이 화면에 있는 동안은 쓴다.
    }
  }, [picked, userId]);
  return picks;
}

/** 여러 대에 넣은 결과. 넣은 대수와, 못 넣은 장비의 시리얼·까닭을 보인다. */
function BulkResultAlert({ result, onClose }: { result: BulkResult; onClose: () => void }) {
  return (
    <Alert severity={result.failed.length ? "warning" : "success"} onClose={onClose} sx={{ mb: 2 }}>
      <Box>{result.done}대에 보증을 넣었습니다.</Box>
      {result.failed.length > 0 && (
        <>
          <Box sx={{ mt: 1 }}>
            {result.failed.length}대는 넣지 못했습니다. 고친 뒤 다시 넣을 수 있게 골라 둡니다.
          </Box>
          <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
            {result.failed.map((f) => (
              <li key={f.equipmentId}>
                {f.serial}: {f.reason}
              </li>
            ))}
          </Box>
        </>
      )}
    </Alert>
  );
}
