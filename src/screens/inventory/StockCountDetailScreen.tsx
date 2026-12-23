import {
  Alert,
  Box,
  Button,
  Collapse,
  Paper,
  Stack,
  ToggleButton,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  ToggleButtonGroup,
  Typography,
} from "@mui/material";
import { countSheetPath } from "../print/paths";
import { Fragment, useRef, useState } from "react";
import { Link, useParams } from "react-router";
import { Can, useCan } from "../../auth/can";
import { useMe } from "../../auth/me";
import { ReviewNotice } from "../admin/ReviewNotice";
import { REVIEWS_PATH } from "../admin/reviews";
import { DetailItem, DetailList, StatusChip } from "../common/DetailList";
import { focusInvalidSoon } from "../common/focus";
import { HiddenText } from "../common/HiddenText";
import { useLeaveGuard } from "../common/leave";
import { formatDateTime, formatQuantity, formatQuantityUnit } from "../common/lists";
import { LongCell } from "../common/ListTable";
import { NumberField } from "../common/numbers";
import { PageHeader } from "../common/PageHeader";
import { QueryState } from "../common/QueryState";
import { today, WorkError } from "../common/work";
import { ExpandArrow } from "../common/icons";
import { COLOR, DOT } from "../../theme";
import { EQUIPMENT_PATH } from "../equipment/equipment";
import {
  AddLineDialog,
  CancelDialog,
  changedByOthers,
  ChangedByOthersAlert,
  changedDrafts,
  draftInputs,
  draftProblems,
  type Drafts,
  draftsAfterSave,
  lineAfterSave,
  LineDialog,
  type OwnSave,
  RECOUNT,
  sentLineName,
  StartDialog,
  SubmitDialog,
  SubmittedNotice,
  useConflictReload,
  useEnterLines,
  versionAfterSave,
  withDraft,
} from "./StockCountDialogs";
import { conditionLabel, ownerLabel, signed, TRANSACTIONS_PATH } from "./inventory";
import {
  hasDifference,
  lineName,
  quantityText,
  scopeLabel,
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
 * 제출 → (차이가 있으면) 승인 대기 → 완료. 시리얼 제품은 장부와 대조한 결과를 보여 준다. 동작은 STOCK_OPERATE.
 */
export function StockCountDetailScreen() {
  const { id = "" } = useParams();
  // 같은 화면에서 다른 실사로 옮기면 초안과 대화상자를 버리고 새로 그린다.
  return <StockCountDetail key={id} id={id} />;
}

function StockCountDetail({ id }: { id: string }) {
  const count = useStockCount(id);
  const canOperate = useCan("STOCK_OPERATE");
  // 승인 요청 상세는 APPROVE이거나 내가 낸 요청일 때만 열린다(아니면 404).
  const canApprove = useCan("APPROVE");
  const myId = useMe().data?.id;
  const [action, setAction] = useState<DialogState<Action>>({ target: null, open: false, key: 0 });
  // target과 version은 품목 대화상자에 넣는 값의 기준이다. 저장은 이 version으로 보낸다.
  const [line, setLine] = useState<DialogState<StockCountLine> & { version: number }>({
    target: null,
    version: 0,
    open: false,
    key: 0,
  });
  // 낸 직후의 version. 그 뒤 반려·승인·취소로 실사가 바뀌면 제출 안내는 지난 것이라 내린다.
  const [submitted, setSubmitted] = useState<{ reviewRequestId?: string; version?: number }>();
  // 표에서 넣고 아직 저장하지 않은 수량. 제출 대화상자도 본다.
  const [drafts, setDrafts] = useState<Drafts>({ lines: {} });
  // 취소됐거나 제출된 실사에 남은 초안은 저장할 수 없으니 묻지 않는다.
  useLeaveGuard(
    count.data?.status === "IN_PROGRESS" &&
      changedDrafts(count.data.lines ?? [], drafts).length > 0,
  );
  // 내 저장은 다른 사람의 저장이 아니다. 저장하는 동안 넣던 값과 열어 둔 품목 대화상자를 새 version으로 이어 간다.
  const onSaved = (save: OwnSave) => {
    setDrafts((d) => draftsAfterSave(d, save));
    setLine((l) => ({
      ...l,
      version: versionAfterSave(l.version, save),
      target: lineAfterSave(l.target?.id, save) ?? l.target,
    }));
  };
  // "최신 내용 다시 보기"를 눌렀으니 넣은 값은 이제 받은 내용을 보고 보낸다.
  const onDraftsReloaded = (fresh: StockCount) =>
    setDrafts((d) => ({ ...d, version: fresh.version }));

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
        // 닫은 뒤에 끝난 "최신 내용 다시 보기"가 그사이 연 다른 대화상자를 건드리지 않게, 자기 key일 때만 바꾼다.
        const closeAction = () =>
          setAction((a) => (a.key === action.key ? { ...a, open: false } : a));
        // 승인 대기 중인 차이 승인 요청. 대기 안내가 승인자와 그 요청으로 가는 길을 함께 보이므로 요청 안내에서는 뺀다(U4-5).
        const pending =
          status === "REVIEW"
            ? c.reviews?.find((r) => r.requestType === "COUNT_DIFFERENCE" && r.status === "PENDING")
            : undefined;
        // 방금 낸 제출 안내가 같은 요청으로 가는 "요청 보기"를 주면 대기 안내에는 링크를 또 달지 않는다.
        const justSubmitted = !!submitted && submitted.version === c.version;
        const pendingLinkable =
          !!pending?.id &&
          !(justSubmitted && submitted.reviewRequestId === pending.id) &&
          (canApprove || (!!myId && pending.requestedBy?.id === myId));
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
                <>
                  {(status === "PREPARED" || status === "IN_PROGRESS") && (
                    <Button
                      component="a"
                      href={countSheetPath(c.id!)}
                      target="_blank"
                      rel="noopener"
                      variant="outlined"
                    >
                      실사표 인쇄(새 탭)
                    </Button>
                  )}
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
                </>
              }
            />

            {justSubmitted && <SubmittedNotice reviewRequestId={submitted.reviewRequestId} />}
            {status === "PREPARED" && !startable && (
              <Alert severity="info" sx={{ mb: 2 }}>
                기준일({c.baseDate}) 당일에 시작할 수 있습니다.
              </Alert>
            )}
            {/* 반려되면 사유·결정한 사람, 승인되면 때를 담당자도 본다(U4-5). */}
            <ReviewNotice reviews={c.reviews?.filter((r) => r !== pending)} />
            {status === "REVIEW" && (
              <Alert severity="info" sx={{ mb: 2 }}>
                차이 승인을 기다리고 있습니다
                {pending?.reviewer?.name && ` · 승인자 ${pending.reviewer.name}`}. 반려되거나 요청을
                거두면 진행 중으로 돌아가 다시 셉니다.
                {pendingLinkable && (
                  <>
                    {" "}
                    <Link to={`${REVIEWS_PATH}/${pending.id}`}>승인 요청 보기</Link>
                  </>
                )}
              </Alert>
            )}

            <Summary count={c} />
            {c.lines && c.lines.length > 0 ? (
              <Lines
                count={c}
                drafts={drafts}
                onDraft={(target, value, saving) =>
                  setDrafts((d) => withDraft(d, c, target, value, saving))
                }
                onSaved={onSaved}
                onReloaded={onDraftsReloaded}
                editable={editable}
                onOpen={(target) => {
                  // 표의 초안으로 열면 그 초안을 넣기 시작한 때가 기준이다.
                  const draft = drafts.lines[target.id!];
                  const { countedQuantity, bookQuantity } = draft?.base ?? target;
                  setLine((l) => ({
                    target: { ...target, countedQuantity, bookQuantity },
                    version: (draft && drafts.version) ?? c.version!,
                    open: true,
                    key: l.key + 1,
                  }));
                }}
              />
            ) : (
              status !== "PREPARED" && (
                <Typography sx={{ mt: 2 }}>
                  범위 안에 장부 재고가 없습니다.{editable && " 실물이 있으면 품목을 더해 주세요."}
                </Typography>
              )
            )}

            {/* 동작·품목 대화상자의 key는 각자 세므로 앞말을 붙여 겹치지 않게 한다. */}
            {action.target === "start" && (
              <StartDialog
                key={`action-${action.key}`}
                count={c}
                open={action.open}
                onClose={closeAction}
              />
            )}
            {action.target === "submit" && (
              <SubmitDialog
                key={`action-${action.key}`}
                count={c}
                open={action.open}
                drafts={drafts}
                onSaved={onSaved}
                onReloaded={onDraftsReloaded}
                onClose={closeAction}
                onDone={({ reviewRequestId, stockCount }) =>
                  setSubmitted({ reviewRequestId, version: stockCount?.version })
                }
              />
            )}
            {action.target === "cancel" && (
              <CancelDialog
                key={`action-${action.key}`}
                count={c}
                open={action.open}
                onClose={closeAction}
              />
            )}
            {action.target === "add" && (
              <AddLineDialog
                key={`action-${action.key}`}
                count={c}
                open={action.open}
                onSaved={onSaved}
                onClose={closeAction}
              />
            )}
            {line.target && (
              <LineDialog
                key={`line-${line.key}`}
                count={c}
                line={line.target}
                version={line.version}
                draft={drafts.lines[line.target.id!]?.value}
                open={line.open}
                onSaved={onSaved}
                onReloaded={(fresh) =>
                  setLine((l) => (l.key === line.key ? { ...l, version: fresh.version! } : l))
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
      <DetailItem label="시작한 때">{c.startedAt && formatDateTime(c.startedAt)}</DetailItem>
      {c.status === "APPROVED" && (
        <DetailItem label="완료한 때">
          {`${formatDateTime(c.approvedAt)} ${c.approvedBy ? `(승인 ${c.approvedBy.name})` : "(차이 없음)"}`}
        </DetailItem>
      )}
      {c.adjustmentTransactionId && (
        <DetailItem label="실사 조정">
          <Link to={`${TRANSACTIONS_PATH}/${c.adjustmentTransactionId}`}>처리 보기</Link>
        </DetailItem>
      )}
      <DetailItem label="준비한 사람">
        {c.createdBy?.name} ({formatDateTime(c.createdAt)})
      </DetailItem>
      <DetailItem label="메모" wide>
        {c.note}
      </DetailItem>
    </DetailList>
  );
}

/** 표가 옆으로 넘치는 자리 폭(태블릿). 품목마다 두 줄로 접고 머리도 같은 자리에 접는다. 휴대폰 폭은 옆으로 민다. */
const NARROW = "@container (min-width: 600px) and (max-width: 899.98px)";

/** 좁을 때 칸이 놓일 자리. */
const at = (area: string, twoLines = false) => ({
  [NARROW]: { gridArea: area, alignSelf: "center", ...(twoLines && { gridRow: "1 / 3" }) },
});

/** 머리에 자리가 없는 메모의 이름. */
const NOTE_LABEL = { content: '"메모"', mr: 1, color: "text.secondary" };

/** 좁을 때: 윗줄은 제품명과 수량, 아랫줄은 어디의 무엇인지와 시리얼. 메모는 있을 때만 그 아래에 둔다. */
function narrowTable(hidden: boolean, editable: boolean) {
  const book = hidden ? "" : "book";
  const difference = hidden ? "" : "difference";
  const action = editable ? "action" : "";
  const row = (left: string, ...right: string[]) =>
    `"${[left, ...right].filter(Boolean).join(" ")}"`;
  return {
    [NARROW]: {
      display: "block",
      whiteSpace: "normal",
      "& > thead, & > tbody": { display: "block" },
      "& > * > tr > *": {
        height: "auto",
        py: 0.5,
        minWidth: 0,
        maxWidth: "none",
        borderBottom: 0,
        overflowWrap: "anywhere",
      },
      "& > thead > tr": { borderBottom: `1.5px solid ${COLOR.green}` },
      "& > tbody > tr": { py: 0.5, borderBottom: `1px solid ${COLOR.line}` },
      "&& > tbody > tr.below": { display: "block", py: 0, borderBottom: 0 },
      "& > thead > tr, & > tbody > tr": {
        display: "grid",
        columnGap: 1.5,
        gridTemplateColumns: [
          "minmax(0, 1.4fr) minmax(0, 1.2fr) 48px minmax(0, 1fr)",
          book && "72px",
          "132px",
          difference && "84px",
          action && "60px",
        ]
          .filter(Boolean)
          .join(" "),
        gridTemplateAreas: [
          row("name name name name", book, "counted", difference, action),
          row(
            "code place condition owner",
            book && "serial",
            "serial",
            difference && "serial",
            action,
          ),
          row(
            "note note note note",
            book && "note",
            "note",
            difference && "note",
            action && "note",
          ),
        ].join(" "),
      },
    },
  };
}

/**
 * 실사 품목 표. 진행 중이면 시리얼이 아닌 품목은 표에서 바로 수량을 넣고 한 번에 저장하고, 시리얼 품목·메모·다시
 * 셈은 "입력"으로 연다. 시리얼 품목은 펼쳐서 대조 결과를 본다. 넣은 뒤 다른 사람이 저장했거나 예외 처리로 비워진
 * 품목은 어느 보기에서나 보이고, 표 위와 칸 아래에 알린다.
 */
function Lines({
  count,
  drafts,
  onDraft,
  onSaved,
  onReloaded,
  editable,
  onOpen,
}: {
  count: StockCount;
  drafts: Drafts;
  /** saving: 이 실사의 저장이 가는 중이다. */
  onDraft: (line: StockCountLine, value: string, saving: boolean) => void;
  onSaved: (save: OwnSave) => void;
  /** 충돌해 최신 내용을 다시 받았다. */
  onReloaded: (count: StockCount) => void;
  editable: boolean;
  onOpen: (line: StockCountLine) => void;
}) {
  const lines = count.lines ?? [];
  // 세는 동안 담당자에게는 장부·차이가 오지 않는다(OP2). 그 열과 차이 보기를 뺀다.
  const hidden = !!count.bookHidden;
  const columns = 10 - (hidden ? 2 : 0) + (editable ? 1 : 0);
  const box = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<LineView>("all");
  const [expanded, setExpanded] = useState<string | null>(null);
  const enter = useEnterLines(count, { version: drafts.version, onSaved });
  const { conflict, reload } = useConflictReload(count, enter, onReloaded);
  // 저장을 막은 품목. 고치면 알림에서 빠지고, 다음 저장 때 새로 정한다.
  const [blocked, setBlocked] = useState<string[]>([]);
  // 포커스가 있던 줄의 품목. 넣는 동안 지금 보기에서 빠지게 되어도 다른 줄을 누르거나 보기를 바꿀 때까지 둔다. 누르는
  // 도중(포커스가 옮겨 갈 때)에 빼면 아래 줄이 올라와 누른 버튼이 바뀐다.
  const [kept, setKept] = useState<string[]>([]);
  const uncounted = lines.filter((l) => l.countedQuantity == null).length;
  const different = lines.filter(hasDifference).length;
  const changed = changedDrafts(lines, drafts);
  const changedIds = new Set(changed.map(([id]) => id));
  const others = editable ? changedByOthers(lines, drafts) : [];
  const shown = lines.filter(
    (l) =>
      view === "all" ||
      (view === "uncounted" ? l.countedQuantity == null : hasDifference(l)) ||
      others.includes(l) ||
      // 저장된 수량 없이 넣은 값만 있으면 아직 차이를 모른다.
      (l.countedQuantity == null && changedIds.has(l.id!)) ||
      kept.includes(l.id!),
  );
  const problems = draftProblems(lines, drafts);

  const blockedNames = lines
    .filter((l) => blocked.includes(l.id!) && problems.has(l.id!))
    .map(lineName);

  function save() {
    const payload = draftInputs(lines, drafts);
    if (!payload) {
      // 잘못 넣은 칸이 지금 보기에 숨어 있을 수 있어 전체로 바꿔 보여 준다.
      setBlocked([...problems.keys()]);
      setView("all");
      focusInvalidSoon(box);
      return;
    }
    setBlocked([]);
    setKept([]);
    enter.mutate({ lines: payload, handled: new Map(changed) });
  }

  return (
    <Box ref={box}>
      <ToggleButtonGroup
        exclusive
        size="small"
        aria-label="보기"
        value={view}
        onChange={(_, next: LineView | null) => {
          if (!next) return;
          setView(next);
          setKept([]);
        }}
        sx={{ mt: 1, mb: 1 }}
      >
        <ToggleButton value="all">전체 {formatQuantity(lines.length)}</ToggleButton>
        <ToggleButton value="uncounted">미입력 {formatQuantity(uncounted)}</ToggleButton>
        {!hidden && <ToggleButton value="different">차이 {formatQuantity(different)}</ToggleButton>}
      </ToggleButtonGroup>
      {hidden && (
        <Alert severity="info" sx={{ mb: 1 }}>
          세는 동안에는 장부 수량과 차이를 보이지 않습니다. 제출하면 승인하는 사람이 차이를 봅니다.
        </Alert>
      )}
      <ChangedByOthersAlert lines={others} drafts={drafts} />
      <TableContainer
        onFocus={(e) => {
          // 버튼은 누르는 도중에 스크롤하면 누른 자리가 바뀌므로, 수량 칸만 옮긴다.
          if (e.target instanceof HTMLInputElement) showAboveSaveBar(e.currentTarget, e.target);
        }}
        sx={{
          containerType: "inline-size",
          // 화면 아래에 붙은 저장 막대 뒤로 숨지 않게, 포커스로 스크롤할 때 막대 높이만큼 띄운다.
          "& td, & input, & button": { scrollMarginBottom: "calc(var(--save-bar, 0px) + 8px)" },
        }}
      >
        <Table
          size="small"
          aria-label="실사 품목"
          sx={{ whiteSpace: "nowrap", ...narrowTable(hidden, editable) }}
        >
          <TableHead>
            <TableRow>
              <TableCell sx={at("code")}>Item Code</TableCell>
              <TableCell sx={at("name")}>제품명</TableCell>
              <TableCell sx={at("place")}>위치</TableCell>
              <TableCell sx={at("condition")}>상태</TableCell>
              <TableCell sx={at("owner")}>소유</TableCell>
              {!hidden && (
                <TableCell align="right" sx={at("book")}>
                  장부
                </TableCell>
              )}
              <TableCell align="right" sx={at("counted")}>
                실물
              </TableCell>
              {!hidden && (
                <TableCell align="right" sx={at("difference")}>
                  차이
                </TableCell>
              )}
              <TableCell sx={at("serial")}>시리얼</TableCell>
              <TableCell
                sx={{ [NARROW]: { position: "absolute", clipPath: "inset(50%)", width: "1px" } }}
              >
                메모
              </TableCell>
              {editable && (
                <TableCell sx={at("action")}>
                  <HiddenText>동작</HiddenText>
                </TableCell>
              )}
            </TableRow>
          </TableHead>
          <TableBody>
            {shown.map((l) => {
              const name = lineName(l);
              const serialDiff = serialDifferences(l);
              // 지우고 다시 넣는 동안 빈 칸의 까닭이 깜박이지 않게, 빈 칸은 저장을 막은 뒤에만 까닭을 보인다.
              const problem =
                drafts.lines[l.id!]?.value || blocked.includes(l.id!)
                  ? problems.get(l.id!)
                  : undefined;
              return (
                <Fragment key={l.id}>
                  <TableRow
                    hover
                    onFocus={() => setKept((ids) => (ids.includes(l.id!) ? ids : [...ids, l.id!]))}
                    onClick={() => setKept([l.id!])}
                    sx={
                      expanded === l.id
                        ? {
                            "&&, &&:hover": { bgcolor: COLOR.open },
                            "& > td": { borderColor: "transparent" },
                          }
                        : undefined
                    }
                  >
                    <TableCell sx={at("code")}>{l.product?.itemCode}</TableCell>
                    <LongCell
                      text={l.product?.productName}
                      wrap
                      maxWidth={240}
                      sx={{ minWidth: 128, ...at("name") }}
                    />
                    <TableCell sx={at("place")}>{l.location?.locationCode}</TableCell>
                    <TableCell sx={at("condition")}>{conditionLabel(l.stockCondition)}</TableCell>
                    <TableCell sx={{ whiteSpace: "normal", wordBreak: "keep-all", ...at("owner") }}>
                      {ownerLabel(l.ownerType, l.ownerPartner?.partnerName)}
                    </TableCell>
                    {!hidden && (
                      <TableCell align="right" sx={at("book", !l.serialManaged)}>
                        {formatQuantityUnit(l.bookQuantity, l.product?.unit)}
                      </TableCell>
                    )}
                    <TableCell
                      align="right"
                      sx={{
                        fontWeight: 700,
                        "& input": { fontWeight: 700 },
                        ...at("counted", !l.serialManaged),
                      }}
                    >
                      {editable && !l.serialManaged ? (
                        <NumberField
                          size="small"
                          unit={l.product?.unit}
                          value={drafts.lines[l.id!]?.value ?? quantityText(l.countedQuantity)}
                          onChange={(e) => onDraft(l, e.target.value, enter.saving)}
                          helperText={
                            problem ??
                            (others.includes(l) &&
                              (l.countedQuantity == null
                                ? RECOUNT
                                : `저장된 값 ${formatQuantity(l.countedQuantity)} · 다른 사람이 저장`))
                          }
                          error={problems.has(l.id!)}
                          // 저장하지 않은 칸은 노랗게 보인다.
                          color={changedIds.has(l.id!) ? "warning" : undefined}
                          focused={changedIds.has(l.id!) || undefined}
                          sx={{ alignItems: "flex-end" }}
                          slotProps={{
                            formHelperText: {
                              sx: {
                                mx: 0,
                                color: problem ? "error.main" : "warning.main",
                                // 안내 때문에 표가 넓어져 오른쪽 버튼이 잘리지 않게 이 글만 줄바꿈한다.
                                whiteSpace: "normal",
                                wordBreak: "keep-all",
                                textAlign: "right",
                              },
                            },
                            htmlInput: {
                              "aria-label": `${name} 실물 수량`,
                              style: { textAlign: "right", width: 60 },
                            },
                          }}
                        />
                      ) : (
                        formatQuantityUnit(l.countedQuantity, l.product?.unit)
                      )}
                    </TableCell>
                    {!hidden && (
                      <TableCell
                        align="right"
                        sx={{ whiteSpace: "normal", ...at("difference", !l.serialManaged) }}
                      >
                        <Box component="span" sx={{ whiteSpace: "nowrap" }}>
                          {hasDifference(l) && !changedIds.has(l.id!) && (
                            <Box
                              component="span"
                              aria-hidden
                              sx={{
                                display: "inline-block",
                                width: 8,
                                height: 8,
                                mr: 0.75,
                                borderRadius: "50%",
                                bgcolor: DOT.warning,
                              }}
                            />
                          )}
                          {/* 차이는 저장된 값으로 센다. 저장하지 않은 칸 옆에서는 비운다. */}
                          {l.difference == null || changedIds.has(l.id!)
                            ? ""
                            : signed(l.difference, l.product?.unit)}
                        </Box>{" "}
                        {l.recounted && (
                          <Box component="span" sx={{ whiteSpace: "nowrap" }}>
                            (다시 셈)
                          </Box>
                        )}
                      </TableCell>
                    )}
                    <TableCell
                      sx={l.serialManaged ? at("serial") : { [NARROW]: { display: "none" } }}
                    >
                      {/* 세기 전에는 실물이 없어 장부의 장비가 모두 어긋나 보인다. 센 품목만 대조 결과를 보인다(U5-10). */}
                      {l.serialManaged && l.countedQuantity == null && (
                        <Typography component="span" variant="body2" color="text.secondary">
                          세기 전
                        </Typography>
                      )}
                      {l.serialManaged && l.countedQuantity != null && (
                        <Button
                          size="small"
                          sx={{ ml: "-5px" }}
                          startIcon={<ExpandArrow open={expanded === l.id} />}
                          aria-expanded={expanded === l.id}
                          aria-label={`${name} 시리얼 대조`}
                          onClick={() => setExpanded((e) => (e === l.id ? null : l.id!))}
                        >
                          {hidden
                            ? `넣은 시리얼 ${formatQuantity(l.serials?.length ?? 0)}`
                            : serialDiff
                              ? `어긋남 ${formatQuantity(serialDiff)}`
                              : "맞음"}
                        </Button>
                      )}
                    </TableCell>
                    <LongCell
                      text={l.note}
                      wrap
                      maxWidth={200}
                      sx={{
                        [NARROW]: l.note
                          ? { gridArea: "note", "&::before": NOTE_LABEL }
                          : { display: "none" },
                      }}
                    />
                    {editable && (
                      <TableCell sx={at("action")}>
                        <Button size="small" aria-label={`${name} 입력`} onClick={() => onOpen(l)}>
                          입력
                        </Button>
                      </TableCell>
                    )}
                  </TableRow>
                  {l.serialManaged && (
                    <TableRow className="below">
                      <TableCell
                        colSpan={columns}
                        sx={{
                          "&&": {
                            height: 0,
                            py: 0,
                            [NARROW]: { display: "block", height: "auto" },
                          },
                          ...(expanded === l.id
                            ? { bgcolor: COLOR.openSub, borderBottomColor: COLOR.openEnd }
                            : { borderBottom: 0 }),
                        }}
                      >
                        <Collapse in={expanded === l.id} unmountOnExit>
                          <SerialResults line={l} hidden={hidden} />
                        </Collapse>
                      </TableCell>
                    </TableRow>
                  )}
                </Fragment>
              );
            })}
            {shown.length === 0 && (
              <TableRow>
                <TableCell colSpan={columns}>해당하는 품목이 없습니다.</TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </TableContainer>
      {(conflict ||
        (editable && (changed.length > 0 || blockedNames.length > 0 || enter.isError))) && (
        // 긴 표의 아래에서도 저장이 보이게 화면 아래에 붙인다. 저장하다 난 오류도 누른 자리에서 본다.
        <Paper
          ref={keepClearOfSaveBar}
          component="section"
          aria-label="수량 저장"
          elevation={3}
          sx={{ position: "sticky", bottom: 0, zIndex: 2, mt: 1, p: 1.5 }}
        >
          <Stack spacing={1}>
            {blockedNames.length > 0 && (
              <Alert severity="error">
                수량을 잘못 넣은 칸이 있어 저장할 수 없습니다: {blockedNames.join(", ")}
              </Alert>
            )}
            {enter.isError && (
              <WorkError error={enter.error} fieldLabel={sentLineName(lines, enter)} />
            )}
            <Stack direction="row" sx={{ justifyContent: "flex-end" }}>
              {conflict ? (
                <Button variant="contained" onClick={() => void reload()}>
                  최신 내용 다시 보기
                </Button>
              ) : (
                changed.length > 0 && (
                  <Button variant="contained" disabled={enter.saving} onClick={save}>
                    입력한 수량 저장 ({formatQuantity(changed.length)})
                  </Button>
                )
              )}
            </Stack>
          </Stack>
        </Paper>
      )}
    </Box>
  );
}

/**
 * 저장 막대의 ref. 막대 높이를 품목 표와 막대를 함께 담은 상자의 --save-bar에 두어 칸의 scroll-margin이 쓰게 하고,
 * 막대가 나타나거나 (오류 글로) 커지면 넣고 있던 칸을 막대 위로 올린다.
 */
function keepClearOfSaveBar(bar: HTMLElement | null) {
  const area = bar?.parentElement;
  if (!bar || !area) return;
  const fit = () => {
    area.style.setProperty("--save-bar", `${bar.offsetHeight}px`);
    showAboveSaveBar(area, document.activeElement);
  };
  // 화면 테스트(jsdom)에는 없다.
  const observer = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(fit);
  if (observer) observer.observe(bar);
  else fit();
  return () => {
    observer?.disconnect();
    area.style.removeProperty("--save-bar");
  };
}

/** 표 안에서 포커스된 것의 칸을 막대 위에 보이게 한다. 칸째로 옮겨 칸 아래의 안내 글까지 보인다. */
function showAboveSaveBar(area: HTMLElement, focused: Element | null) {
  if (!focused || !area.contains(focused)) return;
  // jsdom에는 scrollIntoView가 없다.
  focused.closest("td")?.scrollIntoView?.({ block: "nearest" });
}

/** 시리얼 대조 (재고 원장 처리 규칙 12.2). 승인하면 장부에만 있는 장비는 분실, 실물에만 있는 시리얼은 되돌리거나 새 장비. */
function SerialResults({ line, hidden }: { line: StockCountLine; hidden: boolean }) {
  const serials = line.serials ?? [];
  // 장부를 숨겼으면 넣은 시리얼만 대조 결과 없이 온다.
  if (!serials.length)
    return (
      <Typography sx={{ py: 1 }}>
        {hidden ? "넣은 시리얼이 없습니다." : "장부·실물 모두 장비가 없습니다."}
      </Typography>
    );
  return (
    <Table
      size="small"
      aria-label={`${lineName(line)} 시리얼 대조 결과`}
      sx={{ my: 1, maxWidth: 480, "& tr:last-child > td": { borderBottom: 0 } }}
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
            {!hidden && <TableCell>{serialResultLabel(s.result)}</TableCell>}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
