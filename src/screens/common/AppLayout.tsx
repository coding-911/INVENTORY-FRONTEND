import { AppBar, Box, Button, CircularProgress, Toolbar, Typography } from "@mui/material";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link, Navigate, Outlet, useLocation, useNavigate } from "react-router";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { Can } from "../../auth/can";
import { signedOut, useMe } from "../../auth/me";
import { INTEGRITY_PATH } from "../admin/integrity";
import { NotificationMenu } from "../admin/NotificationMenu";
import { REVIEWS_PATH } from "../admin/reviews";
import { ALLOCATIONS_PATH } from "../allocation/allocations";
import { CURRENCIES_PATH } from "../cost/currencies";
import { EQUIPMENT_PATH, PRE_CUTOVER_PATH } from "../equipment/equipment";
import { CLOSING_PATH } from "../inventory/closing";
import { OPENING_PATH, STOCK_PATH, TRANSACTIONS_PATH } from "../inventory/inventory";
import { STOCK_COUNTS_PATH } from "../inventory/stockCounts";
import { CATEGORIES_PATH } from "../product/categories";
import { PARTNERS_PATH } from "../partner/partners";
import { PRODUCTS_PATH } from "../product/products";
import { DELETED_DOCUMENTS_PATH, PROJECTS_PATH, TRADE_DOCUMENTS_PATH } from "../project/projects";
import { ROLES_PATH } from "../user/roles";
import { USERS_PATH } from "../user/users";
import { WAREHOUSES_PATH } from "../warehouse/warehouses";
import { PASSWORD_PATH } from "./paths";

/** 로그인한 뒤의 화면 틀. 로그인 전이면 S-01, 비밀번호를 바꿔야 하면 S-02로 보낸다. */
export function AppLayout() {
  const me = useMe();
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const logout = useMutation({
    mutationFn: async () => unwrap(await api.POST("/api/v1/user/logout")),
    onSettled: () => {
      signedOut(queryClient);
      void navigate("/login", { replace: true });
    },
  });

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

  return (
    <>
      <AppBar position="static">
        <Toolbar sx={{ gap: 1 }}>
          <Typography component={Link} to="/" sx={{ flexGrow: 1, color: "inherit" }}>
            재고관리
          </Typography>
          <Button color="inherit" component={Link} to={PROJECTS_PATH}>
            프로젝트
          </Button>
          <Button color="inherit" component={Link} to={TRADE_DOCUMENTS_PATH}>
            거래 문서
          </Button>
          <Button color="inherit" component={Link} to={ALLOCATIONS_PATH}>
            배정
          </Button>
          <Button color="inherit" component={Link} to={STOCK_PATH}>
            재고
          </Button>
          <Button color="inherit" component={Link} to={TRANSACTIONS_PATH}>
            처리 이력
          </Button>
          <Button color="inherit" component={Link} to={STOCK_COUNTS_PATH}>
            실사
          </Button>
          <Button color="inherit" component={Link} to={EQUIPMENT_PATH}>
            장비
          </Button>
          <Button color="inherit" component={Link} to={PRODUCTS_PATH}>
            제품
          </Button>
          <Button color="inherit" component={Link} to={PARTNERS_PATH}>
            거래처
          </Button>
          <Button color="inherit" component={Link} to={WAREHOUSES_PATH}>
            창고·위치
          </Button>
          <Button color="inherit" component={Link} to={CLOSING_PATH}>
            월 마감
          </Button>
          <Can need="AUDIT_VIEW">
            <Button color="inherit" component={Link} to={INTEGRITY_PATH}>
              정합성 점검
            </Button>
          </Can>
          <Can need="STOCK_ADJUST">
            <Button color="inherit" component={Link} to={OPENING_PATH}>
              초기 재고
            </Button>
            <Button color="inherit" component={Link} to={PRE_CUTOVER_PATH}>
              기준일 전 납품 장비
            </Button>
          </Can>
          <Can need="USER_MANAGE">
            <Button color="inherit" component={Link} to={USERS_PATH}>
              사용자 관리
            </Button>
            <Button color="inherit" component={Link} to={ROLES_PATH}>
              역할 관리
            </Button>
          </Can>
          <Can need="MASTER_MANAGE">
            <Button color="inherit" component={Link} to={CATEGORIES_PATH}>
              품목군 관리
            </Button>
            <Button color="inherit" component={Link} to={CURRENCIES_PATH}>
              통화 관리
            </Button>
          </Can>
          <Button color="inherit" component={Link} to={DELETED_DOCUMENTS_PATH}>
            삭제된 문서
          </Button>
          <Button color="inherit" component={Link} to={REVIEWS_PATH}>
            승인·확인
          </Button>
          <NotificationMenu />
          <Button color="inherit" component={Link} to={PASSWORD_PATH}>
            {me.data.name}
          </Button>
          <Button color="inherit" onClick={() => logout.mutate()} disabled={logout.isPending}>
            로그아웃
          </Button>
        </Toolbar>
      </AppBar>
      <Box component="main" sx={{ p: 3 }}>
        <Outlet />
      </Box>
    </>
  );
}
