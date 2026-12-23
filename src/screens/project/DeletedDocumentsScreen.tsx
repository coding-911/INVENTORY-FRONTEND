import { Box, TableCell, TextField } from "@mui/material";
import { Link, useSearchParams } from "react-router";
import { useCan } from "../../auth/can";
import {
  DEFAULT_PAGE_SIZE,
  formatDateTime,
  nextSearch,
  pageOf,
  hasFilters,
  clearedSearch,
  useSearchText,
  type ListColumn,
} from "../common/lists";
import {
  PROJECTS_PATH,
  projectLabel,
  TRADE_DOCUMENTS_PATH,
  tradeTypeLabel,
  useTradeDocumentList,
} from "./projects";
import { RestoreButton } from "./TradeDocumentActions";
import { FilterBar, ListRow, ListTable, LongCell } from "../common/ListTable";
import { DELETED_TABS } from "../common/menu";
import { PageHeader, PageTabs } from "../common/PageHeader";

const COLUMNS: ListColumn[] = [
  { label: "문서번호", kind: "code" },
  { label: "구분" },
  { label: "거래처" },
  { label: "프로젝트" },
  { label: "문서일", kind: "date" },
  { label: "삭제한 사람" },
  { label: "삭제한 때", kind: "date" },
];

/**
 * S-96 삭제된 문서의 거래 문서 탭. 지운 거래 문서를 최근에 지운 것부터 보여 주고 DOCUMENT_MANAGE는 되살린다(진행 중인
 * 프로젝트의 문서만). 대차 문서 탭은 DeletedLoansScreen. 문서번호 검색·페이지는 주소에 담는다. S-32 목록에서 들어온다(B9).
 */
export function DeletedDocumentsScreen() {
  const [search, setSearch] = useSearchParams();
  const { page, size } = pageOf(search);
  const documentNo = search.get("documentNo") || undefined;
  const list = useTradeDocumentList({
    deleted: true,
    documentNo,
    page,
    size,
    sort: ["deletedAt,desc"],
  });
  const canRestore = useCan("DOCUMENT_MANAGE");
  const keyword = useSearchText("documentNo");

  function update(changes: Record<string, string | undefined>, keepPage = false) {
    setSearch(
      nextSearch(search, keepPage ? changes : { ...keyword.changes, ...changes }, keepPage),
    );
  }

  return (
    <Box>
      <PageHeader
        title="삭제된 문서"
        views={<PageTabs label="삭제된 문서" tabs={DELETED_TABS} />}
      />
      <FilterBar
        onSubmit={() => update({})}
        onClear={hasFilters(search) ? () => setSearch(clearedSearch(search)) : undefined}
      >
        <TextField
          label="문서번호"
          value={keyword.text}
          onChange={(e) => keyword.setText(e.target.value)}
        />
      </FilterBar>
      <ListTable
        label="삭제된 거래 문서"
        columns={canRestore ? [...COLUMNS, { label: "" }] : COLUMNS}
        query={list}
        rowCount={list.data?.items?.length ?? 0}
        empty="삭제된 거래 문서가 없습니다."
        pagination={{
          count: list.data?.totalCount ?? 0,
          page,
          size: size ?? DEFAULT_PAGE_SIZE,
          onChange: (changes) => update(changes, !!changes.page),
        }}
      >
        {list.data?.items?.map((doc) => (
          <ListRow key={doc.id} to={`${TRADE_DOCUMENTS_PATH}/${doc.id}`}>
            <TableCell>
              <Link to={`${TRADE_DOCUMENTS_PATH}/${doc.id}`}>
                {doc.documentNo || "(번호 없음)"}
              </Link>
            </TableCell>
            <TableCell>{tradeTypeLabel(doc.tradeType)}</TableCell>
            <TableCell>{doc.partner?.partnerName ?? ""}</TableCell>
            <LongCell text={projectLabel(doc.project)}>
              <Link to={`${PROJECTS_PATH}/${doc.project?.id}`}>{projectLabel(doc.project)}</Link>
            </LongCell>
            <TableCell>{doc.documentDate}</TableCell>
            <TableCell>{doc.deletedBy?.name ?? ""}</TableCell>
            <TableCell>{formatDateTime(doc.deletedAt)}</TableCell>
            {canRestore && (
              <TableCell>
                <RestoreButton
                  id={doc.id!}
                  version={doc.version!}
                  title={`${tradeTypeLabel(doc.tradeType)} ${doc.documentNo || "(번호 없음)"}`}
                />
              </TableCell>
            )}
          </ListRow>
        ))}
      </ListTable>
    </Box>
  );
}
