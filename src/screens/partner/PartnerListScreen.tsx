import {
  Alert,
  Box,
  Button,
  Checkbox,
  Chip,
  FormControl,
  InputLabel,
  LinearProgress,
  ListItemText,
  MenuItem,
  Select,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TablePagination,
  TableRow,
  TableSortLabel,
  TextField,
  Typography,
} from "@mui/material";
import { useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router";
import { errorMessage } from "../../api/errors";
import { Can } from "../../auth/can";
import { DEFAULT_PAGE_SIZE, formatDateTime, nextSearch, PAGE_SIZES } from "../common/lists";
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

  function submitKeyword(event: FormEvent) {
    event.preventDefault();
    update({ keyword: keyword.trim() || undefined });
  }

  function sortBy(field: SortField) {
    const dir = sortField === field && sortDir !== "desc" ? "desc" : "asc";
    update({ sort: `${field},${dir}` });
  }

  return (
    <Box>
      <Stack direction="row" sx={{ mb: 2, alignItems: "center" }}>
        <Typography variant="h5" component="h1" sx={{ flexGrow: 1 }}>
          거래처
        </Typography>
        <Can need="PARTNER_MANAGE">
          <Button variant="contained" component={Link} to={PARTNER_NEW_PATH}>
            거래처 등록
          </Button>
        </Can>
      </Stack>

      <Stack
        direction="row"
        spacing={2}
        sx={{ mb: 2, flexWrap: "wrap" }}
        component="form"
        role="search"
        onSubmit={submitKeyword}
      >
        <TextField
          label="거래처명·사업자등록번호"
          size="small"
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
        />
        <FormControl size="small" sx={{ minWidth: 160 }}>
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
        <FormControl size="small" sx={{ minWidth: 140 }}>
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
        <Button type="submit" variant="outlined">
          검색
        </Button>
      </Stack>

      {list.isError && <Alert severity="error">{errorMessage(list.error)}</Alert>}
      {list.isFetching && <LinearProgress />}

      <TableContainer>
        <Table size="small" aria-label="거래처 목록" sx={{ whiteSpace: "nowrap" }}>
          <TableHead>
            <TableRow>
              {COLUMNS.map((col) => (
                <TableCell key={col.label}>
                  {col.sort ? (
                    <TableSortLabel
                      active={sortField === col.sort}
                      direction={sortField === col.sort && sortDir === "desc" ? "desc" : "asc"}
                      onClick={() => sortBy(col.sort!)}
                    >
                      {col.label}
                    </TableSortLabel>
                  ) : (
                    col.label
                  )}
                </TableCell>
              ))}
            </TableRow>
          </TableHead>
          <TableBody>
            {list.data?.items?.map((partner) => (
              <TableRow key={partner.id} hover>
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
                  <Chip
                    size="small"
                    label={partner.isActive ? "사용" : "사용 중지"}
                    color={partner.isActive ? "success" : "default"}
                  />
                </TableCell>
                <TableCell>{formatDateTime(partner.createdAt)}</TableCell>
              </TableRow>
            ))}
            {list.data?.items?.length === 0 && (
              <TableRow>
                <TableCell colSpan={COLUMNS.length}>조건에 맞는 거래처가 없습니다.</TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </TableContainer>
      <TablePagination
        component="div"
        count={list.data?.totalCount ?? 0}
        page={(query.page ?? 1) - 1}
        rowsPerPage={query.size ?? DEFAULT_PAGE_SIZE}
        rowsPerPageOptions={PAGE_SIZES}
        labelRowsPerPage="한 페이지"
        onPageChange={(_, page) => update({ page: String(page + 1) }, true)}
        onRowsPerPageChange={(e) => update({ size: e.target.value })}
      />
    </Box>
  );
}
