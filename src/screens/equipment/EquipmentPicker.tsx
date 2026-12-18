import { Autocomplete, Box, Button, TextField, Typography } from "@mui/material";
import { useIsFetching, useQueryClient } from "@tanstack/react-query";
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { targetLabel, useAllocationList, type Allocation } from "../allocation/allocations";
import { pickerList } from "../common/picker";
import {
  MIN_SERIAL_SEARCH,
  STATUS_OF_CONDITION,
  useEquipmentList,
  type Equipment,
  type EquipmentQuery,
  type EquipmentStatus,
} from "./equipment";

const MAX_OPTIONS = 200;

/** 시리얼 조회의 시간 제한. 답이 오지 않아도 보내기 버튼이 막힌 채 남지 않게 한다. */
const LOOKUP_TIMEOUT_MS = 10_000;

/** 보내기 버튼을 누르는 동작 하나(두 번 누르기 포함)가 끝날 만한 시간. */
const PRESS_MS = 1_000;

/** 시리얼로 서버에 묻는 요청과 보내기 멈춤(hold)은 모두 이 키 아래에 둔다. 폼이 보내도 되는지 알 수 있다. */
const SERIAL_LOOKUP_KEY = ["equipment", "serialLookup"] as const;

/**
 * 친 시리얼이 아직 정해지지 않은 장비 고르기가 있는지(서버에서 찾는 중, 또는 방금 칸을 떠났는데 안 들어감). 장비
 * 고르기가 있는 폼은 그동안 보내기 버튼을 막는다(그 장비가 빠진 채 나가지 않게). 시리얼을 치고 바로 누른 보내기도
 * 막아야 해서, 막는 것은 캐시가 바뀌는 그 자리에서 알린다(useIsFetching은 한 박자 늦다). 푸는 것은 한 박자 늦게
 * 알린다. 찾은 장비나 못 찾은 까닭이 버튼이 풀릴 때 이미 화면에 있게.
 */
export function useSerialLookupBusy(): boolean {
  const queryClient = useQueryClient();
  const isBusy = useCallback(
    () => queryClient.isFetching({ queryKey: SERIAL_LOOKUP_KEY }) > 0,
    [queryClient],
  );
  const subscribe = useCallback(
    (changed: () => void) =>
      queryClient.getQueryCache().subscribe(() => {
        if (isBusy()) changed();
        else setTimeout(changed, 0);
      }),
    [queryClient, isBusy],
  );
  return useSyncExternalStore(subscribe, isBusy);
}

/**
 * 장비 고르기 하나의 시리얼 조회. 조건(context)이 바뀌거나 그 칸이 사라지면 묻던 것을 취소해 보내기 버튼을 풀어 준다.
 * 취소하면 find는 실패한다.
 */
export function useSerialLookup(context: string) {
  const queryClient = useQueryClient();
  const id = useId();
  const cancel = useCallback(
    () => void queryClient.cancelQueries({ queryKey: [...SERIAL_LOOKUP_KEY, id] }),
    [queryClient, id],
  );
  useEffect(() => cancel, [cancel, context]);
  const busy = useIsFetching({ queryKey: [...SERIAL_LOOKUP_KEY, id, "find"] }) > 0;
  /** 시리얼로 서버에 묻는다. 묻는 동안 보내기 버튼이 막힌다. key는 묻는 조건이다. */
  const ask = <T,>(key: object, request: (signal: AbortSignal) => Promise<T>) =>
    queryClient.fetchQuery({
      queryKey: [...SERIAL_LOOKUP_KEY, id, "find", key],
      queryFn: () => request(AbortSignal.timeout(LOOKUP_TIMEOUT_MS)),
      // 같은 시리얼을 다시 찍어도 앞 답을 쓰지 않고 새로 묻는다.
      staleTime: 0,
      gcTime: 0,
      // 연결이 끊겨 있으면 이어질 때까지 기다리지 않고 바로 실패로 알린다. 실패해도 다시 묻지 않는다(스캔한 사람이 다시 찍는다).
      networkMode: "always",
      retry: false,
    });
  /** 서버의 시리얼 검색은 부분 일치라 넉넉히 받는다. 똑같은 것은 부르는 쪽이 고른다. */
  const find = (query: EquipmentQuery & { serialNo: string }) =>
    ask(query, async (signal) =>
      unwrap(
        await api.GET("/api/v1/equipment", {
          params: { query: { ...query, page: 1, size: MAX_OPTIONS } },
          signal,
        }),
      ),
    );
  /**
   * 친 시리얼이 안 들어간 채 칸을 떠났다. 떠나게 한 누름이 보내기일 수 있으므로 그 누름이 끝날 때까지 보내기를 막는다.
   * 사람이 칸 아래 까닭을 본 뒤에 다시 눌러야 나간다.
   */
  const hold = () =>
    void queryClient.prefetchQuery({
      queryKey: [...SERIAL_LOOKUP_KEY, id, "hold", Date.now()],
      queryFn: () => new Promise((resolve) => setTimeout(resolve, PRESS_MS, null)),
      gcTime: 0,
      networkMode: "always",
    });
  return { ask, find, cancel, busy, hold };
}

/** 칸 아래 문구 여러 개를 한 줄씩 보인다. 보일 것이 없으면 undefined. */
export function helperLines(lines: (string | false | null | undefined)[]): ReactNode {
  const shown = lines.filter((line) => !!line);
  return shown.length
    ? shown.map((line) => (
        <Box key={String(line)} component="span" sx={{ display: "block" }}>
          {line}
        </Box>
      ))
    : undefined;
}

/** 고를 장비의 소유. 자사, 또는 그 업체 소유(타사). */
export type EquipmentOwner =
  { ownerType: "OWN" } | { ownerType: "THIRD_PARTY"; ownerPartnerId?: string };

/** 시리얼이 똑같은 장비인지(대소문자 무시). */
export const isSerial = (e: Equipment, serial: string) =>
  e.serialNo?.toLowerCase() === serial.toLowerCase();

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
 * 시리얼을 치거나 스캔하고 Enter를 누르면 칸을 바로 비우고(다음 시리얼을 이어서 받는다) 목록을 닫고(칸 아래
 * 알림을 가리지 않게) 시리얼이 똑같은 장비를 더한다(대소문자 무시). 목록에 없으면 서버에 그 시리얼을 묻는다
 * (MIN_SERIAL_SEARCH자 이상일 때만). 목록은 200대까지고, 연 뒤에 들어온 장비가 없고, 제품·위치를 막 바꾸면 아직
 * 옛것이다. 묻는 동안 폼은 useSerialLookupBusy로 보내기 버튼을 막는다. 묻는 사이 제품·위치·상태가 바뀌었거나 줄을 빼
 * 사라졌으면 그 결과는 버린다. 화살표로 고른 항목이 있으면 그것을 고른다.
 *
 * 글자를 친 채 칸을 떠나도 Enter와 같게 한다. 바로 들어가지 않았으면 떠나게 한 그 누름으로는 보내지지 않는다
 * (useSerialLookup의 hold). 목록에서 마우스로 고르거나 글자를 지우는 것은 칸을 떠나는 것이 아니다.
 *
 * 안 들어간 시리얼(없음·다른 곳에 배정됨·찾지 못함)은 까닭과 함께 칸 아래에 모아 둔다. 이어서 스캔하거나 부모의 검사
 * 오류가 있어도 보인다. 그 시리얼이 들어가거나, 제품·위치·상태가 바뀌거나, 사람이 알림을 지우면 없앤다. 이미 고른
 * 시리얼이라는 알림은 다음 글자를 치면 지운다. 배정 목록이 장비를 고른 뒤에 와서 다른 프로젝트의 장비로 드러나면 그
 * 장비를 빼라고 알린다.
 */
export function EquipmentPicker({
  label,
  productId,
  locationId,
  stockCondition,
  value,
  onChange,
  required,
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
  required?: boolean;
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
  const inputRef = useRef<HTMLInputElement>(null);
  const [missed, setMissed] = useState<{ serial: string; reason: string }[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  // 제품·위치·상태가 바뀌면 옛 조건에 대한 알림을 지운다.
  const [noticeContext, setNoticeContext] = useState(context);
  if (noticeContext !== context) {
    setNoticeContext(context);
    setMissed([]);
    setNotice(null);
  }
  const [open, setOpen] = useState(false);
  const lookup = useSerialLookup(context);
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

  /** 그 시리얼의 앞 기록을 지우고, 안 들어갔으면 까닭을 남긴다. */
  function record(serial: string, reason?: string) {
    setMissed((before) => [
      ...before.filter((m) => m.serial.toLowerCase() !== serial.toLowerCase()),
      ...(reason ? [{ serial, reason }] : []),
    ]);
  }

  async function pickSerial(serial: string) {
    const startedIn = context;
    const same = (e: Equipment) => isSerial(e, serial);
    let found = listIsCurrent ? options.find(same) : undefined;
    if (!found && serial.length >= MIN_SERIAL_SEARCH) {
      const more = await lookup.find({ ...query, serialNo: serial });
      if (latest.current.context !== startedIn) return;
      found = [...original, ...(more?.items ?? []).filter(owned)].find(same);
    } else if (!found && (truncated || !listIsCurrent)) {
      // 서버는 짧은 시리얼을 찾지 않는다(400). 목록을 못 불러왔으면 다시 불러온다. 그래야 "다시 해 주세요"가 맞는
      // 말이 된다.
      if (!listIsCurrent && list.isError && !list.isFetching) void list.refetch();
      record(
        serial,
        listIsCurrent
          ? `${serial}은(는) 불러온 목록에 없습니다. 시리얼은 ${MIN_SERIAL_SEARCH}자 이상이어야 서버에서 찾습니다`
          : list.isError
            ? `${serial}: 목록을 불러오지 못해 다시 불러옵니다. 잠시 뒤 다시 해 주세요`
            : `${serial}: 목록을 불러오는 중입니다. 잠시 뒤 다시 해 주세요`,
      );
      return;
    }
    if (!found) {
      record(serial, `${serial}은(는) 이 위치·상태에 없습니다`);
      return;
    }
    const picked = latest.current.value;
    if (picked.some((v) => v.id === found.id)) {
      record(serial);
      setNotice(`${serial}은(는) 이미 골랐습니다`);
      return;
    }
    if (allocatedElsewhere(found)) {
      const target = allocationOf.get(found.id ?? "")?.target;
      record(serial, `${serial}은(는) ${targetLabel(target)}에 배정돼 있어 고를 수 없습니다`);
      return;
    }
    latest.current = { ...latest.current, value: [...picked, found] };
    latest.current.onChange([...picked, found]);
    record(serial);
    setNotice(null);
  }

  /** 친 시리얼을 고르고, 찾지 못하면 까닭을 남긴다. */
  function enter(serial: string) {
    const startedIn = context;
    void pickSerial(serial).catch(() => {
      // 묻는 사이 제품·위치·상태가 바뀌었으면 알리지 않는다.
      if (latest.current.context === startedIn) {
        record(serial, `${serial}을(를) 찾지 못했습니다. 다시 해 주세요`);
      }
    });
  }

  const taken = value.filter(allocatedElsewhere);
  const shown = pickerList(list, "이 위치·상태에 장비가 없습니다");

  return (
    <>
      <Autocomplete<Equipment, true>
        multiple
        value={value}
        onChange={(_, next) => {
          setMissed((before) => before.filter((m) => !next.some((e) => isSerial(e, m.serial))));
          setNotice(null);
          onChange(next);
        }}
        inputValue={input}
        onInputChange={(event, next, reason) => {
          // 고른 장비가 밖에서 바뀌면(시리얼로 더함 등) MUI가 칸을 비운다. 그 사이 치던 다음 시리얼은 둔다.
          if (reason === "reset" && !event) return;
          // 다른 창을 보러 갔을 뿐이면 치던 글자를 둔다.
          if (reason === "blur" && document.activeElement === inputRef.current) return;
          setInput(next);
          const left = input.trim();
          if (reason === "blur" && left) {
            enter(left);
            if (!latest.current.value.some((e) => isSerial(e, left))) lookup.hold();
          }
          if (reason === "input") {
            setNotice(null);
            // 글자를 치면 MUI가 강조를 옮기면서 알리지 않으므로 화살표로 고른 것은 없던 것으로 본다.
            keyboardHighlight.current = false;
          }
        }}
        open={open}
        {...shown}
        onOpen={() => {
          setOpen(true);
          shown.onOpen();
        }}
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
          // 칸 아래 알림을 목록이 가리지 않게 닫는다. 다음 시리얼을 치면 다시 열린다.
          setOpen(false);
          keyboardHighlight.current = false;
          enter(serial);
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
        disabled={!ready}
        sx={{ minWidth: 280 }}
        renderInput={(params) => (
          <TextField
            {...params}
            label={label}
            required={required}
            inputRef={inputRef}
            error={error || missed.length > 0 || taken.length > 0 || notice !== null}
            helperText={
              helperLines([
                error && helperText,
                ...missed.map((m) => m.reason),
                ...taken.map(
                  (e) =>
                    `${optionLabel(e)}은(는) ${targetLabel(allocationOf.get(e.id ?? "")?.target)}에 배정돼 있습니다. 빼 주세요`,
                ),
                notice,
                lookup.busy && "시리얼을 찾는 중…",
              ]) ||
              helperText ||
              (ready ? undefined : "제품과 출발 위치를 먼저 고릅니다")
            }
            slotProps={{ ...params.slotProps, formHelperText: { "aria-live": "polite" } }}
          />
        )}
      />
      {missed.length > 0 && (
        <Button
          size="small"
          aria-label={`${label} 알림 지우기`}
          // 눌러도 칸을 떠나지 않아 치던 글자가 남는다.
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            setMissed([]);
            inputRef.current?.focus();
          }}
        >
          알림 지우기
        </Button>
      )}
    </>
  );
}
