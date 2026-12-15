import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../api/client";
import { ApiError, unwrap } from "../../api/errors";
import { periodClosingKeys } from "../../api/invalidation";
import type { components } from "../../api/schema";
import { pageOf } from "../common/lists";

/** 달 하나의 마감 상태와 이력·끝나지 않은 실사(달 상세). */
export type PeriodClosing = components["schemas"]["PeriodClosingResponse"];
/** 달 목록의 한 줄. */
export type PeriodClosingSummary = components["schemas"]["PeriodClosingSummaryResponse"];

/** S-82 월 마감. */
export const CLOSING_PATH = "/admin/closing";
/** S-82-detail 달 하나의 마감. */
export const closingPath = (period: string) => `${CLOSING_PATH}/${period}`;

export const periodStatusLabel = (status: string | undefined) =>
  status === "CLOSED" ? "마감" : "열림";

export const closingActionLabel = (action: string | undefined) =>
  action === "REOPEN" ? "해제" : "마감";

/** 주소의 페이지 → API 쿼리. 달 목록은 최근 달부터로 정해져 있어 정렬이 없다. */
export function toClosingQuery(search: URLSearchParams) {
  return pageOf(search);
}

/** 기준일이 속한 달부터 이번 달까지(최근 달부터) 한 페이지와 열린 정합성 점검 결과 수. */
export function usePeriodClosingList(query: { page?: number; size?: number }) {
  return useQuery({
    queryKey: periodClosingKeys.list(query),
    queryFn: async () =>
      unwrap(await api.GET("/api/v1/inventory/period-closing", { params: { query } })),
    placeholderData: keepPreviousData,
  });
}

const periodClosingQuery = (period: string | undefined) => ({
  queryKey: periodClosingKeys.detail(period ?? ""),
  queryFn: async () =>
    unwrap(
      await api.GET("/api/v1/inventory/period-closing/{period}", {
        params: { path: { period: period! } },
      }),
    ),
});

/** 범위 밖 달(기준일이 속한 달부터 이번 달까지가 아님)은 404로 답한다. */
const isOutOfRange = (error: unknown) => error instanceof ApiError && error.status === 404;

/** 달 하나(yyyy-MM). 기준일이 속한 달부터 이번 달까지가 아니면 404. */
export function usePeriodClosing(period: string | undefined) {
  return useQuery({
    ...periodClosingQuery(period),
    enabled: !!period,
    // 범위 밖 달은 다시 물어도 같다.
    retry: (count, error) => !isOutOfRange(error) && count < 3,
  });
}

/**
 * 업무 날짜(yyyy-MM-dd)의 달이 마감됐는지. 그 달 하나만 읽는다. 범위 밖 달(404)은 마감되지 않은 것으로 본다.
 * isPending은 아직 모르는 동안 true다. 못 읽으면 error가 있고 refetch로 다시 읽는다. isFetching은 (다시) 읽는 중,
 * isPaused는 네트워크가 끊겨 읽기를 멈춘 것이다.
 *
 * recheck는 보내기 직전에 새로 읽어 마감됐는지 돌려준다. 못 읽으면 undefined이고 까닭은 error에 있다. 다시
 * 시도하거나 연결을 기다리지 않는다(기다리던 처리가 나중에 저절로 나가지 않게).
 */
export function useClosedMonth(date: string | undefined) {
  const queryClient = useQueryClient();
  const period = date?.slice(0, 7);
  const query = usePeriodClosing(period);
  const outOfRange = isOutOfRange(query.error);
  return {
    closed: query.data?.status === "CLOSED",
    isPending: !!period && query.isPending && !outOfRange,
    isFetching: query.isFetching,
    isPaused: query.isPaused,
    error: outOfRange ? null : query.error,
    refetch: query.refetch,
    recheck: async () => {
      if (!period) return false;
      try {
        const latest = await queryClient.query({
          ...periodClosingQuery(period),
          retry: false,
          networkMode: "always",
        });
        return latest.status === "CLOSED";
      } catch (error) {
        return isOutOfRange(error) ? false : undefined;
      }
    },
  };
}
