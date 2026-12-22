import { TextField } from "@mui/material";
import { useState, type ReactNode } from "react";
import { useCan, type Permission } from "../../auth/can";
import type { Equipment } from "../equipment/equipment";
import type { Location } from "../warehouse/warehouses";
import {
  TRANSACTIONS_PATH,
  type LedgerLine,
  type StockBalance,
  type StockCondition,
  type StockTransaction,
} from "./inventory";
import { reversibleLines } from "./ReversalDialog";
import { PageHeader } from "../common/PageHeader";

/**
 * 처리 정정 (S-49 → 유형별 입력 화면, 재고 원장 처리 규칙 10절). 원래 처리의 남은 줄을 모두 취소하고 같은
 * 트랜잭션에서 원래 유형으로 다시 기록한다. 입력 화면을 원래 값으로 채워 열고, 정정 사유를 받는다.
 */
export const correctionPath = (id: string) => `${TRANSACTIONS_PATH}/${id}/correction`;

/** 원장 줄 → 위치 고르기 값. 고르기에 필요한 칸(id·코드·이름·종류)만 있다. */
const locationOf = (line: LedgerLine) => (line.location ?? null) as Location | null;
const equipmentOf = (line: LedgerLine) =>
  ({ id: line.equipment?.id, serialNo: line.equipment?.serialNo }) as Equipment;
const quantityOf = (line: LedgerLine) => Math.abs(line.quantityDelta ?? 0);

/** 짝 줄(옮기기·검수 판정)을 나가는 줄·들어오는 줄로 묶는다. */
function pairs(t: StockTransaction): { out: LedgerLine; in: LedgerLine }[] {
  const left = reversibleLines(t);
  const incoming = new Map(
    left.filter((l) => (l.quantityDelta ?? 0) > 0).map((l) => [l.pairId, l]),
  );
  return left
    .filter((l) => (l.quantityDelta ?? 0) < 0 && incoming.has(l.pairId))
    .map((out) => ({ out, in: incoming.get(out.pairId)! }));
}

/** 같은 열쇠의 줄을 모은다(시리얼 장비는 한 대마다 줄이 있다). */
function groupBy<T>(lines: T[], key: (line: T) => string): T[][] {
  const groups = new Map<string, T[]>();
  for (const line of lines) {
    const k = key(line);
    groups.set(k, [...(groups.get(k) ?? []), line]);
  }
  return [...groups.values()];
}

const known = (lines: LedgerLine[]) =>
  lines.map((l) => l.equipment?.serialNo).filter((s): s is string => !!s);

export interface TransferPrefill {
  productId: string;
  from: Location | null;
  to: Location | null;
  stockCondition: StockCondition;
  /** 타사 소유면 그 업체, 자사면 null */
  owner: LedgerLine["ownerPartner"] | null;
  quantity: number;
  equipment: Equipment[];
}

export function transferPrefill(t: StockTransaction): TransferPrefill[] {
  return groupBy(
    pairs(t),
    (p) =>
      `${p.out.product?.id}|${p.out.location?.id}|${p.in.location?.id}|${p.out.stockCondition}|${p.out.ownerPartner?.id}`,
  ).map((group) => ({
    productId: group[0]!.out.product?.id ?? "",
    from: locationOf(group[0]!.out),
    to: locationOf(group[0]!.in),
    stockCondition: group[0]!.out.stockCondition as StockCondition,
    owner: group[0]!.out.ownerPartner ?? null,
    quantity: group.reduce((sum, p) => sum + quantityOf(p.out), 0),
    equipment: group.filter((p) => p.out.equipment).map((p) => equipmentOf(p.out)),
  }));
}

export interface InspectionPrefill {
  stock: StockBalance;
  from: StockCondition;
  to: StockCondition;
  quantity: number;
  equipment: Equipment[];
  reason: string;
}

/** 검수 판정은 화면에서 한 줄씩 하므로 한 묶음(제품·위치·판정)일 때만 정정 화면을 연다. */
export function inspectionPrefill(t: StockTransaction): InspectionPrefill | null {
  const groups = groupBy(
    pairs(t),
    (p) =>
      `${p.out.product?.id}|${p.out.location?.id}|${p.out.stockCondition}|${p.in.stockCondition}|${p.out.ownerPartner?.id}`,
  );
  if (groups.length !== 1) return null;
  const group = groups[0]!;
  const out = group[0]!.out;
  return {
    stock: {
      product: out.product,
      location: out.location,
      ownerType: out.ownerType,
      ownerPartner: out.ownerPartner,
    } as StockBalance,
    from: out.stockCondition as StockCondition,
    to: group[0]!.in.stockCondition as StockCondition,
    quantity: group.reduce((sum, p) => sum + quantityOf(p.out), 0),
    equipment: group.filter((p) => p.out.equipment).map((p) => equipmentOf(p.out)),
    reason: out.note ?? "",
  };
}

export interface OpeningPrefill {
  productId: string;
  location: Location | null;
  stockCondition: StockCondition;
  quantity: number;
  serials: string[];
}

export function openingPrefill(t: StockTransaction): OpeningPrefill[] {
  return groupBy(
    reversibleLines(t),
    (l) => `${l.product?.id}|${l.location?.id}|${l.stockCondition}`,
  ).map((group) => ({
    productId: group[0]!.product?.id ?? "",
    location: locationOf(group[0]!),
    stockCondition: group[0]!.stockCondition as StockCondition,
    quantity: group.reduce((sum, l) => sum + quantityOf(l), 0),
    serials: known(group),
  }));
}

export interface TradeLinePrefill {
  quantity: number;
  location: Location | null;
  stockCondition: StockCondition;
  serials: string[];
  equipment: Equipment[];
}

/** 입고·출고: 거래 품목마다 원래 넣은 값. 취소하면 이 수량만큼 잔량이 돌아온다. */
export function tradeLinePrefill(t: StockTransaction): Map<string, TradeLinePrefill> {
  return new Map(
    groupBy(
      reversibleLines(t).filter((l) => l.tradeLineId),
      (l) => l.tradeLineId!,
    ).map((group) => [
      group[0]!.tradeLineId!,
      {
        quantity: group.reduce((sum, l) => sum + quantityOf(l), 0),
        location: locationOf(group[0]!),
        stockCondition: group[0]!.stockCondition as StockCondition,
        serials: known(group),
        equipment: group.filter((l) => l.equipment).map(equipmentOf),
      },
    ]),
  );
}

/**
 * 정정할 수 있는 처리: 화면에서 넣는 5개 유형이고 남은 줄이 있다. 출고는 묶음 전체만 취소되므로 취소된
 * 줄이 없을 때만, 검수 판정은 한 묶음일 때만. 대차에 연결한 초기 재고는 원장 줄에 대차 품목이 없어 원래 값으로
 * 채울 수 없으므로 정정하지 않고 취소한 뒤 S-72에서 다시 넣는다.
 */
export function correctable(t: StockTransaction): boolean {
  const left = reversibleLines(t);
  if (left.length === 0) return false;
  switch (t.transactionType) {
    case "OPENING":
      return t.source?.type !== "LOAN_DOCUMENT";
    case "TRANSFER":
    case "RECEIPT":
      return true;
    case "ISSUE":
      return left.length === (t.lines?.length ?? 0);
    case "INSPECTION_RESULT":
      return inspectionPrefill(t) !== null;
    default:
      return false;
  }
}

/** 정정에 필요한 권한. 초기 재고 정정은 STOCK_ADJUST, 나머지는 STOCK_OPERATE (권한 매트릭스). */
export function correctionPermission(t: StockTransaction | undefined): Permission {
  return t?.transactionType === "OPENING" ? "STOCK_ADJUST" : "STOCK_OPERATE";
}

export function useCanCorrect(t: StockTransaction | undefined): boolean {
  return useCan(correctionPermission(t));
}

/** 정정 사유 칸. 입력 화면의 다른 칸과 따로 검사한다(정정일 때만 있다). */
export function useCorrectionReason(correcting: StockTransaction | undefined) {
  const [reason, setReason] = useState("");
  const [checked, setChecked] = useState(false);
  const error = !!correcting && !reason.trim();
  const field: ReactNode = correcting ? (
    <TextField
      label="정정 사유"
      required
      value={reason}
      onChange={(e) => setReason(e.target.value)}
      error={checked && error}
      helperText={checked && error ? "정정 사유를 넣어 주세요" : undefined}
      sx={{ maxWidth: 640 }}
    />
  ) : null;
  return {
    reason: reason.trim(),
    field,
    /** 보내기 전에 부른다. 사유가 없으면 칸에 오류를 보이고 false. */
    check: () => {
      setChecked(true);
      return !error;
    },
  };
}

/** 정정 화면의 머리: 원래 처리로 돌아가는 버튼, 제목, 안내. */
export function CorrectionHeader({
  transaction,
  title,
}: {
  transaction: StockTransaction;
  title: string;
}) {
  return (
    <PageHeader
      back={{ to: `${TRANSACTIONS_PATH}/${transaction.id}`, label: "처리 상세" }}
      title={`${title} 정정 · ${transaction.transactionNo}`}
      meta="원래 처리의 남은 줄을 모두 취소하고 아래 값으로 다시 기록합니다. 원래 값으로 채워 두었으니 잘못된 곳만 고칩니다."
    />
  );
}
