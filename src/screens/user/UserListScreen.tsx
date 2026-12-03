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
import { Link, useNavigate, useSearchParams } from "react-router";
import { errorMessage } from "../../api/errors";
import { UserCreateDialog } from "./UserCreateDialog";
import {
  DEFAULT_PAGE_SIZE,
  formatDateTime,
  PAGE_SIZES,
  toListQuery,
  USERS_PATH,
  useRoles,
  useUserList,
  type SortField,
} from "./users";

const COLUMNS: { label: string; sort?: SortField }[] = [
  { label: "로그인 ID", sort: "loginId" },
  { label: "이름", sort: "name" },
  { label: "이메일" },
  { label: "역할" },
  { label: "상태" },
  { label: "마지막 로그인", sort: "lastLoginAt" },
  { label: "만든 때", sort: "createdAt" },
];

/** S-91 사용자 관리 목록. 검색 조건·페이지·정렬은 주소에 담는다 (컨벤션 2절). */
export function UserListScreen() {
  const [search, setSearch] = useSearchParams();
  const query = toListQuery(search);
  const list = useUserList(query);
  const roles = useRoles();
  const navigate = useNavigate();
  const [creating, setCreating] = useState(false);
  const [keyword, setKeyword] = useState(query.keyword ?? "");
  const selectedRoles = query.role ?? [];

  const [sortField, sortDir] = (query.sort?.[0] ?? "loginId,asc").split(",");

  /** 조건을 바꾸면 첫 페이지로 간다. 페이지만 바꿀 때는 keepPage. */
  function update(changes: Record<string, string | string[] | undefined>, keepPage = false) {
    const next = new URLSearchParams(search);
    for (const [key, value] of Object.entries(changes)) {
      next.delete(key);
      for (const v of Array.isArray(value) ? value : [value]) {
        if (v) next.append(key, v);
      }
    }
    if (!keepPage) next.delete("page");
    setSearch(next);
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
          사용자 관리
        </Typography>
        <Button variant="contained" onClick={() => setCreating(true)}>
          계정 만들기
        </Button>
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
          label="로그인 ID·이름"
          size="small"
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
        />
        <FormControl size="small" sx={{ minWidth: 200, maxWidth: 360 }}>
          <InputLabel id="role-filter">역할</InputLabel>
          <Select<string[]>
            multiple
            labelId="role-filter"
            label="역할"
            value={selectedRoles}
            onChange={(e) => {
              const value = e.target.value;
              update({ role: typeof value === "string" ? value.split(",") : value });
            }}
            renderValue={(codes) =>
              codes.map((code) => roles.data?.find((r) => r.code === code)?.name ?? code).join(", ")
            }
          >
            {roles.data?.map((role) => (
              <MenuItem key={role.id} value={role.code}>
                <Checkbox size="small" checked={selectedRoles.includes(role.code ?? "")} />
                <ListItemText primary={role.name} />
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
            <MenuItem value="false">사용 안 함</MenuItem>
          </Select>
        </FormControl>
        <Button type="submit" variant="outlined">
          검색
        </Button>
      </Stack>

      {list.isError && <Alert severity="error">{errorMessage(list.error)}</Alert>}
      {list.isFetching && <LinearProgress />}

      <TableContainer>
        <Table size="small" aria-label="사용자 목록">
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
            {list.data?.items?.map((user) => (
              <TableRow key={user.id} hover>
                <TableCell>
                  <Link to={`${USERS_PATH}/${user.id}`}>{user.loginId}</Link>
                </TableCell>
                <TableCell>{user.name}</TableCell>
                <TableCell>{user.email ?? ""}</TableCell>
                <TableCell>{user.role?.name}</TableCell>
                <TableCell>
                  <Stack direction="row" spacing={1}>
                    <Chip
                      size="small"
                      label={user.isActive ? "사용" : "사용 안 함"}
                      color={user.isActive ? "success" : "default"}
                    />
                    {user.mustChangePassword && (
                      <Chip size="small" label="비밀번호 변경 필요" color="warning" />
                    )}
                  </Stack>
                </TableCell>
                <TableCell>{formatDateTime(user.lastLoginAt)}</TableCell>
                <TableCell>{formatDateTime(user.createdAt)}</TableCell>
              </TableRow>
            ))}
            {list.data?.items?.length === 0 && (
              <TableRow>
                <TableCell colSpan={COLUMNS.length}>조건에 맞는 계정이 없습니다.</TableCell>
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

      <UserCreateDialog
        open={creating}
        onClose={() => setCreating(false)}
        onCreated={(id) => void navigate(`${USERS_PATH}/${id}`)}
      />
    </Box>
  );
}
