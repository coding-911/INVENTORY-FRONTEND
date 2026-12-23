import { Box, Button, Link as MuiLink, Stack, Typography } from "@mui/material";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Link, type To } from "react-router";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { afterReviewDecision } from "../../api/invalidation";
import { useCan } from "../../auth/can";
import { useMe } from "../../auth/me";
import { ConfirmDialog } from "../common/ConfirmDialog";
import { DetailItem, DetailList, StatusChip } from "../common/DetailList";
import { formatDateTime } from "../common/lists";
import { useNotice } from "../common/notice";
import { QueryState } from "../common/QueryState";
import { useIdempotencyKey } from "../common/work";
import { ReviewTargetSummary } from "./ReviewTargetSummary";
import {
  requestTypeLabel,
  REVIEWS_PATH,
  reviewKindLabel,
  reviewStateLabel,
  reviewStateTone,
  reviewsTitle,
  useReview,
  type ReviewRequest,
} from "./reviews";

type Decision = "approve" | "reject" | "confirm" | "withdraw";

const DECISIONS: Record<
  Decision,
  { title: string; field: string; required: boolean; done: string }
> = {
  approve: { title: "승인", field: "사유 (선택)", required: false, done: "요청을 승인했습니다" },
  reject: { title: "반려", field: "반려 사유", required: true, done: "요청을 반려했습니다" },
  confirm: { title: "확인", field: "메모 (선택)", required: false, done: "요청을 확인했습니다" },
  withdraw: {
    title: "요청 거두기",
    field: "사유 (선택)",
    required: false,
    done: "요청을 거뒀습니다",
  },
};

/** 두 단으로 그리는 자리 폭(QueuePane과 같다). 이보다 넓으면 왼쪽에 목록이 있어 "목록으로"가 필요 없다. */
const TWO_COLUMNS = "@container (min-width: 900px)";

/** 누가 처리하는지 한 줄. 처리는 APPROVE 권한자 누구나 하고, 고른 승인자는 알림을 받는 사람이다. */
export function whoDecides(r: ReviewRequest): string {
  const anyone = "승인 권한자 누구나 처리합니다.";
  return r.reviewer?.name ? `${anyone} 고른 승인자: ${r.reviewer.name}` : anyone;
}

/**
 * S-90 대기열 오른쪽의 승인·확인 요청 상세. 맨 위에 승인할 내용(대상 요약)을 두고 바로 아래에 처리 버튼을 둬서 대상 화면을
 * 오가지 않고 처리한다. 대기 중이면 APPROVE 권한자가 승인 종류는 승인·반려, 확인 종류는 확인한다. 고른 승인자가 아니어도
 * APPROVE 권한자면 처리한다. 반려하면 요청자에게 알림이 간다. 처리에 성공하면 onDecided로 알려 대기열이 다음 건을 연다.
 * listTo는 좁은 자리(한 단)에서 목록으로 돌아갈 주소다. 돌아갈 때 이 요청의 id를 넘겨 목록이 그 줄을 보이고 포커스를 준다.
 * focusTitle이면(처리 뒤 연 다음 건) 읽어 온 뒤 제목으로 포커스를 옮기고, onDecided가 다른 곳으로 옮기지 않았으면(끝난 것도
 * 보는 목록) 이 요청의 제목으로 옮긴다. 처리한 건의 대화상자와 그것을 연 버튼이 함께 없어져 포커스가 화면 처음으로 가지
 * 않게 한다.
 */
export function ReviewDetail({
  id,
  listTo,
  onDecided,
  focusTitle = false,
}: {
  id: string;
  listTo: To;
  /** 처리한 뒤 부른다. 다른 건·목록으로 옮겼으면 true. */
  onDecided?: (id: string) => boolean | Promise<boolean>;
  focusTitle?: boolean;
}) {
  const review = useReview(id);
  const title = useRef<HTMLHeadingElement>(null);
  const focused = useRef(false);
  const loaded = review.data !== undefined;
  useEffect(() => {
    // 한 번만 옮긴다(다시 읽어 와도 보던 자리를 빼앗지 않게).
    if (!focusTitle || !loaded || focused.current) return;
    focused.current = true;
    title.current?.focus();
  }, [focusTitle, loaded]);
  // 처리한 뒤 이 요청에 머물면(끝난 것도 보는 목록) 대화상자가 닫힌 뒤 제목으로 옮긴다. 하위(대화상자)가 포커스를
  // 되돌리는 것보다 뒤에 돌아 이긴다.
  const [stayed, setStayed] = useState(0);
  useEffect(() => {
    if (stayed > 0) title.current?.focus();
  }, [stayed]);
  const canApprove = useCan("APPROVE");
  const myId = useMe().data?.id;
  const [decision, setDecision] = useState<{ open: boolean; kind: Decision; key: number }>({
    open: false,
    kind: "confirm",
    key: 0,
  });
  const open = (kind: Decision) => setDecision((d) => ({ open: true, kind, key: d.key + 1 }));
  const back = (
    <MuiLink
      component={Link}
      to={listTo}
      state={{ shown: id }}
      variant="body2"
      underline="hover"
      sx={{
        display: "inline-flex",
        alignItems: "center",
        mb: 0.5,
        "@media (pointer: coarse)": { minHeight: 44 },
        [TWO_COLUMNS]: { display: "none" },
      }}
    >
      ← 목록
    </MuiLink>
  );

  return (
    <Box>
      {back}
      <QueryState
        query={review}
        notFound="없는 요청입니다."
        back={{ to: REVIEWS_PATH, label: reviewsTitle(canApprove) }}
      >
        {(r) => (
          <Box component="section" aria-label="요청 상세">
            <Stack
              direction="row"
              spacing={1}
              sx={{ alignItems: "center", flexWrap: "wrap", mb: 1.5 }}
            >
              <Typography
                ref={title}
                tabIndex={-1}
                variant="h6"
                component="h2"
                sx={{ overflowWrap: "anywhere" }}
              >
                {`${requestTypeLabel(r.requestType)} ${reviewKindLabel(r.kind)}`}
              </Typography>
              <StatusChip label={reviewStateLabel(r)} tone={reviewStateTone(r)} />
            </Stack>
            <ReviewTargetSummary review={r} />
            {r.status === "PENDING" && (
              <Stack
                direction="row"
                sx={{ gap: 1, flexWrap: "wrap", alignItems: "center", mb: 2.5 }}
              >
                {canApprove &&
                  (r.kind === "APPROVAL" ? (
                    <>
                      <Button variant="contained" onClick={() => open("approve")}>
                        승인
                      </Button>
                      <Button variant="outlined" color="error" onClick={() => open("reject")}>
                        반려
                      </Button>
                    </>
                  ) : (
                    <Button variant="contained" onClick={() => open("confirm")}>
                      확인
                    </Button>
                  ))}
                {/* 승인 요청은 요청한 사람이 거둔다(대상은 요청 전으로 돌아간다). 확인 요청은 이미 반영돼 거둘 것이 없다. */}
                {r.kind === "APPROVAL" && !!myId && r.requestedBy?.id === myId && (
                  <Button variant="outlined" onClick={() => open("withdraw")}>
                    요청 거두기
                  </Button>
                )}
                <Typography variant="body2" color="text.secondary">
                  {whoDecides(r)}
                </Typography>
              </Stack>
            )}
            <DetailList label="요청 정보">
              {r.summary && (
                <DetailItem label="내용" wide>
                  {r.summary}
                </DetailItem>
              )}
              <DetailItem label="요청한 사람">
                {r.requestedBy?.name} ({formatDateTime(r.requestedAt)})
              </DetailItem>
              {r.reviewer && <DetailItem label="승인자">{r.reviewer.name}</DetailItem>}
              {r.decidedBy && (
                <DetailItem label="처리한 사람">
                  {r.decidedBy.name} ({formatDateTime(r.decidedAt)})
                </DetailItem>
              )}
              {r.decisionReason && (
                <DetailItem label="처리 사유·메모" wide>
                  {r.decisionReason}
                </DetailItem>
              )}
            </DetailList>
            <DecisionDialog
              key={decision.key}
              open={decision.open}
              kind={decision.kind}
              review={r}
              onClose={() => setDecision((d) => ({ ...d, open: false }))}
              onDecided={onDecided}
              onStayed={() => setStayed((n) => n + 1)}
            />
          </Box>
        )}
      </QueryState>
    </Box>
  );
}

function DecisionDialog({
  open,
  kind,
  review,
  onClose,
  onDecided,
  onStayed,
}: {
  open: boolean;
  kind: Decision;
  review: ReviewRequest;
  onClose: () => void;
  onDecided?: (id: string) => boolean | Promise<boolean>;
  /** 처리한 뒤 다른 곳으로 옮기지 않았다. */
  onStayed: () => void;
}) {
  const queryClient = useQueryClient();
  const idempotency = useIdempotencyKey();
  const notify = useNotice();
  const spec = DECISIONS[kind];
  const id = review.id!;
  // 연 때의 version. 연 동안 다시 읽어 와도 같은 버튼은 같은 요청을 보낸다.
  const [version] = useState(review.version ?? 0);

  const decide = useMutation({
    mutationFn: async (text: string) => {
      const value = text || undefined;
      const params = { path: { id }, header: { "Idempotency-Key": idempotency.key } };
      if (kind === "approve") {
        return unwrap(
          await api.POST("/api/v1/admin/review/{id}/approve", {
            params,
            body: { version, reason: value },
          }),
        );
      }
      if (kind === "reject") {
        return unwrap(
          await api.POST("/api/v1/admin/review/{id}/reject", {
            params,
            body: { version, reason: value ?? "" },
          }),
        );
      }
      if (kind === "withdraw") {
        return unwrap(
          await api.POST("/api/v1/admin/review/{id}/withdraw", {
            params,
            body: { version, reason: value },
          }),
        );
      }
      return unwrap(
        await api.POST("/api/v1/admin/review/{id}/confirm", {
          params: { path: { id } },
          body: { version, note: value },
        }),
      );
    },
    onSuccess: async (decided) => {
      idempotency.renew();
      // 다음 건은 다시 읽기 전의 목록으로 정해야 하므로 무효화보다 먼저 알린다.
      const moved = (await onDecided?.(id)) === true;
      await afterReviewDecision(queryClient, id, decided?.requestType, decided?.target?.id);
      notify({ message: spec.done });
      onClose();
      if (!moved) onStayed();
    },
    // 확인은 키를 보내지 않으므로 키가 있는 동작의 안내(같은 버튼을 다시 누르기)를 쓰지 않는다.
    onError: (error) => {
      if (kind !== "confirm") idempotency.afterError(error);
    },
  });

  return (
    <ConfirmDialog
      open={open}
      title={spec.title}
      confirmLabel={spec.title}
      destructive={kind === "reject"}
      reason={{ label: spec.field, required: spec.required }}
      pending={decide.isPending}
      error={decide.error}
      // 반려·확인·거두기는 처리 묶음이 없고, 승인도 종류에 따라 없다. 요청 상태는 언제나 바뀐다.
      check={{ label: "요청 상세", to: `${REVIEWS_PATH}/${id}` }}
      onConfirm={(text) => decide.mutate(text)}
      onClose={() => {
        onClose();
        // 오류로 끝났어도 반영됐을 수 있다.
        if (decide.isError)
          void afterReviewDecision(queryClient, id, review.requestType, review.target?.id);
      }}
    />
  );
}
