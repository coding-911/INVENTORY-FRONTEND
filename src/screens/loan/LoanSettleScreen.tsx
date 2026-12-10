import {
  Alert,
  Autocomplete,
  Box,
  FormControl,
  FormHelperText,
  InputLabel,
  MenuItem,
  Paper,
  Select,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { afterLoanSettle } from "../../api/invalidation";
import { BusinessDateField, today, useIdempotencyKey, WorkError } from "../common/work";
import { EquipmentPicker, type EquipmentOwner } from "../equipment/EquipmentPicker";
import type { Equipment, EquipmentStatus } from "../equipment/equipment";
import { STOCK_CONDITIONS, type StockCondition } from "../inventory/inventory";
import { productLabel } from "../product/ProductPicker";
import {
  TRADE_DOCUMENT_NEW_PATH,
  TRADE_DOCUMENTS_PATH,
  useTradeDocument,
  useTradeDocumentList,
  type TradeDocument,
} from "../project/projects";
import { LocationPicker } from "../warehouse/LocationPicker";
import type { Location, LocationType } from "../warehouse/warehouses";
import { Actions, LoanMoveFrame, lineFieldLabel, POSITIVE, serialsOf } from "./LoanMoveScreens";
import {
  LOANS_PATH,
  movedLabel,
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
}

const KINDS: Record<SettlementKind, KindConfig> = {
  REPAY: {
    fromTypes: ["INTERNAL"],
    fromLabel: "나가는 위치",
    condition: false,
    receive: false,
    fromOptional: false,
    equipmentHint: "갚을 자사 장비",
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
      "빌린 것을 사들입니다. 자사 창고·수리처에 있으면 그 자리·상태 그대로 자사 소유가 되고, 이미 납품해 재고에 없으면 위치를 비워 수량만 전환합니다. 매입 문서 품목의 처리 수량이 오릅니다.",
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
  },
  CONVERT_LENT: {
    fromTypes: ["LOAN_OUT"],
    fromLabel: "대여처 위치",
    condition: false,
    receive: false,
    fromOptional: false,
    equipmentHint: "이 대차로 내보낸 장비만 됩니다",
    intro:
      "빌려준 것을 팝니다. 대여처의 재고가 그 업체 것이 되고 매출 문서 품목의 처리 수량이 오릅니다.",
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
 * 정산한다. ② 전환은 그 업체의 확정 매입(차입)·매출(대여) 문서 하나로 한다(이미 전환한 문서가 있으면 그 문서). 같은 모델만
 * 정산한다(동급 모델 승인은 ⑱-3b). 끝나면 대차 상세로 돌아가 정산 기록을 본다.
 */
export function LoanSettleScreen() {
  return (
    <LoanMoveFrame title="정산">
      {(loan, serialManaged) => {
        const reason = blocked(loan);
        return reason ? (
          <Alert severity="info">{reason}</Alert>
        ) : (
          <SettleForm loan={loan} serialManaged={serialManaged} />
        );
      }}
    </LoanMoveFrame>
  );
}

/** 정산할 수 없는 문서의 안내. 서버도 같은 것을 막는다(LOAN_STATE_INVALID, LOAN_EXCEEDS_REMAINING). */
function blocked(loan: Loan): string | undefined {
  if (loan.deletedAt || loan.status !== "OPEN") return "진행 중인 문서만 정산합니다.";
  if (!(loan.lines ?? []).some((l) => settlableQuantity(l) > 0)) {
    return `${loan.direction === "OUT" ? "내보낸" : "받은"} 것 중 정산하지 않은 수량이 없습니다.`;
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
}

const EMPTY: SettleValue = {
  from: null,
  condition: "AVAILABLE",
  quantity: "",
  equipment: [],
  serials: "",
  tradeLineId: "",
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
  const idempotency = useIdempotencyKey();
  const kind = settlementKind(loan);
  const config = KINDS[kind];
  const convert = converting(kind);
  const lines = (loan.lines ?? []).filter((l) => settlableQuantity(l) > 0);
  const [businessDate, setBusinessDate] = useState(today());
  const [to, setTo] = useState<Location | null>(null);
  const linked = loan.convertedTradeDocument;
  const [picked, setPicked] = useState<DocumentChoice | null>(null);
  const documentId = linked?.id ?? picked?.id ?? "";
  const document = useTradeDocument(documentId, convert && !!documentId);
  const [note, setNote] = useState("");
  const [values, setValues] = useState<Record<string, SettleValue>>({});
  const [checked, setChecked] = useState(false);

  const valueOf = (line: LoanLine) => values[line.id!] ?? EMPTY;
  const update = (line: LoanLine, change: Partial<SettleValue>) =>
    setValues((prev) => ({ ...prev, [line.id!]: { ...valueOf(line), ...change } }));
  const serial = (line: LoanLine) => serialManaged(line.product?.id);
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

  const lineError = (line: LoanLine): string | undefined => {
    if (!chosen.includes(line)) return undefined;
    const v = valueOf(line);
    if (!config.fromOptional && !v.from) return `${config.fromLabel}를 골라 주세요`;
    if (!usesEquipment(line) && !POSITIVE.test(v.quantity)) return "1 이상의 수량을 넣어 주세요";
    if (quantityOf(line) > settlableQuantity(line)) {
      return `정산할 수 있는 수량(${settlableQuantity(line)})보다 많습니다`;
    }
    if (convert && documentId && !tradeLineOf(line)) return "거래 품목을 골라 주세요";
    if (kind === "SETTLE_LENT" && serial(line)) {
      const serials = serialsOf(v.serials);
      if (serials.length > quantityOf(line)) return "받은 시리얼이 수량보다 많습니다";
      if (new Set(serials).size !== serials.length) return "같은 시리얼이 두 번 있습니다";
    }
    return undefined;
  };
  const toError = config.receive && !to ? "받을 위치를 골라 주세요" : undefined;
  const documentError =
    convert && !documentId
      ? `${kind === "CONVERT_BORROWED" ? "매입" : "매출"} 문서를 골라 주세요`
      : undefined;
  const linesError = chosen.length ? undefined : "정산할 품목을 하나 이상 넣어 주세요";
  const invalid = toError ?? documentError ?? linesError ?? lines.map(lineError).find(Boolean);
  const sent = chosen.map((l) => `${l.lineNo}번 품목`);

  const settle = useMutation<unknown, Error, string[]>({
    mutationFn: async () =>
      unwrap(
        await api.POST("/api/v1/loan/{id}/settle", {
          params: { path: { id: loan.id! }, header: { "Idempotency-Key": idempotency.key } },
          body: {
            businessDate,
            tradeDocumentId: convert ? documentId : undefined,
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
                  kind === "SETTLE_LENT" && serial(line)
                    ? Array.from({ length: quantity }, (_, i) => serials[i] ?? "")
                    : undefined,
                tradeLineId: convert ? tradeLineOf(line) : undefined,
              };
            }),
          },
        }),
      ),
    onSuccess: async () => {
      idempotency.renew();
      await afterLoanSettle(queryClient, loan.id!);
      void navigate(`${LOANS_PATH}/${loan.id}`, { replace: true });
    },
    onError: idempotency.afterError,
  });

  return (
    <Stack
      component="form"
      noValidate
      spacing={2}
      aria-label="대차 정산"
      onSubmit={(e) => {
        e.preventDefault();
        setChecked(true);
        if (!invalid) settle.mutate(sent);
      }}
    >
      {settle.isError && (
        <WorkError error={settle.error} fieldLabel={lineFieldLabel(settle.variables)} />
      )}
      {checked && linesError && <Alert severity="error">{linesError}</Alert>}
      <Typography>
        <b>{SETTLEMENT_KIND_LABELS[kind]}</b> · {config.intro}
      </Typography>
      <Stack direction="row" spacing={2} sx={{ flexWrap: "wrap", rowGap: 2 }}>
        <BusinessDateField value={businessDate} onChange={setBusinessDate} />
        {config.receive && (
          <LocationPicker
            label="받을 위치"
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
                {kind === "CONVERT_BORROWED" ? "매입" : "매출"} 문서
              </Typography>
              <Link to={`${TRADE_DOCUMENTS_PATH}/${linked.id}`}>{linked.documentNo}</Link>
              <FormHelperText>이 대차는 이 문서로 전환합니다</FormHelperText>
            </Box>
          ) : (
            <TradeDocumentPicker
              loan={loan}
              kind={kind}
              value={picked}
              onChange={setPicked}
              error={checked ? documentError : undefined}
            />
          ))}
      </Stack>
      {convert && !linked && (
        <Typography variant="body2" color="text.secondary">
          {loan.partner?.partnerName}의 확정 문서 중 입고·납품한 것이 없는 문서로 전환합니다. 없으면{" "}
          <Link to={TRADE_DOCUMENT_NEW_PATH}>거래 문서를 먼저 만듭니다</Link>.
        </Typography>
      )}
      {lines.map((line) => (
        <LineFields
          key={line.id}
          loan={loan}
          kind={kind}
          line={line}
          value={valueOf(line)}
          serial={serial(line)}
          usesEquipment={usesEquipment(line)}
          tradeLines={convert && documentId ? tradeLinesOf(line) : undefined}
          tradeLineId={tradeLineOf(line)}
          error={checked ? lineError(line) : undefined}
          onChange={(change) => update(line, change)}
        />
      ))}
      <TextField
        label="메모"
        multiline
        minRows={2}
        value={note}
        onChange={(e) => setNote(e.target.value)}
      />
      <Actions pending={settle.isPending} label="정산" loanId={loan.id!} />
    </Stack>
  );
}

function LineFields({
  loan,
  kind,
  line,
  value,
  serial,
  usesEquipment,
  tradeLines,
  tradeLineId,
  error,
  onChange,
}: {
  loan: Loan;
  kind: SettlementKind;
  line: LoanLine;
  value: SettleValue;
  serial: boolean;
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
    <Paper variant="outlined" sx={{ p: 2 }} role="group" aria-label={label}>
      <Typography sx={{ mb: 1 }}>
        {line.lineNo}. {productLabel(line.product)} · {movedLabel(loan.direction)}{" "}
        {line.movedQuantity} · 정산 {line.settledQuantity} · 정산할 수 있음{" "}
        <b>{settlableQuantity(line)}</b>
      </Typography>
      <Stack
        direction="row"
        spacing={2}
        sx={{ flexWrap: "wrap", alignItems: "flex-start", rowGap: 2 }}
      >
        <LocationPicker
          label={config.fromLabel}
          types={config.fromTypes}
          partnerId={lent(kind) ? loan.partner?.id : undefined}
          value={value.from}
          onChange={(next) =>
            onChange({
              from: next,
              equipment: [],
              condition: next?.locationType === "REPAIR" ? "IN_REPAIR" : "AVAILABLE",
            })
          }
          error={!!error && !config.fromOptional && !value.from}
          helperText={config.fromOptional ? "이미 납품해 재고에 없으면 비웁니다" : undefined}
        />
        {config.condition && value.from && !site && (
          <FormControl sx={{ minWidth: 130 }}>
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
              productId={line.product?.id}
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
          <TextField
            label="정산 수량"
            type="number"
            sx={{ width: 130 }}
            value={value.quantity}
            onChange={(e) => onChange({ quantity: e.target.value })}
            error={!!error}
            helperText={error ?? "비우면 정산하지 않습니다"}
            slotProps={{ htmlInput: { min: 1, max: settlableQuantity(line) } }}
          />
        )}
        {kind === "SETTLE_LENT" && serial && (
          <TextField
            label="받은 시리얼 (한 줄에 하나)"
            multiline
            minRows={2}
            sx={{ minWidth: 240 }}
            value={value.serials}
            onChange={(e) => onChange({ serials: e.target.value })}
            helperText="새로 받는 장비의 시리얼. 모르면 비워 두면 미확인으로 넣습니다"
          />
        )}
        {tradeLines && (
          <FormControl sx={{ minWidth: 220 }} error={!!error && !tradeLineId}>
            <InputLabel id={`trade-line-${line.id}`}>거래 품목</InputLabel>
            <Select
              labelId={`trade-line-${line.id}`}
              label="거래 품목"
              value={tradeLineId}
              onChange={(e) => onChange({ tradeLineId: e.target.value })}
            >
              {tradeLines.map((t) => (
                <MenuItem key={t.id} value={t.id}>
                  {t.lineNo}번 · 잔량 {t.remainingQuantity}
                </MenuItem>
              ))}
            </Select>
            <FormHelperText>
              {tradeLines.length ? "같은 제품의 문서 품목" : "문서에 같은 제품 품목이 없습니다"}
            </FormHelperText>
          </FormControl>
        )}
      </Stack>
    </Paper>
  );
}

const documentLabel = (d: DocumentChoice) => `${d.documentNo ?? ""} · ${d.documentDate ?? ""}`;

/** 그 업체의 확정 매입(차입)·매출(대여) 문서를 문서번호로 찾는다(최근 20개). */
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
    documentNo: keyword && keyword !== value?.documentNo ? keyword : undefined,
    size: 20,
    sort: ["documentDate,desc"],
  });
  const name = purchase ? "매입 문서" : "매출 문서";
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
      loading={list.isFetching}
      noOptionsText={`${loan.partner?.partnerName ?? ""}의 확정 ${name}가 없습니다`}
      loadingText="찾는 중…"
      sx={{ minWidth: 300 }}
      renderInput={(params) => (
        <TextField {...params} label={name} required error={!!error} helperText={error} />
      )}
    />
  );
}
