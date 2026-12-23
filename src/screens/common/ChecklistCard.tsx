import { Box, Link, Stack, Typography } from "@mui/material";
import { useId, type ReactNode } from "react";
import { Link as RouterLink, type To } from "react-router";
import { CheckCircleIcon, ErrorIcon, InfoIcon } from "./icons";
import { RULED } from "./SubjectBar";
import { TOUCH_LINKS } from "../../theme";

export type ChecklistStatus = "ok" | "blocked" | "info";

export interface ChecklistRow {
  /** 줄이 바뀌어도 같은 줄로 그리게 하는 이름. 없으면 순서. */
  key?: string;
  status: ChecklistStatus;
  /** 줄 글. 링크가 여럿이면(실사 번호들) 글 안에 넣는다. */
  text: ReactNode;
  /** 줄 끝의 링크 하나("결과 보기" 등). */
  link?: { to: To; label: string };
}

/** 색만으로 뜻을 알리지 않게 아이콘마다 읽는 이름을 단다. */
const STATUS: Record<
  ChecklistStatus,
  { name: string; Icon: typeof CheckCircleIcon; color: "success" | "error" | "info" }
> = {
  ok: { name: "통과", Icon: CheckCircleIcon, color: "success" },
  blocked: { name: "막힘", Icon: ErrorIcon, color: "error" },
  info: { name: "안내", Icon: InfoIcon, color: "info" },
};

/**
 * 무엇이 막고 있는지 줄마다 보이는 구역(공통 부품 "체크리스트 카드"). 위를 선으로 나눈다. 월 마감의 "다음 마감"처럼 왜 못
 * 하는지와 어디서 풀지를 한곳에 모은다. 줄은 통과·막힘·안내 셋이고, 동작 버튼은 actions, 카드 아래 덧붙일 줄은 footer에 둔다.
 */
export function ChecklistCard({
  title,
  rows,
  actions,
  footer,
}: {
  title: ReactNode;
  rows: ChecklistRow[];
  actions?: ReactNode;
  footer?: ReactNode;
}) {
  const titleId = useId();
  return (
    // 제목이 카드의 이름이라 화면 읽기 프로그램·테스트가 영역으로 찾는다.
    <Box component="section" aria-labelledby={titleId} sx={{ ...RULED, pt: 2 }}>
      <Typography id={titleId} variant="h6" component="h2" sx={{ mb: 1 }}>
        {title}
      </Typography>
      <Box component="ul" sx={{ listStyle: "none", m: 0, p: 0 }}>
        {rows.map((row, index) => {
          const { name, Icon, color } = STATUS[row.status];
          return (
            <Box
              component="li"
              key={row.key ?? index}
              sx={{ display: "flex", gap: 1, alignItems: "flex-start", py: 0.5 }}
            >
              <Icon fontSize="small" color={color} titleAccess={name} sx={{ mt: "2px" }} />
              <Typography variant="body2" component="span" sx={TOUCH_LINKS}>
                {row.text}
                {row.link && (
                  <>
                    {" "}
                    <Link component={RouterLink} to={row.link.to}>
                      {row.link.label}
                    </Link>
                  </>
                )}
              </Typography>
            </Box>
          );
        })}
      </Box>
      {actions && (
        <Stack direction="row" spacing={1} sx={{ mt: 1.5, flexWrap: "wrap", rowGap: 1 }}>
          {actions}
        </Stack>
      )}
      {footer && (
        <Box sx={{ mt: 1.5, pt: 1.5, borderTop: 1, borderColor: "divider" }}>{footer}</Box>
      )}
    </Box>
  );
}
