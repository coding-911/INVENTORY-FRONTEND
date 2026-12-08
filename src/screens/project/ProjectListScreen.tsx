import { PROJECT_HUB } from "../common/menu";
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Chip,
  FormControl,
  FormControlLabel,
  InputLabel,
  ListItemText,
  MenuItem,
  Select,
  Switch,
  TableCell,
  TableRow,
  TextField,
} from "@mui/material";
import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { Can } from "../../auth/can";
import {
  DEFAULT_PAGE_SIZE,
  formatDateTime,
  nextSearch,
  hasFilters,
  clearedSearch,
} from "../common/lists";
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
  projectStatusTone,
} from "./projects";
import { HubTabs, PageHeader } from "../common/PageHeader";
import { FilterBar, ListTable } from "../common/ListTable";
import { StatusChip } from "../common/DetailList";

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

  function submitKeyword() {
    update({ keyword: keyword.trim() || undefined });
  }

  function sortBy(field: ProjectSortField) {
    const dir = sortField === field && sortDir !== "desc" ? "desc" : "asc";
    update({ sort: `${field},${dir}` });
  }

  return (
    <Box>
      <PageHeader
        title="프로젝트"
        actions={
          <Can need="DOCUMENT_MANAGE">
            <Button variant="contained" onClick={() => setCreateOpen(true)}>
              프로젝트 만들기
            </Button>
          </Can>
        }
      />
      <HubTabs hub={PROJECT_HUB} />

      {query.customerId && (
        <Alert
          severity="info"
          sx={{ mb: 2 }}
          action={
            <Button color="inherit" onClick={() => update({ customerId: undefined })}>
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
            <Button color="inherit" onClick={() => update({ partnerId: undefined })}>
              조건 빼기
            </Button>
          }
        >
          한 거래처와 연결된 프로젝트(고객사이거나 거래 문서의 거래처)만 보고 있습니다.
        </Alert>
      )}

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
          label="프로젝트명·코드"
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
        />
        <FormControl sx={{ minWidth: 160 }}>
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
        <FormControl sx={{ minWidth: 160 }}>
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
      </FilterBar>

      <ListTable
        label="프로젝트 목록"
        columns={COLUMNS}
        query={list}
        rowCount={list.data?.items?.length ?? 0}
        empty="조건에 맞는 프로젝트가 없습니다."
        sort={{
          field: sortField,
          dir: sortDir === "desc" ? "desc" : "asc",
          onSort: (f) => sortBy(f as ProjectSortField),
        }}
        pagination={{
          count: list.data?.totalCount ?? 0,
          page: query.page ?? 1,
          size: query.size ?? DEFAULT_PAGE_SIZE,
          onChange: (changes) => update(changes, !!changes.page),
        }}
      >
        {list.data?.items?.map((project) => (
          <TableRow key={project.id} hover>
            <TableCell>{project.projectCode}</TableCell>
            <TableCell>
              <Link to={`${PROJECTS_PATH}/${project.id}`}>{project.projectName}</Link>
              {project.isStock && <Chip label="스탁" sx={{ ml: 1 }} />}
            </TableCell>
            <TableCell>{project.customer?.partnerName ?? ""}</TableCell>
            <TableCell>
              <StatusChip
                label={projectStatusLabel(project.status)}
                tone={projectStatusTone(project.status)}
              />
            </TableCell>
            <TableCell>{formatDateTime(project.createdAt)}</TableCell>
          </TableRow>
        ))}
      </ListTable>
      <ProjectCreateDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={(id) => void navigate(`${PROJECTS_PATH}/${id}`)}
      />
    </Box>
  );
}
