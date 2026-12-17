import { ADMIN_HUB } from "../common/menu";
import { Button, Stack, TableCell, Typography, Box, Alert } from "@mui/material";
import { Link, useSearchParams } from "react-router";
import { Can } from "../../auth/can";
import { INTEGRITY_PATH, runSummary, useIntegrityRun } from "../admin/integrity";
import { DEFAULT_PAGE_SIZE, formatDateTime, formatQuantity, nextSearch } from "../common/lists";
import { WorkError } from "../common/work";
import { ListRow, ListTable } from "../common/ListTable";
import { StatusChip } from "../common/DetailList";
import { closingPath, periodStatusLabel, toClosingQuery, usePeriodClosingList } from "./closing";
import { HubTabs, PageHeader } from "../common/PageHeader";

/**
 * S-82 월 마감 (재고 원장 처리 규칙 9.3). 기준일이 속한 달부터 이번 달까지 최근 달부터 페이지로 보고, 달을 고르면
 * 그 달의 이력·끝나지 않은 실사와 마감·해제(S-82-detail)를 본다. 점검 실행은 AUDIT_VIEW.
 */
export function ClosingScreen() {
  const [search, setSearch] = useSearchParams();
  const query = toClosingQuery(search);
  const list = usePeriodClosingList(query);
  const run = useIntegrityRun();
  const data = list.data;

  return (
    <Box>
      <PageHeader
        title="월 마감"
        actions={
          <Can need="AUDIT_VIEW">
            <Button variant="outlined" onClick={() => run.mutate()} disabled={run.isPending}>
              정합성 점검 지금 실행
            </Button>
          </Can>
        }
      />
      <HubTabs hub={ADMIN_HUB} />
      {data && (
        <Stack direction="row" spacing={3} sx={{ mb: 2, flexWrap: "wrap", alignItems: "center" }}>
          <Typography>기준일: {data.cutoverDate ?? "정하지 않음"}</Typography>
          <Typography>
            해결 안 된 정합성 점검 결과: {formatQuantity(data.openIntegrityCount ?? 0)}건{" "}
            <Can need="AUDIT_VIEW">
              <Link to={INTEGRITY_PATH}>결과 보기</Link>
            </Can>
          </Typography>
        </Stack>
      )}
      {run.isSuccess && (
        <Alert severity="info" sx={{ mb: 2 }}>
          {runSummary(run.data)}
        </Alert>
      )}
      {run.isError && <WorkError error={run.error} />}
      {data && !data.cutoverDate && (
        <Alert severity="info" sx={{ mb: 2 }}>
          기준일을 정한 뒤 마감할 수 있습니다.
        </Alert>
      )}
      <ListTable
        label="월 마감 목록"
        columns={[
          { label: "달" },
          { label: "상태" },
          { label: "마감한 사람" },
          { label: "스냅샷 버전", numeric: true },
          { label: "끝나지 않은 실사", numeric: true },
          { label: "차례" },
        ]}
        query={list}
        rowCount={data?.items?.length ?? 0}
        empty="마감할 달이 없습니다."
        pagination={{
          count: data?.totalCount ?? 0,
          page: query.page ?? 1,
          size: query.size ?? DEFAULT_PAGE_SIZE,
          onChange: (changes) => setSearch(nextSearch(search, changes, !!changes.page)),
        }}
      >
        {data?.items?.map((p) => (
          <ListRow key={p.period} to={closingPath(p.period!)}>
            <TableCell>
              <Link to={closingPath(p.period!)}>{p.period}</Link>
            </TableCell>
            <TableCell>
              <StatusChip
                label={periodStatusLabel(p.status)}
                tone={p.status === "CLOSED" ? "positive" : "neutral"}
              />
            </TableCell>
            <TableCell>
              {p.closedBy ? `${p.closedBy.name} (${formatDateTime(p.closedAt)})` : ""}
            </TableCell>
            <TableCell align="right">{p.snapshotVersion || ""}</TableCell>
            <TableCell align="right">
              {p.unfinishedStockCounts ? formatQuantity(p.unfinishedStockCounts) : ""}
            </TableCell>
            <TableCell>{p.closable ? "마감할 차례" : p.reopenable ? "해제할 차례" : ""}</TableCell>
          </ListRow>
        ))}
      </ListTable>
    </Box>
  );
}
