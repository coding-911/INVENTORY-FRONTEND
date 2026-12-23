import type { ReactNode } from "react";
import { Link } from "react-router";
import { SubjectBar } from "../common/SubjectBar";
import {
  projectLabel,
  TRADE_DOCUMENTS_PATH,
  tradeTypeLabel,
  useTradeDocument,
  type TradeDocument,
} from "../project/projects";
import { OtherDocumentButton } from "./PendingDocumentList";

/** 처리할 문서 한 줄: 문서 번호(문서 상세 링크) · 거래처(매출서면 납품처) · 프로젝트. */
export function DocumentSummary({ document }: { document: TradeDocument }) {
  return (
    <>
      <Link to={`${TRADE_DOCUMENTS_PATH}/${document.id}`}>
        {tradeTypeLabel(document.tradeType)} {document.documentNo ?? "(번호 없음)"}
      </Link>{" "}
      · {document.tradeType === "SALES" && "납품처 "}
      {document.partner?.partnerName} · {projectLabel(document.project)}
    </>
  );
}

/**
 * 입고·출고 화면의 문서 줄: 왼쪽에 지금 문서, 오른쪽에 "다른 문서 고르기"와 그 화면의 동작(children). 그 화면에서 다루지
 * 않는 쪽(sales)의 문서면 이름을 보이지 않는다(폼 자리의 안내가 까닭을 말한다).
 */
export function DocumentBar({
  documentId,
  sales,
  children,
}: {
  documentId: string;
  sales: boolean;
  children?: ReactNode;
}) {
  const document = useTradeDocument(documentId).data;
  return (
    <SubjectBar
      actions={
        <>
          <OtherDocumentButton />
          {children}
        </>
      }
    >
      {document && (document.tradeType === "SALES") === sales && (
        <DocumentSummary document={document} />
      )}
    </SubjectBar>
  );
}
