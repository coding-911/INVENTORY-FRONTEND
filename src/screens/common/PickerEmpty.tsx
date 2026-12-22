import { Box, Link as MuiLink } from "@mui/material";
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { useCan, type Permission } from "../../auth/can";

/**
 * 고르기 칸에서 고를 것이 없을 때 왜 없는지와 다음 할 일(MS5). 세 경우를 나눈다.
 * ① 검색어 없이 0건: 그 종류가 아직 없다. 등록할 권한이 있으면 등록 화면을 새 탭으로 열고(넣던 내용을 잃지 않게), 없으면
 *    관리자에게 요청하라고 한다.
 * ② 검색어가 있고 사용 중인 것은 없는데 사용 중지된 것이 맞으면 그 수를 알린다(없는 줄 알고 새로 등록하지 않게).
 * ③ 그 밖에는 맞는 것이 없다고만 한다.
 */
export function PickerEmpty({
  searched,
  none,
  empty,
  inactiveCount,
  inactiveText,
  manage,
}: {
  /** 검색어로 찾았는지. */
  searched: boolean;
  /** ③ 문구. 예: "맞는 제품이 없습니다" */
  none: string;
  /** ① 문구. 예: "등록된 제품이 없습니다" */
  empty: string;
  /** 같은 검색어로 찾은 사용 중지된 것의 수. 모르면 undefined */
  inactiveCount?: number;
  /** ② 문구. 예: "사용 중지된 제품" */
  inactiveText?: string;
  manage?: { need: Permission; to: string; label: string };
}): ReactNode {
  const canManage = useCan(manage?.need ?? []);
  if (searched) {
    return inactiveCount && inactiveText
      ? `${none}. ${inactiveText} ${inactiveCount}건이 있습니다`
      : none;
  }
  return (
    <Box component="span">
      {empty}.{" "}
      {manage && canManage ? (
        <MuiLink href={manage.to} target="_blank" rel="noopener">
          {manage.label}(새 탭)
        </MuiLink>
      ) : (
        "관리자에게 요청하세요"
      )}
    </Box>
  );
}

/**
 * ②에 쓰는, 같은 검색어로 찾은 사용 중지된 것의 수. 사용 중인 것이 없고 검색어가 있을 때만 읽는다.
 *
 * @param key 목록 조회 키(사용 중지 조건과 검색어를 담은)
 */
export function useInactiveCount(
  key: readonly unknown[],
  fetch: () => Promise<{ totalCount?: number } | undefined>,
  enabled: boolean,
): number | undefined {
  const query = useQuery({ queryKey: key, queryFn: fetch, enabled });
  return enabled ? query.data?.totalCount : undefined;
}
