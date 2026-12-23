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
} from "@mui/material";
import { useState } from "react";
import { Link, useParams } from "react-router";
import { Can } from "../../auth/can";
import { DetailItem, DetailList, StatusChip } from "../common/DetailList";
import { AllocationSourceText } from "./AllocationParts";
import { formatDateTime, formatQuantity, formatQuantityUnit } from "../common/lists";
import { NextSteps, useJustDone, type NextStep } from "../common/NextSteps";
import { PageHeader } from "../common/PageHeader";
import { QueryState } from "../common/QueryState";
import { gapAfterNumber } from "../common/ListTable";
import { Section, Sections } from "../common/Section";
import { EQUIPMENT_PATH, serialLabel } from "../equipment/equipment";
import {
  ISSUE_PATH,
  ownerLabel,
  TRANSACTIONS_PATH,
  transactionTypeLabel,
} from "../inventory/inventory";
import {
  ChangeDialog,
  MoveDialog,
  ReleaseDialog,
  type AllocationAction,
} from "./AllocationDialogs";
import {
  type Allocation,
  allocationPath,
  targetLabel,
  targetPath,
  ALLOCATIONS_PATH,
  ALLOCATION_NEW_PATH,
  allocationSourceHelp,
  allocationSourceLabel,
  allocationStatusHelp,
  allocationStatusText,
  allocationStatusTone,
  eventActionLabel,
  eventGoesOut,
  eventQuantity,
  eventReverted,
  useAllocation,
  useAllocationList,
  usedWord,
  type AllocationEvent,
} from "./allocations";

/**
 * S-50 배정 상세. 배정 한 건의 대상·제품·출처·소유·수량과 이력을 보고, 활성이면 수량·비고를 바꾸거나 다른
 * 프로젝트로 옮기거나 푼다(STOCK_OPERATE). 이력은 일어난 순서이고, 소진·전환은 그 처리로 간다(U5-18).
 */
export function AllocationDetailScreen() {
  const { id = "" } = useParams();
  // 옮긴 배정으로 가면 알림·대화상자 상태를 새로 시작한다.
  return <AllocationDetail key={id} id={id} />;
}

function AllocationDetail({ id }: { id: string }) {
  const allocation = useAllocation(id);
  // key를 바꿔 열 때마다 대화상자를 새로 그린다. 지금 배정 값·version과 새 중복 요청 키로 시작한다.
  const [dialog, setDialog] = useState<{ action: AllocationAction; open: boolean; key: number }>({
    action: "change",
    open: false,
    key: 0,
  });
  const [moved, setMoved] = useState<Allocation | null>(null);
  const [justDone, dismissDone] = useJustDone();

  function start(action: AllocationAction) {
    setMoved(null);
    // 배정을 바꾸기 시작하면 방금 배정한 수량·다음 일이 맞지 않게 된다.
    dismissDone();
    setDialog((d) => ({ action, open: true, key: d.key + 1 }));
  }
  const close = () => setDialog((d) => ({ ...d, open: false }));

  const a = allocation.data;
  const label = `${a?.product?.itemCode ?? ""} ${targetLabel(a?.target)}`;

  return (
    <QueryState
      query={allocation}
      notFound="없는 배정입니다."
      back={{ to: ALLOCATIONS_PATH, label: "배정 현황" }}
    >
      {(a) => (
        <Box>
          <PageHeader
            back={{ to: ALLOCATIONS_PATH, label: "배정 현황" }}
            title={`${a.product?.itemCode ?? ""} ${a.product?.productName ?? ""}`}
            status={
              <StatusChip
                label={allocationStatusText(a)}
                tone={allocationStatusTone(a.status)}
                description={allocationStatusHelp(a)}
              />
            }
            meta={
              <>
                {createdLine(a)}
                {a.status !== "ACTIVE" && (
                  <>
                    <br />
                    <ActiveLeft allocation={a} />
                  </>
                )}
              </>
            }
            actions={
              a.status === "ACTIVE" && (
                <Can need="STOCK_OPERATE">
                  <Button
                    variant="outlined"
                    onClick={() => start("change")}
                    aria-label={`${label} 배정 수량 바꾸기`}
                  >
                    수량·비고 바꾸기
                  </Button>
                  <Button
                    variant="outlined"
                    onClick={() => start("move")}
                    aria-label={`${label} 배정 옮기기`}
                  >
                    다른 대상으로 옮기기
                  </Button>
                  <Button
                    variant="outlined"
                    color="error"
                    onClick={() => start("release")}
                    aria-label={`${label} 배정 해제`}
                  >
                    해제
                  </Button>
                </Can>
              )
            }
          />
          {justDone && a.status === "ACTIVE" && (
            <NextSteps message={justDone} steps={nextStepsOf(a)}>
              배정 대상 {targetLabel(a.target)}
            </NextSteps>
          )}
          {moved && (
            <Alert severity="success" sx={{ mb: 2 }}>
              {targetLabel(moved.target)}에 {formatQuantity(moved.quantity)}개를 옮겼습니다.{" "}
              <Link to={allocationPath(moved.id!)}>옮긴 배정 보기</Link>
            </Alert>
          )}
          <DetailList ruled label="배정 정보">
            <DetailItem label="배정 대상">
              <Link to={targetPath(a.target)}>{targetLabel(a.target)}</Link>
            </DetailItem>
            <DetailItem label="출처" hint={allocationSourceHelp(a.sourceType)}>
              <AllocationSourceText allocation={a} />
            </DetailItem>
            <DetailItem label="소유">
              {ownerLabel(a.ownerType, a.ownerPartner?.partnerName)}
            </DetailItem>
            {a.equipment && (
              <DetailItem label="장비">
                <Link to={`${EQUIPMENT_PATH}/${a.equipment.id}`}>
                  {serialLabel(a.equipment.serialNo)}
                </Link>
              </DetailItem>
            )}
            <DetailItem label="배정 수량">
              {formatQuantityUnit(a.quantity, a.product?.unit)}
            </DetailItem>
            <DetailItem label={`${usedWord(a.sourceType)} 수량`}>
              {formatQuantityUnit(a.consumedQuantity, a.product?.unit)}
            </DetailItem>
            <DetailItem label="남은 수량">
              <b>{formatQuantityUnit(a.remainingQuantity, a.product?.unit)}</b>
            </DetailItem>
            {a.note && (
              <DetailItem label="비고" wide>
                <Box component="span" sx={{ whiteSpace: "pre-wrap" }}>
                  {a.note}
                </Box>
              </DetailItem>
            )}
          </DetailList>

          <Sections>
            <Section label="이력">
              <TableContainer>
                <Table
                  size="small"
                  aria-label="배정 이력"
                  sx={[{ whiteSpace: "nowrap" }, gapAfterNumber]}
                >
                  <TableHead>
                    <TableRow>
                      <TableCell>처리한 때</TableCell>
                      <TableCell>동작</TableCell>
                      <TableCell align="right">수량</TableCell>
                      <TableCell>사유</TableCell>
                      <TableCell>처리한 사람</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {a.events?.map((e, i) => (
                      <TableRow key={i}>
                        <TableCell>{formatDateTime(e.actedAt)}</TableCell>
                        <TableCell>
                          <EventText event={e} allocation={a} />
                        </TableCell>
                        <TableCell align="right">{eventQuantity(e)}</TableCell>
                        <TableCell sx={{ whiteSpace: "normal" }}>{e.reason ?? ""}</TableCell>
                        <TableCell>{e.actedBy?.name ?? ""}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            </Section>
          </Sections>

          {dialog.action === "change" && (
            <ChangeDialog key={dialog.key} open={dialog.open} allocation={a} onClose={close} />
          )}
          {dialog.action === "move" && (
            <MoveDialog
              key={dialog.key}
              open={dialog.open}
              allocation={a}
              onClose={close}
              onMoved={setMoved}
            />
          )}
          {dialog.action === "release" && (
            <ReleaseDialog key={dialog.key} open={dialog.open} allocation={a} onClose={close} />
          )}
        </Box>
      )}
    </QueryState>
  );
}

/**
 * 머리 보조 줄의 만든 때. 입고·검수로 넘어온 배정(첫 이력이 전환)은 넘어온 때·처리자와 처음 배정한 사람이다. 전환으로 생긴
 * 배정의 만든 사람은 처음 배정한 사람이다(서버).
 */
function createdLine(a: Allocation): string {
  const first = a.events?.[0];
  if (first?.action === "CONVERT")
    return `입고·검수로 넘어옴 ${first.actedBy?.name ?? ""} ${formatDateTime(first.actedAt)} · 처음 배정 ${a.createdBy?.name ?? ""}`;
  return `배정 ${a.createdBy?.name ?? ""} ${formatDateTime(a.createdAt)}`;
}

/** 끝난 배정의 머리: 같은 대상·제품에 아직 배정 중인 배정이 얼마나 남았는지와 그 목록. */
function ActiveLeft({ allocation: a }: { allocation: Allocation }) {
  const loan = a.target?.type === "LOAN_REPAY";
  const target = loan
    ? { loanDocumentId: a.target?.loanDocument?.id }
    : { projectId: a.target?.project?.id };
  const productId = a.product?.id;
  const list = useAllocationList({ ...target, productId, status: ["ACTIVE"], page: 1, size: 1 });
  const summary = list.data?.summary;
  if (!summary) return null;
  const left =
    (summary.stockQuantity ?? 0) + (summary.receivedQuantity ?? 0) + (summary.plannedQuantity ?? 0);
  const search = new URLSearchParams({
    ...(loan
      ? { loanDocumentId: target.loanDocumentId ?? "" }
      : { projectId: target.projectId ?? "" }),
    productId: productId ?? "",
  });
  return (
    <>
      이 대상·제품에 배정 중인 남은 수량 {formatQuantity(left)}개{" "}
      <Link to={`${ALLOCATIONS_PATH}?${search}`}>배정 현황</Link>
    </>
  );
}

/**
 * 이력 한 줄의 동작. 소진·전환은 그 처리(유형 이름 + 번호)로 가고, 처리 취소로 되돌린 줄은 "출고 ST-… 취소로 되돌림"이다
 * (transaction은 취소된 원래 처리, 그 상세에 취소 처리가 있다). 전환은 상대 배정을 출처 단계 이름으로("전환 ← 발주 예정
 * 배정"), 옮김은 상대 대상으로 가리킨다.
 */
function EventText({
  event: e,
  allocation: a,
}: {
  event: AllocationEvent;
  allocation: Allocation;
}) {
  const tx = e.transaction;
  const txLink = tx?.id ? (
    <Link to={`${TRANSACTIONS_PATH}/${tx.id}`}>
      {`${transactionTypeLabel(tx.transactionType)} ${tx.transactionNo ?? ""}`.trim()}
    </Link>
  ) : undefined;
  const related = e.relatedAllocation;
  const relatedLink = related?.id ? (
    <>
      {eventGoesOut(e, a.sourceType) ? " → " : " ← "}
      <Link to={allocationPath(related.id)}>
        {e.action === "CONVERT"
          ? `${allocationSourceLabel(related.sourceType)} 배정`
          : targetLabel(related.target)}
      </Link>
    </>
  ) : null;
  if (eventReverted(e)) {
    return (
      <>
        {txLink ?? "처리"} 취소로 되돌림
        {relatedLink}
      </>
    );
  }
  return (
    <>
      {eventActionLabel(e.action)}
      {relatedLink}
      {txLink && <> · {txLink}</>}
    </>
  );
}

/**
 * 배정한 직후의 다음 일. 같은 대상에 다른 제품을 이어 배정하는 일이 가장 흔하다. 프로젝트면 그 프로젝트의 배정과 출고로,
 * 차입 상환이면 그 대차 문서로 간다. 예정 배정은 아직 재고가 없어 출고를 두지 않는다.
 */
function nextStepsOf(a: Allocation): NextStep[] {
  if (a.target?.type === "LOAN_REPAY") {
    return [
      {
        label: "같은 차입에 더 배정",
        to: `${ALLOCATION_NEW_PATH}?loanDocumentId=${a.target.loanDocument?.id}`,
        primary: true,
      },
      { label: "대차 문서 보기", to: targetPath(a.target) },
    ];
  }
  return [
    {
      label: "같은 프로젝트에 더 배정",
      to: `${ALLOCATION_NEW_PATH}?projectId=${a.target?.project?.id}`,
      primary: true,
    },
    { label: "프로젝트 배정 현황", to: targetPath(a.target) },
    // 전체 출고 대기 목록에서는 이 프로젝트 문서를 다시 찾아야 한다.
    ...(a.sourceType === "STOCK"
      ? [{ label: "출고하기", to: `${ISSUE_PATH}?projectId=${a.target?.project?.id}` }]
      : []),
  ];
}
