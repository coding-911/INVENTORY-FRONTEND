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
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from "@mui/material";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useLocation, useParams, useSearchParams } from "react-router";
import { SUPPLIER_RETURN_PATH } from "../delivery/returns";
import { loanSettlePath } from "../loan/loans";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { afterTradeDocumentChange } from "../../api/invalidation";
import { Can, useCan } from "../../auth/can";
import { ConfirmDialog } from "../common/ConfirmDialog";
import { HiddenText } from "../common/HiddenText";
import { HintLabel } from "../common/HintLabel";
import { useLeaveGuard } from "../common/leave";
import { formatDateTime, formatQuantityUnit } from "../common/lists";
import { gapAfterNumber, LongCell, stickyActionCell, stickyActionHead } from "../common/ListTable";
import { MoreActions } from "../common/MoreActions";
import { useNotice } from "../common/notice";
import { changesOf } from "../admin/changes";
import { PageHeader } from "../common/PageHeader";
import { Quantity } from "../common/Quantity";
import { QueryState } from "../common/QueryState";
import { Section, Sections } from "../common/Section";
import { useIdempotencyKey } from "../common/work";
import { DELIVERIES_PATH, DIRECT_DELIVERY_PATH } from "../delivery/deliveries";
import { ISSUE_PATH, RECEIPT_PATH } from "../inventory/inventory";
import { PARTNERS_PATH } from "../partner/partners";
import { productLabel } from "../product/ProductPicker";
import { PRODUCTS_PATH } from "../product/products";
import {
  comparisonPath,
  DOCUMENT_STATUS_HELP,
  documentStatusLabel,
  documentStatusTone,
  processedOf,
  PROJECTS_PATH,
  projectLabel,
  ROUTE_HELP,
  routeLabel,
  TRADE_DOCUMENTS_PATH,
  tradeTypeLabel,
  useTradeDocument,
  type TradeDocument,
} from "./projects";
import {
  CancelDialog,
  CloseLineButton,
  CopyToSalesDialog,
  documentCheck,
  RestoreButton,
} from "./TradeDocumentActions";
import { TradeDocumentRecords } from "./TradeDocumentRecords";
import { DetailItem, DetailList, StatusChip } from "../common/DetailList";
import { GLOSSARY } from "../common/glossary";
import { useLeaveDeleted } from "../common/trail";
import { ReleasedAllocationsDialog, type ReleasedAllocation } from "../allocation/AllocationParts";
import { LinePriceSection } from "../cost/LinePriceSection";
import { AttachmentSection } from "../importing/AttachmentSection";

/**
 * S-34 거래 문서 상세. 누구나 품목·잔량·처리 기록을 보고, DOCUMENT_MANAGE는 고치고 확정·취소·삭제하고 매출서로
 * 복사하고, CLOSING은 품목 잔량을 마감한다. COST_VIEW는 품목 표를 금액 보기로 바꿔 단가를 보고, DOCUMENT_MANAGE 그리고
 * COST_EDIT은 넣고 고친다(LinePriceSection). 증빙 파일을 붙인다(AttachmentSection). 삭제된 문서도 보여 주고 되살릴 수 있다(S-96과
 * 같은 동작). 삭제된 문서의 단가는 보이지 않는다.
 *
 * 화면 머리(U5-5): 주 동작 하나(작성 중 → 확정, 확정 매입 → 입고, 확정 매출 → 출고), 보조(수정, 현장 직납), 나머지는 "더 보기".
 */
/** 긴 열 이름("기준일 이전 처리")은 낱말 사이에서 두 줄로 나눠 표 폭을 줄인다. */
const TWO_LINE_HEAD = { whiteSpace: "normal", wordBreak: "keep-all", width: 80, maxWidth: 80 };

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

type DialogKind = "cancel" | "delete" | "copy";
/** 품목 표의 보기: 수량(기본) | 금액(COST_VIEW). 주소의 view, 없으면 #price-{줄}이 금액 보기로 연다. */
type LineView = "quantity" | "amount";

function DocumentDetail({ document }: { document: TradeDocument }) {
  const deleted = !!document.deletedAt;
  const lines = document.lines ?? [];
  const processing = lines.some((line) => processedOf(line) > 0);
  const title = `${tradeTypeLabel(document.tradeType)} ${document.documentNo ?? "(번호 없음)"}`;
  const closingRole = useCan(["CLOSING"]);
  const canManage = useCan("DOCUMENT_MANAGE");
  const canStock = useCan("STOCK_OPERATE");
  const costView = useCan("COST_VIEW") && !deleted;
  const canClose = closingRole && !deleted && document.status === "CONFIRMED";
  // 잔량이 남은 확정 문서인데 CLOSING이 없으면 마감 버튼 열이 없다. 누가 하는지 품목 위에 적는다(U4-13).
  const closeByOthers =
    !closingRole &&
    !deleted &&
    document.status === "CONFIRMED" &&
    lines.some((line) => (line.remainingQuantity ?? 0) > 0);
  const copied = document.copiedFromDocument;
  // 매출서로 복사는 수량에서 마감한 수량을 뺀 만큼 복사한다. 남는 품목이 없으면 서버가 막으므로 메뉴에 두지 않는다.
  const copyable = lines.some((line) => (line.quantity ?? 0) - (line.closedQuantity ?? 0) > 0);
  // 잔량 마감으로 풀린 예정 배정. 마감하면 그 줄의 버튼이 사라지므로 여기서 들고 있다. 닫히는 동안 내용이
  // 비지 않게 열림 상태와 따로 둔다.
  const [released, setReleased] = useState<{ label: string; items: ReleasedAllocation[] }>({
    label: "",
    items: [],
  });
  const [releasedOpen, setReleasedOpen] = useState(false);
  const [dialog, setDialog] = useState<{ kind?: DialogKind; open: boolean; key: number }>({
    open: false,
    key: 0,
  });
  const openDialog = (kind: DialogKind) => setDialog((d) => ({ kind, open: true, key: d.key + 1 }));
  const closeDialog = () => setDialog((d) => ({ ...d, open: false }));

  const [search, setSearch] = useSearchParams();
  const { hash } = useLocation();
  const focusLineId = costView && hash.startsWith("#price-") ? hash.slice(7) : undefined;
  const asked = search.get("view");
  // 대차 정산에서 전환용으로 만들고 왔으면(?loanId=) 확정한 뒤 그 정산으로 돌아가는 길을 보인다(OP10).
  const loanId = search.get("loanId") ?? "";
  const view: LineView =
    costView && (asked === "amount" || (asked !== "quantity" && focusLineId))
      ? "amount"
      : "quantity";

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
  // 주 동작은 하나: 작성 중이면 확정, 확정이면 입고·출고(창고 잔량이 없고 직납만 남았으면 현장 직납).
  const confirmFirst = !deleted && canManage && document.status === "DRAFT";
  // 대차 전환용으로 연 문서는 재고가 이미 움직였으니 입고·출고를 주 동작으로 내세우지 않는다.
  const stockPrimary = !confirmFirst && canStock && stockWork && !loanId;
  const directPrimary = !confirmFirst && !stockPrimary && canStock && directWork;

  return (
    <Box sx={{ maxWidth: 1100 }}>
      <PageHeader
        back={{ to: TRADE_DOCUMENTS_PATH, label: "거래 문서 목록" }}
        title={title}
        status={
          <StatusChip
            label={documentStatusLabel(document.status)}
            tone={documentStatusTone(document.status)}
            description={document.status ? DOCUMENT_STATUS_HELP[document.status] : undefined}
          />
        }
        meta={`만든 때 ${formatDateTime(document.createdAt)} · 마지막 수정 ${formatDateTime(document.updatedAt)}`}
        actions={
          <>
            {!deleted && (
              <>
                {confirmFirst && <ConfirmButton document={document} title={title} />}
                {stockPrimary &&
                  (document.tradeType === "SALES" ? (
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
                  ))}
                {canStock && directWork && (
                  <Button
                    variant={directPrimary ? "contained" : "outlined"}
                    component={Link}
                    to={`${DIRECT_DELIVERY_PATH}?documentId=${document.id}`}
                    aria-label={`${title} 현장 직납`}
                  >
                    현장 직납
                  </Button>
                )}
                {canManage && document.status !== "CANCELLED" && (
                  <Button
                    variant="outlined"
                    component={Link}
                    to={`${TRADE_DOCUMENTS_PATH}/${document.id}/edit`}
                    aria-label={`${title} 수정`}
                  >
                    수정
                  </Button>
                )}
              </>
            )}
            <MoreActions
              items={[
                !deleted &&
                  document.tradeType !== "SALES" &&
                  document.status !== "CANCELLED" &&
                  copyable && {
                    label: "매출서로 복사",
                    need: "DOCUMENT_MANAGE",
                    onClick: () => openDialog("copy"),
                  },
                !deleted &&
                  supplierReturn && {
                    label: "공급사 반품",
                    need: "STOCK_OPERATE",
                    to: `${SUPPLIER_RETURN_PATH}?purchase=${document.id}`,
                  },
                { label: "매입·매출 비교", to: comparisonPath(document.project?.id ?? "") },
                { label: "변경 이력", need: "AUDIT_VIEW", to: changesOf(document.id!) },
                !deleted &&
                  document.status === "CONFIRMED" &&
                  !processing && {
                    label: "문서 취소",
                    need: "DOCUMENT_MANAGE",
                    danger: true,
                    onClick: () => openDialog("cancel"),
                  },
                !deleted &&
                  (document.status === "DRAFT" || document.status === "CONFIRMED") &&
                  !processing && {
                    label: "삭제",
                    need: "DOCUMENT_MANAGE",
                    danger: true,
                    onClick: () => openDialog("delete"),
                  },
              ]}
            />
          </>
        }
      />
      {loanId && !deleted && (document.status === "DRAFT" || document.status === "CONFIRMED") && (
        <Alert
          severity="info"
          sx={{ mb: 2 }}
          action={
            document.status === "CONFIRMED" ? (
              <Button
                component={Link}
                to={`${loanSettlePath(loanId)}?tradeDocumentId=${document.id}`}
                color="inherit"
              >
                대차 정산으로 돌아가기
              </Button>
            ) : undefined
          }
        >
          {document.status === "DRAFT"
            ? "대차 거래 전환에 쓸 문서입니다. 확정하면 대차 정산에서 이 문서로 전환합니다. 입고·출고는 하지 않습니다."
            : "확정했습니다. 대차 정산으로 돌아가 이 문서로 전환합니다. 입고·출고는 하지 않습니다."}
        </Alert>
      )}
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

      <DetailList ruled label="문서 정보">
        <DetailItem label="프로젝트">
          <Link to={`${PROJECTS_PATH}/${document.project?.id}`}>
            {projectLabel(document.project)}
          </Link>
        </DetailItem>
        <DetailItem label="거래처">
          {document.partner?.id && (
            <Link to={`${PARTNERS_PATH}/${document.partner.id}`}>
              {document.partner.partnerName}
            </Link>
          )}
        </DetailItem>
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
        <DetailItem label="메모" wide={!!document.note}>
          {document.note}
        </DetailItem>
      </DetailList>

      <Sections>
        <Section
          label="품목"
          beside={
            costView && (
              <ToggleButtonGroup
                size="small"
                exclusive
                value={view}
                aria-label="품목 보기"
                onChange={(_, value: LineView | null) => {
                  if (!value) return;
                  const next = new URLSearchParams(search);
                  next.set("view", value);
                  // 주소의 #price-는 버린다(보기를 고른 것이 이긴다).
                  setSearch(next, { replace: true });
                }}
              >
                <ToggleButton value="quantity">수량</ToggleButton>
                <ToggleButton value="amount">금액</ToggleButton>
              </ToggleButtonGroup>
            )
          }
        >
          {view === "amount" ? (
            <LinePriceSection document={document} title={title} focusLineId={focusLineId} />
          ) : (
            <>
              {closeByOthers && (
                <Typography variant="body2" color="text.secondary">
                  잔량을 더 처리하지 않으려면 잔량 마감이 필요합니다. 잔량 마감은 마감 권한자가
                  합니다.
                </Typography>
              )}
              {/* 잔량 마감은 잔량 바로 뒤에 두고 태블릿 폭(1024)에서는 오른쪽에 붙인다: 긴 마감 사유·메모가 있어도 가로로 밀지 않고
              누른다. 제품은 줄을 바꿔 다 보이고, 긴 열 이름은 두 줄로 둔다. */}
              <TableContainer>
                <Table
                  size="small"
                  aria-label="품목"
                  sx={[{ whiteSpace: "nowrap" }, gapAfterNumber]}
                >
                  <TableHead>
                    <TableRow>
                      <TableCell>번호</TableCell>
                      <TableCell>제품</TableCell>
                      <TableCell>
                        <HintLabel
                          label="경로"
                          hint={`창고 경유: ${ROUTE_HELP.WAREHOUSE} 현장 직납: ${ROUTE_HELP.DIRECT}`}
                        />
                      </TableCell>
                      <TableCell align="right">수량</TableCell>
                      <TableCell align="right" sx={TWO_LINE_HEAD}>
                        기준일 이전 처리
                      </TableCell>
                      <TableCell align="right">처리</TableCell>
                      <TableCell align="right">
                        <HintLabel label="마감" hint={GLOSSARY.closeRemaining} />
                      </TableCell>
                      <TableCell align="right">잔량</TableCell>
                      {canClose && (
                        <TableCell sx={stickyActionHead}>
                          <HiddenText>동작</HiddenText>
                        </TableCell>
                      )}
                      <TableCell>마감 사유</TableCell>
                      <TableCell>메모</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {lines.map((line) => (
                      <TableRow key={line.id}>
                        <TableCell>{line.lineNo}</TableCell>
                        <LongCell wrap maxWidth={180}>
                          {line.product?.id ? (
                            <Link to={`${PRODUCTS_PATH}/${line.product.id}`}>
                              {productLabel(line.product)}
                            </Link>
                          ) : (
                            productLabel(line.product)
                          )}
                        </LongCell>
                        <TableCell>{routeLabel(line.route)}</TableCell>
                        <TableCell align="right">
                          {formatQuantityUnit(line.quantity, line.product?.unit)}
                        </TableCell>
                        <TableCell align="right">
                          <Quantity
                            value={line.openingFulfilledQuantity}
                            unit={line.product?.unit}
                          />
                        </TableCell>
                        <TableCell align="right">
                          <Quantity value={line.fulfilledQuantity} unit={line.product?.unit} />
                        </TableCell>
                        <TableCell align="right">
                          <Quantity value={line.closedQuantity} unit={line.product?.unit} />
                        </TableCell>
                        <TableCell align="right" sx={{ fontWeight: 700 }}>
                          <Quantity value={line.remainingQuantity} unit={line.product?.unit} />
                        </TableCell>
                        {canClose && (
                          <TableCell sx={stickyActionCell}>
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
                        <LongCell text={line.closedReason} maxWidth={200} />
                        <LongCell text={line.note} maxWidth={200} />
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
            </>
          )}
        </Section>
        {!deleted && document.status !== "DRAFT" && <TradeDocumentRecords document={document} />}
        {!deleted && <AttachmentSection targetType="TRADE_DOCUMENT" targetId={document.id!} />}
      </Sections>
      <ReleasedAllocationsDialog
        open={releasedOpen}
        released={released.items}
        text={`${released.label}을 마감해 아래 예정 배정이 풀렸습니다. 배정한 사람에게 알림이 갔습니다.`}
        onClose={() => setReleasedOpen(false)}
      />
      {dialog.kind === "cancel" && (
        <CancelDialog
          key={dialog.key}
          open={dialog.open}
          document={document}
          title={title}
          onClose={closeDialog}
        />
      )}
      {dialog.kind === "copy" && (
        <CopyToSalesDialog
          key={dialog.key}
          open={dialog.open}
          document={document}
          title={title}
          onClose={closeDialog}
        />
      )}
      {dialog.kind === "delete" && (
        <DeleteDialog
          key={dialog.key}
          open={dialog.open}
          document={document}
          title={title}
          onClose={closeDialog}
        />
      )}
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

/**
 * 문서 삭제 (DOCUMENT_MANAGE). 처리가 있는 문서는 지울 수 없다. 지운 문서는 S-96에서 되살린다. 화면이 열 때마다 새로
 * 그린다(key): 마운트 때의 version을 보낸다.
 */
function DeleteDialog({
  document,
  title,
  open,
  onClose,
}: {
  document: TradeDocument;
  title: string;
  open: boolean;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const notify = useNotice();
  // 넣던 단가는 문서와 함께 지운다. 묻지 않고 온 곳으로 간다.
  const leave = useLeaveDeleted(TRADE_DOCUMENTS_PATH);
  const release = useLeaveGuard(false);
  const [openedVersion] = useState(document.version!);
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
      onClose();
      notify({ message: `${title} 문서를 삭제했습니다` });
      release();
      leave();
    },
  });

  return (
    <ConfirmDialog
      open={open}
      title={`${title} 삭제`}
      confirmLabel="삭제"
      destructive
      pending={remove.isPending}
      error={remove.error}
      onConfirm={() => remove.mutate()}
      onClose={() => {
        onClose();
        if (remove.isError) void afterTradeDocumentChange(queryClient, document.id);
      }}
    >
      <Typography>
        문서를 지웁니다. 지운 문서는 목록에 나오지 않고, 그 문서번호는 같은 거래처에서 다시 쓸 수
        없습니다.
      </Typography>
    </ConfirmDialog>
  );
}
