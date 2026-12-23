import {
  Alert,
  Autocomplete,
  Box,
  FormControl,
  FormHelperText,
  InputLabel,
  MenuItem,
  Select,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { pickerList } from "../common/picker";
import { Link, useNavigate, useSearchParams } from "react-router";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { afterLoanSettle } from "../../api/invalidation";
import { onInvalid } from "../common/focus";
import { useLeaveGuard } from "../common/leave";
import { formatQuantity, formatQuantityUnit } from "../common/lists";
import { useNotice } from "../common/notice";
import { NumberField, quantityProblem } from "../common/numbers";
import { PermissionHint } from "../common/PermissionHint";
import { quantityMissing, SerialListField, serialProblem, serialsOf } from "../common/serials";
import {
  BusinessDateField,
  preventEnterSubmit,
  sentLineLabel,
  today,
  useIdempotencyKey,
  WorkError,
} from "../common/work";
import { RULED, ruledItem } from "../common/SubjectBar";
import { TOUCH_LINKS } from "../../theme";
import { MAIN_INPUT } from "../common/lineParts";
import { EquipmentPicker, type EquipmentOwner } from "../equipment/EquipmentPicker";
import type { Equipment, EquipmentStatus } from "../equipment/equipment";
import { STOCK_CONDITIONS, type StockCondition } from "../inventory/inventory";
import { ProductPicker, productLabel, type ProductChoice } from "../product/ProductPicker";
import {
  TRADE_DOCUMENT_NEW_PATH,
  TRADE_DOCUMENTS_PATH,
  useTradeDocument,
  useTradeDocumentList,
  type TradeDocument,
} from "../project/projects";
import { ApproverPicker, type Approver } from "../user/ApproverPicker";
import { LocationPicker } from "../warehouse/LocationPicker";
import type { Location, LocationType } from "../warehouse/warehouses";
import {
  Actions,
  dateProblem,
  enteredQuantity,
  filledValues,
  LoanMoveFrame,
  useEdited,
} from "./LoanMoveScreens";
import { loanCheck } from "./LoanActions";
import {
  hasPendingSettlement,
  LOANS_PATH,
  loanTitle,
  movedLabel,
  pendingQuantity,
  SETTLEMENT_KIND_LABELS,
  settlableQuantity,
  settlementKind,
  type Loan,
  type LoanLine,
  type SettlementKind,
} from "./loans";

const SEARCH_DELAY_MS = 300;

interface KindConfig {
  /** 나가는(차입 전환은 있는) 위치의 종류. 대여 쪽은 그 업체의 대여처. */
  fromTypes: LocationType[];
  fromLabel: string;
  /** 나가는 재고의 상태를 고른다(차입 반환·전환). 나머지는 정상 재고. */
  condition: boolean;
  /** 받는 자사 창고 위치가 있다(대여 현물 회수·회수, 검수 대기로 받음). */
  receive: boolean;
  /** 위치를 비우면 재고 없이 수량만 정산한다(차입 전환, 이미 납품한 것). */
  fromOptional: boolean;
  equipmentHint: string;
  intro: string;
  /** ① 현물: 다른 제품(동급 모델)으로 정산할 수 있다(승인 뒤 반영). 상환은 보내는 제품, 현물 회수는 받는 제품. */
  equivalent?: string;
}

const KINDS: Record<SettlementKind, KindConfig> = {
  REPAY: {
    fromTypes: ["INTERNAL"],
    fromLabel: "나가는 위치",
    condition: false,
    receive: false,
    fromOptional: false,
    equipmentHint: "갚을 자사 장비",
    equivalent: "보내는 제품",
    intro:
      "자사 창고의 자사 정상 재고로 갚습니다. 이 대차에 상환 배정해 둔 것이 있으면 그것부터 씁니다. 나간 장비는 그 업체 것이 됩니다.",
  },
  CONVERT_BORROWED: {
    fromTypes: ["INTERNAL", "REPAIR"],
    fromLabel: "있는 위치",
    condition: true,
    receive: false,
    fromOptional: true,
    equipmentHint: "이 대차로 받은 장비만 됩니다",
    intro:
      "빌린 것을 사들입니다. 자사 창고·수리처에 있으면 그 자리·상태 그대로 자사 소유가 되고, 이미 납품해 재고에 없으면 위치를 비워 수량만 전환합니다. 발주서 품목의 처리 수량이 오릅니다.",
  },
  RETURN_BORROWED: {
    fromTypes: ["INTERNAL", "REPAIR", "CUSTOMER_SITE"],
    fromLabel: "나가는 위치",
    condition: true,
    receive: false,
    fromOptional: false,
    equipmentHint: "이 대차로 받은 장비만 됩니다",
    intro:
      "이 대차로 받은 물건을 그 업체에 돌려줍니다. 자사 창고·수리처·고객사 현장(임시 설치)에서 나갑니다.",
  },
  SETTLE_LENT: {
    fromTypes: ["LOAN_OUT"],
    fromLabel: "대여처 위치",
    condition: false,
    receive: true,
    fromOptional: false,
    equipmentHint: "이 대차로 내보낸 장비만 됩니다",
    intro: "빌려준 것은 그 업체 것이 되고, 같은 모델을 새로 받아 자사 창고에 검수 대기로 넣습니다.",
    equivalent: "받는 제품",
  },
  CONVERT_LENT: {
    fromTypes: ["LOAN_OUT"],
    fromLabel: "대여처 위치",
    condition: false,
    receive: false,
    fromOptional: false,
    equipmentHint: "이 대차로 내보낸 장비만 됩니다",
    intro:
      "빌려준 것을 팝니다. 대여처의 재고가 그 업체 것이 되고 매출서 품목의 처리 수량이 오릅니다.",
  },
  RETURN_LENT: {
    fromTypes: ["LOAN_OUT"],
    fromLabel: "대여처 위치",
    condition: false,
    receive: true,
    fromOptional: false,
    equipmentHint: "이 대차로 내보낸 장비만 됩니다",
    intro: "빌려준 것을 돌려받아 자사 창고에 검수 대기로 넣습니다.",
  },
};

const lent = (kind: SettlementKind) =>
  kind === "SETTLE_LENT" || kind === "CONVERT_LENT" || kind === "RETURN_LENT";
const converting = (kind: SettlementKind) => kind === "CONVERT_BORROWED" || kind === "CONVERT_LENT";

/**
 * S-72-settle 대차 정산 (원장 규칙 13.8). 받거나 내보낸 것 중 정산하지 않은 수량까지, 문서의 방향·정산 방식대로 품목마다
 * 정산한다. ② 전환은 그 업체의 확정 발주서(차입)·매출서(대여) 하나로 한다(이미 전환한 문서가 있으면 그 문서). ① 현물에서
 * 다른 제품(동급 모델)을 고르면 요청 전체가 승인 대기가 되고 승인한 날 재고에 반영된다(#40, 문서마다 대기 하나). 끝나면
 * 대차 상세로 돌아가 정산 기록을 본다.
 */
export function LoanSettleScreen() {
  return (
    <LoanMoveFrame title="정산" blocked={blocked}>
      {(loan, serialManaged) => <SettleForm loan={loan} serialManaged={serialManaged} />}
    </LoanMoveFrame>
  );
}

/** 정산할 수 없는 문서의 안내. 서버도 같은 것을 막는다(LOAN_STATE_INVALID, LOAN_EXCEEDS_REMAINING). */
function blocked(loan: Loan): string | undefined {
  if (loan.deletedAt || loan.status !== "OPEN") return "진행 중인 문서만 정산합니다.";
  if (!(loan.lines ?? []).some((l) => settlableQuantity(loan, l) > 0)) {
    const pending = hasPendingSettlement(loan) ? " 승인 대기 중인 동급 모델 정산이 있습니다." : "";
    return `${loan.direction === "OUT" ? "내보낸" : "받은"} 것 중 정산하지 않은 수량이 없습니다.${pending}`;
  }
  return undefined;
}

interface SettleValue {
  from: Location | null;
  condition: StockCondition;
  quantity: string;
  equipment: Equipment[];
  serials: string;
  tradeLineId: string;
  /** 동급 모델(대차 품목과 다른 제품). 비우면 같은 모델. */
  product: ProductChoice | null;
}

const EMPTY: SettleValue = {
  from: null,
  condition: "AVAILABLE",
  quantity: "",
  equipment: [],
  serials: "",
  tradeLineId: "",
  product: null,
};

type DocumentChoice = Pick<TradeDocument, "id" | "documentNo" | "documentDate">;
type TradeLine = NonNullable<TradeDocument["lines"]>[number];

function SettleForm({
  loan,
  serialManaged,
}: {
  loan: Loan;
  serialManaged: (productId?: string) => boolean;
}) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const notify = useNotice();
  const idempotency = useIdempotencyKey();
  const kind = settlementKind(loan);
  const config = KINDS[kind];
  const convert = converting(kind);
  const settlable = (line: LoanLine) => settlableQuantity(loan, line);
  /** 대기 중인 동급 모델 정산이 있으면 그것이 끝날 때까지 같은 모델만(서버 LOAN_STATE_INVALID). */
  const canEquivalent = !!config.equivalent && !hasPendingSettlement(loan);
  const [reviewer, setReviewer] = useState<Approver | null>(null);
  const [businessDate, setBusinessDate] = useState(today());
  const [to, setTo] = useState<Location | null>(null);
  const linked = loan.convertedTradeDocument;
  // 여기서 만들기로 간 거래 문서(?tradeDocumentId=)는 확정돼 돌아오면 골라 둔다(OP10). 사람이 고르거나 비우면 그것을 따른다.
  const [search] = useSearchParams();
  const createdId = search.get("tradeDocumentId") ?? "";
  const created = useTradeDocument(createdId, convert && !linked && !!createdId).data;
  const createdChoice =
    created?.status === "CONFIRMED" &&
    !created.deletedAt &&
    created.partner?.id === loan.partner?.id
      ? created
      : null;
  const [choice, setPicked] = useState<{ value: DocumentChoice | null } | null>(null);
  const picked = choice ? choice.value : createdChoice;
  const documentId = linked?.id ?? picked?.id ?? "";
  const document = useTradeDocument(documentId, convert && !!documentId);
  const [note, setNote] = useState("");
  const [values, setValues] = useState<Record<string, SettleValue>>({});
  // 값을 넣던 품목은 그 사이 다 정산했어도 남긴다.
  const lines = (loan.lines ?? []).filter((l) => settlable(l) > 0 || values[l.id!]);
  const [checked, setChecked] = useState(false);

  const valueOf = (line: LoanLine) => values[line.id!] ?? EMPTY;
  const update = (line: LoanLine, change: Partial<SettleValue>) =>
    setValues((prev) => ({ ...prev, [line.id!]: { ...(prev[line.id!] ?? EMPTY), ...change } }));
  /** 동급 모델로 고른 제품. 같은 제품을 고르면 같은 모델이고, 정산 방식이 현물이 아니게 바뀌었으면 쓰지 않는다. */
  const equivalentOf = (line: LoanLine): ProductChoice | undefined => {
    const p = config.equivalent ? valueOf(line).product : null;
    return p && p.id !== line.product?.id ? p : undefined;
  };
  /** 나가는 것이 시리얼 제품인지. 상환은 보내는 제품(동급이면 그 제품) 기준이다. */
  const serial = (line: LoanLine) => {
    const p = kind === "REPAY" ? equivalentOf(line) : undefined;
    return p ? !!p.serialManaged : serialManaged(line.product?.id);
  };
  /** 현물 회수에서 받는 것이 시리얼 제품인지(동급이면 그 제품). */
  const receivedSerial = (line: LoanLine) => {
    const p = equivalentOf(line);
    return p ? !!p.serialManaged : serialManaged(line.product?.id);
  };
  const site = (v: SettleValue) => v.from?.locationType === "CUSTOMER_SITE";
  /** 시리얼 제품은 장비로 고른다. 차입 전환에서 위치를 비우면(재고에 없음) 수량으로. */
  const usesEquipment = (line: LoanLine) =>
    serial(line) && (!config.fromOptional || !!valueOf(line).from);
  const quantityOf = (line: LoanLine) => {
    const v = valueOf(line);
    if (usesEquipment(line)) return v.equipment.length;
    return v.quantity.trim() === "" ? 0 : Number(v.quantity);
  };
  const tradeLinesOf = (line: LoanLine): TradeLine[] =>
    (document.data?.lines ?? []).filter((t) => t.product?.id === line.product?.id);
  /** 고른 거래 품목. 문서를 바꿔 없는 품목이면 비우고, 같은 제품 품목이 하나뿐이면 그것. */
  const tradeLineOf = (line: LoanLine): string => {
    const options = tradeLinesOf(line);
    const chosen = options.find((t) => t.id === valueOf(line).tradeLineId);
    return chosen?.id ?? (options.length === 1 ? options[0]!.id! : "");
  };
  const chosen = lines.filter((l) =>
    usesEquipment(l) ? valueOf(l).equipment.length > 0 : valueOf(l).quantity.trim() !== "",
  );
  const equivalent = chosen.some((l) => !!equivalentOf(l));

  const lineError = (line: LoanLine): string | undefined => {
    const v = valueOf(line);
    const takesSerials = kind === "SETTLE_LENT" && receivedSerial(line);
    if (!chosen.includes(line)) {
      if (!takesSerials || !quantityMissing(v.serials)) return undefined;
      if (!usesEquipment(line)) return quantityMissing(v.serials);
      // 장비는 위치를 골라야 고를 수 있다.
      return v.from
        ? "시리얼만 넣었습니다. 장비를 고르거나 시리얼을 지워 주세요"
        : `시리얼만 넣었습니다. ${config.fromLabel}와 장비를 고르거나 시리얼을 지워 주세요`;
    }
    if (!config.fromOptional && !v.from) return `${config.fromLabel}를 골라 주세요`;
    const problem = usesEquipment(line)
      ? undefined
      : quantityProblem(v.quantity, { serial: takesSerials });
    if (problem) return problem;
    if (quantityOf(line) > settlable(line)) {
      return `정산할 수 있는 수량(${formatQuantity(settlable(line))})보다 많습니다`;
    }
    if (convert && documentId && !tradeLineOf(line)) return "거래 품목을 골라 주세요";
    return undefined;
  };
  /** 받은 시리얼과 견줄 정산 수량. 아직 정하지 않았으면 undefined. */
  const settledQuantityOf = (line: LoanLine) =>
    usesEquipment(line)
      ? valueOf(line).equipment.length || undefined
      : enteredQuantity(valueOf(line).quantity);
  /** 시리얼 칸이 스스로 보이는 오류. 정산하는 품목이면 보내기도 막는다. */
  const serialError = (line: LoanLine): string | undefined =>
    kind === "SETTLE_LENT" && receivedSerial(line) && chosen.includes(line)
      ? serialProblem(serialsOf(valueOf(line).serials), settledQuantityOf(line))
      : undefined;
  const dateError = dateProblem(businessDate);
  const toError = config.receive && !to ? "받을 위치를 골라 주세요" : undefined;
  const documentError =
    convert && !documentId
      ? `${kind === "CONVERT_BORROWED" ? "발주서" : "매출서"}를 골라 주세요`
      : undefined;
  const linesError = chosen.length ? undefined : "정산할 품목을 하나 이상 넣어 주세요";
  const reviewerError = equivalent && !reviewer ? "승인자를 골라 주세요" : undefined;
  const invalid =
    dateError ??
    toError ??
    documentError ??
    linesError ??
    reviewerError ??
    lines.map((l) => lineError(l) ?? serialError(l)).find(Boolean);
  const sent = chosen.map((l) => `${l.lineNo}번 품목`);
  // 재고가 움직여야 처리 묶음이 생긴다. 승인을 기다리는 동급 모델 정산과 위치 없이 수량만 바꾸는 전환은 대차 상세의
  // 정산 기록에서만 확인된다.
  const moves = !equivalent && (!!config.receive || chosen.some((l) => !!valueOf(l).from));

  const release = useLeaveGuard(
    useEdited([businessDate, to, picked, reviewer, note, filledValues(values, EMPTY)]),
  );

  const settle = useMutation<
    { reviewRequestId?: string } | undefined,
    Error,
    { names: string[]; moves: boolean }
  >({
    mutationFn: async () =>
      unwrap(
        await api.POST("/api/v1/loan/{id}/settle", {
          params: { path: { id: loan.id! }, header: { "Idempotency-Key": idempotency.key } },
          body: {
            businessDate,
            tradeDocumentId: convert ? documentId : undefined,
            reviewerId: equivalent ? reviewer?.id : undefined,
            note: note.trim() || undefined,
            lines: chosen.map((line) => {
              const v = valueOf(line);
              const quantity = quantityOf(line);
              const serials = serialsOf(v.serials);
              return {
                loanLineId: line.id!,
                quantity,
                fromLocationId: v.from?.id,
                toLocationId: config.receive ? to!.id : undefined,
                stockCondition:
                  config.condition && v.from ? (site(v) ? "AVAILABLE" : v.condition) : undefined,
                equipmentIds: usesEquipment(line) ? v.equipment.map((e) => e.id!) : undefined,
                serialNos:
                  kind === "SETTLE_LENT" && receivedSerial(line)
                    ? Array.from({ length: quantity }, (_, i) => serials[i] ?? "")
                    : undefined,
                tradeLineId: convert ? tradeLineOf(line) : undefined,
                settledProductId: equivalentOf(line)?.id,
              };
            }),
          },
        }),
      ),
    onSuccess: async (settled) => {
      idempotency.renew();
      await afterLoanSettle(queryClient, loan.id!);
      notify({
        message: `${loanTitle(loan)} ${settled?.reviewRequestId ? "정산 승인을 요청했습니다" : "정산 처리를 마쳤습니다"}`,
      });
      release();
      void navigate(`${LOANS_PATH}/${loan.id}`, { replace: true });
    },
    onError: idempotency.afterError,
  });

  return (
    <Stack
      component="form"
      onKeyDown={preventEnterSubmit}
      noValidate
      spacing={2}
      aria-label="대차 정산"
      onSubmit={(e) => {
        e.preventDefault();
        // 보낸 뒤에는 그것이 빠진 남은 수량으로 검사한 결과를 보이지 않는다.
        setChecked(!!invalid);
        if (invalid) onInvalid(undefined, e);
        else settle.mutate({ names: sent, moves });
      }}
    >
      {settle.isError && (
        <WorkError
          error={settle.error}
          fieldLabel={sentLineLabel(settle.variables?.names, { lines: "품목" })}
          check={settle.variables?.moves ? undefined : loanCheck(loan.id!)}
        />
      )}
      {checked && linesError && <Alert severity="error">{linesError}</Alert>}
      <Typography>
        <b>{SETTLEMENT_KIND_LABELS[kind]}</b> · {config.intro}
      </Typography>
      <Stack direction="row" spacing={2} sx={{ flexWrap: "wrap", rowGap: 2 }}>
        <BusinessDateField
          required
          value={businessDate}
          onChange={setBusinessDate}
          error={checked && !!dateError}
          helperText={checked ? dateError : undefined}
        />
        {config.receive && (
          <LocationPicker
            label="받을 위치"
            required
            types={["INTERNAL"]}
            value={to}
            onChange={setTo}
            error={checked && !!toError}
            helperText={checked && toError ? toError : "자사 창고 위치, 검수 대기로 들어옵니다"}
          />
        )}
        {convert &&
          (linked ? (
            <Box>
              <Typography variant="body2" color="text.secondary">
                {kind === "CONVERT_BORROWED" ? "발주서" : "매출서"}
              </Typography>
              <Link to={`${TRADE_DOCUMENTS_PATH}/${linked.id}`}>{linked.documentNo}</Link>
              <FormHelperText>이 대차는 이 문서로 전환합니다</FormHelperText>
            </Box>
          ) : (
            <TradeDocumentPicker
              loan={loan}
              kind={kind}
              value={picked}
              onChange={(next) => setPicked({ value: next })}
              error={checked ? documentError : undefined}
            />
          ))}
      </Stack>
      {convert && !linked && (
        <Typography variant="body2" color="text.secondary" sx={TOUCH_LINKS}>
          {loan.partner?.partnerName}의 확정 문서 중 입고·납품한 것이 없는 문서로 전환합니다. 없으면{" "}
          {/* 거래 문서 만들기는 DOCUMENT_MANAGE의 일이다. 없으면 막힌 화면으로 보내지 않고 누구에게 부탁할지 적는다(U4-13). */}
          <PermissionHint
            need="DOCUMENT_MANAGE"
            text="거래 문서 관리 권한자에게 거래 문서를 먼저 만들어 달라고 요청합니다"
          >
            <Link to={`${TRADE_DOCUMENT_NEW_PATH}?loanId=${loan.id}`}>
              이 대차의 품목으로 거래 문서를 만듭니다
            </Link>
          </PermissionHint>
          .
        </Typography>
      )}
      {config.equivalent && !canEquivalent && (
        <Alert severity="info">
          승인 대기 중인 동급 모델 정산이 있어 승인·반려될 때까지 같은 모델만 정산합니다.
        </Alert>
      )}
      <Box sx={RULED}>
        {lines.map((line) => (
          <LineFields
            key={line.id}
            loan={loan}
            kind={kind}
            line={line}
            settlable={settlable(line)}
            pending={pendingQuantity(loan, line)}
            // 고른 뒤에 다른 정산이 승인 대기가 됐으면 비울 수 있게 칸을 남긴다.
            canEquivalent={canEquivalent || !!valueOf(line).product}
            equivalentProduct={equivalentOf(line)}
            value={valueOf(line)}
            chosen={chosen.includes(line)}
            receivedSerial={receivedSerial(line)}
            settledQuantity={settledQuantityOf(line)}
            usesEquipment={usesEquipment(line)}
            tradeLines={convert && documentId ? tradeLinesOf(line) : undefined}
            tradeLineId={tradeLineOf(line)}
            error={checked ? lineError(line) : undefined}
            onChange={(change) => update(line, change)}
          />
        ))}
      </Box>
      {equivalent && (
        <Stack spacing={1}>
          <Alert severity="info">
            동급 모델이 있어 이 정산 전체를 승인 요청합니다. 승인하면 승인한 날짜로 재고에
            반영됩니다.
          </Alert>
          <ApproverPicker
            value={reviewer}
            onChange={setReviewer}
            error={checked && !!reviewerError}
            helperText={
              checked && reviewerError ? reviewerError : "고른 사람에게 승인 요청 알림이 갑니다"
            }
          />
        </Stack>
      )}
      <TextField label="메모" multiline value={note} onChange={(e) => setNote(e.target.value)} />
      <Actions
        pending={settle.isPending}
        label={equivalent ? "승인 요청" : "정산"}
        loanId={loan.id!}
      />
    </Stack>
  );
}

function LineFields({
  loan,
  kind,
  line,
  settlable,
  pending,
  canEquivalent,
  equivalentProduct,
  value,
  chosen,
  receivedSerial,
  settledQuantity,
  usesEquipment,
  tradeLines,
  tradeLineId,
  error,
  onChange,
}: {
  loan: Loan;
  kind: SettlementKind;
  line: LoanLine;
  settlable: number;
  pending: number;
  canEquivalent: boolean;
  equivalentProduct?: ProductChoice;
  value: SettleValue;
  /** 이 품목을 정산한다. 그러면 나가는 위치·거래 품목이 꼭 있어야 한다. */
  chosen: boolean;
  receivedSerial: boolean;
  settledQuantity?: number;
  usesEquipment: boolean;
  tradeLines?: TradeLine[];
  tradeLineId: string;
  error?: string;
  onChange: (change: Partial<SettleValue>) => void;
}) {
  const config = KINDS[kind];
  const site = value.from?.locationType === "CUSTOMER_SITE";
  const owner: EquipmentOwner =
    kind === "REPAY" || lent(kind)
      ? { ownerType: "OWN" }
      : { ownerType: "THIRD_PARTY", ownerPartnerId: loan.partner?.id };
  const condition: StockCondition = config.condition && !site ? value.condition : "AVAILABLE";
  const equipmentStatus: EquipmentStatus | undefined = lent(kind)
    ? "LOANED_OUT"
    : site
      ? "TEMP_INSTALLED"
      : undefined;
  const label = `${line.lineNo}번 품목`;
  return (
    <Box
      role="group"
      aria-label={label}
      // 정산할 품목은 비워 둔 품목과 바탕으로 구분한다.
      sx={ruledItem(chosen)}
    >
      <Typography sx={{ mb: 1.5, fontWeight: 500 }}>
        {line.lineNo}. {productLabel(line.product)}
        <Box component="span" sx={{ fontWeight: 400, color: "text.secondary" }}>
          {" "}
          · {movedLabel(loan.direction)}{" "}
          {formatQuantityUnit(line.movedQuantity, line.product?.unit)} · 정산{" "}
          {formatQuantityUnit(line.settledQuantity, line.product?.unit)}
          {pending > 0 && ` · 승인 대기 ${formatQuantityUnit(pending, line.product?.unit)}`} ·
          정산할 수 있음{" "}
        </Box>
        <b>{formatQuantityUnit(settlable, line.product?.unit)}</b>
      </Typography>
      <Box
        sx={{
          display: "grid",
          gap: 2,
          alignItems: "start",
          // 품목마다 같은 칸이 같은 자리에 온다.
          gridTemplateColumns: {
            xs: "minmax(0, 1fr)",
            sm: "repeat(2, minmax(0, 1fr))",
            lg: "repeat(4, minmax(0, 1fr))",
          },
          "&& > *, && .MuiAutocomplete-root": { minWidth: 0 },
        }}
      >
        {config.equivalent && canEquivalent && (
          <ProductPicker
            label={`동급 모델 (${config.equivalent})`}
            value={value.product}
            onChange={(next) => {
              if (next?.id === value.product?.id) return;
              onChange({ product: next, equipment: [], serials: "" });
            }}
            helperText={
              equivalentProduct ? "승인 뒤 반영됩니다" : "다른 제품으로 정산할 때만 고릅니다"
            }
          />
        )}
        <LocationPicker
          label={config.fromLabel}
          required={chosen && !config.fromOptional}
          types={config.fromTypes}
          partnerId={lent(kind) ? loan.partner?.id : undefined}
          value={value.from}
          onChange={(next) => {
            if (next?.id === value.from?.id) return;
            onChange({
              from: next,
              equipment: [],
              condition: next?.locationType === "REPAIR" ? "IN_REPAIR" : "AVAILABLE",
            });
          }}
          error={!!error && (chosen || usesEquipment) && !config.fromOptional && !value.from}
          helperText={config.fromOptional ? "이미 납품해 재고에 없으면 비웁니다" : undefined}
        />
        {config.condition && value.from && !site && (
          <FormControl>
            <InputLabel id={`condition-${line.id}`}>상태</InputLabel>
            <Select
              labelId={`condition-${line.id}`}
              label="상태"
              value={value.condition}
              onChange={(e) =>
                onChange({ condition: e.target.value as StockCondition, equipment: [] })
              }
            >
              {STOCK_CONDITIONS.map((c) => (
                <MenuItem key={c.value} value={c.value}>
                  {c.label}
                </MenuItem>
              ))}
            </Select>
          </FormControl>
        )}
        {usesEquipment ? (
          <Box>
            <EquipmentPicker
              label="장비"
              productId={
                kind === "REPAY" && equivalentProduct ? equivalentProduct.id : line.product?.id
              }
              locationId={value.from?.id}
              stockCondition={condition}
              status={equipmentStatus}
              owner={owner}
              loanLineIds={kind === "REPAY" ? undefined : (loan.lines ?? []).map((l) => l.id!)}
              value={value.equipment}
              onChange={(next) => onChange({ equipment: next })}
              error={!!error}
              helperText={error ?? config.equipmentHint}
            />
            <FormHelperText>{value.equipment.length}대</FormHelperText>
          </Box>
        ) : (
          <NumberField
            label="정산 수량"
            unit={line.product?.unit}
            sx={MAIN_INPUT}
            value={value.quantity}
            onChange={(e) => onChange({ quantity: e.target.value })}
            error={!!error}
            helperText={error ?? "비우면 정산하지 않습니다"}
          />
        )}
        {kind === "SETTLE_LENT" && receivedSerial && (
          <SerialListField
            label="받은 시리얼 (한 줄에 하나)"
            sx={{ gridColumn: "1 / -1" }}
            value={value.serials}
            onChange={(serials) => onChange({ serials })}
            quantity={settledQuantity}
            helperText="새로 받는 장비의 시리얼. 모르면 비워 두면 미확인으로 넣습니다"
          />
        )}
        {tradeLines && (
          <FormControl required={chosen} error={!!error && !tradeLineId}>
            <InputLabel id={`trade-line-${line.id}`}>거래 품목</InputLabel>
            <Select
              labelId={`trade-line-${line.id}`}
              label="거래 품목"
              value={tradeLineId}
              onChange={(e) => onChange({ tradeLineId: e.target.value })}
            >
              {tradeLines.map((t) => (
                <MenuItem key={t.id} value={t.id}>
                  {t.lineNo}번 · 잔량 {formatQuantityUnit(t.remainingQuantity, t.product?.unit)}
                </MenuItem>
              ))}
            </Select>
            <FormHelperText>
              {tradeLines.length ? "같은 제품의 문서 품목" : "문서에 같은 제품 품목이 없습니다"}
            </FormHelperText>
          </FormControl>
        )}
      </Box>
    </Box>
  );
}

const documentLabel = (d: DocumentChoice) =>
  `${d.documentNo ?? "(번호 없음)"} · ${d.documentDate ?? ""}`;

/** 그 업체의 확정 발주서(차입)·매출서(대여)를 문서번호로 찾는다(최근 20개). */
function TradeDocumentPicker({
  loan,
  kind,
  value,
  onChange,
  error,
}: {
  loan: Loan;
  kind: SettlementKind;
  value: DocumentChoice | null;
  onChange: (value: DocumentChoice | null) => void;
  error?: string;
}) {
  const [input, setInput] = useState("");
  const [keyword, setKeyword] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setKeyword(input.trim()), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [input]);
  const purchase = kind === "CONVERT_BORROWED";
  const list = useTradeDocumentList({
    tradeType: [purchase ? "PURCHASE" : "SALES"],
    partnerId: loan.partner?.id,
    status: ["CONFIRMED"],
    // 입고·납품한 것이 있는 문서는 서버가 전환을 거절한다(TRADE_DOCUMENT_HAS_PROCESSING).
    fulfilled: false,
    documentNo: keyword && keyword !== (value ? documentLabel(value) : "") ? keyword : undefined,
    size: 20,
    sort: ["documentDate,desc"],
  });
  const name = purchase ? "발주서" : "매출서";
  return (
    <Autocomplete<DocumentChoice>
      value={value}
      onChange={(_, next) => onChange(next)}
      inputValue={input}
      onInputChange={(_, next) => setInput(next)}
      options={list.data?.items ?? []}
      filterOptions={(options) => options}
      getOptionLabel={documentLabel}
      isOptionEqualToValue={(option, selected) => option.id === selected.id}
      {...pickerList(list, `${loan.partner?.partnerName ?? ""}의 확정 ${name}가 없습니다`)}
      sx={{ minWidth: 300 }}
      renderInput={(params) => (
        <TextField {...params} label={name} required error={!!error} helperText={error} />
      )}
    />
  );
}
