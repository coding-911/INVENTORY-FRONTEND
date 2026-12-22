import {
  Alert,
  Autocomplete,
  Box,
  FormControl,
  FormControlLabel,
  FormHelperText,
  FormLabel,
  InputLabel,
  MenuItem,
  Paper,
  Radio,
  RadioGroup,
  Select,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { pickerList } from "../common/picker";
import { useNavigate } from "react-router";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { afterLoanMethodChange } from "../../api/invalidation";
import { onInvalid } from "../common/focus";
import { useLeaveGuard } from "../common/leave";
import { formatQuantityUnit } from "../common/lists";
import { useNotice } from "../common/notice";
import { NumberField, quantityProblem } from "../common/numbers";
import { QueryNotice } from "../common/QueryState";
import {
  BusinessDateField,
  preventEnterSubmit,
  sentLineLabel,
  today,
  useIdempotencyKey,
  WorkError,
} from "../common/work";
import { useEquipmentList } from "../equipment/equipment";
import { productLabel } from "../product/ProductPicker";
import { useTradeDocument, useTradeDocumentList, type TradeDocument } from "../project/projects";
import { LocationPicker } from "../warehouse/LocationPicker";
import type { Location } from "../warehouse/warehouses";
import { loanCheck } from "./LoanActions";
import { Actions, dateProblem, filledValues, LoanMoveFrame, useEdited } from "./LoanMoveScreens";
import {
  LOANS_PATH,
  loanTitle,
  SETTLEMENT_METHODS,
  settlementLabel,
  type Loan,
  type LoanLine,
  type SettlementMethod,
} from "./loans";

const SEARCH_DELAY_MS = 300;

type DocumentChoice = Pick<TradeDocument, "id" | "documentNo" | "documentDate">;
type TradeLine = NonNullable<TradeDocument["lines"]>[number];
type LocationRef = { id?: string; locationCode?: string; locationName?: string };

/** 임시 설치 장비를 제품·현장 위치로 묶은 납품 줄. 장비는 서버가 정한 그대로다(빠짐없이). */
interface EquipmentRow {
  key: string;
  productId: string;
  productText: string;
  location: LocationRef;
  equipmentIds: string[];
  serials: string[];
}

/** 수량 제품 줄: 고객사 현장과 그곳에 임시 설치한 수량(비우면 없음). */
interface QuantityValue {
  site: Location | null;
  quantity: string;
}

const EMPTY_QUANTITY: QuantityValue = { site: null, quantity: "" };

/**
 * S-72-method 정산 방식 바꾸기 (STOCK_OPERATE 그리고 RECORD_CORRECT, 원장 규칙 13.9). 진행 중이고 정산 전인 문서만 바꾸고
 * 사유는 변경 이력에 남는다. 차입을 원물 반환(③)에서 현물·거래 전환으로 바꾸면 이 대차로 고객사 현장에 임시 설치된 장비가
 * 모두 납품으로 바뀐다: 장비는 서버에서 읽어 채우고, 수량 제품은 현장과 수량을 넣고, 매출서와 품목을 고른다. 끝나면
 * 대차 상세로 돌아간다.
 */
export function LoanMethodScreen() {
  return (
    <LoanMoveFrame title="정산 방식 바꾸기">
      {(loan, serialManaged) => <MethodForm loan={loan} serialManaged={serialManaged} />}
    </LoanMoveFrame>
  );
}

function MethodForm({
  loan: latest,
  serialManaged,
}: {
  loan: Loan;
  serialManaged: (productId?: string) => boolean;
}) {
  // 폼을 연 때의 문서와 version을 쓴다. 그 사이 바뀐 문서는 보낼 때 버전 충돌로 알게 한다.
  const [loan] = useState(latest);
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const notify = useNotice();
  const idempotency = useIdempotencyKey();
  const current = loan.settlementMethod;
  const choices = SETTLEMENT_METHODS.filter((m) => m.value !== current);
  const [method, setMethod] = useState<SettlementMethod | "">("");
  const [reason, setReason] = useState("");
  const [businessDate, setBusinessDate] = useState(today());
  const [picked, setPicked] = useState<DocumentChoice | null>(null);
  const [place, setPlace] = useState("");
  const [tradeLineIds, setTradeLineIds] = useState<Record<string, string>>({});
  const [quantities, setQuantities] = useState<Record<string, QuantityValue>>({});
  const [checked, setChecked] = useState(false);

  const lines = loan.lines ?? [];
  /** 차입 ③을 ①②로 바꾸면 임시 설치분을 납품으로 바꾼다. */
  const delivering =
    loan.direction === "IN" && current === "RETURN_ORIGINAL" && !!method && method !== current;
  const installed = useEquipmentList(
    { status: ["TEMP_INSTALLED"], loanLineId: lines.map((l) => l.id!), size: 200 },
    delivering,
  );
  const equipmentRows = groupEquipment(installed.data?.items ?? []);
  const quantityLines = lines.filter(
    (l) => !serialManaged(l.product?.id) && (l.movedQuantity ?? 0) > 0,
  );
  const quantityOf = (line: LoanLine): QuantityValue => quantities[line.id!] ?? EMPTY_QUANTITY;
  const chosenQuantity = delivering
    ? quantityLines.filter((l) => quantityOf(l).quantity.trim() !== "")
    : [];
  const hasDelivery = delivering && (equipmentRows.length > 0 || chosenQuantity.length > 0);

  const documentId = picked?.id ?? "";
  const document = useTradeDocument(documentId, hasDelivery && !!documentId);
  const tradeLinesOf = (productId?: string): TradeLine[] =>
    (document.data?.lines ?? []).filter((t) => t.product?.id === productId && t.route !== "DIRECT");
  /** 고른 매출 품목. 문서를 바꿔 없는 품목이면 비우고, 같은 제품 품목이 하나뿐이면 그것. */
  const tradeLineOf = (key: string, productId?: string): string => {
    const options = tradeLinesOf(productId);
    const chosen = options.find((t) => t.id === tradeLineIds[key]);
    return chosen?.id ?? (options.length === 1 ? options[0]!.id! : "");
  };

  /** 납품 줄의 이름. 보낸 순서(장비 묶음 → 수량 품목)대로다. */
  const rowLabels = [
    ...equipmentRows.map((r) => `${r.productText} · ${r.location.locationName ?? ""}`),
    ...chosenQuantity.map((l) => `${l.lineNo}번 품목`),
  ];
  const quantityError = (line: LoanLine): string | undefined => {
    if (!chosenQuantity.includes(line)) return undefined;
    const v = quantityOf(line);
    if (!v.site) return "고객사 현장을 골라 주세요";
    const problem = quantityProblem(v.quantity);
    if (problem) return problem;
    if (documentId && !tradeLineOf(line.id!, line.product?.id)) return "매출 품목을 골라 주세요";
    return undefined;
  };
  const rowError = (row: EquipmentRow) =>
    documentId && !tradeLineOf(row.key, row.productId) ? "매출 품목을 골라 주세요" : undefined;
  const methodError = method ? undefined : "새 정산 방식을 골라 주세요";
  const reasonError = reason.trim() ? undefined : "사유를 넣어 주세요";
  const dateError = hasDelivery ? dateProblem(businessDate, "납품일을") : undefined;
  const documentError = hasDelivery && !documentId ? "매출서를 골라 주세요" : undefined;
  const invalid =
    methodError ??
    reasonError ??
    dateError ??
    documentError ??
    (hasDelivery
      ? (equipmentRows.map(rowError).find(Boolean) ??
        quantityLines.map(quantityError).find(Boolean))
      : undefined);

  const release = useLeaveGuard(
    useEdited([
      method,
      reason,
      businessDate,
      picked,
      place,
      tradeLineIds,
      filledValues(quantities, EMPTY_QUANTITY),
    ]),
  );

  const change = useMutation<unknown, Error, { names: string[]; delivered: boolean }>({
    mutationFn: async () =>
      unwrap(
        await api.POST("/api/v1/loan/{id}/settlement-method", {
          params: { path: { id: loan.id! }, header: { "Idempotency-Key": idempotency.key } },
          body: {
            settlementMethod: method as SettlementMethod,
            reason: reason.trim(),
            version: loan.version!,
            ...(hasDelivery && {
              businessDate,
              tradeDocumentId: documentId,
              place: place.trim() || undefined,
              lines: [
                ...equipmentRows.map((r) => ({
                  tradeLineId: tradeLineOf(r.key, r.productId),
                  locationId: r.location.id!,
                  quantity: r.equipmentIds.length,
                  equipmentIds: r.equipmentIds,
                })),
                ...chosenQuantity.map((l) => ({
                  tradeLineId: tradeLineOf(l.id!, l.product?.id),
                  locationId: quantityOf(l).site!.id!,
                  quantity: Number(quantityOf(l).quantity),
                })),
              ],
            }),
          },
        }),
      ),
    onSuccess: async () => {
      idempotency.renew();
      await afterLoanMethodChange(queryClient, loan.id!, hasDelivery);
      notify({ message: `${loanTitle(loan)} 정산 방식을 바꿨습니다` });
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
      aria-label="정산 방식 바꾸기"
      onSubmit={(e) => {
        e.preventDefault();
        setChecked(true);
        if (invalid) onInvalid(undefined, e);
        else change.mutate({ names: rowLabels, delivered: hasDelivery });
      }}
    >
      {change.isError && (
        <WorkError
          error={change.error}
          fieldLabel={sentLineLabel(change.variables?.names, FIELD_LABELS)}
          // 방식만 바꾸면 처리 묶음이 없다. 임시 설치분을 납품으로 바꿨으면 그 납품이 처리 이력에 남는다.
          check={change.variables?.delivered ? undefined : loanCheck(loan.id!)}
        />
      )}
      <Typography>
        지금 정산 방식: <b>{settlementLabel(current)}</b>. 정산하기 전에만 바꿀 수 있고, 사유는 변경
        이력에 남습니다.
      </Typography>
      <FormControl required error={checked && !!methodError}>
        <FormLabel id="new-method">새 정산 방식</FormLabel>
        <RadioGroup
          aria-labelledby="new-method"
          value={method}
          onChange={(e) => setMethod(e.target.value as SettlementMethod)}
        >
          {choices.map((m) => (
            <FormControlLabel
              key={m.value}
              value={m.value}
              control={
                <Radio
                  slotProps={{ input: { "aria-invalid": (checked && !!methodError) || undefined } }}
                />
              }
              label={`${m.label} — ${m.help}`}
            />
          ))}
        </RadioGroup>
        {checked && methodError && <FormHelperText>{methodError}</FormHelperText>}
      </FormControl>
      {loan.direction === "IN" && method === "RETURN_ORIGINAL" && (
        <Alert severity="info">
          원물 반환은 납품할 수 없습니다. 이 대차를 차입 직납했거나 받은 장비가 이미 나갔으면 바꿀
          수 없습니다.
        </Alert>
      )}
      {loan.direction === "IN" && current === "IN_KIND" && (
        <Typography variant="body2" color="text.secondary">
          이 대차에 차입 상환 배정이 있으면 배정을 먼저 풀어야 합니다.
        </Typography>
      )}
      <TextField
        label="사유"
        required
        multiline
        minRows={2}
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        error={checked && !!reasonError}
        helperText={checked ? reasonError : undefined}
      />
      {delivering && (
        <InstalledSection
          installed={installed}
          equipmentRows={equipmentRows}
          quantityLines={quantityLines}
          hasDelivery={hasDelivery}
          projectId={loan.project?.id ?? installed.data?.items?.[0]?.project?.id}
          businessDate={businessDate}
          onBusinessDate={setBusinessDate}
          picked={picked}
          onPick={setPicked}
          dateError={checked ? dateError : undefined}
          documentError={checked ? documentError : undefined}
          place={place}
          onPlace={setPlace}
          tradeLinesOf={documentId ? tradeLinesOf : undefined}
          tradeLineOf={tradeLineOf}
          onTradeLine={(key, id) => setTradeLineIds((prev) => ({ ...prev, [key]: id }))}
          quantityOf={quantityOf}
          onQuantity={(line, value) =>
            setQuantities((prev) => ({ ...prev, [line.id!]: { ...quantityOf(line), ...value } }))
          }
          rowError={(row) => (checked ? rowError(row) : undefined)}
          quantityError={(line) => (checked ? quantityError(line) : undefined)}
        />
      )}
      <Actions
        pending={change.isPending}
        label="정산 방식 바꾸기"
        loanId={loan.id!}
        save={{
          error: change.error,
          // 연 때의 version을 보내므로 이 화면에서 다시 보내면 또 막힌다. 대차 상세가 새로 읽는다.
          onReload: () => {
            release();
            void navigate(`${LOANS_PATH}/${loan.id}`);
          },
        }}
      />
    </Stack>
  );
}

function InstalledSection({
  installed,
  equipmentRows,
  quantityLines,
  hasDelivery,
  projectId,
  businessDate,
  onBusinessDate,
  picked,
  onPick,
  dateError,
  documentError,
  place,
  onPlace,
  tradeLinesOf,
  tradeLineOf,
  onTradeLine,
  quantityOf,
  onQuantity,
  rowError,
  quantityError,
}: {
  installed: ReturnType<typeof useEquipmentList>;
  equipmentRows: EquipmentRow[];
  quantityLines: LoanLine[];
  hasDelivery: boolean;
  projectId?: string;
  businessDate: string;
  onBusinessDate: (value: string) => void;
  picked: DocumentChoice | null;
  onPick: (value: DocumentChoice | null) => void;
  dateError?: string;
  documentError?: string;
  place: string;
  onPlace: (value: string) => void;
  tradeLinesOf?: (productId?: string) => TradeLine[];
  tradeLineOf: (key: string, productId?: string) => string;
  onTradeLine: (key: string, id: string) => void;
  quantityOf: (line: LoanLine) => QuantityValue;
  onQuantity: (line: LoanLine, value: Partial<QuantityValue>) => void;
  rowError: (row: EquipmentRow) => string | undefined;
  quantityError: (line: LoanLine) => string | undefined;
}) {
  return (
    <Stack spacing={2}>
      <Typography variant="h6" component="h2">
        임시 설치 → 납품
      </Typography>
      <Typography variant="body2" color="text.secondary">
        이 대차로 고객사 현장에 임시 설치된 것은 모두 그 자리에서 매출 납품으로 바뀝니다(납품 회차가
        생기고 매출 잔량이 줄며 장비는 납품 완료). 수량 제품은 임시 설치한 현장과 수량을 넣습니다.
      </Typography>
      <QueryNotice query={installed} />
      {installed.isPending ? (
        <Typography>임시 설치된 장비를 찾는 중…</Typography>
      ) : (
        installed.data &&
        !hasDelivery &&
        quantityLines.length === 0 && (
          <Typography>임시 설치된 장비가 없습니다. 방식만 바뀝니다.</Typography>
        )
      )}
      {hasDelivery && (
        <Stack direction="row" spacing={2} sx={{ flexWrap: "wrap", rowGap: 2 }}>
          <BusinessDateField
            label="납품일"
            required
            value={businessDate}
            onChange={onBusinessDate}
            error={!!dateError}
            helperText={dateError}
          />
          <SalesDocumentPicker
            projectId={projectId}
            value={picked}
            onChange={onPick}
            error={documentError}
          />
          <TextField label="납품 장소" value={place} onChange={(e) => onPlace(e.target.value)} />
        </Stack>
      )}
      {equipmentRows.map((row) => (
        <Paper
          key={row.key}
          variant="outlined"
          sx={{ p: 2 }}
          role="group"
          aria-label={`${row.productText} 임시 설치 장비`}
        >
          <Typography sx={{ mb: 1 }}>
            {row.productText} · {row.location.locationName} · {row.serials.join(", ")} (
            {row.equipmentIds.length}대)
          </Typography>
          {tradeLinesOf && (
            <TradeLineSelect
              id={row.key}
              options={tradeLinesOf(row.productId)}
              value={tradeLineOf(row.key, row.productId)}
              onChange={(id) => onTradeLine(row.key, id)}
              error={rowError(row)}
            />
          )}
        </Paper>
      ))}
      {quantityLines.map((line) => {
        const value = quantityOf(line);
        const error = quantityError(line);
        return (
          <Paper
            key={line.id}
            variant="outlined"
            sx={{ p: 2 }}
            role="group"
            aria-label={`${line.lineNo}번 품목`}
          >
            <Typography sx={{ mb: 1 }}>
              {line.lineNo}. {productLabel(line.product)} · 받은 수량{" "}
              {formatQuantityUnit(line.movedQuantity, line.product?.unit)}
            </Typography>
            <Stack
              direction="row"
              spacing={2}
              sx={{ flexWrap: "wrap", alignItems: "flex-start", rowGap: 2 }}
            >
              <LocationPicker
                label="고객사 현장"
                required={value.quantity.trim() !== ""}
                types={["CUSTOMER_SITE"]}
                value={value.site}
                onChange={(site) => onQuantity(line, { site })}
                error={!!error && !value.site}
              />
              <NumberField
                label="임시 설치 수량"
                unit={line.product?.unit}
                value={value.quantity}
                onChange={(e) => onQuantity(line, { quantity: e.target.value })}
                error={!!error}
                helperText={error ?? "임시 설치한 것이 없으면 비웁니다"}
              />
              {tradeLinesOf && value.quantity.trim() !== "" && (
                <TradeLineSelect
                  id={line.id!}
                  options={tradeLinesOf(line.product?.id)}
                  value={tradeLineOf(line.id!, line.product?.id)}
                  onChange={(id) => onTradeLine(line.id!, id)}
                  error={error}
                />
              )}
            </Stack>
          </Paper>
        );
      })}
    </Stack>
  );
}

function TradeLineSelect({
  id,
  options,
  value,
  onChange,
  error,
}: {
  id: string;
  options: TradeLine[];
  value: string;
  onChange: (id: string) => void;
  error?: string;
}) {
  return (
    <FormControl sx={{ minWidth: 220 }} required error={!!error && !value}>
      <InputLabel id={`trade-line-${id}`}>매출 품목</InputLabel>
      <Select
        labelId={`trade-line-${id}`}
        label="매출 품목"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        {options.map((t) => (
          <MenuItem key={t.id} value={t.id}>
            {t.lineNo}번 · 잔량 {formatQuantityUnit(t.remainingQuantity, t.product?.unit)}
          </MenuItem>
        ))}
      </Select>
      <FormHelperText>
        {options.length ? "같은 제품의 창고 경로 품목" : "문서에 같은 제품 품목이 없습니다"}
      </FormHelperText>
    </FormControl>
  );
}

const documentLabel = (d: DocumentChoice) =>
  `${d.documentNo ?? "(번호 없음)"} · ${d.documentDate ?? ""}`;

/** 확정 매출서를 문서번호로 찾는다(프로젝트가 있으면 그 프로젝트, 최근 20개). */
function SalesDocumentPicker({
  projectId,
  value,
  onChange,
  error,
}: {
  projectId?: string;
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
  const list = useTradeDocumentList({
    tradeType: ["SALES"],
    projectId,
    status: ["CONFIRMED"],
    // 고른 문서의 이름이 칸에 들어 있을 뿐이면 검색하지 않는다. 다시 열면 다른 문서도 보인다.
    documentNo: keyword && keyword !== (value ? documentLabel(value) : "") ? keyword : undefined,
    size: 20,
    sort: ["documentDate,desc"],
  });
  return (
    <Box>
      <Autocomplete<DocumentChoice>
        value={value}
        onChange={(_, next) => onChange(next)}
        inputValue={input}
        onInputChange={(_, next) => setInput(next)}
        options={list.data?.items ?? []}
        filterOptions={(options) => options}
        getOptionLabel={documentLabel}
        isOptionEqualToValue={(option, selected) => option.id === selected.id}
        {...pickerList(list, "확정 매출서가 없습니다")}
        sx={{ minWidth: 300 }}
        renderInput={(params) => (
          <TextField
            {...params}
            label="매출서"
            required
            error={!!error}
            helperText={error ?? (projectId ? "이 프로젝트의 확정 매출서" : undefined)}
          />
        )}
      />
    </Box>
  );
}

type InstalledEquipment = NonNullable<
  NonNullable<ReturnType<typeof useEquipmentList>["data"]>["items"]
>[number];

/** 임시 설치 장비를 제품·현장 위치로 묶는다. */
function groupEquipment(items: InstalledEquipment[]): EquipmentRow[] {
  const rows = new Map<string, EquipmentRow>();
  for (const e of items) {
    const key = `${e.product?.id}/${e.currentLocation?.id}`;
    const row = rows.get(key) ?? {
      key,
      productId: e.product?.id ?? "",
      productText: productLabel(e.product),
      location: e.currentLocation ?? {},
      equipmentIds: [],
      serials: [],
    };
    row.equipmentIds.push(e.id!);
    row.serials.push(e.serialNo ?? "");
    rows.set(key, row);
  }
  return [...rows.values()];
}

/** 서버 오류의 칸 이름. */
const FIELD_LABELS: Record<string, string> = {
  settlementMethod: "새 정산 방식",
  businessDate: "납품일",
  tradeDocumentId: "매출서",
  place: "납품 장소",
  lines: "임시 설치 장비",
};
