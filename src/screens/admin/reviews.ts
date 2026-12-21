import {
  hashKey,
  keepPreviousData,
  notifyManager,
  useInfiniteQuery,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useCallback, useSyncExternalStore } from "react";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { notificationKeys, reviewKeys } from "../../api/invalidation";
import type { components, operations } from "../../api/schema";
import { useCan } from "../../auth/can";
import { allocationPath } from "../allocation/allocations";
import { booleanOf, pageOf } from "../common/lists";
import { EQUIPMENT_PATH } from "../equipment/equipment";
import { EXPIRING_PATH } from "../equipment/warranties";
import { TRANSACTIONS_PATH } from "../inventory/inventory";
import { LOANS_PATH } from "../loan/loans";
import { STOCK_COUNTS_PATH } from "../inventory/stockCounts";
import { PRODUCTS_PATH } from "../product/products";
import { TRADE_DOCUMENTS_PATH } from "../project/projects";
import type { Tone } from "../common/DetailList";
import { INTEGRITY_PATH } from "./integrity";

export type ReviewRequest = components["schemas"]["ReviewRequestResponse"];
export type ReviewQuery = NonNullable<operations["reviewList"]["parameters"]["query"]>;
export type ReviewStatus = NonNullable<ReviewRequest["status"]>;
export type ReviewKind = NonNullable<ReviewRequest["kind"]>;
export type Notification = components["schemas"]["NotificationResponse"];
/** 대상 상세(실사·처리·대차)에 붙는 그 대상의 최근 승인·확인 요청(요청 유형마다 하나). */
export type ReviewSummary = components["schemas"]["ReviewSummary"];
type TargetRef = components["schemas"]["TargetRef"];

/** S-90 승인·확인 대기함(상세는 /{id}). */
export const REVIEWS_PATH = "/admin/review";
/**
 * S-90의 이름. 메뉴 줄·화면 제목·돌아가기 링크가 같이 쓴다. APPROVE가 없으면 서버가 자기가 낸 요청만 주므로 "내 요청"이다
 * (대기함 안의 보기 "내 요청"과 같은 말).
 */
export const reviewsTitle = (canApprove: boolean) => (canApprove ? "승인·확인 대기함" : "내 요청");

/** 상태는 "~됨"으로 써서 구분(승인 요청)·버튼(승인)과 같은 말이 되지 않게 한다(CP8). */
const STATUS_LABELS: Record<ReviewStatus, string> = {
  PENDING: "대기",
  APPROVED: "승인됨",
  REJECTED: "반려됨",
  CONFIRMED: "확인됨",
};
export const REVIEW_STATUSES = Object.entries(STATUS_LABELS).map(([value, label]) => ({
  value: value as ReviewStatus,
  label,
}));
export const reviewStatusLabel = (v: string | undefined) =>
  STATUS_LABELS[v as ReviewStatus] ?? v ?? "";
const STATUS_TONES: Record<ReviewStatus, Tone> = {
  PENDING: "active",
  APPROVED: "positive",
  REJECTED: "negative",
  CONFIRMED: "positive",
};
export const reviewStatusTone = (v: string | undefined): Tone =>
  STATUS_TONES[v as ReviewStatus] ?? "neutral";

/**
 * 서버가 대상의 변화(삭제·고쳐 다시 요청·실사 취소·예외 처리로 다시 셈)로 닫는 요청과 그때 서버가 남기는 사유. 서버는 닫은
 * 요청도 REJECTED로 두고 닫게 한 사람을 결정한 사람으로 남겨, 사람이 반려한 것과 이 사유로만 가린다. 닫는 일이 없는 유형은
 * 없다.
 */
const CLOSED_REASONS: Partial<Record<string, RegExp>> = {
  LOAN_OUT: /^(?:대차 문서 삭제|대차 문서를 고쳐 다시 요청)$/,
  COUNT_DIFFERENCE: /^(?:실사 취소: |실사 중 예외 처리로 다시 셉니다$)/,
};

/** 사람이 반려한 것이 아니라 서버가 닫은 요청인지(요청 닫힘). 요청자가 스스로 반려한 것은 반려다. */
export function reviewClosed(r: Pick<ReviewSummary, "status" | "requestType" | "decisionReason">) {
  return (
    r.status === "REJECTED" && !!CLOSED_REASONS[r.requestType ?? ""]?.test(r.decisionReason ?? "")
  );
}

/** 요청 한 건의 상태 이름: 서버가 닫은 요청은 "요청 닫힘", 나머지는 상태 이름. */
export const reviewStateLabel = (r: Parameters<typeof reviewClosed>[0]) =>
  reviewClosed(r) ? "요청 닫힘" : reviewStatusLabel(r.status);
export const reviewStateTone = (r: Parameters<typeof reviewClosed>[0]): Tone =>
  reviewClosed(r) ? "neutral" : reviewStatusTone(r.status);

export const REVIEW_KINDS: { value: ReviewKind; label: string }[] = [
  { value: "APPROVAL", label: "승인 요청" },
  { value: "CONFIRM", label: "사후 확인" },
];
export const reviewKindLabel = (v: string | undefined) =>
  REVIEW_KINDS.find((k) => k.value === v)?.label ?? v ?? "";

/** 요청 유형 (테이블 정의서 review_requests). 아직 만들지 않은 기능의 유형도 이름을 둔다. */
const TYPE_LABELS: Record<string, string> = {
  DISPOSAL: "폐기",
  LOAN_OUT: "대여 출고",
  EQUIVALENT_SETTLEMENT: "동급 모델 정산",
  COUNT_DIFFERENCE: "실사 차이",
  UNPLANNED_RECEIPT: "발주 없이 입고",
  SERIAL_CHANGE: "시리얼 변경",
  LOAN_DUE_CHANGE: "대차 기한 변경",
};
export const REQUEST_TYPES = Object.entries(TYPE_LABELS).map(([value, label]) => ({
  value,
  label,
}));
export const requestTypeLabel = (v: string | undefined) => TYPE_LABELS[v ?? ""] ?? v ?? "";

/** 요청 한 줄: "폐기 · ST-… · 1개". 서버의 요약에 유형 이름이 또 있으면 그 말은 한 번만 쓴다(좁은 칸에서 뒤가 잘리지 않게). */
export function requestLine(r: ReviewRequest): string {
  const rest = (r.summary ?? "")
    .replace(/^(?:폐기|실사 차이|발주 (?:외|없이) 입고) · |^대여 (?=LN-)/, "")
    .replace(/^(LN-\S+) 동급 모델 정산:/, "$1");
  return `${requestTypeLabel(r.requestType)} · ${rest || "요청"}`;
}

/**
 * 알림을 눌렀을 때 갈 화면. 대상이 없는 점검 알림은 S-95(해결 안 된 결과)로, 여러 대를 알린 보증 만료 알림은
 * S-47의 만료 30일 안 목록으로 간다(한 대면 그 장비).
 */
export function notificationPath(n: Notification): string | undefined {
  if (n.notificationType === "INTEGRITY_ALERT") return INTEGRITY_PATH;
  if (n.notificationType === "WARRANTY_EXPIRING" && !n.target?.id) return EXPIRING_PATH;
  return targetPath(n.target);
}

/** 요청·알림·점검 결과 대상의 상세 화면 주소. 화면이 없는 대상은 undefined. */
export function targetPath(target: TargetRef | undefined): string | undefined {
  if (!target?.id) return undefined;
  if (target.type === "STOCK_TRANSACTION") return `${TRANSACTIONS_PATH}/${target.id}`;
  if (target.type === "EQUIPMENT") return `${EQUIPMENT_PATH}/${target.id}`;
  if (target.type === "REVIEW_REQUEST") return `${REVIEWS_PATH}/${target.id}`;
  if (target.type === "STOCK_COUNT") return `${STOCK_COUNTS_PATH}/${target.id}`;
  if (target.type === "PRODUCT") return `${PRODUCTS_PATH}/${target.id}`;
  if (target.type === "TRADE_DOCUMENT") return `${TRADE_DOCUMENTS_PATH}/${target.id}`;
  if (target.type === "LOAN_DOCUMENT") return `${LOANS_PATH}/${target.id}`;
  if (target.type === "ALLOCATION") return allocationPath(target.id);
  return undefined;
}

/** 주소의 검색 조건 → 대기함 쿼리. 상태를 고르지 않으면 대기만 본다(서버 기본값). */
export function toReviewQuery(search: URLSearchParams): ReviewQuery {
  const sort = search.get("sort");
  return {
    status: search.getAll("status").filter((s): s is ReviewStatus => s in STATUS_LABELS),
    kind: (search.get("kind") as ReviewKind | null) || undefined,
    requestType: search.get("requestType") || undefined,
    mine: booleanOf(search.get("mine")),
    assignedToMe: booleanOf(search.get("assignedToMe")),
    ...pageOf(search),
    sort: sort ? [sort] : undefined,
  };
}

/** 대기함 목록 한 쪽의 조회. 화면의 목록과 처리한 뒤 앞 쪽을 읽는 것이 같은 캐시를 쓴다. */
export function reviewListQuery(query: ReviewQuery) {
  return {
    queryKey: reviewKeys.list(query),
    queryFn: async () => unwrap(await api.GET("/api/v1/admin/review", { params: { query } })),
  };
}

export function useReviewList(query: ReviewQuery) {
  return useQuery({ ...reviewListQuery(query), placeholderData: keepPreviousData });
}

/**
 * 기다리는 요청(APPROVE가 없으면 내가 낸 것) 중 오래된 5건과 전체 수. 왼쪽 메뉴 승인·확인 옆 건수와 홈의 칸이 같은 조회를 함께 써서
 * 두 수가 늘 같다. 캐시 키가 목록 아래라 승인·반려·확인하면 다시 세고, 열어 둔 화면에서도 1분마다 다시 센다.
 */
export function usePendingReviews() {
  const query: ReviewQuery = {
    status: ["PENDING"],
    page: 1,
    size: 5,
    sort: ["requestedAt,asc"],
  };
  return useQuery({
    queryKey: reviewKeys.list(query),
    queryFn: async () => unwrap(await api.GET("/api/v1/admin/review", { params: { query } })),
    refetchInterval: NOTIFICATION_REFRESH_MS,
  });
}

/** 건수만 받는 조회(size=1의 totalCount). */
const COUNT_QUERIES = {
  approval: { status: ["PENDING"], kind: "APPROVAL", page: 1, size: 1 },
  confirm: { status: ["PENDING"], kind: "CONFIRM", page: 1, size: 1 },
  mine: { status: ["PENDING"], mine: true, page: 1, size: 1 },
} satisfies Record<string, ReviewQuery>;

function useReviewCount(query: ReviewQuery, enabled: boolean) {
  return useQuery({
    queryKey: reviewKeys.list(query),
    queryFn: async () => unwrap(await api.GET("/api/v1/admin/review", { params: { query } })),
    select: (page) => page.totalCount,
    enabled,
    refetchInterval: NOTIFICATION_REFRESH_MS,
  });
}

/**
 * 대기함 위 보기 전환의 건수: 기다리는 승인 요청·사후 확인과 내가 낸 대기 요청. `APPROVE`가 있을 때만 센다(없으면 내
 * 요청만 오므로 셋이 같은 수가 된다). 캐시 키가 목록 아래라 승인·반려·확인하면 다시 센다. 못 셌으면 undefined.
 */
export function useReviewCounts(): { approval?: number; confirm?: number; mine?: number } {
  const canApprove = useCan("APPROVE");
  const approval = useReviewCount(COUNT_QUERIES.approval, canApprove);
  const confirm = useReviewCount(COUNT_QUERIES.confirm, canApprove);
  const mine = useReviewCount(COUNT_QUERIES.mine, canApprove);
  return { approval: approval.data, confirm: confirm.data, mine: mine.data };
}

export function useReview(id: string) {
  return useQuery({
    queryKey: reviewKeys.detail(id),
    queryFn: async () =>
      unwrap(await api.GET("/api/v1/admin/review/{id}", { params: { path: { id } } })),
    retry: false,
  });
}

/**
 * 다른 부품(승인 요청 상세)이 읽어 둔 요청. 캐시만 보고 쿼리를 만들거나 읽어 오지 않는다(id가 없으면 늘 undefined). 읽어 둔
 * 것이 바뀌면 다시 그린다.
 */
export function useCachedReview(id: string | undefined): ReviewRequest | undefined {
  const queryClient = useQueryClient();
  // 그 요청의 캐시가 바뀔 때만, 다른 부품이 그리는 중이 아닐 때(batchCalls) 다시 그린다.
  const subscribe = useCallback(
    (onChange: () => void) => {
      if (!id) return () => {};
      const hash = hashKey(reviewKeys.detail(id));
      return queryClient.getQueryCache().subscribe(
        notifyManager.batchCalls((event) => {
          if (event.query.queryHash === hash) onChange();
        }),
      );
    },
    [queryClient, id],
  );
  return useSyncExternalStore(subscribe, () =>
    id ? queryClient.getQueryData<ReviewRequest>(reviewKeys.detail(id)) : undefined,
  );
}

/** 알림을 다시 불러오는 간격. 화면 안 알림만 있어(#98) 열어 둔 화면에서도 새 알림이 보이게 한다. */
const NOTIFICATION_REFRESH_MS = 60_000;
export const NOTIFICATION_PAGE_SIZE = 20;

/** 알림 목록 조건. unreadOnly면 읽지 않은 것만, excludeTypes의 종류는 목록과 읽지 않은 수 모두에서 뺀다(서버가 뺀다). */
export interface NotificationOptions {
  unreadOnly?: boolean;
  excludeTypes?: string[];
}

/** 받아 온 쪽들을 이은 알림 목록. 읽지 않은 수와 전체 수는 첫 쪽(가장 최근에 센 값)을 쓴다. */
export interface NotificationFeed {
  items: Notification[];
  unreadCount: number;
  totalCount: number;
}

/**
 * S-03 내 알림. 최근 20개부터 받고 `fetchNextPage`로 20개씩 더 받는다(`hasNextPage`). 열어 둔 화면에서도 1분마다
 * 받아 온 쪽을 모두 다시 받는다. 쪽을 받는 사이에 새 알림이 오면 앞 쪽의 알림이 뒤로 밀려 두 번 오므로 id로 한 번만 둔다.
 */
export function useNotifications({ unreadOnly, excludeTypes }: NotificationOptions = {}) {
  const query = {
    unreadOnly: unreadOnly || undefined,
    // 순서만 다른 조건이 다른 캐시가 되지 않게 정렬한다.
    excludeTypes: excludeTypes?.length ? [...excludeTypes].sort() : undefined,
    size: NOTIFICATION_PAGE_SIZE,
  };
  return useInfiniteQuery({
    queryKey: notificationKeys.list(query),
    queryFn: async ({ pageParam }) =>
      unwrap(
        await api.GET("/api/v1/admin/notification", {
          params: { query: { ...query, page: pageParam } },
        }),
      ),
    initialPageParam: 1,
    getNextPageParam: (last, pages) => {
      const loaded = pages.reduce((sum, p) => sum + (p.items?.length ?? 0), 0);
      return last.items?.length && loaded < (last.totalCount ?? 0) ? pages.length + 1 : undefined;
    },
    select: (data): NotificationFeed => {
      const seen = new Set<string>();
      const items = data.pages
        .flatMap((p) => p.items ?? [])
        .filter((n) => {
          if (!n.id) return true;
          if (seen.has(n.id)) return false;
          seen.add(n.id);
          return true;
        });
      const first = data.pages[0];
      return { items, unreadCount: first?.unreadCount ?? 0, totalCount: first?.totalCount ?? 0 };
    },
    // 조건을 바꾸는 동안 읽지 않은 수(배지)가 비지 않게 앞 조건의 값을 둔다. 목록은 isPlaceholderData로 가린다.
    placeholderData: keepPreviousData,
    refetchInterval: NOTIFICATION_REFRESH_MS,
  });
}
