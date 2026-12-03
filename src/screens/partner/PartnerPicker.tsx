import { Autocomplete, TextField } from "@mui/material";
import { useEffect, useState } from "react";
import { usePartnerList } from "./partners";

export interface PartnerChoice {
  id?: string;
  partnerName?: string;
}

const SEARCH_DELAY_MS = 300;

/**
 * 거래처 고르기 (공통 부품 "고르기"). 이름·사업자등록번호로 검색하고, 사용 중인 거래처만 20개까지
 * 보여 준다. 이미 고른 거래처는 사용 중지됐어도 그대로 보인다.
 */
export function PartnerPicker({
  label,
  value,
  onChange,
  disabled,
  error,
  helperText,
}: {
  label: string;
  value: PartnerChoice | null;
  onChange: (value: PartnerChoice | null) => void;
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
  const list = usePartnerList({
    keyword: keyword || undefined,
    isActive: true,
    size: 20,
    sort: ["partnerName,asc"],
  });

  return (
    <Autocomplete<PartnerChoice>
      value={value}
      onChange={(_, next) => onChange(next)}
      inputValue={input}
      onInputChange={(_, next) => setInput(next)}
      options={list.data?.items ?? []}
      // 검색은 서버가 한다.
      filterOptions={(options) => options}
      getOptionLabel={(option) => option.partnerName ?? ""}
      isOptionEqualToValue={(option, selected) => option.id === selected.id}
      loading={list.isFetching}
      disabled={disabled}
      noOptionsText="맞는 거래처가 없습니다"
      loadingText="찾는 중…"
      renderInput={(params) => (
        <TextField {...params} label={label} error={error} helperText={helperText} />
      )}
    />
  );
}
