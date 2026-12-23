import { Box, List, ListItem, ListItemButton, Typography } from "@mui/material";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { Link as RouterLink, useLocation, type To } from "react-router";
import { RULED } from "./SubjectBar";
import { COLOR } from "../../theme";

/**
 * 두 단으로 그릴 최소 자리 폭. 왼쪽 목록(360–420px)과 오른쪽 상세(500px쯤)가 함께 들어가야 한다. 창 폭(md)이 아니라
 * 이 부품이 놓인 자리 폭으로 정한다. 창 폭으로 정하면 왼쪽 메뉴가 있는 태블릿 가로(1024)에서 상세가 300px도 안 된다.
 */
const TWO_COLUMNS_MIN = 900;

/** 자리 폭이 두 단을 넣을 만한지. 폭을 잴 수 없으면(화면 테스트의 jsdom) 두 단으로 둔다. */
function useTwoColumns(box: RefObject<HTMLElement | null>) {
  const [wide, setWide] = useState(true);
  useLayoutEffect(() => {
    const outer = box.current;
    if (!outer) return;
    const measure = () => {
      const width = outer.clientWidth;
      if (width > 0) setWide(width >= TWO_COLUMNS_MIN);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(outer);
    return () => observer.disconnect();
  }, [box]);
  return wide;
}

/**
 * 처리한 건 다음에 열 건: 목록에서 그 다음 건, 마지막이었으면 그 앞 건. 목록에 없던 건(주소로 연 것)이면 첫 건.
 * 남은 건이 없으면 undefined. 처리하면 목록이 다시 읽혀 그 건이 빠지므로 처리하기 전의 목록으로 정한다.
 */
export function nextAfter(ids: readonly string[], id: string): string | undefined {
  const at = ids.indexOf(id);
  if (at === -1) return ids[0];
  return ids[at + 1] ?? ids[at - 1];
}

/**
 * 대기열 두 단(공통 부품 "대기열"). 왼쪽은 좁은 목록(고른 줄 강조), 오른쪽은 고른 건의 상세다. 줄은 상세 주소로 가는
 * 링크라 키보드·새 탭·뒤로 가기가 되고, 고른 건은 주소(selectedId)로 정한다. 자리가 좁으면 한 단으로 고른 건이 있으면
 * 상세만, 없으면 목록만 보인다. 넓고 좁음이 바뀌어도 상세는 다시 만들지 않는다(넣던 사유가 남는다).
 * renderRow 안에는 링크·버튼을 넣지 않는다(줄 전체가 링크다). focusList면(마지막 건을 처리해 남은 건이 없을 때) 목록 자리로
 * 포커스를 옮긴다. focusId면(한 단에서 상세의 "← 목록"으로 돌아왔을 때) 그 줄이 보이게 스크롤하고 그 줄로 포커스를 옮긴다.
 */
export function QueuePane<T>({
  label,
  items,
  getId,
  rowTo,
  selectedId,
  renderRow,
  renderDetail,
  empty,
  placeholder = "목록에서 고르세요.",
  listFooter,
  focusList = false,
  focusId,
}: {
  /** 목록의 이름(화면 읽기 프로그램·테스트가 찾는다). */
  label: string;
  items: readonly T[];
  getId: (item: T) => string;
  /** 줄을 누르면 갈 주소(보던 필터를 붙인 상세 주소). */
  rowTo: (item: T) => To;
  selectedId?: string;
  renderRow: (item: T, selected: boolean) => ReactNode;
  renderDetail: (id: string) => ReactNode;
  /** 목록이 비었을 때의 글(예: "처리할 요청이 없습니다"). */
  empty: ReactNode;
  /** 두 단에서 아무것도 고르지 않았을 때 오른쪽 글. */
  placeholder?: ReactNode;
  /** 목록 아래(쪽 번호 등). */
  listFooter?: ReactNode;
  /** 목록 자리(줄 또는 빈 목록 글)로 포커스를 옮긴다. */
  focusList?: boolean;
  /** 이 줄이 보이게 스크롤하고 포커스를 옮긴다(이동마다 한 번). */
  focusId?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const listBox = useRef<HTMLDivElement>(null);
  const wide = useTwoColumns(box);
  const showList = wide || !selectedId;
  useEffect(() => {
    if (focusList && showList) listBox.current?.focus();
  }, [focusList, showList]);
  // 이동마다 한 번만 옮긴다(목록을 다시 읽어 와도 보던 자리를 빼앗지 않게).
  const { key } = useLocation();
  const focusedAt = useRef<string | undefined>(undefined);
  const hasRow = focusId !== undefined && items.some((item) => getId(item) === focusId);
  useEffect(() => {
    if (!showList || !hasRow || focusedAt.current === key) return;
    const row = [...(listBox.current?.querySelectorAll<HTMLElement>("[data-queue-id]") ?? [])].find(
      (el) => el.dataset.queueId === focusId,
    );
    if (!row) return;
    focusedAt.current = key;
    row.focus({ preventScroll: true });
    // 화면을 옮길 때 맨 위로 올리는 것(AppLayout)이 끝난 뒤에 그 줄로 내린다.
    requestAnimationFrame(() => row.scrollIntoView?.({ block: "center" }));
  }, [showList, hasRow, focusId, key]);
  const showDetail = wide ? selectedId !== undefined || items.length > 0 : !!selectedId;

  return (
    <Box
      ref={box}
      sx={
        wide
          ? {
              display: "grid",
              gridTemplateColumns: "clamp(360px, 35%, 420px) minmax(0, 1fr)",
              gap: 4,
              alignItems: "start",
            }
          : undefined
      }
    >
      {showList && (
        <Box key="list" ref={listBox} tabIndex={-1} sx={{ minWidth: 0 }}>
          {items.length === 0 ? (
            <Typography color="text.secondary" sx={{ py: 2 }}>
              {empty}
            </Typography>
          ) : (
            <List aria-label={label} disablePadding sx={RULED}>
              {items.map((item) => {
                const id = getId(item);
                const selected = id === selectedId;
                return (
                  <ListItem
                    key={id}
                    disablePadding
                    sx={{ borderBottom: `1px solid ${COLOR.line}` }}
                  >
                    <ListItemButton
                      component={RouterLink}
                      to={rowTo(item)}
                      selected={selected}
                      aria-current={selected ? "page" : undefined}
                      data-queue-id={id}
                      sx={{
                        display: "block",
                        px: 1.25,
                        py: 1.25,
                        "&.Mui-selected, &.Mui-selected:hover": { bgcolor: COLOR.open },
                      }}
                    >
                      {renderRow(item, selected)}
                    </ListItemButton>
                  </ListItem>
                );
              })}
            </List>
          )}
          {listFooter}
        </Box>
      )}
      {showDetail && (
        <Box key="detail" sx={{ minWidth: 0 }}>
          {selectedId ? (
            renderDetail(selectedId)
          ) : (
            <Typography color="text.secondary" sx={{ py: 2 }}>
              {placeholder}
            </Typography>
          )}
        </Box>
      )}
    </Box>
  );
}
