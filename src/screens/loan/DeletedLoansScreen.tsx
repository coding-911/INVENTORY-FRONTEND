import { Box, TableCell, TextField } from "@mui/material";
import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { useCan } from "../../auth/can";
import { FilterBar, ListRow, ListTable } from "../common/ListTable";
import {
  clearedSearch,
  formatDateTime,
  hasFilters,
  nextSearch,
  pageOf,
  type ListColumn,
} from "../common/lists";
import { DELETED_TABS } from "../common/menu";
import { PageHeader, PageTabs } from "../common/PageHeader";
import { RestoreLoanButton } from "./LoanActions";
import { directionLabel, loanTitle, LOANS_PATH, useLoanList } from "./loans";

const COLUMNS: ListColumn[] = [
  { label: "삭제한 때" },
  { label: "삭제한 사람" },
  { label: "구분" },
  { label: "대차 번호" },
  { label: "상대 업체" },
];

/**
 * S-96 삭제된 문서의 대차 문서 탭. 삭제한 대차 문서를 최근에 삭제한 것부터 보여 주고 STOCK_OPERATE는 되살린다. 대차 번호
 * 검색·페이지는 주소에 담는다. S-70 대차 목록에서 들어온다.
 */
export function DeletedLoansScreen() {
  const [search, setSearch] = useSearchParams();
  const { page, size } = pageOf(search);
  const loanNo = search.get("loanNo") || undefined;
  const list = useLoanList({ deleted: true, loanNo, page, size, sort: ["deletedAt,desc"] });
  const canRestore = useCan("STOCK_OPERATE");
  const [keyword, setKeyword] = useState(loanNo ?? "");

  return (
    <Box>
      <PageHeader title="삭제된 문서" />
      <PageTabs label="삭제된 문서" tabs={DELETED_TABS} />
      <FilterBar
        onSubmit={() => setSearch(nextSearch(search, { loanNo: keyword.trim() || undefined }))}
        onClear={
          hasFilters(search)
            ? () => {
                setKeyword("");
                setSearch(clearedSearch(search));
              }
            : undefined
        }
      >
        <TextField label="대차 번호" value={keyword} onChange={(e) => setKeyword(e.target.value)} />
      </FilterBar>
      <ListTable
        label="삭제된 대차 문서"
        columns={canRestore ? [...COLUMNS, { label: "" }] : COLUMNS}
        query={list}
        rowCount={list.data?.items?.length ?? 0}
        empty="삭제된 대차 문서가 없습니다."
        pagination={{
          count: list.data?.totalCount ?? 0,
          page,
          size,
          onChange: (changes) => setSearch(nextSearch(search, changes, !!changes.page)),
        }}
      >
        {list.data?.items?.map((loan) => (
          <ListRow key={loan.id} to={`${LOANS_PATH}/${loan.id}`}>
            <TableCell>{formatDateTime(loan.deletedAt)}</TableCell>
            <TableCell>{loan.deletedBy?.name ?? ""}</TableCell>
            <TableCell>
              {directionLabel(loan.direction)}
              {loan.preCutover ? " (기준일 전)" : ""}
            </TableCell>
            <TableCell>
              <Link to={`${LOANS_PATH}/${loan.id}`}>{loan.loanNo}</Link>
            </TableCell>
            <TableCell>{loan.partner?.partnerName ?? ""}</TableCell>
            {canRestore && (
              // 되살리기 창의 누름도 이 칸을 거쳐 줄로 올라간다. 창을 눌러 상세로 넘어가지 않게 한다.
              <TableCell onClick={(event) => event.stopPropagation()}>
                <RestoreLoanButton id={loan.id!} version={loan.version!} title={loanTitle(loan)} />
              </TableCell>
            )}
          </ListRow>
        ))}
      </ListTable>
    </Box>
  );
}
