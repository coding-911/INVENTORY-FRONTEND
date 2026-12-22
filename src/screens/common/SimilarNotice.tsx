import { Alert, Box, Link as MuiLink } from "@mui/material";
import { useEffect, useState } from "react";

/** 이만큼 쉬었다가 찾는다(글자마다 묻지 않게). */
const WAIT_MS = 400;

/** 입력이 멈춘 뒤의 값. 앞뒤 공백을 떼고, minLength보다 짧으면 빈 글자다. */
export function useSettled(value: string | undefined, minLength = 2): string {
  const [settled, setSettled] = useState("");
  useEffect(() => {
    const text = (value ?? "").trim();
    const timer = setTimeout(() => setSettled(text.length >= minLength ? text : ""), WAIT_MS);
    return () => clearTimeout(timer);
  }, [value, minLength]);
  return settled;
}

export interface SimilarItem {
  id?: string;
  label: string;
  isActive?: boolean;
}

/** 보여 줄 비슷한 것의 수. 더 있으면 "외 N건"으로 줄인다. */
const SHOWN = 5;

/**
 * 등록하는 것과 비슷한 것이 이미 있으면 알린다(MS4). 막지는 않는다(이름이 같은 다른 물건일 수 있다). 링크는 새 탭으로 열어
 * 넣던 내용을 잃지 않게 한다. 사용 중지된 것은 표시를 붙인다(다시 사용하면 될 수 있다).
 */
export function SimilarNotice({
  title,
  items,
  total,
  hrefOf,
}: {
  /** 예: "비슷한 제품" */
  title: string;
  items: SimilarItem[];
  total: number;
  hrefOf: (id: string) => string;
}) {
  if (total === 0 || items.length === 0) return null;
  const rest = total - Math.min(items.length, SHOWN);
  return (
    <Alert severity="info" role="status" aria-label={title}>
      {title} {total}건이 이미 있습니다. 같은 것이면 새로 등록하지 말고 그것을 쓰세요.
      <Box component="ul" sx={{ m: 0, mt: 0.5, pl: 2.5 }}>
        {items.slice(0, SHOWN).map((item) => (
          <li key={item.id}>
            <MuiLink href={hrefOf(item.id!)} target="_blank" rel="noopener">
              {item.label}
              {item.isActive === false ? " (사용 중지)" : ""}
            </MuiLink>
          </li>
        ))}
        {rest > 0 && <li>외 {rest}건</li>}
      </Box>
    </Alert>
  );
}
