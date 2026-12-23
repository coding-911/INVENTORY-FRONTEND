import {
  Box,
  Button,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from "@mui/material";
import { useQueryClient } from "@tanstack/react-query";
import { Fragment, useEffect, useMemo, useState } from "react";
import { Link } from "react-router";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { afterLinePriceChange } from "../../api/invalidation";
import { useCan } from "../../auth/can";
import { HiddenText } from "../common/HiddenText";
import { gapAfterNumber, LongCell, stickyActionCell, stickyActionHead } from "../common/ListTable";
import { TOUCH_LINKS } from "../../theme";
import { formatQuantity, formatQuantityUnit } from "../common/lists";
import { QueryNotice } from "../common/QueryState";
import { productLabel } from "../product/ProductPicker";
import type { TradeDocument } from "../project/projects";
import { LockedChip } from "./attribution";
import { costChangesOf } from "./costChanges";
import { KRW } from "./currencies";
import { PriceDialog, termsOf, type PriceValues } from "./PriceDialog";
import {
  formatAmount,
  LINE_PRICE_BASES,
  periodLabel,
  plainAmount,
  priceAnchor,
  taxTypeLabel,
  useLinePrices,
  type LinePrice,
  type LinePriceBasis,
  type TaxType,
} from "./prices";

type TradeLine = NonNullable<TradeDocument["lines"]>[number];

function initialOf(price: LinePrice | undefined): PriceValues {
  return {
    amount: plainAmount(price?.unitPrice),
    currency: price?.currency ?? KRW,
    exchangeRate: price && price.currency !== KRW ? plainAmount(price.exchangeRate) : "",
    exchangeRateDate: price?.exchangeRateDate ?? "",
    taxType: price?.taxType ?? "",
    note: "",
    attributionBasis: price?.attributionBasis ?? "DOCUMENT_DATE",
    attributionDate: price?.attributionDate ?? "",
    reason: "",
  };
}

/** 단가 아래 작은 글자의 조각: 외화면 환율과 원화 단가, 과세 구분. */
function priceDetail(price: LinePrice): string[] {
  const parts: string[] = [];
  if (price.currency !== KRW) {
    parts.push(
      `환율 ${formatAmount(price.exchangeRate)} (${price.exchangeRateDate ?? ""})`,
      `원화 ${formatAmount(price.unitPriceKrw)}`,
    );
  }
  if (price.taxType) parts.push(taxTypeLabel(price.taxType));
  return parts;
}

/**
 * 단가 아래 줄. 조각 사이에서만 줄을 바꿔(조각 안은 붙여 둔다) 외화 단가 줄이 단가 칸을 넓히지 않게 한다. 그래서 노트북 폭(1280)에서도
 * 맨 오른쪽 단가 고치기가 가로로 밀지 않고 보인다.
 */
function PriceDetail({ parts }: { parts: string[] }) {
  return (
    <Typography
      component="div"
      variant="caption"
      color="text.secondary"
      sx={{ whiteSpace: "normal", maxWidth: 220, ml: "auto" }}
    >
      {parts.map((part, i) => (
        <Fragment key={part}>
          {i > 0 && " · "}
          <Box component="span" sx={{ whiteSpace: "nowrap" }}>
            {part}
          </Box>
        </Fragment>
      ))}
    </Typography>
  );
}

/**
 * S-34 품목 표의 금액 보기 (COST_VIEW, 가이드 K1, U5-6). 품목마다 원래 통화 단가·귀속월·원화 금액을 보고, DOCUMENT_MANAGE
 * 그리고 COST_EDIT이면 넣고 고치고 비운다. 작성 중·확정·완료 문서에서 되고 취소 문서는 보기만 한다(#73, INV-67). 귀속월이
 * 마감된 단가는 바꿀 수 없어 버튼 자리에 "잠김"과 까닭을 보인다(#103, INV-85). 단가는 거래 문서 응답에 없고 이 칸에서만
 * 읽는다(INV-83). focusLineId가 있으면 그 줄로 스크롤해 강조한다.
 */
export function LinePriceSection({
  document,
  title,
  focusLineId,
}: {
  document: TradeDocument;
  title: string;
  focusLineId?: string;
}) {
  const prices = useLinePrices(document.id!);
  const canEdit = useCan(["DOCUMENT_MANAGE", "COST_EDIT"]) && document.status !== "CANCELLED";
  const queryClient = useQueryClient();
  // 대화상자 대상은 열림 상태와 따로 둔다(닫히는 동안 내용이 비지 않게). row는 단가가 없어도 둔다(마지막 처리일).
  const [target, setTarget] = useState<{ line: TradeLine; row: LinePrice; price?: LinePrice }>();
  const [open, setOpen] = useState(false);
  const initial = useMemo(() => initialOf(target?.price), [target]);
  const lines = new Map((document.lines ?? []).map((line) => [line.id, line]));
  const hasPrice = !!target?.price?.unitPrice;
  const loaded = !!prices.data;

  // 주소로 짚은 줄은 표를 그린 뒤 한 번 화면 가운데로 옮긴다.
  useEffect(() => {
    if (!loaded || !focusLineId) return;
    globalThis.document
      .getElementById(priceAnchor(focusLineId))
      ?.scrollIntoView?.({ block: "center", behavior: "smooth" });
  }, [loaded, focusLineId]);

  async function save(values: PriceValues, clear: boolean) {
    const price = target!.price;
    const result = unwrap(
      await api.PATCH("/api/v1/cost/trade-document/{id}/line-price", {
        params: { path: { id: document.id! } },
        body: {
          lines: [
            !clear
              ? {
                  tradeLineId: target!.line.id!,
                  unitPrice: values.amount.trim(),
                  ...termsOf(values),
                  taxType: (values.taxType || undefined) as TaxType | undefined,
                  attributionBasis: values.attributionBasis as LinePriceBasis,
                  version: price?.version,
                }
              : { tradeLineId: target!.line.id!, version: price?.version },
          ],
          reason: values.reason.trim() || undefined,
        },
      }),
    );
    await afterLinePriceChange(queryClient, document.id!);
    return result;
  }

  return (
    <Box component="section" aria-label="단가">
      <Stack
        direction="row"
        sx={{ alignItems: "baseline", mb: 1, gap: 2, flexWrap: "wrap", ...TOUCH_LINKS }}
      >
        {prices.data && (
          <Typography color="text.secondary">
            합계 {formatAmount(prices.data.totalAmountKrw)}원
            {(prices.data.missingCount ?? 0) > 0 &&
              ` · 단가 없는 품목 ${formatQuantity(prices.data.missingCount)}개`}
          </Typography>
        )}
        <Link to={costChangesOf("tradeDocumentId", document.id!)}>금액 변경 이력</Link>
      </Stack>
      <QueryNotice query={prices} />
      {prices.data && (
        <TableContainer>
          <Table
            size="small"
            aria-label="품목 단가"
            sx={[{ whiteSpace: "nowrap" }, gapAfterNumber]}
          >
            <TableHead>
              <TableRow>
                <TableCell>번호</TableCell>
                <TableCell>제품</TableCell>
                <TableCell align="right">수량</TableCell>
                <TableCell align="right">단가</TableCell>
                <TableCell>귀속월</TableCell>
                <TableCell align="right">금액 (원)</TableCell>
                {canEdit && (
                  <TableCell sx={stickyActionHead}>
                    <HiddenText>동작</HiddenText>
                  </TableCell>
                )}
              </TableRow>
            </TableHead>
            <TableBody>
              {(prices.data.lines ?? []).map((price) => {
                const line = lines.get(price.tradeLineId);
                const priced = !!price.unitPrice;
                const detail = priced ? priceDetail(price) : [];
                return (
                  <TableRow
                    key={price.tradeLineId}
                    id={price.tradeLineId ? priceAnchor(price.tradeLineId) : undefined}
                    selected={!!focusLineId && price.tradeLineId === focusLineId}
                  >
                    <TableCell>{price.lineNo}</TableCell>
                    <LongCell wrap text={productLabel(line?.product)} maxWidth={200} />
                    <TableCell align="right">
                      {formatQuantityUnit(line?.quantity, line?.product?.unit)}
                    </TableCell>
                    {priced ? (
                      <>
                        <TableCell align="right">
                          <span>{formatAmount(price.unitPrice)}</span> {price.currency}
                          {detail.length > 0 && <PriceDetail parts={detail} />}
                        </TableCell>
                        <TableCell>{periodLabel(price)}</TableCell>
                        <TableCell align="right">{formatAmount(price.amountKrw)}</TableCell>
                      </>
                    ) : (
                      <TableCell colSpan={3} sx={{ color: "text.secondary" }}>
                        단가 없음
                      </TableCell>
                    )}
                    {canEdit && (
                      <TableCell sx={stickyActionCell}>
                        {priced && price.locked ? (
                          <LockedChip period={price.attributionPeriod} />
                        ) : (
                          line && (
                            <Button
                              size="small"
                              onClick={() => {
                                setTarget({ line, row: price, price: priced ? price : undefined });
                                setOpen(true);
                              }}
                              aria-label={`${title} ${price.lineNo}번 단가 ${priced ? "고치기" : "넣기"}`}
                            >
                              {priced ? "단가 고치기" : "단가 넣기"}
                            </Button>
                          )
                        )}
                      </TableCell>
                    )}
                  </TableRow>
                );
              })}
              {(prices.data.lines ?? []).length === 0 && (
                <TableRow>
                  <TableCell colSpan={canEdit ? 7 : 6}>품목이 없습니다.</TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </TableContainer>
      )}
      <PriceDialog
        open={open}
        title={`${target?.line.lineNo ?? ""}번 품목 단가 ${hasPrice ? "고치기" : "넣기"}`}
        summary={`${productLabel(target?.line.product)} · 수량 ${formatQuantityUnit(target?.line.quantity, target?.line.product?.unit)}`}
        amountLabel="단가"
        initial={initial}
        hasPrice={hasPrice}
        reasonRequired={hasPrice && document.status !== "DRAFT"}
        bases={LINE_PRICE_BASES}
        // 마지막 처리일은 그 품목의 마지막 처리 업무일로 본다(처리가 없으면 귀속월도 없다).
        attributionDates={{
          DOCUMENT_DATE: document.documentDate,
          FULFILLED_DATE: target?.row.lastFulfilledDate,
        }}
        extra="taxType"
        onSave={save}
        onReload={() => afterLinePriceChange(queryClient, document.id!)}
        onClose={() => setOpen(false)}
      />
    </Box>
  );
}
