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
import { PageHeader } from "../common/PageHeader";
import { FilterBar, ListTable } from "../common/ListTable";
import { ListEmpty } from "../common/ListEmpty";
import { MoreActions } from "../common/MoreActions";
import {
  clearedSearch,
  DEFAULT_PAGE_SIZE,
  hasFilters,
  nextSearch,
  useListSort,
  useSearchText,
  type ListColumn,
} from "../common/lists";
import { StatusChip } from "../common/DetailList";

type Action = "form" | CategoryAction;

const COLUMNS: (ListColumn & { sort?: CategorySortField })[] = [
  { label: "순서", sort: "sortOrder" },
  { label: "코드", sort: "code", kind: "code" },
  { label: "이름", sort: "name" },
  { label: "상태" },
  { label: "" },
];

/** S-92 품목군 관리. 검색 조건·페이지·정렬은 주소에 담는다(컨벤션 2절). 기본은 표시 순서 순. */
export function CategoryScreen() {
  const [search, setSearch] = useSearchParams();
  const query = toCategoryQuery(search);
  const list = useCategoryList(query);
  const keyword = useSearchText("keyword");
  const sort = useListSort(COLUMNS, "sortOrder,asc", keyword.changes);

  function update(changes: Record<string, string | undefined>, keepPage = false) {
    setSearch(
      nextSearch(search, keepPage ? changes : { ...keyword.changes, ...changes }, keepPage),
    );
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
        title="품목군"
        actions={
          <Button variant="contained" onClick={() => start("form")}>
            품목군 등록
          </Button>
        }
      />
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
        사용 중지한 품목군은 새 제품에 고를 수 없고, 이미 그 품목군인 제품은 그대로입니다. 제품이
        있는 품목군은 지울 수 없습니다.
      </Typography>

      <FilterBar
        onSubmit={() => update({})}
        onClear={hasFilters(search) ? () => setSearch(clearedSearch(search)) : undefined}
      >
        <TextField
          label="코드·이름"
          value={keyword.text}
          onChange={(e) => keyword.setText(e.target.value)}
        />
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
        columns={COLUMNS}
        query={list}
        rowCount={list.data?.items?.length ?? 0}
        empty={
          <ListEmpty
            subject="품목군이"
            action={
              <Button size="small" onClick={() => start("form")}>
                품목군 등록
              </Button>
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
        {list.data?.items?.map((category) => (
          <TableRow key={category.id}>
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
                <MoreActions
                  variant="text"
                  ariaLabel={`${category.code} 더 보기`}
                  items={[
                    {
                      label: category.isActive ? "사용 중지" : "다시 사용",
                      onClick: () => start("toggle", category),
                    },
                    {
                      label: "삭제",
                      danger: true,
                      onClick: () => start("delete", category),
                      disabledReason: category.hasProducts
                        ? "이 품목군의 제품이 있어 지울 수 없습니다. 사용 중지하세요"
                        : undefined,
                    },
                  ]}
                />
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
