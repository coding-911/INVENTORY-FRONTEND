import { IconButton, Stack, Typography } from "@mui/material";
import type { useConfirm } from "../common/ConfirmDialog";
import type { LineColumn } from "../common/LineEntryTable";
import { formatQuantity } from "../common/lists";
import { conditionLabel, type StockCondition } from "./inventory";
import { useLocationStock, type StockOwner } from "./StockLocationPicker";

// 재고 처리 화면(옮기기·수리·폐기·입고·초기 재고)의 줄 입력 표가 같이 쓰는 칸.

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

/**
 * 수량 줄에 넣은 수가 고른 위치의 재고(그 상태·소유)보다 많으면 그 까닭. 재고 있는 위치 고르기와 같은 조회를 읽는다.
 * 막지는 않는다: 읽어 둔 재고가 그새 바뀌었을 수 있어 마지막 검사는 서버가 한다. 시리얼 줄은 그 위치의 장비만 고르므로
 * 보지 않는다.
 */
export function useOverStock({
  productId,
  stockCondition,
  owner,
  locationId,
  quantity,
}: {
  productId?: string;
  stockCondition: StockCondition;
  owner?: StockOwner;
  locationId?: string;
  quantity: string;
}) {
  const { byLocation, loaded } = useLocationStock(productId, stockCondition, owner);
  const wanted = Number(quantity);
  if (!loaded || !locationId || !Number.isFinite(wanted) || wanted <= 0) return undefined;
  const stock = byLocation.get(locationId)?.quantity ?? 0;
  return wanted > stock
    ? `이 위치 ${conditionLabel(stockCondition)} 재고(${formatQuantity(stock)})보다 많습니다`
    : undefined;
}

/** 시리얼 줄의 수량 칸: 고른 대수. */
export function PickedCount({ count }: { count: number }) {
  return <Typography sx={{ pt: 1 }}>{formatQuantity(count)}대</Typography>;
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
