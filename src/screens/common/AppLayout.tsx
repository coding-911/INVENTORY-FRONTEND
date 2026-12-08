import {
  AppBar,
  Box,
  Button,
  CircularProgress,
  Collapse,
  Drawer,
  IconButton,
  List,
  ListItemButton,
  ListItemText,
  ListSubheader,
  Menu,
  MenuItem as MuiMenuItem,
  Toolbar,
  Typography,
  useMediaQuery,
  useTheme,
} from "@mui/material";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link, Navigate, Outlet, useLocation, useNavigate } from "react-router";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import type { Permission } from "../../auth/can";
import { signedOut, useMe } from "../../auth/me";
import { NotificationMenu } from "../admin/NotificationMenu";
import { AccountIcon, ExpandLessIcon, ExpandMoreIcon, MenuIcon } from "./icons";
import { activeItem, MENU_GROUPS, TOP_ITEMS, type MenuItem } from "./menu";
import { PASSWORD_PATH } from "./paths";

const MENU_WIDTH = 232;
const COLLAPSED_KEY = "menu.collapsed";

/**
 * 로그인한 뒤의 화면 틀: 위 막대(재고관리·알림·내 메뉴)와 왼쪽 메뉴. 900px 미만에서는 메뉴를 숨기고 ☰로
 * 연다. 로그인 전이면 S-01, 비밀번호를 바꿔야 하면 S-02로 보낸다.
 */
export function AppLayout() {
  const me = useMe();
  const location = useLocation();
  const theme = useTheme();
  // matchMedia가 없는 화면 테스트(jsdom)에서는 넓은 화면으로 본다.
  const wide = useMediaQuery(theme.breakpoints.up("md"), { defaultMatches: true, noSsr: true });
  const [menuOpen, setMenuOpen] = useState(false);

  if (me.isPending) {
    return <CircularProgress sx={{ m: 4 }} />;
  }
  if (me.isError) {
    return <Typography sx={{ m: 4 }}>내 정보를 불러오지 못했습니다. 새로고침해 주세요.</Typography>;
  }
  if (!me.data) {
    return <Navigate to="/login" replace />;
  }
  if (me.data.mustChangePassword && location.pathname !== PASSWORD_PATH) {
    return <Navigate to={PASSWORD_PATH} replace />;
  }

  const nav = (
    <SideMenu
      permissions={me.data.permissions ?? []}
      pathname={location.pathname}
      onNavigate={() => setMenuOpen(false)}
    />
  );

  return (
    <Box sx={{ display: "flex", minHeight: "100vh" }}>
      <Box
        component="a"
        href="#main"
        sx={{
          position: "absolute",
          left: -9999,
          zIndex: (t) => t.zIndex.tooltip,
          "&:focus": { left: 8, top: 8, p: 1, bgcolor: "background.paper" },
        }}
      >
        본문으로 건너뛰기
      </Box>
      <AppBar position="fixed" sx={{ zIndex: (t) => t.zIndex.drawer + 1 }}>
        <Toolbar variant="dense" sx={{ gap: 1 }}>
          {!wide && (
            <IconButton
              color="inherit"
              edge="start"
              aria-label="메뉴 열기"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen(true)}
            >
              <MenuIcon />
            </IconButton>
          )}
          <Typography
            component={Link}
            to="/"
            sx={{ flexGrow: 1, color: "inherit", textDecoration: "none", fontWeight: 600 }}
          >
            재고관리
          </Typography>
          <NotificationMenu />
          <UserMenu name={me.data.name ?? ""} loginId={me.data.loginId ?? ""} />
        </Toolbar>
      </AppBar>
      <Box component="nav" aria-label="주 메뉴" sx={{ width: { md: MENU_WIDTH }, flexShrink: 0 }}>
        {wide ? (
          <Drawer
            variant="permanent"
            slotProps={{ paper: { sx: { width: MENU_WIDTH } } }}
            sx={{ "& .MuiDrawer-paper": { boxSizing: "border-box" } }}
          >
            <Toolbar variant="dense" />
            {nav}
          </Drawer>
        ) : (
          <Drawer
            variant="temporary"
            open={menuOpen}
            onClose={() => setMenuOpen(false)}
            slotProps={{ paper: { sx: { width: MENU_WIDTH } } }}
          >
            {/* 위 막대가 메뉴 위에 있어 그 높이만큼 비운다. */}
            <Toolbar variant="dense" />
            {nav}
          </Drawer>
        )}
      </Box>
      <Box component="main" id="main" sx={{ flexGrow: 1, minWidth: 0, p: { xs: 2, md: 3 } }}>
        <Toolbar variant="dense" />
        <Outlet />
      </Box>
    </Box>
  );
}

function allowed(permissions: string[], need: Permission | Permission[] | undefined): boolean {
  if (!need) return true;
  return (Array.isArray(need) ? need : [need]).every((p) => permissions.includes(p));
}

function readCollapsed(): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(COLLAPSED_KEY) ?? "[]");
    return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return [];
  }
}

/** 왼쪽 메뉴. 묶음은 접고 펼 수 있고(브라우저에 기억), 지금 화면이 든 묶음은 늘 펼친다. */
function SideMenu({
  permissions,
  pathname,
  onNavigate,
}: {
  permissions: string[];
  pathname: string;
  onNavigate: () => void;
}) {
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const active = activeItem(pathname);

  function toggle(label: string) {
    const next = collapsed.includes(label)
      ? collapsed.filter((l) => l !== label)
      : [...collapsed, label];
    setCollapsed(next);
    try {
      localStorage.setItem(COLLAPSED_KEY, JSON.stringify(next));
    } catch {
      // 저장하지 못해도 이번 화면에서는 접힌다.
    }
  }

  const item = (it: MenuItem, nested: boolean) => (
    <ListItemButton
      key={it.to}
      component={Link}
      to={it.to}
      selected={it === active}
      aria-current={it === active ? "page" : undefined}
      onClick={onNavigate}
      sx={{ pl: nested ? 3 : 2, py: 0.5 }}
    >
      <ListItemText primary={it.label} />
    </ListItemButton>
  );

  return (
    <List dense sx={{ overflowY: "auto" }}>
      {TOP_ITEMS.filter((it) => allowed(permissions, it.need)).map((it) => item(it, false))}
      {MENU_GROUPS.map((group) => {
        const items = group.items.filter((it) => allowed(permissions, it.need));
        if (items.length === 0) return null;
        const holdsActive = !!active && items.includes(active);
        const open = holdsActive || !collapsed.includes(group.label);
        const listId = `menu-group-${group.label}`;
        return (
          <Box component="li" key={group.label} sx={{ listStyle: "none" }}>
            <ListItemButton
              onClick={() => toggle(group.label)}
              disabled={holdsActive}
              aria-expanded={open}
              aria-controls={listId}
              sx={{ py: 0.5, mt: 1, "&.Mui-disabled": { opacity: 1 } }}
            >
              <ListItemText
                primary={group.label}
                slotProps={{
                  primary: { sx: { fontWeight: 600, color: "text.secondary" } },
                }}
              />
              {!holdsActive &&
                (open ? (
                  <ExpandLessIcon fontSize="small" color="action" />
                ) : (
                  <ExpandMoreIcon fontSize="small" color="action" />
                ))}
            </ListItemButton>
            <Collapse in={open}>
              <List dense disablePadding id={listId} aria-label={group.label}>
                {items.map((it) => item(it, true))}
              </List>
            </Collapse>
          </Box>
        );
      })}
    </List>
  );
}

/**
 * 내 계정 메뉴: 사람 아이콘 + 내 이름(누구로 로그인했는지 보이게). 열면 이름·로그인 ID, 비밀번호 변경(S-02)·로그아웃.
 */
function UserMenu({ name, loginId }: { name: string; loginId: string }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const logout = useMutation({
    mutationFn: async () => unwrap(await api.POST("/api/v1/user/logout")),
    onSettled: () => {
      signedOut(queryClient);
      void navigate("/login", { replace: true });
    },
  });

  return (
    <>
      <Button
        color="inherit"
        startIcon={<AccountIcon />}
        aria-label={`내 계정 ${name}`}
        aria-haspopup="menu"
        aria-expanded={!!anchor}
        onClick={(e) => setAnchor(e.currentTarget)}
      >
        {name}
      </Button>
      <Menu
        anchorEl={anchor}
        open={!!anchor}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
        transformOrigin={{ vertical: "top", horizontal: "right" }}
      >
        {/* 고를 수 없는 머리. ListSubheader는 메뉴의 첫 초점·키보드 이동에서 빠진다. */}
        <ListSubheader
          sx={{
            position: "static",
            lineHeight: 1.5,
            pt: 0.5,
            pb: 1,
            mb: 1,
            borderBottom: 1,
            borderColor: "divider",
          }}
        >
          <Typography variant="body2" color="text.primary" sx={{ fontWeight: 600 }}>
            {name}
          </Typography>
          <Typography variant="caption">{loginId}</Typography>
        </ListSubheader>
        <MuiMenuItem component={Link} to={PASSWORD_PATH} onClick={() => setAnchor(null)}>
          비밀번호 변경
        </MuiMenuItem>
        <MuiMenuItem
          disabled={logout.isPending}
          onClick={() => {
            setAnchor(null);
            logout.mutate();
          }}
        >
          로그아웃
        </MuiMenuItem>
      </Menu>
    </>
  );
}
