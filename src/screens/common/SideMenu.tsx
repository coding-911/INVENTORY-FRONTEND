import {
  Badge,
  Box,
  Button,
  Checkbox,
  Collapse,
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
  SvgIcon,
  Typography,
} from "@mui/material";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { permits } from "../../auth/can";
import { COLOR } from "../../theme";
import { reviewsTitle, usePendingReviews } from "../admin/reviews";
import { dialogClose } from "./dialog";
import {
  bestMatch,
  defaultShortcutKeys,
  HOME,
  MENU_GROUPS,
  REVIEWS,
  SHORTCUTS,
  visibleEntries,
  type Shortcut,
} from "./menu";
import { FRESH_START } from "./trail";

/**
 * 짙은 초록 기둥 위의 메뉴 모양. 지금 화면의 줄은 상자 대신 분홍 글자와 왼쪽 끝에 접힌 종이 한 폭으로 가리킨다. 대화상자는
 * 이 상자 밖에 그려져 영향을 받지 않는다.
 */
const ON_GREEN = {
  overflowY: "auto",
  pb: 2,
  scrollbarWidth: "thin",
  scrollbarColor: "#4d6a60 transparent",
  "& .MuiListItemButton-root": {
    position: "relative",
    minHeight: 32,
    px: 2.5,
    py: 0.25,
    "&:hover, &.Mui-selected:hover": { bgcolor: "rgba(254, 253, 251, 0.08)" },
    "&.Mui-selected": {
      bgcolor: "transparent",
      color: "secondary.main",
      "& .MuiListItemText-primary": { fontWeight: 700 },
      "&::before": {
        content: '""',
        position: "absolute",
        left: 0,
        top: "calc(50% - 9px)",
        width: 9,
        height: 18,
        bgcolor: "secondary.main",
        clipPath: "polygon(0 0, 100% 22%, 100% 100%, 0 78%)",
      },
    },
    "&.Mui-focusVisible": {
      bgcolor: "transparent",
      outline: "2px solid",
      outlineColor: "secondary.main",
      outlineOffset: -2,
    },
  },
  "& .MuiListItemText-root": { my: 0 },
  "& .MuiListItemText-primary": { fontSize: "0.84375rem" },
  "& .MuiListSubheader-root": {
    px: 2.5,
    bgcolor: "transparent",
    color: COLOR.onGreen,
    fontWeight: 400,
  },
  "& .MuiListSubheader-root .MuiButton-root": {
    color: "inherit",
    px: 0,
    textDecoration: "underline",
    textUnderlineOffset: 3,
    "&.Mui-focusVisible": { outlineColor: "currentColor" },
  },
  "& .MuiDivider-root": { mx: 2.5, borderColor: "rgba(254, 253, 251, 0.18)" },
} as const;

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

const groupsKey = (userId: string) => `menu.groups.${userId}`;

interface SavedGroups {
  /** 사람이 직접 접고 편 그룹. 저절로 펼친 것은 넣지 않는다. */
  open: Record<string, boolean>;
  /** 마지막으로 접거나 편 화면. 이 화면에서 접은 그룹은 메뉴를 다시 그려도 접어 둔다. */
  at?: string;
}

/** 저장한 그룹 상태. 저장한 적이 없거나 읽지 못하면 비어 있다(기본값을 쓴다). */
function readGroups(userId: string): SavedGroups {
  try {
    const value = JSON.parse(localStorage.getItem(groupsKey(userId)) ?? "null") as {
      open?: unknown;
      at?: unknown;
    } | null;
    const open = Object.entries(value?.open ?? {}).filter(
      (e): e is [string, boolean] => typeof e[1] === "boolean",
    );
    return {
      open: Object.fromEntries(open),
      at: typeof value?.at === "string" ? value.at : undefined,
    };
  } catch {
    return { open: {} };
  }
}

/** 메뉴를 처음 그릴 때 펼칠 그룹. 지금 화면이 든 그룹은 이 화면에서 접은 것이 아니면 펼친다. */
function initialOpen(userId: string, pathname: string, current: string | undefined) {
  const saved = readGroups(userId);
  return Object.fromEntries(
    MENU_GROUPS.map(({ key, openByDefault }) => {
      const open = saved.open[key] ?? !!openByDefault;
      const keptClosed = saved.open[key] === false && saved.at === pathname;
      return [key, open || (key === current && !keptClosed)];
    }),
  );
}

/** 메뉴 상자 안에서 el이 다 보일 만큼만 스크롤한다. 이미 보이면 움직이지 않고, 상자보다 길면 윗줄부터 보인다. */
function reveal(box: HTMLElement | null, el: HTMLElement | null) {
  if (!box || !el) return;
  const outer = box.getBoundingClientRect();
  const inner = el.getBoundingClientRect();
  const above = inner.top - outer.top;
  const below = inner.bottom - outer.bottom;
  if (above < 0) box.scrollTop += above;
  else if (below > 0) box.scrollTop += Math.min(below, above);
}

/**
 * 왼쪽 메뉴: 승인·확인 대기함(모두, 늘 맨 위. APPROVE가 없으면 "내 요청") + 바로가기(자주 하는 처리 화면, 사람마다 브라우저에 저장, 처음엔 권한으로 정함)와 "모든
 * 처리" + 홈 + 접고 펴는 목록 화면 그룹(docs/screens/screen-list.md 3절). 보이는 줄이 없는 그룹은 숨긴다.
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
  const [choosing, setChoosing] = useState(false);
  const pending = usePendingReviews().data?.totalCount ?? 0;
  const canApprove = permissions.includes("APPROVE");
  const choices = SHORTCUTS.filter((s) => permits(permissions, s));
  const keys = saved ?? defaultShortcutKeys(permissions);
  const shortcuts = choices.filter((s) => keys.includes(s.key));
  const groups = MENU_GROUPS.map((group) => ({
    ...group,
    entries: visibleEntries(permissions, group).map((e) => ({
      ...e,
      id: `g:${group.key}:${e.to}`,
    })),
  })).filter((group) => group.entries.length > 0);
  const active = bestMatch(pathname, [
    ["review", [REVIEWS.to]],
    ...shortcuts.map((s): [string, string[]] => [`s:${s.key}`, [s.to, ...(s.paths ?? [])]]),
    // 같은 탭 줄의 화면: 자기 주소인 바로가기가 위에서 먼저 이기고, 없으면 켜 둔 것 중 첫 바로가기가 강조된다.
    ...shortcuts.map((s): [string, string[]] => [`s:${s.key}`, s.siblings ?? []]),
    ["home", [HOME.to]],
    ...groups.flatMap((g) => g.entries.map((e): [string, string[]] => [e.id, e.paths])),
  ]);
  const current = groups.find((g) => g.entries.some((e) => e.id === active))?.key;

  const [openGroups, setOpenGroups] = useState(() => initialOpen(userId, pathname, current));
  // 다른 화면으로 옮기면 그 화면이 든 그룹을 펼친다. 같은 화면에서는 사람이 접은 대로 둔다.
  const [seenPath, setSeenPath] = useState(pathname);
  if (seenPath !== pathname) {
    setSeenPath(pathname);
    if (current && !openGroups[current]) setOpenGroups({ ...openGroups, [current]: true });
  }

  // 지금 화면의 줄이 메뉴 아래로 밀려 있으면 보이는 데까지 내린다(좁은 화면에서 메뉴를 열 때도). 펼치는 중인 그룹은 다 펼친 뒤에.
  const box = useRef<HTMLDivElement>(null);
  const currentItem = useRef<HTMLLIElement>(null);
  useEffect(() => reveal(box.current, currentItem.current), [active]);

  function toggle(key: string) {
    const open = !openGroups[key];
    setOpenGroups({ ...openGroups, [key]: open });
    const next: SavedGroups = {
      open: { ...readGroups(userId).open, [key]: open },
      at: pathname,
    };
    try {
      localStorage.setItem(groupsKey(userId), JSON.stringify(next));
    } catch {
      // 저장하지 못해도 이번 화면에서는 바뀐다.
    }
  }

  function save(next: string[]) {
    setSaved(next);
    setEditing(false);
    try {
      localStorage.setItem(shortcutsKey(userId), JSON.stringify(next));
    } catch {
      // 저장하지 못해도 이번 화면에서는 바뀐다.
    }
  }

  const item = (
    id: string,
    label: string,
    to: string,
    { badge, name, indent }: { badge?: ReactNode; name?: string; indent?: boolean } = {},
  ) => (
    <ListItem key={id} ref={active === id ? currentItem : undefined} disablePadding>
      <ListItemButton
        component={Link}
        to={to}
        state={FRESH_START}
        aria-label={name}
        selected={active === id}
        aria-current={active === id ? "page" : undefined}
        onClick={onNavigate}
        sx={indent ? { "&.MuiListItemButton-root": { pl: 4 } } : undefined}
      >
        <ListItemText primary={label} />
        {badge}
      </ListItemButton>
    </ListItem>
  );

  return (
    <Box ref={box} sx={ON_GREEN}>
      <List dense>
        {item("review", reviewsTitle(canApprove), REVIEWS.to, {
          // 숫자가 무엇인지 권한에 따라 다르다: APPROVE면 처리할 요청, 아니면 내가 낸 요청 중 기다리는 것.
          name:
            pending > 0
              ? `${reviewsTitle(canApprove)}, ${canApprove ? "처리할 요청" : "대기"} ${pending}건`
              : undefined,
          badge: pending > 0 && (
            <Badge
              aria-hidden
              badgeContent={pending}
              max={99}
              // 내가 처리할 수 있는 요청(APPROVE)이면 굵게, 내가 낸 요청이 기다리는 중이면 보통 글자.
              sx={{
                "& .MuiBadge-badge": {
                  position: "static",
                  transform: "none",
                  p: 0,
                  minWidth: 0,
                  fontSize: "0.84375rem",
                  fontWeight: canApprove ? 700 : 400,
                },
              }}
            />
          ),
        })}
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
              sx={{ px: 2.5, py: 0.5, color: COLOR.onGreen }}
            >
              자주 하는 일을 편집으로 넣어 두세요.
            </Typography>
          )}
          <ListItem disablePadding>
            <ListItemButton
              component="button"
              aria-haspopup="dialog"
              onClick={() => setChoosing(true)}
            >
              <ListItemText primary="모든 처리…" />
            </ListItemButton>
          </ListItem>
        </List>
      )}
      <Divider />
      <List dense aria-label="메뉴">
        {item("home", HOME.label, HOME.to)}
        {groups.map((group) => {
          const open = !!openGroups[group.key];
          const headId = `menu-group-${group.key}`;
          // 접은 그룹에 지금 화면이 있으면 그 줄 대신 머리를 강조한다.
          const hidesCurrent = !open && group.key === current;
          return (
            <ListItem key={group.key} disablePadding sx={{ display: "block" }}>
              <ListItemButton
                component="button"
                id={headId}
                aria-expanded={open}
                aria-controls={open ? `${headId}-list` : undefined}
                aria-current={hidesCurrent ? "true" : undefined}
                selected={hidesCurrent}
                onClick={() => toggle(group.key)}
                sx={{ width: "100%" }}
              >
                <ListItemText
                  primary={group.label}
                  slotProps={{ primary: { sx: { fontWeight: 700 } } }}
                />
                <ExpandIcon open={open} />
              </ListItemButton>
              {/* 접은 줄은 화면에서 빼서 Tab으로도 가지 않게 한다. */}
              <Collapse
                in={open}
                unmountOnExit
                onEntered={(list) => {
                  reveal(box.current, list);
                  if (group.key === current) reveal(box.current, currentItem.current);
                }}
              >
                <List dense disablePadding id={`${headId}-list`} aria-labelledby={headId}>
                  {group.entries.map((e) => item(e.id, e.label, e.to, { indent: true }))}
                </List>
              </Collapse>
            </ListItem>
          );
        })}
      </List>
      <ShortcutDialog
        open={editing}
        choices={choices}
        keys={shortcuts.map((s) => s.key)}
        onClose={() => setEditing(false)}
        onSave={save}
      />
      <AllActionsDialog
        open={choosing}
        choices={choices}
        onClose={() => setChoosing(false)}
        onChoose={() => {
          setChoosing(false);
          onNavigate();
        }}
      />
    </Box>
  );
}

function ExpandIcon({ open }: { open: boolean }) {
  return (
    <SvgIcon fontSize="small" sx={{ transform: open ? "rotate(180deg)" : undefined }}>
      <path d="M16.59 8.59 12 13.17 7.41 8.59 6 10l6 6 6-6z" />
    </SvgIcon>
  );
}

/** 할 수 있는 처리를 모두 모아 보이는 대화상자. 고르면 닫고 그 화면으로 간다. */
function AllActionsDialog({
  open,
  choices,
  onClose,
  onChoose,
}: {
  open: boolean;
  choices: Shortcut[];
  onClose: () => void;
  onChoose: () => void;
}) {
  const names = [...new Set(choices.map((s) => s.group))];
  return (
    <Dialog open={open} onClose={onClose} aria-labelledby="all-actions-title" fullWidth>
      <DialogTitle id="all-actions-title">모든 처리</DialogTitle>
      <DialogContent
        sx={{ display: "grid", gridTemplateColumns: { sm: "1fr 1fr" }, alignItems: "start" }}
      >
        {names.map((name, index) => (
          <List
            key={name}
            dense
            aria-labelledby={`all-actions-${index}`}
            subheader={
              <ListSubheader
                id={`all-actions-${index}`}
                component="div"
                sx={{ lineHeight: "36px", position: "static" }}
              >
                {name}
              </ListSubheader>
            }
          >
            {choices
              .filter((s) => s.group === name)
              .map((s) => (
                <ListItem key={s.key} disablePadding>
                  <ListItemButton component={Link} to={s.to} state={FRESH_START} onClick={onChoose}>
                    <ListItemText primary={s.label} />
                  </ListItemButton>
                </ListItem>
              ))}
          </List>
        ))}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>닫기</Button>
      </DialogActions>
    </Dialog>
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
