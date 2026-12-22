import {
  Box,
  Alert,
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
import { TransactionAllocationsTable } from "../allocation/AllocationParts";
import { useState } from "react";
import { Link, useParams } from "react-router";
import { useCan } from "../../auth/can";
import { DetailItem, DetailList, StatusChip } from "../common/DetailList";
import { formatDateTime } from "../common/lists";
import { LongCell } from "../common/ListTable";
import { ReviewNotice } from "../admin/ReviewNotice";
import type { ReviewSummary } from "../admin/reviews";
import { PageHeader } from "../common/PageHeader";
import { QueryState } from "../common/QueryState";
import { EQUIPMENT_PATH, serialLabel } from "../equipment/equipment";
import { NextSteps, useJustDone } from "../common/NextSteps";
import { PROJECTS_PATH, TRADE_DOCUMENTS_PATH, useTradeDocument } from "../project/projects";
import { SUPPLIER_RETURN_PATH } from "../delivery/returns";
import { STOCK_COUNTS_PATH } from "./stockCounts";
import {
  conditionLabel,
  CORRECTED_LABEL,
  correctedLinkLabel,
  ownerLabel,
  reasonCodeLabel,
  relatedLinkLabel,
  signed,
  type StockTransaction,
  TRANSACTIONS_PATH,
  transactionStatusLabel,
  transactionStatusTone,
  transactionTypeLabel,
  useTransaction,
} from "./inventory";
import { adjustmentPath } from "./AdjustmentScreen";
import { useClosedMonth } from "./closing";
import { OPENING_COSTS_PATH, unplannedCostsOf } from "../cost/prices";
import { correctable, correctionPath, useCanCorrect } from "./correction";
import { LOANS_PATH } from "../loan/loans";
import { nextStepsFor, type NextPlan } from "./nextSteps";
import { RepairInButton } from "./RepairScreens";
import { ReversalDialog, reversibleLines } from "./ReversalDialog";

/**
 * 처리 묶음의 출처 링크. 취소 처리면 취소한 원래 처리, 정정으로 다시 기록한 처리면 정정 전 처리, 정정된 처리(와 그때 생긴
 * 취소 처리)면 정정한 처리, 오류 조정이면 원래 처리, 실사 조정이면 그 실사(referenceNo는
 * 그 번호), 거래 문서·대차 문서면 그 문서로 간다. 거래 문서는 그 문서 번호를 링크 글자로 쓴다(documentNo, U5-11).
 * 없으면 null.
 */
function sourceLinks(t: StockTransaction, documentNo?: string) {
  const id = t.source?.id;
  const links = [];
  if (t.relatedTransactionId) {
    links.push(
      <Link key="related" to={`${TRANSACTIONS_PATH}/${t.relatedTransactionId}`}>
        {relatedLinkLabel(t.transactionType)}
      </Link>,
    );
  }
  if (t.correctedBy?.transactionId) {
    links.push(
      <Link key="corrected" to={`${TRANSACTIONS_PATH}/${t.correctedBy.transactionId}`}>
        {correctedLinkLabel(t.correctedBy.transactionNo)}
      </Link>,
    );
  }
  if (t.source?.type === "STOCK_TRANSACTION" && id) {
    links.push(
      <Link key="source" to={`${TRANSACTIONS_PATH}/${id}`}>
        원래 처리 {t.referenceNo} 보기
      </Link>,
    );
  } else if (t.source?.type === "STOCK_COUNT" && id) {
    links.push(
      <Link key="source" to={`${STOCK_COUNTS_PATH}/${id}`}>
        실사 {t.referenceNo} 보기
      </Link>,
    );
  } else if (t.source?.type === "PROJECT" && id) {
    links.push(
      <Link key="source" to={`${PROJECTS_PATH}/${id}`}>
        프로젝트 보기
      </Link>,
    );
  } else if (t.source?.type === "LOAN_DOCUMENT" && id) {
    links.push(
      <Link key="source" to={`${LOANS_PATH}/${id}`}>
        대차 문서 보기
      </Link>,
    );
  } else if (t.source?.type === "TRADE_DOCUMENT" && id) {
    links.push(
      <Link key="source" to={`${TRADE_DOCUMENTS_PATH}/${id}`}>
        {t.transactionType === "UNPLANNED_RECEIPT"
          ? documentNo
            ? `관련 발주 ${documentNo}`
            : "관련 발주 보기"
          : (documentNo ?? "거래 문서 보기")}
      </Link>,
    );
  }
  return links.length === 0 ? null : (
    <Stack component="span" direction="row" spacing={2} sx={{ flexWrap: "wrap" }}>
      {links}
    </Stack>
  );
}

/**
 * 처리가 승인 대기·반려·거둠이고 그 승인 요청이 같은 상태면 그 요청. 처리 상태 안내를 따로 두지 않고 요청 줄에 합친다(실사 상세와
 * 같다). 요청이 없거나 상태가 어긋나면(옛 자료) 처리 상태 안내를 그대로 보인다.
 */
function mergedApproval(t: StockTransaction): ReviewSummary | undefined {
  const review = t.reviews?.find((r) => r.kind === "APPROVAL");
  if (t.status === "DRAFT" && review?.status === "PENDING") return review;
  if (t.status === "REJECTED" && review?.status === "REJECTED") return review;
  if (t.status === "WITHDRAWN" && review?.status === "WITHDRAWN") return review;
  return undefined;
}

/** 승인 요청 줄에 덧붙이는 재고 반영 안내(처리 상태별). */
const APPROVAL_NEXT: Record<string, string> = {
  DRAFT: "승인하면 승인한 날로 재고에 반영됩니다. 아래 줄은 요청한 줄입니다.",
  REJECTED: "재고에 반영되지 않았습니다. 아래 줄은 요청한 줄입니다.",
  WITHDRAWN: "재고에 반영되지 않았습니다. 아래 줄은 요청한 줄입니다.",
};

function JustDone({ message, plan }: { message: string; plan: NextPlan }) {
  return <NextSteps message={message} steps={plan.steps} />;
}

/**
 * S-49 처리 상세. 처리 묶음 하나와 원장 줄을 본다. 옮기기는 나가는 줄(−)과 들어오는 줄(+)이 짝으로
 * 보인다. 취소된 줄은 취소한 처리로, 취소 처리는 원래 처리로 이어진다. 처리 취소는 STOCK_OPERATE(초기
 * 재고는 STOCK_ADJUST도). 정정은 유형별 입력 화면을 원래 값으로 채워 연다(STOCK_OPERATE, 초기 재고는
 * STOCK_ADJUST). 마감된 달의 처리는 취소·정정 대신 재고 조정(S-83, STOCK_ADJUST)으로 이번 달에 바로잡는다.
 * 제목은 유형 이름과 처리 번호다. 처리 화면이 성공 뒤 이리로 옮기며 doneState를 넘기면 맨 위에 결과와 유형별 다음 할 일을 보인다.
 */
/** 이 처리의 줄에 단가를 넣는 화면. 초기 재고와 발주 없이 입고만 있다. */
function entryCostPath(t: { id?: string; transactionType?: string }): string | undefined {
  if (!t.id) return undefined;
  if (t.transactionType === "OPENING") return `${OPENING_COSTS_PATH}?transactionId=${t.id}`;
  if (t.transactionType === "UNPLANNED_RECEIPT") return unplannedCostsOf(t.id);
  return undefined;
}

export function TransactionDetailScreen() {
  const { id = "" } = useParams();
  const transaction = useTransaction(id);
  const t = transaction.data;
  const isOpening = t?.transactionType === "OPENING";
  const canReverse = useCan(isOpening ? ["STOCK_OPERATE", "STOCK_ADJUST"] : "STOCK_OPERATE");
  const canCorrect = useCanCorrect(t);
  const canAdjust = useCan("STOCK_ADJUST");
  const canViewCost = useCan("COST_VIEW");
  const canRepairIn = useCan("STOCK_OPERATE");
  // 마감된 달의 처리는 취소·정정이 막히므로(PERIOD_CLOSED) 그 버튼 대신 재고 조정을 보인다.
  const closed = useClosedMonth(t?.businessDate).closed;
  const [reversal, setReversal] = useState({ open: false, key: 0 });
  const reversedBy = new Map(t?.reversedBy?.map((r) => [r.lineNo, r.transactionId]));
  // 출처 거래 문서는 관련 링크의 문서 번호로 읽는다. 처리하고 옮겨 왔으면 다음 할 일을 보이는데, 발주 입고는 이어서
  // 입고·배정을 정하는 데에도 이 문서를 쓴다.
  const [justDone, dismissDone] = useJustDone();
  const sourceDocument = useTradeDocument(
    t?.source?.type === "TRADE_DOCUMENT" ? (t.source.id ?? "") : "",
  );
  const documentNo = sourceDocument.data?.documentNo;

  return (
    <QueryState
      query={transaction}
      notFound="없는 처리입니다."
      back={{ to: TRANSACTIONS_PATH, label: "처리 이력" }}
    >
      {(t) => (
        <Box>
          <PageHeader
            back={{ to: TRANSACTIONS_PATH, label: "처리 이력" }}
            title={`${transactionTypeLabel(t.transactionType)} ${t.transactionNo ?? ""}`.trim()}
            status={
              <>
                <StatusChip
                  label={transactionStatusLabel(t.status)}
                  tone={transactionStatusTone(t.status)}
                />
                {/* 정정된 원래 처리. 정정 때 생긴 취소 처리는 유형이 이미 "처리 취소"라 링크만 둔다. */}
                {t.correctedBy && t.transactionType !== "REVERSAL" && (
                  <StatusChip label={CORRECTED_LABEL} tone="neutral" />
                )}
              </>
            }
            actions={
              <>
                {!closed && canCorrect && correctable(t) && (
                  <Button variant="outlined" component={Link} to={correctionPath(t.id!)}>
                    정정
                  </Button>
                )}
                {closed && canAdjust && t.status === "POSTED" && (
                  <Button variant="outlined" component={Link} to={adjustmentPath(t.id!)}>
                    재고 조정
                  </Button>
                )}
                {/* 방금 수리 보냈으면 다음 할 일이 같은 "수리 받기"를 주 동작으로 보이므로 여기서는 감춘다. */}
                {!justDone &&
                  canRepairIn &&
                  t.transactionType === "REPAIR_OUT" &&
                  t.status === "POSTED" && <RepairInButton transaction={t} />}
                {/* 발주가 없는 입고는 단가를 입고 줄에 넣는다(초기 재고·발주 없이 입고, INV-74). */}
                {canViewCost && t.status === "POSTED" && entryCostPath(t) && (
                  <Button variant="outlined" component={Link} to={entryCostPath(t)!}>
                    단가
                  </Button>
                )}
                {canRepairIn &&
                  t.transactionType === "UNPLANNED_RECEIPT" &&
                  reversibleLines(t).length > 0 && (
                    <Button
                      variant="outlined"
                      component={Link}
                      to={`${SUPPLIER_RETURN_PATH}?unplanned=${t.id}`}
                    >
                      공급사 반품
                    </Button>
                  )}
                {!closed && canReverse && reversibleLines(t).length > 0 && (
                  <Button
                    variant="outlined"
                    color="error"
                    onClick={() => {
                      dismissDone();
                      setReversal((r) => ({ open: true, key: r.key + 1 }));
                    }}
                  >
                    처리 취소
                  </Button>
                )}
              </>
            }
          />
          {justDone && <JustDone message={justDone} plan={nextStepsFor(t, sourceDocument.data)} />}
          {/* 폐기·발주 없이 입고의 승인·확인 요청: 누가 처리하는지, 반려됐으면 사유와 결정한 사람(U4-5). */}
          <ReviewNotice
            reviews={t.reviews}
            follow={(r) => (r === mergedApproval(t) ? APPROVAL_NEXT[t.status ?? ""] : undefined)}
          />
          {t.status === "DRAFT" && !mergedApproval(t) && (
            <Alert severity="warning" sx={{ mb: 2 }}>
              승인 대기 중입니다. 승인자가 승인하면 승인한 날로 재고에 반영됩니다. 아래 줄은 요청한
              줄입니다.
            </Alert>
          )}
          {(t.status === "REJECTED" || t.status === "WITHDRAWN") && !mergedApproval(t) && (
            <Alert severity="info" sx={{ mb: 2 }}>
              {t.status === "WITHDRAWN" ? "거둔 요청입니다." : "반려된 요청입니다."} 재고에 반영되지
              않았습니다. 아래 줄은 요청한 줄입니다.
            </Alert>
          )}
          <DetailList label="처리 정보">
            <DetailItem label="유형">{transactionTypeLabel(t.transactionType)}</DetailItem>
            <DetailItem label="처리 날짜">{t.businessDate}</DetailItem>
            <DetailItem label="처리한 사람">
              {t.createdBy?.name} ({formatDateTime(t.createdAt)})
            </DetailItem>
            {t.approvedBy && (
              <DetailItem label="승인한 사람">
                {t.approvedBy.name} ({formatDateTime(t.approvedAt)})
              </DetailItem>
            )}
            {t.counterpartyPartner && (
              <DetailItem label="거래처">{t.counterpartyPartner.partnerName}</DetailItem>
            )}
            {t.referenceNo &&
              t.source?.type !== "STOCK_TRANSACTION" &&
              t.source?.type !== "STOCK_COUNT" && (
                <DetailItem label="거래명세서 번호">{t.referenceNo}</DetailItem>
              )}
            {sourceLinks(t) && <DetailItem label="관련">{sourceLinks(t, documentNo)}</DetailItem>}
            {t.reason && (
              <DetailItem label="사유" wide>
                {t.reasonCode && `${reasonCodeLabel(t.reasonCode)} — `}
                {t.reason}
              </DetailItem>
            )}
            {t.note && (
              <DetailItem label="메모" wide>
                {t.note}
              </DetailItem>
            )}
          </DetailList>
          <TableContainer>
            <Table size="small" aria-label="원장 줄" sx={{ whiteSpace: "nowrap" }}>
              <TableHead>
                <TableRow>
                  <TableCell>줄</TableCell>
                  <TableCell>Item Code</TableCell>
                  <TableCell>제품명</TableCell>
                  <TableCell>위치</TableCell>
                  <TableCell>상태</TableCell>
                  <TableCell>소유</TableCell>
                  <TableCell align="right">수량</TableCell>
                  <TableCell>시리얼</TableCell>
                  <TableCell>메모</TableCell>
                  <TableCell>취소</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {t.lines?.map((line) => (
                  <TableRow key={line.id}>
                    <TableCell>{line.lineNo}</TableCell>
                    <TableCell>{line.itemCodeSnapshot}</TableCell>
                    <TableCell>{line.productNameSnapshot}</TableCell>
                    <TableCell>
                      {line.location?.locationCode} {line.location?.locationName}
                    </TableCell>
                    <TableCell>{conditionLabel(line.stockCondition)}</TableCell>
                    <TableCell>
                      {ownerLabel(line.ownerType, line.ownerPartner?.partnerName)}
                    </TableCell>
                    <TableCell align="right">
                      {signed(line.quantityDelta, line.product?.unit)}
                    </TableCell>
                    <TableCell>
                      {line.equipment && (
                        <Link to={`${EQUIPMENT_PATH}/${line.equipment.id}`}>
                          {serialLabel(line.equipment.serialNo)}
                        </Link>
                      )}
                    </TableCell>
                    <LongCell text={line.note} />
                    <TableCell>
                      {reversedBy.has(line.lineNo) && (
                        <Link
                          to={`${TRANSACTIONS_PATH}/${reversedBy.get(line.lineNo)}`}
                          aria-label={`${line.lineNo}번 줄을 취소한 처리`}
                        >
                          취소됨
                        </Link>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
          {!!t.allocations?.length && (
            <Box sx={{ mt: 3 }}>
              <Typography variant="h6" component="h2" sx={{ mb: 1 }}>
                이 처리의 배정
              </Typography>
              <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
                이 처리가 소진(출고)·전환(입고·검수)한 배정과, 재고·발주 잔량이 줄어 자동으로 풀린
                배정입니다. 자동으로 풀리면 배정한 사람에게 알림이 갑니다. 처리 취소로 되돌린 만큼은
                뺐습니다.
              </Typography>
              <TransactionAllocationsTable allocations={t.allocations} />
            </Box>
          )}
          {reversal.key > 0 && (
            <ReversalDialog
              key={reversal.key}
              open={reversal.open}
              transaction={t}
              onClose={() => setReversal((r) => ({ ...r, open: false }))}
            />
          )}
        </Box>
      )}
    </QueryState>
  );
}
