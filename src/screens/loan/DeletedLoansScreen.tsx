import { Box, TableCell, TextField } from "@mui/material";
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
  useSearchText,
} from "../common/lists";
import { DELETED_TABS } from "../common/menu";
import { PageHeader, PageTabs } from "../common/PageHeader";
import { RestoreLoanButton } from "./LoanActions";
import { directionLabel, loanTitle, LOANS_PATH, useLoanList } from "./loans";

const COLUMNS: ListColumn[] = [
  { label: "대차 번호", kind: "code" },
  { label: "구분" },
  { label: "상대 업체" },
  { label: "삭제한 사람" },
  { label: "삭제한 때", kind: "date" },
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
  const keyword = useSearchText("loanNo");

  function update(changes: Record<string, string | undefined>, keepPage = false) {
    setSearch(
      nextSearch(search, keepPage ? changes : { ...keyword.changes, ...changes }, keepPage),
    );
  }

  return (
    <Box>
      <PageHeader
        title="삭제된 문서"
        views={<PageTabs label="삭제된 문서" tabs={DELETED_TABS} />}
      />
      <FilterBar
        onSubmit={() => update({})}
        onClear={hasFilters(search) ? () => setSearch(clearedSearch(search)) : undefined}
      >
        <TextField
          label="대차 번호"
          value={keyword.text}
          onChange={(e) => keyword.setText(e.target.value)}
        />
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
          onChange: (changes) => update(changes, !!changes.page),
        }}
      >
        {list.data?.items?.map((loan) => (
          <ListRow key={loan.id} to={`${LOANS_PATH}/${loan.id}`}>
            <TableCell>
              <Link to={`${LOANS_PATH}/${loan.id}`}>{loan.loanNo}</Link>
            </TableCell>
            <TableCell>
              {directionLabel(loan.direction)}
              {loan.preCutover ? " (기준일 전)" : ""}
            </TableCell>
            <TableCell>{loan.partner?.partnerName ?? ""}</TableCell>
            <TableCell>{loan.deletedBy?.name ?? ""}</TableCell>
            <TableCell>{formatDateTime(loan.deletedAt)}</TableCell>
            {canRestore && (
              <TableCell>
                <RestoreLoanButton id={loan.id!} version={loan.version!} title={loanTitle(loan)} />
              </TableCell>
            )}
          </ListRow>
        ))}
      </ListTable>
    </Box>
  );
}
