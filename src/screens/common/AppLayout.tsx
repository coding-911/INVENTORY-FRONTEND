import {
  AppBar,
  Box,
  Button,
  CircularProgress,
  Drawer,
  IconButton,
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
import { signedOut, useMe } from "../../auth/me";
import { NotificationMenu } from "../admin/NotificationMenu";
import { AccountIcon, MenuIcon } from "./icons";
import { PASSWORD_PATH } from "./paths";
import { QueryNotice } from "./QueryState";
import { SideMenu } from "./SideMenu";

const MENU_WIDTH = 232;

/**
 * 로그인한 뒤의 화면 틀: 위 막대(재고관리·알림·내 메뉴)와 왼쪽 메뉴. 900px 미만에서는 메뉴를 숨기고 ☰로
 * 연다. 로그인 전이면 S-01, 비밀번호를 바꿔야 하면 S-02로 보낸다. 내 정보를 읽은 뒤에는 다시 읽다 실패해도 화면을
 * 내리지 않고 한 줄로 알린다(넣던 값이 사라지지 않게).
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
  if (me.data === undefined) {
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
      key={me.data.id}
      userId={me.data.id ?? ""}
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
        <QueryNotice query={me}>
          <Outlet />
        </QueryNotice>
      </Box>
    </Box>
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
