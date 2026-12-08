import { ADMIN_HUB } from "../common/menu";
import {
  Box,
  Button,
  Checkbox,
  FormControl,
  InputLabel,
  ListItemText,
  MenuItem,
  Select,
  Stack,
  TableCell,
  TextField,
} from "@mui/material";
import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { StatusChip } from "../common/DetailList";
import {
  clearedSearch,
  DEFAULT_PAGE_SIZE,
  formatDateTime,
  hasFilters,
  nextSearch,
} from "../common/lists";
import { FilterBar, ListRow, ListTable, type ListColumn } from "../common/ListTable";
import { HubTabs, PageHeader } from "../common/PageHeader";
import { UserCreateDialog } from "./UserCreateDialog";
import { toListQuery, USERS_PATH, useRoles, useUserList } from "./users";

const COLUMNS: ListColumn[] = [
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
    setSearch(nextSearch(search, changes, keepPage));
  }

  function submitKeyword() {
    update({ keyword: keyword.trim() || undefined });
  }

  function sortBy(field: string) {
    const dir = sortField === field && sortDir !== "desc" ? "desc" : "asc";
    update({ sort: `${field},${dir}` });
  }

  return (
    <Box>
      <PageHeader
        title="사용자"
        actions={
          <Button variant="contained" onClick={() => setCreating(true)}>
            계정 만들기
          </Button>
        }
      />
      <HubTabs hub={ADMIN_HUB} />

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
          label="로그인 ID·이름"
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
        />
        <FormControl sx={{ minWidth: 200, maxWidth: 360 }}>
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
            <MenuItem value="false">사용 안 함</MenuItem>
          </Select>
        </FormControl>
      </FilterBar>

      <ListTable
        label="사용자 목록"
        columns={COLUMNS}
        query={list}
        rowCount={list.data?.items?.length ?? 0}
        empty="조건에 맞는 계정이 없습니다."
        sort={{ field: sortField, dir: sortDir === "desc" ? "desc" : "asc", onSort: sortBy }}
        pagination={{
          count: list.data?.totalCount ?? 0,
          page: query.page ?? 1,
          size: query.size ?? DEFAULT_PAGE_SIZE,
          onChange: (changes) => update(changes, !!changes.page),
        }}
      >
        {list.data?.items?.map((user) => (
          <ListRow key={user.id} to={`${USERS_PATH}/${user.id}`}>
            <TableCell>
              <Link to={`${USERS_PATH}/${user.id}`}>{user.loginId}</Link>
            </TableCell>
            <TableCell>{user.name}</TableCell>
            <TableCell>{user.email ?? ""}</TableCell>
            <TableCell>{user.role?.name}</TableCell>
            <TableCell>
              <Stack direction="row" spacing={1}>
                <StatusChip
                  label={user.isActive ? "사용" : "사용 안 함"}
                  tone={user.isActive ? "positive" : "neutral"}
                />
                {user.mustChangePassword && (
                  <StatusChip label="비밀번호 변경 필요" tone="warning" />
                )}
              </Stack>
            </TableCell>
            <TableCell>{formatDateTime(user.lastLoginAt)}</TableCell>
            <TableCell>{formatDateTime(user.createdAt)}</TableCell>
          </ListRow>
        ))}
      </ListTable>

      <UserCreateDialog
        open={creating}
        onClose={() => setCreating(false)}
        onCreated={(id) => void navigate(`${USERS_PATH}/${id}`)}
      />
    </Box>
  );
}
