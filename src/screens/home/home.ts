import { useQuery } from "@tanstack/react-query";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { dashboardKeys, integrityKeys, periodClosingKeys } from "../../api/invalidation";
import type { components } from "../../api/schema";
import { useCan } from "../../auth/can";
import { INTEGRITY_PATH, type IntegrityQuery } from "../admin/integrity";
import { formatDateTime } from "../common/lists";
import { today } from "../common/work";
import { EXPIRING_PATH, NOTICE_DAYS, useWarrantyList } from "../equipment/warranties";
import { CLOSING_PATH } from "../inventory/closing";
import { LOANS_PATH, useLoanList } from "../loan/loans";

export type Home = components["schemas"]["HomeResponse"];
export type CategoryStock = components["schemas"]["CategoryStock"];

/** 홈 화면 집계: 진행 중 프로젝트 수와 품목군별 창고 재고 (#76·#96). 사용자마다 같다. */
export function useHome() {
  return useQuery({
    queryKey: dashboardKeys.home,
    queryFn: async () => unwrap(await api.GET("/api/v1/dashboard/home")),
    retry: false,
  });
}

/** 이만큼 넘게 기다린 일은 며칠 지났는지 빨갛게 보인다. */
const LATE_DAYS = 7;

/** 날짜나 시각부터 오늘(서울)까지의 날수가 7일을 넘으면 그 날수, 아니면 undefined. */
export function lateDays(since: string | undefined): number | undefined {
  if (!since) return undefined;
  const date = since.length > 10 ? formatDateTime(since).slice(0, 10) : since;
  const days = Math.round((Date.parse(today()) - Date.parse(date)) / 86_400_000);
  return days > LATE_DAYS ? days : undefined;
}

// 수만 보는 조회.
const COUNT_ONLY = { page: 1, size: 1 };
const OPEN_RESULTS: IntegrityQuery = { openOnly: true, ...COUNT_ONLY };
// 마감할 차례는 마감하지 않은 가장 앞 달이라 첫 쪽에 다 들어오게 받는다.
const MONTHS = { page: 1, size: 200 };

/** "주의"의 한 가지. count가 없으면 아직 모른다(읽는 중이거나 못 읽음). */
export interface Attention {
  label: string;
  count: number | undefined;
  /** 수 대신 보일 글(마감할 달). */
  detail?: string;
  to: string;
  query: { isError: boolean; error: unknown; data: unknown; refetch: () => unknown };
}

/** 기한이 지났거나 곧 문제가 되는 것. 대차·보증은 모두가 보고, 정합성·마감은 그 일을 하는 사람만 본다. */
export function useAttention(): Attention[] {
  const audits = useCan("AUDIT_VIEW");
  const closes = useCan("CLOSING");
  // 서버의 overdue는 진행 중인 대차 중 기한 다음 날부터다.
  const loans = useLoanList({ overdue: true, ...COUNT_ONLY });
  const warranties = useWarrantyList({ expiringWithinDays: NOTICE_DAYS, ...COUNT_ONLY });
  const integrity = useQuery({
    queryKey: integrityKeys.list(OPEN_RESULTS),
    queryFn: async () =>
      unwrap(await api.GET("/api/v1/admin/integrity-check", { params: { query: OPEN_RESULTS } })),
    enabled: audits,
  });
  const months = useQuery({
    queryKey: periodClosingKeys.list(MONTHS),
    queryFn: async () =>
      unwrap(await api.GET("/api/v1/inventory/period-closing", { params: { query: MONTHS } })),
    enabled: closes,
  });
  // closable은 끝난 달만 true다(PeriodClosingService.state). 끝나지 않은 이번 달은 재촉하지 않는다.
  const closable = months.data?.items?.filter((m) => m.closable);

  const all: Attention[] = [
    {
      label: "기한 지난 대차",
      count: loans.data?.totalCount,
      to: `${LOANS_PATH}?overdue=true`,
      query: loans,
    },
    {
      label: `${NOTICE_DAYS}일 안에 끝나는 보증`,
      count: warranties.data?.totalCount,
      to: EXPIRING_PATH,
      query: warranties,
    },
  ];
  if (audits) {
    all.push({
      label: "해결 안 된 정합성 문제",
      count: integrity.data?.totalCount,
      to: INTEGRITY_PATH,
      query: integrity,
    });
  }
  if (closes) {
    all.push({
      label: "마감할 차례인 달",
      count: closable?.length,
      detail: closable?.map((m) => m.period).join(", "),
      to: CLOSING_PATH,
      query: months,
    });
  }
  return all;
}

const firstStepsKey = (userId: string) => `home.firstSteps.${userId}`;

/** 지난번에 "처음 시작"이 보였는지. 읽는 동안 그 자리를 비워 둘지 정한다. */
export function readFirstStepsShown(userId: string): boolean {
  try {
    return localStorage.getItem(firstStepsKey(userId)) !== null;
  } catch {
    return false;
  }
}

export function saveFirstStepsShown(userId: string, shown: boolean) {
  try {
    if (shown) localStorage.setItem(firstStepsKey(userId), "shown");
    else localStorage.removeItem(firstStepsKey(userId));
  } catch {
    // 저장하지 못하면 다음에 자리를 비워 두지 않을 뿐이다.
  }
}

const overviewKey = (userId: string) => `home.overview.${userId}`;

/** "현황"을 펼쳐 두었는지. 접거나 편 적이 없으면 undefined. */
export function readOverviewOpen(userId: string): boolean | undefined {
  try {
    const value = localStorage.getItem(overviewKey(userId));
    return value === null ? undefined : value === "open";
  } catch {
    return undefined;
  }
}

export function saveOverviewOpen(userId: string, open: boolean) {
  try {
    localStorage.setItem(overviewKey(userId), open ? "open" : "closed");
  } catch {
    // 저장하지 못해도 이번에는 접고 편다.
  }
}
