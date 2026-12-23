import { Collapse, IconButton, TableCell, TableRow } from "@mui/material";
import { COLOR } from "../../theme";
import { ExpandArrow } from "./icons";
import { useId, useState, type MouseEvent, type ReactNode } from "react";

/**
 * 펼치는 표 줄 (docs/screens/components.md). 머리 줄 맨 앞 칸에 펼침 단추(aria-expanded, Enter·Space)를 두고, 펼치면 바로 아래
 * 줄에 children을 표 폭 전체로 보인다. children은 펼쳐 있는 동안만 그린다. 그래서 children 안의 조회도 펼칠 때 처음 부른다.
 * 머리 줄의 빈 곳을 눌러도 펼치고 접는다(줄 안의 링크·단추는 제 일을 한다). 펼친 줄은
 * 옅은 녹색, 함께 열린 자리는 더 옅은 녹색이라 한 묶음으로 보인다. 표 머리에는 펼침 단추 몫의 빈 열("")을 맨 앞에 둔다.
 */
export function ExpandableRow({
  label,
  cells,
  colSpan,
  defaultOpen = false,
  flush = false,
  children,
}: {
  /** 펼침 단추의 읽는 이름. 예: "UPS-100 위치별 수량". 펼쳤는지는 aria-expanded가 알린다. */
  label: string;
  /** 머리 줄의 칸들(TableCell). 펼침 단추 칸은 이 앞에 붙는다. */
  cells: ReactNode;
  /** 표의 열 수(펼침 단추 열 포함). 펼친 줄이 이만큼 걸친다. */
  colSpan: number;
  defaultOpen?: boolean;
  /** 안쪽을 표의 양 끝까지 채운다. 안쪽 표를 바깥 표의 열에 맞출 때 쓴다(`useOuterColumnWidths`). */
  flush?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const id = useId();
  function toggleFromRow(event: MouseEvent<HTMLTableRowElement>) {
    const target = event.target as HTMLElement;
    if (!event.currentTarget.contains(target)) return;
    if (target.closest("a, button, input, select, textarea, label, [role=button]")) return;
    if (window.getSelection()?.toString()) return;
    setOpen((v) => !v);
  }
  return (
    <>
      <TableRow
        hover
        onClick={toggleFromRow}
        sx={{
          cursor: "pointer",
          "& > td": open
            ? { bgcolor: COLOR.open, borderBottom: "none", fontWeight: 700 }
            : undefined,
        }}
      >
        <TableCell padding="checkbox" sx={{ "&&": { width: 34, p: 0, pl: 0.25 } }}>
          <IconButton
            size="small"
            aria-label={label}
            aria-expanded={open}
            aria-controls={open ? id : undefined}
            onClick={() => setOpen((v) => !v)}
          >
            <ExpandArrow open={open} />
          </IconButton>
        </TableCell>
        {cells}
      </TableRow>
      <TableRow>
        <TableCell
          colSpan={colSpan}
          sx={{
            // 접힌 동안에는 자리를 차지하지 않는다. 태블릿의 줄 높이(테마의 44px)보다 세게 둔다.
            "&&": { height: 0, ...(flush && { px: 0 }) },
            py: 0,
            ...(open
              ? { bgcolor: COLOR.openSub, borderBottomColor: COLOR.openEnd }
              : { borderBottom: "none" }),
          }}
        >
          <Collapse in={open} unmountOnExit>
            <div id={id}>{children}</div>
          </Collapse>
        </TableCell>
      </TableRow>
    </>
  );
}
