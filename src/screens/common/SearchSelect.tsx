import {
  Autocomplete,
  Box,
  Checkbox,
  createFilterOptions,
  TextField,
  type SxProps,
  type Theme,
} from "@mui/material";
import { useMemo, type Ref } from "react";

export interface SearchOption {
  value: string;
  label: string;
}

// 앞뒤 공백은 빼고 글자가 든 것을 찾는다(대소문자 구분 없음).
const filterOptions = createFilterOptions<SearchOption>({ trim: true });
const ELLIPSIS = { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" };
const NONE = "맞는 것이 없습니다";

/**
 * 내용이 같으면 전에 넘긴 값을 그대로 쓴다. Autocomplete는 value가 다른 객체면 바뀐 것으로 보고 치던 글자를 지우는데,
 * 목록을 다시 읽기만 해도 화면이 새로 그려져 객체가 바뀐다.
 */
function useSame<T>(value: T): T {
  const text = JSON.stringify(value);
  return useMemo(() => JSON.parse(text) as T, [text]);
}

interface CommonProps {
  label: string;
  options: SearchOption[];
  disabled?: boolean;
  sx?: SxProps<Theme>;
}

/**
 * 화면이 이미 가진 목록에서 글자로 찾아 하나를 고르는 칸. 자료에 따라 늘어나거나 여덟 개가 넘는 목록에 쓰고, 그보다 적으면
 * Select를 쓴다. 서버에서 찾는 것은 제품·거래처 같은 고르기 부품을 쓴다. value는 고르지 않았으면 빈 글자다.
 * emptyLabel이 있으면 비울 수 있다: 맨 앞에 그 이름(필터는 "전체", 선택 항목은 "없음")을 두고 지우기 버튼을 보인다.
 */
export function SearchSelect({
  label,
  options,
  value,
  onChange,
  emptyLabel,
  disabled,
  required,
  error,
  helperText,
  emptyText = NONE,
  inputRef,
  onBlur,
  sx,
}: CommonProps & {
  value: string;
  onChange: (value: string) => void;
  emptyLabel?: string;
  required?: boolean;
  error?: boolean;
  helperText?: string;
  /** 목록이 비었을 때의 문구. */
  emptyText?: string;
  inputRef?: Ref<HTMLInputElement>;
  onBlur?: () => void;
}) {
  const selected = useSame(options.find((o) => o.value === value) ?? null);
  return (
    <Autocomplete<SearchOption, false, boolean>
      value={selected}
      onChange={(_, next) => onChange(next?.value ?? "")}
      options={emptyLabel ? [{ value: "", label: emptyLabel }, ...options] : options}
      filterOptions={filterOptions}
      getOptionKey={(o) => o.value}
      isOptionEqualToValue={(o, v) => o.value === v.value}
      noOptionsText={options.length ? NONE : emptyText}
      disableClearable={!emptyLabel}
      autoHighlight
      disabled={disabled}
      sx={sx}
      renderInput={(params) => (
        <TextField
          {...params}
          label={label}
          required={required}
          error={error}
          helperText={helperText}
          inputRef={inputRef}
          onBlur={onBlur}
        />
      )}
    />
  );
}

// 고른 것이 늘어도 칸이 커지지 않게 이름을 한 줄로 잇고, 치는 동안은 치는 자리를 넓힌다.
const ONE_LINE: SxProps<Theme> = {
  "& .MuiAutocomplete-inputRoot": { flexWrap: "nowrap" },
  "& .MuiAutocomplete-inputRoot .MuiAutocomplete-input": { minWidth: 8 },
  "& .Mui-focused.MuiAutocomplete-inputRoot .MuiAutocomplete-input": { minWidth: 80 },
};

/** 글자로 찾아 여러 개를 고르는 칸(목록 필터). 고른 이름을 한 줄로 잇는다. 목록에 없는 값은 값 그대로 보인다. */
export function SearchMultiSelect({
  label,
  options,
  value,
  onChange,
  disabled,
  sx,
}: CommonProps & { value: string[]; onChange: (value: string[]) => void }) {
  const chosen = useSame(
    value.map((v) => options.find((o) => o.value === v) ?? { value: v, label: v }),
  );
  return (
    <Autocomplete<SearchOption, true>
      multiple
      value={chosen}
      onChange={(_, next) => onChange(next.map((o) => o.value))}
      options={options}
      filterOptions={filterOptions}
      getOptionKey={(o) => o.value}
      isOptionEqualToValue={(o, v) => o.value === v.value}
      noOptionsText={NONE}
      autoHighlight
      disableCloseOnSelect
      disabled={disabled}
      sx={[ONE_LINE, ...(Array.isArray(sx) ? sx : [sx])]}
      renderValue={(picked) => {
        const names = picked.map((o) => o.label).join(", ");
        return (
          <Box component="span" title={names} sx={{ pl: 0.75, minWidth: 0, ...ELLIPSIS }}>
            {names}
          </Box>
        );
      }}
      renderOption={({ key, ...props }, option, { selected }) => (
        <li key={key} {...props}>
          <Checkbox
            size="small"
            checked={selected}
            tabIndex={-1}
            disableRipple
            // 손가락으로 누르는 체크박스는 44px라, 항목의 위아래 여백만큼 겹쳐 항목도 44px로 둔다.
            sx={{ p: 0, mr: 1, "@media (pointer: coarse)": { my: -0.75 } }}
          />
          {option.label}
        </li>
      )}
      renderInput={(params) => <TextField {...params} label={label} />}
    />
  );
}
