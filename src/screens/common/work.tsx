import { Alert, TextField } from "@mui/material";
import { useState } from "react";
import { ApiError, errorMessage } from "../../api/errors";
import { useCan } from "../../auth/can";

// 업무 동작 화면이 같이 쓰는 것: 중복 요청 키(API 명세서 1.5), 업무 날짜(컨벤션 5절), 줄별 서버 오류.

/**
 * 중복 요청 키. 폼을 열 때 하나 만들고, 응답을 받지 못해(네트워크) 다시 보낼 때나 처리 중(409)일 때는
 * 같은 키를 쓴다. 성공하면 바꾼다. 업무 오류(4xx)도 서버가 그 응답을 키에 저장하므로 바꾼다. 그래야
 * 고친 내용을 보낼 때 REQUEST_KEY_REUSED가 나지 않는다 (API 명세서 1.5).
 */
export function useIdempotencyKey() {
  const [key, setKey] = useState(() => crypto.randomUUID());
  const renew = () => setKey(crypto.randomUUID());
  return {
    key,
    renew,
    afterError: (error: unknown) => {
      if (error instanceof ApiError && error.code !== "REQUEST_IN_PROGRESS") renew();
    },
  };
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
 * 업무 동작이 실패했을 때의 안내. 서버가 칸별 오류를 주면 줄 번호와 함께 나열한다. 보낸 줄이 화면의 줄과
 * 다르거나(실사처럼 고친 줄만 보냄) 줄이 아닌 칸이 있으면 fieldLabel로 칸 이름을 준다.
 */
export function WorkError({
  error,
  fieldLabel = lineLabel,
}: {
  error: unknown;
  fieldLabel?: (field: string) => string;
}) {
  const fields = error instanceof ApiError ? error.fieldErrors : [];
  return (
    <Alert severity="error">
      {errorMessage(error)}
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
