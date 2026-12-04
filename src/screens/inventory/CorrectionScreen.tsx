import { Alert, Box, CircularProgress, Typography } from "@mui/material";
import { useQueries } from "@tanstack/react-query";
import { Link, useNavigate, useParams } from "react-router";
import { api } from "../../api/client";
import { errorMessage, unwrap } from "../../api/errors";
import { productKeys } from "../../api/invalidation";
import type { ProductChoice } from "../product/ProductPicker";
import { correctable, CorrectionHeader, useCanCorrect } from "./correction";
import { InspectionDialog } from "./InspectionScreen";
import { TRANSACTIONS_PATH, useTransaction, type StockTransaction } from "./inventory";
import { IssueScreen } from "./IssueScreen";
import { OpeningCorrection } from "./OpeningScreen";
import { ReceiptScreen } from "./ReceiptScreen";
import { reversibleLines } from "./ReversalDialog";
import { TransferScreen } from "./TransferScreen";

const noPermission = <Typography>이 처리를 정정할 권한이 없습니다.</Typography>;

/** 정정 화면 (/stock/transactions/{id}/correction). 처리 유형에 맞는 입력 화면을 연다. */
export function CorrectionScreen() {
  const { id = "" } = useParams();
  const transaction = useTransaction(id);
  const t = transaction.data;
  const allowed = useCanCorrect(t);
  // 옮기기·초기 재고의 제품 고르기 값에는 시리얼 관리 여부가 필요해 제품 상세를 읽는다.
  const needsProducts = t?.transactionType === "TRANSFER" || t?.transactionType === "OPENING";
  const productIds = needsProducts
    ? [...new Set(reversibleLines(t).map((l) => l.product?.id ?? ""))]
    : [];
  const products = useQueries({
    queries: productIds.map((productId) => ({
      queryKey: productKeys.detail(productId),
      queryFn: async () =>
        unwrap(await api.GET("/api/v1/product/{id}", { params: { path: { id: productId } } })),
    })),
  });

  if (transaction.isPending || products.some((p) => p.isPending)) return <CircularProgress />;
  if (transaction.isError) return <Alert severity="error">{errorMessage(transaction.error)}</Alert>;
  const failed = products.find((p) => p.isError);
  if (failed) return <Alert severity="error">{errorMessage(failed.error)}</Alert>;
  if (!allowed) return noPermission;
  if (!correctable(transaction.data)) {
    return (
      <Box>
        <Alert severity="info" sx={{ mb: 1 }}>
          정정할 수 없는 처리입니다. 취소 처리, 모두 취소된 처리, 화면에서 넣지 않는 유형은 정정하지
          않습니다.
        </Alert>
        <Link to={`${TRANSACTIONS_PATH}/${id}`}>처리 상세로</Link>
      </Box>
    );
  }
  const product = (productId: string): ProductChoice | null =>
    products.find((p) => p.data?.id === productId)?.data ?? null;

  switch (transaction.data.transactionType) {
    case "OPENING":
      return <OpeningCorrection correcting={transaction.data} product={product} />;
    case "TRANSFER":
      return <TransferScreen correcting={transaction.data} product={product} />;
    case "RECEIPT":
      return <ReceiptScreen correcting={transaction.data} />;
    case "ISSUE":
      return <IssueScreen correcting={transaction.data} />;
    default:
      return <InspectionCorrection correcting={transaction.data} />;
  }
}

function InspectionCorrection({ correcting }: { correcting: StockTransaction }) {
  const navigate = useNavigate();
  const back = () => void navigate(`${TRANSACTIONS_PATH}/${correcting.id}`);
  return (
    <Box>
      <CorrectionHeader transaction={correcting} title="검수 판정" />
      <InspectionDialog
        open
        correcting={correcting}
        onClose={back}
        onDone={(correctionId) =>
          void navigate(`${TRANSACTIONS_PATH}/${correctionId}`, { replace: true })
        }
      />
    </Box>
  );
}
