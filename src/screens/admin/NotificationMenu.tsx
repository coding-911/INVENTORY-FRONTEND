import {
  Alert,
  Badge,
  Box,
  Button,
  FormControlLabel,
  List,
  ListItem,
  ListItemButton,
  ListItemText,
  Popover,
  Stack,
  Switch,
  Typography,
} from "@mui/material";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router";
import { api } from "../../api/client";
import { errorMessage, unwrap } from "../../api/errors";
import { afterNotificationOpen, afterNotificationRead } from "../../api/invalidation";
import { useCan } from "../../auth/can";
import { formatDateTime } from "../common/lists";
import { FRESH_START } from "../common/trail";
import {
  notificationPath,
  REVIEWS_PATH,
  useNotifications,
  usePendingReviews,
  type Notification,
} from "./reviews";

/**
 * 알림 목록에서 빼는 종류. 승인 요청 알림은 대기함이 같은 일을 보이므로 맨 위 한 줄(처리할 승인·확인 N건)로 대신한다.
 * 처리된 요청의 승인 요청 알림은 서버가 읽음으로 바꾼다(U4-7).
 */
const EXCLUDED_TYPES = ["REVIEW_REQUESTED"];

/** 화면에는 보이지 않고 화면 읽기 프로그램만 읽는 글자. */
const SCREEN_READER_ONLY = {
  position: "absolute",
  width: 1,
  height: 1,
  overflow: "hidden",
  clip: "rect(0 0 0 0)",
  whiteSpace: "nowrap",
} as const;

/**
 * S-03 알림. 상단 공통 영역에서 읽지 않은 알림 수를 보여 주고, 누르면 최근 알림을 연다. 알림을 누르면
 * 읽음으로 바꾸고 대상 화면으로 간다. 갈 화면이 없는 알림은 누를 수 있게 보이지 않게 글로만 두고, 읽음 버튼을 따로
 * 둔다. 화면 안 알림만 둔다(#98).
 *
 * 승인 요청 알림은 목록과 읽지 않은 수에서 빼고, `APPROVE`가 있으면 맨 위에 기다리는 승인·확인 수를 한 줄로 둔다
 * (왼쪽 메뉴 승인·확인 옆 건수와 같은 조회). 20개씩 "더 보기"로 더 받고, "읽지 않은 것만"으로 좁힌다. "모두 읽음"은
 * 받아 온 알림 중 읽지 않은 것만 읽음으로 바꾼다(보지 않은 알림까지 읽음이 되지 않게).
 */
export function NotificationMenu() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const canApprove = useCan("APPROVE");
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const notifications = useNotifications({ unreadOnly, excludeTypes: EXCLUDED_TYPES });
  const pendingReviews = usePendingReviews();
  const pending = canApprove ? (pendingReviews.data?.totalCount ?? 0) : 0;
  const unread = notifications.data?.unreadCount ?? 0;
  // "읽지 않은 것만"을 바꾼 뒤 새 조건의 목록이 오기 전에는 앞 조건의 목록을 보이지 않는다(수는 같으므로 배지는 둔다).
  const items = notifications.isPlaceholderData ? undefined : notifications.data?.items;
  const unreadIds = (items ?? []).flatMap((n) => (!n.readAt && n.id ? [n.id] : []));

  const markRead = useMutation({
    mutationFn: async (body: { ids: string[] }) =>
      unwrap(await api.POST("/api/v1/admin/notification/read", { body })),
    onSuccess: () => afterNotificationRead(queryClient),
  });

  function go(path: string) {
    setAnchor(null);
    void navigate(path, { state: FRESH_START });
  }

  // 이미 그 대상 화면에 있으면 주소가 같아 다시 읽지 않으므로 대상의 캐시를 지운 뒤 간다.
  function openItem(n: Notification, path: string) {
    if (!n.readAt && n.id) markRead.mutate({ ids: [n.id] });
    void afterNotificationOpen(queryClient, n);
    go(path);
  }

  return (
    <>
      <Button
        color="inherit"
        aria-label={unread ? `알림 ${unread}개 읽지 않음` : "알림"}
        onClick={(e) => setAnchor(e.currentTarget)}
      >
        알림
        {/* 글자 위에 겹치면 "99+"가 "알림"을 가린다. */}
        <Badge
          badgeContent={unread}
          max={99}
          sx={{
            ml: unread ? 0.75 : 0,
            "& .MuiBadge-badge": {
              position: "static",
              transform: "none",
              p: 0,
              minWidth: 0,
              fontSize: "inherit",
              fontWeight: 700,
            },
          }}
        />
      </Button>
      <Popover
        open={!!anchor}
        anchorEl={anchor}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
        transformOrigin={{ vertical: "top", horizontal: "right" }}
      >
        <Box sx={{ width: 380, maxWidth: "100%" }} role="region" aria-label="알림 목록">
          <Stack direction="row" sx={{ px: 2, pt: 1.5, pb: 1, alignItems: "center", gap: 1 }}>
            <Typography sx={{ flexGrow: 1, fontWeight: "bold" }}>알림</Typography>
            <FormControlLabel
              control={
                <Switch
                  size="small"
                  checked={unreadOnly}
                  onChange={(e) => setUnreadOnly(e.target.checked)}
                />
              }
              label="읽지 않은 것만"
              slotProps={{ typography: { variant: "body2" } }}
              sx={{ mr: 0 }}
            />
            <Button
              size="small"
              disabled={!unreadIds.length || markRead.isPending}
              onClick={() => markRead.mutate({ ids: unreadIds })}
            >
              모두 읽음
            </Button>
          </Stack>
          {pending > 0 && (
            <ListItemButton
              onClick={() => go(REVIEWS_PATH)}
              sx={{ bgcolor: "action.hover", borderBlock: 1, borderColor: "divider" }}
            >
              <ListItemText
                primary={`처리할 승인·확인 ${pending.toLocaleString()}건`}
                secondary="승인·확인 대기함에서 처리합니다"
                slotProps={{ primary: { sx: { fontWeight: "bold" } } }}
              />
            </ListItemButton>
          )}
          {notifications.isError && (
            <Alert severity="error">{errorMessage(notifications.error)}</Alert>
          )}
          {markRead.isError && <Alert severity="error">{errorMessage(markRead.error)}</Alert>}
          {!items && !notifications.isError && (
            <Typography sx={{ px: 2, py: 2 }} color="text.secondary">
              불러오는 중…
            </Typography>
          )}
          {items?.length === 0 && (
            <Typography sx={{ px: 2, py: 2 }} color="text.secondary">
              {unreadOnly ? "읽지 않은 알림이 없습니다." : "알림이 없습니다."}
            </Typography>
          )}
          <List dense disablePadding sx={{ maxHeight: 420, overflowY: "auto" }}>
            {items?.map((n) => {
              const path = notificationPath(n);
              const isUnread = !n.readAt;
              const bgcolor = isUnread ? "action.hover" : undefined;
              const text = (
                <ListItemText
                  primary={
                    <>
                      {isUnread && (
                        <Box component="span" sx={SCREEN_READER_ONLY}>
                          안 읽음{" "}
                        </Box>
                      )}
                      {n.title ?? ""}
                    </>
                  }
                  secondary={`${n.message ?? ""} · ${formatDateTime(n.createdAt)}`}
                  slotProps={{
                    primary: { sx: { fontWeight: isUnread ? "bold" : undefined } },
                  }}
                />
              );
              if (path) {
                return (
                  <ListItem key={n.id} disablePadding>
                    <ListItemButton onClick={() => openItem(n, path)} sx={{ bgcolor }}>
                      {text}
                    </ListItemButton>
                  </ListItem>
                );
              }
              return (
                <ListItem key={n.id} sx={{ bgcolor, gap: 1 }}>
                  {text}
                  {isUnread && n.id && (
                    <Button
                      size="small"
                      aria-label={`${n.title ?? ""} 읽음`}
                      disabled={markRead.isPending}
                      onClick={() => markRead.mutate({ ids: [n.id!] })}
                      sx={{ flexShrink: 0 }}
                    >
                      읽음
                    </Button>
                  )}
                </ListItem>
              );
            })}
            {items && notifications.hasNextPage && (
              <ListItem sx={{ justifyContent: "center" }}>
                <Button
                  size="small"
                  disabled={notifications.isFetchingNextPage}
                  onClick={() => void notifications.fetchNextPage()}
                >
                  {notifications.isFetchingNextPage ? "불러오는 중…" : "더 보기"}
                </Button>
              </ListItem>
            )}
          </List>
        </Box>
      </Popover>
    </>
  );
}
