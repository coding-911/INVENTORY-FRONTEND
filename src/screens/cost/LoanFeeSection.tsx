import {
  Box,
  Button,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from "@mui/material";
import { useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Link } from "react-router";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { afterLoanFeeChange } from "../../api/invalidation";
import { useCan } from "../../auth/can";
import { DetailItem, DetailList } from "../common/DetailList";
import { QueryNotice } from "../common/QueryState";
import type { Loan } from "../loan/loans";
import { PROJECTS_PATH, projectLabel } from "../project/projects";
import { LockedChip } from "./attribution";
import { costChangesOf } from "./costChanges";
import { KRW, useMinorUnits } from "./currencies";
import {
  extraCostTypeLabel,
  LOAN_FEE_BASES,
  useExtraCosts,
  useLoanFee,
  type LoanFee,
  type LoanFeeBasis,
} from "./extraCosts";
import { PriceDialog, termsOf, type PriceValues } from "./PriceDialog";
import { formatAmount, periodLabel, plainAmount } from "./prices";

const basisLabel = (v: LoanFeeBasis | undefined) =>
  LOAN_FEE_BASES.find((b) => b.value === v)?.label ?? "";

function initialOf(fee: LoanFee | undefined): PriceValues {
  return {
    amount: plainAmount(fee?.amount),
    currency: fee?.currency ?? KRW,
    exchangeRate: fee?.amount && fee.currency !== KRW ? plainAmount(fee.exchangeRate) : "",
    exchangeRateDate: fee?.exchangeRateDate ?? "",
    taxType: "",
    note: "",
    attributionBasis: fee?.attributionBasis ?? "SETTLED_DATE",
    attributionDate: fee?.attributionDate ?? "",
    reason: "",
  };
}

/**
 * S-72 대여료 (빌려준 대차, COST_VIEW, 가이드 K2·INV-68). 받을 대여료 금액·통화·환율과 귀속월을 본다. STOCK_OPERATE 그리고
 * COST_EDIT이면 취소되지 않은 대차에 넣고 고치고 비운다(넣은 것을 바꾸거나 비우면 사유). 귀속 기준은 마지막 정산일(기본)·기한·
 * 직접 고름이고, 귀속월이 마감된 대여료는 바꿀 수 없어 버튼 자리에 "잠김"과 까닭을 보인다(#103, INV-85). 마감된 달로는
 * 처음 넣을 수도 없어 대화상자에서 미리 막는다.
 */
export function LoanFeeSection({ loan, title }: { loan: Loan; title: string }) {
  const fee = useLoanFee(loan.id!);
  const minorUnit = useMinorUnits();
  const canEdit = useCan(["STOCK_OPERATE", "COST_EDIT"]) && loan.status !== "CANCELLED";
  const queryClient = useQueryClient();
  const current = fee.data?.amount ? fee.data : undefined;
  // 대화상자는 연 때의 대여료로 채우고 그 version을 보낸다. 열려 있는 동안 다시 읽어 와도 넣던 값이 바뀌지 않는다.
  const [target, setTarget] = useState<LoanFee>();
  const [open, setOpen] = useState(false);
  const initial = useMemo(() => initialOf(target), [target]);
  // 기한이 없는 대차는 기한 기준을 고를 수 없다(이미 기한 기준이면 남긴다).
  const bases = LOAN_FEE_BASES.filter(
    (b) => b.value !== "DUE_DATE" || loan.dueDate || target?.attributionBasis === "DUE_DATE",
  );
  // 마지막 정산일은 반영된 정산 중 가장 늦은 날이다(서버의 귀속일과 같다). 정산 전이면 귀속월이 없다.
  const lastSettled = (loan.settlements ?? [])
    .filter((s) => s.status === "POSTED" && s.settledDate)
    .map((s) => s.settledDate!)
    .sort()
    .at(-1);

  async function save(values: PriceValues, clear: boolean) {
    const result = unwrap(
      await api.PATCH("/api/v1/cost/loan-fee/{loanDocumentId}", {
        params: { path: { loanDocumentId: loan.id! } },
        body: clear
          ? { version: target?.version, reason: values.reason.trim() || undefined }
          : {
              amount: values.amount.trim(),
              ...termsOf(values),
              attributionBasis: values.attributionBasis as LoanFeeBasis,
              version: target?.version,
              reason: values.reason.trim() || undefined,
            },
      }),
    );
    await afterLoanFeeChange(queryClient, loan.id!);
    return result;
  }

  return (
    <Box component="section" aria-label="대여료" sx={{ mb: 3 }}>
      <Stack direction="row" sx={{ alignItems: "baseline", mb: 1, gap: 2 }}>
        <Typography variant="h6" component="h2">
          대여료
        </Typography>
        <Box sx={{ flexGrow: 1 }} />
        <Link to={costChangesOf("targetId", loan.id!)}>대여료 변경 이력</Link>
        {canEdit && fee.data && current?.locked && (
          <LockedChip period={current.attributionPeriod} />
        )}
        {canEdit && fee.data && !current?.locked && (
          <Button
            size="small"
            variant="outlined"
            onClick={() => {
              setTarget(current);
              setOpen(true);
            }}
            aria-label={`${title} 대여료 ${current ? "고치기" : "넣기"}`}
          >
            {current ? "고치기" : "넣기"}
          </Button>
        )}
      </Stack>
      <QueryNotice query={fee} />
      {fee.data &&
        (current ? (
          <DetailList label="대여료">
            <DetailItem label="금액">
              {formatAmount(current.amount, minorUnit(current.currency))} {current.currency}
              {current.currency !== KRW &&
                ` (환율 ${formatAmount(current.exchangeRate)}, ${current.exchangeRateDate})`}
            </DetailItem>
            <DetailItem label="원화 금액">{formatAmount(current.amountKrw)}원</DetailItem>
            <DetailItem label="귀속 기준">
              {basisLabel(current.attributionBasis)}
              {current.attributionBasis === "MANUAL" && ` ${current.attributionDate}`}
            </DetailItem>
            <DetailItem label="귀속월">
              {/* 마지막 정산일 기준인데 정산 전이면 귀속월이 없다. */}
              {current.attributionPeriod ? periodLabel(current) : "정산 전"}
            </DetailItem>
          </DetailList>
        ) : (
          <Typography color="text.secondary">넣은 대여료가 없습니다.</Typography>
        ))}
      <PriceDialog
        open={open}
        title={`대여료 ${target ? "고치기" : "넣기"}`}
        summary={`${title} · 기한 ${loan.dueDate ?? "없음"}`}
        amountLabel="대여료"
        initial={initial}
        hasPrice={!!target}
        reasonRequired={!!target}
        bases={bases}
        attributionDates={{ SETTLED_DATE: lastSettled, DUE_DATE: loan.dueDate }}
        blockNew
        onSave={save}
        onReload={() => afterLoanFeeChange(queryClient, loan.id!)}
        onClose={() => setOpen(false)}
      />
    </Box>
  );
}

/**
 * S-72 대여료 비용 (빌려 온 대차, COST_VIEW). 이 차입에 연결한 대여료·기타 부대비용과 원화 합계를 본다. 넣고 고치는 것은
 * 그 비용의 프로젝트 화면(S-36)에서 한다.
 */
export function LoanRentalCostSection({ loan }: { loan: Loan }) {
  const costs = useExtraCosts({ loanDocumentId: loan.id!, page: 1, size: 50 });
  const minorUnit = useMinorUnits();
  const items = costs.data?.items ?? [];
  return (
    <Box component="section" aria-label="대여료 비용" sx={{ mb: 3 }}>
      <Stack direction="row" sx={{ alignItems: "baseline", mb: 1, gap: 2 }}>
        <Typography variant="h6" component="h2">
          대여료 비용
        </Typography>
        {costs.data && (
          <Typography color="text.secondary">합계 {formatAmount(costs.data.totalKrw)}원</Typography>
        )}
      </Stack>
      <QueryNotice query={costs} />
      {costs.data &&
        (items.length === 0 ? (
          <Typography color="text.secondary">
            이 차입에 연결한 비용이 없습니다. 대여료는 프로젝트 화면의 부대비용에서 넣습니다.
          </Typography>
        ) : (
          <TableContainer>
            <Table size="small" aria-label="대여료 비용" sx={{ whiteSpace: "nowrap" }}>
              <TableHead>
                <TableRow>
                  <TableCell>비용 발생일</TableCell>
                  <TableCell>종류</TableCell>
                  <TableCell align="right">금액</TableCell>
                  <TableCell align="right">원화 금액</TableCell>
                  <TableCell>프로젝트</TableCell>
                  <TableCell>메모</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {items.map((cost) => (
                  <TableRow key={cost.id}>
                    <TableCell>{cost.costDate}</TableCell>
                    <TableCell>{extraCostTypeLabel(cost.costType)}</TableCell>
                    <TableCell align="right">
                      {formatAmount(cost.amount, minorUnit(cost.currency))} {cost.currency}
                    </TableCell>
                    <TableCell align="right">{formatAmount(cost.amountKrw)}</TableCell>
                    <TableCell>
                      {cost.project && (
                        <Link to={`${PROJECTS_PATH}/${cost.project.id}`}>
                          {projectLabel(cost.project)}
                        </Link>
                      )}
                    </TableCell>
                    <TableCell sx={{ whiteSpace: "normal", minWidth: 120 }}>
                      {cost.note ?? ""}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        ))}
    </Box>
  );
}
