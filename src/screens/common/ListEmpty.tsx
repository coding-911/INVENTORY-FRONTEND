import { Box, Button } from "@mui/material";
import type { ReactNode } from "react";
import { useSearchParams } from "react-router";
import { clearedSearch, hasFilters } from "./lists";

/**
 * 기준 정보 목록의 빈 목록 문구(MS2). 조건이 있으면 조건에 맞는 것이 없다고 하고 조건을 지우게 한다. 조건이 없으면 아직 등록한
 * 것이 없다고 하고 등록하는 길(권한이 있을 때 action)을 둔다. 처음 쓰는 회사도 빈 화면에서 다음 할 일이 보인다.
 *
 * @param subject 조사까지 붙인 대상(예: "제품이", "거래처가")
 */
export function ListEmpty({ subject, action }: { subject: string; action?: ReactNode }) {
  const [search, setSearch] = useSearchParams();
  const filtered = hasFilters(search);
  return (
    <Box sx={{ display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap" }}>
      <span>
        {filtered ? `조건에 맞는 ${subject} 없습니다.` : `아직 등록한 ${subject} 없습니다.`}
      </span>
      {filtered ? (
        <Button size="small" onClick={() => setSearch(clearedSearch(search))}>
          조건 지우기
        </Button>
      ) : (
        action
      )}
    </Box>
  );
}
