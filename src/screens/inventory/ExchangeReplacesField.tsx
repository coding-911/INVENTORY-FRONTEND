import { Autocomplete, TextField } from "@mui/material";
import { useEquipmentList } from "../equipment/equipment";

/**
 * 발주 입고의 "대신 받는 장비"(EQ11). 이 발주에 교환 요청으로 반품했고 아직 대신 받지 않은 같은 제품의 장비를 고르면, 고른
 * 순서대로 위 시리얼 첫 줄부터 짝지어 새 장비와 잇는다. 고를 장비가 없으면 그리지 않는다. 비워도 된다(교환이 아닌 입고).
 */
export function ExchangeReplacesField({
  documentId,
  productId,
  value,
  onChange,
  quantity,
  error,
}: {
  documentId: string;
  productId: string | undefined;
  value: string[];
  onChange: (ids: string[]) => void;
  quantity: number;
  error?: string;
}) {
  const list = useEquipmentList(
    { exchangeDocumentId: documentId, productId, size: 100 },
    !!productId,
  );
  const options = list.data?.items ?? [];
  if (options.length === 0 && value.length === 0) return null;
  const serialOf = (id: string) => options.find((e) => e.id === id)?.serialNo ?? "시리얼 미확인";
  return (
    <Autocomplete<string, true>
      multiple
      options={options.map((e) => e.id!)}
      value={value}
      onChange={(_, next) => onChange(next)}
      getOptionLabel={serialOf}
      renderInput={(params) => (
        <TextField
          {...params}
          label="대신 받는 장비(선택)"
          error={!!error}
          helperText={
            error ??
            `교환 요청으로 반품한 장비 중 이번에 대신 받은 것을 고릅니다. 고른 순서대로 위 시리얼 첫 줄부터 이어집니다${quantity ? ` (${quantity}대까지)` : ""}`
          }
        />
      )}
    />
  );
}
