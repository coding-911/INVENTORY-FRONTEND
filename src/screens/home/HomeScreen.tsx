import {
  Alert,
  Box,
  Button,
  List,
  ListItem,
  ListItemButton,
  ListItemText,
  Paper,
  Typography,
} from "@mui/material";
import { useId, type ReactNode } from "react";
import { Link } from "react-router";
import { useMe } from "../../auth/me";
import { formatQuantity } from "../common/lists";
import { PageHeader } from "../common/PageHeader";
import { QueryNotice } from "../common/QueryState";
import { readRecent } from "../common/trail";
import { FirstSteps } from "./FirstSteps";
import { useAttention } from "./home";
import { Overview } from "./Overview";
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
          gap: 2,
          mt: 4,
          gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 360px), 1fr))",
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
      <Paper variant="outlined">{children}</Paper>
    </Box>
  );
}

const note = { px: 2, py: 1.5 };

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
        <Box sx={{ px: 2, pt: 1 }}>
          <QueryNotice query={stale.query} />
        </Box>
      )}
      {found.length > 0 && (
        <List dense disablePadding>
          {found.map((a) => (
            <ListItem key={a.label} disablePadding>
              <ListItemButton component={Link} to={a.to}>
                <ListItemText primary={a.label} />
                <Typography
                  variant="body2"
                  sx={{
                    ml: 1,
                    flexShrink: 0,
                    fontWeight: 600,
                    color: "warning.main",
                    fontVariantNumeric: "tabular-nums",
                  }}
                >
                  {a.detail ?? `${formatQuantity(a.count)}건`}
                </Typography>
              </ListItemButton>
            </ListItem>
          ))}
        </List>
      )}
      {failed.length > 0 && (
        <Alert
          severity="error"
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
            <ListItem key={r.path} disablePadding>
              <ListItemButton component={Link} to={r.path} sx={{ gap: 1 }}>
                <Typography
                  variant="body2"
                  color="text.secondary"
                  sx={{ width: 72, flexShrink: 0 }}
                >
                  {r.kind}
                </Typography>
                <ListItemText primary={r.title} slotProps={{ primary: { noWrap: true } }} />
              </ListItemButton>
            </ListItem>
          ))}
        </List>
      )}
    </Panel>
  );
}
