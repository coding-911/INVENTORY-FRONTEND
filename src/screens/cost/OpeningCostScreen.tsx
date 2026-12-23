import {
  Alert,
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
import { useCan, type Permission } from "../../auth/can";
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
  entryCostUrl,
  formatAmount,
  OPENING_COST_BASES,
  periodLabel,
  plainAmount,
  UNPLANNED_COST_BASES,
  useEntryCosts,
  type EntryCostKind,
  type OpeningCost,
  type OpeningCostBasis,
} from "./prices";
import { VALUATION_PATH } from "./valuation";

const COLUMNS: ListColumn[] = [
  { label: "처리 번호", kind: "code" },
  { label: "제품" },
  { label: "위치" },
  { label: "상태" },
  { label: "시리얼", kind: "code" },
  { label: "수량", numeric: true },
  { label: "단가", numeric: true },
  { label: "통화" },
  { label: "원화 단가", numeric: true },
  { label: "금액 (원)", numeric: true },
  { label: "평가 근거" },
  { label: "귀속월" },
];

/** 종류마다 다른 것: 이름, 넣는 권한, 귀속 기준, 날짜 열. */
const KINDS: Record<
  EntryCostKind,
  {
    title: string;
    need: Permission[];
    bases: { value: OpeningCostBasis; label: string }[];
    dateLabel: string;
    empty: string;
  }
> = {
  OPENING: {
    title: "초기 단가",
    need: ["STOCK_ADJUST", "COST_EDIT"],
    bases: OPENING_COST_BASES,
    dateLabel: "기준일",
    empty: "조건에 맞는 초기 재고가 없습니다.",
  },
  UNPLANNED_RECEIPT: {
    title: "발주 없이 입고 단가",
    need: ["STOCK_OPERATE", "COST_EDIT"],
    bases: UNPLANNED_COST_BASES,
    dateLabel: "입고일",
    empty: "조건에 맞는 발주 없이 입고한 재고가 없습니다.",
  },
};

function initialOf(cost: OpeningCost | undefined, basis: OpeningCostBasis): PriceValues {
  const priced = !!cost?.unitCost;
  return {
    amount: plainAmount(cost?.unitCost),
    currency: (priced && cost.currency) || KRW,
    exchangeRate: priced && cost.currency !== KRW ? plainAmount(cost.exchangeRate) : "",
    exchangeRateDate: cost?.exchangeRateDate ?? "",
    taxType: "",
    note: cost?.note ?? "",
    attributionBasis: cost?.attributionBasis ?? basis,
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
  return <EntryCostScreen kind="OPENING" />;
}

/**
 * S-86-unplanned 발주 없이 입고 단가 (COST_VIEW, CO4). 발주가 없어 품목 단가를 쓸 수 없으므로 초기 단가처럼 입고 줄에
 * 넣는다. STOCK_OPERATE 그리고 COST_EDIT이면 넣고 고치고 비운다. 귀속일은 입고일이다. 재고 평가액(S-86)의 단가 모름과
 * 그 입고의 처리 상세(S-49, `?transactionId=`)에서 넘어온다.
 */
export function UnplannedReceiptCostScreen() {
  return <EntryCostScreen kind="UNPLANNED_RECEIPT" />;
}

function EntryCostScreen({ kind }: { kind: EntryCostKind }) {
  const { title, need, bases, dateLabel, empty } = KINDS[kind];
  const basis = bases[0]!.value;
  const [search, setSearch] = useSearchParams();
  const { page, size } = pageOf(search);
  const missing = search.get("missing") === "true";
  const query = {
    keyword: search.get("keyword") ?? undefined,
    missing: missing || undefined,
    transactionId: search.get("transactionId") ?? undefined,
    page,
    size,
  };
  const list = useEntryCosts(kind, query);
  const keyword = useSearchText("keyword");
  const canEdit = useCan(need);
  const queryClient = useQueryClient();
  const [target, setTarget] = useState<OpeningCost>();
  const [open, setOpen] = useState(false);
  const initial = useMemo(() => initialOf(target, basis), [target, basis]);
  const hasPrice = !!target?.unitCost;

  function update(changes: Record<string, string | undefined>, keepPage = false) {
    setSearch(
      nextSearch(search, keepPage ? changes : { ...keyword.changes, ...changes }, keepPage),
    );
  }

  async function save(values: PriceValues, clear: boolean) {
    const result = unwrap(
      await api.PATCH(entryCostUrl(kind), {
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
  const withDate = [...COLUMNS, { label: dateLabel }];
  const columns = canEdit ? [...withDate, { label: "" }] : withDate;
  return (
    <Box>
      {kind === "OPENING" ? (
        <PageHeader title={title} views={<PageTabs label="처음 시작" tabs={START_TABS} />} />
      ) : (
        <PageHeader title={title} back={{ to: VALUATION_PATH, label: "재고 평가액" }} />
      )}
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
      {query.transactionId && (
        <Alert
          severity="info"
          sx={{ mb: 2 }}
          action={
            <Button
              color="inherit"
              size="small"
              onClick={() => update({ transactionId: undefined })}
            >
              모든 줄 보기
            </Button>
          }
        >
          한 처리의 줄만 봅니다.
        </Alert>
      )}
      <ListTable
        label={title}
        columns={columns}
        query={list}
        rowCount={items.length}
        empty={empty}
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
              {/* 단가가 없는 줄은 칸이 합쳐져 열 번호로 날짜 칸을 찾을 수 없다. 여기서 한 줄로 둔다. */}
              <TableCell>
                <Box component="span" sx={{ whiteSpace: "nowrap" }}>
                  {cost.businessDate}
                </Box>
              </TableCell>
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
                      aria-label={`${label} ${title} ${priced ? "고치기" : "넣기"}`}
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
        title={`${title} ${hasPrice ? "고치기" : "넣기"}`}
        summary={`${target?.product?.itemCode ?? ""} ${target?.product?.productName ?? ""}${
          target?.equipment ? ` · 시리얼 ${serialLabel(target.equipment.serialNo)}` : ""
        } · ${target?.location?.locationName ?? ""} · 수량 ${formatQuantity(target?.quantity)}`}
        amountLabel="평가 단가"
        initial={initial}
        hasPrice={hasPrice}
        reasonRequired={hasPrice}
        bases={bases}
        attributionDates={{ [basis]: target?.businessDate }}
        extra="note"
        onSave={save}
        onReload={() => afterOpeningCostChange(queryClient)}
        onClose={() => setOpen(false)}
      />
    </Box>
  );
}
