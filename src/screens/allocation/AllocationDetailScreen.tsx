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
import { useState } from "react";
import { Link, useParams } from "react-router";
import { Can } from "../../auth/can";
import { DetailItem, DetailList, StatusChip } from "../common/DetailList";
import { AllocationSourceText } from "./AllocationParts";
import { formatDateTime, formatQuantity } from "../common/lists";
import { NextSteps, useJustDone, type NextStep } from "../common/NextSteps";
import { PageHeader } from "../common/PageHeader";
import { QueryState } from "../common/QueryState";
import { EQUIPMENT_PATH, serialLabel } from "../equipment/equipment";
import { ISSUE_PATH, ownerLabel } from "../inventory/inventory";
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
  allocationStatusText,
  allocationStatusTone,
  eventActionLabel,
  eventGoesOut,
  eventQuantity,
  useAllocation,
  usedWord,
} from "./allocations";

/**
 * S-50 배정 상세. 배정 한 건의 대상·제품·출처·소유·수량과 이력을 보고, 활성이면 수량·비고를 바꾸거나 다른
 * 프로젝트로 옮기거나 푼다(STOCK_OPERATE). 이력은 일어난 순서다.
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
              <StatusChip label={allocationStatusText(a)} tone={allocationStatusTone(a.status)} />
            }
            meta={`배정 ${a.createdBy?.name ?? ""} ${formatDateTime(a.createdAt)}`}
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
          <DetailList label="배정 정보">
            <DetailItem label="배정 대상">
              <Link to={targetPath(a.target)}>{targetLabel(a.target)}</Link>
            </DetailItem>
            <DetailItem label="출처">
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
            <DetailItem label="배정 수량">{formatQuantity(a.quantity)}</DetailItem>
            <DetailItem label={`${usedWord(a.sourceType)} 수량`}>
              {formatQuantity(a.consumedQuantity)}
            </DetailItem>
            <DetailItem label="남은 수량">{formatQuantity(a.remainingQuantity)}</DetailItem>
            {a.note && (
              <DetailItem label="비고" wide>
                <Box component="span" sx={{ whiteSpace: "pre-wrap" }}>
                  {a.note}
                </Box>
              </DetailItem>
            )}
          </DetailList>

          <Typography variant="h6" component="h2" sx={{ mb: 1 }}>
            이력
          </Typography>
          <TableContainer>
            <Table size="small" aria-label="배정 이력" sx={{ whiteSpace: "nowrap" }}>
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
                      {eventActionLabel(e.action)}
                      {e.relatedAllocation?.id && (
                        <>
                          {eventGoesOut(e, a.sourceType) ? " → " : " ← "}
                          <Link to={allocationPath(e.relatedAllocation.id)}>
                            {targetLabel(e.relatedAllocation.target)}
                          </Link>
                        </>
                      )}
                    </TableCell>
                    <TableCell align="right">{eventQuantity(e)}</TableCell>
                    <TableCell sx={{ whiteSpace: "normal" }}>{e.reason ?? ""}</TableCell>
                    <TableCell>{e.actedBy?.name ?? ""}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>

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
