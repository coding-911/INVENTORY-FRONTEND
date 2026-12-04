import { Autocomplete, TextField } from "@mui/material";
import { STATUS_OF_CONDITION, useEquipmentList, type Equipment } from "./equipment";

const MAX_OPTIONS = 200;

/** 미확인 시리얼 장비끼리도 구별되게 id 끝 6자리를 붙인다. */
function optionLabel(e: Equipment): string {
  return e.serialNo ?? `미확인 시리얼 · ${e.id?.slice(-6) ?? ""}`;
}

/**
 * 옮길 장비 고르기. 그 제품·위치·상태 재고에 있는 장비를 시리얼 순으로 200대까지 보여 주고 여러 대를
 * 고른다. 제품·위치를 고르기 전에는 비어 있다. original은 정정하는 처리의 원래 장비다. 지금은 다른
 * 곳에 있어(옮겨짐·납품됨·판정됨) 목록에 나오지 않으므로 항상 앞에 더한다(서버가 원래 처리를 취소한 뒤
 * 검사한다).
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
}) {
  const ready = Boolean(productId && locationId);
  const status = STATUS_OF_CONDITION[stockCondition];
  const list = useEquipmentList(
    {
      productId,
      locationId,
      status: status ? [status] : undefined,
      size: MAX_OPTIONS,
      sort: ["serialNo,asc"],
    },
    ready,
  );

  return (
    <Autocomplete<Equipment, true>
      multiple
      value={value}
      onChange={(_, next) => onChange(next)}
      options={
        ready
          ? [
              ...original,
              ...(list.data?.items ?? []).filter((e) => !original.some((o) => o.id === e.id)),
            ]
          : []
      }
      getOptionLabel={optionLabel}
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
          error={error}
          helperText={helperText ?? (ready ? undefined : "제품과 출발 위치를 먼저 고릅니다")}
        />
      )}
    />
  );
}
