import { Button, TableCell, TextField } from "@mui/material";
import { Link, useLocation, useSearchParams } from "react-router";
import { DEFAULT_PAGE_SIZE, nextSearch, pageOf, useSearchText } from "../common/lists";
import { FilterBar, ListRow, ListTable } from "../common/ListTable";
import { FRESH_START } from "../common/trail";
import {
  projectLabel,
  tradeTypeLabel,
  useTradeDocumentList,
  type TradeRoute,
  type TradeType,
} from "../project/projects";

/**
 * 처리할 문서 목록 (S-41 입고, S-60 출고, S-61 직납). 확정됐고 그 경로의 품목에 잔량이 남은 문서를 오래된 것부터 보여 준다. 문서번호로
 * 찾고 쪽을 넘긴다(조건은 주소에). 줄을 누르면 주소에 documentId가 붙어 그 문서의 입력칸이 열리고, 찾던 조건은 남아 "다른 문서
 * 고르기"로 돌아온다.
 */
export function PendingDocumentList({
  label,
  tradeType,
  route,
  empty,
}: {
  label: string;
  tradeType: TradeType[];
  /** 창고 경유 품목(입고·출고) 또는 직납 품목(직납)에 잔량이 남은 문서만. */
  route: TradeRoute;
  empty: string;
}) {
  const [search, setSearch] = useSearchParams();
  const { page, size } = pageOf(search);
  const documentNoParam = search.get("documentNo") ?? "";
  const documentNo = useSearchText("documentNo");
  const list = useTradeDocumentList({
    tradeType,
    status: ["CONFIRMED"],
    route,
    hasRemaining: true,
    documentNo: documentNoParam || undefined,
    page,
    size,
    sort: ["documentDate,asc"],
  });
  const update = (changes: Record<string, string | undefined>, keepPage = false) =>
    setSearch(
      nextSearch(search, keepPage ? changes : { ...documentNo.changes, ...changes }, keepPage),
      { replace: true },
    );
  const rows = list.data?.items ?? [];
  const pathOf = (id: string | undefined) => `?${nextSearch(search, { documentId: id }, true)}`;

  return (
    <>
      <FilterBar
        onSubmit={() => update({})}
        onClear={documentNoParam ? () => update({ documentNo: undefined }) : undefined}
      >
        <TextField
          label="문서번호"
          value={documentNo.text}
          onChange={(e) => documentNo.setText(e.target.value)}
        />
      </FilterBar>
      <ListTable
        label={label}
        columns={[
          { label: "문서번호" },
          { label: "구분" },
          { label: "거래처" },
          { label: "프로젝트" },
          { label: "문서일" },
        ]}
        query={list}
        rowCount={rows.length}
        empty={documentNoParam ? `조건에 맞는 ${empty}` : empty}
        pagination={{
          count: list.data?.totalCount ?? 0,
          page,
          size: size ?? DEFAULT_PAGE_SIZE,
          onChange: (changes) => update(changes, !!changes.page),
        }}
      >
        {rows.map((doc) => (
          <ListRow key={doc.id} to={pathOf(doc.id)}>
            <TableCell>
              <Link to={pathOf(doc.id)}>{doc.documentNo || "(번호 없음)"}</Link>
            </TableCell>
            <TableCell>{tradeTypeLabel(doc.tradeType)}</TableCell>
            <TableCell>{doc.partner?.partnerName ?? ""}</TableCell>
            <TableCell>{projectLabel(doc.project)}</TableCell>
            <TableCell>{doc.documentDate}</TableCell>
          </ListRow>
        ))}
      </ListTable>
    </>
  );
}

/** 고른 문서를 두고 찾던 목록으로 돌아간다. 상세에서 열었어도 이제 다른 문서의 일이라 그 상세는 잊는다. */
export function OtherDocumentButton() {
  const { pathname } = useLocation();
  const [search] = useSearchParams();
  const rest = nextSearch(search, { documentId: undefined }, true);
  return (
    <Button
      component={Link}
      to={rest.size > 0 ? `${pathname}?${rest}` : pathname}
      state={FRESH_START}
      sx={{ mb: 2 }}
    >
      다른 문서 고르기
    </Button>
  );
}
