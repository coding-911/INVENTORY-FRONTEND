import { MASTER_HUB } from "../common/menu";
import {
  Box,
  Button,
  FormControl,
  InputLabel,
  MenuItem,
  Select,
  Stack,
  TableCell,
  TableRow,
  TextField,
  Typography,
} from "@mui/material";
import { useState } from "react";
import { useSearchParams } from "react-router";
import { CategoryConfirmDialog, CategoryFormDialog, type CategoryAction } from "./CategoryDialogs";
import {
  toCategoryQuery,
  useCategoryList,
  type Category,
  type CategorySortField,
} from "./categories";
import { HubTabs, PageHeader } from "../common/PageHeader";
import { FilterBar, ListTable } from "../common/ListTable";
import { clearedSearch, DEFAULT_PAGE_SIZE, hasFilters, nextSearch } from "../common/lists";
import { StatusChip } from "../common/DetailList";

type Action = "form" | CategoryAction;

/** S-92 품목군 관리. 검색 조건·페이지·정렬은 주소에 담는다(컨벤션 2절). 기본은 표시 순서 순. */
export function CategoryScreen() {
  const [search, setSearch] = useSearchParams();
  const query = toCategoryQuery(search);
  const list = useCategoryList(query);
  const [keyword, setKeyword] = useState(query.keyword ?? "");
  const [sortField, sortDir] = (query.sort?.[0] ?? "sortOrder,asc").split(",");

  function update(changes: Record<string, string | undefined>, keepPage = false) {
    setSearch(nextSearch(search, changes, keepPage));
  }

  function sortBy(field: CategorySortField) {
    const dir = sortField === field && sortDir !== "desc" ? "desc" : "asc";
    update({ sort: `${field},${dir}` });
  }
  // 대상은 닫힌 뒤에도 남겨 둔다. 닫히는 동안 대화상자 내용이 비지 않게.
  const [target, setTarget] = useState<Category>();
  const [action, setAction] = useState<Action>();
  const [confirmAction, setConfirmAction] = useState<CategoryAction>();

  function start(next: Action, category?: Category) {
    setTarget(category);
    setAction(next);
    if (next !== "form") setConfirmAction(next);
  }

  return (
    <Box>
      <PageHeader
        title="제품"
        actions={
          <Button variant="contained" onClick={() => start("form")}>
            품목군 추가
          </Button>
        }
      />
      <HubTabs hub={MASTER_HUB} />
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
        사용 중지한 품목군은 새 제품에 고를 수 없고, 이미 그 품목군인 제품은 그대로입니다. 제품이
        있는 품목군은 지울 수 없습니다.
      </Typography>

      <FilterBar
        onSubmit={() => update({ keyword: keyword.trim() || undefined })}
        onClear={
          hasFilters(search)
            ? () => {
                setKeyword("");
                setSearch(clearedSearch(search));
              }
            : undefined
        }
      >
        <TextField label="코드·이름" value={keyword} onChange={(e) => setKeyword(e.target.value)} />
        <FormControl sx={{ minWidth: 140 }}>
          <InputLabel id="category-active-filter">상태</InputLabel>
          <Select
            labelId="category-active-filter"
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
        label="품목군 목록"
        columns={[
          { label: "순서", sort: "sortOrder" },
          { label: "코드", sort: "code" },
          { label: "이름", sort: "name" },
          { label: "상태" },
          { label: "", key: "a4" },
        ]}
        query={list}
        rowCount={list.data?.items?.length ?? 0}
        empty="조건에 맞는 품목군이 없습니다."
        sort={{
          field: sortField,
          dir: sortDir === "desc" ? "desc" : "asc",
          onSort: (f) => sortBy(f as CategorySortField),
        }}
        pagination={{
          count: list.data?.totalCount ?? 0,
          page: query.page ?? 1,
          size: query.size ?? DEFAULT_PAGE_SIZE,
          onChange: (changes) => update(changes, !!changes.page),
        }}
      >
        {list.data?.items?.map((category) => (
          <TableRow key={category.id} hover>
            <TableCell>{category.sortOrder}</TableCell>
            <TableCell>{category.code}</TableCell>
            <TableCell>{category.name}</TableCell>
            <TableCell>
              <StatusChip
                label={category.isActive ? "사용" : "사용 중지"}
                tone={category.isActive ? "positive" : "neutral"}
              />
            </TableCell>
            <TableCell align="right">
              <Stack direction="row" spacing={1} sx={{ justifyContent: "flex-end" }}>
                <Button
                  aria-label={`${category.code} 고치기`}
                  onClick={() => start("form", category)}
                >
                  고치기
                </Button>
                <Button
                  aria-label={`${category.code} ${category.isActive ? "사용 중지" : "다시 사용"}`}
                  onClick={() => start("toggle", category)}
                >
                  {category.isActive ? "사용 중지" : "다시 사용"}
                </Button>
                <Button
                  color="error"
                  aria-label={`${category.code} 삭제`}
                  onClick={() => start("delete", category)}
                >
                  삭제
                </Button>
              </Stack>
            </TableCell>
          </TableRow>
        ))}
      </ListTable>

      <CategoryFormDialog
        open={action === "form"}
        category={target}
        onClose={() => setAction(undefined)}
      />
      <CategoryConfirmDialog
        open={action === "toggle" || action === "delete"}
        action={confirmAction}
        category={target}
        onClose={() => setAction(undefined)}
      />
    </Box>
  );
}
