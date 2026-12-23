import {
  Box,
  Button,
  Checkbox,
  FormControl,
  FormControlLabel,
  InputLabel,
  ListItemText,
  MenuItem,
  Select,
  Switch,
  TableCell,
  TextField,
} from "@mui/material";
import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { Can } from "../../auth/can";
import { GLOSSARY } from "../common/glossary";
import {
  DEFAULT_PAGE_SIZE,
  formatDateTime,
  nextSearch,
  hasFilters,
  clearedSearch,
  useListSort,
  useSearchText,
  type ListColumn,
} from "../common/lists";
import { MoreFilters } from "../common/MoreFilters";
import { PartnerPicker } from "../partner/PartnerPicker";
import { usePartner } from "../partner/partners";
import { ProjectCreateDialog } from "./ProjectCreateDialog";
import {
  PROJECT_STATUS_HELP,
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
import { PageHeader } from "../common/PageHeader";
import { FilterBar, ListRow, ListTable, LongCell } from "../common/ListTable";
import { StatusChip } from "../common/DetailList";

const COLUMNS: (ListColumn & { sort?: ProjectSortField })[] = [
  { label: "코드", sort: "projectCode", kind: "code" },
  { label: "프로젝트명", sort: "projectName" },
  { label: "상태" },
  { label: "고객사" },
  { label: "만든 때", sort: "createdAt", kind: "date" },
];

/** S-30 프로젝트 목록. 검색 조건·페이지·정렬은 주소에 담는다 (컨벤션 2절). 삭제된 프로젝트는 나오지 않는다. */
export function ProjectListScreen() {
  const navigate = useNavigate();
  const [search, setSearch] = useSearchParams();
  const query = toProjectQuery(search);
  const list = useProjectList(query);
  const keyword = useSearchText("keyword");
  // 주소의 id로 고르기 칸에 보일 이름을 가져온다.
  const customer = usePartner(query.customerId ?? "", !!query.customerId);
  const partner = usePartner(query.partnerId ?? "", !!query.partnerId);
  const [createOpen, setCreateOpen] = useState(false);
  const selectedStatuses = query.status ?? [];
  const sort = useListSort(COLUMNS, "createdAt,desc", keyword.changes);

  function update(changes: Record<string, string | string[] | undefined>, keepPage = false) {
    setSearch(
      nextSearch(search, keepPage ? changes : { ...keyword.changes, ...changes }, keepPage),
    );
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

      <FilterBar
        onSubmit={() => update({})}
        onClear={hasFilters(search) ? () => setSearch(clearedSearch(search)) : undefined}
      >
        <TextField
          label="프로젝트명·코드"
          value={keyword.text}
          onChange={(e) => keyword.setText(e.target.value)}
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
        <PartnerPicker
          label="고객사"
          preferRole="CUSTOMER"
          value={query.customerId ? (customer.data ?? { id: query.customerId }) : null}
          onChange={(p) => update({ customerId: p?.id })}
        />
        <FormControlLabel
          control={
            <Switch
              checked={query.includeStock !== false}
              onChange={(e) => update({ includeStock: e.target.checked ? undefined : "false" })}
            />
          }
          label="스탁 프로젝트 보기"
        />
        <MoreFilters count={[query.partnerId, query.tradeType].filter(Boolean).length}>
          {/* 고객사이거나 거래 문서의 거래처인 프로젝트 */}
          <PartnerPicker
            label="연결된 거래처"
            value={query.partnerId ? (partner.data ?? { id: query.partnerId }) : null}
            onChange={(p) => update({ partnerId: p?.id })}
          />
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
        </MoreFilters>
      </FilterBar>

      <ListTable
        label="프로젝트 목록"
        columns={COLUMNS}
        query={list}
        rowCount={list.data?.items?.length ?? 0}
        empty="조건에 맞는 프로젝트가 없습니다."
        sort={sort}
        pagination={{
          count: list.data?.totalCount ?? 0,
          page: query.page ?? 1,
          size: query.size ?? DEFAULT_PAGE_SIZE,
          onChange: (changes) => update(changes, !!changes.page),
        }}
      >
        {list.data?.items?.map((project) => (
          <ListRow key={project.id} to={`${PROJECTS_PATH}/${project.id}`}>
            <TableCell>{project.projectCode}</TableCell>
            <LongCell text={project.projectName}>
              <Link to={`${PROJECTS_PATH}/${project.id}`}>{project.projectName}</Link>
              {project.isStock && (
                <Box component="span" sx={{ ml: 1 }}>
                  <StatusChip label="스탁" tone="neutral" description={GLOSSARY.stockProject} />
                </Box>
              )}
            </LongCell>
            <TableCell>
              <StatusChip
                label={projectStatusLabel(project.status)}
                tone={projectStatusTone(project.status)}
                description={project.status ? PROJECT_STATUS_HELP[project.status] : undefined}
              />
            </TableCell>
            <TableCell>{project.customer?.partnerName ?? ""}</TableCell>
            <TableCell>{formatDateTime(project.createdAt)}</TableCell>
          </ListRow>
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
