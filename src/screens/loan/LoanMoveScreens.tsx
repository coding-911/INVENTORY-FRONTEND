import {
  Alert,
  Box,
  Button,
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
import { useMutation, useQueries, useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { afterLoanMove, productKeys } from "../../api/invalidation";
import { onInvalid } from "../common/focus";
import { useLeaveGuard } from "../common/leave";
import { formatQuantity } from "../common/lists";
import { useNotice } from "../common/notice";
import { NumberField, quantityProblem } from "../common/numbers";
import { PageHeader } from "../common/PageHeader";
import { QueryState, useOpened } from "../common/QueryState";
import { quantityMissing, SerialListField, serialProblem, serialsOf } from "../common/serials";
import {
  BusinessDateField,
  preventEnterSubmit,
  SaveButton,
  sentLineLabel,
  SubmitButton,
  today,
  useIdempotencyKey,
  WorkError,
} from "../common/work";
import {
  EquipmentPicker,
  useSerialLookupBusy,
  type EquipmentOwner,
} from "../equipment/EquipmentPicker";
import type { Equipment } from "../equipment/equipment";
import { STOCK_CONDITIONS, TRANSACTIONS_PATH, type StockCondition } from "../inventory/inventory";
import { productLabel } from "../product/ProductPicker";
import { ProjectPicker, type ProjectChoice } from "../project/ProjectPicker";
import { LocationPicker } from "../warehouse/LocationPicker";
import type { Location } from "../warehouse/warehouses";
import { loanTitle, LOANS_PATH, movableQuantity, useLoan, type Loan, type LoanLine } from "./loans";

/** 넣은 값이 폼을 연 때와 다른지. 처음부터 채워진 값(오늘 날짜, 문서의 프로젝트)은 넣던 값으로 보지 않는다. */
export function useEdited(values: unknown): boolean {
  const now = JSON.stringify(values);
  const [opened] = useState(now);
  return now !== opened;
}

/** 품목마다 넣은 값 가운데 비어 있지 않은 것. 넣었다가 지운 품목은 뺀다. */
export function filledValues<T>(values: Record<string, T>, empty: T): [string, T][] {
  const blank = JSON.stringify(empty);
  return Object.entries(values).filter(([, value]) => JSON.stringify(value) !== blank);
}

/** 넣은 수량. 비었거나 잘못 넣었으면 undefined. */
export const enteredQuantity = (text: string) => (quantityProblem(text) ? undefined : Number(text));

export const dateProblem = (date: string, name = "처리 날짜를") =>
  date ? undefined : `${name} 넣어 주세요`;

/**
 * 대차 문서를 읽고, 품목 제품의 시리얼 관리 여부(제품 상세)를 함께 읽는다. 이 화면에서 처리할 수 없는 문서면 blocked가 준
 * 까닭을 보인다. 연 뒤에 처리할 수 없게 됐으면 까닭을 폼 위에 보이기만 한다. children은 언제나 새로 읽은 문서를 받는다.
 * 요청에는 대차 품목 id만 있어, 바뀐 남은 수량·정산 방식·제품이 보여야 화면과 다른 것을 처리하지 않는다. 연 뒤에 문서에서 빠진
 * 품목은 수량 0으로 준다. 넣던 값이 말없이 사라진 채 나머지만 나가지 않게 하기 위해서다.
 */
export function LoanMoveFrame({
  title,
  blocked,
  children,
}: {
  title: string;
  blocked?: (loan: Loan) => string | undefined;
  children: (loan: Loan, serialManaged: (productId?: string) => boolean) => ReactNode;
}) {
  const { id = "" } = useParams();
  const loan = useLoan(id);
  const ids = [...new Set((loan.data?.lines ?? []).map((l) => l.product?.id ?? ""))];
  const products = useQueries({
    queries: ids.map((pid) => ({
      queryKey: productKeys.detail(pid),
      queryFn: async () =>
        unwrap(await api.GET("/api/v1/product/{id}", { params: { path: { id: pid } } })),
    })),
  });
  const back = { to: `${LOANS_PATH}/${id}`, label: "대차 문서" };
  const reason = loan.data && blocked?.(loan.data);
  const serial = new Map(products.map((p) => [p.data?.id, p.data?.serialManaged === true]));
  const opened = useOpened(
    id,
    loan.data && !reason && products.every((p) => p.data !== undefined)
      ? { lines: loan.data.lines ?? [], serial }
      : undefined,
    !loan.isFetching,
  );
  const removed = (opened?.lines ?? [])
    .filter((line) => !loan.data?.lines?.some((l) => l.id === line.id))
    .map((line) => ({ ...line, quantity: 0 }));
  return (
    <QueryState
      query={loan}
      others={products}
      opened={!!opened}
      notFound="없는 대차 문서입니다."
      back={back}
    >
      {(data) => (
        <Box key={id} sx={{ maxWidth: 1200 }}>
          <PageHeader back={back} title={`${loanTitle(data)} ${title}`} />
          <Typography sx={{ mb: 2 }}>
            상대 업체 {data.partner?.partnerName}
            {data.project && ` · 프로젝트 ${data.project.projectCode} ${data.project.projectName}`}
          </Typography>
          {reason && (
            <Alert severity="info" sx={{ mb: 2 }}>
              {reason}
            </Alert>
          )}
          {opened &&
            children(
              {
                ...data,
                lines: [...(data.lines ?? []), ...removed].sort((a, b) => a.lineNo! - b.lineNo!),
              },
              (pid) => serial.get(pid) ?? opened.serial.get(pid) ?? false,
            )}
        </Box>
      )}
    </QueryState>
  );
}

/** 이동할 수 없는 문서의 안내. 서버도 같은 것을 막는다(LOAN_STATE_INVALID). */
function blocked(loan: Loan, kind: "receive" | "issue" | "tempInstall"): string | undefined {
  if (loan.deletedAt || loan.status !== "OPEN") return "진행 중인 문서만 처리할 수 있습니다.";
  if (kind === "issue") {
    if (loan.direction !== "OUT") return "대여 문서만 내보냅니다.";
    if (!loan.preCutover && loan.approval?.status !== "APPROVED") {
      return "승인된 대여만 내보낼 수 있습니다.";
    }
  } else if (loan.direction !== "IN") {
    return "차입 문서만 받거나 임시 설치합니다.";
  } else if (kind === "tempInstall" && loan.settlementMethod !== "RETURN_ORIGINAL") {
    return "원물 반환 방식의 차입만 임시 설치합니다. 다른 방식은 출고·직납으로 납품합니다.";
  }
  if (kind === "tempInstall" && !(loan.lines ?? []).some((l) => (l.movedQuantity ?? 0) > 0)) {
    return "아직 받은 품목이 없습니다. 먼저 받기로 창고에 넣고 옮깁니다.";
  }
  if (kind !== "tempInstall" && !(loan.lines ?? []).some((l) => movableQuantity(l) > 0)) {
    return "남은 수량이 있는 품목이 없습니다.";
  }
  return undefined;
}

/** 서버 오류의 칸 이름. 줄(lines[i])은 보낸 때의 품목 이름(mutate 인자)으로 바꾼다. */
const FIELD_LABELS: Record<string, string> = {
  locationId: "받는 위치",
  toLocationId: "대여처 위치",
  lines: "품목",
};

/** 대차 이동을 보낸다. action은 알림에 쓸 이름, edited면 넣던 값이 있어 떠나기 전에 묻는다. */
function useLoanMove(
  loan: Loan,
  action: string,
  edited: boolean,
  post: (key: string) => Promise<{ id?: string } | undefined>,
) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const notify = useNotice();
  const release = useLeaveGuard(edited);
  const idempotency = useIdempotencyKey();
  return useMutation<{ id?: string } | undefined, Error, string[]>({
    mutationFn: () => post(idempotency.key),
    onSuccess: async (transaction) => {
      idempotency.renew();
      await afterLoanMove(queryClient, loan.id!);
      notify({ message: `${loanTitle(loan)} ${action} 처리를 마쳤습니다` });
      release();
      void navigate(`${TRANSACTIONS_PATH}/${transaction?.id}`, { replace: true });
    },
    onError: idempotency.afterError,
  });
}

/**
 * 보내기·취소 버튼. 장비 시리얼을 찾는 중에는 보내지 않는다. version을 보내는 폼은 save를 주고, 다른 사람이 먼저 고쳤으면
 * 보내기 대신 최신 내용을 다시 본다.
 */
export function Actions({
  pending,
  label,
  loanId,
  save,
}: {
  pending: boolean;
  label: string;
  loanId: string;
  save?: { error: unknown; onReload: () => void };
}) {
  const busy = useSerialLookupBusy() || pending;
  return (
    <Stack direction="row" spacing={1}>
      {save ? (
        <SaveButton busy={busy} {...save}>
          {label}
        </SaveButton>
      ) : (
        <SubmitButton busy={busy}>{label}</SubmitButton>
      )}
      <Button component={Link} to={`${LOANS_PATH}/${loanId}`}>
        취소
      </Button>
    </Stack>
  );
}

// ───────────────────────────── 차입 받기 ─────────────────────────────

interface ReceiveLine {
  quantity: string;
  condition: Exclude<StockCondition, "IN_REPAIR">;
  serials: string;
}

const EMPTY_RECEIVE: ReceiveLine = { quantity: "", condition: "AVAILABLE", serials: "" };

/**
 * S-72-receive 차입 받기. 빌려 온 물건을 그 업체 소유로 자사 창고에 받는다. 원물 반환(③)은 상대 업체가 고객사로 바로
 * 보낸 경우 고객사 현장으로 받아 임시 설치로 남긴다(프로젝트 필수, 정상 상태, #71·INV-40). 품목마다 이번에 받은 수량을
 * 넣고(비우면 받지 않음) 남은 수량까지 받는다. 시리얼 제품은 수량만큼 시리얼(모르면 비워 미확인).
 */
export function LoanReceiveScreen() {
  return (
    <LoanMoveFrame title="받기" blocked={(loan) => blocked(loan, "receive")}>
      {(loan, serialManaged) => <ReceiveForm loan={loan} serialManaged={serialManaged} />}
    </LoanMoveFrame>
  );
}

function ReceiveForm({
  loan,
  serialManaged,
}: {
  loan: Loan;
  serialManaged: (productId?: string) => boolean;
}) {
  const site = loan.settlementMethod === "RETURN_ORIGINAL";
  const [businessDate, setBusinessDate] = useState(today());
  const [location, setLocation] = useState<Location | null>(null);
  const [project, setProject] = useState<ProjectChoice | null>(loan.project ?? null);
  const [note, setNote] = useState("");
  const [values, setValues] = useState<Record<string, ReceiveLine>>({});
  // 값을 넣던 품목은 그 사이 다 받았거나 문서에서 빠졌어도 남긴다.
  const lines = (loan.lines ?? []).filter((l) => movableQuantity(l) > 0 || values[l.id!]);
  const [checked, setChecked] = useState(false);
  const toSite = location?.locationType === "CUSTOMER_SITE";
  const valueOf = (line: LoanLine): ReceiveLine => values[line.id!] ?? EMPTY_RECEIVE;
  const update = (line: LoanLine, change: Partial<ReceiveLine>) =>
    setValues((prev) => ({
      ...prev,
      [line.id!]: { ...(prev[line.id!] ?? EMPTY_RECEIVE), ...change },
    }));

  const lineError = (line: LoanLine): string | undefined => {
    const v = valueOf(line);
    const serial = serialManaged(line.product?.id);
    if (v.quantity.trim() === "") return serial ? quantityMissing(v.serials) : undefined;
    const problem = quantityProblem(v.quantity, { serial });
    if (problem) return problem;
    return Number(v.quantity) > movableQuantity(line)
      ? `남은 수량(${formatQuantity(movableQuantity(line))})보다 많습니다`
      : undefined;
  };
  /** 시리얼 칸이 스스로 보이는 오류. 받는 품목이면 보내기도 막는다. */
  const serialError = (line: LoanLine): string | undefined => {
    const v = valueOf(line);
    if (v.quantity.trim() === "" || !serialManaged(line.product?.id)) return undefined;
    return serialProblem(serialsOf(v.serials), enteredQuantity(v.quantity));
  };
  const chosen = lines.filter((l) => valueOf(l).quantity.trim() !== "");
  const dateError = dateProblem(businessDate);
  const locationError = location ? undefined : "받는 위치를 골라 주세요";
  const projectError = toSite && !project ? "현장으로 받으면 프로젝트를 골라 주세요" : undefined;
  const linesError = chosen.length ? undefined : "받은 수량을 하나 이상 넣어 주세요";
  const invalid =
    dateError ??
    locationError ??
    projectError ??
    linesError ??
    lines.map((l) => lineError(l) ?? serialError(l)).find(Boolean);
  const sent = chosen.map((l) => `${l.lineNo}번 품목`);
  const edited = useEdited([
    businessDate,
    location,
    project?.id,
    note,
    filledValues(values, EMPTY_RECEIVE),
  ]);

  const receive = useLoanMove(loan, "받기", edited, async (key) =>
    unwrap(
      await api.POST("/api/v1/loan/{id}/receive", {
        params: { path: { id: loan.id! }, header: { "Idempotency-Key": key } },
        body: {
          businessDate,
          locationId: location!.id!,
          projectId: toSite ? project?.id : undefined,
          note: note.trim() || undefined,
          lines: chosen.map((line) => {
            const v = valueOf(line);
            const quantity = Number(v.quantity);
            const serials = serialsOf(v.serials);
            return {
              loanLineId: line.id!,
              stockCondition: toSite ? "AVAILABLE" : v.condition,
              quantity,
              serials: serialManaged(line.product?.id)
                ? Array.from({ length: quantity }, (_, i) => ({ serialNo: serials[i] }))
                : undefined,
            };
          }),
        },
      }),
    ),
  );

  return (
    <Stack
      component="form"
      onKeyDown={preventEnterSubmit}
      noValidate
      spacing={2}
      aria-label="차입 받기"
      onSubmit={(e) => {
        e.preventDefault();
        // 보낸 뒤에는 그것이 빠진 남은 수량으로 검사한 결과를 보이지 않는다.
        setChecked(!!invalid);
        if (invalid) onInvalid(undefined, e);
        else receive.mutate(sent);
      }}
    >
      {receive.isError && (
        <WorkError
          error={receive.error}
          fieldLabel={sentLineLabel(receive.variables, FIELD_LABELS)}
        />
      )}
      {checked && linesError && <Alert severity="error">{linesError}</Alert>}
      <Stack direction="row" spacing={2} sx={{ flexWrap: "wrap", rowGap: 2 }}>
        <BusinessDateField
          required
          value={businessDate}
          onChange={setBusinessDate}
          error={checked && !!dateError}
          helperText={checked ? dateError : undefined}
        />
        <LocationPicker
          label="받는 위치"
          required
          types={site ? ["INTERNAL", "CUSTOMER_SITE"] : ["INTERNAL"]}
          value={location}
          onChange={setLocation}
          error={checked && !!locationError}
          helperText={
            checked && locationError
              ? locationError
              : site
                ? "고객사로 바로 갔으면 고객사 현장을 고릅니다(임시 설치)"
                : "자사 창고 위치"
          }
        />
        {toSite && (
          <ProjectPicker
            required
            value={project}
            onChange={setProject}
            error={checked && !!projectError}
            helperText={checked && projectError ? projectError : "임시 설치한 프로젝트"}
          />
        )}
      </Stack>
      <Typography variant="body2" color="text.secondary">
        받은 품목만 수량을 넣습니다. 그 업체 소유로 들어오고, 대차 품목의 받은 수량이 오릅니다.
      </Typography>
      {lines.map((line) => {
        const v = valueOf(line);
        const error = checked ? lineError(line) : undefined;
        return (
          <Paper
            key={line.id}
            variant="outlined"
            sx={{ p: 2 }}
            role="group"
            aria-label={`${line.lineNo}번 품목`}
          >
            <Typography sx={{ mb: 1 }}>
              {line.lineNo}. {productLabel(line.product)} · 수량 {formatQuantity(line.quantity)} ·
              남은 <b>{formatQuantity(movableQuantity(line))}</b>
            </Typography>
            <Stack
              direction="row"
              spacing={2}
              sx={{ flexWrap: "wrap", alignItems: "flex-start", rowGap: 2 }}
            >
              <NumberField
                label="받은 수량"
                sx={{ width: 140 }}
                value={v.quantity}
                onChange={(e) => update(line, { quantity: e.target.value })}
                error={!!error}
                helperText={error}
              />
              {!toSite && (
                <FormControl sx={{ minWidth: 130 }}>
                  <InputLabel id={`condition-${line.id}`}>상태</InputLabel>
                  <Select
                    labelId={`condition-${line.id}`}
                    label="상태"
                    value={v.condition}
                    onChange={(e) =>
                      update(line, { condition: e.target.value as ReceiveLine["condition"] })
                    }
                  >
                    {STOCK_CONDITIONS.filter((c) => c.value !== "IN_REPAIR").map((c) => (
                      <MenuItem key={c.value} value={c.value}>
                        {c.label}
                      </MenuItem>
                    ))}
                  </Select>
                </FormControl>
              )}
              {serialManaged(line.product?.id) && (
                <SerialListField
                  value={v.serials}
                  onChange={(serials) => update(line, { serials })}
                  quantity={enteredQuantity(v.quantity)}
                />
              )}
            </Stack>
          </Paper>
        );
      })}
      <TextField
        label="메모"
        multiline
        minRows={2}
        value={note}
        onChange={(e) => setNote(e.target.value)}
      />
      <Actions pending={receive.isPending} label="받기" loanId={loan.id!} />
    </Stack>
  );
}

// ─────────────────────── 대여 출고·임시 설치 (창고에서 꺼냄) ───────────────────────

interface OutLine {
  key: string;
  label: string;
  productId: string;
  serial: boolean;
  /** 대여 출고는 남은 수량까지. 임시 설치는 서버가 재고로 검사한다. */
  max?: number;
  loanLineId?: string;
}

interface OutValue {
  from: Location | null;
  quantity: string;
  equipment: Equipment[];
}

const EMPTY_OUT: OutValue = { from: null, quantity: "", equipment: [] };

function useOutLines(all: OutLine[]) {
  const [values, setValues] = useState<Record<string, OutValue>>({});
  // 값을 넣던 품목은 그 사이 다 내보냈거나 문서에서 빠졌어도 남긴다.
  const lines = all.filter((l) => l.max !== 0 || values[l.key]);
  const valueOf = (line: OutLine) => values[line.key] ?? EMPTY_OUT;
  const update = (line: OutLine, change: Partial<OutValue>) =>
    setValues((prev) => ({ ...prev, [line.key]: { ...(prev[line.key] ?? EMPTY_OUT), ...change } }));
  const quantityOf = (line: OutLine) => {
    const v = valueOf(line);
    return line.serial ? v.equipment.length : v.quantity.trim() === "" ? 0 : Number(v.quantity);
  };
  const chosen = lines.filter((l) =>
    l.serial ? valueOf(l).equipment.length > 0 : valueOf(l).quantity.trim() !== "",
  );
  const errorOf = (line: OutLine): string | undefined => {
    if (!chosen.includes(line)) return undefined;
    const v = valueOf(line);
    if (!v.from) return "출발 위치를 골라 주세요";
    const problem = line.serial ? undefined : quantityProblem(v.quantity);
    if (problem) return problem;
    if (line.max != null && quantityOf(line) > line.max) {
      return `남은 수량(${formatQuantity(line.max)})보다 많습니다`;
    }
    return undefined;
  };
  const body = () =>
    chosen.map((line) => {
      const v = valueOf(line);
      return {
        fromLocationId: v.from!.id!,
        quantity: quantityOf(line),
        equipmentIds: line.serial ? v.equipment.map((e) => e.id!) : undefined,
      };
    });
  return { lines, valueOf, update, chosen, errorOf, body, filled: filledValues(values, EMPTY_OUT) };
}

function OutLineFields({
  line,
  value,
  chosen,
  error,
  hint,
  owner,
  loanLineIds,
  onChange,
}: {
  line: OutLine;
  value: OutValue;
  /** 이 품목을 보낸다. 그러면 출발 위치가 꼭 있어야 한다. */
  chosen: boolean;
  error?: string;
  hint: string;
  owner: EquipmentOwner;
  loanLineIds?: string[];
  onChange: (change: Partial<OutValue>) => void;
}) {
  return (
    <Paper variant="outlined" sx={{ p: 2 }} role="group" aria-label={line.label}>
      <Typography sx={{ mb: 1 }}>{line.label}</Typography>
      <Stack
        direction="row"
        spacing={2}
        sx={{ flexWrap: "wrap", alignItems: "flex-start", rowGap: 2 }}
      >
        <LocationPicker
          label="출발 위치"
          required={chosen}
          types={["INTERNAL"]}
          value={value.from}
          onChange={(next) => {
            if (next?.id !== value.from?.id) onChange({ from: next, equipment: [] });
          }}
          error={!!error && !value.from}
        />
        {line.serial ? (
          <Box>
            <EquipmentPicker
              label="장비"
              productId={line.productId}
              locationId={value.from?.id}
              stockCondition="AVAILABLE"
              owner={owner}
              loanLineIds={loanLineIds}
              value={value.equipment}
              onChange={(next) => onChange({ equipment: next })}
              error={!!error}
              helperText={error ?? hint}
            />
            <FormHelperText>{value.equipment.length}대</FormHelperText>
          </Box>
        ) : (
          <NumberField
            label="수량"
            sx={{ width: 120 }}
            value={value.quantity}
            onChange={(e) => onChange({ quantity: e.target.value })}
            error={!!error}
            helperText={error ?? hint}
          />
        )}
      </Stack>
    </Paper>
  );
}

/**
 * S-72-issue 대여 출고. 승인된 대여(기준일 전 대차는 승인 없음)의 품목을 자사 창고의 자사 소유 정상 재고에서 빌려 가는
 * 업체의 대여처 위치로 내보낸다(INV-41). 자사 소유는 그대로이고 장비는 "대여 중"이 된다. 품목마다 남은 수량까지, 비우면
 * 내보내지 않는다.
 */
export function LoanIssueScreen() {
  return (
    <LoanMoveFrame title="내보내기" blocked={(loan) => blocked(loan, "issue")}>
      {(loan, serialManaged) => <IssueForm loan={loan} serialManaged={serialManaged} />}
    </LoanMoveFrame>
  );
}

function IssueForm({
  loan,
  serialManaged,
}: {
  loan: Loan;
  serialManaged: (productId?: string) => boolean;
}) {
  const out = useOutLines(
    (loan.lines ?? []).map((l) => ({
      key: l.id!,
      label: `${l.lineNo}. ${productLabel(l.product)} · 수량 ${formatQuantity(l.quantity)} · 남은 ${formatQuantity(movableQuantity(l))}`,
      productId: l.product?.id ?? "",
      serial: serialManaged(l.product?.id),
      max: movableQuantity(l),
      loanLineId: l.id,
    })),
  );
  const [businessDate, setBusinessDate] = useState(today());
  const [to, setTo] = useState<Location | null>(null);
  const [note, setNote] = useState("");
  const [checked, setChecked] = useState(false);
  const dateError = dateProblem(businessDate);
  const toError = to ? undefined : "대여처 위치를 골라 주세요";
  const linesError = out.chosen.length ? undefined : "내보낼 품목을 하나 이상 넣어 주세요";
  const invalid = dateError ?? toError ?? linesError ?? out.lines.map(out.errorOf).find(Boolean);
  const sent = out.chosen.map((l) => l.label.split(" · ")[0] ?? l.label);

  const edited = useEdited([businessDate, to, note, out.filled]);

  const issue = useLoanMove(loan, "내보내기", edited, async (key) =>
    unwrap(
      await api.POST("/api/v1/loan/{id}/issue", {
        params: { path: { id: loan.id! }, header: { "Idempotency-Key": key } },
        body: {
          businessDate,
          toLocationId: to!.id!,
          note: note.trim() || undefined,
          lines: out.body().map((b, i) => ({ ...b, loanLineId: out.chosen[i]!.loanLineId! })),
        },
      }),
    ),
  );

  return (
    <Stack
      component="form"
      onKeyDown={preventEnterSubmit}
      noValidate
      spacing={2}
      aria-label="대여 출고"
      onSubmit={(e) => {
        e.preventDefault();
        setChecked(!!invalid);
        if (invalid) onInvalid(undefined, e);
        else issue.mutate(sent);
      }}
    >
      {issue.isError && (
        <WorkError error={issue.error} fieldLabel={sentLineLabel(issue.variables, FIELD_LABELS)} />
      )}
      {checked && linesError && <Alert severity="error">{linesError}</Alert>}
      <Stack direction="row" spacing={2} sx={{ flexWrap: "wrap", rowGap: 2 }}>
        <BusinessDateField
          required
          value={businessDate}
          onChange={setBusinessDate}
          error={checked && !!dateError}
          helperText={checked ? dateError : undefined}
        />
        <LocationPicker
          label="대여처 위치"
          required
          types={["LOAN_OUT"]}
          partnerId={loan.partner?.id}
          value={to}
          onChange={setTo}
          error={checked && !!toError}
          helperText={
            checked && toError
              ? toError
              : `${loan.partner?.partnerName ?? ""}의 대여처 위치(창고 관리에서 만듭니다)`
          }
        />
      </Stack>
      <Typography variant="body2" color="text.secondary">
        자사 창고의 정상 재고에서 내보냅니다. 자사 소유는 그대로이고 대차 품목의 내보낸 수량이
        오릅니다.
      </Typography>
      {out.lines.map((line) => (
        <OutLineFields
          key={line.key}
          line={line}
          value={out.valueOf(line)}
          chosen={out.chosen.includes(line)}
          error={checked ? out.errorOf(line) : undefined}
          hint="비우면 내보내지 않습니다"
          owner={{ ownerType: "OWN" }}
          onChange={(change) => out.update(line, change)}
        />
      ))}
      <TextField
        label="메모"
        multiline
        minRows={2}
        value={note}
        onChange={(e) => setNote(e.target.value)}
      />
      <Actions pending={issue.isPending} label="내보내기" loanId={loan.id!} />
    </Stack>
  );
}

/**
 * S-72-temp-install 빌려 온 장비 임시 설치. 원물 반환(③) 차입으로 받아 자사 창고에 있는 물건을 고객사 현장으로 옮겨
 * 임시 설치한다(INV-40). 그 업체 소유는 그대로이고 받은 수량도 바뀌지 않는다. 장비는 이 대차로 받은 것만 된다(서버가
 * 검사). 제품마다 하나씩, 비우면 옮기지 않는다.
 */
export function TempInstallScreen() {
  return (
    <LoanMoveFrame title="임시 설치" blocked={(loan) => blocked(loan, "tempInstall")}>
      {(loan, serialManaged) => <TempInstallForm loan={loan} serialManaged={serialManaged} />}
    </LoanMoveFrame>
  );
}

function TempInstallForm({
  loan,
  serialManaged,
}: {
  loan: Loan;
  serialManaged: (productId?: string) => boolean;
}) {
  // 연 뒤 품목에서 빠진 제품도 줄을 남긴다. 그 제품을 보내면 서버가 이 대차에 없는 제품이라고 알린다.
  const [openedLines] = useState(loan.lines ?? []);
  const products = new Map(
    [...openedLines, ...(loan.lines ?? [])].map((l) => [l.product?.id ?? "", l.product]),
  );
  const out = useOutLines(
    [...products].map(([productId, product]) => ({
      key: productId,
      label: productLabel(product),
      productId,
      serial: serialManaged(productId),
    })),
  );
  const [businessDate, setBusinessDate] = useState(today());
  const [project, setProject] = useState<ProjectChoice | null>(loan.project ?? null);
  const [site, setSite] = useState<Location | null>(null);
  const [note, setNote] = useState("");
  const [checked, setChecked] = useState(false);
  const dateError = dateProblem(businessDate);
  const projectError = project ? undefined : "프로젝트를 골라 주세요";
  const siteError = site ? undefined : "고객사 현장을 골라 주세요";
  const linesError = out.chosen.length ? undefined : "옮길 장비·수량을 하나 이상 넣어 주세요";
  const invalid =
    dateError ??
    projectError ??
    siteError ??
    linesError ??
    out.lines.map(out.errorOf).find(Boolean);
  const sent = out.chosen.map((l) => l.label);

  const edited = useEdited([businessDate, project?.id, site, note, out.filled]);

  const install = useLoanMove(loan, "임시 설치", edited, async (key) =>
    unwrap(
      await api.POST("/api/v1/loan/{id}/temp-install", {
        params: { path: { id: loan.id! }, header: { "Idempotency-Key": key } },
        body: {
          businessDate,
          projectId: project!.id!,
          siteLocationId: site!.id!,
          note: note.trim() || undefined,
          lines: out.body().map((b, i) => ({ ...b, productId: out.chosen[i]!.productId })),
        },
      }),
    ),
  );

  return (
    <Stack
      component="form"
      onKeyDown={preventEnterSubmit}
      noValidate
      spacing={2}
      aria-label="임시 설치"
      onSubmit={(e) => {
        e.preventDefault();
        setChecked(!!invalid);
        if (invalid) onInvalid(undefined, e);
        else install.mutate(sent);
      }}
    >
      {install.isError && (
        <WorkError
          error={install.error}
          fieldLabel={sentLineLabel(install.variables, FIELD_LABELS)}
        />
      )}
      {checked && linesError && <Alert severity="error">{linesError}</Alert>}
      <Stack direction="row" spacing={2} sx={{ flexWrap: "wrap", rowGap: 2 }}>
        <BusinessDateField
          required
          value={businessDate}
          onChange={setBusinessDate}
          error={checked && !!dateError}
          helperText={checked ? dateError : undefined}
        />
        <ProjectPicker
          required
          value={project}
          onChange={setProject}
          error={checked && !!projectError}
          helperText={checked ? projectError : undefined}
        />
        <LocationPicker
          label="고객사 현장"
          required
          types={["CUSTOMER_SITE"]}
          value={site}
          onChange={setSite}
          error={checked && !!siteError}
          helperText={checked ? siteError : undefined}
        />
      </Stack>
      <Typography variant="body2" color="text.secondary">
        이 대차로 받아 창고에 있는 것만 옮깁니다. 돌려줘야 하는 물건이라 납품이 아니라 임시 설치로
        남고, 받은 수량은 그대로입니다.
      </Typography>
      {out.lines.map((line) => (
        <OutLineFields
          key={line.key}
          line={line}
          value={out.valueOf(line)}
          chosen={out.chosen.includes(line)}
          error={checked ? out.errorOf(line) : undefined}
          hint="비우면 옮기지 않습니다"
          owner={{ ownerType: "THIRD_PARTY", ownerPartnerId: loan.partner?.id }}
          loanLineIds={(loan.lines ?? []).map((l) => l.id!)}
          onChange={(change) => out.update(line, change)}
        />
      ))}
      <TextField
        label="메모"
        multiline
        minRows={2}
        value={note}
        onChange={(e) => setNote(e.target.value)}
      />
      <Actions pending={install.isPending} label="임시 설치" loanId={loan.id!} />
    </Stack>
  );
}
