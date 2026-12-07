import { useQuery } from "@tanstack/react-query";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { periodClosingKeys } from "../../api/invalidation";
import type { components } from "../../api/schema";

export type PeriodClosing = components["schemas"]["PeriodClosingResponse"];

/** S-82 월 마감. */
export const CLOSING_PATH = "/admin/closing";

export const periodStatusLabel = (status: string | undefined) =>
  status === "CLOSED" ? "마감" : "열림";

export const closingActionLabel = (action: string | undefined) =>
  action === "REOPEN" ? "해제" : "마감";

/** 기준일이 속한 달부터 이번 달까지(최근 달부터)의 마감 상태와 열린 정합성 점검 결과 수. */
export function usePeriodClosings(enabled = true) {
  return useQuery({
    queryKey: periodClosingKeys.all,
    queryFn: async () => unwrap(await api.GET("/api/v1/inventory/period-closing")),
    enabled,
  });
}

/** 업무 날짜(yyyy-MM-dd)의 달이 마감됐는지. 목록을 아직 못 읽었으면 false. */
export function isClosedMonth(periods: PeriodClosing[] | undefined, date: string | undefined) {
  const period = date?.slice(0, 7);
  return !!period && !!periods?.some((p) => p.period === period && p.status === "CLOSED");
}
