import {
  Alert,
  Box,
  Button,
  LinearProgress,
  Stack,
  TextField,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TablePagination,
  TableRow,
  Typography,
} from "@mui/material";
import { useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router";
import { errorMessage } from "../../api/errors";
import { useCan } from "../../auth/can";
import { DEFAULT_PAGE_SIZE, formatDateTime, nextSearch, pageOf, PAGE_SIZES } from "../common/lists";
import {
  PROJECTS_PATH,
  projectLabel,
  TRADE_DOCUMENTS_PATH,
  tradeTypeLabel,
  useTradeDocumentList,
} from "./projects";
import { RestoreButton } from "./TradeDocumentActions";

/**
 * S-96 삭제된 문서. 지운 거래 문서를 최근에 지운 것부터 보여 주고 DOCUMENT_MANAGE는 되살린다(진행 중인
 * 프로젝트의 문서만). 대차 문서는 대차 묶음에서 더한다. 문서번호 검색·페이지는 주소에 담는다. S-32 목록과
 * 메뉴에서 들어온다(B9).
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
  const columns = 7 + (canRestore ? 1 : 0);
  const [keyword, setKeyword] = useState(documentNo ?? "");

  function submit(event: FormEvent) {
    event.preventDefault();
    setSearch(nextSearch(search, { documentNo: keyword.trim() || undefined }));
  }

  return (
    <Box>
      <Typography variant="h5" component="h1" sx={{ mb: 2 }}>
        삭제된 문서
      </Typography>
      <Stack
        direction="row"
        spacing={2}
        sx={{ mb: 2, alignItems: "center" }}
        component="form"
        role="search"
        onSubmit={submit}
      >
        <TextField
          size="small"
          label="문서번호"
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
        />
        <Button type="submit" variant="outlined">
          검색
        </Button>
      </Stack>
      {list.isError && <Alert severity="error">{errorMessage(list.error)}</Alert>}
      {list.isFetching && <LinearProgress />}
      <TableContainer>
        <Table size="small" aria-label="삭제된 거래 문서" sx={{ whiteSpace: "nowrap" }}>
          <TableHead>
            <TableRow>
              <TableCell>지운 시각</TableCell>
              <TableCell>지운 사람</TableCell>
              <TableCell>구분</TableCell>
              <TableCell>문서번호</TableCell>
              <TableCell>거래처</TableCell>
              <TableCell>프로젝트</TableCell>
              <TableCell>문서일</TableCell>
              {canRestore && <TableCell />}
            </TableRow>
          </TableHead>
          <TableBody>
            {list.data?.items?.map((doc) => {
              const title = `${tradeTypeLabel(doc.tradeType)} ${doc.documentNo || "(번호 없음)"}`;
              return (
                <TableRow key={doc.id} hover>
                  <TableCell>{formatDateTime(doc.deletedAt)}</TableCell>
                  <TableCell>{doc.deletedBy?.name ?? ""}</TableCell>
                  <TableCell>{tradeTypeLabel(doc.tradeType)}</TableCell>
                  <TableCell>
                    <Link to={`${TRADE_DOCUMENTS_PATH}/${doc.id}`}>
                      {doc.documentNo || "(번호 없음)"}
                    </Link>
                  </TableCell>
                  <TableCell>{doc.partner?.partnerName ?? ""}</TableCell>
                  <TableCell>
                    <Link to={`${PROJECTS_PATH}/${doc.project?.id}`}>
                      {projectLabel(doc.project)}
                    </Link>
                  </TableCell>
                  <TableCell>{doc.documentDate}</TableCell>
                  {canRestore && (
                    <TableCell>
                      <RestoreButton id={doc.id!} version={doc.version!} title={title} />
                    </TableCell>
                  )}
                </TableRow>
              );
            })}
            {list.data?.items?.length === 0 && (
              <TableRow>
                <TableCell colSpan={columns}>삭제된 거래 문서가 없습니다.</TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </TableContainer>
      <TablePagination
        component="div"
        count={list.data?.totalCount ?? 0}
        page={page - 1}
        rowsPerPage={size ?? DEFAULT_PAGE_SIZE}
        rowsPerPageOptions={PAGE_SIZES}
        labelRowsPerPage="한 페이지"
        onPageChange={(_, p) => setSearch(nextSearch(search, { page: String(p + 1) }, true))}
        onRowsPerPageChange={(e) => setSearch(nextSearch(search, { size: e.target.value }))}
      />
    </Box>
  );
}
