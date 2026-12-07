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
import { DEFAULT_PAGE_SIZE, nextSearch, PAGE_SIZES } from "../common/lists";
import {
  DELETED_DOCUMENTS_PATH,
  DOCUMENT_STATUSES,
  documentStatusLabel,
  PROJECTS_PATH,
  projectLabel,
  toDocumentQuery,
  TRADE_DOCUMENT_NEW_PATH,
  TRADE_DOCUMENTS_PATH,
  TRADE_TYPES,
  tradeTypeLabel,
  useTradeDocumentList,
  type DocumentSortField,
  type TradeDocumentStatus,
} from "./projects";

const COLUMNS: { label: string; sort?: DocumentSortField }[] = [
  { label: "문서일", sort: "documentDate" },
  { label: "구분" },
  { label: "문서번호", sort: "documentNo" },
  { label: "거래처" },
  { label: "프로젝트" },
  { label: "상태" },
];

/**
 * S-32 거래 문서 목록. 검색 조건·페이지·정렬은 주소에 담는다 (컨벤션 2절). 삭제된 문서는 나오지 않는다.
 * 프로젝트·거래처 조건은 프로젝트 상세·거래처 상세에서 넘어올 때 주소에 담겨 온다. 금액 열은 cost 묶음에서 더한다.
 */
export function TradeDocumentListScreen() {
  const [search, setSearch] = useSearchParams();
  const query = toDocumentQuery(search);
  const list = useTradeDocumentList(query);
  const [documentNo, setDocumentNo] = useState(query.documentNo ?? "");
  const selectedStatuses = query.status ?? [];
  const [sortField, sortDir] = (query.sort?.[0] ?? "documentDate,desc").split(",");

  function update(changes: Record<string, string | string[] | undefined>, keepPage = false) {
    setSearch(nextSearch(search, changes, keepPage));
  }

  function submitKeyword(event: FormEvent) {
    event.preventDefault();
    update({ documentNo: documentNo.trim() || undefined });
  }

  function sortBy(field: DocumentSortField) {
    const dir = sortField === field && sortDir !== "desc" ? "desc" : "asc";
    update({ sort: `${field},${dir}` });
  }

  return (
    <Box>
      <Stack direction="row" sx={{ mb: 2, alignItems: "center" }}>
        <Typography variant="h5" component="h1" sx={{ flexGrow: 1 }}>
          거래 문서
        </Typography>
        <Button component={Link} to={DELETED_DOCUMENTS_PATH} sx={{ mr: 1 }}>
          삭제된 문서
        </Button>
        <Can need="DOCUMENT_MANAGE">
          <Button variant="contained" component={Link} to={TRADE_DOCUMENT_NEW_PATH}>
            거래 문서 등록
          </Button>
        </Can>
      </Stack>

      {(query.projectId || query.partnerId) && (
        <Alert
          severity="info"
          sx={{ mb: 2 }}
          action={
            <Button
              color="inherit"
              size="small"
              onClick={() => update({ projectId: undefined, partnerId: undefined })}
            >
              조건 빼기
            </Button>
          }
        >
          {query.projectId ? "한 프로젝트" : "한 거래처"}의 문서만 보고 있습니다.
        </Alert>
      )}

      <Stack
        direction="row"
        spacing={2}
        sx={{ mb: 2, flexWrap: "wrap", alignItems: "center", rowGap: 2 }}
        component="form"
        role="search"
        onSubmit={submitKeyword}
      >
        <TextField
          label="문서번호"
          size="small"
          value={documentNo}
          onChange={(e) => setDocumentNo(e.target.value)}
        />
        <FormControl size="small" sx={{ minWidth: 130 }}>
          <InputLabel id="type-filter">구분</InputLabel>
          <Select
            labelId="type-filter"
            label="구분"
            value={query.tradeType ?? ""}
            onChange={(e) => update({ tradeType: e.target.value || undefined })}
          >
            <MenuItem value="">전체</MenuItem>
            {TRADE_TYPES.map((t) => (
              <MenuItem key={t.value} value={t.value}>
                {t.label}
              </MenuItem>
            ))}
          </Select>
        </FormControl>
        <FormControl size="small" sx={{ minWidth: 160 }}>
          <InputLabel id="status-filter">상태</InputLabel>
          <Select<string[]>
            multiple
            labelId="status-filter"
            label="상태"
            value={selectedStatuses}
            onChange={(e) => {
              const value = e.target.value;
              update({ status: typeof value === "string" ? value.split(",") : value });
            }}
            renderValue={(values) =>
              (values as TradeDocumentStatus[]).map((v) => documentStatusLabel(v)).join(", ")
            }
          >
            {DOCUMENT_STATUSES.map((s) => (
              <MenuItem key={s.value} value={s.value}>
                <Checkbox size="small" checked={selectedStatuses.includes(s.value)} />
                <ListItemText primary={s.label} />
              </MenuItem>
            ))}
          </Select>
        </FormControl>
        <FormControl size="small" sx={{ minWidth: 140 }}>
          <InputLabel id="remaining-filter">잔량</InputLabel>
          <Select
            labelId="remaining-filter"
            label="잔량"
            value={query.hasRemaining === undefined ? "" : String(query.hasRemaining)}
            onChange={(e) => update({ hasRemaining: e.target.value || undefined })}
          >
            <MenuItem value="">전체</MenuItem>
            <MenuItem value="true">잔량 있음</MenuItem>
            <MenuItem value="false">잔량 없음</MenuItem>
          </Select>
        </FormControl>
        <TextField
          type="date"
          size="small"
          label="문서일 부터"
          value={query.documentDateFrom ?? ""}
          onChange={(e) => update({ documentDateFrom: e.target.value || undefined })}
          slotProps={{ inputLabel: { shrink: true } }}
        />
        <TextField
          type="date"
          size="small"
          label="문서일 까지"
          value={query.documentDateTo ?? ""}
          onChange={(e) => update({ documentDateTo: e.target.value || undefined })}
          slotProps={{ inputLabel: { shrink: true } }}
        />
        <Button type="submit" variant="outlined">
          검색
        </Button>
      </Stack>

      {list.isError && <Alert severity="error">{errorMessage(list.error)}</Alert>}
      {list.isFetching && <LinearProgress />}

      <TableContainer>
        <Table size="small" aria-label="거래 문서 목록" sx={{ whiteSpace: "nowrap" }}>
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
            {list.data?.items?.map((doc) => (
              <TableRow key={doc.id} hover>
                <TableCell>{doc.documentDate}</TableCell>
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
                <TableCell>
                  <Chip
                    size="small"
                    label={documentStatusLabel(doc.status)}
                    color={doc.status === "CONFIRMED" ? "primary" : "default"}
                  />
                </TableCell>
              </TableRow>
            ))}
            {list.data?.items?.length === 0 && (
              <TableRow>
                <TableCell colSpan={COLUMNS.length}>조건에 맞는 거래 문서가 없습니다.</TableCell>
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
