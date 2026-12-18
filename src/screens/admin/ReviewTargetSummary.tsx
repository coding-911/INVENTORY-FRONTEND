import {
  Link as MuiLink,
  Paper,
  Skeleton,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from "@mui/material";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { DetailItem, DetailList } from "../common/DetailList";
import { formatQuantity } from "../common/lists";
import { serialLabel } from "../equipment/equipment";
import { reasonCodeLabel, signed, useTransaction, type LedgerLine } from "../inventory/inventory";
import {
  hasDifference,
  serialResultLabel,
  useStockCount,
  type StockCountLine,
} from "../inventory/stockCounts";
import { useLoan, type Loan } from "../loan/loans";
import { requestTypeLabel, targetPath, type ReviewRequest } from "./reviews";

/**
 * S-90 승인 상세 맨 위의 "승인할 내용"(확인 종류는 "확인할 내용"). 대상 화면을 오가지 않고 판단하게 유형마다 대상 상세에서
 * 승인할 것만 보인다: 폐기는 처리할 줄과 사유, 발주 없이 입고는 입고 줄·업체·사유, 대여 출고는 대차 품목·업체·기한, 동급
 * 정산은 승인 대기 정산 줄(원래 제품 → 대체 제품), 실사 차이는 차이 있는 줄과 시리얼 차이. 시리얼·기한 변경은 요청 요약에
 * 이미 "전 → 후"가 있어 그 글을 크게 보인다(기한 변경은 대차 변경 이력의 사유를 덧붙인다). 대상을 못 읽으면(권한·삭제)
 * 요약 한 줄로 물러선다. 대상 상세 조회는 대상 화면과 같은 캐시를 쓴다.
 */
export function ReviewTargetSummary({ review }: { review: ReviewRequest }) {
  const title = review.kind === "CONFIRM" ? "확인할 내용" : "승인할 내용";
  const to = targetPath(review.target);
  return (
    <Paper component="section" variant="outlined" aria-label={title} sx={{ p: 2, mb: 2 }}>
      <Typography variant="subtitle1" component="h3" sx={{ mb: 1, fontWeight: 600 }}>
        {title}
      </Typography>
      <Content review={review} />
      {to && (
        <MuiLink component={Link} to={to} variant="body2" sx={{ display: "inline-block", mt: 1 }}>
          대상 보기
        </MuiLink>
      )}
    </Paper>
  );
}

function Content({ review }: { review: ReviewRequest }) {
  const type = review.target?.type;
  const id = review.target?.id;
  if (!id) return <Fallback review={review} />;
  switch (review.requestType) {
    case "DISPOSAL":
    case "UNPLANNED_RECEIPT":
      if (type === "STOCK_TRANSACTION") return <TransactionContent review={review} id={id} />;
      break;
    case "LOAN_OUT":
    case "EQUIVALENT_SETTLEMENT":
      if (type === "LOAN_DOCUMENT") return <LoanContent review={review} id={id} />;
      break;
    case "LOAN_DUE_CHANGE":
      if (type === "LOAN_DOCUMENT") return <DueChangeContent review={review} id={id} />;
      break;
    case "COUNT_DIFFERENCE":
      if (type === "STOCK_COUNT") return <CountContent review={review} id={id} />;
      break;
    case "SERIAL_CHANGE":
      return <ChangeText review={review} />;
  }
  return <Fallback review={review} />;
}

/** 대상을 못 읽었거나 보일 줄이 없을 때: 요청 요약 한 줄. */
function Fallback({ review, note }: { review: ReviewRequest; note?: string }) {
  return (
    <Stack spacing={0.5}>
      {note && (
        <Typography variant="body2" color="text.secondary">
          {note}
        </Typography>
      )}
      <Typography sx={{ overflowWrap: "anywhere" }}>
        {review.summary || requestTypeLabel(review.requestType)}
      </Typography>
    </Stack>
  );
}

const NOT_READ = "대상 내용을 불러오지 못해 요청 요약만 보입니다.";

function Loading() {
  return (
    <Stack spacing={1} aria-label="불러오는 중" aria-busy>
      <Skeleton variant="text" width={240} />
      <Skeleton variant="rounded" height={64} />
    </Stack>
  );
}

/** "전 → 후"가 든 요청 요약(시리얼 변경·기한 변경)을 크게. */
function ChangeText({ review }: { review: ReviewRequest }) {
  return (
    <Typography variant="h6" component="p" sx={{ overflowWrap: "anywhere" }}>
      {review.summary || requestTypeLabel(review.requestType)}
    </Typography>
  );
}

const product = (code: string | undefined, name: string | undefined) =>
  [code, name].filter(Boolean).join(" ");

/** 숫자 열(수량·장부·실물·차이)은 머리와 본문을 오른쪽으로 맞춘다. */
const NUMERIC = new Set(["수량", "장부", "실물", "차이"]);

function SummaryTable({
  label,
  head,
  children,
}: {
  label: string;
  head: string[];
  children: ReactNode;
}) {
  return (
    <TableContainer>
      <Table size="small" aria-label={label} sx={{ whiteSpace: "nowrap" }}>
        <TableHead>
          <TableRow>
            {head.map((cell, index) => (
              <TableCell key={index} align={NUMERIC.has(cell) ? "right" : undefined}>
                {cell}
              </TableCell>
            ))}
          </TableRow>
        </TableHead>
        <TableBody>{children}</TableBody>
      </Table>
    </TableContainer>
  );
}

/** 폐기(처리할 줄·사유), 발주 없이 입고(입고한 줄·업체·사유). */
function TransactionContent({ review, id }: { review: ReviewRequest; id: string }) {
  const query = useTransaction(id);
  if (query.isPending) return <Loading />;
  if (!query.data) return <Fallback review={review} note={NOT_READ} />;
  const t = query.data;
  const disposal = review.requestType === "DISPOSAL";
  return (
    <Stack spacing={1.5}>
      <LedgerLines label={disposal ? "폐기할 품목" : "입고한 품목"} lines={t.lines ?? []} />
      <DetailList label="요청 내용">
        {!disposal && <DetailItem label="업체">{t.counterpartyPartner?.partnerName}</DetailItem>}
        <DetailItem label="사유" wide>
          {t.reasonCode && `${reasonCodeLabel(t.reasonCode)} — `}
          {t.reason}
        </DetailItem>
      </DetailList>
    </Stack>
  );
}

function LedgerLines({ label, lines }: { label: string; lines: LedgerLine[] }) {
  return (
    <SummaryTable label={label} head={["Item Code", "제품명", "수량", "시리얼", "위치"]}>
      {lines.map((line) => (
        <TableRow key={line.id ?? line.lineNo}>
          <TableCell>{line.itemCodeSnapshot ?? line.product?.itemCode}</TableCell>
          <TableCell>{line.productNameSnapshot ?? line.product?.productName}</TableCell>
          {/* 폐기 줄은 음수로 오지만 "폐기할 수량"으로 읽힌다. */}
          <TableCell align="right">{formatQuantity(Math.abs(line.quantityDelta ?? 0))}</TableCell>
          <TableCell>{line.equipment ? serialLabel(line.equipment.serialNo) : ""}</TableCell>
          <TableCell>
            {[line.location?.locationCode, line.location?.locationName].filter(Boolean).join(" ")}
          </TableCell>
        </TableRow>
      ))}
    </SummaryTable>
  );
}

/** 대여 출고(품목·업체·기한), 동급 모델 정산(승인 대기 정산 줄). */
function LoanContent({ review, id }: { review: ReviewRequest; id: string }) {
  const query = useLoan(id);
  if (query.isPending) return <Loading />;
  if (!query.data) return <Fallback review={review} note={NOT_READ} />;
  const loan = query.data;
  if (review.requestType === "EQUIVALENT_SETTLEMENT") {
    return <EquivalentSettlements review={review} loan={loan} />;
  }
  return (
    <Stack spacing={1.5}>
      <DetailList label="요청 내용">
        <DetailItem label="업체">{loan.partner?.partnerName}</DetailItem>
        <DetailItem label="기한">{loan.dueDate ?? "없음"}</DetailItem>
        {loan.project && <DetailItem label="프로젝트">{loan.project.projectName}</DetailItem>}
      </DetailList>
      <SummaryTable label="대여할 품목" head={["Item Code", "제품명", "수량"]}>
        {(loan.lines ?? []).map((line) => (
          <TableRow key={line.id ?? line.lineNo}>
            <TableCell>{line.product?.itemCode}</TableCell>
            <TableCell>{line.product?.productName}</TableCell>
            <TableCell align="right">{formatQuantity(line.quantity)}</TableCell>
          </TableRow>
        ))}
      </SummaryTable>
    </Stack>
  );
}

/**
 * 동급 모델 정산: 승인을 기다리는 정산 줄만(원래 제품 → 대체 제품). 정산 기록에는 요청 id가 없어, 처리가 끝난 요청이면
 * (승인 대기 줄이 없으면) 요약으로 물러선다.
 */
function EquivalentSettlements({ review, loan }: { review: ReviewRequest; loan: Loan }) {
  const pending = (loan.settlements ?? []).filter((s) => s.status === "PENDING_APPROVAL");
  if (pending.length === 0) return <Fallback review={review} />;
  const original = (lineNo: number | undefined) =>
    loan.lines?.find((line) => line.lineNo === lineNo)?.product;
  return (
    <Stack spacing={1.5}>
      <DetailList label="요청 내용">
        <DetailItem label="업체">{loan.partner?.partnerName}</DetailItem>
      </DetailList>
      <SummaryTable label="승인할 정산" head={["원래 제품", "", "대체 제품", "수량", "시리얼"]}>
        {pending.map((s) => {
          const from = original(s.lineNo);
          return (
            <TableRow key={s.id}>
              <TableCell>{product(from?.itemCode, from?.productName)}</TableCell>
              <TableCell aria-hidden>→</TableCell>
              <TableCell>{product(s.product?.itemCode, s.product?.productName)}</TableCell>
              <TableCell align="right">{formatQuantity(s.quantity)}</TableCell>
              <TableCell>{s.equipment ? serialLabel(s.equipment.serialNo) : ""}</TableCell>
            </TableRow>
          );
        })}
      </SummaryTable>
    </Stack>
  );
}

/** 기한 변경: 요약("기한 전 → 후")과 변경 이력의 사유(가장 최근 기한 변경). 대차를 못 읽으면 요약만. */
function DueChangeContent({ review, id }: { review: ReviewRequest; id: string }) {
  const query = useLoan(id);
  const change = (query.data?.changes ?? [])
    .filter((c) => c.field === "dueDate")
    .reduce<NonNullable<Loan["changes"]>[number] | undefined>(
      (latest, c) => (!latest || (c.changedAt ?? "") > (latest.changedAt ?? "") ? c : latest),
      undefined,
    );
  return (
    <Stack spacing={1}>
      <ChangeText review={review} />
      {query.isPending ? (
        <Skeleton variant="text" width={240} />
      ) : (
        change?.reason && (
          <DetailList label="요청 내용">
            <DetailItem label="사유" wide>
              {change.reason}
            </DetailItem>
          </DetailList>
        )
      )}
    </Stack>
  );
}

/** 실사 차이: 차이가 있는 품목과 어긋난 시리얼만. */
function CountContent({ review, id }: { review: ReviewRequest; id: string }) {
  const query = useStockCount(id);
  if (query.isPending) return <Loading />;
  if (!query.data) return <Fallback review={review} note={NOT_READ} />;
  const lines = (query.data.lines ?? []).filter(hasDifference);
  if (lines.length === 0) {
    return <Typography color="text.secondary">차이가 있는 품목이 없습니다.</Typography>;
  }
  return (
    <SummaryTable
      label="차이가 있는 품목"
      head={["Item Code", "제품명", "위치", "장부", "실물", "차이", "시리얼 차이"]}
    >
      {lines.map((line) => (
        <TableRow key={line.id}>
          <TableCell>{line.product?.itemCode}</TableCell>
          <TableCell>{line.product?.productName}</TableCell>
          <TableCell>{line.location?.locationCode}</TableCell>
          <TableCell align="right">{formatQuantity(line.bookQuantity)}</TableCell>
          <TableCell align="right">{formatQuantity(line.countedQuantity)}</TableCell>
          <TableCell align="right">{signed(line.difference)}</TableCell>
          <TableCell sx={{ whiteSpace: "normal", minWidth: 200 }}>{serialText(line)}</TableCell>
        </TableRow>
      ))}
    </SummaryTable>
  );
}

/** 어긋난 시리얼을 결과별로: "장부에만 있음 SN-1, SN-2 · 실물에만 있음 SN-3". */
function serialText(line: StockCountLine): string {
  const groups = new Map<string, string[]>();
  for (const s of line.serials ?? []) {
    if (s.result === "MATCHED") continue;
    const label = serialResultLabel(s.result);
    groups.set(label, [...(groups.get(label) ?? []), s.serialNo ?? ""]);
  }
  return [...groups].map(([label, serials]) => `${label} ${serials.join(", ")}`).join(" · ");
}
