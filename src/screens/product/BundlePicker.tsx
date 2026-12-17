import { Autocomplete, TextField } from "@mui/material";
import { useEffect, useState } from "react";
import { bundleLabel, componentsLabel, useBundleList, type Bundle } from "./bundles";

const SEARCH_DELAY_MS = 300;

/** 구성 묶음 고르기. 묶음 코드·이름으로 찾고, 사용 중인 묶음만 20개까지 구성품과 함께 보여 준다. */
export function BundlePicker({
  value,
  onChange,
  required,
  error,
  helperText,
}: {
  value: Bundle | null;
  onChange: (value: Bundle | null) => void;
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
  const list = useBundleList({
    // 고른 값의 이름이 칸에 들어 있을 뿐이면 검색하지 않는다. 다시 열면 다른 묶음도 보인다.
    keyword: keyword && keyword !== bundleLabel(value) ? keyword : undefined,
    isActive: true,
    size: 20,
    sort: ["bundleCode,asc"],
  });

  return (
    <Autocomplete<Bundle>
      value={value}
      onChange={(_, next) => onChange(next)}
      inputValue={input}
      onInputChange={(_, next) => setInput(next)}
      options={list.data?.items ?? []}
      filterOptions={(options) => options}
      getOptionLabel={bundleLabel}
      renderOption={({ key, ...props }, option) => (
        <li key={key} {...props}>
          {bundleLabel(option)} · {componentsLabel(option.components) || "구성품 없음"}
        </li>
      )}
      // 구성품이 없는 묶음은 납품할 수 없다(서버 NO_COMPONENTS).
      getOptionDisabled={(option) => !option.components?.length}
      isOptionEqualToValue={(option, selected) => option.id === selected.id}
      loading={list.isFetching}
      noOptionsText="맞는 묶음이 없습니다"
      loadingText="찾는 중…"
      sx={{ minWidth: 320 }}
      renderInput={(params) => (
        <TextField
          {...params}
          required={required}
          label="구성 묶음"
          error={error}
          helperText={helperText}
        />
      )}
    />
  );
}
