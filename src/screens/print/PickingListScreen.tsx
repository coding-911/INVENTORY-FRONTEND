import { Box, Table, TableBody, TableCell, TableHead, TableRow, Typography } from "@mui/material";
import { useQueries } from "@tanstack/react-query";
import { useSearchParams } from "react-router";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { inventoryKeys, productKeys } from "../../api/invalidation";
import { formatQuantityUnit } from "../common/lists";
import { QueryState } from "../common/QueryState";
import { today } from "../common/work";
import { LOANS_PATH, loanTitle, movableQuantity, useLoan } from "../loan/loans";
import { TRADE_DOCUMENTS_PATH, useTradeDocument } from "../project/projects";
import { PrintPage, SerialBlanks } from "./PrintPage";

/** 피킹 리스트 주소. 출고할 매출서(documentId)나 대여(loanId) 하나. */
export const PICKING_PATH = "/print/picking";
export const pickingOfDocument = (id: string) => `${PICKING_PATH}?documentId=${id}`;
export const pickingOfLoan = (id: string) => `${PICKING_PATH}?loanId=${id}`;

interface PickLine {
  key: string;
  lineNo?: number;
  productId: string;
  itemCode?: string;
  productName?: string;
  unit?: string;
  quantity: number;
}

/** 자사 창고의 자사 소유 정상 재고(출고·대여 출고가 꺼내는 재고). 많은 위치부터. */
const pickable = (productId: string) => ({
  productId,
  internalOnly: true,
  stockCondition: ["AVAILABLE" as const],
  ownerType: "OWN" as const,
  size: 200,
  sort: ["quantity,desc"],
});

/**
 * 피킹 리스트(FD9). 출고 대기 매출서의 창고 경유 잔량이나 대여의 남은 수량을 제품·수량·재고 있는 위치와 함께 종이에 찍는다. 시리얼 제품은
 * 수량만큼 빈칸을 두어 꺼내면서 적는다. 브라우저 인쇄로 찍고, 메뉴·위 막대는 찍지 않는다.
 */
export function PickingListScreen() {
  const [search] = useSearchParams();
  const documentId = search.get("documentId") ?? "";
  const loanId = search.get("loanId") ?? "";
  const document = useTradeDocument(documentId, !!documentId);
  const loan = useLoan(loanId);

  if (documentId) {
    return (
      <QueryState
        query={document}
        notFound="없는 거래 문서입니다."
        back={{ to: `${TRADE_DOCUMENTS_PATH}/${documentId}`, label: "거래 문서" }}
      >
        {(doc) => (
          <PickingSheet
            title={`피킹 리스트 · ${doc.documentNo ?? ""}`}
            facts={[
              ["거래처", doc.partner?.partnerName],
              ["프로젝트", doc.project && `${doc.project.projectCode} ${doc.project.projectName}`],
              ["문서 날짜", doc.documentDate],
            ]}
            lines={(doc.lines ?? [])
              .filter((l) => l.route === "WAREHOUSE" && (l.remainingQuantity ?? 0) > 0)
              .map((l) => ({
                key: l.id ?? "",
                lineNo: l.lineNo,
                productId: l.product?.id ?? "",
                itemCode: l.product?.itemCode,
                productName: l.product?.productName,
                unit: l.product?.unit,
                quantity: l.remainingQuantity ?? 0,
              }))}
          />
        )}
      </QueryState>
    );
  }
  if (loanId) {
    return (
      <QueryState
        query={loan}
        notFound="없는 대차 문서입니다."
        back={{ to: `${LOANS_PATH}/${loanId}`, label: "대차 문서" }}
      >
        {(data) => (
          <PickingSheet
            title={`피킹 리스트 · ${loanTitle(data)}`}
            facts={[
              ["상대 업체", data.partner?.partnerName],
              [
                "프로젝트",
                data.project && `${data.project.projectCode} ${data.project.projectName}`,
              ],
            ]}
            lines={(data.lines ?? [])
              .filter((l) => movableQuantity(l) > 0)
              .map((l) => ({
                key: l.id ?? "",
                lineNo: l.lineNo,
                productId: l.product?.id ?? "",
                itemCode: l.product?.itemCode,
                productName: l.product?.productName,
                unit: l.product?.unit,
                quantity: movableQuantity(l),
              }))}
          />
        )}
      </QueryState>
    );
  }
  return <Typography>찍을 문서가 없습니다. 출고나 대여 내보내기 화면에서 여세요.</Typography>;
}

function PickingSheet({
  title,
  facts,
  lines,
}: {
  title: string;
  facts: [string, string | undefined | null | false][];
  lines: PickLine[];
}) {
  const ids = [...new Set(lines.map((l) => l.productId))];
  const products = useQueries({
    queries: ids.map((id) => ({
      queryKey: productKeys.detail(id),
      queryFn: async () =>
        unwrap(await api.GET("/api/v1/product/{id}", { params: { path: { id } } })),
    })),
  });
  const stocks = useQueries({
    queries: ids.map((id) => ({
      queryKey: inventoryKeys.stock(pickable(id)),
      queryFn: async () =>
        unwrap(await api.GET("/api/v1/inventory/stock", { params: { query: pickable(id) } })),
    })),
  });
  const loading = [...products, ...stocks].some((q) => q.isPending);
  const failed = [...products, ...stocks].some((q) => q.isError);
  const serialOf = (id: string) => products[ids.indexOf(id)]?.data?.serialManaged === true;
  const placesOf = (id: string) => stocks[ids.indexOf(id)]?.data?.items ?? [];

  return (
    <PrintPage title={title} facts={[...facts, ["찍은 날", today()]]} busy={loading}>
      {failed && (
        <Typography color="error" sx={{ mb: 1 }}>
          재고 위치를 다 읽지 못했습니다. 다시 열어 찍으세요.
        </Typography>
      )}
      {lines.length === 0 ? (
        <Typography>꺼낼 품목이 없습니다.</Typography>
      ) : (
        <Table size="small" aria-label="피킹 리스트">
          <TableHead>
            <TableRow>
              <TableCell>번호</TableCell>
              <TableCell>제품</TableCell>
              <TableCell align="right">수량</TableCell>
              <TableCell>재고 있는 위치</TableCell>
              <TableCell>시리얼</TableCell>
              <TableCell>확인</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {lines.map((line) => {
              const places = placesOf(line.productId);
              return (
                <TableRow key={line.key} sx={{ breakInside: "avoid" }}>
                  <TableCell>{line.lineNo}</TableCell>
                  <TableCell>
                    {line.itemCode} {line.productName}
                  </TableCell>
                  <TableCell align="right">
                    {formatQuantityUnit(line.quantity, line.unit)}
                  </TableCell>
                  <TableCell>
                    {places.length === 0
                      ? "자사 창고 재고 없음"
                      : places.map((p) => (
                          <Box key={p.location?.id}>
                            {p.location?.locationCode} {p.location?.locationName} (
                            {formatQuantityUnit(p.quantity, line.unit)})
                          </Box>
                        ))}
                  </TableCell>
                  <TableCell>
                    {serialOf(line.productId) ? <SerialBlanks count={line.quantity} /> : "—"}
                  </TableCell>
                  <TableCell>☐</TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}
    </PrintPage>
  );
}
