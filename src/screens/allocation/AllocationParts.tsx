import {
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from "@mui/material";
import { Link } from "react-router";
import type { components } from "../../api/schema";
import { formatQuantity, formatQuantityUnit } from "../common/lists";
import { TRADE_DOCUMENTS_PATH } from "../project/projects";
import {
  ALLOCATION_SOURCES,
  allocationPath,
  allocationSourceLabel,
  targetLabel,
  targetPath,
  tradeLineLabel,
  type Allocation,
  type AllocationSummary,
} from "./allocations";

/** 출처. 예정 배정과 그 전환 배정은 출처 발주 품목을 함께 보여 준다(문서로 가는 길). */
export function AllocationSourceText({ allocation }: { allocation: Allocation }) {
  const line = allocation.sourceTradeLine;
  return (
    <>
      {allocationSourceLabel(allocation.sourceType)}
      {line?.documentId && (
        <>
          {" ("}
          <Link to={`${TRADE_DOCUMENTS_PATH}/${line.documentId}`}>{tradeLineLabel(line)}</Link>
          {")"}
        </>
      )}
    </>
  );
}

const SUMMARY_FIELDS: Record<string, keyof AllocationSummary> = {
  STOCK: "stockQuantity",
  RECEIVED: "receivedQuantity",
  PLANNED: "plannedQuantity",
};

/** 조건에 맞는 배정 중인 배정의 남은 수량을 출처별로 (API "배정 목록" summary). */
export function AllocationSummaryLine({ summary }: { summary?: AllocationSummary }) {
  if (!summary) return null;
  return (
    <Typography variant="body2" aria-label="출처별 배정 중 수량">
      배정 중인 남은 수량:{" "}
      {ALLOCATION_SOURCES.map(
        (s) => `${s.label} ${formatQuantity(summary[SUMMARY_FIELDS[s.value]!] ?? 0)}`,
      ).join(" · ")}
    </Typography>
  );
}

export type ReleasedAllocation = components["schemas"]["ReleasedAllocationRef"];
export type TransactionAllocation = components["schemas"]["TransactionAllocationRef"];

/** 풀린 배정의 대상. 프로젝트가 없으면 차입 상환 배정이다. */
const releasedTarget = (r: ReleasedAllocation) => ({
  type: r.loanDocument ? ("LOAN_REPAY" as const) : ("PROJECT" as const),
  project: r.project,
  loanDocument: r.loanDocument,
});

/** 잔량 마감으로 자동으로 풀린 배정 (규칙 #88, 배정한 사람에게는 알림도 간다). */
export function ReleasedAllocationsTable({ released }: { released: ReleasedAllocation[] }) {
  return (
    <TableContainer>
      <Table size="small" aria-label="풀린 배정" sx={{ whiteSpace: "nowrap" }}>
        <TableHead>
          <TableRow>
            <TableCell>배정 대상</TableCell>
            <TableCell>Item Code</TableCell>
            <TableCell>제품명</TableCell>
            <TableCell align="right">푼 수량</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {released.map((r) => (
            <TableRow key={r.id}>
              <TableCell>
                <Link to={allocationPath(r.id!)}>{targetLabel(releasedTarget(r))}</Link>
              </TableCell>
              <TableCell>{r.product?.itemCode}</TableCell>
              <TableCell>{r.product?.productName}</TableCell>
              <TableCell align="right">{formatQuantityUnit(r.quantity, r.product?.unit)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableContainer>
  );
}

/** 처리 상세의 배정 동작 이름. 전환은 전환 전·뒤 출처를 함께 보인다(예: "전환 (예정 → 보유)"). */
export function transactionAllocationAction(a: TransactionAllocation): string {
  if (a.action === "CONSUME") return "소진";
  if (a.action === "RELEASE") return "자동 해제";
  return `전환 (${allocationSourceLabel(a.fromSourceType)} → ${allocationSourceLabel(a.sourceType)})`;
}

/**
 * 이 처리가 소진(출고)·전환(입고·검수)하거나 자동으로 푼 배정 (AL3, 규칙 #88). 처리 취소로 되돌린 만큼은 서버가 빼서 준다.
 * 배정은 배정 상세로, 대상은 프로젝트·대차 상세로 간다.
 */
export function TransactionAllocationsTable({
  allocations,
}: {
  allocations: TransactionAllocation[];
}) {
  return (
    <TableContainer>
      <Table size="small" aria-label="이 처리의 배정" sx={{ whiteSpace: "nowrap" }}>
        <TableHead>
          <TableRow>
            <TableCell>한 일</TableCell>
            <TableCell>배정 대상</TableCell>
            <TableCell>Item Code</TableCell>
            <TableCell>제품명</TableCell>
            <TableCell align="right">수량</TableCell>
            <TableCell>배정</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {allocations.map((a) => {
            const target = {
              type: a.targetType === "LOAN_REPAY" ? ("LOAN_REPAY" as const) : ("PROJECT" as const),
              project: a.project,
              loanDocument: a.loanDocument,
            };
            return (
              <TableRow key={`${a.id}-${a.action}-${a.fromSourceType ?? ""}`}>
                <TableCell>{transactionAllocationAction(a)}</TableCell>
                <TableCell>
                  <Link to={targetPath(target)}>{targetLabel(target)}</Link>
                </TableCell>
                <TableCell>{a.product?.itemCode}</TableCell>
                <TableCell>{a.product?.productName}</TableCell>
                <TableCell align="right">
                  {formatQuantityUnit(a.quantity, a.product?.unit)}
                </TableCell>
                <TableCell>
                  <Link to={allocationPath(a.id!)}>배정 보기</Link>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </TableContainer>
  );
}

/** 동작이 끝난 뒤 풀린 배정을 알려 주는 대화상자. */
export function ReleasedAllocationsDialog({
  open,
  released,
  text,
  onClose,
}: {
  open: boolean;
  released: ReleasedAllocation[];
  text: string;
  onClose: () => void;
}) {
  return (
    <Dialog open={open} onClose={onClose} maxWidth="md">
      <DialogTitle>풀린 예정 배정</DialogTitle>
      <DialogContent>
        <DialogContentText sx={{ mb: 2 }}>{text}</DialogContentText>
        <ReleasedAllocationsTable released={released} />
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>닫기</Button>
      </DialogActions>
    </Dialog>
  );
}
