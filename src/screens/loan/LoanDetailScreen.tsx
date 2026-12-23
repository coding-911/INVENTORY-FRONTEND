import {
  Alert,
  Box,
  Button,
  Step,
  StepLabel,
  Stepper,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from "@mui/material";
import { Link, useParams } from "react-router";
import { OPENING_PATH, TRANSACTIONS_PATH } from "../inventory/inventory";
import { ALLOCATION_NEW_PATH, ALLOCATIONS_PATH } from "../allocation/allocations";
import { Can } from "../../auth/can";
import { LoanFeeSection, LoanRentalCostSection } from "../cost/LoanFeeSection";
import { DetailItem, DetailList, StatusChip } from "../common/DetailList";
import { HiddenText } from "../common/HiddenText";
import { MoreActions } from "../common/MoreActions";
import { formatDateTime, formatQuantity, formatQuantityUnit } from "../common/lists";
import { gapAfterNumber, LongCell } from "../common/ListTable";
import { ReviewNotice } from "../admin/ReviewNotice";
import { PageHeader } from "../common/PageHeader";
import { Quantity } from "../common/Quantity";
import { QueryState } from "../common/QueryState";
import { Section, Sections } from "../common/Section";
import { TOUCH_LINKS } from "../../theme";
import { productLabel } from "../product/ProductPicker";
import { PROJECTS_PATH, projectLabel, TRADE_DOCUMENTS_PATH } from "../project/projects";
import {
  ApprovalRequestButton,
  DeleteLoanButton,
  DueDateButton,
  RestoreLoanButton,
  SettlementCancelButton,
} from "./LoanActions";
import { DueDate } from "./LoanListScreen";
import {
  approvalLabel,
  approvalTone,
  directionLabel,
  lineMoved,
  loanIssuePath,
  loanProgress,
  loanReceivePath,
  loanStatusLabel,
  loanTempInstallPath,
  movableQuantity,
  loanStatusTone,
  loanTitle,
  LOANS_PATH,
  movedLabel,
  loanSettlePath,
  loanMethodPath,
  methodChangeable,
  pendingQuantity,
  settlableQuantity,
  SETTLEMENT_METHODS,
  settlementLabel,
  type SettlementMethod,
  settlementStatusLabel,
  settlementStatusTone,
  useLoan,
  type ApprovalStatus,
  type Loan,
  type LoanChange,
  type LoanSettlement,
} from "./loans";

/**
 * S-72 대차 문서 상세. 누구나 품목·처리 수량·변경 이력을 보고, STOCK_OPERATE는 진행 중인 문서를 고치고 기한을 바꾸고, 반려됐거나
 * 요청이 닫힌 대여의 승인을 다시 요청하고, 처리가 없으면 지운다. 차입은 받기(S-72-receive)와 원물 반환이면 임시 설치
 * (S-72-temp-install), 승인된 대여는 내보내기(S-72-issue)를 연다. 기준일 전 대차는 STOCK_ADJUST가 이 품목에 연결해 초기 재고를
 * 넣는다(S-84, INV-60). 받거나 내보낸 것이 남아 있으면 정산(S-72-settle)을 열고, 정산 전이면 STOCK_OPERATE 그리고
 * RECORD_CORRECT가 정산 방식 바꾸기(S-72-method)를 연다. 정산 기록을 보여 주며 재고 없이 한 정산은
 * 여기서 취소한다(재고가 움직인 정산은 처리 이력에서). 이 대차의 처리는 처리 이력(S-48)을 출처 문서 조건으로 연다. COST_VIEW는
 * 대여면 대여료를, 차입이면 연결한 대여료 비용을 본다. 삭제된 문서도 보여 주고 되살릴 수 있다(S-96과 같은 동작).
 */
export function LoanDetailScreen() {
  const { id = "" } = useParams();
  const loan = useLoan(id);
  return (
    <QueryState
      query={loan}
      notFound="없는 대차 문서입니다."
      back={{ to: LOANS_PATH, label: "대차 목록" }}
    >
      {(data) => <LoanDetail key={data.id} loan={data} />}
    </QueryState>
  );
}

/**
 * 대차 진행 단계(OP8): 등록 → (대여면) 승인 → 받기·내보내기 → 정산 → 완료. 받기·내보내기와 정산은 같이 진행될 수 있어,
 * 다 받거나 내보낼 때까지는 그 단계를 지금 단계로 둔다. 기준일 전 대여는 승인이 없다.
 */
function LoanSteps({ loan }: { loan: Loan }) {
  const p = loanProgress(loan);
  const out = loan.direction === "OUT";
  const approvalStep = out && !loan.preCutover;
  const of = (n: number) => `${formatQuantity(n)}/${formatQuantity(p.quantity)}`;
  const steps = [
    { label: "등록" },
    ...(approvalStep ? [{ label: "승인", key: "approval" }] : []),
    { label: out ? "내보내기" : "받기", key: "move", caption: of(p.moved) },
    { label: "정산", key: "settle", caption: of(p.settled) },
    { label: "완료" },
  ];
  const indexOf = (key: string) => steps.findIndex((s) => s.key === key);
  const active =
    loan.status === "SETTLED"
      ? steps.length
      : approvalStep && loan.approval?.status !== "APPROVED"
        ? indexOf("approval")
        : p.moved < p.quantity
          ? indexOf("move")
          : indexOf("settle");
  return (
    <Stepper activeStep={active} alternativeLabel aria-label="진행 단계" sx={{ mb: 3 }}>
      {steps.map((s) => (
        <Step key={s.label}>
          <StepLabel
            optional={
              s.caption && (
                <Typography variant="caption" color="text.secondary">
                  {s.caption}
                </Typography>
              )
            }
          >
            {s.label}
          </StepLabel>
        </Step>
      ))}
    </Stepper>
  );
}

function LoanDetail({ loan }: { loan: Loan }) {
  const deleted = !!loan.deletedAt;
  const open = !deleted && loan.status === "OPEN";
  const lines = loan.lines ?? [];
  const title = loanTitle(loan);
  const approval = loan.approval?.status;
  // 대여 출고 승인 요청이 문서의 승인 상태와 같으면(대기·반려) 그 안내를 요청 줄에 합친다(실사 상세와 같다).
  const outReview = loan.reviews?.find((r) => r.requestType === "LOAN_OUT");
  // 요청한 사람이 거뒀거나 문서를 지워 닫힌 요청은 "거둠"이고 문서는 승인 요청 전이다. 그 줄에 "승인을 요청해 주세요"를
  // 합친다.
  const outClosed = outReview?.status === "WITHDRAWN" && approval === "REQUIRED";
  const approvalMerged =
    !deleted &&
    (outClosed ||
      ((approval === "PENDING" || approval === "REJECTED") && outReview?.status === approval));
  const reRequest = open && (approval === "REQUIRED" || approval === "REJECTED");
  const movable = lines.some((l) => movableQuantity(l) > 0);
  const received = lines.some((l) => (l.movedQuantity ?? 0) > 0);
  const borrowed = loan.direction === "IN";
  const issuable = !borrowed && (loan.preCutover || approval === "APPROVED");
  const settlable = lines.some((l) => settlableQuantity(loan, l) > 0);
  // 주 동작은 하나(OP8): 더 받거나 내보낼 수 있으면 그것, 아니면 정산.
  const movePrimary = movable && (borrowed || issuable);

  return (
    <Box sx={{ maxWidth: 1100 }}>
      <PageHeader
        back={{ to: LOANS_PATH, label: "대차 목록" }}
        title={title}
        status={
          <StatusChip label={loanStatusLabel(loan.status)} tone={loanStatusTone(loan.status)} />
        }
        meta={`만든 때 ${formatDateTime(loan.createdAt)} ${loan.createdBy?.name ?? ""} · 마지막 수정 ${formatDateTime(loan.updatedAt)}`}
        actions={
          open && (
            <>
              <Can need="STOCK_OPERATE">
                {borrowed && movable && (
                  <Button
                    variant="contained"
                    component={Link}
                    to={loanReceivePath(loan.id!)}
                    aria-label={`${title} 받기`}
                  >
                    받기
                  </Button>
                )}
                {issuable && movable && (
                  <Button
                    variant="contained"
                    component={Link}
                    to={loanIssuePath(loan.id!)}
                    aria-label={`${title} 내보내기`}
                  >
                    내보내기
                  </Button>
                )}
                {settlable && (
                  <Button
                    variant={movePrimary ? "outlined" : "contained"}
                    component={Link}
                    to={loanSettlePath(loan.id!)}
                    aria-label={`${title} 정산`}
                  >
                    정산
                  </Button>
                )}
                {reRequest && <ApprovalRequestButton loan={loan} title={title} />}
                <Button
                  variant="outlined"
                  component={Link}
                  to={`${LOANS_PATH}/${loan.id}/edit`}
                  aria-label={`${title} 수정`}
                >
                  수정
                </Button>
                <DueDateButton loan={loan} title={title} />
                {!lines.some(lineMoved) && <DeleteLoanButton loan={loan} title={title} />}
              </Can>
              {/* 드문 동작은 "더 보기"에 둔다(OP8). */}
              <MoreActions
                items={[
                  borrowed &&
                    received &&
                    loan.settlementMethod === "RETURN_ORIGINAL" && {
                      label: "임시 설치",
                      to: loanTempInstallPath(loan.id!),
                      need: "STOCK_OPERATE",
                    },
                  methodChangeable(loan) && {
                    label: "정산 방식 바꾸기",
                    to: loanMethodPath(loan.id!),
                    need: ["STOCK_OPERATE", "RECORD_CORRECT"],
                  },
                  loan.preCutover &&
                    movable && {
                      label: "초기 재고 넣기",
                      to: `${OPENING_PATH}?loanId=${loan.id}`,
                      need: "STOCK_ADJUST",
                    },
                ]}
              />
            </>
          )
        }
      />
      {!deleted && loan.status !== "CANCELLED" && <LoanSteps loan={loan} />}
      {deleted && (
        <Alert
          severity="warning"
          sx={{ mb: 2 }}
          action={
            <Can need="STOCK_OPERATE">
              <RestoreLoanButton id={loan.id!} version={loan.version!} title={title} />
            </Can>
          }
        >
          {formatDateTime(loan.deletedAt)}에 {loan.deletedBy?.name ?? ""}이(가) 지운 문서입니다.
        </Alert>
      )}
      {/* 대여 출고·동급 모델 정산·기한 변경 요청: 누가 처리하는지, 반려됐으면 사유와 결정한 사람(U4-5). */}
      <ReviewNotice
        reviews={loan.reviews}
        follow={(r) => (approvalMerged && r === outReview ? APPROVAL_NEXT[approval] : undefined)}
      />
      {!deleted && approval && approval !== "APPROVED" && !approvalMerged && (
        <Alert severity={approval === "REJECTED" ? "error" : "info"} sx={{ mb: 2 }}>
          {APPROVAL_TEXT[approval]}
        </Alert>
      )}

      <DetailList ruled label="대차 정보">
        <DetailItem label="구분">
          {directionLabel(loan.direction)}
          {loan.preCutover ? " (기준일 전, 승인 없음)" : ""}
        </DetailItem>
        <DetailItem label="상대 업체">{loan.partner?.partnerName}</DetailItem>
        <DetailItem label="프로젝트">
          {loan.project && (
            <Link to={`${PROJECTS_PATH}/${loan.project.id}`}>{projectLabel(loan.project)}</Link>
          )}
        </DetailItem>
        <DetailItem label="정산 방식">
          {settlementLabel(loan.settlementMethod)}
          {/* 나중에 연 사람도 뜻을 다시 본다(NE10). */}
          <Typography
            component="span"
            variant="caption"
            color="text.secondary"
            sx={{ display: "block" }}
          >
            {SETTLEMENT_METHODS.find((m) => m.value === loan.settlementMethod)?.help}
          </Typography>
        </DetailItem>
        <DetailItem label="기한">
          <DueDate dueDate={loan.dueDate} overdueDays={loan.overdueDays} />
        </DetailItem>
        {loan.approval && (
          <DetailItem label="승인">
            <StatusChip label={approvalLabel(approval)} tone={approvalTone(approval)} />
            {loan.approval.approvedBy &&
              ` ${loan.approval.approvedBy.name} · ${formatDateTime(loan.approval.approvedAt)}`}
          </DetailItem>
        )}
        <DetailItem label="메모" wide={!!loan.note}>
          {loan.note}
        </DetailItem>
      </DetailList>

      <Sections>
        <Section label="품목">
          <TableContainer>
            <Table size="small" aria-label="품목" sx={[{ whiteSpace: "nowrap" }, gapAfterNumber]}>
              <TableHead>
                <TableRow>
                  <TableCell>번호</TableCell>
                  <TableCell>제품</TableCell>
                  <TableCell align="right">수량</TableCell>
                  <TableCell align="right">{movedLabel(loan.direction)}</TableCell>
                  <TableCell align="right">정산</TableCell>
                  <TableCell align="right">정산 남음</TableCell>
                  <TableCell>메모</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {lines.map((line) => (
                  <TableRow key={line.id}>
                    <TableCell>{line.lineNo}</TableCell>
                    <TableCell>{productLabel(line.product)}</TableCell>
                    <TableCell align="right">
                      {formatQuantityUnit(line.quantity, line.product?.unit)}
                    </TableCell>
                    <TableCell align="right">
                      <Quantity value={line.movedQuantity} unit={line.product?.unit} />
                    </TableCell>
                    <TableCell align="right">
                      {pendingQuantity(loan, line) > 0 ? (
                        `${formatQuantityUnit(line.settledQuantity, line.product?.unit)} · 승인 대기 ${formatQuantityUnit(pendingQuantity(loan, line), line.product?.unit)}`
                      ) : (
                        <Quantity value={line.settledQuantity} unit={line.product?.unit} />
                      )}
                    </TableCell>
                    <TableCell align="right" sx={{ fontWeight: 700 }}>
                      <Quantity value={line.remainingQuantity} unit={line.product?.unit} />
                    </TableCell>
                    <LongCell text={line.note} />
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>

          {borrowed && loan.settlementMethod === "IN_KIND" && !deleted && (
            <Box
              sx={{
                display: "flex",
                gap: 2,
                alignItems: "center",
                flexWrap: "wrap",
                ...TOUCH_LINKS,
              }}
            >
              <Typography>
                현물로 갚을 물량은 차입 상환에 배정해 두면 다른 프로젝트가 쓰지 않습니다.
              </Typography>
              <Link to={`${ALLOCATIONS_PATH}?loanDocumentId=${loan.id}`}>상환 배정 보기</Link>
              {open && (
                <Can need="STOCK_OPERATE">
                  <Button
                    size="small"
                    variant="outlined"
                    component={Link}
                    to={`${ALLOCATION_NEW_PATH}?loanDocumentId=${loan.id}`}
                    aria-label={`${title} 상환 배정하기`}
                  >
                    상환 배정하기
                  </Button>
                </Can>
              )}
            </Box>
          )}
        </Section>

        <Settlements loan={loan} />

        {!deleted && (
          <Can need="COST_VIEW">
            {borrowed ? (
              <LoanRentalCostSection loan={loan} />
            ) : (
              <LoanFeeSection loan={loan} title={title} />
            )}
          </Can>
        )}

        <Changes changes={loan.changes ?? []} />
      </Sections>
    </Box>
  );
}

/**
 * 정산 기록: 정산할 때마다 품목별(장비는 한 대씩) 한 줄. 취소한 것도 사유와 함께 남는다. 동급 모델 정산은 승인 대기로
 * 남았다가 승인하면 그날 처리되고, 반려하면 사유와 함께 반려로 남는다.
 */
function Settlements({ loan }: { loan: Loan }) {
  const settlements = loan.settlements ?? [];
  return (
    <Section
      label="정산 기록"
      beside={
        <>
          <Link to={`${TRANSACTIONS_PATH}?sourceId=${loan.id}`}>이 대차의 처리 이력 보기</Link>
          {loan.convertedTradeDocument && (
            <Typography>
              전환 문서{" "}
              <Link to={`${TRADE_DOCUMENTS_PATH}/${loan.convertedTradeDocument.id}`}>
                {loan.convertedTradeDocument.documentNo}
              </Link>
            </Typography>
          )}
        </>
      }
    >
      {settlements.length === 0 ? (
        <Typography color="text.secondary">정산한 것이 없습니다.</Typography>
      ) : (
        <>
          <Typography variant="body2" color="text.secondary">
            재고가 움직인 정산은 그 처리를 열어 처리 묶음 전체를 취소합니다. 동급 모델 정산은
            승인·확인 대기함에서 승인하면 그날 처리됩니다.
          </Typography>
          <TableContainer>
            <Table size="small" aria-label="정산 기록" sx={{ whiteSpace: "nowrap" }}>
              <TableHead>
                <TableRow>
                  <TableCell>정산 날짜</TableCell>
                  <TableCell>품목</TableCell>
                  <TableCell>장비</TableCell>
                  <TableCell align="right">수량</TableCell>
                  <TableCell>처리</TableCell>
                  <TableCell>거래 문서</TableCell>
                  <TableCell>상태</TableCell>
                  <TableCell>메모</TableCell>
                  <TableCell>기록한 때</TableCell>
                  <TableCell>
                    <HiddenText>동작</HiddenText>
                  </TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {settlements.map((s) => (
                  <SettlementRow key={s.id} loan={loan} settlement={s} />
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        </>
      )}
    </Section>
  );
}

function SettlementRow({ loan, settlement: s }: { loan: Loan; settlement: LoanSettlement }) {
  const serial = s.equipment ? (s.equipment.serialNo ?? "미확인 시리얼") : "";
  const label = `${s.lineNo}번 품목 ${s.settledDate}${serial ? ` ${serial}` : ""}`;
  const cancellable = s.status === "POSTED" && !s.transaction && !loan.deletedAt;
  const lineProduct = loan.lines?.find((l) => l.lineNo === s.lineNo)?.product?.id;
  const equivalent = !!lineProduct && !!s.product?.id && s.product.id !== lineProduct;
  return (
    <TableRow>
      <TableCell>{s.settledDate}</TableCell>
      <TableCell>
        {s.lineNo}. {productLabel(s.product)}
        {equivalent && " (동급 모델)"}
      </TableCell>
      <TableCell>{serial}</TableCell>
      <TableCell align="right">{formatQuantityUnit(s.quantity, s.product?.unit)}</TableCell>
      <TableCell>
        {s.transaction ? (
          <Link to={`${TRANSACTIONS_PATH}/${s.transaction.id}`}>{s.transaction.transactionNo}</Link>
        ) : s.status === "PENDING_APPROVAL" ? (
          "승인하면 처리"
        ) : s.status === "REJECTED" || s.status === "WITHDRAWN" ? (
          ""
        ) : (
          "재고 없음"
        )}
      </TableCell>
      <TableCell>
        {s.tradeDocument && (
          <Link to={`${TRADE_DOCUMENTS_PATH}/${s.tradeDocument.id}`}>
            {s.tradeDocument.documentNo}
          </Link>
        )}
      </TableCell>
      <TableCell sx={{ whiteSpace: "normal" }}>
        <StatusChip label={settlementStatusLabel(s.status)} tone={settlementStatusTone(s.status)} />
        {s.cancelReason && ` ${s.cancelReason}`}
      </TableCell>
      <TableCell sx={{ whiteSpace: "normal" }}>{s.note ?? ""}</TableCell>
      <TableCell>
        {formatDateTime(s.createdAt)} {s.createdBy?.name ?? ""}
      </TableCell>
      <TableCell>
        {cancellable && (
          <Can need="STOCK_OPERATE">
            <SettlementCancelButton loan={loan} settlement={s} label={label} />
          </Can>
        )}
      </TableCell>
    </TableRow>
  );
}

/** 대여 출고 승인 요청 줄에 덧붙이는 다음에 할 일. 상태와 승인자·사유는 요청 줄이 보인다. */
const APPROVAL_NEXT: Record<Exclude<ApprovalStatus, "APPROVED">, string> = {
  REQUIRED: "내보내려면 승인을 요청해 주세요.",
  PENDING: "승인되면 내보낼 수 있습니다.",
  REJECTED: "문서를 고치거나 승인을 다시 요청해 주세요.",
};

const APPROVAL_TEXT: Record<Exclude<ApprovalStatus, "APPROVED">, string> = {
  REQUIRED: "승인 요청이 없습니다. 내보내려면 승인을 요청해 주세요.",
  PENDING: "승인을 기다리고 있습니다. 승인되면 내보낼 수 있습니다.",
  REJECTED: "승인이 반려됐습니다. 문서를 고치거나 승인을 다시 요청해 주세요.",
};

const FIELD_LABELS: Record<string, string> = {
  partnerId: "상대 업체",
  projectId: "프로젝트",
  note: "메모",
  dueDate: "기한",
  settlementMethod: "정산 방식",
  approvalStatus: "승인",
  productId: "제품",
  quantity: "수량",
  lineNote: "품목 메모",
  lineAdded: "품목 추가",
  lineRemoved: "품목 빼기",
};

/** 이력 한 줄의 항목·전·후. 삭제·복구는 항목 이름만, 대기 중에 다시 요청한 승인은 "승인 다시 요청"으로 보인다. */
function describe(change: LoanChange): { item: string; before: string; after: string } {
  const line = change.lineNo ? `${change.lineNo}번 ` : "";
  const text = (value: string | undefined) => {
    if (!value) return "—";
    if (change.field === "approvalStatus") return approvalLabel(value as ApprovalStatus);
    if (change.field === "settlementMethod") return settlementLabel(value as SettlementMethod);
    return value;
  };
  if (change.field === "deleted") {
    return { item: change.newValue === "true" ? "삭제" : "되살리기", before: "—", after: "—" };
  }
  const again = change.field === "approvalStatus" && change.oldValue === change.newValue;
  return {
    item: again ? "승인 다시 요청" : line + (FIELD_LABELS[change.field ?? ""] ?? change.field),
    before: text(change.oldValue),
    after: text(change.newValue),
  };
}

/** 바뀐 값은 메모일 수도 있어 끝까지 읽게 줄을 바꾼다. */
const CHANGED_VALUE = { whiteSpace: "normal", overflowWrap: "anywhere", minWidth: 160 } as const;

/** 변경 이력: 만든 뒤 바뀐 항목, 승인 상태, 삭제·복구. 오래된 순. */
function Changes({ changes }: { changes: LoanChange[] }) {
  return (
    <Section label="변경 이력">
      {changes.length === 0 ? (
        <Typography color="text.secondary">바뀐 것이 없습니다.</Typography>
      ) : (
        <TableContainer>
          <Table size="small" aria-label="변경 이력" sx={{ whiteSpace: "nowrap" }}>
            <TableHead>
              <TableRow>
                <TableCell>바꾼 때</TableCell>
                <TableCell>항목</TableCell>
                <TableCell>전</TableCell>
                <TableCell>후</TableCell>
                <TableCell>사유</TableCell>
                <TableCell>바꾼 사람</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {changes.map((change, index) => {
                const row = describe(change);
                return (
                  <TableRow key={index}>
                    <TableCell>{formatDateTime(change.changedAt)}</TableCell>
                    <TableCell>{row.item}</TableCell>
                    <TableCell sx={CHANGED_VALUE}>{row.before}</TableCell>
                    <TableCell sx={CHANGED_VALUE}>{row.after}</TableCell>
                    <TableCell sx={{ whiteSpace: "normal" }}>{change.reason ?? ""}</TableCell>
                    <TableCell>{change.changedBy?.name ?? ""}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </TableContainer>
      )}
    </Section>
  );
}
