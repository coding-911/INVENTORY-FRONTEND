import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { useLocation, useNavigationType, type Location } from "react-router";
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

// 다닌 길: 화면마다 어디서 열었는지(보던 조건의 목록이나 다른 상세)와 최근 본 것. 화면 머리의 "← " 링크와 홈이 쓴다.

interface DetailType {
  kind: string;
  path: string;
  /** 제목만으로 무엇인지 안다("발주서 PO-1"). "← " 링크에 종류를 또 붙이지 않는다. */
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
  { kind: "처리", path: TRANSACTIONS_PATH },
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

/**
 * 화면 주소 → 그 화면을 연 주소. 상세나 상세 안의 화면에서 열었으면 그 상세, 아니면 검색 조건까지("/projects?status=ACTIVE").
 * 상세를 따라가면 언제나 끝이 있다(돌고 돌지 않는다).
 */
type Trail = Record<string, string>;

const EMPTY: Trail = {};

/** "← " 링크의 state. 돌아가는 것이라 온 곳을 새로 적지 않는다. */
export const GOING_BACK = { goingBack: true };
const isGoingBack = (state: unknown) =>
  !!state && typeof state === "object" && "goingBack" in state;

/** path를 거쳐 at까지 왔는지(at을 연 상세, 또 그 상세를 연 상세…). */
function cameThrough(trail: Trail, at: string, path: string): boolean {
  for (let next = trail[at]; next && detailType(next); next = trail[next]) {
    if (next === path) return true;
  }
  return false;
}

/** 화면을 옮길 때마다 다닌 길을 고쳐 적는다. */
function nextTrail(trail: Trail, from: Location, to: Location, isPop: boolean): Trail {
  if (isPop || isGoingBack(to.state) || from.pathname === to.pathname) return trail;
  // 상세 안의 화면에서 연 것은 그 상세에서 연 것으로 본다(끝난 입력 화면으로 돌아가지 않게).
  const source = detailOf(from.pathname)?.path;
  // 그 상세의 수정·처리 화면이나, 그 상세에서 연 만들기 화면에서 돌아온 것은 새로 온 것이 아니다.
  const isList = DETAILS.some((d) => d.path === from.pathname);
  if (source === to.pathname) return trail;
  if (!source && !isList && trail[from.pathname] === to.pathname) return trail;
  // A에서 연 B에서 다시 A를 누르면 돌아간 것으로 본다. 아니면 "← A"와 "← B"가 서로를 가리킨다.
  if (source && cameThrough(trail, source, to.pathname)) return trail;
  return { ...trail, [to.pathname]: source ?? `${from.pathname}${from.search}` };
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
}

const TrailContext = createContext<TrailContextValue>({ trail: EMPTY, userId: "" });

/** 화면 틀(AppLayout)에 하나. 화면을 옮길 때마다 다닌 길을 적는다. */
export function TrailProvider({ userId, children }: { userId: string; children: ReactNode }) {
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
  const value = useMemo(() => ({ trail: state.trail, userId }), [state.trail, userId]);
  return <TrailContext value={value}>{children}</TrailContext>;
}

export interface Back {
  to: string;
  label: string;
}

/**
 * 화면 머리의 "← " 링크가 갈 곳. 다른 상세에서 열었으면 그 상세로, back의 목록에서 열었으면 보던 조건 그대로 간다. 바로가기·홈·검색에서
 * 열었으면 조건 없는 목록이다(전에 보던 조건에는 이 대상이 없을 수 있다).
 */
export function useBack(back: Back | undefined): Back | undefined {
  const { trail, userId } = useContext(TrailContext);
  const { pathname } = useLocation();
  if (!back) return undefined;
  const origin = trail[pathname];
  const type = origin && detailType(pathname) && detailType(origin);
  if (origin && type) {
    const title = readRecent(userId).find((r) => r.path === origin)?.title;
    return {
      to: origin,
      label: !title ? type.kind : type.selfNamed ? title : `${type.kind} ${title}`,
    };
  }
  return origin?.split("?")[0] === back.to ? { to: origin, label: back.label } : back;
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
