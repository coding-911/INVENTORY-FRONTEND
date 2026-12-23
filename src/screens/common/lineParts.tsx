import { Box, Button, IconButton, Stack, Typography } from "@mui/material";
import type { useConfirm } from "./ConfirmDialog";
import type { LineColumn } from "./LineEntryTable";
import { formatQuantity } from "./lists";

// 줄 입력 표(LineEntryTable)를 쓰는 처리 화면(재고·납품·대차)이 같이 쓰는 칸과 도우미.

type Confirm = ReturnType<typeof useConfirm>["confirm"];

/**
 * 바꾸면 넣은 값이 지워질 때만 먼저 묻는다(어디서 어디로, 무엇을 지우는지). 지울 것이 없으면 바로 바꾼다.
 * clears는 "고른 장비 2대를 비웁니다"처럼 지우는 것이고, 없으면 묻지 않는다.
 */
export function askBeforeClear(
  confirm: Confirm,
  {
    title,
    from,
    to,
    clears,
    apply,
  }: { title: string; from?: string; to?: string; clears?: string; apply: () => void },
) {
  if (!clears) {
    apply();
    return;
  }
  confirm({
    title,
    confirmLabel: title,
    message: (
      <Stack spacing={1}>
        <Typography>
          {from || "없음"} → {to || "없음"}
        </Typography>
        <Typography>{clears}</Typography>
      </Stack>
    ),
    onConfirm: apply,
  });
}

/** 고른 장비가 있으면 비운다는 말. 없으면 묻지 않는다. */
export const clearsEquipment = (count: number) =>
  count > 0 ? `고른 장비 ${formatQuantity(count)}대를 비웁니다` : undefined;

/** 이번에 넣는 수량 열(LineColumn.main)의 폭과, 그 안의 수량 칸 폭. */
export const QUANTITY_WIDTH = { xs: 132, lg: 150 };
export const QUANTITY_FIELD = { width: "100%", minWidth: 112, maxWidth: 150 } as const;

/** 이번에 넣는 수량의 입력 글자: 그 줄에서 가장 크게, 오른쪽에. */
export const MAIN_INPUT = {
  "& .MuiInputBase-input": {
    height: "1.5rem",
    fontSize: "1.125rem",
    fontWeight: 700,
    textAlign: "right",
    "&::placeholder": { fontSize: "1rem", fontWeight: 400 },
  },
} as const;

/** 시리얼 줄의 수량 칸: 고른 대수. 아직 고르지 않은 0대는 흐리게. 글자 크기는 그 열을 따른다. */
export function PickedCount({ count, error }: { count: number; error?: boolean }) {
  return (
    <Box
      component="span"
      sx={{
        ...(count === 0 && { fontWeight: 400, color: "text.secondary" }),
        ...(error && { color: "error.main" }),
      }}
    >
      {formatQuantity(count)}대
    </Box>
  );
}

/** 줄 빼기 열. 줄이 둘 이상일 때만 둔다. */
export const removeColumn = (lineCount: number): LineColumn[] =>
  lineCount > 1 ? [{ key: "remove", header: "" }] : [];

export function RemoveLineButton({ name, onRemove }: { name: string; onRemove: () => void }) {
  return (
    <IconButton aria-label={`${name} 빼기`} onClick={onRemove}>
      ✕
    </IconButton>
  );
}

/**
 * 넘은 수 문구 "6 / 잔량 5". limits는 [이름, 한도]이고 처음 넘은 것으로 만든다. 넘지 않았으면 undefined.
 * 누르기 전에 그 칸에 바로 보인다.
 */
export function overText(
  entered: number,
  limits: readonly (readonly [name: string, limit: number])[],
): string | undefined {
  const over = limits.find(([, limit]) => entered > limit);
  return over && `${formatQuantity(entered)} / ${over[0]} ${formatQuantity(over[1])}`;
}

/**
 * 수량 줄을 한도로 한 번에 채운다. maxOf가 undefined나 0 이하를 주는 줄(시리얼 품목, 남은 것이 없는 품목)은 건너뛴다.
 */
export function fillLineQuantities<T>(
  lines: readonly T[],
  maxOf: (line: T, index: number) => number | undefined,
  set: (line: T, index: number, quantity: string) => void,
) {
  lines.forEach((line, index) => {
    const max = maxOf(line, index);
    if (max !== undefined && max > 0) set(line, index, String(max));
  });
}

/** 표 위의 "잔량 모두 채우기" 같은 일괄 채우기 버튼. 화면마다 이름만 다르다. */
export function FillAllButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Button variant="outlined" onClick={onClick}>
      {label}
    </Button>
  );
}
