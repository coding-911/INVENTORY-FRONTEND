import {
  Alert,
  Checkbox,
  Paper,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from "@mui/material";
import { formatQuantity } from "../common/lists";
import { useEquipmentList, type Equipment } from "../equipment/equipment";
import type { ProductChoice } from "../product/ProductPicker";
import { useStockList } from "./inventory";

/** 수리처 한 곳에서 한 번에 읽는 최대 건수(목록 최대 크기). */
const SIZE = 200;

/** 수리처에 나가 있는 수량 제품 한 줄. */
export interface OutstandingStock {
  product: ProductChoice;
  quantity: number;
}

/** 한 번에 읽는 수를 넘으면 "장비 230대 중 200대". */
function more(label: string, total = 0, unit: string): string {
  return total > SIZE
    ? `${label} ${formatQuantity(total)}${unit} 중 ${formatQuantity(SIZE)}${unit}`
    : "";
}

/**
 * S-66 수리 받기의 "수리처에 나가 있는 것"(OP5). 고른 수리처의 수리 중 장비와 수량 재고(자사)를 표로 보이고, 체크하면
 * 받을 줄을 채운다. 시리얼 제품은 장비마다 한 줄, 수량 제품은 제품마다 한 줄이다. 장비가 목록에 있는 제품은 재고 줄에서
 * 뺀다(같은 것을 두 번 보이지 않게). 받을 수 있는지는 서버가 수리처 재고로 다시 본다.
 */
export function RepairOutstanding({
  repairLocationId,
  isEquipmentChosen,
  isStockChosen,
  onEquipment,
  onStock,
}: {
  repairLocationId: string;
  isEquipmentChosen: (e: Equipment) => boolean;
  isStockChosen: (productId: string) => boolean;
  onEquipment: (e: Equipment, checked: boolean) => void;
  onStock: (stock: OutstandingStock, checked: boolean) => void;
}) {
  const equipment = useEquipmentList(
    { status: ["IN_REPAIR"], locationId: repairLocationId, size: SIZE, sort: ["serialNo,asc"] },
    !!repairLocationId,
  );
  const stock = useStockList(
    {
      locationId: repairLocationId,
      stockCondition: ["IN_REPAIR"],
      ownerType: "OWN",
      size: SIZE,
    },
    !!repairLocationId,
  );
  if (!repairLocationId) return null;
  if (equipment.isError || stock.isError) {
    return (
      <Alert severity="warning">수리처에 나가 있는 것을 읽지 못했습니다. 줄을 직접 채웁니다.</Alert>
    );
  }
  if (!equipment.data || !stock.data) return null;
  const devices = equipment.data.items ?? [];
  const missed = [
    more("장비", equipment.data.totalCount, "대"),
    more("수량 재고", stock.data.totalCount, "줄"),
  ].filter(Boolean);
  const serialProducts = new Set(devices.map((e) => e.product?.id));
  const counted: OutstandingStock[] = (stock.data.items ?? [])
    .filter((b) => b.product?.id && !serialProducts.has(b.product.id) && (b.quantity ?? 0) > 0)
    .map((b) => ({
      product: {
        id: b.product!.id,
        itemCode: b.product!.itemCode,
        productName: b.product!.productName,
        serialManaged: false,
      },
      quantity: b.quantity ?? 0,
    }));
  if (devices.length === 0 && counted.length === 0) {
    return <Alert severity="info">이 수리처에 나가 있는 것이 없습니다.</Alert>;
  }
  const productText = (p?: { itemCode?: string; productName?: string }) =>
    [p?.itemCode, p?.productName].filter(Boolean).join(" ");
  return (
    <Paper variant="outlined">
      <Typography variant="subtitle2" sx={{ px: 2, pt: 1.5 }} id="repair-outstanding">
        수리처에 나가 있는 것 · 체크하면 받을 줄에 넣습니다
      </Typography>
      {missed.length > 0 && (
        <Alert severity="info" sx={{ mx: 2, my: 1 }}>
          {`많아서 ${missed.join(", ")}만 보입니다. 표에 없는 것은 받을 품목 줄에 직접 넣어 주세요.`}
        </Alert>
      )}
      <TableContainer>
        <Table size="small" aria-labelledby="repair-outstanding">
          <TableHead>
            <TableRow>
              <TableCell padding="checkbox" />
              <TableCell>시리얼</TableCell>
              <TableCell>제품</TableCell>
              <TableCell align="right">수량</TableCell>
              <TableCell>마지막 처리일</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {devices.map((e) => (
              <TableRow key={e.id}>
                <TableCell padding="checkbox">
                  <Checkbox
                    checked={isEquipmentChosen(e)}
                    onChange={(_, checked) => onEquipment(e, checked)}
                    slotProps={{ input: { "aria-label": `${e.serialNo ?? "미확인"} 받기` } }}
                  />
                </TableCell>
                <TableCell>{e.serialNo ?? "미확인"}</TableCell>
                <TableCell>{productText(e.product)}</TableCell>
                <TableCell align="right">1</TableCell>
                <TableCell>{e.lastEventDate}</TableCell>
              </TableRow>
            ))}
            {counted.map((s) => (
              <TableRow key={s.product.id}>
                <TableCell padding="checkbox">
                  <Checkbox
                    checked={isStockChosen(s.product.id!)}
                    onChange={(_, checked) => onStock(s, checked)}
                    slotProps={{ input: { "aria-label": `${productText(s.product)} 받기` } }}
                  />
                </TableCell>
                <TableCell>—</TableCell>
                <TableCell>{productText(s.product)}</TableCell>
                <TableCell align="right">{formatQuantity(s.quantity)}</TableCell>
                <TableCell />
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
    </Paper>
  );
}
