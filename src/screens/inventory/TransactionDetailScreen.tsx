import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from "@mui/material";
import { useState } from "react";
import { Link, useParams } from "react-router";
import { errorMessage } from "../../api/errors";
import { useCan } from "../../auth/can";
import { formatDateTime } from "../common/lists";
import { EQUIPMENT_PATH, serialLabel } from "../equipment/equipment";
import { TRADE_DOCUMENTS_PATH } from "../project/projects";
import { STOCK_COUNTS_PATH } from "./stockCounts";
import {
  conditionLabel,
  ownerLabel,
  reasonCodeLabel,
  signed,
  type StockTransaction,
  TRANSACTIONS_PATH,
  transactionStatusLabel,
  transactionTypeLabel,
  useTransaction,
} from "./inventory";
import { adjustmentPath } from "./AdjustmentScreen";
import { isClosedMonth, usePeriodClosings } from "./closing";
import { correctable, correctionPath, useCanCorrect } from "./correction";
import { ReversalDialog, reversibleLines } from "./ReversalDialog";

/**
 * 처리 묶음의 출처. 거래 문서면 거래명세서 번호와 문서 링크, 오류 조정이면 원래 처리, 실사 조정이면 그
 * 실사로 간다(referenceNo는 그 번호).
 */
function SourceInfo({ transaction: t }: { transaction: StockTransaction }) {
  const id = t.source?.id;
  if (t.source?.type === "STOCK_TRANSACTION" && id) {
    return <Link to={`${TRANSACTIONS_PATH}/${id}`}>원래 처리 {t.referenceNo} 보기</Link>;
  }
  if (t.source?.type === "STOCK_COUNT" && id) {
    return <Link to={`${STOCK_COUNTS_PATH}/${id}`}>실사 {t.referenceNo} 보기</Link>;
  }
  return (
    <>
      {t.referenceNo && <Typography>거래명세서 번호: {t.referenceNo}</Typography>}
      {t.source?.type === "TRADE_DOCUMENT" && id && (
        <Link to={`${TRADE_DOCUMENTS_PATH}/${id}`}>
          {t.transactionType === "UNPLANNED_RECEIPT" ? "관련 발주 보기" : "거래 문서 보기"}
        </Link>
      )}
    </>
  );
}

/**
 * S-49 처리 상세. 처리 묶음 하나와 원장 줄을 본다. 옮기기는 나가는 줄(−)과 들어오는 줄(+)이 짝으로
 * 보인다. 취소된 줄은 취소한 처리로, 취소 처리는 원래 처리로 이어진다. 처리 취소는 STOCK_OPERATE(초기
 * 재고는 STOCK_ADJUST도). 정정은 유형별 입력 화면을 원래 값으로 채워 연다(STOCK_OPERATE, 초기 재고는
 * STOCK_ADJUST). 마감된 달의 처리는 취소·정정 대신 재고 조정(S-83, STOCK_ADJUST)으로 이번 달에 바로잡는다.
 */
export function TransactionDetailScreen() {
  const { id = "" } = useParams();
  const transaction = useTransaction(id);
  const t = transaction.data;
  const isOpening = t?.transactionType === "OPENING";
  const canReverse = useCan(isOpening ? ["STOCK_OPERATE", "STOCK_ADJUST"] : "STOCK_OPERATE");
  const canCorrect = useCanCorrect(t);
  const canAdjust = useCan("STOCK_ADJUST");
  // 마감된 달의 처리는 취소·정정이 막히므로(PERIOD_CLOSED) 그 버튼 대신 재고 조정을 보인다.
  const closings = usePeriodClosings();
  const closed = isClosedMonth(closings.data?.periods, t?.businessDate);
  const [reversal, setReversal] = useState({ open: false, key: 0 });
  const reversedBy = new Map(t?.reversedBy?.map((r) => [r.lineNo, r.transactionId]));

  return (
    <Box>
      <Button component={Link} to={TRANSACTIONS_PATH} sx={{ mb: 1 }}>
        ← 처리 이력
      </Button>
      {transaction.isPending && <CircularProgress />}
      {transaction.isError && <Alert severity="error">{errorMessage(transaction.error)}</Alert>}
      {t && (
        <>
          <Stack direction="row" spacing={2} sx={{ mb: 1, alignItems: "center" }}>
            <Typography variant="h5" component="h1">
              {t.transactionNo}
            </Typography>
            {!closed && canReverse && reversibleLines(t).length > 0 && (
              <Button
                variant="outlined"
                color="error"
                onClick={() => setReversal((r) => ({ open: true, key: r.key + 1 }))}
              >
                처리 취소
              </Button>
            )}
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
          </Stack>
          <Stack direction="row" spacing={4} sx={{ mb: 2, flexWrap: "wrap" }}>
            <Typography>유형: {transactionTypeLabel(t.transactionType)}</Typography>
            <Typography>처리 날짜: {t.businessDate}</Typography>
            <Typography>상태: {transactionStatusLabel(t.status)}</Typography>
            <Typography>
              처리한 사람: {t.createdBy?.name} ({formatDateTime(t.createdAt)})
            </Typography>
          </Stack>
          {t.relatedTransactionId && (
            <Typography sx={{ mb: 1 }}>
              <Link to={`${TRANSACTIONS_PATH}/${t.relatedTransactionId}`}>원래 처리 보기</Link>
            </Typography>
          )}
          {(t.counterpartyPartner || t.referenceNo || t.source) && (
            <Stack direction="row" spacing={4} sx={{ mb: 1, flexWrap: "wrap" }}>
              {t.counterpartyPartner && (
                <Typography>거래처: {t.counterpartyPartner.partnerName}</Typography>
              )}
              <SourceInfo transaction={t} />
            </Stack>
          )}
          {t.reason && (
            <Typography sx={{ mb: 1 }}>
              사유: {t.reasonCode && `${reasonCodeLabel(t.reasonCode)} — `}
              {t.reason}
            </Typography>
          )}
          {t.note && <Typography sx={{ mb: 2 }}>메모: {t.note}</Typography>}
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
                  <TableCell>수량</TableCell>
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
                    <TableCell>{signed(line.quantityDelta)}</TableCell>
                    <TableCell>
                      {line.equipment && (
                        <Link to={`${EQUIPMENT_PATH}/${line.equipment.id}`}>
                          {serialLabel(line.equipment.serialNo)}
                        </Link>
                      )}
                    </TableCell>
                    <TableCell>{line.note ?? ""}</TableCell>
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
          {reversal.key > 0 && (
            <ReversalDialog
              key={reversal.key}
              open={reversal.open}
              transaction={t}
              onClose={() => setReversal((r) => ({ ...r, open: false }))}
            />
          )}
        </>
      )}
    </Box>
  );
}
