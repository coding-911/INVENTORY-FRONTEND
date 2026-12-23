import { Alert, Box } from "@mui/material";
import { useQueries } from "@tanstack/react-query";
import { useReducer } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { productKeys } from "../../api/invalidation";
import { TOUCH_LINKS } from "../../theme";
import { NoPermission } from "../common/ErrorScreens";
import { PageHeader } from "../common/PageHeader";
import { QueryState, ReopenGuard, useOpened } from "../common/QueryState";
import type { ProductChoice } from "../product/ProductPicker";
import { correctable, correctionPermission, CorrectionHeader, useCanCorrect } from "./correction";
import { InspectionDialog } from "./InspectionScreen";
import { TRANSACTIONS_PATH, useTransaction, type StockTransaction } from "./inventory";
import { IssueScreen } from "./IssueScreen";
import { OpeningCorrection } from "./OpeningScreen";
import { ReceiptScreen } from "./ReceiptScreen";
import { reversibleLines } from "./ReversalDialog";
import { TransferScreen } from "./TransferScreen";

/** 정정 화면 (/stock/transactions/{id}/correction). 처리 유형에 맞는 입력 화면을 연다. */
export function CorrectionScreen() {
  const { id = "" } = useParams();
  const [generation, reopen] = useReducer((n: number) => n + 1, 0);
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

  const can = !!t && allowed && correctable(t);
  const key = `${id}#${generation}`;
  // 연 뒤에 다시 읽어 정정할 수 없게 됐으면 폼 위에 알리기만 하고 넣던 값은 그대로 둔다.
  const entry = useOpened(
    key,
    can && products.every((p) => p.data !== undefined)
      ? { correcting: t, products: products.map((p) => p.data) }
      : undefined,
    !transaction.isFetching,
  );
  // 정정은 남은 줄을 취소하고 폼의 값을 모두 다시 기록한다. 그 사이 취소된 줄을 폼에 둔 채 보내면 그 줄이 되살아난다.
  const partlyReversed =
    can &&
    !!entry &&
    reversibleLines(t).length !== reversibleLines(entry.correcting).length &&
    "그 사이 원래 처리의 일부 줄이 취소됐습니다.";

  return (
    <QueryState
      query={transaction}
      others={products}
      opened={!!entry}
      notFound="없는 처리입니다."
      back={{ to: TRANSACTIONS_PATH, label: "처리 이력" }}
    >
      {(now) => (
        <>
          {/* 정정 권한은 처리 유형마다 달라(라우터가 막지 못한다) 처리를 읽은 뒤 권한 없는 화면을 보인다(U4-15). */}
          {!allowed && <NoPermission screen="처리 정정" need={correctionPermission(now)} />}
          {allowed && !entry && (
            <PageHeader
              back={{ to: `${TRANSACTIONS_PATH}/${id}`, label: "처리 상세" }}
              title={`처리 정정 · ${now.transactionNo}`}
            />
          )}
          {allowed && !can && (
            <Box sx={{ mb: 2, ...TOUCH_LINKS }}>
              <Alert severity="info" sx={{ mb: 1 }}>
                정정할 수 없는 처리입니다. 취소 처리, 모두 취소된 처리, 화면에서 넣지 않는 유형은
                정정하지 않습니다.
              </Alert>
              <Link to={`${TRANSACTIONS_PATH}/${id}`}>처리 상세로</Link>
            </Box>
          )}
          {entry && (
            <ReopenGuard key={key} changed={partlyReversed} onReopen={reopen}>
              <CorrectionEntry
                correcting={entry.correcting}
                product={(productId) => entry.products.find((p) => p?.id === productId) ?? null}
                blocked={!!partlyReversed}
              />
            </ReopenGuard>
          )}
        </>
      )}
    </QueryState>
  );
}

function CorrectionEntry({
  correcting,
  product,
  blocked,
}: {
  correcting: StockTransaction;
  product: (id: string) => ProductChoice | null;
  blocked: boolean;
}) {
  switch (correcting.transactionType) {
    case "OPENING":
      return <OpeningCorrection correcting={correcting} product={product} />;
    case "TRANSFER":
      return <TransferScreen correcting={correcting} product={product} />;
    case "RECEIPT":
      return <ReceiptScreen correcting={correcting} />;
    case "ISSUE":
      return <IssueScreen correcting={correcting} />;
    default:
      return <InspectionCorrection correcting={correcting} blocked={blocked} />;
  }
}

function InspectionCorrection({
  correcting,
  blocked,
}: {
  correcting: StockTransaction;
  blocked: boolean;
}) {
  const navigate = useNavigate();
  const back = () => void navigate(`${TRANSACTIONS_PATH}/${correcting.id}`);
  return (
    <Box>
      <CorrectionHeader transaction={correcting} title="검수 판정" />
      <InspectionDialog
        // 대화상자는 "다시 열기"를 가린다.
        open={!blocked}
        correcting={correcting}
        onClose={back}
        onDone={(correctionId) =>
          void navigate(`${TRANSACTIONS_PATH}/${correctionId}`, { replace: true })
        }
      />
    </Box>
  );
}
