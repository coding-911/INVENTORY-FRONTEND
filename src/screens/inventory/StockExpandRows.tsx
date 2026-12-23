import {
  Box,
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
import { useOuterColumnWidths } from "../common/columnWidths";
import { ExpandableRow } from "../common/ExpandableRow";
import { HiddenText } from "../common/HiddenText";
import { formatQuantity } from "../common/lists";
import { QueryNotice } from "../common/QueryState";
import { EQUIPMENT_PATH } from "../equipment/equipment";
import { useProduct } from "../product/products";
import { STOCK_CONDITIONS, useStockList, type StockBalance, type StockQuery } from "./inventory";
import { StockQuantity } from "./StockQuantity";
import { expandQuery, foldByLocation, locationViewPath, placeLabel } from "./stockRows";

/** 표 칸의 좌우 여백(theme의 sizeSmall). */
const CELL_PADDING = 10;

/**
 * 재고 제품별 보기의 한 제품 행(U5-9). 펼치면 같은 필터의 이 제품 재고를 위치별로 접어 보인다(창고 · 위치, 상태별 수량,
 * 타사 소유, 시리얼 제품은 그 위치의 장비 목록). 위치에는 배정이 없으므로 배정·배정 가능은 두지 않는다.
 */
export function StockProductRow({
  row,
  query,
  cells,
  colSpan,
  leadColumns,
}: {
  row: StockBalance;
  /** 목록에 걸린 조건. 펼친 행도 같은 조건으로 읽는다. */
  query: StockQuery;
  cells: ReactNode;
  colSpan: number;
  /** 바깥 표에서 상태 열 앞에 있는 열의 수(펼침 열 포함). 합쳐서 위치 칸으로 쓴다. */
  leadColumns: number;
}) {
  const product = row.product;
  return (
    <ExpandableRow
      label={`${product?.itemCode ?? ""} 위치별 수량`}
      cells={cells}
      colSpan={colSpan}
      flush
    >
      {product?.id && (
        <StockLocations
          productId={product.id}
          itemCode={product.itemCode}
          query={query}
          leadColumns={leadColumns}
        />
      )}
    </ExpandableRow>
  );
}

function StockLocations({
  productId,
  itemCode,
  query,
  leadColumns,
}: {
  productId: string;
  itemCode?: string;
  query: StockQuery;
  leadColumns: number;
}) {
  const [search] = useSearchParams();
  const lines = useStockList(expandQuery(query, productId));
  // 시리얼 제품만 "장비 보기"를 둔다. 재고 응답의 제품에는 시리얼 관리 여부가 없다.
  const serial = useProduct(productId).data?.serialManaged === true;
  const rows = foldByLocation(lines.data?.items ?? []);
  const more = (lines.data?.totalCount ?? 0) > (lines.data?.items?.length ?? 0);

  // 바깥 표의 열: 펼침, Item Code, 제품명, (제품별 보기면 배정, 배정 가능), 상태 넷, 합계.
  const { ref, widths } = useOuterColumnWidths();
  const measured = widths.length > 0;
  const inner = measured
    ? [
        widths.slice(0, leadColumns).reduce((sum, w) => sum + w, 0),
        ...widths.slice(leadColumns, leadColumns + STOCK_CONDITIONS.length + (serial ? 1 : 0)),
      ]
    : [];
  // 위치 코드는 Item Code 열, 위치 이름은 제품명 열에서 시작한다.
  const codeStart = measured ? `${widths[0]! + CELL_PADDING}px` : 0;

  return (
    <Box ref={ref} sx={{ contain: "inline-size", pt: 0.5, pb: 1.25 }}>
      <Box sx={{ pl: codeStart, pr: `${CELL_PADDING}px` }}>
        <QueryNotice query={lines} />
        {lines.isPending && (
          <LinearProgress aria-label={`${itemCode ?? ""} 위치별 수량 불러오는 중`} />
        )}
        {lines.data && rows.length === 0 && (
          <Typography variant="body2" color="text.secondary">
            조건에 맞는 위치가 없습니다.
          </Typography>
        )}
      </Box>
      {rows.length > 0 && (
        <Table
          size="small"
          aria-label={`${itemCode ?? ""} 위치별 수량`}
          sx={{
            ...(measured
              ? { tableLayout: "fixed", width: inner.reduce((sum, w) => sum + w, 0) }
              : { width: "auto" }),
            "& td": { border: 0, py: 0.5, whiteSpace: "normal" },
          }}
        >
          {measured && (
            <colgroup>
              {inner.map((width, i) => (
                <col key={i} style={{ width }} />
              ))}
            </colgroup>
          )}
          {/* 열이 바로 위 표와 맞으므로 머리는 화면 읽기 프로그램에만 읽힌다. */}
          <TableHead sx={{ "& th": { p: 0, border: 0, lineHeight: 0 } }}>
            <TableRow>
              <TableCell>
                <HiddenText>위치</HiddenText>
              </TableCell>
              {STOCK_CONDITIONS.map((c) => (
                <TableCell key={c.value}>
                  <HiddenText>{c.label}</HiddenText>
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
                  <Box
                    sx={{
                      display: "flex",
                      alignItems: "center",
                      pl: measured ? `${widths[0]}px` : 0,
                    }}
                  >
                    {placeLabel(r)}{" "}
                    <Box
                      component="span"
                      sx={{
                        // 읽는 차례는 이름 다음이지만 화면에서는 코드를 앞 열에 둔다.
                        order: -1,
                        flexShrink: 0,
                        minWidth: measured ? widths[1] : undefined,
                        pr: 1,
                        whiteSpace: "nowrap",
                        color: "text.secondary",
                      }}
                    >
                      {r.location?.locationCode}
                    </Box>
                    {r.ownerType === "THIRD_PARTY" && (
                      <Box
                        component="span"
                        sx={{ ml: 1.5, flexShrink: 0, color: "text.secondary" }}
                      >
                        {`타사 ${r.ownerPartner?.partnerName ?? ""}`.trim()}
                      </Box>
                    )}
                  </Box>
                </TableCell>
                {STOCK_CONDITIONS.map((c) => (
                  <TableCell key={c.value} align="right">
                    <StockQuantity value={r.quantities[c.value] ?? 0} condition={c.value} />
                  </TableCell>
                ))}
                {serial && (
                  <TableCell align="right" sx={{ pl: 0, "&&": { whiteSpace: "nowrap" } }}>
                    <Link
                      to={`${EQUIPMENT_PATH}?productId=${productId}&locationId=${r.location?.id}`}
                      aria-label={`${placeLabel(r)} ${itemCode ?? ""} 장비 보기`}
                      style={{ textDecoration: "none" }}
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
        <Typography variant="body2" sx={{ mt: 1, pl: codeStart }}>
          재고 줄이 많아 앞의 {formatQuantity(lines.data?.items?.length)}줄만 접었습니다.{" "}
          <Link to={locationViewPath(search, productId)}>위치별 보기에서 모두 보기</Link>
        </Typography>
      )}
    </Box>
  );
}
