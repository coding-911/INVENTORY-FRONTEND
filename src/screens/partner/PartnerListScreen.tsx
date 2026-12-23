import {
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
import { Link, useSearchParams } from "react-router";
import { Can } from "../../auth/can";
import {
  DEFAULT_PAGE_SIZE,
  formatDateTime,
  nextSearch,
  hasFilters,
  clearedSearch,
  useListSort,
  useSearchText,
  type ListColumn,
} from "../common/lists";
import {
  formatBizNo,
  PARTNER_NEW_PATH,
  PARTNERS_PATH,
  roleLabels,
  ROLES,
  toListQuery,
  usePartnerList,
  type SortField,
} from "./partners";
import { PageHeader } from "../common/PageHeader";
import { FilterBar, ListTable, ListRow, LongCell } from "../common/ListTable";
import { ListEmpty } from "../common/ListEmpty";
import { StatusChip } from "../common/DetailList";

const COLUMNS: (ListColumn & { sort?: SortField })[] = [
  { label: "거래처명", sort: "partnerName" },
  { label: "상태" },
  { label: "구분" },
  { label: "사업자등록번호", sort: "businessRegNo", kind: "code" },
  { label: "대표 번호", kind: "code" },
  { label: "주 담당자" },
  { label: "등록한 때", sort: "createdAt", kind: "date" },
];

/** S-26 거래처 목록. 검색 조건·페이지·정렬은 주소에 담는다 (컨벤션 2절). 삭제된 거래처는 나오지 않는다. */
export function PartnerListScreen() {
  const [search, setSearch] = useSearchParams();
  const query = toListQuery(search);
  const list = usePartnerList(query);
  const keyword = useSearchText("keyword");
  const selectedRoles = query.role ?? [];
  const sort = useListSort(COLUMNS, "partnerName,asc", keyword.changes);

  function update(changes: Record<string, string | string[] | undefined>, keepPage = false) {
    setSearch(
      nextSearch(search, keepPage ? changes : { ...keyword.changes, ...changes }, keepPage),
    );
  }

  return (
    <Box>
      <PageHeader
        title="거래처"
        actions={
          <Can need="PARTNER_MANAGE">
            <Button variant="contained" component={Link} to={PARTNER_NEW_PATH}>
              거래처 등록
            </Button>
          </Can>
        }
      />

      <FilterBar
        onSubmit={() => update({})}
        onClear={hasFilters(search) ? () => setSearch(clearedSearch(search)) : undefined}
      >
        <TextField
          label="거래처명·사업자등록번호"
          value={keyword.text}
          onChange={(e) => keyword.setText(e.target.value)}
        />
        <FormControl sx={{ minWidth: 160 }}>
          <InputLabel id="role-filter">구분</InputLabel>
          <Select<string[]>
            multiple
            labelId="role-filter"
            label="구분"
            value={selectedRoles}
            onChange={(e) => {
              const value = e.target.value;
              update({ role: typeof value === "string" ? value.split(",") : value });
            }}
            renderValue={(roles) => roleLabels(roles as typeof selectedRoles)}
          >
            {ROLES.map((role) => (
              <MenuItem key={role.value} value={role.value}>
                <Checkbox size="small" checked={selectedRoles.includes(role.value)} />
                <ListItemText primary={role.label} />
              </MenuItem>
            ))}
          </Select>
        </FormControl>
        <FormControl sx={{ minWidth: 140 }}>
          <InputLabel id="active-filter">상태</InputLabel>
          <Select
            labelId="active-filter"
            label="상태"
            value={query.isActive === undefined ? "" : String(query.isActive)}
            onChange={(e) => update({ isActive: e.target.value || undefined })}
          >
            <MenuItem value="">전체</MenuItem>
            <MenuItem value="true">사용</MenuItem>
            <MenuItem value="false">사용 중지</MenuItem>
          </Select>
        </FormControl>
      </FilterBar>

      <ListTable
        label="거래처 목록"
        columns={COLUMNS}
        query={list}
        rowCount={list.data?.items?.length ?? 0}
        empty={
          <ListEmpty
            subject="거래처가"
            action={
              <Can need="PARTNER_MANAGE">
                <Button size="small" component={Link} to={PARTNER_NEW_PATH}>
                  거래처 등록
                </Button>
              </Can>
            }
          />
        }
        sort={sort}
        pagination={{
          count: list.data?.totalCount ?? 0,
          page: query.page ?? 1,
          size: query.size ?? DEFAULT_PAGE_SIZE,
          onChange: (changes) => update(changes, !!changes.page),
        }}
      >
        {list.data?.items?.map((partner) => (
          <ListRow key={partner.id} to={`${PARTNERS_PATH}/${partner.id}`}>
            <LongCell text={partner.partnerName}>
              <Link to={`${PARTNERS_PATH}/${partner.id}`}>{partner.partnerName}</Link>
            </LongCell>
            <TableCell>
              <StatusChip
                label={partner.isActive ? "사용" : "사용 중지"}
                tone={partner.isActive ? "positive" : "neutral"}
              />
            </TableCell>
            <TableCell>{roleLabels(partner.roles)}</TableCell>
            <TableCell>{formatBizNo(partner.businessRegNo)}</TableCell>
            <TableCell>{partner.phone ?? ""}</TableCell>
            <LongCell
              text={[partner.primaryContact?.name, partner.primaryContact?.phone]
                .filter(Boolean)
                .join(" · ")}
            />
            <TableCell>{formatDateTime(partner.createdAt)}</TableCell>
          </ListRow>
        ))}
      </ListTable>
    </Box>
  );
}
