import { Autocomplete, TextField } from "@mui/material";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { userKeys } from "../../api/invalidation";
import type { components } from "../../api/schema";
import { useMe } from "../../auth/me";

export type StockOperator = components["schemas"]["UserOptionResponse"];

/** 재고 담당자 목록: STOCK_OPERATE가 있는 사용 중인 계정, 이름순. 많지 않아 한 번에 받고 화면에서 찾는다. */
export function useStockOperators() {
  return useQuery({
    queryKey: userKeys.stockOperators,
    queryFn: async () => unwrap(await api.GET("/api/v1/user/stock-operator")),
  });
}

/** 재고 담당자 고르기. 실사 담당자를 정하거나(S-80 준비) 실사 목록을 담당자로 찾을 때 쓴다. */
export function StockOperatorPicker({
  label = "담당자",
  value,
  onChange,
  required,
  size,
  error,
  helperText,
}: {
  label?: string;
  value: StockOperator | null;
  onChange: (value: StockOperator | null) => void;
  required?: boolean;
  size?: "small" | "medium";
  error?: boolean;
  helperText?: string;
}) {
  const operators = useStockOperators();
  const me = useMe();
  const name = (o: StockOperator) => (o.id === me.data?.id ? `${o.name} (나)` : (o.name ?? ""));

  return (
    <Autocomplete<StockOperator>
      value={value}
      onChange={(_, next) => onChange(next)}
      options={operators.data ?? []}
      getOptionLabel={name}
      isOptionEqualToValue={(option, selected) => option.id === selected.id}
      loading={operators.isFetching}
      noOptionsText="재고 처리 권한이 있는 계정이 없습니다"
      loadingText="불러오는 중…"
      size={size}
      sx={{ minWidth: 200 }}
      renderInput={(params) => (
        <TextField
          {...params}
          label={label}
          required={required}
          error={error}
          helperText={helperText}
        />
      )}
    />
  );
}
