import {
  Alert,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  Link,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Fragment, useState } from "react";
import { Link as RouterLink } from "react-router";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { afterPeriodChange } from "../../api/invalidation";
import { Can, useCan } from "../../auth/can";
import { INTEGRITY_PATH, runSummary, useIntegrityRun } from "../admin/integrity";
import { ChecklistCard, type ChecklistRow } from "../common/ChecklistCard";
import { dialogClose } from "../common/dialog";
import { formatQuantity } from "../common/lists";
import { useNotice } from "../common/notice";
import { PermissionHint } from "../common/PermissionHint";
import { sentLineLabel, today, useIdempotencyKey, WorkError } from "../common/work";
import { useStockValuation, VALUATION_PATH } from "../cost/valuation";
import {
  addMonths,
  closingPath,
  FIRST_CLOSING_PAGE,
  monthEnd,
  usePeriodClosingList,
  type PeriodClosing,
} from "./closing";
import { STOCK_COUNTS_PATH } from "./stockCounts";

type Overview = NonNullable<ReturnType<typeof usePeriodClosingList>["data"]>;
export type ClosingTarget = { period: string; action: "close" | "reopen" };

/** 이번 달(서버 기준): 첫 페이지의 맨 앞 달. 달 목록을 못 읽은 경우만 브라우저의 오늘로 본다. */
const currentMonth = (overview: Overview) => overview.items?.[0]?.period ?? today().slice(0, 7);

/**
 * 그 달을 마감하지 못하게 막는 것(서버 PeriodClosingService.close의 검사 순서): 달이 끝났는지, 앞 달 마감, 끝나지 않은 실사,
 * 해결 안 된 정합성 점검 결과. 막는 이유를 서버가 따로 내려 주지 않아 목록·달 조회로 조합하고, 마감할 때 서버가 다시 검사한다.
 */
function closingRows(closing: PeriodClosing, overview: Overview): ChecklistRow[] {
  const period = closing.period!;
  const current = currentMonth(overview);
  const ended = period < current;
  const rows: ChecklistRow[] = [];

  const next = addMonths(period, 1);
  rows.push(
    ended
      ? { key: "ended", status: "ok", text: "달이 끝났습니다" }
      : {
          key: "ended",
          status: "blocked",
          text: `달이 끝나지 않았습니다. ${Number(next.slice(5))}월 1일부터 마감할 수 있습니다`,
        },
  );

  // 기준일이 든 첫 달은 앞 달이 없다. closable이면 앞 달이 마감된 것이고, 끝난 달이 closable이 아니면 앞 달이 열려 있다.
  const previous = addMonths(period, -1);
  if (period !== overview.cutoverDate?.slice(0, 7)) {
    const listed = overview.items?.find((p) => p.period === previous)?.status;
    const previousClosed = closing.closable || listed === "CLOSED";
    const previousOpen = !previousClosed && (listed === "OPEN" || ended);
    if (previousClosed) {
      rows.push({ key: "previous", status: "ok", text: `앞 달(${previous}) 마감됨` });
    } else if (previousOpen) {
      rows.push({
        key: "previous",
        status: "blocked",
        text: `앞 달(${previous})이 아직 열려 있습니다. 앞 달부터 마감합니다`,
        link: { to: closingPath(previous), label: `${previous} 보기` },
      });
    }
  }

  const counts = closing.unfinishedCountNos ?? [];
  rows.push(
    counts.length === 0
      ? { key: "counts", status: "ok", text: "끝나지 않은 실사 없음" }
      : {
          key: "counts",
          status: "blocked",
          text: (
            <>
              끝나지 않은 실사 {formatQuantity(counts.length)}건:{" "}
              {counts.map((no, i) => (
                <Fragment key={no}>
                  {i > 0 && ", "}
                  <Link component={RouterLink} to={`${STOCK_COUNTS_PATH}?countNo=${no}`}>
                    {no}
                  </Link>
                </Fragment>
              ))}
            </>
          ),
        },
  );

  const open = overview.openIntegrityCount ?? 0;
  rows.push(
    open === 0
      ? { key: "integrity", status: "ok", text: "해결 안 된 정합성 점검 결과 없음" }
      : {
          key: "integrity",
          status: "blocked",
          text: (
            <>
              해결 안 된 정합성 점검 결과 {formatQuantity(open)}건 ·{" "}
              <PermissionHint need="AUDIT_VIEW" text="정합성 결과는 감사 권한자가 봅니다">
                <Link component={RouterLink} to={INTEGRITY_PATH}>
                  결과 보기
                </Link>
              </PermissionHint>
            </>
          ),
        },
  );

  rows.push({
    key: "recheck",
    status: "info",
    text: "마감할 때 정합성 점검을 다시 돌립니다. 해결 안 된 결과가 있으면 마감하지 않습니다",
  });
  return rows;
}

/**
 * 월 마감 체크리스트(S-82 목록의 "다음 마감", S-82-detail의 열린 달). 막는 것을 줄마다 보이고, 마감(`CLOSING`, 차례인 달만)과
 * 점검 다시 돌리기(`AUDIT_VIEW`)를 둔다. closing은 부르는 화면이 읽은 그 달이다(여기서 다시 구독하면 읽은 뒤 붙을 때 또
 * 읽는다). reopenable을 주면(목록) 카드 아래에 해제할 수 있는 달 한 줄을 둔다. 달이 없으면(기준일 없음) 그 까닭만 보인다.
 */
export function ClosingChecklist({
  closing,
  title,
  reopenable,
}: {
  closing: PeriodClosing | undefined;
  title: string;
  reopenable?: string;
}) {
  const overview = usePeriodClosingList(FIRST_CLOSING_PAGE).data;
  const period = closing?.period;
  const run = useIntegrityRun();
  const canClose = useCan("CLOSING");
  const canAudit = useCan("AUDIT_VIEW");
  const [dialog, setDialog] = useState<{ target?: ClosingTarget; open: boolean; key: number }>({
    open: false,
    key: 0,
  });
  const openDialog = (target: ClosingTarget) =>
    setDialog((d) => ({ target, open: true, key: d.key + 1 }));

  if (!overview) return null;
  const closable = !!closing?.closable;
  const rows: ChecklistRow[] = closing
    ? closingRows(closing, overview)
    : [
        {
          key: "cutover",
          status: "blocked",
          text: overview.cutoverDate
            ? `기준일(${overview.cutoverDate})이 든 달부터 마감합니다`
            : "기준일을 정한 뒤 마감할 수 있습니다",
        },
      ];

  const actions =
    closable || canAudit ? (
      <>
        {closable && (
          <PermissionHint need="CLOSING" text="마감은 마감 권한자가 합니다">
            <Button
              variant="contained"
              aria-label={`${period} 마감`}
              onClick={() => openDialog({ period: period!, action: "close" })}
            >
              마감
            </Button>
          </PermissionHint>
        )}
        <Can need="AUDIT_VIEW">
          <Button variant="outlined" onClick={() => run.mutate()} disabled={run.isPending}>
            정합성 점검 다시 돌리기
          </Button>
        </Can>
      </>
    ) : undefined;

  const footer = reopenable && (
    <Stack direction="row" spacing={1} sx={{ alignItems: "center", flexWrap: "wrap" }}>
      <Typography variant="body2">해제할 수 있는 달 {reopenable}</Typography>
      {canClose && (
        <Button
          size="small"
          color="error"
          aria-label={`${reopenable} 마감 해제`}
          onClick={() => openDialog({ period: reopenable, action: "reopen" })}
        >
          해제
        </Button>
      )}
    </Stack>
  );

  return (
    <Stack spacing={1} sx={{ mb: 2 }}>
      <ChecklistCard title={title} rows={rows} actions={actions} footer={footer || undefined} />
      {run.isSuccess && <Alert severity="info">{runSummary(run.data)}</Alert>}
      {run.isError && <WorkError error={run.error} />}
      {dialog.target && (
        <ClosingDialog
          key={dialog.key}
          open={dialog.open}
          target={dialog.target}
          onClose={() => setDialog((d) => ({ ...d, open: false }))}
        />
      )}
    </Stack>
  );
}

/**
 * 금액 확인(마감을 막지 않음, `COST_VIEW`만). 그 달 말(이번 달이면 오늘) 기준 단가를 모르는 재고 수를 재고 평가액 조회의
 * unknownQuantity로 보이고 그 기준일의 재고 평가액으로 잇는다.
 */
export function ClosingCostCheck({ period }: { period: string }) {
  const canView = useCan("COST_VIEW");
  const overview = usePeriodClosingList(FIRST_CLOSING_PAGE).data;
  const asOfDate = overview && period < currentMonth(overview) ? monthEnd(period) : today();
  const valuation = useStockValuation({ asOfDate, page: 1, size: 1 }, canView && !!overview);
  const data = valuation.data;
  if (!canView || !data) return null;
  const unknown = data.unknownQuantity ?? 0;
  const row: ChecklistRow =
    unknown === 0
      ? { status: "ok", text: `${asOfDate} 기준 단가를 모르는 재고 없음` }
      : {
          status: "info",
          text: `${asOfDate} 기준 단가를 모르는 재고 ${formatQuantity(unknown)}개`,
          link: { to: `${VALUATION_PATH}?asOfDate=${asOfDate}`, label: "재고 평가액 보기" },
        };
  return (
    <Stack sx={{ mb: 2 }}>
      <ChecklistCard title="금액 확인(마감을 막지 않음)" rows={[row]} />
    </Stack>
  );
}

/**
 * 마감·해제 확인. 마감은 그달 말 재고를 스냅샷으로 남기고 그달 날짜의 처리와 그달로 귀속된 금액을 잠근다. 해제는 사유가
 * 필요하고, 다시 마감하면 스냅샷 버전이 오른다.
 */
export function ClosingDialog({
  open,
  target,
  onClose,
}: {
  open: boolean;
  target: ClosingTarget;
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
              마감하면 이 달 말 재고를 스냅샷으로 남기고, 이 달 날짜로는 처리·취소할 수 없습니다. 이
              달로 귀속된 단가·부대비용·대여료·초기 단가도 고치거나 비울 수 없게 됩니다. 마감 전에
              정합성 점검을 다시 돌려 해결 안 된 결과가 있으면 마감하지 않습니다. 마감 뒤 오류는
              처리 상세의 "재고 조정"으로 이번 달에 바로잡습니다.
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
