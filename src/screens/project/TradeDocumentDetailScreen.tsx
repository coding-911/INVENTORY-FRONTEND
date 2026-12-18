import {
  Alert,
  Box,
  Button,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from "@mui/material";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useParams } from "react-router";
import { SUPPLIER_RETURN_PATH } from "../delivery/returns";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { afterTradeDocumentChange } from "../../api/invalidation";
import { Can, useCan } from "../../auth/can";
import { ConfirmDialog } from "../common/ConfirmDialog";
import { HiddenText } from "../common/HiddenText";
import { useLeaveGuard } from "../common/leave";
import { formatDateTime, formatQuantity } from "../common/lists";
import { LongCell } from "../common/ListTable";
import { useNotice } from "../common/notice";
import { changesOf } from "../admin/changes";
import { PageHeader } from "../common/PageHeader";
import { QueryState } from "../common/QueryState";
import { useIdempotencyKey } from "../common/work";
import { DELIVERIES_PATH, DIRECT_DELIVERY_PATH } from "../delivery/deliveries";
import { ISSUE_PATH, RECEIPT_PATH } from "../inventory/inventory";
import { productLabel } from "../product/ProductPicker";
import {
  comparisonPath,
  documentStatusLabel,
  processedOf,
  PROJECTS_PATH,
  projectLabel,
  routeLabel,
  TRADE_DOCUMENTS_PATH,
  tradeTypeLabel,
  useTradeDocument,
  type TradeDocument,
  documentStatusTone,
} from "./projects";
import {
  CancelButton,
  CloseLineButton,
  CopyToSalesButton,
  documentCheck,
  RestoreButton,
} from "./TradeDocumentActions";
import { DetailItem, DetailList, StatusChip } from "../common/DetailList";
import { useLeaveDeleted } from "../common/trail";
import { ReleasedAllocationsDialog, type ReleasedAllocation } from "../allocation/AllocationParts";
import { LinePriceSection } from "../cost/LinePriceSection";
import { AttachmentSection } from "../importing/AttachmentSection";

/**
 * S-34 거래 문서 상세. 누구나 품목·잔량을 보고, DOCUMENT_MANAGE는 고치고 확정·취소·삭제하고 매출서로
 * 복사하고, CLOSING은 품목 잔량을 마감한다. COST_VIEW는 품목 단가를 보고, DOCUMENT_MANAGE 그리고 COST_EDIT은
 * 넣고 고친다(LinePriceSection). 증빙 파일을 붙인다(AttachmentSection). 삭제된 문서도 보여 주고 되살릴 수 있다(S-96과
 * 같은 동작). 삭제된 문서의 단가는 보이지 않는다.
 */
export function TradeDocumentDetailScreen() {
  const { id = "" } = useParams();
  const document = useTradeDocument(id);
  return (
    <QueryState
      query={document}
      notFound="없는 거래 문서입니다."
      back={{ to: TRADE_DOCUMENTS_PATH, label: "거래 문서 목록" }}
    >
      {/* 다른 문서로 옮겨 가면 새로 만든다. 열어 둔 대화상자가 그 문서에 보내지 않게 한다. */}
      {(data) => <DocumentDetail key={data.id} document={data} />}
    </QueryState>
  );
}

function DocumentDetail({ document }: { document: TradeDocument }) {
  const deleted = !!document.deletedAt;
  const lines = document.lines ?? [];
  const processing = lines.some((line) => processedOf(line) > 0);
  const title = `${tradeTypeLabel(document.tradeType)} ${document.documentNo ?? "(번호 없음)"}`;
  const closingRole = useCan(["CLOSING"]);
  const canClose = closingRole && !deleted && document.status === "CONFIRMED";
  // 잔량이 남은 확정 문서인데 CLOSING이 없으면 마감 버튼 열이 없다. 누가 하는지 품목 위에 적는다(U4-13).
  const closeByOthers =
    !closingRole &&
    !deleted &&
    document.status === "CONFIRMED" &&
    lines.some((line) => (line.remainingQuantity ?? 0) > 0);
  const copied = document.copiedFromDocument;
  // 매출서로 복사는 수량에서 마감한 수량을 뺀 만큼 복사한다. 남는 품목이 없으면 서버가 막으므로 버튼을 숨긴다.
  const copyable = lines.some((line) => (line.quantity ?? 0) - (line.closedQuantity ?? 0) > 0);
  // 잔량 마감으로 풀린 예정 배정. 마감하면 그 줄의 버튼이 사라지므로 여기서 들고 있다. 닫히는 동안 내용이
  // 비지 않게 열림 상태와 따로 둔다.
  const [released, setReleased] = useState<{ label: string; items: ReleasedAllocation[] }>({
    label: "",
    items: [],
  });
  const [releasedOpen, setReleasedOpen] = useState(false);
  const stockWork =
    !deleted &&
    document.status === "CONFIRMED" &&
    lines.some((line) => line.route === "WAREHOUSE" && (line.remainingQuantity ?? 0) > 0);
  const supplierReturn =
    !deleted &&
    (document.status === "CONFIRMED" || document.status === "COMPLETED") &&
    document.tradeType !== "SALES" &&
    lines.some((line) => line.route !== "DIRECT" && (line.fulfilledQuantity ?? 0) > 0);
  const directWork =
    !deleted &&
    document.status === "CONFIRMED" &&
    document.tradeType === "SALES" &&
    lines.some((line) => line.route === "DIRECT" && (line.remainingQuantity ?? 0) > 0);

  return (
    <Box sx={{ maxWidth: 1100 }}>
      <PageHeader
        back={{ to: TRADE_DOCUMENTS_PATH, label: "거래 문서 목록" }}
        title={title}
        status={
          <StatusChip
            label={documentStatusLabel(document.status)}
            tone={documentStatusTone(document.status)}
          />
        }
        meta={`만든 때 ${formatDateTime(document.createdAt)} · 마지막 수정 ${formatDateTime(document.updatedAt)}`}
        actions={
          <>
            {stockWork && (
              <Can need="STOCK_OPERATE">
                {document.tradeType === "SALES" ? (
                  <Button
                    variant="contained"
                    component={Link}
                    to={`${ISSUE_PATH}?documentId=${document.id}`}
                    aria-label={`${title} 출고`}
                  >
                    출고
                  </Button>
                ) : (
                  <Button
                    variant="contained"
                    component={Link}
                    to={`${RECEIPT_PATH}?documentId=${document.id}`}
                    aria-label={`${title} 입고`}
                  >
                    입고
                  </Button>
                )}
              </Can>
            )}
            {supplierReturn && (
              <Can need="STOCK_OPERATE">
                <Button
                  variant="outlined"
                  component={Link}
                  to={`${SUPPLIER_RETURN_PATH}?purchase=${document.id}`}
                  aria-label={`${title} 공급사 반품`}
                >
                  공급사 반품
                </Button>
              </Can>
            )}
            {directWork && (
              <Can need="STOCK_OPERATE">
                <Button
                  variant={stockWork ? "outlined" : "contained"}
                  component={Link}
                  to={`${DIRECT_DELIVERY_PATH}?documentId=${document.id}`}
                  aria-label={`${title} 현장 직납`}
                >
                  현장 직납
                </Button>
              </Can>
            )}
            {!deleted && (
              <Can need="DOCUMENT_MANAGE">
                {document.status === "DRAFT" && <ConfirmButton document={document} title={title} />}
                {document.status !== "CANCELLED" && (
                  <Button
                    variant="outlined"
                    component={Link}
                    to={`${TRADE_DOCUMENTS_PATH}/${document.id}/edit`}
                    aria-label={`${title} 수정`}
                  >
                    수정
                  </Button>
                )}
                {document.tradeType !== "SALES" && document.status !== "CANCELLED" && copyable && (
                  <CopyToSalesButton document={document} title={title} />
                )}
                {document.status === "CONFIRMED" && !processing && (
                  <CancelButton document={document} title={title} />
                )}
                {(document.status === "DRAFT" || document.status === "CONFIRMED") &&
                  !processing && <DeleteButton document={document} title={title} />}
              </Can>
            )}
            <Can need="AUDIT_VIEW">
              <Button
                variant="text"
                component={Link}
                to={changesOf(document.id!)}
                aria-label={`${title} 변경 이력`}
              >
                변경 이력
              </Button>
            </Can>
          </>
        }
      />
      {deleted && (
        <Alert
          severity="warning"
          sx={{ mb: 2 }}
          action={
            <Can need="DOCUMENT_MANAGE">
              <RestoreButton id={document.id!} version={document.version!} title={title} />
            </Can>
          }
        >
          {formatDateTime(document.deletedAt)}에 {document.deletedBy?.name ?? ""}이(가) 지운
          문서입니다.
        </Alert>
      )}

      <DetailList label="문서 정보">
        <DetailItem label="프로젝트">
          <Link to={`${PROJECTS_PATH}/${document.project?.id}`}>
            {projectLabel(document.project)}
          </Link>
          {" · "}
          <Link to={comparisonPath(document.project?.id ?? "")}>매입·매출 비교</Link>
        </DetailItem>
        <DetailItem label="거래처">{document.partner?.partnerName}</DetailItem>
        {document.tradeType === "SALES" && document.status !== "DRAFT" && (
          <DetailItem label="납품">
            <Link to={`${DELIVERIES_PATH}?salesDocumentId=${document.id}`}>납품 현황</Link>
          </DetailItem>
        )}
        <DetailItem label="문서번호">{document.documentNo}</DetailItem>
        <DetailItem label="문서일">{document.documentDate}</DetailItem>
        {copied && (
          <DetailItem label="복사 원본">
            <Link to={`${TRADE_DOCUMENTS_PATH}/${copied.id}`}>
              {tradeTypeLabel(copied.tradeType)} {copied.documentNo ?? "(번호 없음)"}
            </Link>{" "}
            ({documentStatusLabel(copied.status)})
          </DetailItem>
        )}
        <DetailItem label="메모" wide>
          {document.note}
        </DetailItem>
      </DetailList>

      <Typography variant="h6" component="h2" sx={{ mb: 1 }}>
        품목
      </Typography>
      {closeByOthers && (
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
          잔량을 더 처리하지 않으려면 잔량 마감이 필요합니다. 잔량 마감은 마감 권한자가 합니다.
        </Typography>
      )}
      <TableContainer>
        <Table size="small" aria-label="품목" sx={{ whiteSpace: "nowrap" }}>
          <TableHead>
            <TableRow>
              <TableCell>번호</TableCell>
              <TableCell>제품</TableCell>
              <TableCell>경로</TableCell>
              <TableCell align="right">수량</TableCell>
              <TableCell align="right">기준일 이전 처리</TableCell>
              <TableCell align="right">처리</TableCell>
              <TableCell align="right">마감</TableCell>
              <TableCell align="right">잔량</TableCell>
              <TableCell>마감 사유</TableCell>
              <TableCell>메모</TableCell>
              {canClose && (
                <TableCell>
                  <HiddenText>동작</HiddenText>
                </TableCell>
              )}
            </TableRow>
          </TableHead>
          <TableBody>
            {lines.map((line) => (
              <TableRow key={line.id}>
                <TableCell>{line.lineNo}</TableCell>
                <TableCell>{productLabel(line.product)}</TableCell>
                <TableCell>{routeLabel(line.route)}</TableCell>
                <TableCell align="right">{formatQuantity(line.quantity)}</TableCell>
                <TableCell align="right">{formatQuantity(line.openingFulfilledQuantity)}</TableCell>
                <TableCell align="right">{formatQuantity(line.fulfilledQuantity)}</TableCell>
                <TableCell align="right">{formatQuantity(line.closedQuantity)}</TableCell>
                <TableCell align="right">{formatQuantity(line.remainingQuantity)}</TableCell>
                <LongCell text={line.closedReason} />
                <LongCell text={line.note} />
                {canClose && (
                  <TableCell>
                    {(line.remainingQuantity ?? 0) > 0 && (
                      <CloseLineButton
                        document={document}
                        line={line}
                        title={title}
                        onReleased={(label, items) => {
                          setReleased({ label, items });
                          setReleasedOpen(true);
                        }}
                      />
                    )}
                  </TableCell>
                )}
              </TableRow>
            ))}
            {lines.length === 0 && (
              <TableRow>
                <TableCell colSpan={canClose ? 11 : 10}>품목이 없습니다.</TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </TableContainer>
      {!deleted && (
        <Can need="COST_VIEW">
          <LinePriceSection document={document} title={title} />
        </Can>
      )}
      {!deleted && <AttachmentSection targetType="TRADE_DOCUMENT" targetId={document.id!} />}
      <ReleasedAllocationsDialog
        open={releasedOpen}
        released={released.items}
        text={`${released.label}을 마감해 아래 예정 배정이 풀렸습니다. 배정한 사람에게 알림이 갔습니다.`}
        onClose={() => setReleasedOpen(false)}
      />
    </Box>
  );
}

/** 작성 중 → 확정 (DOCUMENT_MANAGE, 중복 요청 키). 품목이 없으면 서버가 막는다. 확정해야 입고·출고에 쓸 수 있다. */
function ConfirmButton({ document, title }: { document: TradeDocument; title: string }) {
  const queryClient = useQueryClient();
  const notify = useNotice();
  const idempotency = useIdempotencyKey();
  const [open, setOpen] = useState(false);
  // 연 때의 version을 보낸다(TradeDocumentActions와 같은 규칙).
  const [openedVersion, setOpenedVersion] = useState(document.version!);
  const confirm = useMutation({
    mutationFn: async () =>
      unwrap(
        await api.POST("/api/v1/project/trade-document/{id}/confirm", {
          params: { path: { id: document.id! }, header: { "Idempotency-Key": idempotency.key } },
          body: { version: openedVersion },
        }),
      ),
    onSuccess: async () => {
      idempotency.renew();
      await afterTradeDocumentChange(queryClient, document.id);
      setOpen(false);
      notify({ message: `${title} 문서를 확정했습니다` });
    },
    onError: idempotency.afterError,
  });

  function start() {
    confirm.reset();
    setOpenedVersion(document.version!);
    setOpen(true);
  }

  return (
    <>
      <Button variant="contained" onClick={start} aria-label={`${title} 확정`}>
        확정
      </Button>
      <ConfirmDialog
        open={open}
        title={`${title} 확정`}
        confirmLabel="확정"
        pending={confirm.isPending}
        error={confirm.error}
        check={documentCheck(document)}
        onConfirm={() => confirm.mutate()}
        onClose={() => {
          setOpen(false);
          // 오류로 끝났어도 반영됐을 수 있다(TradeDocumentActions와 같은 규칙).
          if (confirm.isError) void afterTradeDocumentChange(queryClient, document.id);
        }}
      >
        <Typography>
          확정하면 입고·출고 같은 처리에 쓸 수 있습니다. 확정 뒤에는 처리된 수량보다 적게 줄이거나
          처리된 품목을 뺄 수 없고, 모든 변경이 이력에 남습니다.
        </Typography>
      </ConfirmDialog>
    </>
  );
}

/** 문서 삭제 (DOCUMENT_MANAGE). 처리가 있는 문서는 지울 수 없다. 지운 문서는 S-96에서 되살린다. */
function DeleteButton({ document, title }: { document: TradeDocument; title: string }) {
  const queryClient = useQueryClient();
  const notify = useNotice();
  // 넣던 단가는 문서와 함께 지운다. 묻지 않고 온 곳으로 간다.
  const leave = useLeaveDeleted(TRADE_DOCUMENTS_PATH);
  const release = useLeaveGuard(false);
  const [open, setOpen] = useState(false);
  const [openedVersion, setOpenedVersion] = useState(document.version!);
  const remove = useMutation({
    mutationFn: async () =>
      unwrap(
        await api.DELETE("/api/v1/project/trade-document/{id}", {
          params: { path: { id: document.id! } },
          body: { version: openedVersion },
        }),
      ),
    onSuccess: async () => {
      await afterTradeDocumentChange(queryClient, document.id);
      setOpen(false);
      notify({ message: `${title} 문서를 삭제했습니다` });
      release();
      leave();
    },
  });

  function start() {
    remove.reset();
    setOpenedVersion(document.version!);
    setOpen(true);
  }

  return (
    <>
      <Button color="error" variant="outlined" onClick={start} aria-label={`${title} 삭제`}>
        삭제
      </Button>
      <ConfirmDialog
        open={open}
        title={`${title} 삭제`}
        confirmLabel="삭제"
        destructive
        pending={remove.isPending}
        error={remove.error}
        onConfirm={() => remove.mutate()}
        onClose={() => {
          setOpen(false);
          if (remove.isError) void afterTradeDocumentChange(queryClient, document.id);
        }}
      >
        <Typography>
          문서를 지웁니다. 지운 문서는 목록에 나오지 않고, 그 문서번호는 같은 거래처에서 다시 쓸 수
          없습니다.
        </Typography>
      </ConfirmDialog>
    </>
  );
}
