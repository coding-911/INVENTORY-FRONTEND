import { Alert, Button, Tooltip, Typography } from "@mui/material";
import { useEffect, useState, type ReactNode } from "react";
import { errorMessage } from "../../api/errors";
import { useClosedMonth, usePeriodClosing } from "../inventory/closing";
import { Tag } from "../common/Tag";
import { HINT_UNDERLINE } from "../common/HintLabel";

/**
 * 금액의 귀속일(yyyy-MM-dd)이 든 달이 마감됐는지 (단가·초기 단가·대여료·부대비용 대화상자). 귀속일이 없으면(마지막 처리일·
 * 정산일 기준인데 아직 없음) 묻지 않는다. checking은 (다시) 읽는 중이거나 연결을 기다리는 동안, unknown은 못 읽은 것이다.
 * 둘 다 마감 여부를 모르는 것이라 그동안 저장하지 않는다. recheck는 보내기 직전에 새로 읽는다(`useClosedMonth`).
 */
export function useAttributionMonth(date: string | undefined) {
  const month = useClosedMonth(date || undefined);
  const checking = month.isPending || month.isFetching || month.isPaused;
  return {
    ...month,
    period: date ? date.slice(0, 7) : undefined,
    checking,
    unknown: !checking && !!month.error,
  };
}

export type AttributionMonth = ReturnType<typeof useAttributionMonth>;

/**
 * 넣은 금액의 원래 귀속월. 화면을 띄워 둔 사이 그 달이 마감되면 고치기·비우기·삭제·다른 달로 옮기기를 서버가 거절하므로
 * (INV-85) 대화상자가 열 때와 보내기 직전에 읽어 미리 막는다. date는 귀속일(yyyy-MM-dd)이나 귀속월(yyyy-MM)이고, 아직
 * 없으면(처리 전) 묻지 않는다. blocked는 막는 까닭, stillOpen은 보내기 직전에 새로 읽어 열려 있을 때만 true다.
 */
export function useOriginMonth(date: string | undefined) {
  const month = useAttributionMonth(date);
  return {
    ...month,
    blocked: month.closed && month.period ? closedMonthMessage(month.period, "edit") : undefined,
    stillOpen: async () => (await month.recheck()) === false,
  };
}

export type OriginMonth = ReturnType<typeof useOriginMonth>;

/**
 * 마감된 달이라 저장할 수 없는 까닭. 서버 규칙(INV-85)과 같다: 넣은 금액은 다른 달로 옮길 때 새 달이 마감됐으면 안 되고, 지금
 * 달이 마감됐으면 고칠 수도 없다. 처음 넣는 부대비용·대여료는 마감된 달로 넣을 수 없다.
 */
export function closedMonthMessage(period: string, change: "new" | "move" | "edit"): string {
  if (change === "edit") {
    return `${period}이 마감돼 고칠 수 없습니다. 고치려면 월 마감 담당에게 해제를 요청하세요`;
  }
  return `${period}은 마감돼 이 달로 ${change === "new" ? "넣을" : "옮길"} 수 없습니다`;
}

/** 귀속 기준 칸 아래 늘 보이는 줄. 귀속일이 아직 없으면 정해질 때의 달로 들어간다. */
export function attributionHelp(month: AttributionMonth): string {
  if (!month.period) return "귀속월 아직 없음. 날짜가 정해지면 그 달로 들어갑니다";
  return `귀속월 ${month.period}${month.closed ? " (마감)" : ""}. 그 달이 마감되면 바꿀 수 없습니다`;
}

/**
 * 귀속 기준 고르기 칸의 항목: "문서 일자 · 2026-10-05 (2026-10 마감)". 그 달 하나를 읽어 마감이면 붙인다(못 읽거나 범위 밖
 * 달이면 날짜만). 직접 고름은 날짜를 따로 넣으므로 이름만 쓴다.
 */
export function BasisLabel({ label, date }: { label: string; date: string | undefined }) {
  const period = date?.slice(0, 7);
  const closing = usePeriodClosing(period);
  const closed = closing.data?.status === "CLOSED";
  return (
    <>
      {label} · {date ?? "아직 없음"}
      {closed && ` (${period} 마감)`}
    </>
  );
}

/** 귀속 기준 항목들. MANUAL(직접 고름)은 이름만, 나머지는 그 기준의 날짜와 마감 여부를 함께 보인다. */
export function basisLabelOf(
  basis: { value: string; label: string },
  dates: Partial<Record<string, string>>,
): ReactNode {
  return basis.value === "MANUAL" ? (
    basis.label
  ) : (
    <BasisLabel label={basis.label} date={dates[basis.value]} />
  );
}

const NOTICE_DELAY_MS = 500;

/** 잠깐 뒤에 보인다. 금방 끝나는 조회에서 안내가 깜박이지 않게 한다. */
function Delayed({ children }: { children: ReactNode }) {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setShown(true), NOTICE_DELAY_MS);
    return () => clearTimeout(timer);
  }, []);
  return shown ? children : null;
}

/** 귀속월 마감 여부를 아직 모를 때의 안내: 연결을 기다림, 확인하는 중(잠깐 뒤), 못 읽음과 다시 확인. */
export function MonthCheckNotice({ month }: { month: AttributionMonth }) {
  return (
    <>
      {month.isPaused ? (
        <Alert severity="warning">
          네트워크가 끊겨 귀속월({month.period})이 마감됐는지 확인하지 못하고 있습니다. 연결되면
          다시 확인합니다.
        </Alert>
      ) : (
        month.checking && (
          <Delayed>
            <Typography variant="body2" color="text.secondary" role="status">
              귀속월({month.period})이 마감됐는지 확인하는 중입니다.
            </Typography>
          </Delayed>
        )
      )}
      {month.unknown && (
        <Alert
          severity="error"
          action={
            <Button
              color="inherit"
              size="small"
              sx={{ whiteSpace: "nowrap" }}
              onClick={() => void month.refetch()}
            >
              다시 확인
            </Button>
          }
        >
          귀속월({month.period})이 마감됐는지 확인하지 못해 저장할 수 없습니다.{" "}
          {errorMessage(month.error)}
        </Alert>
      )}
    </>
  );
}

/**
 * 원래 귀속월이 마감돼 바꿀 수 없다는 안내. 고른 달(chosen)이 원래 달이면 귀속 기준 칸 아래에 같은 까닭이 보이므로
 * 겹쳐 보이지 않는다.
 */
export function OriginMonthNotice({ origin, chosen }: { origin: OriginMonth; chosen?: string }) {
  if (!origin.period || origin.period === chosen) return null;
  return (
    <>
      {origin.blocked && <Alert severity="error">{origin.blocked}</Alert>}
      <MonthCheckNotice month={origin} />
    </>
  );
}

/**
 * 귀속월이 마감돼 고칠 수 없는 금액 줄의 동작 자리(CO12). 버튼을 숨기기만 하면 왜 없는지 모르므로 "잠김"과 까닭·고칠 길을
 * 보인다. 키보드로도 까닭을 읽게 포커스를 받는다.
 */
export function LockedChip({ period }: { period: string | undefined }) {
  return (
    <Tooltip describeChild title={closedMonthMessage(period ?? "", "edit")}>
      <Tag label="잠김" tabIndex={0} sx={HINT_UNDERLINE} />
    </Tooltip>
  );
}
