import { Autocomplete, TextField, Typography } from "@mui/material";
import { useEffect, useState } from "react";
import { projectLabel } from "../project/projects";
import { serialLabel, useEquipmentList, type Equipment, type EquipmentQuery } from "./equipment";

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

/**
 * 장비 한 대를 시리얼로 찾아 고른다(S-64 반품할 장비, S-67 회수·대체 장비). query는 늘 거는 조건(상태·제품 등)이고,
 * 입력한 글자로 시리얼을 찾는다(시리얼 순 20대). 다른 줄에서 고른 장비(exclude)는 고를 수 없다.
 */
export function EquipmentSearchPicker({
  label,
  query,
  value,
  onChange,
  exclude = [],
  disabled,
  error,
  helperText,
}: {
  label: string;
  query: EquipmentQuery;
  value: Equipment | null;
  onChange: (value: Equipment | null) => void;
  exclude?: string[];
  disabled?: boolean;
  error?: boolean;
  helperText?: string;
}) {
  const [input, setInput] = useState("");
  const [keyword, setKeyword] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setKeyword(input.trim()), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [input]);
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

  return (
    <Autocomplete<Equipment>
      value={value}
      onChange={(_, next) => onChange(next)}
      inputValue={input}
      onInputChange={(_, next) => setInput(next)}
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
        <TextField {...params} label={label} error={error} helperText={helperText} />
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
