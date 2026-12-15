import { Autocomplete, TextField, Typography } from "@mui/material";
import { useEffect, useRef, useState } from "react";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { targetLabel, useAllocationList, type Allocation } from "../allocation/allocations";
import {
  MIN_SERIAL_SEARCH,
  STATUS_OF_CONDITION,
  useEquipmentList,
  type Equipment,
  type EquipmentStatus,
} from "./equipment";

const MAX_OPTIONS = 200;

/** 고를 장비의 소유. 자사, 또는 그 업체 소유(타사). */
export type EquipmentOwner =
  { ownerType: "OWN" } | { ownerType: "THIRD_PARTY"; ownerPartnerId?: string };

/** 미확인 시리얼 장비끼리도 구별되게 id 끝 6자리를 붙인다. */
function optionLabel(e: Equipment): string {
  return e.serialNo ?? `미확인 시리얼 · ${e.id?.slice(-6) ?? ""}`;
}

/**
 * 옮길 장비 고르기. 그 제품·위치·상태 재고에 있는 장비를 시리얼 순으로 200대까지 보여 주고 여러 대를
 * 고른다. 제품·위치를 고르기 전에는 비어 있다. original은 정정하는 처리의 원래 장비다. 지금은 다른
 * 곳에 있어(옮겨짐·납품됨·판정됨) 목록에 나오지 않으므로 항상 앞에 더한다(서버가 원래 처리를 취소한 뒤
 * 검사한다).
 *
 * projectId(출고)를 주면 그 제품의 활성 장비 배정을 함께 읽는다. 이 프로젝트에 배정된 장비를 앞에 두고,
 * 다른 프로젝트에 배정된 장비는 어디에 배정됐는지 보이며 고를 수 없다(서버는 ALLOCATED_TO_OTHER_PROJECT).
 *
 * owner를 주면 그 소유의 장비만 보인다(대여 출고는 자사, 임시 설치는 빌려준 업체). 서버도 같은 것을 검사한다.
 *
 * status를 주면 재고 상태 대신 그 장비 상태로 찾는다(대여처의 "대여 중", 고객사 현장의 "임시 설치").
 *
 * loanLineIds를 주면 그 대차 품목들로 받거나 내보낸 장비만 찾는다(대차 정산·임시 설치). 같은 업체의 다른 대차
 * 장비가 같은 자리에 있어도 섞이지 않는다. 서버도 같은 것을 검사한다(LOAN_MISMATCH).
 *
 * 시리얼을 치거나 스캔하고 Enter를 누르면 칸을 바로 비우고(다음 시리얼을 이어서 받는다) 시리얼이 똑같은
 * 장비를 더한다(대소문자 무시). 목록이 200대에서 잘렸거나 제품·위치를 막 바꿔 목록이 아직 옛것이면 서버에
 * 그 시리얼을 다시 묻는다(MIN_SERIAL_SEARCH자 이상일 때만). 없거나 이미 골랐거나 다른 곳에 배정됐으면
 * 칸 아래에 알린다(부모의 검사 오류가 먼저, 안내 문구보다는 알림이 먼저). 제품·위치·상태가 바뀌면 알림을
 * 지우고, 서버에 묻는 사이 바뀌었거나 줄을 빼 사라졌으면 그 결과는 버린다. 화살표로 고른 항목이 있으면 그것을 고른다.
 */
export function EquipmentPicker({
  label,
  productId,
  locationId,
  stockCondition,
  value,
  onChange,
  error,
  helperText,
  original = [],
  projectId,
  owner,
  status: equipmentStatus,
  loanLineIds,
}: {
  label: string;
  productId?: string;
  locationId?: string;
  stockCondition: string;
  value: Equipment[];
  onChange: (value: Equipment[]) => void;
  error?: boolean;
  helperText?: string;
  original?: Equipment[];
  projectId?: string;
  owner?: EquipmentOwner;
  status?: EquipmentStatus;
  loanLineIds?: string[];
}) {
  const ready = Boolean(productId && locationId);
  const status = equipmentStatus ?? STATUS_OF_CONDITION[stockCondition];
  const query = {
    productId,
    locationId,
    status: status ? [status] : undefined,
    loanLineId: loanLineIds,
    size: MAX_OPTIONS,
    sort: ["serialNo,asc"],
  };
  const list = useEquipmentList(query, ready);
  const context = [productId, locationId, status, loanLineIds?.join(",")].join("|");
  const [input, setInput] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  // 제품·위치·상태가 바뀌면 옛 조건에 대한 알림을 지운다.
  const [noticeContext, setNoticeContext] = useState(context);
  if (noticeContext !== context) {
    setNoticeContext(context);
    setNotice(null);
  }
  const [open, setOpen] = useState(false);
  const [looking, setLooking] = useState(0);
  // 화살표로 옮긴 항목. 마우스가 목록 위에 있을 뿐이면 친 시리얼을 먼저 본다.
  const keyboardHighlight = useRef(false);
  // 서버에 묻는 동안 바뀐 것을 결과에서 읽는다: 그 사이 고른 장비, 바뀐 제품·위치, 부모의 새 onChange.
  const latest = useRef({ value, context: "", onChange });
  useEffect(() => {
    latest.current = { value, context, onChange };
  });
  // 줄을 빼서 사라지면 조회 결과를 버린다(옛 onChange가 다른 줄에 쓰지 않게).
  useEffect(
    () => () => {
      latest.current = { ...latest.current, context: "" };
    },
    [],
  );
  const allocations = useAllocationList(
    { productId, status: ["ACTIVE"], sourceType: "STOCK", page: 1, size: MAX_OPTIONS },
    ready && Boolean(projectId),
  );
  const allocationOf = new Map<string, Allocation>();
  // 꺼져 있어도 캐시가 남아 있을 수 있어 projectId가 있을 때만 본다.
  for (const a of projectId ? (allocations.data?.items ?? []) : []) {
    if (a.equipment?.id) allocationOf.set(a.equipment.id, a);
  }
  const allocatedHere = (e: Equipment) =>
    allocationOf.get(e.id ?? "")?.target?.project?.id === projectId;
  const allocatedElsewhere = (e: Equipment) => allocationOf.has(e.id ?? "") && !allocatedHere(e);
  const owned = (e: Equipment) =>
    !owner ||
    (e.ownerType === owner.ownerType &&
      (owner.ownerType === "OWN" || e.ownerPartner?.id === owner.ownerPartnerId));
  const stocked = (list.data?.items ?? []).filter(
    (e) => owned(e) && !original.some((o) => o.id === e.id),
  );
  const options = ready
    ? [...original, ...stocked.filter(allocatedHere), ...stocked.filter((e) => !allocatedHere(e))]
    : [];
  const truncated = (list.data?.totalCount ?? 0) > (list.data?.items?.length ?? 0);
  // 제품·위치를 막 바꾸면 새 목록이 올 때까지 옛 위치의 목록이 보인다(keepPreviousData).
  const listIsCurrent = Boolean(list.data) && !list.isPlaceholderData;

  async function pickSerial(serial: string) {
    const startedIn = context;
    const same = (e: Equipment) => e.serialNo?.toLowerCase() === serial.toLowerCase();
    let found = listIsCurrent ? options.find(same) : undefined;
    if (!found && (truncated || !listIsCurrent)) {
      // 서버는 짧은 시리얼을 찾지 않는다(400).
      if (serial.length < MIN_SERIAL_SEARCH) {
        // 목록을 못 불러왔으면 다시 불러온다. 그래야 "다시 해 주세요"가 맞는 말이 된다.
        if (!listIsCurrent && list.isError && !list.isFetching) void list.refetch();
        setNotice(
          listIsCurrent
            ? `${serial}은(는) 불러온 목록에 없습니다. 시리얼은 ${MIN_SERIAL_SEARCH}자 이상이어야 서버에서 찾습니다`
            : list.isError
              ? "목록을 불러오지 못해 다시 불러옵니다. 잠시 뒤 다시 해 주세요"
              : "목록을 불러오는 중입니다. 잠시 뒤 다시 해 주세요",
        );
        return;
      }
      setLooking((n) => n + 1);
      try {
        const more = unwrap(
          await api.GET("/api/v1/equipment", {
            // 서버의 시리얼 검색은 부분 일치라 넉넉히 받아 똑같은 것을 찾는다.
            params: { query: { ...query, serialNo: serial, page: 1, size: MAX_OPTIONS } },
          }),
        );
        found = [...original, ...(more?.items ?? []).filter(owned)].find(same);
      } finally {
        setLooking((n) => n - 1);
      }
      if (latest.current.context !== startedIn) return;
    }
    if (!found) {
      setNotice(`${serial}은(는) 이 위치·상태에 없습니다`);
      return;
    }
    const picked = latest.current.value;
    if (picked.some((v) => v.id === found.id)) {
      setNotice(`${serial}은(는) 이미 골랐습니다`);
      return;
    }
    if (allocatedElsewhere(found)) {
      const target = allocationOf.get(found.id ?? "")?.target;
      setNotice(`${serial}은(는) ${targetLabel(target)}에 배정돼 있어 고를 수 없습니다`);
      return;
    }
    latest.current = { ...latest.current, value: [...picked, found] };
    latest.current.onChange([...picked, found]);
    setNotice(null);
  }

  return (
    <Autocomplete<Equipment, true>
      multiple
      value={value}
      onChange={(_, next) => {
        setNotice(null);
        onChange(next);
      }}
      inputValue={input}
      onInputChange={(event, next, reason) => {
        // 고른 장비가 밖에서 바뀌면(시리얼로 더함 등) MUI가 칸을 비운다. 그 사이 치던 다음 시리얼은 둔다.
        if (reason === "reset" && !event) return;
        setInput(next);
        if (reason === "input") {
          setNotice(null);
          // 글자를 치면 MUI가 강조를 옮기면서 알리지 않으므로 화살표로 고른 것은 없던 것으로 본다.
          keyboardHighlight.current = false;
        }
      }}
      open={open}
      onOpen={() => setOpen(true)}
      onClose={() => {
        setOpen(false);
        keyboardHighlight.current = false;
      }}
      onHighlightChange={(_, option, reason) => {
        keyboardHighlight.current = option !== null && reason === "keyboard";
      }}
      onKeyDown={(event) => {
        if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
        if (open && keyboardHighlight.current) return;
        event.preventDefault();
        event.defaultMuiPrevented = true;
        const serial = input.trim();
        if (!serial) return;
        setInput("");
        const startedIn = context;
        void pickSerial(serial).catch(() => {
          // 묻는 사이 제품·위치·상태가 바뀌었으면 알리지 않는다.
          if (latest.current.context === startedIn) {
            setNotice(`${serial}을(를) 찾지 못했습니다. 다시 해 주세요`);
          }
        });
      }}
      options={options}
      getOptionLabel={optionLabel}
      getOptionDisabled={allocatedElsewhere}
      renderOption={({ key, ...props }, option) => {
        const allocation = allocationOf.get(option.id ?? "");
        return (
          <li key={key} {...props}>
            {optionLabel(option)}
            {allocation && (
              <Typography component="span" variant="body2" color="text.secondary" sx={{ ml: 1 }}>
                {allocatedHere(option)
                  ? "이 프로젝트 배정"
                  : `${targetLabel(allocation.target)} 배정`}
              </Typography>
            )}
          </li>
        );
      }}
      getOptionKey={(option) => option.id ?? ""}
      isOptionEqualToValue={(option, selected) => option.id === selected.id}
      loading={list.isFetching}
      disabled={!ready}
      noOptionsText="이 위치·상태에 장비가 없습니다"
      loadingText="찾는 중…"
      sx={{ minWidth: 280 }}
      renderInput={(params) => (
        <TextField
          {...params}
          label={label}
          error={error || notice !== null}
          helperText={
            (error && helperText) ||
            notice ||
            (looking > 0 ? "시리얼을 찾는 중…" : undefined) ||
            helperText ||
            (ready ? undefined : "제품과 출발 위치를 먼저 고릅니다")
          }
          slotProps={{ ...params.slotProps, formHelperText: { "aria-live": "polite" } }}
        />
      )}
    />
  );
}
