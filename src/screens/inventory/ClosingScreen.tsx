import { Box, TableCell, Typography } from "@mui/material";
import { Link, useSearchParams } from "react-router";
import { DEFAULT_PAGE_SIZE, formatDateTime, formatQuantity, nextSearch } from "../common/lists";
import { ListRow, ListTable } from "../common/ListTable";
import { StatusChip } from "../common/DetailList";
import {
  closingPath,
  FIRST_CLOSING_PAGE,
  periodStatusLabel,
  toClosingQuery,
  usePeriodClosing,
  usePeriodClosingList,
} from "./closing";
import { ClosingChecklist } from "./ClosingChecklist";
import { PageHeader } from "../common/PageHeader";

/**
 * S-82 월 마감 (재고 원장 처리 규칙 9.3). 위 "다음 마감" 카드가 마감할 차례인 달(없으면 아직 끝나지 않은 이번 달)을 무엇이
 * 막는지와 마감(`CLOSING`)·점검 다시 돌리기(`AUDIT_VIEW`), 해제할 수 있는 달을 보인다. 아래는 기준일이 속한 달부터 이번 달까지
 * 최근 달부터의 페이지이고, 달을 고르면 그 달의 이력과 마감·해제(S-82-detail)를 본다.
 */
export function ClosingScreen() {
  const [search, setSearch] = useSearchParams();
  const query = toClosingQuery(search);
  const list = usePeriodClosingList(query);
  const data = list.data;

  return (
    <Box>
      <PageHeader title="월 마감" />
      {data?.cutoverDate && <Typography sx={{ mb: 2 }}>기준일: {data.cutoverDate}</Typography>}
      <NextClosing />
      <ListTable
        label="월 마감 목록"
        columns={[
          { label: "달" },
          { label: "상태" },
          { label: "마감한 사람" },
          { label: "스냅샷 버전", numeric: true },
          { label: "끝나지 않은 실사", numeric: true },
          { label: "차례" },
        ]}
        query={list}
        rowCount={data?.items?.length ?? 0}
        empty="마감할 달이 없습니다."
        pagination={{
          count: data?.totalCount ?? 0,
          page: query.page ?? 1,
          size: query.size ?? DEFAULT_PAGE_SIZE,
          onChange: (changes) => setSearch(nextSearch(search, changes, !!changes.page)),
        }}
      >
        {data?.items?.map((p) => (
          <ListRow key={p.period} to={closingPath(p.period!)}>
            <TableCell>
              <Link to={closingPath(p.period!)}>{p.period}</Link>
            </TableCell>
            <TableCell>
              <StatusChip
                label={periodStatusLabel(p.status)}
                tone={p.status === "CLOSED" ? "positive" : "neutral"}
              />
            </TableCell>
            <TableCell>
              {p.closedBy ? `${p.closedBy.name} (${formatDateTime(p.closedAt)})` : ""}
            </TableCell>
            <TableCell align="right">{p.snapshotVersion || ""}</TableCell>
            <TableCell align="right">
              {p.unfinishedStockCounts ? formatQuantity(p.unfinishedStockCounts) : ""}
            </TableCell>
            <TableCell>{p.closable ? "마감할 차례" : p.reopenable ? "해제할 차례" : ""}</TableCell>
          </ListRow>
        ))}
      </ListTable>
    </Box>
  );
}

/**
 * 다음 마감: 마감할 차례인 달, 없으면 이번 달(끝난 달이 모두 마감됨). 첫 페이지(이번 달부터)로 정해 목록의 쪽을 넘겨도 같다.
 * 해제할 수 있는 달(마감된 마지막 달)은 카드 아래 한 줄.
 */
function NextClosing() {
  const items = usePeriodClosingList(FIRST_CLOSING_PAGE).data?.items ?? [];
  const next = items.find((p) => p.closable)?.period ?? items[0]?.period;
  const closing = usePeriodClosing(next, true).data;
  // 달이 있으면 그 달을 읽은 뒤에 그린다(막는 줄 없이 먼저 보이지 않게). 제목은 그린 달(새 달을 읽는 동안은 앞 달)이다.
  if (next && !closing) return null;
  return (
    <ClosingChecklist
      closing={closing}
      title={closing ? `다음 마감: ${closing.period}` : "다음 마감"}
      reopenable={items.find((p) => p.reopenable)?.period}
    />
  );
}
