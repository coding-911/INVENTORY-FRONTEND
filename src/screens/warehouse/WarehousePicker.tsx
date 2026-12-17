import { Autocomplete, TextField, type SxProps, type Theme } from "@mui/material";
import { useEffect, useState } from "react";
import { useWarehouse, useWarehouseOptions, warehouseLabel, type Warehouse } from "./warehouses";

const SEARCH_DELAY_MS = 300;

/**
 * 창고 고르기 (공통 부품 "고르기"). 코드·이름으로 서버에서 찾는다(코드 순 20개). value는 창고 id라 주소의
 * 필터를 그대로 넣을 수 있고, 이름은 한 건 조회로 읽는다. activeOnly면 사용 중인 것만 고를 수 있다. 지금 값이
 * 사용 중지된 창고면(위치 수정) 그대로 보인다. placeholder는 고르지 않았을 때의 뜻을 적는다(필터).
 */
export function WarehousePicker({
  value,
  onChange,
  activeOnly = false,
  disabled,
  required,
  error,
  helperText,
  placeholder,
  sx,
}: {
  value: string | undefined;
  onChange: (id: string | undefined) => void;
  activeOnly?: boolean;
  disabled?: boolean;
  required?: boolean;
  error?: boolean;
  helperText?: string;
  placeholder?: string;
  sx?: SxProps<Theme>;
}) {
  const selected = useWarehouse(value || undefined).data ?? null;
  const [input, setInput] = useState("");
  const [typed, setTyped] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setTyped(input.trim()), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [input]);
  // 고른 창고의 이름이 입력칸에 있을 때는 검색어로 쓰지 않는다.
  const keyword = typed && typed !== warehouseLabel(selected) ? typed : undefined;
  const list = useWarehouseOptions({ keyword, isActive: activeOnly || undefined }, !disabled);

  return (
    <Autocomplete<Warehouse>
      value={value ? selected : null}
      onChange={(_, next) => onChange(next?.id)}
      inputValue={input}
      onInputChange={(_, next) => setInput(next)}
      options={list.data?.items ?? []}
      // 검색은 서버가 한다.
      filterOptions={(options) => options}
      getOptionLabel={warehouseLabel}
      getOptionKey={(o) => o.id ?? ""}
      isOptionEqualToValue={(o, v) => o.id === v.id}
      loading={list.isFetching}
      disabled={disabled}
      noOptionsText="맞는 창고가 없습니다"
      loadingText="찾는 중…"
      sx={sx ?? { minWidth: 260 }}
      renderInput={(params) => (
        <TextField
          {...params}
          label="창고"
          required={required}
          placeholder={placeholder}
          error={error}
          helperText={helperText}
        />
      )}
    />
  );
}
