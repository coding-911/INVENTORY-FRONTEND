import { Box, Button } from "@mui/material";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useParams } from "react-router";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { afterReviewDecision } from "../../api/invalidation";
import { useCan } from "../../auth/can";
import { ConfirmDialog } from "../common/ConfirmDialog";
import { DetailItem, DetailList, StatusChip } from "../common/DetailList";
import { formatDateTime } from "../common/lists";
import { useNotice } from "../common/notice";
import { PageHeader } from "../common/PageHeader";
import { QueryState } from "../common/QueryState";
import { useIdempotencyKey } from "../common/work";
import {
  requestTypeLabel,
  REVIEWS_PATH,
  reviewKindLabel,
  reviewStatusLabel,
  reviewStatusTone,
  targetPath,
  useReview,
  type ReviewRequest,
} from "./reviews";

type Decision = "approve" | "reject" | "confirm";

const DECISIONS: Record<Decision, { title: string; field: string; required: boolean }> = {
  approve: { title: "승인", field: "사유 (선택)", required: false },
  reject: { title: "반려", field: "반려 사유", required: true },
  confirm: { title: "확인", field: "메모 (선택)", required: false },
};

/**
 * S-90 승인·확인 요청 상세. 대상(처리 묶음·장비)은 그 상세 화면에서 본다. 대기 중이면 APPROVE 권한자가
 * 승인 종류는 승인·반려, 확인 종류는 확인한다. 고른 승인자가 아니어도 APPROVE 권한자면 처리한다.
 * 반려하면 요청자에게 알림이 간다.
 */
export function ReviewDetailScreen() {
  const { id = "" } = useParams();
  const review = useReview(id);
  const canApprove = useCan("APPROVE");
  const [decision, setDecision] = useState<{ open: boolean; kind: Decision; key: number }>({
    open: false,
    kind: "confirm",
    key: 0,
  });
  const open = (kind: Decision) => setDecision((d) => ({ open: true, kind, key: d.key + 1 }));

  return (
    <QueryState
      query={review}
      notFound="없는 요청입니다."
      back={{ to: REVIEWS_PATH, label: "승인·확인 대기함" }}
    >
      {(r) => (
        <Box sx={{ maxWidth: 900 }}>
          <PageHeader
            back={{ to: REVIEWS_PATH, label: "승인·확인 대기함" }}
            title={`${requestTypeLabel(r.requestType)} ${reviewKindLabel(r.kind)}`}
            status={
              <StatusChip label={reviewStatusLabel(r.status)} tone={reviewStatusTone(r.status)} />
            }
            actions={
              canApprove &&
              r.status === "PENDING" &&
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
              ))
            }
          />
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
            {targetPath(r.target) && (
              <DetailItem label="대상">
                <Link to={targetPath(r.target)!}>대상 보기</Link>
              </DetailItem>
            )}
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
          />
        </Box>
      )}
    </QueryState>
  );
}

function DecisionDialog({
  open,
  kind,
  review,
  onClose,
}: {
  open: boolean;
  kind: Decision;
  review: ReviewRequest;
  onClose: () => void;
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
      return unwrap(
        await api.POST("/api/v1/admin/review/{id}/confirm", {
          params: { path: { id } },
          body: { version, note: value },
        }),
      );
    },
    onSuccess: async (decided) => {
      idempotency.renew();
      await afterReviewDecision(queryClient, id, decided?.requestType, decided?.target?.id);
      notify({ message: `요청을 ${spec.title}했습니다` });
      onClose();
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
      // 반려·확인은 처리 묶음이 없고, 승인도 종류에 따라 없다. 요청 상태는 언제나 바뀐다.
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
