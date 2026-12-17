import { Autocomplete, TextField } from "@mui/material";
import { useEffect, useState } from "react";
import { ownerLabel } from "../inventory/inventory";
import { useAvailableEquipment, type AvailableEquipment } from "./allocations";

const SEARCH_DELAY_MS = 300;
const MIN_SERIAL = 3;
const PAGE_SIZE = 50;

function equipmentLabel(e: AvailableEquipment): string {
  const serial = e.equipment?.serialNo ?? `미확인 시리얼 · ${e.equipment?.id?.slice(-6) ?? ""}`;
  const owner = ownerLabel(e.ownerType, e.ownerPartner?.partnerName);
  return `${serial} (${e.location?.locationCode ?? ""} · ${owner})`;
}

/**
 * 배정할 장비 한 대 고르기(S-51). 서버가 위치 코드·시리얼 순으로 한 페이지(50대)씩 주고, 시리얼을 3자 이상 넣으면
 * 서버에서 찾는다. 더 있으면 몇 대 중 몇 대인지 보이며 시리얼로 좁히게 한다. ownOnly면 자사 소유만(차입 상환).
 */
export function AvailableEquipmentPicker({
  productId,
  ownOnly,
  value,
  onChange,
  required,
  error,
}: {
  productId: string;
  ownOnly: boolean;
  value: AvailableEquipment | null;
  onChange: (value: AvailableEquipment | null) => void;
  required?: boolean;
  error?: string;
}) {
  const [input, setInput] = useState("");
  const [keyword, setKeyword] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setKeyword(input.trim()), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [input]);
  // 고른 장비 이름이 입력칸에 들어가 있을 때는 찾지 않는다.
  const searching =
    keyword.length >= MIN_SERIAL && keyword !== (value ? equipmentLabel(value) : "");
  const list = useAvailableEquipment(productId, {
    ownerType: ownOnly ? "OWN" : undefined,
    serialNo: searching ? keyword : undefined,
    page: 1,
    size: PAGE_SIZE,
  });
  const items = list.data?.items ?? [];
  const total = list.data?.totalCount ?? 0;
  const more =
    total > items.length
      ? `${total.toLocaleString("ko-KR")}대 중 ${items.length}대를 보입니다. 시리얼을 3자 이상 넣어 찾아 주세요`
      : undefined;

  return (
    <Autocomplete<AvailableEquipment>
      value={value}
      onChange={(_, next) => onChange(next)}
      inputValue={input}
      onInputChange={(_, next) => setInput(next)}
      options={items}
      // 검색은 서버가 한다.
      filterOptions={(options) => options}
      getOptionLabel={equipmentLabel}
      getOptionKey={(o) => o.equipment?.id ?? ""}
      isOptionEqualToValue={(o, v) => o.equipment?.id === v.equipment?.id}
      loading={list.isFetching}
      noOptionsText={searching ? "맞는 장비가 없습니다" : "배정할 수 있는 장비가 없습니다"}
      loadingText="찾는 중…"
      sx={{ maxWidth: 480 }}
      renderInput={(params) => (
        <TextField
          {...params}
          label="장비"
          required={required}
          error={!!error}
          helperText={error ?? more ?? "자사 창고 정상 재고 중 배정되지 않은 장비입니다"}
        />
      )}
    />
  );
}
