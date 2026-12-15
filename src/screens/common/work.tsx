import { Alert, Button, TextField, type ButtonProps } from "@mui/material";
import { useRef, useState, type KeyboardEvent } from "react";
import { ApiError, errorMessage } from "../../api/errors";
import { useCan } from "../../auth/can";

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

const LOST_WITH_KEY =
  "응답을 받지 못해 처리됐는지 알 수 없습니다. 처리 이력이나 대상 화면에서 반영됐는지 먼저 확인해 주세요. 반영되지 않았으면 내용을 고치지 말고 같은 버튼을 다시 누르세요. 같은 요청은 두 번 처리되지 않습니다";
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
 * STOCK_ADJUST 동작(noDayLimit)이면 앞쪽 제한이 없다. 마감된 달은 서버가 막는다(PERIOD_CLOSED).
 */
export function BusinessDateField({
  label = "처리 날짜",
  value,
  onChange,
  noDayLimit = false,
  error,
  helperText,
}: {
  label?: string;
  value: string;
  onChange: (value: string) => void;
  noDayLimit?: boolean;
  error?: boolean;
  helperText?: string;
}) {
  const canCorrect = useCan("RECORD_CORRECT");
  const max = today();
  const min = noDayLimit || canCorrect ? undefined : daysBefore(max, DAY_LIMIT);
  return (
    <TextField
      type="date"
      label={label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      error={error}
      helperText={helperText}
      sx={{ width: 200 }}
      slotProps={{ inputLabel: { shrink: true }, htmlInput: { min, max } }}
    />
  );
}

/** lines[2].quantity → "3번 줄"처럼 사람이 읽는 줄 번호. */
function lineLabel(field: string): string {
  const match = /^lines\[(\d+)]/.exec(field);
  return match ? `${Number(match[1]) + 1}번 줄` : field;
}

/**
 * 처리 폼의 보내기 버튼. busy(보내는 중, 시리얼을 찾는 중)이면 눌러도 보내지 않지만 포커스는 남는다. disabled로 막으면 Tab이
 * 건너뛰어 옆의 취소로 가고, 누른 뒤에는 포커스가 버튼을 떠나 같은 버튼을 다시 누를 수 없다.
 */
export function SubmitButton({ busy, onClick, ...props }: ButtonProps & { busy: boolean }) {
  return (
    <Button
      type="submit"
      variant="contained"
      {...props}
      aria-disabled={busy || undefined}
      className={busy ? "Mui-disabled" : undefined}
      onClick={busy ? (e) => e.preventDefault() : onClick}
    />
  );
}

/**
 * 업무 동작이 실패했을 때의 안내. 서버가 칸별 오류를 주면 줄 번호와 함께 나열한다. 보낸 줄이 화면의 줄과
 * 다르거나(실사처럼 고친 줄만 보냄) 줄이 아닌 칸이 있으면 fieldLabel로 칸 이름을 준다. 폼이 칸별 오류를 칸
 * 옆에 보이면(setFieldErrors) listFields를 꺼 두 번 보이지 않게 한다.
 */
export function WorkError({
  error,
  fieldLabel = lineLabel,
  listFields = true,
}: {
  error: unknown;
  fieldLabel?: (field: string) => string;
  listFields?: boolean;
}) {
  const [renewedFor, setRenewedFor] = useState<unknown>(null);
  const fields = listFields && error instanceof ApiError ? error.fieldErrors : [];
  const lost = isLost(error);
  const renew =
    typeof error === "object" && error !== null ? renewAfterCheck.get(error) : undefined;
  if (renew && renewedFor === error) {
    return <Alert severity="info">새 요청으로 보낼 수 있습니다. 처리 버튼을 다시 누르세요</Alert>;
  }
  const message = lost
    ? typeof error === "object" && error !== null && lostWithKey.has(error)
      ? LOST_WITH_KEY
      : LOST
    : errorMessage(error);
  return (
    <Alert
      severity="error"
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
            반영 안 됨 · 새로 보내기
          </Button>
        )
      }
    >
      {message}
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
