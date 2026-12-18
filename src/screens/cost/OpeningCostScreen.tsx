import {
  Box,
  Button,
  Checkbox,
  FormControlLabel,
  TableCell,
  TableRow,
  TextField,
} from "@mui/material";
import { useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { afterOpeningCostChange } from "../../api/invalidation";
import { useCan } from "../../auth/can";
import { FilterBar, ListTable, type ListColumn } from "../common/ListTable";
import {
  clearedSearch,
  formatQuantity,
  hasFilters,
  nextSearch,
  pageOf,
  useSearchText,
} from "../common/lists";
import { START_TABS } from "../common/menu";
import { PageHeader, PageTabs } from "../common/PageHeader";
import { serialLabel } from "../equipment/equipment";
import { conditionLabel, TRANSACTIONS_PATH } from "../inventory/inventory";
import { LockedChip } from "./attribution";
import { KRW } from "./currencies";
import { PriceDialog, termsOf, type PriceValues } from "./PriceDialog";
import {
  formatAmount,
  OPENING_COST_BASES,
  periodLabel,
  plainAmount,
  useOpeningCosts,
  type OpeningCost,
  type OpeningCostBasis,
} from "./prices";

const COLUMNS: ListColumn[] = [
  { label: "처리 번호" },
  { label: "제품" },
  { label: "위치" },
  { label: "상태" },
  { label: "시리얼" },
  { label: "수량", numeric: true },
  { label: "단가", numeric: true },
  { label: "통화" },
  { label: "원화 단가", numeric: true },
  { label: "금액 (원)", numeric: true },
  { label: "평가 근거" },
  { label: "귀속월" },
  { label: "기준일" },
];

function initialOf(cost: OpeningCost | undefined): PriceValues {
  const priced = !!cost?.unitCost;
  return {
    amount: plainAmount(cost?.unitCost),
    currency: (priced && cost.currency) || KRW,
    exchangeRate: priced && cost.currency !== KRW ? plainAmount(cost.exchangeRate) : "",
    exchangeRateDate: cost?.exchangeRateDate ?? "",
    taxType: "",
    note: cost?.note ?? "",
    attributionBasis: cost?.attributionBasis ?? "CUTOVER_DATE",
    attributionDate: cost?.attributionDate ?? "",
    reason: "",
  };
}

/**
 * S-84-cost 초기 단가 (COST_VIEW, 가이드 N3, #81). 초기 재고(자사, 취소되지 않음) 줄마다 평가 단가를 보고, STOCK_ADJUST
 * 그리고 COST_EDIT이면 넣고 고치고 비운다(INV-74). 단가가 없는 재고가 나가면 원가 "미확인"이라 "단가 없는 줄만"으로
 * 찾는다. 귀속월이 마감된 단가는 바꿀 수 없어 버튼 자리에 "잠김"과 까닭을 보인다(#103, INV-85). 재고 평가액(S-86)의
 * 단가 모름에서 `?keyword=Item Code&missing=true`로 넘어온다.
 */
export function OpeningCostScreen() {
  const [search, setSearch] = useSearchParams();
  const { page, size } = pageOf(search);
  const missing = search.get("missing") === "true";
  const query = {
    keyword: search.get("keyword") ?? undefined,
    missing: missing || undefined,
    page,
    size,
  };
  const list = useOpeningCosts(query);
  const keyword = useSearchText("keyword");
  const canEdit = useCan(["STOCK_ADJUST", "COST_EDIT"]);
  const queryClient = useQueryClient();
  const [target, setTarget] = useState<OpeningCost>();
  const [open, setOpen] = useState(false);
  const initial = useMemo(() => initialOf(target), [target]);
  const hasPrice = !!target?.unitCost;

  function update(changes: Record<string, string | undefined>, keepPage = false) {
    setSearch(
      nextSearch(search, keepPage ? changes : { ...keyword.changes, ...changes }, keepPage),
    );
  }

  async function save(values: PriceValues, clear: boolean) {
    const result = unwrap(
      await api.PATCH("/api/v1/cost/opening-cost", {
        body: {
          lines: [
            clear
              ? { ledgerEntryId: target!.ledgerEntryId!, version: target!.version }
              : {
                  ledgerEntryId: target!.ledgerEntryId!,
                  unitCost: values.amount.trim(),
                  ...termsOf(values),
                  note: values.note.trim() || undefined,
                  attributionBasis: values.attributionBasis as OpeningCostBasis,
                  version: target!.version,
                },
          ],
          reason: values.reason.trim() || undefined,
        },
      }),
    );
    await afterOpeningCostChange(queryClient);
    return result;
  }

  const items = list.data?.items ?? [];
  const columns = canEdit ? [...COLUMNS, { label: "" }] : COLUMNS;
  return (
    <Box>
      <PageHeader title="초기 단가" />
      <PageTabs label="처음 시작" tabs={START_TABS} />
      <FilterBar
        onSubmit={() => update({})}
        onClear={hasFilters(search) ? () => setSearch(clearedSearch(search)) : undefined}
      >
        <TextField
          label="Item Code, 제품명, 시리얼"
          value={keyword.text}
          onChange={(e) => keyword.setText(e.target.value)}
          sx={{ minWidth: 260 }}
        />
        <FormControlLabel
          label="단가 없는 줄만"
          control={
            <Checkbox
              checked={missing}
              onChange={(e) => update({ missing: e.target.checked ? "true" : undefined })}
            />
          }
        />
      </FilterBar>
      <ListTable
        label="초기 단가"
        columns={columns}
        query={list}
        rowCount={items.length}
        empty="조건에 맞는 초기 재고가 없습니다."
        pagination={{
          count: list.data?.totalCount ?? 0,
          page,
          size,
          onChange: (changes) => update(changes, !!changes.page),
        }}
      >
        {items.map((cost) => {
          const priced = !!cost.unitCost;
          // 시리얼을 모르는 장비도 장비 줄이다. 빈칸 대신 "미확인"으로 보여 수량 줄과 구분한다.
          const serial = cost.equipment ? serialLabel(cost.equipment.serialNo) : "";
          const label = `${cost.product?.itemCode ?? ""}${serial ? ` ${serial}` : ""}`;
          return (
            <TableRow key={cost.ledgerEntryId}>
              <TableCell>
                <Link to={`${TRANSACTIONS_PATH}/${cost.transactionId}`}>{cost.transactionNo}</Link>
              </TableCell>
              <TableCell>
                {cost.product?.itemCode} {cost.product?.productName}
              </TableCell>
              <TableCell>{cost.location?.locationName}</TableCell>
              <TableCell>{conditionLabel(cost.stockCondition)}</TableCell>
              <TableCell>{serial}</TableCell>
              <TableCell>{formatQuantity(cost.quantity)}</TableCell>
              {priced ? (
                <>
                  <TableCell>{formatAmount(cost.unitCost)}</TableCell>
                  <TableCell>{cost.currency}</TableCell>
                  <TableCell>{formatAmount(cost.unitCostKrw)}</TableCell>
                  <TableCell>{formatAmount(cost.amountKrw)}</TableCell>
                  <TableCell sx={{ whiteSpace: "normal", minWidth: 160 }}>
                    {cost.note ?? ""}
                  </TableCell>
                  <TableCell>{periodLabel(cost)}</TableCell>
                </>
              ) : (
                <TableCell colSpan={6} sx={{ color: "text.secondary" }}>
                  단가 없음
                </TableCell>
              )}
              <TableCell>{cost.businessDate}</TableCell>
              {canEdit && (
                // 단가가 없는 줄은 칸이 합쳐져 이 칸이 숫자 열 자리에 온다. colSpan이 있는 칸은 오른쪽으로 맞추지 않는다.
                <TableCell colSpan={1}>
                  {priced && cost.locked ? (
                    <LockedChip period={cost.attributionPeriod} />
                  ) : (
                    <Button
                      size="small"
                      onClick={() => {
                        setTarget(cost);
                        setOpen(true);
                      }}
                      aria-label={`${label} 초기 단가 ${priced ? "고치기" : "넣기"}`}
                    >
                      {priced ? "고치기" : "넣기"}
                    </Button>
                  )}
                </TableCell>
              )}
            </TableRow>
          );
        })}
      </ListTable>
      <PriceDialog
        open={open}
        title={`초기 단가 ${hasPrice ? "고치기" : "넣기"}`}
        summary={`${target?.product?.itemCode ?? ""} ${target?.product?.productName ?? ""}${
          target?.equipment ? ` · 시리얼 ${serialLabel(target.equipment.serialNo)}` : ""
        } · ${target?.location?.locationName ?? ""} · 수량 ${formatQuantity(target?.quantity)}`}
        amountLabel="평가 단가"
        initial={initial}
        hasPrice={hasPrice}
        reasonRequired={hasPrice}
        bases={OPENING_COST_BASES}
        attributionDates={{ CUTOVER_DATE: target?.businessDate }}
        extra="note"
        onSave={save}
        onReload={() => afterOpeningCostChange(queryClient)}
        onClose={() => setOpen(false)}
      />
    </Box>
  );
}
