import {
  Box,
  Chip,
  LinearProgress,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Typography,
} from "@mui/material";
import type { ReactNode } from "react";
import { Link, useSearchParams } from "react-router";
import { ExpandableRow } from "../common/ExpandableRow";
import { HiddenText } from "../common/HiddenText";
import { formatQuantity } from "../common/lists";
import { QueryNotice } from "../common/QueryState";
import { EQUIPMENT_PATH } from "../equipment/equipment";
import { useProduct } from "../product/products";
import { STOCK_CONDITIONS, useStockList, type StockBalance, type StockQuery } from "./inventory";
import { expandQuery, foldByLocation, locationViewPath, placeLabel } from "./stockRows";

/**
 * 재고 제품별 보기의 한 제품 행(U5-9). 펼치면 같은 필터의 이 제품 재고를 위치별로 접어 보인다(창고 · 위치, 상태별 수량,
 * 타사 소유 칩, 시리얼 제품은 그 위치의 장비 목록). 위치에는 배정이 없으므로 배정·배정 가능은 두지 않는다.
 */
export function StockProductRow({
  row,
  query,
  cells,
  colSpan,
}: {
  row: StockBalance;
  /** 목록에 걸린 조건. 펼친 행도 같은 조건으로 읽는다. */
  query: StockQuery;
  cells: ReactNode;
  colSpan: number;
}) {
  const product = row.product;
  return (
    <ExpandableRow label={`${product?.itemCode ?? ""} 위치별 수량`} cells={cells} colSpan={colSpan}>
      {product?.id && (
        <StockLocations productId={product.id} itemCode={product.itemCode} query={query} />
      )}
    </ExpandableRow>
  );
}

function StockLocations({
  productId,
  itemCode,
  query,
}: {
  productId: string;
  itemCode?: string;
  query: StockQuery;
}) {
  const [search] = useSearchParams();
  const lines = useStockList(expandQuery(query, productId));
  // 시리얼 제품만 "장비 보기"를 둔다. 재고 응답의 제품에는 시리얼 관리 여부가 없다.
  const serial = useProduct(productId).data?.serialManaged === true;
  const rows = foldByLocation(lines.data?.items ?? []);
  const more = (lines.data?.totalCount ?? 0) > (lines.data?.items?.length ?? 0);

  return (
    <Box sx={{ py: 1, pl: 6 }}>
      <QueryNotice query={lines} />
      {lines.isPending && (
        <LinearProgress aria-label={`${itemCode ?? ""} 위치별 수량 불러오는 중`} />
      )}
      {lines.data && rows.length === 0 && (
        <Typography variant="body2" color="text.secondary">
          조건에 맞는 위치가 없습니다.
        </Typography>
      )}
      {rows.length > 0 && (
        <Table size="small" aria-label={`${itemCode ?? ""} 위치별 수량`} sx={{ width: "auto" }}>
          <TableHead>
            <TableRow>
              <TableCell>위치</TableCell>
              {STOCK_CONDITIONS.map((c) => (
                <TableCell key={c.value} align="right">
                  {c.label}
                </TableCell>
              ))}
              {serial && (
                <TableCell>
                  <HiddenText>장비</HiddenText>
                </TableCell>
              )}
            </TableRow>
          </TableHead>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.key}>
                <TableCell>
                  {placeLabel(r)}{" "}
                  <Typography component="span" variant="caption" color="text.secondary">
                    {r.location?.locationCode}
                  </Typography>
                  {r.ownerType === "THIRD_PARTY" && (
                    <Chip
                      size="small"
                      variant="outlined"
                      label={`타사 ${r.ownerPartner?.partnerName ?? ""}`.trim()}
                      sx={{ ml: 1 }}
                    />
                  )}
                </TableCell>
                {STOCK_CONDITIONS.map((c) => (
                  <TableCell key={c.value} align="right">
                    {formatQuantity(r.quantities[c.value] ?? 0)}
                  </TableCell>
                ))}
                {serial && (
                  <TableCell>
                    <Link
                      to={`${EQUIPMENT_PATH}?productId=${productId}&locationId=${r.location?.id}`}
                      aria-label={`${placeLabel(r)} ${itemCode ?? ""} 장비 보기`}
                    >
                      장비 보기 ▸
                    </Link>
                  </TableCell>
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {more && (
        <Typography variant="body2" sx={{ mt: 1 }}>
          재고 줄이 많아 앞의 {formatQuantity(lines.data?.items?.length)}줄만 접었습니다.{" "}
          <Link to={locationViewPath(search, productId)}>위치별 보기에서 모두 보기</Link>
        </Typography>
      )}
    </Box>
  );
}
