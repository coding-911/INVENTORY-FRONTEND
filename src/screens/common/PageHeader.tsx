import { Box, Link as MuiLink, Stack, Tab, Tabs, Typography } from "@mui/material";
import { useEffect, type ReactNode } from "react";
import { Link, useLocation } from "react-router";
import { useMe } from "../../auth/me";
import type { Permission } from "../../auth/can";

/**
 * 화면 머리 (docs/screens/components.md). 위에 돌아갈 목록 링크, 제목(h1)과 그 옆 상태 칩, 아래 보조 줄,
 * 오른쪽에 동작 버튼. 동작은 주 동작 하나만 채운 버튼, 삭제·취소처럼 되돌리기 어려운 것은 빨간 테두리로
 * 두고 확인 대화상자를 거친다. 좁으면 동작 줄이 제목 아래로 내려간다. 브라우저 탭 제목도 바꾼다.
 */
export function PageHeader({
  title,
  back,
  status,
  meta,
  actions,
}: {
  title: ReactNode;
  back?: { to: string; label: string };
  status?: ReactNode;
  meta?: ReactNode;
  actions?: ReactNode;
}) {
  useEffect(() => {
    if (typeof title !== "string") return;
    document.title = `${title} - 재고관리`;
    return () => {
      document.title = "재고관리";
    };
  }, [title]);

  return (
    <Box component="header" sx={{ mb: 2 }}>
      {back && (
        <MuiLink component={Link} to={back.to} variant="body2" underline="hover">
          ← {back.label}
        </MuiLink>
      )}
      <Stack
        direction="row"
        sx={{ mt: back ? 0.5 : 0, alignItems: "center", flexWrap: "wrap", columnGap: 2, rowGap: 1 }}
      >
        <Stack
          direction="row"
          spacing={1}
          sx={{ alignItems: "center", flexGrow: 1, minWidth: 0, flexWrap: "wrap" }}
        >
          <Typography variant="h5" component="h1" sx={{ overflowWrap: "anywhere" }}>
            {title}
          </Typography>
          {status}
        </Stack>
        {actions && (
          <Stack direction="row" sx={{ gap: 1, flexWrap: "wrap", alignItems: "center" }}>
            {actions}
          </Stack>
        )}
      </Stack>
      {meta && (
        <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
          {meta}
        </Typography>
      )}
    </Box>
  );
}

export interface PageTab {
  label: string;
  to: string;
  need?: Permission | Permission[];
}

/**
 * 한 메뉴 안의 탭 (예: 제품 | 품목군). 탭마다 주소가 따로 있어 링크·새로고침·권한 검사가 화면 단위로
 * 그대로 된다. 권한 없는 탭은 숨기고, 보이는 탭이 하나뿐이면 탭 줄을 그리지 않는다.
 */
export function PageTabs({ label, tabs }: { label: string; tabs: PageTab[] }) {
  const { pathname } = useLocation();
  const permissions = useMe().data?.permissions ?? [];
  const visible = tabs.filter(
    (t) =>
      !t.need || (Array.isArray(t.need) ? t.need : [t.need]).every((p) => permissions.includes(p)),
  );
  if (visible.length < 2) return null;
  const current = visible
    .filter((t) => pathname === t.to || pathname.startsWith(`${t.to}/`))
    .sort((a, b) => b.to.length - a.to.length)[0];
  return (
    <Tabs
      value={current?.to ?? false}
      aria-label={label}
      sx={{ mb: 2, borderBottom: 1, borderColor: "divider" }}
    >
      {visible.map((t) => (
        <Tab key={t.to} label={t.label} value={t.to} component={Link} to={t.to} />
      ))}
    </Tabs>
  );
}
