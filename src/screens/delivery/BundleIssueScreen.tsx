import { Box, Button, Stack, Typography } from "@mui/material";
import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { useLeaveGuard } from "../common/leave";
import { NumberField, quantityProblem } from "../common/numbers";
import { PageHeader, PageTabs } from "../common/PageHeader";
import { QueryNotice } from "../common/QueryState";
import {
  DocumentSummary,
  IssueDone,
  IssueForDocument,
  type IssueResult,
} from "../inventory/IssueScreen";
import { PendingDocumentList } from "../inventory/PendingDocumentList";
import { BundlePicker } from "../product/BundlePicker";
import { componentsLabel, type Bundle } from "../product/bundles";
import { useTradeDocument } from "../project/projects";
import { BUNDLE_ISSUE_PATH, ISSUE_TABS } from "./deliveries";

/**
 * S-63 구성 묶음 납품(세트 출고). 확정된 매출서를 고르고(주소 ?documentId=), 구성 묶음과 세트 수를 고르면 문서의 구성품 품목에
 * 세트당 수량 × 세트 수를 채운다(세트 수를 바꾸면 직접 고치지 않은 수량만 다시 채운다). 위치·장비를 넣어 창고 출고(API "창고 출고"의 bundle)로 한 번에 내보낸다. 덜 보내면 "구성품
 * 부족" 납품이 되고 덜 보낸 수량은 잔량으로 남는다(#90).
 */
export function BundleIssueScreen() {
  const [search] = useSearchParams();
  const documentId = search.get("documentId") ?? "";
  const [result, setResult] = useState<IssueResult | null>(null);
  return (
    <Box sx={{ maxWidth: 1200 }}>
      <PageHeader title="출고" />
      <PageTabs label="출고" tabs={ISSUE_TABS} />
      {result ? (
        <IssueDone result={result} onNext={() => setResult(null)} />
      ) : documentId ? (
        <>
          <Button component={Link} to={BUNDLE_ISSUE_PATH} sx={{ mb: 2 }}>
            다른 문서 고르기
          </Button>
          <BundleChoice key={documentId} documentId={documentId} onDone={setResult} />
        </>
      ) : (
        <PendingDocumentList
          label="출고할 문서"
          tradeType={["SALES"]}
          route="WAREHOUSE"
          empty="창고 경유 품목에 잔량이 남은 확정 매출서가 없습니다."
        />
      )}
    </Box>
  );
}

/** 고른 문서를 보이고 묶음과 세트 수를 고른다. 바꾸면 품목 입력을 새로 채운다. */
function BundleChoice({
  documentId,
  onDone,
}: {
  documentId: string;
  onDone: (result: IssueResult) => void;
}) {
  const [bundle, setBundle] = useState<Bundle | null>(null);
  const [sets, setSets] = useState("1");
  // 칸을 지우고 다시 치는 동안에도 품목 입력은 마지막 올바른 세트 수로 남긴다(보내기만 막는다).
  const [lastValid, setLastValid] = useState(1);
  const problem = quantityProblem(sets);
  const valid = !problem;
  // 묶음과 세트 수는 아래 품목 폼 밖에 있어 여기서 따로 묻게 한다.
  useLeaveGuard(bundle !== null || sets !== "1");
  const document = useTradeDocument(documentId);
  return (
    <Stack spacing={2}>
      {/* 묶음을 고르면 아래 품목 입력이 같은 문서의 실패를 알린다. */}
      {!bundle && <QueryNotice query={document} />}
      {document.data && <DocumentSummary document={document.data} />}
      <Stack
        direction="row"
        spacing={2}
        sx={{ alignItems: "flex-start", flexWrap: "wrap", rowGap: 2 }}
      >
        <BundlePicker value={bundle} onChange={setBundle} />
        <NumberField
          label="세트 수"
          sx={{ width: 120 }}
          value={sets}
          onChange={(e) => {
            setSets(e.target.value);
            if (!quantityProblem(e.target.value)) setLastValid(Number(e.target.value));
          }}
          error={!valid}
          helperText={problem}
        />
      </Stack>
      {bundle ? (
        <>
          <Typography variant="body2" color="text.secondary">
            1세트: {componentsLabel(bundle.components)}. 세트 수를 바꾸면 직접 고치지 않은 수량만
            다시 채우고, 묶음을 바꾸면 품목을 처음부터 다시 보입니다.
          </Typography>
          <IssueForDocument
            key={bundle.id}
            documentId={documentId}
            bundle={{ bundle, setQuantity: lastValid, invalid: !valid }}
            showDocument={false}
            onDone={onDone}
          />
        </>
      ) : (
        <Typography color="text.secondary">세트로 내보낼 구성 묶음을 고르세요.</Typography>
      )}
    </Stack>
  );
}
