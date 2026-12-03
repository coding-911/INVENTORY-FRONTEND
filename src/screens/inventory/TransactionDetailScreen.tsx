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
import { Link, useParams } from "react-router";
import { errorMessage } from "../../api/errors";
import { formatDateTime } from "../common/lists";
import { EQUIPMENT_PATH, serialLabel } from "../equipment/equipment";
import {
  conditionLabel,
  ownerLabel,
  signed,
  TRANSACTIONS_PATH,
  transactionStatusLabel,
  transactionTypeLabel,
  useTransaction,
} from "./inventory";

/**
 * S-49 처리 상세. 처리 묶음 하나와 원장 줄을 본다. 옮기기는 나가는 줄(−)과 들어오는 줄(+)이 짝으로
 * 보인다. 취소·정정은 처리 취소 묶음(⑩)에서 더한다.
 */
export function TransactionDetailScreen() {
  const { id = "" } = useParams();
  const transaction = useTransaction(id);
  const t = transaction.data;

  return (
    <Box>
      <Button component={Link} to={TRANSACTIONS_PATH} sx={{ mb: 1 }}>
        ← 처리 이력
      </Button>
      {transaction.isPending && <CircularProgress />}
      {transaction.isError && <Alert severity="error">{errorMessage(transaction.error)}</Alert>}
      {t && (
        <>
          <Typography variant="h5" component="h1" gutterBottom>
            {t.transactionNo}
          </Typography>
          <Stack direction="row" spacing={4} sx={{ mb: 2, flexWrap: "wrap" }}>
            <Typography>유형: {transactionTypeLabel(t.transactionType)}</Typography>
            <Typography>처리 날짜: {t.businessDate}</Typography>
            <Typography>상태: {transactionStatusLabel(t.status)}</Typography>
            <Typography>
              처리한 사람: {t.createdBy?.name} ({formatDateTime(t.createdAt)})
            </Typography>
          </Stack>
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
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        </>
      )}
    </Box>
  );
}
