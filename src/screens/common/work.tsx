import { Alert, Button, CircularProgress, Link, TextField, type ButtonProps } from "@mui/material";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { ApiError, errorMessage } from "../../api/errors";
import { useCan } from "../../auth/can";
import { TRANSACTIONS_PATH } from "../inventory/inventory";
import { showFailure } from "./focus";
import { unplacedErrors } from "./forms";

// 업무 동작 화면이 같이 쓰는 것: 중복 요청 키(API 명세서 1.5), 업무 날짜(컨벤션 5절), 줄별 서버 오류.

/** 키를 붙여 보냈는데 응답을 받지 못한 오류. 같은 내용을 같은 키로 다시 보내면 두 번 처리되지 않는다. */
const lostWithKey = new WeakSet<object>();

/**
 * 처리됐는지 알 수 없는 오류: 응답을 받지 못했거나(연결 끊김), 서버 앞단(Nginx)이 오류 코드 없이 5xx를 줬다
 * (처리가 오래 걸려 시간 초과, 배포 중 재시작). 백엔드는 그 사이 처리를 마쳤을 수 있다. 백엔드가 스스로 낸
 * 오류는 언제나 code가 있다.
 */
function isLost(error: unknown): boolean {
  if (!(error instanceof ApiError)) return true;
  return error.status >= 500 && !error.code;
}
/** REQUEST_KEY_REUSED 오류 → 그 폼의 키를 새로 만드는 함수. 사용자가 반영되지 않은 것을 확인한 뒤 누른다. */
const renewAfterCheck = new WeakMap<object, () => void>();

/**
 * 서버가 키를 보기 전에 낼 수 있는 오류(로그인·권한·본문 형식). 같은 키로 앞서 보낸 요청의 결과를 알려 주지
 * 않는다. 코드 없는 4xx(서버 앞단)도 같다.
 */
const BEFORE_KEY = new Set([
  "VALIDATION_FAILED",
  "UNAUTHENTICATED",
  "PASSWORD_CHANGE_REQUIRED",
  "FORBIDDEN",
]);

/**
 * 중복 요청 키. 폼을 열 때 하나 만들고 성공하면 바꾼다. 업무 오류(4xx)도 서버가 그 응답을 키에 저장하므로
 * 바꾼다. 그래야 고친 내용을 보낼 때 REQUEST_KEY_REUSED가 나지 않는다 (API 명세서 1.5). 키를 그대로 두는
 * 경우: 처리됐는지 알 수 없음(isLost, 같은 내용으로 다시 보내면 서버가 처음 응답을 돌려줌), 서버 오류(5xx,
 * 서버가 키를 지워 같은 키로 다시 보낼 수 있음), 처리 중(409), REQUEST_KEY_REUSED(앞서 보낸 처리가 반영됐을 수
 * 있어 사용자가 확인하고 WorkError의 버튼으로 바꿈). 앞 요청의 결과를 모르는 동안은 서버가 키를 보기 전에 낸
 * 오류(BEFORE_KEY)에도 그대로 둔다. 바꾸면 처음 내용으로 되돌려 보낸 것이 두 번째 처리가 된다.
 */
export function useIdempotencyKey() {
  const [key, setKey] = useState(() => crypto.randomUUID());
  /** 지금 키로 보낸 요청 중 결과를 모르는 것이 있다. */
  const unsure = useRef(false);
  const renew = () => {
    unsure.current = false;
    setKey(crypto.randomUUID());
  };
  return {
    key,
    renew,
    afterError: (error: unknown) => {
      if (!(error instanceof ApiError) || isLost(error)) {
        unsure.current = true;
        if (typeof error === "object" && error !== null) lostWithKey.add(error);
        return;
      }
      if (error.code === "REQUEST_KEY_REUSED") {
        renewAfterCheck.set(error, renew);
        return;
      }
      if (error.status >= 500 || error.code === "REQUEST_IN_PROGRESS") {
        unsure.current = true;
        return;
      }
      if (unsure.current && (!error.code || BEFORE_KEY.has(error.code))) return;
      renew();
    },
  };
}

/** 응답을 잃었을 때 반영됐는지 확인할 곳. label은 안내 글과 새 탭 링크 이름에 쓴다. */
export interface CheckPlace {
  label: string;
  to: string;
}

/** 재고 처리는 처리 묶음이 남아 처리 이력에서 확인한다. */
const HISTORY: CheckPlace = { label: "처리 이력", to: TRANSACTIONS_PATH };

/** 안내 글의 "…에서 확인해 주세요" 자리. 처리 이력에는 처리한 화면(대상)도 함께 든다. */
function whereOf(check: CheckPlace | null): string {
  if (!check) return "대상 화면";
  return check === HISTORY ? "처리 이력이나 대상 화면" : check.label;
}

const lostWithKeyText = (where: string) =>
  `응답을 받지 못해 처리됐는지 알 수 없습니다. ${where}에서 반영됐는지 먼저 확인해 주세요. 반영되지 않았으면 내용을 고치지 말고 같은 버튼을 다시 누르세요. 같은 요청은 두 번 처리되지 않습니다`;
// errors.ts의 REQUEST_KEY_REUSED 문구에 확인할 곳(처리 이력·대상 상세)을 화면마다 넣는다.
const keyReusedText = (where: string) =>
  `앞서 보낸 처리가 이미 반영됐을 수 있습니다. ${where}에서 먼저 확인해 주세요`;
const LOST = "응답을 받지 못해 처리됐는지 알 수 없습니다. 다시 보내기 전에 결과를 확인해 주세요";

/**
 * 처리 폼의 onKeyDown. 한 줄 입력 칸에서 Enter를 눌러 폼이 바로 보내지는 것(브라우저 기본)을 막는다.
 * 시리얼을 치거나 바코드 스캐너가 끝에 Enter를 보내도 앞 줄만 처리되지 않게 한다. 여러 줄 칸·버튼의 Enter와
 * 고르기 목록에서 Enter로 고르는 것은 그대로다(컨벤션 "업무 버튼").
 */
export function preventEnterSubmit(event: KeyboardEvent<HTMLElement>) {
  if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
  if (event.target instanceof HTMLInputElement) event.preventDefault();
}

const SEOUL_DATE = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" });

/** 요청 날짜의 하한(API 명세서 1.7, 서버 MIN_DATE). 날짜 입력의 min. */
export const MIN_DATE = "2000-01-01";

/** 오늘(서울) "YYYY-MM-DD". */
export function today(): string {
  return SEOUL_DATE.format(new Date());
}

/** date에서 days만큼 앞선 날 "YYYY-MM-DD". */
export function daysBefore(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}

const DAY_LIMIT = 7;

/**
 * 업무 날짜 선택기. 미래 날짜는 막고, 오늘부터 7일 전까지만 고르게 한다. RECORD_CORRECT가 있거나
 * STOCK_ADJUST 동작(noDayLimit)이면 앞쪽 제한이 없다. notBefore를 주면 그날보다 앞은 고를 수 없다(장비의 마지막
 * 처리일 등). 마감된 달은 서버가 막는다(PERIOD_CLOSED).
 *
 * 7일 제한이 있으면 도움말로 늘 알리고, 범위 밖 날짜를 직접 치면 보내기 전에 바로 그 칸에 오류를 보인다(RL11). 제한은
 * 권한에 따라 달라 화면마다의 고정 스키마로는 검사할 수 없어 이 칸이 맡는다. 보내면 서버도 막는다(BUSINESS_DATE_TOO_OLD).
 */
export function BusinessDateField({
  label = "처리 날짜",
  value,
  onChange,
  noDayLimit = false,
  notBefore,
  required,
  error,
  helperText,
}: {
  label?: string;
  value: string;
  onChange: (value: string) => void;
  noDayLimit?: boolean;
  notBefore?: string;
  required?: boolean;
  error?: boolean;
  helperText?: string;
}) {
  const canCorrect = useCan("RECORD_CORRECT");
  const max = today();
  const limit = noDayLimit || canCorrect ? undefined : daysBefore(max, DAY_LIMIT);
  const lower = notBefore && (!limit || notBefore > limit) ? notBefore : limit;
  const min = lower && lower > MIN_DATE ? lower : MIN_DATE;
  const rangeError = !value
    ? undefined
    : value > max
      ? "오늘 뒤 날짜는 넣을 수 없습니다"
      : lower && value < lower
        ? lower === limit
          ? `${DAY_LIMIT}일 전(${limit})보다 지난 날짜는 기록 정정 권한자가 넣습니다`
          : `${lower}보다 앞 날짜는 넣을 수 없습니다`
        : undefined;
  const hint = limit
    ? `${DAY_LIMIT}일 전까지. 더 지난 날짜는 기록 정정 권한자가 넣습니다`
    : undefined;
  return (
    <TextField
      type="date"
      label={label}
      required={required}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      error={error || !!rangeError}
      helperText={(error && helperText) || rangeError || helperText || hint}
      sx={{ width: 200 }}
      slotProps={{ inputLabel: { shrink: true }, htmlInput: { min, max } }}
    />
  );
}

/** lines[2].quantity → "3번 줄"처럼 사람이 읽는 줄 번호. */
function lineLabel(field: string): string {
  const match = /^lines\[(\d+)]/.exec(field);
  return match ? `${Number(match[1]) + 1}번 줄` : (FIELD_NAMES[field] ?? "입력 칸");
}

/** 여러 요청이 함께 쓰는 칸의 이름. 화면에서 달리 부르는 칸은 sentLineLabel의 fields로 준다. */
const FIELD_NAMES: Record<string, string> = {
  assigneeId: "담당자",
  baseDate: "기준일",
  businessDate: "처리 날짜",
  deliveredDate: "납품일",
  documentDate: "문서 일자",
  documentNo: "문서번호",
  dueDate: "기한",
  equipmentId: "장비",
  fromLocationId: "보내는 위치",
  loanDocumentId: "대차 문서",
  locationId: "위치",
  note: "메모",
  partnerId: "거래처",
  productId: "제품",
  projectId: "프로젝트",
  quantity: "수량",
  reason: "사유",
  reasonCode: "사유 구분",
  referenceNo: "거래명세서 번호",
  reviewerId: "승인자",
  serialNo: "시리얼",
  serials: "시리얼",
  siteLocationId: "고객사 현장",
  toLocationId: "받는 위치",
  tradeDocumentId: "거래 문서",
};

/**
 * WorkError의 fieldLabel. 보낸 줄(lines[i])을 화면의 품목 이름으로 바꾼다. 채운 줄만 보내는 폼은 줄 번호가 화면의 줄과
 * 달라 이것을 쓴다. sent는 보낸 때의 이름들이다(mutate 인자로 넘겨 둔다). 오류 뒤 폼을 고쳐도 다른 품목을 가리키지 않게
 * 한다. 줄이 아닌 칸의 이름은 fields로 더한다.
 */
export function sentLineLabel(
  sent: (string | undefined)[] = [],
  fields: Record<string, string> = {},
) {
  return (field: string): string => {
    const match = /^lines\[(\d+)]/.exec(field);
    return (match ? sent[Number(match[1])] : fields[field]) || lineLabel(field);
  };
}

/**
 * 처리 폼의 보내기 버튼. busy(보내는 중, 시리얼을 찾는 중)이면 눌러도 보내지 않지만 포커스는 남는다. disabled로 막으면 Tab이
 * 건너뛰어 옆의 취소로 가고, 누른 뒤에는 포커스가 버튼을 떠나 같은 버튼을 다시 누를 수 없다.
 */
export function SubmitButton({
  busy,
  page,
  onClick,
  ...props
}: ButtonProps & {
  busy: boolean;
  /** 처리 화면 맨 아래에 홀로 두는 버튼. 대화상자의 버튼보다 크다. */
  page?: boolean;
}) {
  return (
    <Button
      type="submit"
      variant="contained"
      sx={page ? { minWidth: 120, height: 40, fontSize: "0.9375rem" } : undefined}
      {...props}
      // 응답이 늦으면 회색만으로는 눌렸는지 모른다. 이름은 그대로 둔다(같은 버튼을 찾을 수 있게).
      startIcon={
        busy ? <CircularProgress size={14} color="inherit" aria-hidden /> : props.startIcon
      }
      aria-busy={busy || undefined}
      aria-disabled={busy || undefined}
      className={busy ? "Mui-disabled" : undefined}
      onClick={busy ? (e) => e.preventDefault() : onClick}
    />
  );
}

/** 다른 사람이 먼저 고쳐 저장이 막혔다. 같은 내용을 다시 보내도 되지 않는다. */
export function isVersionConflict(error: unknown): boolean {
  return error instanceof ApiError && error.code === "VERSION_CONFLICT";
}

/**
 * 고치는 폼의 저장 버튼 (컨벤션 "대화상자"). 다른 사람이 먼저 고쳤으면(error) 같은 자리에 "최신 내용 다시 보기"를 둔다.
 * 알림에는 같은 버튼을 또 두지 않는다.
 */
export function SaveButton({
  error,
  onReload,
  ...props
}: ButtonProps & { busy: boolean; page?: boolean; error: unknown; onReload: () => void }) {
  if (isVersionConflict(error)) {
    return (
      <Button variant="contained" onClick={onReload} disabled={props.busy}>
        최신 내용 다시 보기
      </Button>
    );
  }
  return <SubmitButton {...props} />;
}

/**
 * 업무 동작이 실패했을 때의 안내. 서버가 칸별 오류를 주면 줄 번호와 함께 나열한다. 보낸 줄이 화면의 줄과
 * 다르거나(실사처럼 고친 줄만 보냄) 화면에서 달리 부르는 칸이 있으면 fieldLabel로 이름을 준다(sentLineLabel). 폼이
 * 칸별 오류를 칸 옆에 보이면(setFieldErrors) 붙이지 못한 것만 나열한다. 화면이 스스로 다 보이면 listFields를 끈다.
 *
 * 처리됐는지 알 수 없으면 반영됐는지 확인할 곳(check)을 새 탭으로 여는 링크를 둔다. 중복 요청 키를 붙여 보내는 업무는 재고
 * 처리라 처리 이력이 기본이다. 처리 이력에 남지 않는 업무(배정·마감 등)는 확인할 곳을 주고, 링크로 열 곳이 없으면 null을
 * 준다. 키 없이 보내는 기준 정보 저장은 처리 이력에 남지 않아 링크를 두지 않는다.
 *
 * 나타나면 서버가 짚은 칸이나 이 알림이 보이게 스크롤한다.
 */
export function WorkError({
  error,
  fieldLabel = lineLabel,
  listFields = true,
  check = HISTORY,
}: {
  error: unknown;
  fieldLabel?: (field: string) => string;
  listFields?: boolean;
  check?: CheckPlace | null;
}) {
  const [renewedFor, setRenewedFor] = useState<unknown>(null);
  const alert = useRef<HTMLDivElement>(null);
  // 긴 폼의 아래에서 보내면 위쪽 오류가 화면 밖이라 아무 일도 없는 것처럼 보인다.
  useEffect(
    () => showFailure(alert.current, error instanceof ApiError && error.fieldErrors.length > 0),
    [error],
  );
  const fields =
    unplacedErrors(error) ?? (listFields && error instanceof ApiError ? error.fieldErrors : []);
  const lost = isLost(error);
  const renew =
    typeof error === "object" && error !== null ? renewAfterCheck.get(error) : undefined;
  if (renew && renewedFor === error) {
    return <Alert severity="info">이제 처리 버튼을 누르면 새 요청으로 보냅니다</Alert>;
  }
  const keyed =
    !!renew || (lost && typeof error === "object" && error !== null && lostWithKey.has(error));
  const message = renew
    ? keyReusedText(whereOf(check))
    : lost
      ? keyed
        ? lostWithKeyText(whereOf(check))
        : LOST
      : errorMessage(error);
  // 키 없이 보낸 저장은 처리 이력과 상관없다.
  const place = keyed || check !== HISTORY ? check : null;
  return (
    <Alert
      ref={alert}
      severity="error"
      sx={{ scrollMarginTop: 64 }}
      action={
        renew && (
          <Button
            color="inherit"
            size="small"
            onClick={() => {
              renew();
              setRenewedFor(error);
            }}
          >
            반영되지 않았음
          </Button>
        )
      }
    >
      {message}
      {(lost || renew) && place && (
        <>
          {" "}
          {/* 같은 탭에서 보러 가면 넣던 폼이 사라진다. */}
          <Link href={place.to} target="_blank" rel="noopener" color="inherit">
            {place.label} 새 탭으로 열기
          </Link>
        </>
      )}
      {fields.length > 0 && (
        <ul style={{ margin: 0, paddingLeft: 20 }}>
          {fields.map((f) => (
            <li key={`${f.field}-${f.code}`}>
              {fieldLabel(f.field)}: {f.message}
            </li>
          ))}
        </ul>
      )}
    </Alert>
  );
}
