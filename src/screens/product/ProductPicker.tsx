import { Autocomplete, TextField } from "@mui/material";
import { useEffect, useState } from "react";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { productKeys } from "../../api/invalidation";
import { pickerList, useExactEnter } from "../common/picker";
import { PickerEmpty, useInactiveCount } from "../common/PickerEmpty";
import { PRODUCT_NEW_PATH, useProductList } from "./products";

export interface ProductChoice {
  id?: string;
  itemCode?: string;
  productName?: string;
  /** 수량 단위("EA"). 수량 칸 뒤에 붙인다. */
  unit?: string;
  serialManaged?: boolean;
  isActive?: boolean;
}

const SEARCH_DELAY_MS = 300;

/** "01230850 UPS 3kVA"처럼 Item Code와 제품명. */
export function productLabel(product: ProductChoice | undefined | null): string {
  return product ? `${product.itemCode ?? ""} ${product.productName ?? ""}`.trim() : "";
}

/** 고르기 칸에 보이는 글자. 사용 중지된 제품에는 표시를 붙인다. */
const optionLabel = (product: ProductChoice) =>
  product.isActive === false ? `${productLabel(product)} (사용 중지)` : productLabel(product);

/**
 * 제품 고르기 (공통 부품 "고르기"). Item Code·제품명·모델명으로 검색하고, 사용 중인 제품만 20개까지
 * 보여 준다. 지난 일을 넣을 때(기준일 전 납품 장비)는 includeInactive로 사용 중지된 제품도 보여 주고
 * "(사용 중지)"를 붙인다.
 */
export function ProductPicker({
  label = "제품",
  value,
  onChange,
  disabled,
  includeInactive = false,
  required,
  error,
  helperText,
}: {
  label?: string;
  includeInactive?: boolean;
  value: ProductChoice | null;
  onChange: (value: ProductChoice | null) => void;
  disabled?: boolean;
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
  // 고른 값의 이름이 칸에 들어 있을 뿐이면 검색하지 않는다. 다시 열면 다른 제품도 보인다.
  const searched = keyword && keyword !== (value ? optionLabel(value) : "") ? keyword : undefined;
  const list = useProductList({
    keyword: searched,
    isActive: includeInactive ? undefined : true,
    size: 20,
    sort: ["itemCode,asc"],
  });
  const inactiveQuery = { keyword: searched, isActive: false, size: 1 };
  const inactive = useInactiveCount(
    productKeys.list(inactiveQuery),
    async () => unwrap(await api.GET("/api/v1/product", { params: { query: inactiveQuery } })),
    !includeInactive && !!searched && list.data?.totalCount === 0,
  );
  const { onOpen, ...listProps } = pickerList(
    list,
    <PickerEmpty
      searched={!!searched}
      none="맞는 제품이 없습니다"
      empty="등록된 제품이 없습니다"
      inactiveCount={inactive}
      inactiveText="사용 중지된 제품"
      manage={{ need: "PRODUCT_MANAGE", to: PRODUCT_NEW_PATH, label: "제품 등록" }}
    />,
  );
  const exactEnter = useExactEnter({
    input,
    keyword,
    setKeyword,
    list,
    codeOf: (product: ProductChoice) => product.itemCode,
    onPick: onChange,
    onOpen,
  });

  return (
    <Autocomplete<ProductChoice>
      value={value}
      onChange={(_, next) => onChange(next)}
      inputValue={input}
      onInputChange={(_, next) => setInput(next)}
      options={list.data?.items ?? []}
      // 검색은 서버가 한다.
      filterOptions={(options) => options}
      getOptionLabel={optionLabel}
      isOptionEqualToValue={(option, selected) => option.id === selected.id}
      {...listProps}
      // Item Code를 끝까지 치고 Enter를 누르면 똑같은 제품 하나를 고른다.
      {...exactEnter}
      disabled={disabled}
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
