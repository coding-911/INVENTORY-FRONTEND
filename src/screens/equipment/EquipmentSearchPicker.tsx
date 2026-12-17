import { Autocomplete, TextField, Typography } from "@mui/material";
import { useEffect, useRef, useState } from "react";
import { projectLabel } from "../project/projects";
import {
  equipmentStatusLabel,
  MIN_SERIAL_SEARCH,
  serialLabel,
  useEquipmentList,
  type Equipment,
  type EquipmentQuery,
} from "./equipment";
import { helperLines, isSerial, useSerialLookup } from "./EquipmentPicker";

const SEARCH_DELAY_MS = 300;
const MAX_OPTIONS = 20;

/** 장비 하나의 부가 설명: 납품된 장비는 프로젝트·납품처, 재고 장비는 위치. */
function whereOf(e: Equipment): string {
  if (e.status === "DELIVERED") {
    return [projectLabel(e.project), e.deliveredPartner?.partnerName].filter(Boolean).join(" · ");
  }
  return e.currentLocation
    ? `${e.currentLocation.locationCode} ${e.currentLocation.locationName}`
    : "";
}

/** 늘 거는 조건을 말로: "같은 프로젝트의 납품 완료 장비". */
function scopeOf(query: EquipmentQuery): string {
  return [
    query.projectId && "같은 프로젝트의",
    query.productId && "같은 제품의",
    ...(query.status ?? []).map(equipmentStatusLabel),
    "장비",
  ]
    .filter(Boolean)
    .join(" ");
}

/**
 * 장비 한 대를 시리얼로 찾아 고른다(S-64 반품할 장비, S-67 회수·대체 장비). query는 늘 거는 조건(상태·제품 등)이고,
 * 입력한 글자로 시리얼을 찾는다(시리얼 순 20대). 다른 줄에서 고른 장비(exclude)는 고를 수 없다.
 *
 * 시리얼을 치거나 스캔하고 Enter를 누르면 목록을 기다리지 않고 그 시리얼을 서버에 바로 물어 똑같은 장비를 고른다
 * (대소문자 무시). 글자를 친 채 칸을 떠나도 같게 하고, 떠나게 한 그 누름으로는 보내지지 않는다(useSerialLookup의
 * hold). 칸을 떠나도 결과를 넣는다. 묻는 동안 폼은 useSerialLookupBusy로 보내기 버튼을 막는다. 없거나 다른 줄에서 이미
 * 골랐으면 까닭을 칸 아래에 알리고, 새로 치거나 직접 고르거나 조건이 바뀌면 지운다. 화살표로 고른 항목이 있으면 그것을
 * 고른다. 장비가 들어가면 칸의 글자를 모두 선택해 다음 스캔이 덮어쓴다.
 */
export function EquipmentSearchPicker({
  label,
  query,
  value,
  onChange,
  exclude = [],
  disabled,
  required,
  error,
  helperText,
}: {
  label: string;
  query: EquipmentQuery;
  value: Equipment | null;
  onChange: (value: Equipment | null) => void;
  exclude?: string[];
  disabled?: boolean;
  required?: boolean;
  error?: boolean;
  helperText?: string;
}) {
  const [input, setInput] = useState("");
  const [keyword, setKeyword] = useState("");
  const [open, setOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const context = JSON.stringify([query, disabled]);
  const [noticeContext, setNoticeContext] = useState(context);
  if (noticeContext !== context) {
    setNoticeContext(context);
    setNotice(null);
  }
  const lookup = useSerialLookup(context);
  const inputRef = useRef<HTMLInputElement>(null);
  // 친 뒤 아직 묻지도, 목록에서 고르지도 않은 글자가 있다.
  const typed = useRef(false);
  // 마지막으로 친 시리얼의 결과만 쓴다.
  const request = useRef(0);
  // 화살표로 옮긴 항목. 마우스가 목록 위에 있을 뿐이면 친 시리얼을 먼저 본다.
  const keyboardHighlight = useRef(false);
  // 서버에 묻는 동안 다른 줄에서 고른 장비와 부모의 새 onChange를 결과에서 읽는다.
  const latest = useRef({ exclude, onChange });
  useEffect(() => {
    latest.current = { exclude, onChange };
  });
  useEffect(() => {
    const timer = setTimeout(() => setKeyword(input.trim()), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [input]);
  const valueId = value?.id;
  useEffect(() => {
    if (valueId && document.activeElement === inputRef.current) inputRef.current?.select();
  }, [valueId]);
  const searching = keyword && keyword !== (value ? serialLabel(value.serialNo) : "");
  const list = useEquipmentList(
    {
      ...query,
      serialNo: searching ? keyword : undefined,
      size: MAX_OPTIONS,
      sort: ["serialNo,asc"],
    },
    !disabled,
  );

  /** 알림을 지우고 묻던 시리얼의 결과는 버린다. */
  function reset() {
    typed.current = false;
    request.current += 1;
    lookup.cancel();
    setNotice(null);
  }

  async function pickSerial(serial: string) {
    reset();
    const mine = request.current;
    if (serial.length < MIN_SERIAL_SEARCH) {
      setNotice(`${serial}: 시리얼은 ${MIN_SERIAL_SEARCH}자 이상이어야 찾습니다`);
      return;
    }
    let found: Equipment[];
    try {
      const page = await lookup.find({ ...query, serialNo: serial, sort: ["serialNo,asc"] });
      found = (page?.items ?? []).filter((e) => isSerial(e, serial));
    } catch {
      // 묻는 사이 조건이 바뀌어 취소된 것도 알린다. 그 시리얼이 말없이 빠지지 않게.
      if (request.current === mine) setNotice(`${serial}을(를) 찾지 못했습니다. 다시 해 주세요`);
      return;
    }
    if (request.current !== mine) return;
    const [equipment, another] = found;
    if (!equipment) {
      setNotice(`${serial}은(는) ${scopeOf(query)} 중에 없습니다`);
    } else if (another) {
      setNotice(`${serial} 시리얼의 장비가 여러 대입니다. 목록에서 골라 주세요`);
    } else if (latest.current.exclude.includes(equipment.id ?? "")) {
      setNotice(`${serial}은(는) 다른 줄에서 이미 골랐습니다`);
    } else {
      latest.current.onChange(equipment);
      // 칸의 글자를 장비와 같은 렌더에서 맞춘다. MUI가 나중에 맞추면 모두 선택한 것이 풀린다.
      setInput(serialLabel(equipment.serialNo));
    }
  }

  /** 친 시리얼을 찾는다. 칸에 보이는 것이 고른 장비 그대로면 묻지 않는다. */
  function enter(serial: string): boolean {
    if (!serial || (value && serialLabel(value.serialNo).toLowerCase() === serial.toLowerCase())) {
      return false;
    }
    void pickSerial(serial);
    return true;
  }

  return (
    <Autocomplete<Equipment>
      value={value}
      onChange={(_, next) => {
        reset();
        onChange(next);
      }}
      inputValue={input}
      onInputChange={(_, next, reason) => {
        if (typed.current && (reason === "blur" || reason === "reset")) {
          // 다른 창을 보러 갔을 뿐이면 치던 글자를 둔다.
          if (document.activeElement === inputRef.current) return;
          if (reason === "blur" && enter(input.trim())) lookup.hold();
        }
        setInput(next);
        if (reason === "input") {
          reset();
          typed.current = true;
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
        // 칸 아래 알림을 목록이 가리지 않게 닫는다. 친 글자는 두되 모두 선택해 다음 스캔이 덮어쓰게 한다.
        setOpen(false);
        keyboardHighlight.current = false;
        inputRef.current?.select();
        enter(serial);
      }}
      options={list.data?.items ?? []}
      filterOptions={(options) => options}
      getOptionLabel={(e) => serialLabel(e.serialNo)}
      getOptionDisabled={(e) => exclude.includes(e.id ?? "")}
      renderOption={({ key, ...props }, option) => (
        <li key={key} {...props}>
          {serialLabel(option.serialNo)}
          <Typography component="span" variant="body2" color="text.secondary" sx={{ ml: 1 }}>
            {option.product?.itemCode} {whereOf(option)}
          </Typography>
        </li>
      )}
      getOptionKey={(option) => option.id ?? ""}
      isOptionEqualToValue={(option, selected) => option.id === selected.id}
      loading={list.isFetching}
      disabled={disabled}
      noOptionsText="맞는 장비가 없습니다"
      loadingText="찾는 중…"
      sx={{ minWidth: 260 }}
      renderInput={(params) => (
        <TextField
          {...params}
          label={label}
          required={required}
          inputRef={inputRef}
          error={error || notice !== null}
          helperText={
            helperLines([error && helperText, notice, lookup.busy && "시리얼을 찾는 중…"]) ||
            helperText
          }
          slotProps={{ ...params.slotProps, formHelperText: { "aria-live": "polite" } }}
        />
      )}
    />
  );
}

/** 고른 장비의 제품·납품처 한 줄 요약(고른 뒤 칸 아래에 보인다). */
export function equipmentSummary(e: Equipment | null | undefined): string {
  if (!e) return "";
  const product = `${e.product?.itemCode ?? ""} ${e.product?.productName ?? ""}`.trim();
  return [product, whereOf(e)].filter(Boolean).join(" · ");
}
