import { TextField, type TextFieldProps } from "@mui/material";

/** 서버가 받는 가장 큰 수량(32비트 정수). 바코드가 수량 칸에 들어가면 이보다 커진다. */
const MAX_QUANTITY = 2_147_483_647;

/** 수량 칸에서 보내기 전에 막을 것. 없으면 undefined. zero면 0도 된다(실사처럼 세어 보니 없는 것). */
export function quantityProblem(text: string, { zero = false } = {}): string | undefined {
  if (!/^\d+$/.test(text.trim()) || (!zero && Number(text) === 0)) {
    return `${zero ? 0 : 1} 이상의 수량을 넣어 주세요`;
  }
  return Number(text) > MAX_QUANTITY ? "수량이 너무 큽니다. 다시 확인해 주세요" : undefined;
}

/**
 * 수량·금액·환율 칸 (docs/screens/components.md). 붙여 넣은 숫자의 쉼표와 공백을 빼고 넘긴다("12,500,000" → "12500000").
 * type="number"를 쓰지 않는 까닭: 쉼표가 든 값을 붙여 넣으면 비워지고, 칸 위에서 마우스 휠을 굴리면 값이 바뀐다. 값은
 * 글자 그대로라 폼이 검사한다(quantityProblem). react-hook-form의 register를 그대로 펴도 된다.
 */
export function NumberField({
  decimal = false,
  onChange,
  slotProps,
  ...props
}: TextFieldProps & { decimal?: boolean }) {
  return (
    <TextField
      {...props}
      onChange={(event) => {
        const typed = event.target.value.replace(/[,\s]/g, "");
        if (typed !== event.target.value) event.target.value = typed;
        onChange?.(event);
      }}
      slotProps={{
        ...slotProps,
        htmlInput: {
          inputMode: decimal ? "decimal" : "numeric",
          autoComplete: "off",
          ...slotProps?.htmlInput,
        },
      }}
    />
  );
}
