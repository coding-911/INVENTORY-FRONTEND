import {
  Alert,
  Badge,
  Box,
  Button,
  List,
  ListItem,
  ListItemButton,
  ListItemText,
  Popover,
  Stack,
  Typography,
} from "@mui/material";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router";
import { api } from "../../api/client";
import { errorMessage, unwrap } from "../../api/errors";
import { afterNotificationRead } from "../../api/invalidation";
import { formatDateTime } from "../common/lists";
import { FRESH_START } from "../common/trail";
import { notificationPath, useNotifications, type Notification } from "./reviews";

/**
 * S-03 알림. 상단 공통 영역에서 읽지 않은 알림 수를 보여 주고, 누르면 최근 알림을 연다. 알림을 누르면
 * 읽음으로 바꾸고 대상 화면으로 간다. 갈 화면이 없는 알림은 누를 수 있게 보이지 않게 글로만 두고, 읽음 버튼을 따로
 * 둔다. 화면 안 알림만 둔다(#98).
 */
export function NotificationMenu() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const notifications = useNotifications();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const unread = notifications.data?.unreadCount ?? 0;

  const markRead = useMutation({
    mutationFn: async (body: { ids?: string[]; all?: boolean }) =>
      unwrap(await api.POST("/api/v1/admin/notification/read", { body })),
    onSuccess: () => afterNotificationRead(queryClient),
  });

  function openItem(n: Notification, path: string) {
    if (!n.readAt && n.id) markRead.mutate({ ids: [n.id] });
    setAnchor(null);
    void navigate(path, { state: FRESH_START });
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
          color="error"
          max={99}
          sx={{
            ml: unread ? 0.75 : 0,
            "& .MuiBadge-badge": { position: "static", transform: "none" },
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
          <Stack direction="row" sx={{ px: 2, pt: 1.5, pb: 1, alignItems: "center" }}>
            <Typography sx={{ flexGrow: 1, fontWeight: "bold" }}>알림</Typography>
            <Button
              size="small"
              disabled={!unread || markRead.isPending}
              onClick={() => markRead.mutate({ all: true })}
            >
              모두 읽음
            </Button>
          </Stack>
          {notifications.isError && (
            <Alert severity="error">{errorMessage(notifications.error)}</Alert>
          )}
          {markRead.isError && <Alert severity="error">{errorMessage(markRead.error)}</Alert>}
          {notifications.data?.items?.length === 0 && (
            <Typography sx={{ px: 2, pb: 2 }} color="text.secondary">
              알림이 없습니다.
            </Typography>
          )}
          <List dense disablePadding sx={{ maxHeight: 420, overflowY: "auto" }}>
            {notifications.data?.items?.map((n) => {
              const path = notificationPath(n);
              const bgcolor = n.readAt ? undefined : "action.hover";
              const text = (
                <ListItemText
                  primary={`${n.readAt ? "" : "● "}${n.title ?? ""}`}
                  secondary={`${n.message ?? ""} · ${formatDateTime(n.createdAt)}`}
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
                  {!n.readAt && n.id && (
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
          </List>
        </Box>
      </Popover>
    </>
  );
}
