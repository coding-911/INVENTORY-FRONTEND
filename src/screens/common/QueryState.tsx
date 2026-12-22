import { Alert, Box, Button, Skeleton, Stack, Typography } from "@mui/material";
import { useQueryClient } from "@tanstack/react-query";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { Link, useLocation } from "react-router";
import { ApiError, errorMessage } from "../../api/errors";
import { GOING_BACK, useBack, useForgetRecent } from "./trail";

/** 화면이 기다리는 조회. 여러 조회를 묶은 것이면 하나라도 못 읽은 동안 data를 비운다. */
interface ReadQuery {
  isError: boolean;
  error: unknown;
  data: unknown;
  refetch: () => unknown;
  isFetching?: boolean;
  /** 화면을 연 뒤 한 번 이상 읽었다(실패 포함). */
  isFetchedAfterMount?: boolean;
}

interface DetailQuery<T> extends ReadQuery {
  data: T | undefined;
}

/** 바깥 QueryState가 이미 다시 읽지 못했다고 알리고 있다. 안에서 또 알리지 않는다. */
const StaleTold = createContext(false);

/** 읽은 뒤 다시 읽다 실패했다. 보이는 내용은 그대로 두고 한 줄로만 알린다. */
function StaleNotice() {
  const told = useContext(StaleTold);
  const queryClient = useQueryClient();
  if (told) return null;
  return (
    <Stack direction="row" spacing={1} sx={{ alignItems: "center", mb: 1 }}>
      <Typography variant="body2" color="text.secondary" role="status">
        최신 내용을 불러오지 못했습니다. 보이는 내용이 지금과 다를 수 있습니다.
      </Typography>
      <Button
        size="small"
        // 서버가 잠깐 멈추면 이 화면의 다른 조회도 함께 실패한다. 실패한 것을 모두 다시 읽는다.
        onClick={() =>
          void queryClient.refetchQueries({
            type: "active",
            predicate: (q) => q.state.status === "error",
          })
        }
      >
        다시 시도
      </Button>
    </Stack>
  );
}

/**
 * 화면 한 부분의 조회 실패. 읽은 것이 없으면 오류로, 있으면(다시 읽다 실패) 한 줄로 알린다. 실패하지 않았으면 아무것도
 * 그리지 않는다. 안에 또 조회를 기다리는 화면이 있으면 children으로 준다(같은 한 줄을 두 번 보이지 않게).
 */
export function QueryNotice({ query, children }: { query: ReadQuery; children?: ReactNode }) {
  const told = useContext(StaleTold);
  const stale = query.isError && query.data !== undefined;
  return (
    <>
      {stale && <StaleNotice />}
      {query.isError && !stale && (
        <Alert
          severity="error"
          action={
            <Button color="inherit" size="small" onClick={() => void query.refetch()}>
              다시 시도
            </Button>
          }
        >
          {errorMessage(query.error)}
        </Alert>
      )}
      <StaleTold value={told || stale}>{children}</StaleTold>
    </>
  );
}

/** 화면을 불러오는 중(뼈대). 화면 파일을 받는 동안(lazyScreen)과 내용을 읽는 동안이 같은 모양이라 이어져 보인다. */
export function ScreenLoading() {
  return (
    <Stack spacing={1} aria-label="불러오는 중" aria-busy>
      <Skeleton variant="text" width={120} />
      <Skeleton variant="text" width={280} height={40} />
      <Skeleton variant="rounded" height={120} />
    </Stack>
  );
}

/**
 * 상세·입력 화면의 불러오는 중·없음(404)·오류 (docs/screens/components.md). 데이터가 오면 children(data)를
 * 그린다. 없거나 지운 대상이면 notFound 문구와 목록으로 가는 버튼, 다른 오류면 "다시 시도".
 *
 * 한 번 읽은 뒤에는 다시 읽다 실패해도(화면에 돌아올 때, 처리 뒤 다시 읽기) children을 내리지 않고 그 위에 한 줄로
 * 알린다. 내리면 폼에 넣거나 스캔한 것이 사라진다. 대상이 없어진 것(404)만 오류 화면으로 바꾼다.
 *
 * children이 더 기다리는 조회(품목의 제품 상세 등)는 others로 준다.
 *
 * 입력 폼 화면은 폼을 열었는지({@link useOpened})를 opened로 준다. 열기 전(false)에는 앞서 읽어 둔 내용이 있어도 새로
 * 읽기가 끝날 때까지 불러오는 중을 보인다(옛 잔량으로 열거나 처리할 것이 없다고 알리지 않게). 연 뒤(true)에는 others를
 * 기다리지 않는다(다시 읽은 문서에 새 품목이 있으면 그 제품을 처음 읽는다).
 */
export function QueryState<T>({
  query,
  others = [],
  opened,
  notFound,
  back,
  children,
}: {
  query: DetailQuery<T>;
  others?: ReadQuery[];
  opened?: boolean;
  notFound: string;
  back: { to: string; label: string };
  children: (data: T) => ReactNode;
}) {
  const told = useContext(StaleTold);
  const missing = query.error instanceof ApiError && query.error.status === 404;
  const unread = (opened ? [query] : [query, ...others]).filter((q) => q.data === undefined);
  const failed = missing ? query : unread.find((q) => q.isError);
  const goBack = useBack(back) ?? back;
  const forget = useForgetRecent();
  const { pathname } = useLocation();
  // 그사이 지워진 것이다.
  useEffect(() => {
    if (missing) forget(pathname);
  }, [missing, forget, pathname]);
  if (failed) {
    return (
      <Stack spacing={2} sx={{ alignItems: "flex-start" }}>
        <Alert severity="error">{missing ? notFound : errorMessage(failed.error)}</Alert>
        <Stack direction="row" spacing={1}>
          {!missing && (
            <Button
              variant="outlined"
              onClick={() => unread.filter((q) => q.isError).forEach((q) => void q.refetch())}
            >
              다시 시도
            </Button>
          )}
          <Button component={Link} to={goBack.to} state={GOING_BACK}>
            {goBack.label}
          </Button>
        </Stack>
      </Stack>
    );
  }
  const waiting =
    opened === false && [query, ...others].some((q) => q.isFetching && !q.isFetchedAfterMount);
  if (query.data === undefined || unread.length > 0 || waiting) {
    return <ScreenLoading />;
  }
  const stale = [query, ...others].some((q) => q.isError);
  // 알림이 나왔다 없어져도 children의 자리는 그대로여야 폼이 새로 만들어지지 않는다.
  return (
    <>
      {stale && <StaleNotice />}
      <StaleTold value={told || stale}>{children(query.data)}</StaleTold>
    </>
  );
}

/**
 * 입력 폼을 연 때의 값을 붙잡는다. value는 폼을 열 수 있을 때만 준다(아직 못 읽었거나 처리할 것이 없으면 undefined).
 * 한 번 열면 다시 읽어 온 내용에서 품목이 늘거나 빠지거나 처리할 것이 없어져도 처음 값을 돌려줘, 폼과 넣던 값이
 * 그대로 남는다. 폼을 남기는 데 필요한 것(보인 품목, 연 때의 version)만 붙잡고, 잔량·정산 방식처럼 바뀌면 알아야 하는
 * 것은 새로 읽은 것을 보인다. 보낼 수 있는지는 서버가 마지막에 검사한다.
 *
 * settled는 화면을 열며 새로 읽기가 끝났는지다. 그 전의 값은 앞서 읽어 둔 옛 내용일 수 있어 열지 않는다(undefined). 읽다
 * 실패했거나 인터넷이 끊겨 멈췄으면 끝난 것으로 보고 있는 내용으로 연다. id가 바뀌면 다른 대상이라 새로 붙잡는다. 이때
 * 폼은 부르는 쪽이 id를 key로 주어 새로 만든다(앞 대상의 폼과 넣던 값을 이어 쓰지 않게).
 */
export function useOpened<T>(id: string, value: T | undefined, settled: boolean): T | undefined {
  const [opened, setOpened] = useState<{ id: string; value: T }>();
  if (opened && opened.id !== id) setOpened(undefined);
  else if (!opened && value !== undefined && settled) setOpened({ id, value });
  return opened?.id === id ? opened.value : undefined;
}

interface HeldLine {
  id?: string;
  product?: { id?: string };
}

/** 연 폼의 품목 중 제품이 바뀐 것이 있다. 요청에는 품목 id만 있어 그대로 보내면 화면과 다른 제품이 처리된다. */
export const productSwapped = (held: HeldLine[], now: HeldLine[] = []) =>
  held.some((line) => now.some((l) => l.id === line.id && l.product?.id !== line.product?.id));

/**
 * 폼을 연 뒤에 보낼 대상이 바뀌었으면(changed에 까닭) 넣던 값은 보이게 두고 보내지 못하게 막는다. "다시 열기"를 누르면
 * 부르는 쪽이 새로 읽은 내용으로 폼을 다시 만든다.
 */
export function ReopenGuard({
  changed,
  onReopen,
  children,
}: {
  changed: string | false;
  onReopen: () => void;
  children: ReactNode;
}) {
  return (
    <>
      {changed && (
        <Alert
          severity="warning"
          sx={{ mb: 2 }}
          action={
            <Button color="inherit" size="small" onClick={onReopen}>
              다시 열기
            </Button>
          }
        >
          {changed} 다시 열어 새 내용으로 넣어 주세요. 넣던 값은 지워집니다.
        </Alert>
      )}
      <Box
        component="fieldset"
        role="none"
        disabled={!!changed}
        sx={{ border: 0, m: 0, p: 0, minWidth: 0, "&:disabled": { opacity: 0.6 } }}
      >
        {children}
      </Box>
    </>
  );
}
