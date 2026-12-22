import { Autocomplete, TextField } from "@mui/material";
import { useEffect, useState } from "react";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { warehouseKeys } from "../../api/invalidation";
import { pickerList, useExactEnter } from "../common/picker";
import { PickerEmpty, useInactiveCount } from "../common/PickerEmpty";
import {
  LOCATION_TYPES,
  placeOf,
  useLocationList,
  WAREHOUSES_PATH,
  type Location,
  type LocationType,
} from "./warehouses";

const SEARCH_DELAY_MS = 300;

/** "A-01 1층 선반 (본사 창고)"처럼 위치 코드·이름과 놓인 곳. */
export function locationLabel(location: Location | undefined | null): string {
  if (!location) return "";
  const place = placeOf(location);
  return `${location.locationCode ?? ""} ${location.locationName ?? ""}${place ? ` (${place})` : ""}`;
}

/**
 * 위치 고르기 (공통 부품 "고르기"). 위치 코드·이름으로 검색하고, 사용 중인 위치만 20개까지 보여
 * 준다. types를 주면 그 종류만, partnerId를 주면 그 업체의 외부 위치만(대여처).
 */
export function LocationPicker({
  label,
  types,
  partnerId,
  value,
  onChange,
  required,
  error,
  helperText,
}: {
  label: string;
  types?: LocationType[];
  partnerId?: string;
  value: Location | null;
  onChange: (value: Location | null) => void;
  required?: boolean;
  error?: boolean;
  helperText?: string;
}) {
  const [input, setInput] = useState("");
  const [keyword, setKeyword] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setKeyword(input.trim()), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [input]);
  // 고른 값의 이름이 칸에 들어 있을 뿐이면 검색하지 않는다. 다시 열면 다른 위치도 보인다.
  const searched = keyword && keyword !== locationLabel(value) ? keyword : undefined;
  const list = useLocationList({
    keyword: searched,
    locationType: types,
    partnerId,
    isActive: true,
    size: 20,
    sort: ["locationCode,asc"],
  });
  const inactiveQuery = {
    keyword: searched,
    locationType: types,
    partnerId,
    isActive: false,
    size: 1,
  };
  const inactive = useInactiveCount(
    warehouseKeys.locationList(inactiveQuery),
    async () =>
      unwrap(await api.GET("/api/v1/warehouse/location", { params: { query: inactiveQuery } })),
    !!searched && list.data?.totalCount === 0,
  );
  // 종류를 좁혔으면 그 이름으로 말한다(예: "등록된 수리처 위치가 없습니다").
  const kind = types
    ?.map((t) => LOCATION_TYPES.find((x) => x.value === t)?.label)
    .filter(Boolean)
    .join("·");
  const { onOpen, ...listProps } = pickerList(
    list,
    <PickerEmpty
      searched={!!searched}
      none="맞는 위치가 없습니다"
      empty={kind ? `등록된 ${kind} 위치가 없습니다` : "등록된 위치가 없습니다"}
      inactiveCount={inactive}
      inactiveText="사용 중지된 위치"
      manage={{
        need: "MASTER_MANAGE",
        to: `${WAREHOUSES_PATH}?tab=location`,
        label: "위치 등록",
      }}
    />,
  );
  const exactEnter = useExactEnter({
    input,
    keyword,
    setKeyword,
    list,
    codeOf: (location: Location) => location.locationCode,
    onPick: onChange,
    onOpen,
  });

  return (
    <Autocomplete<Location>
      value={value}
      onChange={(_, next) => onChange(next)}
      inputValue={input}
      onInputChange={(_, next) => setInput(next)}
      options={list.data?.items ?? []}
      filterOptions={(options) => options}
      getOptionLabel={locationLabel}
      isOptionEqualToValue={(option, selected) => option.id === selected.id}
      {...listProps}
      // 위치 코드를 끝까지 치고 Enter를 누르면 똑같은 위치 하나를 고른다.
      {...exactEnter}
      sx={{ minWidth: 260 }}
      renderInput={(params) => (
        <TextField
          {...params}
          required={required}
          label={label}
          error={error}
          helperText={helperText}
        />
      )}
    />
  );
}
