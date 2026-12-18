import {
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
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
import { Link, useParams } from "react-router";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { afterPeriodChange } from "../../api/invalidation";
import { Can } from "../../auth/can";
import { formatDateTime } from "../common/lists";
import { useNotice } from "../common/notice";
import { sentLineLabel, useIdempotencyKey, WorkError } from "../common/work";
import { DetailItem, DetailList, StatusChip } from "../common/DetailList";
import { QueryState } from "../common/QueryState";
import { PageHeader } from "../common/PageHeader";
import { STOCK_COUNTS_PATH } from "./stockCounts";
import {
  CLOSING_PATH,
  closingActionLabel,
  closingPath,
  periodStatusLabel,
  usePeriodClosing,
  type PeriodClosing,
} from "./closing";
import { dialogClose } from "../common/dialog";

type Target = { period: string; action: "close" | "reopen" };

const BACK = { to: CLOSING_PATH, label: "월 마감" };

/**
 * S-82-detail 달 하나의 마감. 마감은 끝난 달을 앞 달부터 하나씩, 해제는 뒤 달부터 하나씩(서버가 closable·reopenable로
 * 차례를 알려 준다). 마감·해제는 CLOSING. 마감하면 서버가 점검을 다시 돌리고 열린 결과나 끝나지 않은 실사가 있으면 막는다.
 */
export function ClosingDetailScreen() {
  const { period = "" } = useParams();
  const closing = usePeriodClosing(period);
  return (
    <QueryState query={closing} notFound="마감할 수 있는 달이 아닙니다." back={BACK}>
      {(p) => <ClosingDetail closing={p} />}
    </QueryState>
  );
}

function ClosingDetail({ closing: p }: { closing: PeriodClosing }) {
  const [dialog, setDialog] = useState<{ target?: Target; open: boolean; key: number }>({
    open: false,
    key: 0,
  });
  const open = (target: Target) => setDialog((d) => ({ target, open: true, key: d.key + 1 }));
  const period = p.period!;

  return (
    <Box>
      <PageHeader
        title={`${period} 마감`}
        back={BACK}
        status={
          <StatusChip
            label={periodStatusLabel(p.status)}
            tone={p.status === "CLOSED" ? "positive" : "neutral"}
          />
        }
        actions={
          <Can need="CLOSING">
            {p.closable && (
              <Button
                variant="contained"
                aria-label={`${period} 마감`}
                onClick={() => open({ period, action: "close" })}
              >
                마감
              </Button>
            )}
            {p.reopenable && (
              <Button
                color="error"
                aria-label={`${period} 마감 해제`}
                onClick={() => open({ period, action: "reopen" })}
              >
                해제
              </Button>
            )}
          </Can>
        }
      />
      <DetailList label="마감 상태">
        <DetailItem label="마감한 사람">
          {p.closedBy ? `${p.closedBy.name} (${formatDateTime(p.closedAt)})` : undefined}
        </DetailItem>
        <DetailItem label="스냅샷 버전">{p.snapshotVersion || undefined}</DetailItem>
        <DetailItem label="차례">
          {p.closable ? "마감할 차례" : p.reopenable ? "해제할 차례" : undefined}
        </DetailItem>
        <DetailItem label="끝나지 않은 실사">
          {p.unfinishedCountNos?.length ? (
            <Stack direction="row" spacing={1} sx={{ flexWrap: "wrap" }}>
              {p.unfinishedCountNos.map((no) => (
                <Link key={no} to={`${STOCK_COUNTS_PATH}?countNo=${no}`}>
                  {no}
                </Link>
              ))}
            </Stack>
          ) : undefined}
        </DetailItem>
      </DetailList>

      <Typography variant="h6" component="h2" sx={{ mb: 1 }}>
        마감·해제 이력
      </Typography>
      <TableContainer>
        <Table size="small" aria-label="마감·해제 이력" sx={{ whiteSpace: "nowrap" }}>
          <TableHead>
            <TableRow>
              <TableCell>처리한 때</TableCell>
              <TableCell>한 일</TableCell>
              <TableCell>한 사람</TableCell>
              <TableCell sx={{ minWidth: 240 }}>해제 사유</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {p.events?.map((e, i) => (
              <TableRow key={i}>
                <TableCell>{formatDateTime(e.actedAt)}</TableCell>
                <TableCell>{closingActionLabel(e.action)}</TableCell>
                <TableCell>{e.actedBy?.name}</TableCell>
                <TableCell sx={{ whiteSpace: "normal" }}>{e.reason ?? ""}</TableCell>
              </TableRow>
            ))}
            {!p.events?.length && (
              <TableRow>
                <TableCell colSpan={4}>이력이 없습니다.</TableCell>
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
  const notify = useNotice();
  const [reason, setReason] = useState("");
  const [checked, setChecked] = useState(false);
  const period = target.period;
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
      notify({ message: `${period} 마감을 ${reopen ? "해제" : "완료"}했습니다` });
    },
    onError: idempotency.afterError,
  });

  function close() {
    onClose();
    // 오류로 끝났어도 반영됐을 수 있고, 막혔어도 마감 직전 점검 결과·다른 사람의 마감이 보여야 한다.
    if (mutation.isError) void afterPeriodChange(queryClient);
  }

  function submit() {
    setChecked(true);
    if (!reasonError) mutation.mutate();
  }

  return (
    <Dialog
      open={open}
      onClose={dialogClose(close, { dirty: reason.trim() !== "", pending: mutation.isPending })}
      aria-labelledby="closing-title"
      maxWidth="sm"
      fullWidth
    >
      <DialogTitle id="closing-title">
        {period} {reopen ? "마감 해제" : "마감"}
      </DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          {mutation.isError && (
            <WorkError
              error={mutation.error}
              fieldLabel={sentLineLabel([], { reason: "해제 사유" })}
              // 마감은 처리 이력에 남지 않는다.
              check={{ label: "마감 상세", to: closingPath(period) }}
            />
          )}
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
        <Button onClick={close} disabled={mutation.isPending}>
          닫기
        </Button>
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
