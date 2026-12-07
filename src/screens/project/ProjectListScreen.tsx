import {
  Alert,
  Box,
  Button,
  Checkbox,
  Chip,
  FormControl,
  FormControlLabel,
  InputLabel,
  LinearProgress,
  ListItemText,
  MenuItem,
  Select,
  Stack,
  Switch,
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
import { Can } from "../../auth/can";
import { DEFAULT_PAGE_SIZE, formatDateTime, nextSearch, PAGE_SIZES } from "../common/lists";
import { ProjectCreateDialog } from "./ProjectCreateDialog";
import {
  PROJECT_STATUSES,
  projectStatusLabel,
  PROJECTS_PATH,
  toProjectQuery,
  TRADE_TYPES,
  useProjectList,
  type ProjectSortField,
  type ProjectStatus,
} from "./projects";

const COLUMNS: { label: string; sort?: ProjectSortField }[] = [
  { label: "코드", sort: "projectCode" },
  { label: "프로젝트명", sort: "projectName" },
  { label: "고객사" },
  { label: "상태" },
  { label: "만든 때", sort: "createdAt" },
];

/** S-30 프로젝트 목록. 검색 조건·페이지·정렬은 주소에 담는다 (컨벤션 2절). 삭제된 프로젝트는 나오지 않는다. */
export function ProjectListScreen() {
  const navigate = useNavigate();
  const [search, setSearch] = useSearchParams();
  const query = toProjectQuery(search);
  const list = useProjectList(query);
  const [keyword, setKeyword] = useState(query.keyword ?? "");
  const [createOpen, setCreateOpen] = useState(false);
  const selectedStatuses = query.status ?? [];
  const [sortField, sortDir] = (query.sort?.[0] ?? "createdAt,desc").split(",");

  function update(changes: Record<string, string | string[] | undefined>, keepPage = false) {
    setSearch(nextSearch(search, changes, keepPage));
  }

  function submitKeyword(event: FormEvent) {
    event.preventDefault();
    update({ keyword: keyword.trim() || undefined });
  }

  function sortBy(field: ProjectSortField) {
    const dir = sortField === field && sortDir !== "desc" ? "desc" : "asc";
    update({ sort: `${field},${dir}` });
  }

  return (
    <Box>
      <Stack direction="row" sx={{ mb: 2, alignItems: "center" }}>
        <Typography variant="h5" component="h1" sx={{ flexGrow: 1 }}>
          프로젝트
        </Typography>
        <Can need="DOCUMENT_MANAGE">
          <Button variant="contained" onClick={() => setCreateOpen(true)}>
            프로젝트 만들기
          </Button>
        </Can>
      </Stack>

      {query.customerId && (
        <Alert
          severity="info"
          sx={{ mb: 2 }}
          action={
            <Button color="inherit" size="small" onClick={() => update({ customerId: undefined })}>
              조건 빼기
            </Button>
          }
        >
          한 고객사의 프로젝트만 보고 있습니다.
        </Alert>
      )}
      {query.partnerId && (
        <Alert
          severity="info"
          sx={{ mb: 2 }}
          action={
            <Button color="inherit" size="small" onClick={() => update({ partnerId: undefined })}>
              조건 빼기
            </Button>
          }
        >
          한 거래처와 연결된 프로젝트(고객사이거나 거래 문서의 거래처)만 보고 있습니다.
        </Alert>
      )}

      <Stack
        direction="row"
        spacing={2}
        sx={{ mb: 2, flexWrap: "wrap", alignItems: "center" }}
        component="form"
        role="search"
        onSubmit={submitKeyword}
      >
        <TextField
          label="프로젝트명·코드"
          size="small"
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
        />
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
              (values as ProjectStatus[]).map((v) => projectStatusLabel(v)).join(", ")
            }
          >
            {PROJECT_STATUSES.map((s) => (
              <MenuItem key={s.value} value={s.value}>
                <Checkbox size="small" checked={selectedStatuses.includes(s.value)} />
                <ListItemText primary={s.label} />
              </MenuItem>
            ))}
          </Select>
        </FormControl>
        <FormControl size="small" sx={{ minWidth: 160 }}>
          <InputLabel id="type-filter">문서 구분</InputLabel>
          <Select
            labelId="type-filter"
            label="문서 구분"
            value={query.tradeType ?? ""}
            onChange={(e) => update({ tradeType: e.target.value || undefined })}
          >
            <MenuItem value="">전체</MenuItem>
            {TRADE_TYPES.map((t) => (
              <MenuItem key={t.value} value={t.value}>
                {t.label} 있음
              </MenuItem>
            ))}
          </Select>
        </FormControl>
        <FormControlLabel
          control={
            <Switch
              checked={query.includeStock !== false}
              onChange={(e) => update({ includeStock: e.target.checked ? undefined : "false" })}
            />
          }
          label="스탁 프로젝트 보기"
        />
        <Button type="submit" variant="outlined">
          검색
        </Button>
      </Stack>

      {list.isError && <Alert severity="error">{errorMessage(list.error)}</Alert>}
      {list.isFetching && <LinearProgress />}

      <TableContainer>
        <Table size="small" aria-label="프로젝트 목록" sx={{ whiteSpace: "nowrap" }}>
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
            {list.data?.items?.map((project) => (
              <TableRow key={project.id} hover>
                <TableCell>{project.projectCode}</TableCell>
                <TableCell>
                  <Link to={`${PROJECTS_PATH}/${project.id}`}>{project.projectName}</Link>
                  {project.isStock && <Chip size="small" label="스탁" sx={{ ml: 1 }} />}
                </TableCell>
                <TableCell>{project.customer?.partnerName ?? ""}</TableCell>
                <TableCell>
                  <Chip
                    size="small"
                    label={projectStatusLabel(project.status)}
                    color={project.status === "ACTIVE" ? "primary" : "default"}
                  />
                </TableCell>
                <TableCell>{formatDateTime(project.createdAt)}</TableCell>
              </TableRow>
            ))}
            {list.data?.items?.length === 0 && (
              <TableRow>
                <TableCell colSpan={COLUMNS.length}>조건에 맞는 프로젝트가 없습니다.</TableCell>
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
      <ProjectCreateDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={(id) => void navigate(`${PROJECTS_PATH}/${id}`)}
      />
    </Box>
  );
}
