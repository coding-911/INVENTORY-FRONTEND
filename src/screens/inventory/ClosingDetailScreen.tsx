import {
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
import { useParams } from "react-router";
import { Can } from "../../auth/can";
import { formatDateTime } from "../common/lists";
import { DetailItem, DetailList, StatusChip } from "../common/DetailList";
import { QueryState } from "../common/QueryState";
import { PageHeader } from "../common/PageHeader";
import {
  CLOSING_PATH,
  closingActionLabel,
  periodStatusLabel,
  usePeriodClosing,
  type PeriodClosing,
} from "./closing";
import {
  ClosingChecklist,
  ClosingCostCheck,
  ClosingDialog,
  type ClosingTarget,
} from "./ClosingChecklist";
import { Section, Sections } from "../common/Section";

const BACK = { to: CLOSING_PATH, label: "월 마감" };

/**
 * S-82-detail 달 하나의 마감. 마감은 끝난 달을 앞 달부터 하나씩, 해제는 뒤 달부터 하나씩(서버가 closable·reopenable로
 * 차례를 알려 준다). 열린 달은 무엇이 마감을 막는지 체크리스트로 보이고 그 카드에서 마감한다(`CLOSING`). 해제는 머리의
 * 버튼(`CLOSING`). 금액 보기 권한이 있으면 그 달 말 기준 단가를 모르는 재고 수도 보인다(마감을 막지 않음).
 */
export function ClosingDetailScreen() {
  const { period = "" } = useParams();
  const closing = usePeriodClosing(period);
  return (
    <QueryState query={closing} notFound="마감할 수 있는 달이 아닙니다." back={BACK}>
      {(p) => <ClosingDetail closing={p} />}
    </QueryState>
  );
}

function ClosingDetail({ closing: p }: { closing: PeriodClosing }) {
  const [dialog, setDialog] = useState<{ target?: ClosingTarget; open: boolean; key: number }>({
    open: false,
    key: 0,
  });
  const open = (target: ClosingTarget) =>
    setDialog((d) => ({ target, open: true, key: d.key + 1 }));
  const period = p.period!;
  const closed = p.status === "CLOSED";

  return (
    <Box sx={{ maxWidth: 1200 }}>
      <PageHeader
        title={`${period} 마감`}
        back={BACK}
        status={
          <StatusChip label={periodStatusLabel(p.status)} tone={closed ? "positive" : "neutral"} />
        }
        actions={
          p.reopenable && (
            <Can need="CLOSING">
              <Button
                color="error"
                aria-label={`${period} 마감 해제`}
                onClick={() => open({ period, action: "reopen" })}
              >
                해제
              </Button>
            </Can>
          )
        }
      />
      {!closed && <ClosingChecklist closing={p} title="마감 전 확인" />}
      <ClosingCostCheck period={period} />
      <DetailList label="마감 상태">
        <DetailItem label="마감한 사람">
          {p.closedBy ? `${p.closedBy.name} (${formatDateTime(p.closedAt)})` : undefined}
        </DetailItem>
        <DetailItem label="스냅샷 버전">{p.snapshotVersion || undefined}</DetailItem>
        {p.reopenable && <DetailItem label="차례">해제할 차례</DetailItem>}
      </DetailList>

      <Sections>
        <Section label="마감·해제 이력">
          <TableContainer>
            <Table size="small" aria-label="마감·해제 이력" sx={{ whiteSpace: "nowrap" }}>
              <TableHead>
                <TableRow>
                  <TableCell>처리한 때</TableCell>
                  <TableCell>한 일</TableCell>
                  <TableCell>한 사람</TableCell>
                  <TableCell sx={{ minWidth: 240 }}>해제 사유</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {p.events?.map((e, i) => (
                  <TableRow key={i}>
                    <TableCell>{formatDateTime(e.actedAt)}</TableCell>
                    <TableCell>{closingActionLabel(e.action)}</TableCell>
                    <TableCell>{e.actedBy?.name}</TableCell>
                    <TableCell sx={{ whiteSpace: "normal" }}>{e.reason ?? ""}</TableCell>
                  </TableRow>
                ))}
                {!p.events?.length && (
                  <TableRow>
                    <TableCell colSpan={4}>이력이 없습니다.</TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </TableContainer>
        </Section>
      </Sections>
      {dialog.target && (
        <ClosingDialog
          key={dialog.key}
          open={dialog.open}
          target={dialog.target}
          onClose={() => setDialog((d) => ({ ...d, open: false }))}
        />
      )}
    </Box>
  );
}
