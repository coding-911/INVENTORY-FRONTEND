import { InputAdornment, TextField, useForkRef, type TextFieldProps } from "@mui/material";
import { useLayoutEffect, useRef, useState } from "react";
import { formatQuantity } from "./lists";

/** 서버가 받는 가장 큰 수량(32비트 정수). 바코드가 수량 칸에 들어가면 이보다 커진다. */
const MAX_QUANTITY = 2_147_483_647;

/**
 * 시리얼을 넣는 품목 하나의 최대 수량. 한 대마다 한 줄을 보내므로, 바코드가 수량 칸에 들어가면 브라우저가 요청을 만들다
 * 멈춘다. 서버는 이만큼을 20초 안에 처리한다.
 */
export const MAX_SERIAL_QUANTITY = 10_000;

/**
 * 수량 칸에서 보내기 전에 막을 것. 없으면 undefined. zero면 0도 된다(실사처럼 세어 보니 없는 것). serial은 수량만큼
 * 시리얼 줄을 보내는 품목이다.
 */
export function quantityProblem(
  text: string,
  { zero = false, serial = false } = {},
): string | undefined {
  if (!/^\d+$/.test(text.trim()) || (!zero && Number(text) === 0)) {
    return `${zero ? 0 : 1} 이상의 수량을 넣어 주세요`;
  }
  if (Number(text) > MAX_QUANTITY) return "수량이 너무 큽니다. 다시 확인해 주세요";
  return serial && Number(text) > MAX_SERIAL_QUANTITY
    ? `시리얼 제품은 한 번에 ${formatQuantity(MAX_SERIAL_QUANTITY)}대까지 넣을 수 있습니다`
    : undefined;
}

/**
 * 수량·금액·환율 칸 (docs/screens/components.md). 붙여 넣은 숫자의 쉼표와 공백을 빼고 넘긴다("12,500,000" → "12500000").
 * type="number"를 쓰지 않는 까닭: 쉼표가 든 값을 붙여 넣으면 비워지고, 칸 위에서 마우스 휠을 굴리면 값이 바뀐다. 값은
 * 글자 그대로라 폼이 검사한다(quantityProblem). react-hook-form의 register를 그대로 펴도 된다.
 */
export function NumberField({
  decimal = false,
  unit,
  onChange,
  slotProps,
  inputRef,
  ...props
}: TextFieldProps & {
  decimal?: boolean;
  /** 수량 칸 뒤에 붙일 제품 단위("EA"). 비었으면 붙이지 않는다. */
  unit?: string | null;
}) {
  const shownUnit = unit?.trim();
  const input = useRef<HTMLInputElement | null>(null);
  const ref = useForkRef(input, inputRef);
  const [filled, setFilled] = useState(false);
  // register로 묶은 칸을 setValue로 채우면(잔량 모두 채우기 등) MUI는 값이 든 줄 몰라 칸 이름이 숫자와 겹친다.
  // 그려질 때마다 칸의 실제 값을 보고 칸 이름을 올린다(값이 바뀔 때만 다시 그려 끝없이 돌지 않는다).
  // eslint-disable-next-line react-hooks/exhaustive-deps -- setValue는 알림이 없어 매번 봐야 한다.
  useLayoutEffect(() => {
    const now = !!input.current?.value;
    if (now !== filled) setFilled(now);
  });
  return (
    <TextField
      {...props}
      inputRef={ref}
      onChange={(event) => {
        const typed = event.target.value.replace(/[,\s]/g, "");
        if (typed !== event.target.value) event.target.value = typed;
        setFilled(typed !== "");
        onChange?.(event);
      }}
      slotProps={{
        ...slotProps,
        // 비었으면 MUI가 정한다(누르고 있으면 올린다).
        inputLabel: { ...(filled ? { shrink: true } : {}), ...slotProps?.inputLabel },
        ...(shownUnit
          ? {
              input: {
                endAdornment: <InputAdornment position="end">{shownUnit}</InputAdornment>,
                ...slotProps?.input,
              },
            }
          : {}),
        htmlInput: {
          inputMode: decimal ? "decimal" : "numeric",
          autoComplete: "off",
          ...slotProps?.htmlInput,
        },
      }}
    />
  );
}
