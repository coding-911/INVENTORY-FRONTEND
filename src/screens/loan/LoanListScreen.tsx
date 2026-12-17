import {
  Alert,
  Box,
  Button,
  Checkbox,
  FormControl,
  InputLabel,
  ListItemText,
  MenuItem,
  Select,
  TableCell,
  TextField,
} from "@mui/material";
import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { Can } from "../../auth/can";
import { StatusChip } from "../common/DetailList";
import {
  clearedSearch,
  DEFAULT_PAGE_SIZE,
  formatDateTime,
  formatQuantity,
  hasFilters,
  nextSearch,
  useListSort,
  type ListColumn,
} from "../common/lists";
import { FilterBar, ListRow, ListTable, LongCell } from "../common/ListTable";
import { STOCK_HUB } from "../common/menu";
import { HubTabs, PageHeader } from "../common/PageHeader";
import { PROJECTS_PATH, projectLabel } from "../project/projects";
import {
  approvalLabel,
  approvalTone,
  DELETED_LOANS_PATH,
  DIRECTIONS,
  directionLabel,
  LOAN_NEW_PATH,
  LOAN_STATUSES,
  LOANS_PATH,
  loanStatusLabel,
  loanStatusTone,
  SETTLEMENT_METHODS,
  settlementLabel,
  toLoanQuery,
  useLoanList,
  type LoanSortField,
  type LoanStatus,
} from "./loans";

const COLUMNS: (ListColumn & { sort?: LoanSortField })[] = [
  { label: "대차 번호", sort: "loanNo" },
  { label: "상태" },
  { label: "승인" },
  { label: "구분" },
  { label: "상대 업체" },
  { label: "프로젝트" },
  { label: "정산 방식" },
  { label: "기한", sort: "dueDate" },
  { label: "만든 때", sort: "createdAt" },
];

/**
 * S-70 대차 목록. 차입·대여 문서를 찾고, "기한 지남"으로 기한이 지났는데 정산이 남은 대차만 본다. 검색 조건·페이지·정렬은
 * 주소에 담는다(컨벤션 2절). 프로젝트 조건은 프로젝트 상세(S-31)에서 넘어올 때 주소에 담겨 온다.
 */
export function LoanListScreen() {
  const [search, setSearch] = useSearchParams();
  const query = toLoanQuery(search);
  const list = useLoanList(query);
  const [loanNo, setLoanNo] = useState(query.loanNo ?? "");
  const selectedStatuses = query.status ?? [];
  const sort = useListSort(COLUMNS, "createdAt,desc");

  function update(changes: Record<string, string | string[] | undefined>, keepPage = false) {
    setSearch(nextSearch(search, changes, keepPage));
  }

  return (
    <Box>
      <PageHeader
        title="대차"
        actions={
          <>
            <Button component={Link} to={DELETED_LOANS_PATH} sx={{ mr: 1 }}>
              삭제된 문서
            </Button>
            <Can need="STOCK_OPERATE">
              <Button variant="contained" component={Link} to={LOAN_NEW_PATH}>
                대차 문서 만들기
              </Button>
            </Can>
          </>
        }
      />
      <HubTabs hub={STOCK_HUB} />

      {(query.projectId || query.partnerId) && (
        <Alert
          severity="info"
          sx={{ mb: 2 }}
          action={
            <Button
              color="inherit"
              onClick={() => update({ projectId: undefined, partnerId: undefined })}
            >
              조건 빼기
            </Button>
          }
        >
          {query.projectId ? "한 프로젝트" : "한 거래처"}의 대차만 보고 있습니다.
        </Alert>
      )}

      <FilterBar
        onSubmit={() => update({ loanNo: loanNo.trim() || undefined })}
        onClear={
          hasFilters(search)
            ? () => {
                setLoanNo("");
                setSearch(clearedSearch(search));
              }
            : undefined
        }
      >
        <TextField label="대차 번호" value={loanNo} onChange={(e) => setLoanNo(e.target.value)} />
        <FormControl sx={{ minWidth: 120 }}>
          <InputLabel id="direction-filter">구분</InputLabel>
          <Select
            labelId="direction-filter"
            label="구분"
            value={query.direction ?? ""}
            onChange={(e) => update({ direction: e.target.value || undefined })}
          >
            <MenuItem value="">전체</MenuItem>
            {DIRECTIONS.map((d) => (
              <MenuItem key={d.value} value={d.value}>
                {d.label}
              </MenuItem>
            ))}
          </Select>
        </FormControl>
        <FormControl sx={{ minWidth: 160 }}>
          <InputLabel id="status-filter">상태</InputLabel>
          <Select<string[]>
            multiple
            labelId="status-filter"
            label="상태"
            value={selectedStatuses}
            onChange={(e) => {
              const value = e.target.value;
              update({ status: typeof value === "string" ? value.split(",") : value });
            }}
            renderValue={(values) =>
              (values as LoanStatus[]).map((v) => loanStatusLabel(v)).join(", ")
            }
          >
            {LOAN_STATUSES.map((s) => (
              <MenuItem key={s.value} value={s.value}>
                <Checkbox size="small" checked={selectedStatuses.includes(s.value)} />
                <ListItemText primary={s.label} />
              </MenuItem>
            ))}
          </Select>
        </FormControl>
        <FormControl sx={{ minWidth: 140 }}>
          <InputLabel id="settlement-filter">정산 방식</InputLabel>
          <Select
            labelId="settlement-filter"
            label="정산 방식"
            value={query.settlementMethod ?? ""}
            onChange={(e) => update({ settlementMethod: e.target.value || undefined })}
          >
            <MenuItem value="">전체</MenuItem>
            {SETTLEMENT_METHODS.map((m) => (
              <MenuItem key={m.value} value={m.value}>
                {m.label}
              </MenuItem>
            ))}
          </Select>
        </FormControl>
        <FormControl sx={{ minWidth: 140 }}>
          <InputLabel id="overdue-filter">기한</InputLabel>
          <Select
            labelId="overdue-filter"
            label="기한"
            value={query.overdue === undefined ? "" : String(query.overdue)}
            onChange={(e) => update({ overdue: e.target.value || undefined })}
          >
            <MenuItem value="">전체</MenuItem>
            <MenuItem value="true">기한 지남</MenuItem>
            <MenuItem value="false">기한 안 지남</MenuItem>
          </Select>
        </FormControl>
      </FilterBar>

      <ListTable
        label="대차 목록"
        columns={COLUMNS}
        query={list}
        rowCount={list.data?.items?.length ?? 0}
        empty="조건에 맞는 대차가 없습니다."
        sort={sort}
        pagination={{
          count: list.data?.totalCount ?? 0,
          page: query.page ?? 1,
          size: query.size ?? DEFAULT_PAGE_SIZE,
          onChange: (changes) => update(changes, !!changes.page),
        }}
      >
        {list.data?.items?.map((loan) => (
          <ListRow key={loan.id} to={`${LOANS_PATH}/${loan.id}`}>
            <TableCell>
              <Link to={`${LOANS_PATH}/${loan.id}`}>{loan.loanNo}</Link>
            </TableCell>
            <TableCell>
              <StatusChip label={loanStatusLabel(loan.status)} tone={loanStatusTone(loan.status)} />
            </TableCell>
            <TableCell>
              {loan.approval && (
                <StatusChip
                  label={approvalLabel(loan.approval.status)}
                  tone={approvalTone(loan.approval.status)}
                />
              )}
            </TableCell>
            <TableCell>
              {directionLabel(loan.direction)}
              {loan.preCutover ? " (기준일 전)" : ""}
            </TableCell>
            <TableCell>{loan.partner?.partnerName ?? ""}</TableCell>
            <LongCell text={loan.project && projectLabel(loan.project)}>
              {loan.project && (
                <Link to={`${PROJECTS_PATH}/${loan.project.id}`}>{projectLabel(loan.project)}</Link>
              )}
            </LongCell>
            <TableCell>{settlementLabel(loan.settlementMethod)}</TableCell>
            <TableCell>
              <DueDate dueDate={loan.dueDate} overdueDays={loan.overdueDays} />
            </TableCell>
            <TableCell>{formatDateTime(loan.createdAt)}</TableCell>
          </ListRow>
        ))}
      </ListTable>
    </Box>
  );
}

/** 기한과 지난 날수. 기한이 없으면 "없음". */
export function DueDate({ dueDate, overdueDays }: { dueDate?: string; overdueDays?: number }) {
  if (!dueDate) return <>없음</>;
  return (
    <>
      {dueDate}
      {overdueDays ? (
        <Box component="span" sx={{ color: "error.main", ml: 1 }}>
          {formatQuantity(overdueDays)}일 지남
        </Box>
      ) : null}
    </>
  );
}
