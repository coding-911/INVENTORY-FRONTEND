import {
  Alert,
  Box,
  LinearProgress,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
} from "@mui/material";
import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { errorMessage } from "../../api/errors";
import { useCan } from "../../auth/can";
import { FilterBar, ListPager, ListTotal } from "../common/ListTable";
import {
  clearedSearch,
  DEFAULT_PAGE_SIZE,
  formatDateTime,
  hasFilters,
  nextSearch,
  pageOf,
} from "../common/lists";
import { DELETED_TABS } from "../common/menu";
import { PageHeader, PageTabs } from "../common/PageHeader";
import { RestoreLoanButton } from "./LoanActions";
import { directionLabel, loanTitle, LOANS_PATH, useLoanList } from "./loans";

/**
 * S-96 삭제된 문서의 대차 문서 탭. 지운 대차 문서를 최근에 지운 것부터 보여 주고 STOCK_OPERATE는 되살린다. 대차 번호
 * 검색·페이지는 주소에 담는다. S-70 대차 목록에서 들어온다.
 */
export function DeletedLoansScreen() {
  const [search, setSearch] = useSearchParams();
  const { page, size } = pageOf(search);
  const loanNo = search.get("loanNo") || undefined;
  const list = useLoanList({ deleted: true, loanNo, page, size, sort: ["deletedAt,desc"] });
  const canRestore = useCan("STOCK_OPERATE");
  const columns = 5 + (canRestore ? 1 : 0);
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
      {list.isError && <Alert severity="error">{errorMessage(list.error)}</Alert>}
      {list.isFetching && <LinearProgress />}
      {list.data && <ListTotal count={list.data.totalCount ?? 0} />}
      <TableContainer>
        <Table aria-label="삭제된 대차 문서" sx={{ whiteSpace: "nowrap" }}>
          <TableHead>
            <TableRow>
              <TableCell>지운 시각</TableCell>
              <TableCell>지운 사람</TableCell>
              <TableCell>구분</TableCell>
              <TableCell>대차 번호</TableCell>
              <TableCell>상대 업체</TableCell>
              {canRestore && <TableCell />}
            </TableRow>
          </TableHead>
          <TableBody>
            {list.data?.items?.map((loan) => (
              <TableRow key={loan.id} hover>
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
                  <TableCell>
                    <RestoreLoanButton
                      id={loan.id!}
                      version={loan.version!}
                      title={loanTitle(loan)}
                    />
                  </TableCell>
                )}
              </TableRow>
            ))}
            {list.data?.items?.length === 0 && (
              <TableRow>
                <TableCell colSpan={columns}>삭제된 대차 문서가 없습니다.</TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </TableContainer>
      <ListPager
        count={list.data?.totalCount ?? 0}
        page={page}
        size={size ?? DEFAULT_PAGE_SIZE}
        onChange={(changes) => setSearch(nextSearch(search, changes, !!changes.page))}
      />
    </Box>
  );
}
