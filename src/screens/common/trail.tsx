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
import { EQUIPMENT_PATH } from "../equipment/equipment";
import { TRANSACTIONS_PATH } from "../inventory/inventory";
import { STOCK_COUNTS_PATH } from "../inventory/stockCounts";
import { LOANS_PATH } from "../loan/loans";
import { PARTNERS_PATH } from "../partner/partners";
import { PRODUCTS_PATH } from "../product/products";
import { PROJECTS_PATH, TRADE_DOCUMENTS_PATH } from "../project/projects";

// 다닌 길: 목록에서 보던 조건, 어느 상세에서 왔는지, 최근 본 것. 화면 머리의 "← " 링크와 홈이 쓴다.

/** 최근 본 것에 남기고, 다른 상세로 건너갔다가 돌아올 수 있는 상세 화면. */
const DETAILS = [
  { kind: "프로젝트", path: PROJECTS_PATH },
  { kind: "거래 문서", path: TRADE_DOCUMENTS_PATH },
  { kind: "대차", path: LOANS_PATH },
  { kind: "장비", path: EQUIPMENT_PATH },
  { kind: "처리", path: TRANSACTIONS_PATH },
  { kind: "실사", path: STOCK_COUNTS_PATH },
  { kind: "제품", path: PRODUCTS_PATH },
  { kind: "거래처", path: PARTNERS_PATH },
];

const ID = /^[0-9a-f]{8}-[0-9a-f-]{27}$/i;

/** 상세 화면 주소면 그 종류("프로젝트"). 등록·수정 화면과 목록은 undefined. */
export function detailKind(pathname: string): string | undefined {
  const cut = pathname.lastIndexOf("/");
  if (!ID.test(pathname.slice(cut + 1))) return undefined;
  return DETAILS.find((d) => d.path === pathname.slice(0, cut))?.kind;
}

interface Trail {
  /** 목록 주소 → 마지막으로 보던 검색 조건("?status=…"). */
  lists: Record<string, string>;
  /** 상세 주소 → 그 화면을 연 다른 상세의 주소. */
  origins: Record<string, string>;
}

const EMPTY: Trail = { lists: {}, origins: {} };

/** "← " 링크의 state. 돌아가는 것이라 온 곳을 새로 적지 않는다. */
export const GOING_BACK = { goingBack: true };
const isGoingBack = (state: unknown) =>
  !!state && typeof state === "object" && "goingBack" in state;

/** 화면을 옮길 때마다 다닌 길을 고쳐 적는다. */
export function nextTrail(trail: Trail, from: Location, to: Location, isPop: boolean): Trail {
  let { lists, origins } = trail;
  if (!detailKind(to.pathname) && (lists[to.pathname] ?? "") !== to.search) {
    lists = { ...lists, [to.pathname]: to.search };
  }
  const moved = from.pathname !== to.pathname;
  // 그 상세의 수정·처리 화면에서 돌아온 것은 새로 온 것이 아니다.
  const fromInside = from.pathname.startsWith(`${to.pathname}/`);
  // A에서 연 B에서 다시 A를 누르면 돌아간 것으로 본다. 아니면 "← A"와 "← B"가 서로를 가리킨다.
  const returning = origins[from.pathname] === to.pathname;
  if (
    moved &&
    !isPop &&
    !fromInside &&
    !returning &&
    !isGoingBack(to.state) &&
    detailKind(to.pathname)
  ) {
    origins = { ...origins };
    if (detailKind(from.pathname)) origins[to.pathname] = from.pathname;
    else delete origins[to.pathname];
  }
  return lists === trail.lists && origins === trail.origins ? trail : { lists, origins };
}

/** 사람마다 따로 둔다. 같은 탭에서 다음 사람이 로그인해도 앞사람의 검색 조건이 나오지 않는다. */
const trailKey = (userId: string) => `trail.${userId}`;

/** 새로고침해도 남게 탭(sessionStorage)에 둔다. 읽지 못하면 처음부터. */
function readTrail(userId: string): Trail {
  try {
    const value: unknown = JSON.parse(sessionStorage.getItem(trailKey(userId)) ?? "null");
    return value && typeof value === "object" ? { ...EMPTY, ...value } : EMPTY;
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

function saveRecent(userId: string, path: string, title: string) {
  const kind = detailKind(path);
  if (!userId || !kind || !title) return;
  const rest = readRecent(userId).filter((r) => r.path !== path);
  try {
    localStorage.setItem(
      recentKey(userId),
      JSON.stringify([{ path, kind, title }, ...rest].slice(0, RECENT_COUNT)),
    );
  } catch {
    // 저장하지 못해도 화면은 그대로 쓴다.
  }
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
  const [state, setState] = useState(() => ({
    location,
    trail: nextTrail(readTrail(userId), location, location, true),
  }));
  // 새 화면의 머리가 그려질 때 이미 바뀌어 있어야 해서 effect가 아니라 그리는 중에 고친다.
  if (state.location.key !== location.key) {
    setState({ location, trail: nextTrail(state.trail, state.location, location, isPop) });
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
 * 화면 머리의 "← " 링크가 갈 곳. 다른 상세에서 열었으면 그 상세로, 아니면 back의 목록으로 보던 조건 그대로 간다.
 */
export function useBack(back: Back | undefined): Back | undefined {
  const { trail, userId } = useContext(TrailContext);
  const { pathname } = useLocation();
  if (!back) return undefined;
  const origin = trail.origins[pathname];
  const kind = origin && detailKind(origin);
  if (origin && kind) {
    const title = readRecent(userId).find((r) => r.path === origin)?.title;
    return { to: origin, label: title ? `${kind} ${title}` : kind };
  }
  if (back.to.includes("?")) return back;
  return { to: `${back.to}${trail.lists[back.to] ?? ""}`, label: back.label };
}

/** 상세 화면을 열면 최근 본 것에 남긴다. 제목을 읽기 전이면 남기지 않는다. */
export function useRecentVisit(title: ReactNode) {
  const { userId } = useContext(TrailContext);
  const { pathname } = useLocation();
  const save = useCallback(
    (text: string) => saveRecent(userId, pathname, text),
    [userId, pathname],
  );
  useEffect(() => {
    if (typeof title === "string") save(title.trim());
  }, [title, save]);
}
