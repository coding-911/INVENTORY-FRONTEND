import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { useLocation, useNavigate, useNavigationType, type Location } from "react-router";
import { REVIEWS_PATH } from "../admin/reviews";
import { ALLOCATIONS_PATH } from "../allocation/allocations";
import { DELIVERIES_PATH } from "../delivery/deliveries";
import { EQUIPMENT_PATH } from "../equipment/equipment";
import { TRANSACTIONS_PATH } from "../inventory/inventory";
import { STOCK_COUNTS_PATH } from "../inventory/stockCounts";
import { LOANS_PATH } from "../loan/loans";
import { PARTNERS_PATH } from "../partner/partners";
import { BUNDLES_PATH } from "../product/bundles";
import { PRODUCTS_PATH } from "../product/products";
import { PROJECTS_PATH, TRADE_DOCUMENTS_PATH } from "../project/projects";
import { listTitle } from "./menu";

// 다닌 길: 화면마다 어디서 열었는지(보던 조건의 목록이나 다른 상세)와 최근 본 것. 화면 머리의 "← " 링크와 홈이 쓴다.

interface DetailType {
  kind: string;
  path: string;
  /** 제목만으로 무엇인지 안다("발주서 PO-1", "처리 취소 ST-1"). "← " 링크에 종류를 또 붙이지 않는다. */
  selfNamed?: boolean;
  /** 돌아갈 곳은 되지만 최근 본 것에는 남기지 않는다. 대기함처럼 지나가며 처리하는 것이라 다시 찾을 일이 적다. */
  passing?: boolean;
}

/** 다른 상세로 건너갔다가 돌아올 수 있는 상세 화면. */
const DETAILS: DetailType[] = [
  { kind: "프로젝트", path: PROJECTS_PATH },
  { kind: "거래 문서", path: TRADE_DOCUMENTS_PATH, selfNamed: true },
  { kind: "대차", path: LOANS_PATH, selfNamed: true },
  { kind: "장비", path: EQUIPMENT_PATH },
  { kind: "처리", path: TRANSACTIONS_PATH, selfNamed: true },
  { kind: "실사", path: STOCK_COUNTS_PATH, selfNamed: true },
  { kind: "제품", path: PRODUCTS_PATH },
  { kind: "거래처", path: PARTNERS_PATH },
  { kind: "승인·확인 요청", path: REVIEWS_PATH, passing: true },
  { kind: "배정", path: ALLOCATIONS_PATH, passing: true },
  { kind: "납품", path: DELIVERIES_PATH, passing: true },
  { kind: "구성 묶음", path: BUNDLES_PATH, passing: true },
];

const ID = /^[0-9a-f]{8}-[0-9a-f-]{27}$/i;

/** 그 주소가 상세 화면이거나 상세 안의 화면(수정·정정·받기·비교 등)이면 그 상세. */
function detailOf(pathname: string): { path: string; type: DetailType } | undefined {
  for (const type of DETAILS) {
    if (!pathname.startsWith(`${type.path}/`)) continue;
    const id = pathname.slice(type.path.length + 1).split("/")[0]!;
    if (ID.test(id)) return { path: `${type.path}/${id}`, type };
  }
  return undefined;
}

/** 상세 화면 자신의 주소면 그 종류. 목록·등록 화면과 상세 안의 화면은 undefined. */
function detailType(pathname: string): DetailType | undefined {
  const detail = detailOf(pathname);
  return detail?.path === pathname ? detail.type : undefined;
}

/** 만들기·처리 화면이 무엇을 다루는지 정하는 주소 값. */
const SUBJECTS = [
  "documentId",
  "salesDocumentId",
  "equipment",
  "purchase",
  "unplanned",
  "delivery",
  "source",
  "projectId",
  "loanDocumentId",
  "loanId",
];

/**
 * 다닌 길에서 화면 하나의 이름. 만들기·처리 화면은 주소 하나로 여러 대상을 다루어, 대상까지 넣는다. 아니면 장비 B의 수리 화면을 연
 * 뒤 브라우저 뒤로 장비 A의 수리 화면에 가서 취소하면 B로 간다.
 */
function screenOf({ pathname, search }: Pick<Location, "pathname" | "search">): string {
  if (pathname === "/" || detailOf(pathname) || listTitle(pathname)) return pathname;
  const params = new URLSearchParams(search);
  const subject = new URLSearchParams(SUBJECTS.flatMap((k) => params.getAll(k).map((v) => [k, v])));
  return subject.size > 0 ? `${pathname}?${subject}` : pathname;
}

/**
 * 화면(screenOf) → 그 화면을 연 주소. 상세나 상세에서 시작한 입력 화면에서 열었으면 그 상세, 아니면 검색 조건까지("/projects?status=ACTIVE").
 * 상세를 따라가면 언제나 끝이 있다(돌고 돌지 않는다).
 */
type Trail = Record<string, string>;

const EMPTY: Trail = {};

/** "← "·"취소" 링크의 state. 돌아가는 것이라 온 곳을 새로 적지 않는다. */
export const GOING_BACK = { goingBack: true };
/**
 * 보던 것과 상관없이 새로 시작하는 이동의 state: 메뉴·바로가기·어디서든 검색·알림, 그리고 다른 문서를 다시 고르는 것. 온 곳을
 * 잊어, 보던 상세로 돌아가지 않게 한다.
 */
export const FRESH_START = { freshStart: true };
const has = (state: unknown, key: string) => !!state && typeof state === "object" && key in state;

/** path를 거쳐 at까지 왔는지(at을 연 상세, 또 그 상세를 연 상세…). */
function cameThrough(trail: Trail, at: string, path: string): boolean {
  for (let next = trail[at]; next && detailType(next); next = trail[next]) {
    if (next === path) return true;
  }
  return false;
}

/**
 * 떠나는 화면이 속한 상세. 상세 안의 화면(수정·정정)은 그 상세, 상세에서 연 만들기·처리 화면은 그것을 연 상세다. 끝난 입력
 * 화면으로 돌아가지 않고, 하던 일의 상세로 돌아가게 한다.
 */
function sourceOf(trail: Trail, from: Location): string | undefined {
  const detail = detailOf(from.pathname);
  if (detail) return detail.path;
  if (from.pathname === "/" || listTitle(from.pathname)) return undefined;
  const origin = trail[screenOf(from)];
  return origin && detailType(origin) ? origin : undefined;
}

/** 화면을 옮길 때마다 다닌 길을 고쳐 적는다. */
function nextTrail(trail: Trail, from: Location, to: Location, isPop: boolean): Trail {
  if (isPop || has(to.state, "goingBack")) return trail;
  const same = from.pathname === to.pathname;
  if (has(to.state, "freshStart") && !(same && detailType(to.pathname))) {
    return Object.fromEntries(Object.entries(trail).filter(([screen]) => screen !== screenOf(to)));
  }
  if (same) return trail;
  const source = sourceOf(trail, from);
  // 그 상세의 수정·처리 화면이나, 그 상세에서 연 만들기 화면에서 돌아온 것은 새로 온 것이 아니다.
  if (source === to.pathname) return trail;
  // A에서 연 B에서 다시 A를 누르면 돌아간 것으로 본다. 아니면 "← A"와 "← B"가 서로를 가리킨다.
  if (source && cameThrough(trail, source, to.pathname)) return trail;
  return { ...trail, [screenOf(to)]: source ?? `${from.pathname}${from.search}` };
}

/** 사람마다 따로 둔다. 같은 탭에서 다음 사람이 로그인해도 앞사람의 검색 조건이 나오지 않는다. */
const trailKey = (userId: string) => `trail.${userId}`;

/** 새로고침해도 남게 탭(sessionStorage)에 둔다. 읽지 못하면 처음부터. */
function readTrail(userId: string): Trail {
  try {
    const value: unknown = JSON.parse(sessionStorage.getItem(trailKey(userId)) ?? "{}");
    return Object.fromEntries(
      Object.entries(value ?? {}).filter(
        (entry): entry is [string, string] => typeof entry[1] === "string",
      ),
    );
  } catch {
    return EMPTY;
  }
}

export interface Recent {
  path: string;
  kind: string;
  title: string;
}

const RECENT_COUNT = 10;
const recentKey = (userId: string) => `recent.${userId}`;

/** 최근 본 상세(새것부터). 사람마다 이 브라우저에 저장한다. */
export function readRecent(userId: string): Recent[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(recentKey(userId)) ?? "[]");
    if (!Array.isArray(value)) return [];
    return value.filter(
      (v): v is Recent =>
        !!v &&
        typeof v === "object" &&
        typeof (v as Recent).path === "string" &&
        typeof (v as Recent).kind === "string" &&
        typeof (v as Recent).title === "string",
    );
  } catch {
    return [];
  }
}

function writeRecent(userId: string, recent: Recent[]) {
  try {
    localStorage.setItem(recentKey(userId), JSON.stringify(recent.slice(0, RECENT_COUNT)));
  } catch {
    // 저장하지 못해도 화면은 그대로 쓴다.
  }
}

function saveRecent(userId: string, path: string, title: string) {
  const type = detailType(path);
  if (!userId || !type || type.passing || !title) return;
  const rest = readRecent(userId).filter((r) => r.path !== path);
  writeRecent(userId, [{ path, kind: type.kind, title }, ...rest]);
}

interface TrailContextValue {
  trail: Trail;
  userId: string;
  /** 돌아갈 곳이 승인·확인 대기함일 때 그 이름을 정한다(reviewsTitle). */
  canApprove: boolean;
}

const TrailContext = createContext<TrailContextValue>({
  trail: EMPTY,
  userId: "",
  canApprove: false,
});

/**
 * 화면 틀(AppLayout)에 하나. 화면을 옮길 때마다 다닌 길을 적는다. 화면 머리는 화면 틀 밖(내 정보를 읽지 않는 곳)에서도
 * 그리므로 권한은 여기서 받아 넘긴다.
 */
export function TrailProvider({
  userId,
  canApprove = false,
  children,
}: {
  userId: string;
  canApprove?: boolean;
  children: ReactNode;
}) {
  const location = useLocation();
  const isPop = useNavigationType() === "POP";
  const start = () => ({ userId, location, trail: readTrail(userId) });
  const [state, setState] = useState(start);
  // 새 화면의 머리가 그려질 때 이미 바뀌어 있어야 해서 effect가 아니라 그리는 중에 고친다.
  if (state.userId !== userId) {
    // 다른 탭에서 다른 사람으로 로그인하면 화면 틀은 그대로인 채 사람만 바뀐다.
    setState(start());
  } else if (state.location.key !== location.key) {
    setState({
      userId,
      location,
      trail: nextTrail(state.trail, state.location, location, isPop),
    });
  }
  useEffect(() => {
    try {
      sessionStorage.setItem(trailKey(userId), JSON.stringify(state.trail));
    } catch {
      // 저장하지 못해도 새로고침 전까지는 쓴다.
    }
  }, [state.trail, userId]);
  const value = useMemo(
    () => ({ trail: state.trail, userId, canApprove }),
    [state.trail, userId, canApprove],
  );
  return <TrailContext value={value}>{children}</TrailContext>;
}

export interface Back {
  to: string;
  label: string;
}

/** 이 화면을 연 상세나 목록. 홈·바로가기·검색·알림·처리 화면에서 열었으면 없다. */
function useOrigin(): Back | undefined {
  const { trail, userId, canApprove } = useContext(TrailContext);
  const origin = trail[screenOf(useLocation())];
  if (!origin) return undefined;
  const type = detailType(origin);
  if (type) {
    const title = readRecent(userId).find((r) => r.path === origin)?.title;
    return {
      to: origin,
      label: !title ? type.kind : type.selfNamed ? title : `${type.kind} ${title}`,
    };
  }
  const label = listTitle(origin.split("?")[0]!, canApprove);
  return label ? { to: origin, label } : undefined;
}

/**
 * 화면 머리의 "← " 링크가 갈 곳. 상세는 그것을 연 상세나 목록(보던 조건 그대로)으로 간다. 홈·바로가기·검색·알림에서 열었으면 back의
 * 조건 없는 목록이다(전에 보던 조건에는 이 대상이 없을 수 있다).
 */
export function useBack(back: Back | undefined): Back | undefined {
  const origin = useOrigin();
  const inDetail = !!detailType(useLocation().pathname);
  if (!back) return undefined;
  if (origin?.to.split("?")[0] === back.to) return { to: origin.to, label: back.label };
  return (inDetail && origin) || back;
}

/** 처리 화면의 "취소"가 갈 곳: 이 화면을 연 상세나 목록, 없으면 fallback. 링크에 state={GOING_BACK}을 함께 준다. */
export function useCancelTo(fallback: string): string {
  return useOrigin()?.to ?? fallback;
}

/** 상세에서 그 대상을 지운 뒤 떠난다. 최근 본 것에서 빼고, 머리의 "← " 링크와 같은 곳(없으면 list)으로 간다. */
export function useLeaveDeleted(list: string): () => void {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const forget = useForgetRecent();
  const to = useBack({ to: list, label: "" })?.to ?? list;
  return () => {
    forget(pathname);
    void navigate(to, { replace: true, state: GOING_BACK });
  };
}

/** 지운 것을 최근 본 것에서 뺀다. */
export function useForgetRecent(): (path: string) => void {
  const { userId } = useContext(TrailContext);
  return useCallback(
    (path) => {
      const recent = readRecent(userId);
      const rest = recent.filter((r) => r.path !== path);
      if (rest.length < recent.length) writeRecent(userId, rest);
    },
    [userId],
  );
}

/**
 * 상세 화면을 열면 최근 본 것에 남긴다. 제목을 읽기 전이면 남기지 않는다. 돌아갈 곳(back)이 없는 머리는 상세가 아니라 그
 * 자리에 뜬 오류 화면이라 남기지 않는다.
 */
export function useRecentVisit(title: ReactNode, back: Back | undefined) {
  const { userId } = useContext(TrailContext);
  const { pathname } = useLocation();
  const inDetail = !!back;
  const save = useCallback(
    (text: string) => saveRecent(userId, pathname, text),
    [userId, pathname],
  );
  useEffect(() => {
    if (inDetail && typeof title === "string") save(title.trim());
  }, [title, inDetail, save]);
}
