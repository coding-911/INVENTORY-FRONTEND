import { Autocomplete, Box, TextField } from "@mui/material";
import { useEffect, useMemo, useState } from "react";
import { formatQuantity } from "../common/lists";
import { pickerList, useExactEnter } from "../common/picker";
import { locationLabel } from "../warehouse/LocationPicker";
import { useLocationList, type Location } from "../warehouse/warehouses";
import { conditionLabel, useStockList, type StockCondition } from "./inventory";

const SEARCH_DELAY_MS = 300;
/** 한 제품이 놓인 자사 창고 위치는 이 정도면 모두 읽는다. 넘으면 많은 위치부터 보인다. */
const STOCK_ROWS = 200;

export type StockOwner =
  { ownerType: "OWN" } | { ownerType: "THIRD_PARTY"; ownerPartnerId?: string };

/** 처리 API는 소유를 보내지 않으면 자사(OWN) 재고에서 뺀다. 그래서 소유를 말하지 않으면 자사 재고만 본다. */
export const OWN_STOCK: StockOwner = { ownerType: "OWN" };

interface StockAt {
  location: Location;
  quantity: number;
}

/**
 * 한 제품의 자사 창고 위치별 재고(그 상태·소유만). 위치 고르기와 화면의 수량 검사가 같은 캐시를 읽는다.
 * 재고 줄은 위치 × 상태 × 소유 단위라 위치마다 더한다. 소유를 주지 않으면 자사 재고다(차입 재고는 넣지 않는다).
 */
export function useLocationStock(
  productId: string | undefined,
  stockCondition: StockCondition,
  owner: StockOwner = OWN_STOCK,
) {
  const stock = useStockList(
    {
      productId,
      stockCondition: [stockCondition],
      ownerType: owner.ownerType,
      ownerPartnerId: owner?.ownerType === "THIRD_PARTY" ? owner.ownerPartnerId : undefined,
      internalOnly: true,
      size: STOCK_ROWS,
      sort: ["quantity,desc"],
    },
    !!productId,
  );
  const byLocation = useMemo(() => {
    const map = new Map<string, StockAt>();
    for (const row of stock.data?.items ?? []) {
      const id = row.location?.id;
      if (!id) continue;
      const at = map.get(id);
      if (at) at.quantity += row.quantity ?? 0;
      else
        map.set(id, {
          // 재고 줄의 위치는 요약이라 고르기 값(위치 응답) 모양으로 채운다.
          location: { ...row.location, warehouse: row.warehouse } as Location,
          quantity: row.quantity ?? 0,
        });
    }
    return map;
  }, [stock.data]);
  return { byLocation, loaded: !!productId && stock.isSuccess, query: stock };
}

/**
 * 재고가 나가는 위치 고르기 (공통 부품 "재고 있는 위치 고르기"). 그 제품이 있는 자사 창고 위치를 많은 순으로 앞에 두고
 * 위치마다 "정상 12"처럼 수량을 보인다. 재고가 없는 위치는 "재고 없는 위치"로 뒤에 둔다(고를 수는 있다: 같은 날 앞 처리로
 * 들어올 수 있다). 제품을 아직 고르지 않았으면 위치만 고른다. 고른 위치의 수량은 칸 아래에 보인다.
 */
export function StockLocationPicker({
  label,
  productId,
  stockCondition = "AVAILABLE",
  owner,
  value,
  onChange,
  required,
  error,
  helperText,
}: {
  label: string;
  productId?: string;
  stockCondition?: StockCondition;
  owner?: StockOwner;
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
  const searching = keyword && keyword !== locationLabel(value) ? keyword : undefined;
  const list = useLocationList({
    keyword: searching,
    locationType: ["INTERNAL"],
    isActive: true,
    size: 20,
    sort: ["locationCode,asc"],
  });
  const { byLocation, loaded } = useLocationStock(productId, stockCondition, owner);
  const quantityOf = (location: Location) => byLocation.get(location.id ?? "")?.quantity ?? 0;

  const options = useMemo(() => {
    const word = searching?.toLowerCase();
    const matches = (location: Location) =>
      !word ||
      (location.locationCode ?? "").toLowerCase().includes(word) ||
      (location.locationName ?? "").toLowerCase().includes(word);
    const stocked = [...byLocation.values()]
      .filter((at) => at.quantity > 0 && matches(at.location))
      .sort((a, b) => b.quantity - a.quantity)
      .map((at) => at.location);
    const rest = (list.data?.items ?? []).filter(
      (location) => !byLocation.get(location.id ?? "")?.quantity,
    );
    return [...stocked, ...rest];
  }, [byLocation, list.data, searching]);

  const { onOpen, ...listProps } = pickerList(list, "맞는 위치가 없습니다");
  const exactEnter = useExactEnter({
    input,
    keyword,
    setKeyword,
    list: { isFetching: list.isFetching, data: { items: options } },
    codeOf: (location: Location) => location.locationCode,
    onPick: onChange,
    onOpen,
  });
  const condition = conditionLabel(stockCondition);
  const here =
    value && loaded ? `이 위치 ${condition} ${formatQuantity(quantityOf(value))}` : undefined;

  return (
    <Autocomplete<Location>
      value={value}
      onChange={(_, next) => onChange(next)}
      inputValue={input}
      onInputChange={(_, next) => setInput(next)}
      options={options}
      filterOptions={(all) => all}
      groupBy={
        loaded ? (o) => (quantityOf(o) > 0 ? "재고 있는 위치" : "재고 없는 위치") : undefined
      }
      getOptionLabel={locationLabel}
      isOptionEqualToValue={(option, selected) => option.id === selected.id}
      renderOption={({ key, ...props }, option) => {
        const quantity = quantityOf(option);
        return (
          <Box component="li" key={key} {...props} sx={{ display: "flex", gap: 2 }}>
            <span>{locationLabel(option)}</span>
            {loaded && (
              <Box
                component="span"
                sx={{
                  ml: "auto",
                  whiteSpace: "nowrap",
                  color: quantity > 0 ? "text.primary" : "text.secondary",
                }}
              >
                {quantity > 0 ? `${condition} ${formatQuantity(quantity)}` : "없음"}
              </Box>
            )}
          </Box>
        );
      }}
      {...listProps}
      {...exactEnter}
      sx={{ minWidth: 260 }}
      renderInput={(params) => (
        <TextField
          {...params}
          required={required}
          label={label}
          error={error}
          helperText={helperText ?? here}
        />
      )}
    />
  );
}
