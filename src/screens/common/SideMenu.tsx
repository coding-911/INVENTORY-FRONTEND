import {
  Badge,
  Box,
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  FormControlLabel,
  FormGroup,
  List,
  ListItem,
  ListItemButton,
  ListItemText,
  ListSubheader,
  Typography,
} from "@mui/material";
import { useState, type ReactNode } from "react";
import { Link } from "react-router";
import { permits } from "../../auth/can";
import { usePendingReviewCount } from "../admin/reviews";
import { dialogClose } from "./dialog";
import {
  bestMatch,
  defaultShortcutKeys,
  HOME,
  HUBS,
  REVIEWS,
  SHORTCUTS,
  visibleTabs,
  type Shortcut,
} from "./menu";

const shortcutsKey = (userId: string) => `menu.shortcuts.${userId}`;

/** 저장한 바로가기. 저장한 적이 없거나 읽지 못하면 null(권한으로 정한 기본값을 쓴다). */
function readShortcuts(userId: string): string[] | null {
  try {
    const raw = localStorage.getItem(shortcutsKey(userId));
    if (raw === null) return null;
    const value: unknown = JSON.parse(raw);
    return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : null;
  } catch {
    return null;
  }
}

/**
 * 왼쪽 메뉴: 승인·확인(모두, 늘 맨 위) + 바로가기(자주 하는 처리 화면, 사람마다 브라우저에 저장, 처음엔 권한으로 정함) + 홈 + 큰 메뉴
 * 4개(docs/screens/screen-list.md 3절). 큰 메뉴는 보이는 첫 탭으로 가고, 보이는 탭이 없으면 숨긴다.
 */
export function SideMenu({
  userId,
  permissions,
  pathname,
  onNavigate,
}: {
  userId: string;
  permissions: string[];
  pathname: string;
  onNavigate: () => void;
}) {
  const [saved, setSaved] = useState(() => readShortcuts(userId));
  const [editing, setEditing] = useState(false);
  const pending = usePendingReviewCount().data ?? 0;
  const canApprove = permissions.includes("APPROVE");
  const choices = SHORTCUTS.filter((s) => permits(permissions, s));
  const keys = saved ?? defaultShortcutKeys(permissions);
  const shortcuts = choices.filter((s) => keys.includes(s.key));
  const hubs = HUBS.map((hub) => ({ hub, first: visibleTabs(permissions, hub.tabs)[0] })).filter(
    (h) => !!h.first,
  );
  const active = bestMatch(pathname, [
    ["review", [REVIEWS.to]],
    ...shortcuts.map((s): [string, string[]] => [`s:${s.key}`, [s.to, ...(s.paths ?? [])]]),
    ["home", [HOME.to]],
    ...hubs.map(({ hub }): [string, string[]] => [
      `h:${hub.label}`,
      hub.tabs.flatMap((t) => [t.to, ...(t.paths ?? [])]),
    ]),
  ]);

  function save(next: string[]) {
    setSaved(next);
    setEditing(false);
    try {
      localStorage.setItem(shortcutsKey(userId), JSON.stringify(next));
    } catch {
      // 저장하지 못해도 이번 화면에서는 바뀐다.
    }
  }

  const item = (id: string, label: string, to: string, badge?: ReactNode, name?: string) => (
    <ListItem key={id} disablePadding>
      <ListItemButton
        component={Link}
        to={to}
        aria-label={name}
        selected={active === id}
        aria-current={active === id ? "page" : undefined}
        onClick={onNavigate}
        sx={{ py: 0.5 }}
      >
        <ListItemText primary={label} />
        {badge}
      </ListItemButton>
    </ListItem>
  );

  return (
    <Box sx={{ overflowY: "auto" }}>
      <List dense>
        {item(
          "review",
          REVIEWS.label,
          REVIEWS.to,
          pending > 0 && (
            <Badge
              aria-hidden
              badgeContent={pending}
              max={99}
              // 내가 처리할 수 있는 요청(APPROVE)이면 눈에 띄게, 내가 낸 요청이 기다리는 중이면 회색.
              color={canApprove ? "error" : "default"}
              sx={{ mr: 1, "& .MuiBadge-badge": { position: "static", transform: "none" } }}
            />
          ),
          pending > 0 ? `${REVIEWS.label}, 대기 ${pending}건` : undefined,
        )}
      </List>
      {choices.length > 0 && (
        <List
          dense
          aria-labelledby="shortcut-heading"
          subheader={
            <ListSubheader
              sx={{ display: "flex", alignItems: "center", lineHeight: "36px", position: "static" }}
            >
              <Box component="span" id="shortcut-heading" sx={{ flexGrow: 1 }}>
                바로가기
              </Box>
              <Button size="small" aria-label="바로가기 편집" onClick={() => setEditing(true)}>
                편집
              </Button>
            </ListSubheader>
          }
        >
          {shortcuts.map((s) => item(`s:${s.key}`, s.label, s.to))}
          {shortcuts.length === 0 && (
            <Typography
              component="li"
              variant="body2"
              color="text.secondary"
              sx={{ px: 2, py: 0.5 }}
            >
              자주 하는 일을 편집으로 넣어 두세요.
            </Typography>
          )}
        </List>
      )}
      <Divider />
      <List dense aria-label="메뉴">
        {item("home", HOME.label, HOME.to)}
        {hubs.map(({ hub, first }) => item(`h:${hub.label}`, hub.label, first!.to))}
      </List>
      <ShortcutDialog
        open={editing}
        choices={choices}
        keys={shortcuts.map((s) => s.key)}
        onClose={() => setEditing(false)}
        onSave={save}
      />
    </Box>
  );
}

function ShortcutDialog({
  open,
  choices,
  keys,
  onClose,
  onSave,
}: {
  open: boolean;
  choices: Shortcut[];
  keys: string[];
  onClose: () => void;
  onSave: (keys: string[]) => void;
}) {
  const [checked, setChecked] = useState(keys);
  const dirty = checked.length !== keys.length || checked.some((k) => !keys.includes(k));

  return (
    <Dialog
      open={open}
      onClose={dialogClose(onClose, { dirty })}
      aria-labelledby="shortcut-dialog-title"
      slotProps={{ transition: { onEnter: () => setChecked(keys) } }}
    >
      <DialogTitle id="shortcut-dialog-title">바로가기 편집</DialogTitle>
      <DialogContent>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
          왼쪽 메뉴 맨 위에 둘 일을 고릅니다. 이 브라우저에 저장됩니다.
        </Typography>
        <FormGroup>
          {choices.map((s) => (
            <FormControlLabel
              key={s.key}
              label={s.label}
              control={
                <Checkbox
                  checked={checked.includes(s.key)}
                  onChange={(e) =>
                    setChecked(
                      e.target.checked ? [...checked, s.key] : checked.filter((k) => k !== s.key),
                    )
                  }
                />
              }
            />
          ))}
        </FormGroup>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>취소</Button>
        <Button variant="contained" onClick={() => onSave(checked)}>
          저장
        </Button>
      </DialogActions>
    </Dialog>
  );
}
