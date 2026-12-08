import { Box, Button, Stack, TableCell, TableRow, Typography } from "@mui/material";
import { useState } from "react";
import { CategoryConfirmDialog, CategoryFormDialog, type CategoryAction } from "./CategoryDialogs";
import { useCategories, type Category } from "./categories";
import { PageHeader, PageTabs } from "../common/PageHeader";
import { PRODUCT_TABS } from "./products";
import { ListTable } from "../common/ListTable";
import { StatusChip } from "../common/DetailList";

type Action = "form" | CategoryAction;

/** S-92 품목군 관리. 몇 개뿐인 기준 정보라 페이지·필터 없이 표시 순서대로 모두 보여 준다. */
export function CategoryScreen() {
  const list = useCategories();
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
      <PageTabs label="제품" tabs={PRODUCT_TABS} />
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
        사용 중지한 품목군은 새 제품에 고를 수 없고, 이미 그 품목군인 제품은 그대로입니다. 제품이
        있는 품목군은 지울 수 없습니다.
      </Typography>

      <ListTable
        label="품목군 목록"
        columns={[
          { label: "순서" },
          { label: "코드" },
          { label: "이름" },
          { label: "상태" },
          { label: "", key: "a4" },
        ]}
        query={list}
        rowCount={list.data?.length ?? 0}
        empty="품목군이 없습니다."
      >
        {list.data?.map((category) => (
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
