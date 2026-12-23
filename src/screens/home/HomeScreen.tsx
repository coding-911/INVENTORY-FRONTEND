import { Alert, Box, Button, List, ListItemText, Typography } from "@mui/material";
import { useId, type ReactNode } from "react";
import { useMe } from "../../auth/me";
import { formatQuantity } from "../common/lists";
import { PageHeader } from "../common/PageHeader";
import { QueryNotice } from "../common/QueryState";
import { readRecent } from "../common/trail";
import { FirstSteps } from "./FirstSteps";
import { useAttention } from "./home";
import { Overview } from "./Overview";
import { LinkRow, TOP_RULE } from "./parts";
import { WorkCards } from "./WorkCards";

/** 홈에 보이는 최근 본 것의 수. */
const RECENT_ROWS = 8;

/** S-10 홈. 처음 설정이 남았으면 맨 위에 처음 시작(MS2), 그다음 내 할 일 → 주의 → 최근 본 것 → 현황. 할 일이 먼저 보이고, 볼 것은 아래에 접어 둔다. */
export function HomeScreen() {
  const workId = useId();
  return (
    <Box>
      <PageHeader title="홈" />
      <FirstSteps />
      <Box component="section" aria-labelledby={workId}>
        <Typography id={workId} component="h2" variant="h6" sx={{ mb: 1 }}>
          내 할 일
        </Typography>
        <WorkCards />
      </Box>
      <Box
        sx={{
          display: "grid",
          columnGap: 3.5,
          rowGap: 3.75,
          mt: 3.5,
          gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 300px), 1fr))",
          alignItems: "start",
        }}
      >
        <AttentionList />
        <RecentList />
      </Box>
      <Overview />
    </Box>
  );
}

function Panel({ title, children }: { title: string; children: ReactNode }) {
  const headingId = useId();
  return (
    <Box component="section" aria-labelledby={headingId} sx={{ minWidth: 0 }}>
      <Typography id={headingId} component="h2" variant="h6" sx={{ mb: 1 }}>
        {title}
      </Typography>
      <Box sx={TOP_RULE}>{children}</Box>
    </Box>
  );
}

const ROW_HEIGHT = 38;
const note = { py: 1 };

/** 주의: 있는 것만 한 줄씩. 다 읽고 모두 0일 때만 없다고 한다(읽는 중이거나 못 읽은 것을 없는 것으로 보이지 않게). */
function AttentionList() {
  const all = useAttention();
  const found = all.filter((a) => a.count);
  const unread = all.filter((a) => a.count === undefined);
  const failed = unread.filter((a) => a.query.isError);
  const stale = all.find((a) => a.count !== undefined && a.query.isError);
  return (
    <Panel title="주의">
      {stale && (
        <Box sx={{ pt: 1 }}>
          <QueryNotice query={stale.query} />
        </Box>
      )}
      {found.length > 0 && (
        <List dense disablePadding>
          {found.map((a) => (
            <LinkRow key={a.label} to={a.to} minHeight={ROW_HEIGHT}>
              <ListItemText primary={a.label} sx={{ my: 0 }} />
              <Typography
                variant="body2"
                sx={{ flexShrink: 0, fontWeight: 700, fontVariantNumeric: "tabular-nums" }}
              >
                {a.detail ?? `${formatQuantity(a.count)}건`}
              </Typography>
            </LinkRow>
          ))}
        </List>
      )}
      {failed.length > 0 && (
        <Alert
          severity="error"
          sx={{ mt: 1 }}
          action={
            <Button color="inherit" onClick={() => failed.forEach((a) => void a.query.refetch())}>
              다시 시도
            </Button>
          }
        >
          확인하지 못했습니다: {failed.map((a) => a.label).join(", ")}
        </Alert>
      )}
      {unread.length > failed.length && (
        <Typography variant="body2" color="text.secondary" sx={note} aria-busy>
          확인하는 중입니다
        </Typography>
      )}
      {found.length === 0 && unread.length === 0 && (
        <Typography variant="body2" color="text.secondary" sx={note}>
          지금 챙길 것이 없습니다
        </Typography>
      )}
    </Panel>
  );
}

/** 최근 본 것: 이 브라우저에서 연 상세(trail.tsx). 하던 일로 바로 돌아간다. */
function RecentList() {
  const userId = useMe().data?.id ?? "";
  const recent = readRecent(userId).slice(0, RECENT_ROWS);
  return (
    <Panel title="최근 본 것">
      {recent.length === 0 ? (
        <Typography variant="body2" color="text.secondary" sx={note}>
          프로젝트·문서·장비 상세를 열면 여기에 남습니다
        </Typography>
      ) : (
        <List dense disablePadding>
          {recent.map((r) => (
            <LinkRow key={r.path} to={r.path} minHeight={ROW_HEIGHT}>
              <Typography variant="body2" color="text.secondary" sx={{ width: 64, flexShrink: 0 }}>
                {r.kind}
              </Typography>
              <ListItemText
                primary={r.title}
                sx={{ my: 0 }}
                slotProps={{ primary: { noWrap: true, sx: { fontWeight: 500 } } }}
              />
            </LinkRow>
          ))}
        </List>
      )}
    </Panel>
  );
}
