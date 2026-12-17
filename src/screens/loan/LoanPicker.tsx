import {
  Autocomplete,
  FormControl,
  FormHelperText,
  InputLabel,
  MenuItem,
  Select,
  Stack,
  TextField,
} from "@mui/material";
import { useEffect, useState } from "react";
import { pickerList } from "../common/picker";
import { formatQuantity } from "../common/lists";
import { productLabel } from "../product/ProductPicker";
import {
  loanTitle,
  movableQuantity,
  settlementLabel,
  useLoan,
  useLoanList,
  type Loan,
  type LoanDirection,
  type LoanStatus,
  type SettlementMethod,
} from "./loans";

const SEARCH_DELAY_MS = 300;

/** 고른 대차 문서. 배정 대상(차입 상환)과 대차 품목 고르기에 쓴다. */
export type LoanChoice = Pick<Loan, "id" | "loanNo" | "direction" | "partner" | "settlementMethod">;

const loanLabel = (loan: LoanChoice) =>
  `${loanTitle(loan)}${loan.partner?.partnerName ? ` · ${loan.partner.partnerName}` : ""} · ${settlementLabel(loan.settlementMethod)}`;

/**
 * 대차 문서 고르기 (공통 부품 "고르기"). 진행 중인(statuses) 문서를 대차 번호로 찾고 최근 것부터 20개 보여 준다. direction·productId로
 * 좁히고, methods에 없는 정산 방식의 문서는 보이되 고를 수 없다(왜 안 되는지 보이게).
 */
export function LoanPicker({
  label = "대차 문서",
  direction,
  productId,
  methods,
  statuses = ["OPEN"],
  value,
  onChange,
  disabled,
  required,
  error,
  helperText,
}: {
  label?: string;
  direction: LoanDirection;
  statuses?: LoanStatus[];
  productId?: string;
  methods?: SettlementMethod[];
  value: LoanChoice | null;
  onChange: (value: LoanChoice | null) => void;
  disabled?: boolean;
  required?: boolean;
  error?: boolean;
  helperText?: string;
}) {
  const [input, setInput] = useState("");
  // 검색어는 사람이 친 글자만. 고른 값의 이름("차입 LN-… · 업체 · 현물")은 대차 번호 검색어가 아니다.
  const [typed, setTyped] = useState("");
  const [keyword, setKeyword] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setKeyword(typed.trim()), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [typed]);
  const list = useLoanList({
    direction,
    productId,
    status: statuses,
    loanNo: keyword || undefined,
    page: 1,
    size: 20,
  });
  const allowed = (loan: LoanChoice) =>
    !methods || methods.includes(loan.settlementMethod as SettlementMethod);

  return (
    <Autocomplete<LoanChoice>
      value={value}
      onChange={(_, next) => onChange(next)}
      inputValue={input}
      onInputChange={(_, next, reason) => {
        setInput(next);
        setTyped(reason === "input" ? next : "");
      }}
      options={list.data?.items ?? []}
      filterOptions={(options) => options}
      getOptionLabel={loanLabel}
      getOptionDisabled={(loan) => !allowed(loan)}
      isOptionEqualToValue={(option, selected) => option.id === selected.id}
      {...pickerList(
        list,
        statuses.length === 1 && statuses[0] === "OPEN"
          ? "진행 중인 대차 문서가 없습니다"
          : "고를 대차 문서가 없습니다",
      )}
      disabled={disabled}
      sx={{ minWidth: 320 }}
      renderInput={(params) => (
        <TextField
          {...params}
          required={required}
          label={label}
          error={error}
          helperText={helperText}
        />
      )}
    />
  );
}

/** 고른 대차 품목. movable은 남은 수량(수량 − 받은·내보낸 수량). */
export interface LoanLineChoice {
  lineId: string;
  lineNo: number;
  loanId: string;
  loanNo: string;
  partnerName: string;
  movable: number;
}

/**
 * 대차 품목 고르기 (S-61 차입 직납). 그 제품이 든 진행 중인 차입 문서를 고르고, 그 문서에서 남은 수량이 있는 그 제품 품목을
 * 고른다. 품목이 하나면 바로 고른다. 원물 반환(③)은 납품할 수 없어 고를 수 없다(INV-40).
 */
export function LoanLinePicker({
  productId,
  value,
  onChange,
  required,
  error,
  helperText,
}: {
  productId: string;
  value: LoanLineChoice | null;
  onChange: (value: LoanLineChoice | null) => void;
  required?: boolean;
  error?: boolean;
  helperText?: string;
}) {
  const [loan, setLoan] = useState<LoanChoice | null>(
    value ? { id: value.loanId, loanNo: value.loanNo, direction: "IN" } : null,
  );
  const detail = useLoan(loan?.id ?? "");
  const lines = (detail.data?.lines ?? []).filter(
    (line) => line.product?.id === productId && movableQuantity(line) > 0,
  );
  const only = lines.length === 1 ? lines[0] : undefined;
  const choiceOf = (lineId: string): LoanLineChoice | null => {
    const line = lines.find((l) => l.id === lineId);
    const doc = detail.data;
    if (!line || !doc) return null;
    return {
      lineId,
      lineNo: line.lineNo ?? 0,
      loanId: doc.id!,
      loanNo: doc.loanNo ?? "",
      partnerName: doc.partner?.partnerName ?? "",
      movable: movableQuantity(line),
    };
  };
  useEffect(() => {
    if (only && value?.lineId !== only.id) onChange(choiceOf(only.id!));
    // 품목이 하나뿐일 때 한 번 고른다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [only?.id]);

  return (
    <Stack direction="row" spacing={2} sx={{ flexWrap: "wrap", rowGap: 2 }}>
      <LoanPicker
        label="차입 문서"
        required={required}
        direction="IN"
        productId={productId}
        methods={["IN_KIND", "CONVERT"]}
        value={loan}
        onChange={(next) => {
          setLoan(next);
          // 같은 문서를 다시 고른 것이면 고른 품목을 그대로 둔다.
          if (next?.id !== loan?.id) onChange(null);
        }}
        error={error && !loan}
        helperText={!loan ? (helperText ?? "원물 반환 차입은 납품할 수 없습니다") : undefined}
      />
      {loan && (
        <FormControl sx={{ minWidth: 200 }} required={required} error={error}>
          <InputLabel id={`loan-line-${productId}`}>대차 품목</InputLabel>
          <Select
            labelId={`loan-line-${productId}`}
            label="대차 품목"
            value={value?.lineId ?? ""}
            onChange={(e) => onChange(choiceOf(e.target.value))}
          >
            {lines.map((line) => (
              <MenuItem key={line.id} value={line.id}>
                {line.lineNo}. {productLabel(line.product)} · 남은{" "}
                {formatQuantity(movableQuantity(line))}
              </MenuItem>
            ))}
          </Select>
          <FormHelperText>
            {detail.isSuccess && lines.length === 0
              ? "이 문서에 남은 수량이 있는 같은 제품이 없습니다"
              : helperText}
          </FormHelperText>
        </FormControl>
      )}
    </Stack>
  );
}
