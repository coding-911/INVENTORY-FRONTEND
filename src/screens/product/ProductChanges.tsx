import {
  Alert,
  LinearProgress,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TablePagination,
  TableRow,
  Typography,
} from "@mui/material";
import { useState } from "react";
import { errorMessage } from "../../api/errors";
import { formatDateTime } from "../common/lists";
import { useProductChanges, type ProductChange } from "./products";

const PAGE_SIZE = 20;

const FIELD_LABELS: Record<string, string> = { itemCode: "Item Code", isActive: "사용 여부" };
const ACTIVE_LABELS: Record<string, string> = { true: "사용", false: "사용 중지" };

function valueText(change: ProductChange, value: string | undefined): string {
  if (!value) return "—";
  return change.fieldName === "isActive" ? (ACTIVE_LABELS[value] ?? value) : value;
}

/**
 * S-22 제품 변경 이력 (AUDIT_VIEW). Item Code 변경과 사용 중지·다시 사용이 남는다. 최신순.
 * 이력 페이지는 상세 화면 안의 보조 목록이라 주소에 담지 않는다.
 */
export function ProductChanges({ productId }: { productId: string }) {
  const [page, setPage] = useState(1);
  const changes = useProductChanges(productId, page, PAGE_SIZE);

  return (
    <Stack spacing={1}>
      <Typography variant="h6" component="h2">
        변경 이력
      </Typography>
      {changes.isError && <Alert severity="error">{errorMessage(changes.error)}</Alert>}
      {changes.isFetching && <LinearProgress />}
      <TableContainer>
        <Table size="small" aria-label="제품 변경 이력" sx={{ whiteSpace: "nowrap" }}>
          <TableHead>
            <TableRow>
              <TableCell>바꾼 때</TableCell>
              <TableCell>항목</TableCell>
              <TableCell>전</TableCell>
              <TableCell>후</TableCell>
              <TableCell>사유</TableCell>
              <TableCell>바꾼 사람</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {changes.data?.items?.map((change) => (
              <TableRow key={change.id}>
                <TableCell>{formatDateTime(change.changedAt)}</TableCell>
                <TableCell>{FIELD_LABELS[change.fieldName ?? ""] ?? change.fieldName}</TableCell>
                <TableCell>{valueText(change, change.oldValue)}</TableCell>
                <TableCell>{valueText(change, change.newValue)}</TableCell>
                <TableCell sx={{ whiteSpace: "normal" }}>{change.reason ?? ""}</TableCell>
                <TableCell>{change.changedBy?.name ?? ""}</TableCell>
              </TableRow>
            ))}
            {changes.data?.items?.length === 0 && (
              <TableRow>
                <TableCell colSpan={6}>변경 이력이 없습니다.</TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </TableContainer>
      {(changes.data?.totalCount ?? 0) > PAGE_SIZE && (
        <TablePagination
          component="div"
          count={changes.data?.totalCount ?? 0}
          page={page - 1}
          rowsPerPage={PAGE_SIZE}
          rowsPerPageOptions={[]}
          onPageChange={(_, next) => setPage(next + 1)}
        />
      )}
    </Stack>
  );
}
