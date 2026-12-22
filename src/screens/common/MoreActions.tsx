import { Button, Divider, ListItemText, Menu, MenuItem } from "@mui/material";
import { useId, useState } from "react";
import { Link } from "react-router";
import { permits, type Permission } from "../../auth/can";
import { useMe } from "../../auth/me";

/** "더 보기" 메뉴 항목 하나. 다른 화면으로 가면 to, 대화상자를 열면 onClick. */
export interface MoreAction {
  label: string;
  to?: string;
  onClick?: () => void;
  /** 이 권한이 있어야 보인다(배열은 "그리고"). 숨기는 것은 편의이고 서버가 검사한다. */
  need?: Permission | Permission[];
  /** 되돌리기 어려운 동작(삭제·문서 취소). 맨 아래 구분선 밑에 빨간 글자로 둔다. onClick은 확인 대화상자를 연다. */
  danger?: boolean;
  /** 지금은 할 수 없으면 그 까닭. 항목을 흐리게 두고 까닭을 밑에 보인다(숨기면 왜 없는지 모른다). */
  disabledReason?: string;
}

/**
 * 화면 머리의 "더 보기 ▾" (docs/screens/components.md). 주 동작 1개와 보조 2개까지 말고 나머지 동작을 담는다. 권한 없는
 * 항목은 숨기고, 보일 항목이 없으면 단추도 그리지 않는다. 조건에 따라 빼는 항목은 false·undefined로 넘겨도 된다.
 * 장비 상세 "처리 ▾" 메뉴와 같은 모양이다.
 */
export function MoreActions({
  items,
  label = "더 보기",
  ariaLabel,
  variant = "outlined",
}: {
  items: (MoreAction | false | null | undefined)[];
  label?: string;
  /** 목록 줄에서 어느 줄의 메뉴인지 읽히게(예: "W01 더 보기"). */
  ariaLabel?: string;
  /** 목록 줄에서는 text로 고치기 단추와 같은 무게로 둔다. */
  variant?: "outlined" | "text";
}) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const id = useId();
  const permissions = useMe().data?.permissions ?? [];
  const shown = items.filter((a): a is MoreAction => !!a && permits(permissions, { need: a.need }));
  if (shown.length === 0) return null;
  const normal = shown.filter((a) => !a.danger);
  const danger = shown.filter((a) => a.danger);
  const close = () => setAnchor(null);

  const item = (a: MoreAction) => {
    const sx = a.danger ? { color: "error.main" } : undefined;
    if (a.disabledReason) {
      // 흐린 항목도 읽히게 aria-disabled로 두고 누르면 아무것도 하지 않는다.
      return (
        <MenuItem key={a.label} aria-disabled sx={{ ...sx, opacity: 0.6, cursor: "default" }}>
          <ListItemText
            primary={a.label}
            secondary={a.disabledReason}
            slotProps={{ secondary: { sx: { whiteSpace: "normal", maxWidth: 260 } } }}
          />
        </MenuItem>
      );
    }
    return a.to ? (
      <MenuItem key={a.label} component={Link} to={a.to} onClick={close} sx={sx}>
        {a.label}
      </MenuItem>
    ) : (
      <MenuItem
        key={a.label}
        sx={sx}
        onClick={() => {
          close();
          a.onClick?.();
        }}
      >
        {a.label}
      </MenuItem>
    );
  };

  return (
    <>
      <Button
        id={id}
        variant={variant}
        aria-label={ariaLabel}
        aria-haspopup="menu"
        aria-expanded={!!anchor}
        endIcon={<span aria-hidden>▾</span>}
        onClick={(event) => setAnchor(event.currentTarget)}
      >
        {label}
      </Button>
      <Menu
        anchorEl={anchor}
        open={!!anchor}
        onClose={close}
        anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
        transformOrigin={{ vertical: "top", horizontal: "right" }}
        slotProps={{ list: { "aria-labelledby": id } }}
      >
        {normal.map(item)}
        {normal.length > 0 && danger.length > 0 && <Divider />}
        {danger.map(item)}
      </Menu>
    </>
  );
}
