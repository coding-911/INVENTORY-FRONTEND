import { Button, Collapse, Stack } from "@mui/material";
import { useId, useState, type ReactNode } from "react";

/**
 * 필터 줄(`FilterBar`) 안에서 덜 쓰는 조건을 접어 두는 칸. 단추에 걸린 접힌 조건 수를 보이고,
 * 접힌 조건이 하나라도 걸려 있으면(주소로 들어오거나 새로 걸면) 저절로 펼친다.
 * 펼친 칸은 필터 줄의 버튼들 아래 한 줄을 다 쓴다.
 */
export function MoreFilters({ count, children }: { count: number; children: ReactNode }) {
  const id = useId();
  const [open, setOpen] = useState(count > 0);
  const [lastCount, setLastCount] = useState(count);
  if (count !== lastCount) {
    setLastCount(count);
    if (count > lastCount) setOpen(true);
  }
  return (
    <>
      <Button aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)}>
        {`조건 더 보기 (${count})`}
      </Button>
      <Collapse in={open} id={id} sx={{ order: 1, flexBasis: "100%" }} unmountOnExit>
        <Stack direction="row" sx={{ gap: 2, flexWrap: "wrap", alignItems: "center" }}>
          {children}
        </Stack>
      </Collapse>
    </>
  );
}
