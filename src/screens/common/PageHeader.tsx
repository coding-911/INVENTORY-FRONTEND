import { Box, Link as MuiLink, Stack, Tab, Tabs, Typography } from "@mui/material";
import { useEffect, type ReactNode } from "react";
import { Link, useLocation } from "react-router";
import { useMe } from "../../auth/me";
import { TOUCH_LINKS } from "../../theme";
import { bestMatch, visibleTabs, type PageTab } from "./menu";
import { GOING_BACK, useBack, useRecentVisit, type Back } from "./trail";

/**
 * 화면 머리 (docs/screens/components.md). 위에 돌아갈 곳 링크(목록은 보던 조건 그대로, 다른 상세에서 열었으면 그
 * 상세. trail.tsx), 제목(h1)과 그 옆 상태 칩, 아래 보조 줄,
 * 오른쪽에 동작 버튼. 동작은 주 동작 하나만 채운 버튼, 삭제·취소처럼 되돌리기 어려운 것은 빨간 테두리로
 * 두고 확인 대화상자를 거친다. 좁으면 동작 줄이 제목 아래로 내려간다. 브라우저 탭 제목도 바꾼다.
 */
export function PageHeader({
  title,
  name,
  back: home,
  status,
  views,
  meta,
  actions,
}: {
  title: ReactNode;
  /** 최근 본 것과 다른 상세의 "← " 링크에 쓸 이름. 제목만으로 어느 것인지 모를 때만 넘긴다. */
  name?: string;
  back?: Back;
  status?: ReactNode;
  /** 제목 옆에 두는 보기 전환(`ToggleButtonGroup`)이나 탭(`PageTabs`). */
  views?: ReactNode;
  meta?: ReactNode;
  actions?: ReactNode;
}) {
  const back = useBack(home);
  useRecentVisit(name ?? title, home);
  usePageTitle(title);

  return (
    <Box component="header" sx={{ mb: 2 }}>
      {back && (
        <MuiLink
          component={Link}
          to={back.to}
          state={GOING_BACK}
          variant="body2"
          underline="hover"
          sx={{
            overflowWrap: "anywhere",
            "@media (pointer: coarse)": {
              display: "inline-flex",
              minHeight: 44,
              alignItems: "center",
            },
          }}
        >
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
          {views && <Box sx={{ ml: 1, minWidth: 0, "& .MuiTabs-root": { mb: 0 } }}>{views}</Box>}
        </Stack>
        {actions && (
          <Stack direction="row" sx={{ gap: 1, flexWrap: "wrap", alignItems: "center" }}>
            {actions}
          </Stack>
        )}
      </Stack>
      {meta && (
        <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5, ...TOUCH_LINKS }}>
          {meta}
        </Typography>
      )}
    </Box>
  );
}

/**
 * 탭 줄 (예: 발주 입고 | 발주 없이 입고). 메뉴 하나가 여는 화면이 둘 이상일 때만 둔다. 탭마다 주소가 따로 있어 링크·새로고침·권한 검사가 화면
 * 단위로 그대로 된다. 권한 없는 탭은 숨기고, 보이는 탭이 하나뿐이면 탭 줄을 그리지 않는다. 좁으면 옆으로
 * 넘긴다.
 */
export function PageTabs({ label, tabs }: { label: string; tabs: PageTab[] }) {
  const { pathname } = useLocation();
  const visible = visibleTabs(useMe().data?.permissions ?? [], tabs);
  if (visible.length < 2) return null;
  const current = bestMatch(
    pathname,
    visible.map((t): [string, string[]] => [t.to, [t.to, ...(t.paths ?? [])]]),
  );
  return (
    <Tabs
      value={current ?? false}
      aria-label={label}
      variant="scrollable"
      scrollButtons="auto"
      allowScrollButtonsMobile
      sx={{ mb: 2 }}
    >
      {visible.map((t) => (
        <Tab key={t.to} label={t.label} value={t.to} component={Link} to={t.to} />
      ))}
    </Tabs>
  );
}

/** 브라우저 탭 제목. 글자가 아니면 바꾸지 않는다. 떠나면 되돌린다. */
export function usePageTitle(title: ReactNode) {
  useEffect(() => {
    if (typeof title !== "string") return;
    document.title = `${title} - INVENFOLD`;
    return () => {
      document.title = "INVENFOLD";
    };
  }, [title]);
}
