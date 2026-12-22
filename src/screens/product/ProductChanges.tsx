import { Stack, TableCell, TableRow, Typography } from "@mui/material";
import { useState } from "react";
import { formatDateTime } from "../common/lists";
import { useProductChanges, type ProductChange } from "./products";
import { ListTable } from "../common/ListTable";

const PAGE_SIZE = 20;

const FIELD_LABELS: Record<string, string> = {
  itemCode: "Item Code",
  unit: "단위",
  productName: "제품명",
  serialManaged: "관리 방식",
  isActive: "사용 여부",
};
const VALUE_LABELS: Record<string, Record<string, string>> = {
  isActive: { true: "사용", false: "사용 중지" },
  serialManaged: { true: "한 대씩 시리얼로 관리", false: "수량으로만 관리" },
};

function valueText(change: ProductChange, value: string | undefined): string {
  if (!value) return "—";
  return VALUE_LABELS[change.fieldName ?? ""]?.[value] ?? value;
}

/**
 * S-22 제품 변경 이력 (AUDIT_VIEW). Item Code·단위·제품명·관리 방식 변경과 사용 중지·다시 사용이 남는다. 최신순.
 * 이력 페이지는 상세 화면 안의 보조 목록이라 주소에 담지 않는다.
 */
export function ProductChanges({ productId }: { productId: string }) {
  const [page, setPage] = useState(1);
  const changes = useProductChanges(productId, page, PAGE_SIZE);

  return (
    <Stack spacing={1}>
      <Typography variant="h6" component="h2">
        변경 이력
      </Typography>
      <ListTable
        label="제품 변경 이력"
        columns={[
          { label: "바꾼 때" },
          { label: "항목" },
          { label: "전" },
          { label: "후" },
          { label: "사유" },
          { label: "바꾼 사람" },
        ]}
        query={changes}
        rowCount={changes.data?.items?.length ?? 0}
        empty="변경 이력이 없습니다."
        pagination={{
          count: changes.data?.totalCount ?? 0,
          page,
          size: PAGE_SIZE,
          sizes: [],
          onChange: (c) => setPage(Number(c.page ?? 1)),
        }}
      >
        {changes.data?.items?.map((change) => (
          <TableRow key={change.id}>
            <TableCell>{formatDateTime(change.changedAt)}</TableCell>
            <TableCell>{FIELD_LABELS[change.fieldName ?? ""] ?? change.fieldName}</TableCell>
            <TableCell>{valueText(change, change.oldValue)}</TableCell>
            <TableCell>{valueText(change, change.newValue)}</TableCell>
            <TableCell sx={{ whiteSpace: "normal" }}>{change.reason ?? ""}</TableCell>
            <TableCell>{change.changedBy?.name ?? ""}</TableCell>
          </TableRow>
        ))}
      </ListTable>
    </Stack>
  );
}
