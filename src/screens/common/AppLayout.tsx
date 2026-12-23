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
import { useEffect, useRef, useState, type MouseEvent } from "react";
import { Link, Navigate, Outlet, useLocation, useNavigationType } from "react-router";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { signedOut, useMe, usePermissionsChanged } from "../../auth/me";
import { NotificationMenu } from "../admin/NotificationMenu";
import { GlobalSearch } from "./GlobalSearch";
import { AccountIcon, MenuIcon } from "./icons";
import { LeaveDialog, LeaveGuardProvider, useAnyDirty } from "./leave";
import { NoticeProvider, useNotice } from "./notice";
import { PASSWORD_PATH } from "./paths";
import { Logo } from "./Logo";
import { QueryNotice } from "./QueryState";
import { SideMenu } from "./SideMenu";
import { KeptProvider } from "./kept";
import { TrailProvider } from "./trail";

const MENU_WIDTH = 216;

const MENU_PAPER = {
  boxSizing: "border-box",
  width: MENU_WIDTH,
  border: 0,
  bgcolor: "primary.main",
  color: "primary.contrastText",
} as const;

/**
 * 로그인한 뒤의 화면 틀: 위 막대(로고·어디서든 검색·알림·내 메뉴)와 왼쪽 메뉴. 900px 미만에서는 메뉴를 숨기고 ☰로
 * 연다. 로그인 전이면 S-01, 비밀번호를 바꿔야 하면 S-02로 보낸다. 내 정보를 읽은 뒤에는 다시 읽다 실패해도 화면을
 * 내리지 않고 한 줄로 알린다(넣던 값이 사라지지 않게).
 *
 * 저장하지 않은 값을 두고 떠날 때 묻기(LeaveGuardProvider)와 끝난 일 알림(NoticeProvider)도 여기에 하나씩 둔다.
 */
export function AppLayout() {
  return (
    <LeaveGuardProvider>
      <NoticeProvider>
        <Frame />
      </NoticeProvider>
    </LeaveGuardProvider>
  );
}

/**
 * 다른 화면으로 가면 맨 위에서 열고 초점을 본문으로 옮긴다. 그대로 두면 긴 목록에서 연 상세가 중간부터 보이고, 초점은
 * 메뉴나 없어진 링크에 남는다. 새 화면이 스스로 초점을 준 칸이 있으면 초점은 그대로 둔다. 뒤로·앞으로 가면 브라우저가 보던
 * 자리로 되돌리므로 스크롤을 건드리지 않고, 검색 조건만 바뀐 것은 같은 화면이라 아무것도 하지 않는다.
 */
function useScreenStart() {
  const { pathname } = useLocation();
  const type = useNavigationType();
  const main = useRef<HTMLElement>(null);
  const last = useRef(pathname);
  useEffect(() => {
    if (last.current === pathname) return;
    last.current = pathname;
    if (type !== "POP") window.scrollTo(0, 0);
    if (!main.current?.contains(document.activeElement)) {
      main.current?.focus({ preventScroll: true });
    }
  }, [pathname, type]);
  return main;
}

function Frame() {
  const me = useMe();
  const location = useLocation();
  const main = useScreenStart();
  const theme = useTheme();
  // matchMedia가 없는 화면 테스트(jsdom)에서는 넓은 화면으로 본다.
  const wide = useMediaQuery(theme.breakpoints.up("md"), { defaultMatches: true, noSsr: true });
  const [menuOpen, setMenuOpen] = useState(false);
  const notify = useNotice();
  usePermissionsChanged(me.data, () => notify({ message: "권한이 바뀌어 메뉴를 새로 그렸습니다" }));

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
        onClick={(event: MouseEvent) => {
          // 주소에 #main을 붙이면 라우터 밖에서 기록이 쌓여, 뒤로 갈 때 넣던 값이 있는지 묻지 못한다.
          event.preventDefault();
          main.current?.focus();
        }}
        sx={{
          position: "absolute",
          left: -9999,
          zIndex: (t) => t.zIndex.tooltip,
          "&:focus": { left: 8, top: 8, p: 1, bgcolor: "background.paper" },
        }}
      >
        본문으로 건너뛰기
      </Box>
      {/* 인쇄할 때는 본문만 찍는다(피킹 리스트·실사표). */}
      {/* 넓은 화면에서는 로고 자리까지만 초록이라 왼쪽 메뉴와 한 기둥으로 이어지고, 나머지는 본문과 같은 종이다. */}
      <AppBar
        position="fixed"
        color="transparent"
        sx={{
          zIndex: (t) => t.zIndex.drawer + 1,
          displayPrint: "none",
          color: wide ? "text.primary" : "primary.contrastText",
          background: (t) =>
            wide
              ? `linear-gradient(to right, ${t.palette.primary.main} ${MENU_WIDTH}px, ${t.palette.background.default} ${MENU_WIDTH}px)`
              : t.palette.primary.main,
          "& .MuiButtonBase-root.Mui-focusVisible": { outlineColor: "currentColor" },
        }}
      >
        <Toolbar
          variant="dense"
          disableGutters
          sx={{ gap: 1, pl: { xs: 2, md: 0 }, pr: { xs: 2, md: 3.5 } }}
        >
          {!wide && (
            <IconButton
              color="inherit"
              edge="start"
              aria-label={menuOpen ? "메뉴 닫기" : "메뉴 열기"}
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen(!menuOpen)}
            >
              <MenuIcon />
            </IconButton>
          )}
          <Typography
            component={Link}
            to="/"
            sx={{
              flex: { xs: "1 1 0", md: `0 0 ${MENU_WIDTH}px` },
              pl: { md: 2.5 },
              height: 48,
              display: "flex",
              alignItems: "center",
              mr: { md: 2.5 },
              whiteSpace: "nowrap",
              color: "primary.contrastText",
              textDecoration: "none",
              "&:focus-visible": { outline: "2px solid currentColor", outlineOffset: -4 },
            }}
          >
            <Logo />
          </Typography>
          <GlobalSearch wide={wide} />
          <Box sx={{ ml: "auto", display: "flex", gap: 1 }}>
            <NotificationMenu />
            <UserMenu name={me.data.name ?? ""} loginId={me.data.loginId ?? ""} />
          </Box>
        </Toolbar>
      </AppBar>
      <Box
        component="nav"
        aria-label="주 메뉴"
        sx={{ width: { md: MENU_WIDTH }, flexShrink: 0, displayPrint: "none" }}
      >
        {wide ? (
          <Drawer variant="permanent" slotProps={{ paper: { sx: MENU_PAPER } }}>
            <Toolbar variant="dense" />
            {nav}
          </Drawer>
        ) : (
          <Drawer
            variant="temporary"
            open={menuOpen}
            onClose={() => setMenuOpen(false)}
            slotProps={{ paper: { sx: MENU_PAPER } }}
          >
            {/* 위 막대가 메뉴 위에 있어 그 높이만큼 비운다. */}
            <Toolbar variant="dense" />
            {nav}
          </Drawer>
        )}
      </Box>
      <Box
        component="main"
        id="main"
        ref={main}
        tabIndex={-1}
        sx={{
          flexGrow: 1,
          minWidth: 0,
          px: { xs: 2, md: 3.5 },
          py: { xs: 2, md: 1.5 },
          "@media print": { p: 0 },
          "&:focus": { outline: "none" },
        }}
      >
        <Toolbar variant="dense" sx={{ displayPrint: "none" }} />
        <QueryNotice query={me}>
          <TrailProvider
            userId={me.data.id ?? ""}
            canApprove={!!me.data.permissions?.includes("APPROVE")}
          >
            <KeptProvider>
              <Outlet />
            </KeptProvider>
          </TrailProvider>
        </QueryNotice>
      </Box>
    </Box>
  );
}

/**
 * 내 계정 메뉴: 사람 아이콘 + 내 이름(누구로 로그인했는지 보이게). 열면 이름·로그인 ID, 비밀번호 변경(S-02)·로그아웃.
 */
function UserMenu({ name, loginId }: { name: string; loginId: string }) {
  const queryClient = useQueryClient();
  const anyDirty = useAnyDirty();
  const [asking, setAsking] = useState(false);
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const logout = useMutation({
    mutationFn: async () => unwrap(await api.POST("/api/v1/user/logout")),
    // 내 정보가 비면 화면 틀이 S-01로 보낸다.
    onSettled: () => signedOut(queryClient),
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
            if (anyDirty()) setAsking(true);
            else logout.mutate();
          }}
        >
          로그아웃
        </MuiMenuItem>
      </Menu>
      <LeaveDialog
        open={asking}
        onLeave={() => {
          setAsking(false);
          logout.mutate();
        }}
        onStay={() => setAsking(false)}
      />
    </>
  );
}
