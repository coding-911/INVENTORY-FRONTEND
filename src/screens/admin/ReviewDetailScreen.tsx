import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useParams } from "react-router";
import { api } from "../../api/client";
import { errorMessage, unwrap } from "../../api/errors";
import { afterReviewDecision } from "../../api/invalidation";
import { useCan } from "../../auth/can";
import { formatDateTime } from "../common/lists";
import { useIdempotencyKey } from "../common/work";
import {
  requestTypeLabel,
  REVIEWS_PATH,
  reviewKindLabel,
  reviewStatusLabel,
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
  const r = review.data;
  const open = (kind: Decision) => setDecision((d) => ({ open: true, kind, key: d.key + 1 }));
  const target = targetPath(r?.target);

  return (
    <Box sx={{ maxWidth: 900 }}>
      <Button component={Link} to={REVIEWS_PATH} sx={{ mb: 1 }}>
        ← 승인·확인 대기함
      </Button>
      {review.isPending && <CircularProgress />}
      {review.isError && <Alert severity="error">{errorMessage(review.error)}</Alert>}
      {r && (
        <>
          <Stack direction="row" spacing={2} sx={{ mb: 2, alignItems: "center" }}>
            <Typography variant="h5" component="h1">
              {requestTypeLabel(r.requestType)} {reviewKindLabel(r.kind)} 요청
            </Typography>
            {canApprove && r.status === "PENDING" && r.kind === "APPROVAL" && (
              <>
                <Button variant="contained" onClick={() => open("approve")}>
                  승인
                </Button>
                <Button variant="outlined" color="error" onClick={() => open("reject")}>
                  반려
                </Button>
              </>
            )}
            {canApprove && r.status === "PENDING" && r.kind === "CONFIRM" && (
              <Button variant="contained" onClick={() => open("confirm")}>
                확인
              </Button>
            )}
          </Stack>
          <Stack spacing={1}>
            <Typography>상태: {reviewStatusLabel(r.status)}</Typography>
            {r.summary && <Typography>내용: {r.summary}</Typography>}
            <Typography>
              요청한 사람: {r.requestedBy?.name} ({formatDateTime(r.requestedAt)})
            </Typography>
            {r.reviewer && <Typography>승인자: {r.reviewer.name}</Typography>}
            {target && (
              <Typography>
                <Link to={target}>대상 보기</Link>
              </Typography>
            )}
            {r.decidedBy && (
              <Typography>
                처리한 사람: {r.decidedBy.name} ({formatDateTime(r.decidedAt)})
              </Typography>
            )}
            {r.decisionReason && <Typography>처리 사유·메모: {r.decisionReason}</Typography>}
          </Stack>
          <DecisionDialog
            key={decision.key}
            open={decision.open}
            kind={decision.kind}
            review={r}
            onClose={() => setDecision((d) => ({ ...d, open: false }))}
          />
        </>
      )}
    </Box>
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
  const [text, setText] = useState("");
  const [missing, setMissing] = useState(false);
  const spec = DECISIONS[kind];
  const id = review.id!;
  const version = review.version ?? 0;

  const decide = useMutation({
    mutationFn: async () => {
      const value = text.trim() || undefined;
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
      await afterReviewDecision(queryClient, id, decided?.requestType);
      onClose();
    },
    onError: idempotency.afterError,
  });

  return (
    <Dialog open={open} onClose={onClose} aria-labelledby="decision-title" fullWidth>
      <DialogTitle id="decision-title">{spec.title}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          {decide.isError && <Alert severity="error">{errorMessage(decide.error)}</Alert>}
          <TextField
            label={spec.field}
            required={spec.required}
            multiline
            minRows={2}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setMissing(false);
            }}
            error={missing}
            helperText={missing ? "반려 사유를 넣어 주세요" : undefined}
          />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>취소</Button>
        <Button
          variant="contained"
          color={kind === "reject" ? "error" : "primary"}
          disabled={decide.isPending}
          onClick={() => {
            if (spec.required && !text.trim()) {
              setMissing(true);
              return;
            }
            decide.mutate();
          }}
        >
          {spec.title}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
