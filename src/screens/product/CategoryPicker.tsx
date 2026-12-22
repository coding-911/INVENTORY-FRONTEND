import { Autocomplete, TextField, type SxProps, type Theme } from "@mui/material";
import { useEffect, useState } from "react";
import { pickerList } from "../common/picker";
import { PickerEmpty } from "../common/PickerEmpty";
import {
  CATEGORIES_PATH,
  categoryLabel,
  useCategoriesById,
  useCategory,
  useCategoryList,
  type Category,
} from "./categories";

const SEARCH_DELAY_MS = 300;
const MAX_OPTIONS = 20;

/** 입력한 글자를 잠시 뒤 검색어로 쓴다. 고른 값의 이름이 입력칸에 있을 때는 찾지 않는다. */
function useKeyword(input: string, selectedLabel: string) {
  const [keyword, setKeyword] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setKeyword(input.trim()), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [input]);
  return keyword && keyword !== selectedLabel ? keyword : undefined;
}

/**
 * 품목군 하나 고르기. 코드·이름으로 서버에서 찾는다(표시 순서 순 20개). value는 품목군 id라 주소의 필터를
 * 그대로 넣을 수 있고, 이름은 한 건 조회로 읽는다. activeOnly면 사용 중인 것만 고를 수 있다. 지금 값이 사용
 * 중지된 품목군이면(제품 수정) 그대로 보인다.
 */
export function CategoryPicker({
  label = "품목군",
  value,
  onChange,
  activeOnly = false,
  disabled,
  required,
  error,
  helperText,
  sx,
}: {
  label?: string;
  value: string | undefined;
  onChange: (id: string | undefined) => void;
  activeOnly?: boolean;
  disabled?: boolean;
  required?: boolean;
  error?: boolean;
  helperText?: string;
  sx?: SxProps<Theme>;
}) {
  const selected = useCategory(value || undefined).data ?? null;
  const [input, setInput] = useState("");
  const keyword = useKeyword(input, categoryLabel(selected ?? undefined));
  const list = useCategoryList(
    { keyword, isActive: activeOnly ? true : undefined, size: MAX_OPTIONS },
    !disabled,
  );

  return (
    <Autocomplete<Category>
      value={value ? selected : null}
      onChange={(_, next) => onChange(next?.id)}
      inputValue={input}
      onInputChange={(_, next) => setInput(next)}
      options={list.data?.items ?? []}
      // 검색은 서버가 한다.
      filterOptions={(options) => options}
      getOptionLabel={categoryLabel}
      getOptionKey={(o) => o.id ?? ""}
      isOptionEqualToValue={(o, v) => o.id === v.id}
      {...pickerList(
        list,
        <PickerEmpty
          searched={!!keyword}
          none="맞는 품목군이 없습니다"
          empty="등록된 품목군이 없습니다"
          manage={{ need: "MASTER_MANAGE", to: CATEGORIES_PATH, label: "품목군 관리" }}
        />,
      )}
      disabled={disabled}
      sx={sx ?? { minWidth: 200 }}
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

/** 품목군 여러 개 고르기(목록 필터). value는 품목군 id들이다. */
export function CategoryMultiPicker({
  label = "품목군",
  value,
  onChange,
  sx,
}: {
  label?: string;
  value: string[];
  onChange: (ids: string[]) => void;
  sx?: SxProps<Theme>;
}) {
  const known = useCategoriesById(value);
  const selected = value
    .map((id) => known.find((c) => c.id === id))
    .filter((c): c is Category => !!c);
  const [input, setInput] = useState("");
  const keyword = useKeyword(input, "");
  const list = useCategoryList({ keyword, size: MAX_OPTIONS });

  return (
    <Autocomplete<Category, true>
      multiple
      value={selected}
      onChange={(_, next) => onChange(next.map((c) => c.id ?? ""))}
      inputValue={input}
      onInputChange={(_, next, reason) => {
        // 고른 뒤 입력칸을 비우지 않으면 다음 검색에 남는다.
        if (reason !== "reset") setInput(next);
      }}
      options={list.data?.items ?? []}
      filterOptions={(options) => options}
      getOptionLabel={categoryLabel}
      getOptionKey={(o) => o.id ?? ""}
      isOptionEqualToValue={(o, v) => o.id === v.id}
      {...pickerList(list, "맞는 품목군이 없습니다")}
      disableCloseOnSelect
      sx={sx ?? { minWidth: 240 }}
      renderInput={(params) => <TextField {...params} label={label} />}
    />
  );
}
