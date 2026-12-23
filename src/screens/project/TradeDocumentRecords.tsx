import {
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from "@mui/material";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { StatusChip } from "../common/DetailList";
import { formatQuantity } from "../common/lists";
import { gapAfterNumber } from "../common/ListTable";
import { QueryNotice } from "../common/QueryState";
import { Section } from "../common/Section";
import { TOUCH_LINKS } from "../../theme";
import {
  DEFAULT_DELIVERY_STATUSES,
  deliveryPath,
  deliveryQuantity,
  deliveryRouteLabel,
  DELIVERIES_PATH,
  useDeliveryList,
  type DeliveryListQuery,
} from "../delivery/deliveries";
import {
  TRANSACTIONS_PATH,
  transactionTypeLabel,
  useTransactionList,
} from "../inventory/inventory";
import { transactionQuantityText } from "../inventory/transactionSource";
import type { TradeDocument } from "./projects";

/** 칸마다 보이는 건수. 나머지는 "모두 보기"로 그 목록을 연다. */
const SHOWN = 5;

/**
 * S-34 처리 기록 (U5-7). 이 문서로 한 재고 처리(입고·출고·공급사 반품 등, 처리 이력의 출처 문서 조건), 매출서면 납품 회차,
 * 현장 직납 품목이 있는 발주서·선발주면 그 품목으로 직납한 회차를 칸마다 최근 5건 보이고, 더 있으면 그 조건의 목록을 연다.
 * 작성 중 문서는 처리할 수 없어 그리지 않는다.
 */
export function TradeDocumentRecords({ document }: { document: TradeDocument }) {
  const sales = document.tradeType === "SALES";
  const direct = !sales && (document.lines ?? []).some((line) => line.route === "DIRECT");
  return (
    <Section label="처리 기록">
      <Stack spacing={3}>
        <Transactions documentId={document.id!} />
        {sales && (
          <Deliveries
            title="납품 회차"
            empty="납품한 회차가 없습니다."
            condition={{ salesDocumentId: document.id! }}
            more={`${DELIVERIES_PATH}?salesDocumentId=${document.id}`}
          />
        )}
        {direct && (
          <Deliveries
            title="현장 직납"
            empty="이 문서의 품목으로 직납한 회차가 없습니다."
            condition={{ purchaseDocumentId: document.id! }}
            more={`${DELIVERIES_PATH}?purchaseDocumentId=${document.id}`}
          />
        )}
      </Stack>
    </Section>
  );
}

/** 재고 처리(처리 이력의 출처 문서 조건). 처리 취소로 되돌린 줄이 있으면 "취소됨"과 취소 처리 링크. */
function Transactions({ documentId }: { documentId: string }) {
  const list = useTransactionList({ sourceId: documentId, page: 1, size: SHOWN });
  const items = list.data?.items ?? [];
  return (
    <Block
      title="재고 처리"
      total={list.data?.totalCount}
      more={`${TRANSACTIONS_PATH}?sourceId=${documentId}`}
    >
      <QueryNotice query={list} />
      {list.isSuccess && items.length === 0 && (
        <Typography color="text.secondary">재고 처리가 없습니다.</Typography>
      )}
      {items.length > 0 && (
        <TableContainer>
          <Table
            size="small"
            aria-label="재고 처리"
            sx={[{ whiteSpace: "nowrap" }, gapAfterNumber]}
          >
            <TableHead>
              <TableRow>
                <TableCell>처리 번호</TableCell>
                <TableCell>유형</TableCell>
                <TableCell>처리 날짜</TableCell>
                <TableCell align="right">수량</TableCell>
                <TableCell>처리한 사람</TableCell>
                <TableCell>취소</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {items.map((t) => {
                const reversal = t.reversedBy?.[0]?.transactionId;
                return (
                  <TableRow key={t.id}>
                    <TableCell>
                      <Link to={`${TRANSACTIONS_PATH}/${t.id}`}>{t.transactionNo}</Link>
                    </TableCell>
                    <TableCell>{transactionTypeLabel(t.transactionType)}</TableCell>
                    <TableCell>{t.businessDate}</TableCell>
                    <TableCell align="right">{transactionQuantityText(t.quantity)}</TableCell>
                    <TableCell>{t.createdBy?.name}</TableCell>
                    <TableCell>
                      {reversal && (
                        <Stack
                          direction="row"
                          sx={{ gap: 1, alignItems: "center", ...TOUCH_LINKS }}
                        >
                          <StatusChip
                            label="취소됨"
                            tone="negative"
                            description="처리 취소로 되돌린 줄이 있습니다. 일부 줄만 되돌렸을 수 있으니 처리 상세에서 확인하세요."
                          />
                          <Link to={`${TRANSACTIONS_PATH}/${reversal}`}>취소 처리</Link>
                        </Stack>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </TableContainer>
      )}
    </Block>
  );
}

/** 납품 회차(매출서) 또는 직납 회차(발주서·선발주). 납품 현황처럼 취소된 회차는 빼고 본다. */
function Deliveries({
  title,
  empty,
  condition,
  more,
}: {
  title: string;
  empty: string;
  condition: Pick<DeliveryListQuery, "salesDocumentId" | "purchaseDocumentId">;
  more: string;
}) {
  const list = useDeliveryList({
    ...condition,
    status: DEFAULT_DELIVERY_STATUSES,
    page: 1,
    size: SHOWN,
  });
  const items = list.data?.items ?? [];
  return (
    <Block title={title} total={list.data?.totalCount} more={more}>
      <QueryNotice query={list} />
      {list.isSuccess && items.length === 0 && (
        <Typography color="text.secondary">{empty}</Typography>
      )}
      {items.length > 0 && (
        <TableContainer>
          <Table size="small" aria-label={title} sx={{ whiteSpace: "nowrap" }}>
            <TableHead>
              <TableRow>
                <TableCell>납품 번호</TableCell>
                <TableCell>납품일</TableCell>
                <TableCell>경로</TableCell>
                <TableCell>고객사</TableCell>
                <TableCell align="right">수량</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {items.map((d) => (
                <TableRow key={d.id}>
                  <TableCell>
                    <Link to={deliveryPath(d.id!)}>{d.deliveryNo}</Link>
                  </TableCell>
                  <TableCell>{d.deliveryDate}</TableCell>
                  <TableCell>{deliveryRouteLabel(d.route)}</TableCell>
                  <TableCell>{d.customer?.partnerName}</TableCell>
                  <TableCell align="right">{formatQuantity(deliveryQuantity(d.lines))}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}
    </Block>
  );
}

/** 칸 하나: 작은 제목, 더 있으면 "모두 보기 (n건)". */
function Block({
  title,
  total,
  more,
  children,
}: {
  title: string;
  total?: number;
  more: string;
  children: ReactNode;
}) {
  return (
    <Stack spacing={1}>
      <Stack direction="row" sx={{ alignItems: "baseline", gap: 2, ...TOUCH_LINKS }}>
        <Typography variant="subtitle1" component="h3">
          {title}
        </Typography>
        {(total ?? 0) > SHOWN && (
          <Link to={more} aria-label={`${title} 모두 보기`}>
            모두 보기 ({formatQuantity(total)}건)
          </Link>
        )}
      </Stack>
      {children}
    </Stack>
  );
}
