import {
  Alert,
  Box,
  Button,
  DialogContentText,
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
import { bundleLabel, bundlePath } from "../product/bundles";
import { api } from "../../api/client";
import { ApiError, unwrap } from "../../api/errors";
import { afterDirectDelivery } from "../../api/invalidation";
import { Can } from "../../auth/can";
import { ConfirmDialog } from "../common/ConfirmDialog";
import { DetailItem, DetailList, StatusChip } from "../common/DetailList";
import { formatQuantity, formatQuantityUnit } from "../common/lists";
import { useNotice } from "../common/notice";
import { PageHeader } from "../common/PageHeader";
import { QueryState } from "../common/QueryState";
import { gapAfterNumber } from "../common/ListTable";
import { Section, Sections } from "../common/Section";
import { useIdempotencyKey } from "../common/work";
import { EQUIPMENT_PATH, serialLabel } from "../equipment/equipment";
import { TRANSACTIONS_PATH } from "../inventory/inventory";
import { PARTNERS_PATH } from "../partner/partners";
import { projectLabel, PROJECTS_PATH, TRADE_DOCUMENTS_PATH } from "../project/projects";
import {
  DELIVERIES_PATH,
  deliveryRouteLabel,
  deliveryStatusLabel,
  deliveryStatusTone,
  useDelivery,
  type Delivery,
} from "./deliveries";
import { CUSTOMER_RETURN_PATH, returnableOf } from "./returns";

/**
 * S-62 납품 회차 상세. 회차의 경로·날짜·장소와 품목(직납은 공급사 발주 품목), 반품 기록을 본다. 창고 출고 회차는
 * 처리 묶음(S-49)에서 취소·정정하고, 현장 직납 회차는 여기서 취소한다(STOCK_OPERATE, 사유 필수).
 */
export function DeliveryDetailScreen() {
  const { id = "" } = useParams();
  const delivery = useDelivery(id);
  // key를 바꿔 열 때마다 취소 대화상자를 새로 만든다.
  const [cancelling, setCancelling] = useState({ open: false, key: 0 });
  const back = { to: DELIVERIES_PATH, label: "납품 현황" };

  return (
    <QueryState query={delivery} notFound="없는 납품 회차입니다." back={back}>
      {(d) => (
        <Box sx={{ maxWidth: 1100 }}>
          <PageHeader
            back={back}
            title={`납품 ${d.deliveryNo ?? ""}`}
            status={
              <>
                <StatusChip
                  label={deliveryStatusLabel(d.status)}
                  tone={deliveryStatusTone(d.status)}
                />
                {d.componentShortage && <StatusChip label="구성품 부족" tone="warning" />}
              </>
            }
            actions={
              <>
                {d.transactionId && (
                  <Button component={Link} to={`${TRANSACTIONS_PATH}/${d.transactionId}`}>
                    처리 보기
                  </Button>
                )}
                {d.status === "POSTED" && (d.lines ?? []).some((l) => returnableOf(l) > 0) && (
                  <Can need="STOCK_OPERATE">
                    <Button
                      variant="outlined"
                      component={Link}
                      to={`${CUSTOMER_RETURN_PATH}?delivery=${d.id}`}
                      aria-label={`납품 ${d.deliveryNo} 반품 받기`}
                    >
                      반품 받기
                    </Button>
                  </Can>
                )}
                {d.route === "DIRECT" && d.status === "POSTED" && (
                  <Can need="STOCK_OPERATE">
                    <Button
                      variant="outlined"
                      color="error"
                      onClick={() => setCancelling((c) => ({ open: true, key: c.key + 1 }))}
                      aria-label={`납품 ${d.deliveryNo} 직납 취소`}
                    >
                      직납 취소
                    </Button>
                  </Can>
                )}
              </>
            }
          />
          {d.route === "WAREHOUSE" && d.status === "POSTED" && (
            <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
              창고 출고 회차는 처리 보기에서 취소하거나 정정합니다.
            </Typography>
          )}
          <DetailList ruled label="납품 정보">
            <DetailItem label="경로">{deliveryRouteLabel(d.route)}</DetailItem>
            <DetailItem label="납품일">{d.deliveryDate}</DetailItem>
            {d.bundle && (
              <DetailItem label="구성 묶음">
                <Link to={bundlePath(d.bundle.id!)}>{bundleLabel(d.bundle)}</Link> ·{" "}
                {formatQuantity(d.bundleSetQuantity)}세트
                {d.componentShortage && " · 구성품을 덜 보냈습니다(덜 보낸 수량은 잔량으로 남음)"}
              </DetailItem>
            )}
            <DetailItem label="프로젝트">
              <Link to={`${PROJECTS_PATH}/${d.project?.id}`}>{projectLabel(d.project)}</Link>
            </DetailItem>
            <DetailItem label="매출서">
              {d.salesDocument && (
                <Link to={`${TRADE_DOCUMENTS_PATH}/${d.salesDocument.id}`}>
                  {d.salesDocument.documentNo ?? "(번호 없음)"}
                </Link>
              )}
            </DetailItem>
            <DetailItem label="고객사">
              {d.customer?.id && (
                <Link to={`${PARTNERS_PATH}/${d.customer.id}`}>{d.customer.partnerName}</Link>
              )}
            </DetailItem>
            <DetailItem label="납품 장소">{d.place}</DetailItem>
            {d.note && (
              <DetailItem label="메모" wide>
                <Box component="span" sx={{ whiteSpace: "pre-wrap" }}>
                  {d.note}
                </Box>
              </DetailItem>
            )}
            {d.cancelReason && (
              <DetailItem label="취소 사유" wide>
                {d.cancelReason}
              </DetailItem>
            )}
          </DetailList>
          <Sections>
            <DeliveryLines delivery={d} />
            {(d.returns?.length ?? 0) > 0 && <DeliveryReturns delivery={d} />}
          </Sections>
          <CancelDialog
            key={cancelling.key}
            delivery={d}
            open={cancelling.open}
            onClose={() => setCancelling((c) => ({ ...c, open: false }))}
          />
        </Box>
      )}
    </QueryState>
  );
}

function DeliveryLines({ delivery }: { delivery: Delivery }) {
  const direct = delivery.route === "DIRECT";
  return (
    <Section label="품목">
      <TableContainer>
        <Table size="small" aria-label="납품 품목" sx={{ whiteSpace: "nowrap" }}>
          <TableHead>
            <TableRow>
              <TableCell>번호</TableCell>
              <TableCell>매출 품목</TableCell>
              <TableCell>Item Code</TableCell>
              <TableCell>제품명</TableCell>
              <TableCell>장비</TableCell>
              {direct && <TableCell>받은 곳</TableCell>}
              <TableCell align="right">수량</TableCell>
              <TableCell align="right">반품</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {delivery.lines?.map((l) => (
              <TableRow key={l.id}>
                <TableCell>{l.lineNo}</TableCell>
                <TableCell>{l.salesLine?.lineNo}번</TableCell>
                <TableCell>{l.product?.itemCode}</TableCell>
                <TableCell>{l.product?.productName}</TableCell>
                <TableCell>
                  {l.equipment && (
                    <Link to={`${EQUIPMENT_PATH}/${l.equipment.id}`}>
                      {serialLabel(l.equipment.serialNo)}
                    </Link>
                  )}
                </TableCell>
                {direct && (
                  <TableCell>
                    {l.purchaseLine && (
                      <Link to={`${TRADE_DOCUMENTS_PATH}/${l.purchaseLine.documentId}`}>
                        {l.purchaseLine.documentNo ?? "(번호 없음)"} · {l.purchaseLine.lineNo}번
                      </Link>
                    )}
                    {/* 차입 직납: delivery는 대차 문서를 모르므로 차입이라는 것만 보인다. */}
                    {l.loanLineId && "차입"}
                  </TableCell>
                )}
                <TableCell align="right">
                  {formatQuantityUnit(l.quantity, l.product?.unit)}
                </TableCell>
                <TableCell align="right">
                  {l.returnedQuantity
                    ? formatQuantityUnit(l.returnedQuantity, l.product?.unit)
                    : ""}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
    </Section>
  );
}

function DeliveryReturns({ delivery }: { delivery: Delivery }) {
  const lineNo = new Map(delivery.lines?.map((l) => [l.id, l.lineNo]));
  const unitOf = new Map(delivery.lines?.map((l) => [l.id, l.product?.unit]));
  return (
    <Section label="반품">
      <TableContainer>
        <Table size="small" aria-label="반품 기록" sx={[{ whiteSpace: "nowrap" }, gapAfterNumber]}>
          <TableHead>
            <TableRow>
              <TableCell>반품일</TableCell>
              <TableCell>품목</TableCell>
              <TableCell align="right">수량</TableCell>
              <TableCell>사유</TableCell>
              <TableCell>처리</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {delivery.returns?.map((r, i) => (
              <TableRow key={`${r.transactionId}-${r.deliveryLineId}-${i}`}>
                <TableCell>{r.returnDate}</TableCell>
                <TableCell>{lineNo.get(r.deliveryLineId)}번</TableCell>
                <TableCell align="right">
                  {formatQuantityUnit(r.quantity, unitOf.get(r.deliveryLineId))}
                </TableCell>
                <TableCell sx={{ whiteSpace: "normal", minWidth: 200 }}>{r.reason}</TableCell>
                <TableCell>
                  {r.transactionId && (
                    <Link to={`${TRANSACTIONS_PATH}/${r.transactionId}`}>처리 보기</Link>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
    </Section>
  );
}

/** 직납 회차 취소(STOCK_OPERATE, 중복 요청 키, version). 처리 수량이 돌아가고 장비는 입고 취소가 된다. */
function CancelDialog({
  delivery,
  open,
  onClose,
}: {
  delivery: Delivery;
  open: boolean;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const idempotency = useIdempotencyKey();
  const notify = useNotice();
  // 연 때의 version. 연 동안 다시 읽어 와도 같은 버튼은 같은 요청을 보낸다.
  const [version] = useState(delivery.version!);
  const cancel = useMutation({
    mutationFn: async (reason: string) =>
      unwrap(
        await api.POST("/api/v1/delivery/{id}/cancel", {
          params: { path: { id: delivery.id! }, header: { "Idempotency-Key": idempotency.key } },
          body: { reason, version },
        }),
      ),
    onSuccess: async () => {
      idempotency.renew();
      await afterDirectDelivery(queryClient);
      notify({ message: `납품 ${delivery.deliveryNo} 직납을 취소했습니다` });
      onClose();
    },
    onError: idempotency.afterError,
  });
  const serials = delivery.lines?.some((l) => l.equipment);

  return (
    <ConfirmDialog
      open={open}
      title={`납품 ${delivery.deliveryNo} 직납 취소`}
      confirmLabel="직납 취소"
      destructive
      reason={{ label: "취소 사유", required: true }}
      pending={cancel.isPending}
      error={
        cancel.error instanceof ApiError && cancelHint(cancel.error) ? undefined : cancel.error
      }
      onConfirm={(reason) => cancel.mutate(reason.trim())}
      onClose={() => {
        onClose();
        // 오류로 끝났어도 취소됐을 수 있다.
        if (cancel.isError) void afterDirectDelivery(queryClient);
      }}
    >
      <DialogContentText>
        매출·발주 품목의 처리 수량을 되돌립니다.
        {serials &&
          " 이 회차로 생긴 장비는 입고 취소가 되어, 같은 시리얼로 다시 직납할 수 있습니다."}{" "}
        날짜 규칙은 원래 납품일({delivery.deliveryDate})로 봅니다. 취소는 되돌릴 수 없습니다.
      </DialogContentText>
      {cancel.error instanceof ApiError && cancelHint(cancel.error) && (
        <Alert severity="error" sx={{ mt: 2 }}>
          {cancelHint(cancel.error)}
        </Alert>
      )}
    </ConfirmDialog>
  );
}

/** 직납 회차 취소를 막은 이유(REVERSAL_NOT_ALLOWED의 details.reason, API "직납 회차 취소"). */
function cancelHint(error: ApiError): string | undefined {
  if (error.code !== "REVERSAL_NOT_ALLOWED") return undefined;
  const reason = (error.details as { reason?: string } | undefined)?.reason;
  switch (reason) {
    case "ALREADY_REVERSED":
      return "이미 취소된 회차입니다. 다른 사람이 먼저 취소했을 수 있습니다.";
    case "RETURNED":
      return "반품을 받은 품목이 있어 취소할 수 없습니다.";
    case "EQUIPMENT_CHANGED":
      return "납품 뒤 상태가 바뀐 장비가 있어 취소할 수 없습니다. 장비 이력을 확인해 주세요.";
    case "LOAN_SETTLED":
      return "이 회차로 빌려 온 대차 품목을 이미 정산해 취소할 수 없습니다.";
    case "NOT_DIRECT":
      return "창고 출고 회차는 처리 보기에서 취소합니다.";
    default:
      return undefined;
  }
}
