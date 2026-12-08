import { Alert, Button, Skeleton, Stack } from "@mui/material";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { ApiError, errorMessage } from "../../api/errors";

interface DetailQuery<T> {
  isPending: boolean;
  isError: boolean;
  error: unknown;
  data: T | undefined;
  refetch: () => unknown;
}

/**
 * 상세 화면의 불러오는 중·없음(404)·오류 (docs/screens/components.md). 데이터가 오면 children(data)를
 * 그린다. 없거나 지운 대상이면 notFound 문구와 목록으로 가는 버튼, 다른 오류면 "다시 시도".
 */
export function QueryState<T>({
  query,
  notFound,
  back,
  children,
}: {
  query: DetailQuery<T>;
  notFound: string;
  back: { to: string; label: string };
  children: (data: T) => ReactNode;
}) {
  if (query.isPending) {
    return (
      <Stack spacing={1} aria-label="불러오는 중" aria-busy>
        <Skeleton variant="text" width={120} />
        <Skeleton variant="text" width={280} height={40} />
        <Skeleton variant="rounded" height={120} />
      </Stack>
    );
  }
  if (query.isError || query.data === undefined) {
    const missing = query.error instanceof ApiError && query.error.status === 404;
    return (
      <Stack spacing={2} sx={{ alignItems: "flex-start" }}>
        <Alert severity="error">{missing ? notFound : errorMessage(query.error)}</Alert>
        <Stack direction="row" spacing={1}>
          {!missing && (
            <Button variant="outlined" onClick={() => void query.refetch()}>
              다시 시도
            </Button>
          )}
          <Button component={Link} to={back.to}>
            {back.label}
          </Button>
        </Stack>
      </Stack>
    );
  }
  return children(query.data);
}
