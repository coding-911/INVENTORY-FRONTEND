import { MASTER_HUB } from "../common/menu";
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
import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { Can } from "../../auth/can";
import {
  DEFAULT_PAGE_SIZE,
  formatDateTime,
  nextSearch,
  hasFilters,
  clearedSearch,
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
import { HubTabs, PageHeader } from "../common/PageHeader";
import { FilterBar, ListTable, ListRow } from "../common/ListTable";
import { StatusChip } from "../common/DetailList";

const COLUMNS: { label: string; sort?: SortField }[] = [
  { label: "거래처명", sort: "partnerName" },
  { label: "사업자등록번호", sort: "businessRegNo" },
  { label: "구분" },
  { label: "대표 번호" },
  { label: "주 담당자" },
  { label: "상태" },
  { label: "등록한 때", sort: "createdAt" },
];

/** S-26 거래처 목록. 검색 조건·페이지·정렬은 주소에 담는다 (컨벤션 2절). 삭제된 거래처는 나오지 않는다. */
export function PartnerListScreen() {
  const [search, setSearch] = useSearchParams();
  const query = toListQuery(search);
  const list = usePartnerList(query);
  const [keyword, setKeyword] = useState(query.keyword ?? "");
  const selectedRoles = query.role ?? [];
  const [sortField, sortDir] = (query.sort?.[0] ?? "partnerName,asc").split(",");

  function update(changes: Record<string, string | string[] | undefined>, keepPage = false) {
    setSearch(nextSearch(search, changes, keepPage));
  }

  function submitKeyword() {
    update({ keyword: keyword.trim() || undefined });
  }

  function sortBy(field: SortField) {
    const dir = sortField === field && sortDir !== "desc" ? "desc" : "asc";
    update({ sort: `${field},${dir}` });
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
      <HubTabs hub={MASTER_HUB} />

      <FilterBar
        onSubmit={submitKeyword}
        onClear={
          hasFilters(search)
            ? () => {
                setKeyword("");
                setSearch(clearedSearch(search));
              }
            : undefined
        }
      >
        <TextField
          label="거래처명·사업자등록번호"
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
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
        empty="조건에 맞는 거래처가 없습니다."
        sort={{
          field: sortField,
          dir: sortDir === "desc" ? "desc" : "asc",
          onSort: (f) => sortBy(f as SortField),
        }}
        pagination={{
          count: list.data?.totalCount ?? 0,
          page: query.page ?? 1,
          size: query.size ?? DEFAULT_PAGE_SIZE,
          onChange: (changes) => update(changes, !!changes.page),
        }}
      >
        {list.data?.items?.map((partner) => (
          <ListRow key={partner.id} to={`${PARTNERS_PATH}/${partner.id}`}>
            <TableCell>
              <Link to={`${PARTNERS_PATH}/${partner.id}`}>{partner.partnerName}</Link>
            </TableCell>
            <TableCell>{formatBizNo(partner.businessRegNo)}</TableCell>
            <TableCell>{roleLabels(partner.roles)}</TableCell>
            <TableCell>{partner.phone ?? ""}</TableCell>
            <TableCell>
              {partner.primaryContact
                ? [partner.primaryContact.name, partner.primaryContact.phone]
                    .filter(Boolean)
                    .join(" · ")
                : ""}
            </TableCell>
            <TableCell>
              <StatusChip
                label={partner.isActive ? "사용" : "사용 중지"}
                tone={partner.isActive ? "positive" : "neutral"}
              />
            </TableCell>
            <TableCell>{formatDateTime(partner.createdAt)}</TableCell>
          </ListRow>
        ))}
      </ListTable>
    </Box>
  );
}
