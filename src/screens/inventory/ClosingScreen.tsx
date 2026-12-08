import { ADMIN_HUB } from "../common/menu";
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  LinearProgress,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from "@mui/material";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router";
import { api } from "../../api/client";
import { errorMessage, unwrap } from "../../api/errors";
import { afterPeriodChange } from "../../api/invalidation";
import { Can, useCan } from "../../auth/can";
import { INTEGRITY_PATH, runSummary, useIntegrityRun } from "../admin/integrity";
import { formatDateTime } from "../common/lists";
import { useIdempotencyKey, WorkError } from "../common/work";
import { STOCK_COUNTS_PATH } from "./stockCounts";
import {
  closingActionLabel,
  type PeriodClosing,
  periodStatusLabel,
  usePeriodClosings,
} from "./closing";
import { HubTabs, PageHeader } from "../common/PageHeader";

type Target = { period: PeriodClosing; action: "close" | "reopen" };

/**
 * S-82 월 마감 (재고 원장 처리 규칙 9.3). 기준일이 속한 달부터 이번 달까지 최근 달부터 본다. 마감은 끝난
 * 달을 앞 달부터 하나씩, 해제는 뒤 달부터 하나씩(서버가 closable·reopenable로 차례를 알려 준다).
 * 마감·해제는 CLOSING, 점검 실행은 AUDIT_VIEW. 마감하면 서버가 점검을 다시 돌리고 열린 결과가 있으면 막는다.
 */
export function ClosingScreen() {
  const list = usePeriodClosings();
  const canClose = useCan("CLOSING");
  const run = useIntegrityRun();
  const [dialog, setDialog] = useState<{ target?: Target; open: boolean; key: number }>({
    open: false,
    key: 0,
  });
  const open = (target: Target) => setDialog((d) => ({ target, open: true, key: d.key + 1 }));
  const data = list.data;

  return (
    <Box>
      <PageHeader title="월 마감" />
      <HubTabs hub={ADMIN_HUB} />
      {list.isError && <Alert severity="error">{errorMessage(list.error)}</Alert>}
      {list.isFetching && <LinearProgress />}
      {data && (
        <Stack direction="row" spacing={3} sx={{ mb: 2, flexWrap: "wrap", alignItems: "center" }}>
          <Typography>기준일: {data.cutoverDate ?? "정하지 않음"}</Typography>
          <Typography>
            해결 안 된 정합성 점검 결과: {data.openIntegrityCount ?? 0}건{" "}
            <Can need="AUDIT_VIEW">
              <Link to={INTEGRITY_PATH}>결과 보기</Link>
            </Can>
          </Typography>
          <Can need="AUDIT_VIEW">
            <Button variant="outlined" onClick={() => run.mutate()} disabled={run.isPending}>
              정합성 점검 지금 실행
            </Button>
          </Can>
        </Stack>
      )}
      {run.isSuccess && (
        <Alert severity="info" sx={{ mb: 2 }}>
          {runSummary(run.data)}
        </Alert>
      )}
      {run.isError && <WorkError error={run.error} />}
      {data && !data.cutoverDate && (
        <Alert severity="info" sx={{ mb: 2 }}>
          기준일을 정한 뒤 마감할 수 있습니다.
        </Alert>
      )}
      <TableContainer>
        <Table size="small" aria-label="월 마감 목록" sx={{ whiteSpace: "nowrap" }}>
          <TableHead>
            <TableRow>
              <TableCell>달</TableCell>
              <TableCell>상태</TableCell>
              <TableCell>마감한 사람</TableCell>
              <TableCell>스냅샷 버전</TableCell>
              <TableCell>끝나지 않은 실사</TableCell>
              <TableCell>마감·해제 이력</TableCell>
              {canClose && <TableCell />}
            </TableRow>
          </TableHead>
          <TableBody>
            {data?.periods?.map((p) => (
              <TableRow key={p.period}>
                <TableCell>{p.period}</TableCell>
                <TableCell>{periodStatusLabel(p.status)}</TableCell>
                <TableCell>
                  {p.closedBy ? `${p.closedBy.name} (${formatDateTime(p.closedAt)})` : ""}
                </TableCell>
                <TableCell>{p.snapshotVersion || ""}</TableCell>
                <TableCell>
                  {p.unfinishedCountNos?.map((no) => (
                    <Link
                      key={no}
                      to={`${STOCK_COUNTS_PATH}?countNo=${no}`}
                      style={{ marginRight: 8 }}
                    >
                      {no}
                    </Link>
                  ))}
                </TableCell>
                <TableCell sx={{ whiteSpace: "normal" }}>
                  {p.events?.map((e, i) => (
                    <div key={i}>
                      {formatDateTime(e.actedAt)} {closingActionLabel(e.action)} · {e.actedBy?.name}
                      {e.reason && ` — ${e.reason}`}
                    </div>
                  ))}
                </TableCell>
                {canClose && (
                  <TableCell>
                    {p.closable && (
                      <Button
                        size="small"
                        variant="contained"
                        aria-label={`${p.period} 마감`}
                        onClick={() => open({ period: p, action: "close" })}
                      >
                        마감
                      </Button>
                    )}
                    {p.reopenable && (
                      <Button
                        size="small"
                        color="error"
                        aria-label={`${p.period} 마감 해제`}
                        onClick={() => open({ period: p, action: "reopen" })}
                      >
                        해제
                      </Button>
                    )}
                  </TableCell>
                )}
              </TableRow>
            ))}
            {data?.periods?.length === 0 && (
              <TableRow>
                <TableCell colSpan={canClose ? 7 : 6}>마감할 달이 없습니다.</TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </TableContainer>
      {dialog.target && (
        <ClosingDialog
          key={dialog.key}
          open={dialog.open}
          target={dialog.target}
          onClose={() => setDialog((d) => ({ ...d, open: false }))}
        />
      )}
    </Box>
  );
}

/**
 * 마감·해제 확인. 마감은 그달 말 재고를 스냅샷으로 남기고 그달 날짜의 처리를 막는다. 해제는 사유가
 * 필요하고, 다시 마감하면 스냅샷 버전이 오른다.
 */
function ClosingDialog({
  open,
  target,
  onClose,
}: {
  open: boolean;
  target: Target;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const idempotency = useIdempotencyKey();
  const [reason, setReason] = useState("");
  const [checked, setChecked] = useState(false);
  const period = target.period.period!;
  const reopen = target.action === "reopen";
  const reasonError = reopen && !reason.trim();

  const mutation = useMutation({
    mutationFn: async () => {
      const params = { path: { period }, header: { "Idempotency-Key": idempotency.key } };
      return unwrap(
        reopen
          ? await api.POST("/api/v1/inventory/period-closing/{period}/reopen", {
              params,
              body: { reason: reason.trim() },
            })
          : await api.POST("/api/v1/inventory/period-closing/{period}/close", { params }),
      );
    },
    onSuccess: async () => {
      idempotency.renew();
      await afterPeriodChange(queryClient);
      onClose();
    },
    onError: async (error) => {
      idempotency.afterError(error);
      // 마감 직전 점검 결과·다른 사람의 마감이 목록에 보이게 한다.
      await afterPeriodChange(queryClient);
    },
  });

  function submit() {
    setChecked(true);
    if (!reasonError) mutation.mutate();
  }

  return (
    <Dialog open={open} onClose={onClose} aria-labelledby="closing-title" maxWidth="sm" fullWidth>
      <DialogTitle id="closing-title">
        {period} {reopen ? "마감 해제" : "마감"}
      </DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          {mutation.isError && <WorkError error={mutation.error} />}
          {reopen ? (
            <>
              <DialogContentText>
                해제하면 이 달 날짜로 다시 처리할 수 있습니다. 다시 마감하면 재고 스냅샷을 새로
                만듭니다.
              </DialogContentText>
              <TextField
                label="해제 사유"
                required
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                error={checked && reasonError}
                helperText={checked && reasonError ? "해제 사유를 넣어 주세요" : undefined}
              />
            </>
          ) : (
            <DialogContentText>
              마감하면 이 달 말 재고를 스냅샷으로 남기고, 이 달 날짜로는 처리·취소할 수 없습니다.
              마감 전에 정합성 점검을 다시 돌려 해결 안 된 결과가 있으면 마감하지 않습니다. 마감 뒤
              오류는 처리 상세의 "재고 조정"으로 이번 달에 바로잡습니다.
            </DialogContentText>
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>닫기</Button>
        <Button
          variant="contained"
          color={reopen ? "error" : "primary"}
          onClick={submit}
          disabled={mutation.isPending}
        >
          {reopen ? "해제" : "마감"}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
