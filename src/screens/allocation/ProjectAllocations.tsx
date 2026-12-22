import {
  Box,
  Button,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from "@mui/material";
import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { Can } from "../../auth/can";
import { StatusChip } from "../common/DetailList";
import { ExpandableRow } from "../common/ExpandableRow";
import { GLOSSARY } from "../common/glossary";
import { HiddenText } from "../common/HiddenText";
import { HintLabel } from "../common/HintLabel";
import { formatDateTime, formatQuantity, formatQuantityUnit } from "../common/lists";
import { useNotice } from "../common/notice";
import { QueryNotice } from "../common/QueryState";
import { serialLabel } from "../equipment/equipment";
import { ownerLabel } from "../inventory/inventory";
import { TRADE_DOCUMENTS_PATH } from "../project/projects";
import { MoveDialog, ReleaseDialog } from "./AllocationDialogs";
import {
  ALLOCATION_NEW_PATH,
  ALLOCATIONS_PATH,
  allocationPath,
  allocationSourceLabel,
  allocationStatusHelp,
  allocationStatusText,
  allocationStatusTone,
  targetLabel,
  tradeLineLabel,
  useAllocationList,
  type Allocation,
  type AllocationSource,
  type AllocationStatus,
} from "./allocations";

const SHOWN = 100;
/** 주소의 보기: 배정 중만(없음) | 끝난 것 포함(all). */
const VIEW_KEY = "allocations";
const ALL_STATUSES: AllocationStatus[] = ["ACTIVE", "CONSUMED", "RELEASED"];
/** 단계 순서: 발주 예정 → 검수 대기 → 보유 재고 (규칙 #88). */
const STAGES: { value: AllocationSource; label: string }[] = [
  { value: "PLANNED", label: "예정" },
  { value: "RECEIVED", label: "검수 대기" },
  { value: "STOCK", label: "보유" },
];
const stageOf = (a: Allocation) => STAGES.findIndex((s) => s.value === a.sourceType);

interface ProductGroup {
  productId: string;
  itemCode: string;
  productName: string;
  unit?: string;
  items: Allocation[];
}

/** 제품마다 묶고, 안에서는 단계 순서·만든 순서로 둔다. 제품은 받은 순서(Item Code 순)를 따른다. */
function groupByProduct(items: Allocation[]): ProductGroup[] {
  const groups = new Map<string, ProductGroup>();
  for (const a of items) {
    const id = a.product?.id ?? "";
    const group = groups.get(id) ?? {
      productId: id,
      itemCode: a.product?.itemCode ?? "",
      productName: a.product?.productName ?? "",
      unit: a.product?.unit,
      items: [],
    };
    group.items.push(a);
    groups.set(id, group);
  }
  for (const g of groups.values()) {
    g.items.sort(
      (a, b) => stageOf(a) - stageOf(b) || (a.createdAt ?? "").localeCompare(b.createdAt ?? ""),
    );
  }
  return [...groups.values()];
}

const activeOf = (items: Allocation[]) => items.filter((a) => a.status === "ACTIVE");
const remainingOf = (items: Allocation[]) =>
  items.reduce((sum, a) => sum + (a.remainingQuantity ?? 0), 0);

/**
 * S-31 프로젝트 상세의 배정 (U5-3). 제품마다 한 줄로 활성 배정의 남은 합과 단계별(보유·검수 대기·예정) 수를 보이고, 펼치면 배정
 * 하나하나를 단계 순서로 보여 해제·옮기기(STOCK_OPERATE)를 한다. 전환된 앞 단계 배정은 끝난 배정이라 활성만 보면 겹치지 않는다
 * (AL7). "끝난 것 포함"이면 소진·전환·해제된 배정도 상태 칩과 함께 보인다. 스탁 프로젝트에는 배정하지 않으므로 부르지 않는다.
 */
export function ProjectAllocations({
  project,
}: {
  project: { id?: string; projectName?: string; status?: string };
}) {
  const [search, setSearch] = useSearchParams();
  const all = search.get(VIEW_KEY) === "all";
  const statuses = all ? ALL_STATUSES : (["ACTIVE"] as AllocationStatus[]);
  const list = useAllocationList({
    projectId: project.id,
    status: statuses,
    size: SHOWN,
    sort: ["itemCode,asc"],
  });
  const items = list.data?.items ?? [];
  const more = (list.data?.totalCount ?? 0) > items.length;
  const groups = groupByProduct(items);
  const navigate = useNavigate();
  const notify = useNotice();
  const [dialog, setDialog] = useState<{
    kind?: "move" | "release";
    allocation?: Allocation;
    open: boolean;
    key: number;
  }>({ open: false, key: 0 });
  const listSearch = new URLSearchParams({ projectId: project.id ?? "" });
  for (const s of statuses) listSearch.append("status", s);
  // 펼침 단추 + Item Code·제품명·남은 수량·단계별
  const columns = 5;

  return (
    <Stack component="section" aria-label="배정" spacing={2}>
      <Stack direction="row" sx={{ alignItems: "center", gap: 1, flexWrap: "wrap" }}>
        <Typography variant="h6" component="h2" sx={{ flexGrow: 1 }}>
          <HintLabel label="배정" hint={GLOSSARY.allocation} />
        </Typography>
        <ToggleButtonGroup
          size="small"
          exclusive
          value={all ? "all" : "active"}
          aria-label="배정 보기"
          onChange={(_, value: string | null) => {
            if (!value) return;
            const next = new URLSearchParams(search);
            if (value === "all") next.set(VIEW_KEY, "all");
            else next.delete(VIEW_KEY);
            setSearch(next, { replace: true });
          }}
        >
          <ToggleButton value="active">배정 중만</ToggleButton>
          <ToggleButton value="all">끝난 것 포함</ToggleButton>
        </ToggleButtonGroup>
        <Button
          component={Link}
          to={`${ALLOCATIONS_PATH}?${listSearch}`}
          aria-label={`${project.projectName} 배정 현황`}
        >
          배정 현황
        </Button>
        <Can need="STOCK_OPERATE">
          {project.status === "ACTIVE" && (
            <Button
              component={Link}
              to={`${ALLOCATION_NEW_PATH}?projectId=${project.id}`}
              aria-label={`${project.projectName} 배정하기`}
            >
              배정하기
            </Button>
          )}
        </Can>
      </Stack>
      <QueryNotice query={list} />
      <TableContainer>
        <Table size="small" aria-label="제품별 배정" sx={{ whiteSpace: "nowrap" }}>
          <TableHead>
            <TableRow>
              <TableCell padding="checkbox">
                <HiddenText>펼치기</HiddenText>
              </TableCell>
              <TableCell>Item Code</TableCell>
              <TableCell>제품명</TableCell>
              <TableCell align="right">남은 수량</TableCell>
              <TableCell>단계별 남은 수량</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {groups.map((g) => {
              const active = activeOf(g.items);
              return (
                <ExpandableRow
                  key={g.productId}
                  label={`${g.itemCode} 배정 ${formatQuantity(g.items.length)}건`}
                  colSpan={columns}
                  cells={
                    <>
                      <TableCell>{g.itemCode}</TableCell>
                      <TableCell>{g.productName}</TableCell>
                      <TableCell align="right">
                        {formatQuantityUnit(remainingOf(active), g.unit)}
                      </TableCell>
                      <TableCell>{stageText(active) || "—"}</TableCell>
                    </>
                  }
                >
                  <AllocationRows
                    group={g}
                    showStatus={all}
                    onMove={(allocation) =>
                      setDialog((d) => ({ kind: "move", allocation, open: true, key: d.key + 1 }))
                    }
                    onRelease={(allocation) =>
                      setDialog((d) => ({
                        kind: "release",
                        allocation,
                        open: true,
                        key: d.key + 1,
                      }))
                    }
                  />
                </ExpandableRow>
              );
            })}
            {list.isSuccess && items.length === 0 && (
              <TableRow>
                <TableCell colSpan={columns}>
                  {all ? "배정이 없습니다." : "활성 배정이 없습니다."}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </TableContainer>
      {more && (
        <Typography variant="body2" color="text.secondary">
          {SHOWN}건까지 보입니다. 나머지는 배정 현황에서 봅니다.
        </Typography>
      )}
      {dialog.kind === "move" && dialog.allocation && (
        <MoveDialog
          key={dialog.key}
          open={dialog.open}
          allocation={dialog.allocation}
          onClose={() => setDialog((d) => ({ ...d, open: false }))}
          onMoved={(to) =>
            notify({
              message: `${targetLabel(to.target)}에 ${formatQuantity(to.quantity)}개를 옮겼습니다`,
              action: {
                label: "옮긴 배정 보기",
                onClick: () => void navigate(allocationPath(to.id!)),
              },
            })
          }
        />
      )}
      {dialog.kind === "release" && dialog.allocation && (
        <ReleaseDialog
          key={dialog.key}
          open={dialog.open}
          allocation={dialog.allocation}
          onClose={() => setDialog((d) => ({ ...d, open: false }))}
        />
      )}
    </Stack>
  );
}

/** "보유 3 · 검수 대기 1 · 예정 2"처럼 단계별 남은 수량(0인 단계는 뺀다). */
function stageText(active: Allocation[]): string {
  return STAGES.slice()
    .reverse()
    .map((s) => [s.label, remainingOf(active.filter((a) => a.sourceType === s.value))] as const)
    .filter(([, n]) => n > 0)
    .map(([label, n]) => `${label} ${formatQuantity(n)}`)
    .join(" · ");
}

/** 버튼 이름: "0123 보유 재고 배정 3개". */
const label = (a: Allocation) =>
  `${a.product?.itemCode ?? ""} ${allocationSourceLabel(a.sourceType)} 배정 ${formatQuantity(a.remainingQuantity)}개`;

/** 펼친 제품의 배정 하나하나. 출처를 누르면 배정 상세로 간다. 활성 배정만 해제·옮기기를 한다. */
function AllocationRows({
  group,
  showStatus,
  onMove,
  onRelease,
}: {
  group: ProductGroup;
  showStatus: boolean;
  onMove: (a: Allocation) => void;
  onRelease: (a: Allocation) => void;
}) {
  return (
    <Box sx={{ py: 1, pl: 2 }}>
      <Table size="small" aria-label={`${group.itemCode} 배정`} sx={{ whiteSpace: "nowrap" }}>
        <TableHead>
          <TableRow>
            <TableCell>출처</TableCell>
            {showStatus && <TableCell>상태</TableCell>}
            <TableCell>소유</TableCell>
            <TableCell>장비</TableCell>
            <TableCell>배정한 때</TableCell>
            <TableCell align="right">남은 수량</TableCell>
            <TableCell>
              <HiddenText>동작</HiddenText>
            </TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {group.items.map((a) => (
            <TableRow key={a.id}>
              <TableCell>
                <Link to={allocationPath(a.id!)}>{allocationSourceLabel(a.sourceType)}</Link>
                {a.sourceTradeLine?.documentId && (
                  <>
                    {" ("}
                    <Link to={`${TRADE_DOCUMENTS_PATH}/${a.sourceTradeLine.documentId}`}>
                      {tradeLineLabel(a.sourceTradeLine)}
                    </Link>
                    {")"}
                  </>
                )}
              </TableCell>
              {showStatus && (
                <TableCell>
                  <StatusChip
                    label={allocationStatusText(a)}
                    tone={allocationStatusTone(a.status)}
                    description={allocationStatusHelp(a)}
                  />
                </TableCell>
              )}
              <TableCell>{ownerLabel(a.ownerType, a.ownerPartner?.partnerName)}</TableCell>
              <TableCell>{a.equipment ? serialLabel(a.equipment.serialNo) : ""}</TableCell>
              <TableCell>{formatDateTime(a.createdAt)}</TableCell>
              <TableCell align="right">
                {formatQuantityUnit(a.remainingQuantity, a.product?.unit)}
              </TableCell>
              <TableCell>
                {a.status === "ACTIVE" && (
                  <Can need="STOCK_OPERATE">
                    <Stack direction="row" sx={{ gap: 1 }}>
                      <Button
                        size="small"
                        onClick={() => onMove(a)}
                        aria-label={`${label(a)} 옮기기`}
                      >
                        옮기기
                      </Button>
                      <Button
                        size="small"
                        color="error"
                        onClick={() => onRelease(a)}
                        aria-label={`${label(a)} 해제`}
                      >
                        해제
                      </Button>
                    </Stack>
                  </Can>
                )}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Box>
  );
}
