import {
  Alert,
  Box,
  Button,
  Collapse,
  Stack,
  ToggleButton,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  ToggleButtonGroup,
  TextField,
  Typography,
} from "@mui/material";
import { Fragment, useState } from "react";
import { Link, useParams } from "react-router";
import { Can, useCan } from "../../auth/can";
import { REVIEWS_PATH } from "../admin/reviews";
import { DetailItem, DetailList, StatusChip } from "../common/DetailList";
import { formatDateTime } from "../common/lists";
import { PageHeader } from "../common/PageHeader";
import { QueryState } from "../common/QueryState";
import { today, WorkError } from "../common/work";
import { EQUIPMENT_PATH } from "../equipment/equipment";
import {
  AddLineDialog,
  CancelDialog,
  changedDrafts,
  draftInputs,
  type Drafts,
  LineDialog,
  StartDialog,
  SubmitDialog,
  SubmittedNotice,
  useConflictReload,
  useEnterLines,
} from "./StockCountDialogs";
import { conditionLabel, ownerLabel, signed, TRANSACTIONS_PATH } from "./inventory";
import {
  hasDifference,
  lineName,
  scopeLabel,
  sentLineLabel,
  serialDifferences,
  serialResultLabel,
  STOCK_COUNTS_PATH,
  stockCountStatusLabel,
  stockCountStatusTone,
  useStockCount,
  type StockCount,
  type StockCountLine,
} from "./stockCounts";

type Action = "start" | "submit" | "cancel" | "add";
type LineView = "all" | "uncounted" | "different";

/** 대화상자 상태. 대상과 열림을 따로 두어 닫히는 동안 내용이 비지 않게 한다. key를 바꿔 열 때마다 새로 만든다. */
interface DialogState<T> {
  target: T | null;
  open: boolean;
  key: number;
}

/**
 * S-81 실사 상세 (기능별 가이드 J1, 재고 원장 처리 규칙 12절). 준비 → 시작(기준일 당일, 범위 잠금) → 수량·시리얼 입력 →
 * 제출 → (차이가 있으면) 승인 대기 → 끝남. 시리얼 제품은 장부와 대조한 결과를 보여 준다. 동작은 STOCK_OPERATE.
 */
export function StockCountDetailScreen() {
  const { id = "" } = useParams();
  const count = useStockCount(id);
  const canOperate = useCan("STOCK_OPERATE");
  const [action, setAction] = useState<DialogState<Action>>({ target: null, open: false, key: 0 });
  const [line, setLine] = useState<DialogState<StockCountLine>>({
    target: null,
    open: false,
    key: 0,
  });
  const [submitted, setSubmitted] = useState<{ reviewRequestId?: string } | null>(null);
  // 표에서 넣고 아직 저장하지 않은 수량. 제출 대화상자도 본다. 다른 실사로 옮기면(같은 화면에서 id만
  // 바뀜) 버린다.
  const [draftState, setDraftState] = useState<{ countId: string; values: Drafts }>({
    countId: id,
    values: {},
  });
  const drafts = draftState.countId === id ? draftState.values : {};
  const setDrafts = (update: (drafts: Drafts) => Drafts) =>
    setDraftState((s) => ({ countId: id, values: update(s.countId === id ? s.values : {}) }));

  return (
    <QueryState
      query={count}
      notFound="없는 실사입니다."
      back={{ to: STOCK_COUNTS_PATH, label: "실사 목록" }}
    >
      {(c) => {
        const status = c.status;
        const editable = canOperate && status === "IN_PROGRESS";
        const startable = c.baseDate === today();
        const openAction = (target: Action) =>
          setAction((a) => ({ target, open: true, key: a.key + 1 }));
        const closeAction = () => setAction((a) => ({ ...a, open: false }));
        return (
          <Box>
            <PageHeader
              back={{ to: STOCK_COUNTS_PATH, label: "실사 목록" }}
              title={`실사 ${c.countNo ?? ""}`}
              status={
                <StatusChip
                  label={stockCountStatusLabel(status)}
                  tone={stockCountStatusTone(status)}
                />
              }
              actions={
                <Can need="STOCK_OPERATE">
                  {status === "PREPARED" && (
                    <Button
                      variant="contained"
                      disabled={!startable}
                      onClick={() => openAction("start")}
                    >
                      실사 시작
                    </Button>
                  )}
                  {status === "IN_PROGRESS" && (
                    <>
                      <Button variant="contained" onClick={() => openAction("submit")}>
                        제출
                      </Button>
                      <Button variant="outlined" onClick={() => openAction("add")}>
                        품목 추가
                      </Button>
                    </>
                  )}
                  {(status === "PREPARED" || status === "IN_PROGRESS" || status === "REVIEW") && (
                    <Button variant="outlined" color="error" onClick={() => openAction("cancel")}>
                      실사 취소
                    </Button>
                  )}
                </Can>
              }
            />

            {submitted && <SubmittedNotice reviewRequestId={submitted.reviewRequestId} />}
            {status === "PREPARED" && !startable && (
              <Alert severity="info" sx={{ mb: 2 }}>
                기준일({c.baseDate}) 당일에 시작할 수 있습니다.
              </Alert>
            )}
            {status === "REVIEW" && (
              <Alert severity="info" sx={{ mb: 2 }}>
                차이 승인을 기다리고 있습니다. 반려되면 진행 중으로 돌아가 다시 셉니다.{" "}
                <Link to={`${REVIEWS_PATH}?requestType=COUNT_DIFFERENCE`}>승인·확인 대기함</Link>
              </Alert>
            )}

            <Summary count={c} />
            {c.lines && c.lines.length > 0 ? (
              <Lines
                count={c}
                drafts={drafts}
                onDrafts={setDrafts}
                editable={editable}
                onOpen={(target) => setLine((l) => ({ target, open: true, key: l.key + 1 }))}
              />
            ) : (
              status !== "PREPARED" && (
                <Typography sx={{ mt: 2 }}>
                  범위 안에 장부 재고가 없습니다.{editable && " 실물이 있으면 품목을 더해 주세요."}
                </Typography>
              )
            )}

            {action.target === "start" && (
              <StartDialog key={action.key} count={c} open={action.open} onClose={closeAction} />
            )}
            {action.target === "submit" && (
              <SubmitDialog
                key={action.key}
                count={c}
                open={action.open}
                drafts={drafts}
                // 보낸 값 그대로인 초안만 버린다. 닫고 표에 더 넣은 값은 남긴다.
                onDraftsSaved={(sent) =>
                  setDraftState((s) => ({
                    ...s,
                    values: Object.fromEntries(
                      Object.entries(s.values).filter(([k, v]) => sent.get(k) !== v),
                    ),
                  }))
                }
                onClose={closeAction}
                onDone={(reviewRequestId) => setSubmitted({ reviewRequestId })}
              />
            )}
            {action.target === "cancel" && (
              <CancelDialog key={action.key} count={c} open={action.open} onClose={closeAction} />
            )}
            {action.target === "add" && (
              <AddLineDialog key={action.key} count={c} open={action.open} onClose={closeAction} />
            )}
            {line.target && (
              <LineDialog
                key={line.key}
                count={c}
                line={line.target}
                draft={drafts[line.target.id ?? ""]}
                open={line.open}
                // 저장이 끝날 때 다른 실사로 옮겼을 수 있어 실사는 그대로 두고 그 품목 초안만 지운다.
                // 연 때의 초안 그대로일 때만 지운다. 닫고 표에서 다시 고친 값은 남긴다.
                onSaved={(lineIds, openedDraft) =>
                  setDraftState((s) => ({
                    ...s,
                    values: Object.fromEntries(
                      Object.entries(s.values).filter(
                        ([k, v]) => !(lineIds.includes(k) && v === openedDraft),
                      ),
                    ),
                  }))
                }
                onClose={() => setLine((l) => ({ ...l, open: false }))}
              />
            )}
          </Box>
        );
      }}
    </QueryState>
  );
}

function Summary({ count: c }: { count: StockCount }) {
  return (
    <DetailList label="실사 정보">
      <DetailItem label="기준일">{c.baseDate}</DetailItem>
      <DetailItem label="담당자">{c.assignee?.name}</DetailItem>
      <DetailItem label="범위">
        {(c.scopes ?? []).map((s) => (
          <Box component="span" key={scopeLabel(s)} sx={{ display: "block" }}>
            {scopeLabel(s)}
          </Box>
        ))}
      </DetailItem>
      <DetailItem label="시작">{c.startedAt && formatDateTime(c.startedAt)}</DetailItem>
      {c.status === "APPROVED" && (
        <DetailItem label="끝난 때">
          {`${formatDateTime(c.approvedAt)} ${c.approvedBy ? `(승인 ${c.approvedBy.name})` : "(차이 없음)"}`}
        </DetailItem>
      )}
      {c.adjustmentTransactionId && (
        <DetailItem label="실사 조정">
          <Link to={`${TRANSACTIONS_PATH}/${c.adjustmentTransactionId}`}>처리 보기</Link>
        </DetailItem>
      )}
      <DetailItem label="준비">{`${c.createdBy?.name ?? ""} ${formatDateTime(c.createdAt)}`}</DetailItem>
      <DetailItem label="메모" wide>
        {c.note}
      </DetailItem>
    </DetailList>
  );
}

/**
 * 실사 품목 표. 진행 중이면 시리얼이 아닌 품목은 표에서 바로 수량을 넣고 한 번에 저장하고, 시리얼 품목·메모·다시
 * 셈은 "입력"으로 연다. 시리얼 품목은 펼쳐서 대조 결과를 본다.
 */
function Lines({
  count,
  drafts,
  onDrafts: setDrafts,
  editable,
  onOpen,
}: {
  count: StockCount;
  drafts: Drafts;
  onDrafts: (update: (drafts: Drafts) => Drafts) => void;
  editable: boolean;
  onOpen: (line: StockCountLine) => void;
}) {
  const lines = count.lines ?? [];
  const [view, setView] = useState<LineView>("all");
  const [expanded, setExpanded] = useState<string | null>(null);
  const enter = useEnterLines(count);
  const { conflict, reload } = useConflictReload(count, enter);
  // 저장을 막은 품목. 고치면 알림에서 빠지고, 다음 저장 때 새로 정한다.
  const [blocked, setBlocked] = useState<string[]>([]);
  const uncounted = lines.filter((l) => l.countedQuantity == null).length;
  const different = lines.filter(hasDifference).length;
  const shown = lines.filter((l) =>
    view === "uncounted"
      ? l.countedQuantity == null
      : view === "different"
        ? hasDifference(l)
        : true,
  );
  const changed = changedDrafts(lines, drafts);
  const changedIds = new Set(changed.map(([id]) => id));
  const invalidIds = new Set(changed.filter(([, v]) => !/^\d+$/.test(v)).map(([id]) => id));
  const sent = changed.map(([id]) => lines.find((l) => l.id === id));
  const blockedNames = lines
    .filter((l) => blocked.includes(l.id!) && invalidIds.has(l.id!))
    .map(lineName);

  function save() {
    const payload = draftInputs(lines, drafts);
    if (!payload) {
      // 숫자가 아닌 칸이 지금 보기에 숨어 있을 수 있어 전체로 바꿔 보여 준다.
      setBlocked([...invalidIds]);
      setView("all");
      return;
    }
    setBlocked([]);
    // 저장하는 동안 표에 더 넣은 값은 남긴다. 보낸 값 그대로인 초안만 버린다.
    const sentDrafts = new Map(changed);
    enter.mutate(payload, {
      onSuccess: () =>
        setDrafts((d) =>
          Object.fromEntries(Object.entries(d).filter(([k, v]) => sentDrafts.get(k) !== v)),
        ),
    });
  }

  return (
    <Box>
      <Stack direction="row" sx={{ alignItems: "center", flexWrap: "wrap" }}>
        <ToggleButtonGroup
          exclusive
          size="small"
          aria-label="보기"
          value={view}
          onChange={(_, next: LineView | null) => next && setView(next)}
          sx={{ flexGrow: 1, my: 1 }}
        >
          <ToggleButton value="all">전체 {lines.length}</ToggleButton>
          <ToggleButton value="uncounted">안 셈 {uncounted}</ToggleButton>
          <ToggleButton value="different">차이 {different}</ToggleButton>
        </ToggleButtonGroup>
        {conflict ? (
          <Button variant="contained" onClick={() => void reload()}>
            최신 내용 다시 보기
          </Button>
        ) : (
          editable &&
          changed.length > 0 && (
            <Button variant="contained" disabled={enter.isPending} onClick={save}>
              입력한 수량 저장 ({changed.length})
            </Button>
          )
        )}
      </Stack>
      {blockedNames.length > 0 && (
        <Alert severity="error">
          숫자가 아닌 칸이 있어 저장할 수 없습니다: {blockedNames.join(", ")}
        </Alert>
      )}
      {enter.isError && <WorkError error={enter.error} fieldLabel={sentLineLabel(sent)} />}
      <TableContainer>
        <Table size="small" aria-label="실사 품목" sx={{ whiteSpace: "nowrap" }}>
          <TableHead>
            <TableRow>
              <TableCell>Item Code</TableCell>
              <TableCell>제품명</TableCell>
              <TableCell>위치</TableCell>
              <TableCell>상태</TableCell>
              <TableCell>소유</TableCell>
              <TableCell align="right">장부</TableCell>
              <TableCell align="right">실물</TableCell>
              <TableCell align="right">차이</TableCell>
              <TableCell>시리얼</TableCell>
              <TableCell>메모</TableCell>
              {editable && <TableCell />}
            </TableRow>
          </TableHead>
          <TableBody>
            {shown.map((l) => {
              const name = lineName(l);
              const serialDiff = serialDifferences(l);
              return (
                <Fragment key={l.id}>
                  <TableRow hover selected={hasDifference(l)}>
                    <TableCell>{l.product?.itemCode}</TableCell>
                    <TableCell>{l.product?.productName}</TableCell>
                    <TableCell>{l.location?.locationCode}</TableCell>
                    <TableCell>{conditionLabel(l.stockCondition)}</TableCell>
                    <TableCell>{ownerLabel(l.ownerType, l.ownerPartner?.partnerName)}</TableCell>
                    <TableCell align="right">{l.bookQuantity}</TableCell>
                    <TableCell align="right">
                      {editable && !l.serialManaged ? (
                        <TextField
                          size="small"
                          value={
                            drafts[l.id!] ??
                            (l.countedQuantity == null ? "" : String(l.countedQuantity))
                          }
                          onChange={(e) => setDrafts((d) => ({ ...d, [l.id!]: e.target.value }))}
                          error={invalidIds.has(l.id!)}
                          // 저장하지 않은 칸은 노랗게 보인다.
                          color={changedIds.has(l.id!) ? "warning" : undefined}
                          focused={changedIds.has(l.id!) || undefined}
                          slotProps={{
                            htmlInput: {
                              inputMode: "numeric",
                              "aria-label": `${name} 실물 수량`,
                              style: { textAlign: "right", width: 60 },
                            },
                          }}
                        />
                      ) : l.countedQuantity == null ? (
                        "—"
                      ) : (
                        l.countedQuantity
                      )}
                    </TableCell>
                    <TableCell align="right">
                      {l.difference == null ? "" : signed(l.difference)}
                      {l.recounted && " (다시 셈)"}
                    </TableCell>
                    <TableCell>
                      {l.serialManaged && (
                        <Button
                          size="small"
                          aria-expanded={expanded === l.id}
                          aria-label={`${name} 시리얼 대조`}
                          onClick={() => setExpanded((e) => (e === l.id ? null : l.id!))}
                        >
                          {serialDiff ? `어긋남 ${serialDiff}` : "맞음"}
                        </Button>
                      )}
                    </TableCell>
                    <TableCell>{l.note ?? ""}</TableCell>
                    {editable && (
                      <TableCell>
                        <Button size="small" aria-label={`${name} 입력`} onClick={() => onOpen(l)}>
                          입력
                        </Button>
                      </TableCell>
                    )}
                  </TableRow>
                  {l.serialManaged && (
                    <TableRow>
                      <TableCell colSpan={editable ? 11 : 10} sx={{ py: 0, borderBottom: 0 }}>
                        <Collapse in={expanded === l.id} unmountOnExit>
                          <SerialResults line={l} />
                        </Collapse>
                      </TableCell>
                    </TableRow>
                  )}
                </Fragment>
              );
            })}
            {shown.length === 0 && (
              <TableRow>
                <TableCell colSpan={editable ? 11 : 10}>해당하는 품목이 없습니다.</TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </TableContainer>
    </Box>
  );
}

/** 시리얼 대조 (재고 원장 처리 규칙 12.2). 승인하면 장부에만 있는 장비는 분실, 실물에만 있는 시리얼은 되돌리거나 새 장비. */
function SerialResults({ line }: { line: StockCountLine }) {
  const serials = line.serials ?? [];
  if (!serials.length)
    return <Typography sx={{ py: 1 }}>장부·실물 모두 장비가 없습니다.</Typography>;
  return (
    <Table
      size="small"
      aria-label={`${lineName(line)} 시리얼 대조 결과`}
      sx={{ my: 1, maxWidth: 480 }}
    >
      <TableBody>
        {serials.map((s, i) => (
          <TableRow key={`${s.equipmentId ?? s.serialNo ?? ""}-${i}`}>
            <TableCell>
              {s.equipmentId ? (
                <Link to={`${EQUIPMENT_PATH}/${s.equipmentId}`}>
                  {s.serialNo ?? "(미확인 장비)"}
                </Link>
              ) : (
                (s.serialNo ?? "(시리얼 모름)")
              )}
            </TableCell>
            <TableCell>{serialResultLabel(s.result)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
